import { managedCarrier, retryDue, movementPatch } from '../../../../lib/carrierRefresh.js';
import { createHash, timingSafeEqual } from 'node:crypto';
import { neon } from '@neondatabase/serverless';
import { exportAutoTrackingAllowed, isActiveMaster } from '../../../../lib/autoRefreshScope.js';
import { mergePartMail, mergePartCustoms } from '../../../../lib/partMail.js';
import { activeAirlineCandidates, BATCH_SIZE, safeAirlineMovementPatch } from '../../../../lib/activeAirlineCron.js';

export const runtime='nodejs';
export const dynamic='force-dynamic';
export const maxDuration=260;

const CONCURRENCY=2; // avoid simultaneous Chromium resource exhaustion during airline checks
const REQUEST_TIMEOUT_MS=75000;
const digits=value=>String(value||'').replace(/\D/g,'');
const dbUrl=()=>process.env.DATABASE_URL||process.env.POSTGRES_URL||
  process.env.NEON_DATABASE_URL||process.env.DATABASE_URL_UNPOOLED||'';
function cronKey(){
  const set=process.env.MAYAVI_ADMIN_KEY||process.env.CRON_SECRET||'';
  const database=dbUrl();
  return set||(database?createHash('sha256').update('mayavi-cron|'+database).digest('hex'):'');
}
function authorized(request){
  const secret=process.env.CRON_SECRET;
  if(!secret)return /^vercel-cron\/[\d.]+/i.test(request.headers.get('user-agent')||'');
  const expected=Buffer.from('Bearer '+secret);
  const actual=Buffer.from(request.headers.get('authorization')||'');
  return expected.length===actual.length&&timingSafeEqual(expected,actual);
}
async function refreshOne(sql,row,origin,internalKey,timeoutMs){
  const awb=digits(row.awb);
  const mawb=awb.slice(0,3)+'-'+awb.slice(3);
  const checkedAt=new Date().toISOString();
  let response=null,result=null,reason='';
  try{
    response=await fetch(origin+'/api/track',{
      method:'POST',cache:'no-store',
      headers:{'content-type':'application/json','x-mayavi-internal-key':internalKey},
      body:JSON.stringify({mawb,currentShipment:row.data||{}}),
      signal:AbortSignal.timeout(timeoutMs)
    });
    result=await response.json().catch(()=>null);
    if(!response.ok||result?.ok!==true){
      reason=String(result?.trackingError||result?.error||
        'Airline tracking HTTP '+response.status).slice(0,250);
    }
  }catch(e){
    reason=String(e?.message||e).slice(0,250);
  }
  const movement=result?.ok===true? safeAirlineMovementPatch(row.data||{},result.shipment||{}):null;
  const verified=Boolean(result?.ok&&(!awb.startsWith('141')||result.serverSaved===true)&&(movement||managedCarrier(awb)&&result.serverSaved===true));
  const patch={
    backendAutoRefresh:true,
    backendCronAttemptAt:checkedAt,
    backendCronVerifiedAt:verified?checkedAt:(row.data?.backendCronVerifiedAt||''),
    backendCronSucceeded:verified,
    backendCronError:verified?'':(reason||'Airline returned no verified movement')
  };
  if(managedCarrier(awb))patch.carrierFailures=verified?0:Math.min(3,(Number(row.data?.carrierFailures)||0)+1);
  if(/^(125|176)/.test(awb)){
    // Record the latest failure without overwriting a newer manual refresh.
    // A successful adapter write has its own version guard and clears errors.
    if(!verified){
      delete patch.backendCronVerifiedAt;
      patch.trackingError=patch.backendCronError;
      await sql`UPDATE mayavi_shipments SET data=data||${JSON.stringify(patch)}::jsonb,
        version=version+1,updated_at=now() WHERE awb=${awb} AND version=${row.version}`;
      return {mawb,verified:false,serverSaved:false,error:patch.backendCronError};
    }
    patch.trackingError='';
  }
  if(verified){
    // Dedicated airline adapters normally save their own verified movement.
    // The fallback covers adapters which return a valid result but do not save.
    if(result.serverSaved!==true){
      Object.assign(patch,managedCarrier(awb)?movementPatch(movement,row.data):movement);
      if(Array.isArray(movement.partShipments)){
        const original=row.data?.partShipments||[];
        patch.partShipments=mergePartMail(movement.partShipments,original);
        if(['065','098','176','312','229'].includes(awb.slice(0,3)))
          patch.partShipments=mergePartCustoms(patch.partShipments,original);
      }
      patch.lastChecked=checkedAt;
      patch.trackingError='';
    }
  }
  if(awb.startsWith('057')||awb.startsWith('369')){
    // Compare the full row version before applying an AF or Atlas fallback derived
    // from that snapshot. An operator edit or concurrent refresh wins.
    const saved=verified&&result.serverSaved!==true?await sql`UPDATE mayavi_shipments
      SET data=data||${JSON.stringify(patch)}::jsonb,version=version+1,updated_at=now(),tracking_checked_at=now()
      WHERE awb=${awb} AND version=${row.version} RETURNING awb`:null;
    if(!saved?.length){
      const applied=verified&&result.serverSaved===true;
      const attempt={backendAutoRefresh:true,backendCronAttemptAt:checkedAt,
        backendCronSucceeded:applied,
        backendCronError:applied?'':(verified?(awb.startsWith('369')?'Atlas Air':'Air France')+' shipment changed before fallback save':patch.backendCronError)};
      if(applied)attempt.backendCronVerifiedAt=checkedAt;
      await sql`UPDATE mayavi_shipments SET data=data||${JSON.stringify(attempt)}::jsonb,
        version=version+1,updated_at=now()
        WHERE awb=${awb} AND COALESCE(data->>'backendCronAttemptAt','')<=${checkedAt}`;
      return {mawb,verified:applied,serverSaved:applied,status:applied?movement.status:'',
        error:attempt.backendCronError};
    }
    return {mawb,verified:true,serverSaved:false,status:movement.status,error:''};
  }
  // An upstream failure must NEVER re-save a stale entire shipment. Only
  // append retry metadata, preserving the latest operator and airline data.
  await sql`UPDATE mayavi_shipments
    SET data=data||${JSON.stringify(patch)}::jsonb,
      version=version+1,updated_at=now()
    WHERE awb=${awb}`;
  return {mawb,verified,serverSaved:result?.serverSaved===true,
    status:verified?(result.shipment?.status||''):'',
    error:verified?'':patch.backendCronError};
}

export async function GET(request){
  if(!authorized(request))
    return Response.json({ok:false,error:'Unauthorized'},{status:401});
  const database=dbUrl(),key=cronKey();
  if(!database||!key)
    return Response.json({ok:false,error:'Background tracking unavailable'},{status:503});
  try{
    const sql=neon(database);
    // DB query replaces a browser/session-dependent /api/shipments request.
    // Filtering includes all dates of uncleared masters, not just this month.
    const candidates=await sql`SELECT awb,data,version,tracking_checked_at,updated_at
      FROM mayavi_shipments ORDER BY updated_at DESC`;
    const now=new Date();
    const all=candidates.filter(r=>!managedCarrier(r.awb)||retryDue(r.data,now.getTime()));
    // Reserve two places for overdue EK checks without expanding concurrency.
    const ekDue=activeAirlineCandidates(
      all.filter(row=>digits(row.awb).startsWith('176')),now,2);
    const regular=activeAirlineCandidates(all,now,BATCH_SIZE);
    const activeAirFrance=all.filter(row=>digits(row.awb).startsWith('057')&&isActiveMaster(row.data||{}));
    const airFranceDue=activeAirlineCandidates(all.filter(row=>digits(row.awb).startsWith('057')),now,1);
    // Reserve one slot for a stale export missing departure, even when the
    // operator already marked handover/master copy complete. Dedicated GF/CX
    // schedulers and unsupported carrier prefixes remain outside this job.
    const supportedExportPrefixes=new Set(['098','125','157','176','217','229','232','235','312','369','514','607','738','807','900','910','932','065','071','074','057','141']);
    const checkedMs=row=>Math.max(0,...[row.data?.backendCronAttemptAt,row.data?.lastChecked,row.tracking_checked_at].map(x=>Date.parse(x||'')).filter(Number.isFinite));
    const missingExport=all.filter(row=>{
      const d=row.data||{},awb=digits(row.awb);
      return supportedExportPrefixes.has(awb.slice(0,3))&&String(d.shipmentType||'').toUpperCase()==='EXPORT'
        &&exportAutoTrackingAllowed(d,now)&&!d.departureTime&&now.getTime()-checkedMs(row)>=60*60*1000;
    }).sort((a,b)=>checkedMs(a)-checkedMs(b)).slice(0,1);
    // Reserve a slot for the oldest pending BA lookup. Dashboard reads and
    // edits must not keep pushing the first server attempt into the future.
    const baDue=all.filter(row=>/^125\d{8}$/.test(digits(row.awb))&&isActiveMaster(row.data||{})
      &&(!row.data?.arrivalIsActual||row.data?.trackingError)
      &&now.getTime()-(Date.parse(row.data?.backendCronAttemptAt)||0)>=20*60*1000)
      .sort((a,b)=>(Date.parse(a.data?.backendCronAttemptAt)||0)-(Date.parse(b.data?.backendCronAttemptAt)||0))
      .slice(0,1);
    const seen=new Set();
    const selected=[...ekDue,...missingExport,...airFranceDue,...baDue,...regular].filter(row=>{
      if(seen.has(row.awb))return false;
      seen.add(row.awb);return true;
    }).slice(0,BATCH_SIZE);
    // Scheduled cron calls arrive on a Vercel deployment hostname, which may
    // be protected by SSO. Call the public production custom domain instead
    // so internal /api/track requests reach the airline adapters.
    const origin=process.env.VERCEL_ENV==='production'
      ?'https://tracker.mayavicargo.com':new URL(request.url).origin;
    // Three normal rounds use 225s. Spend at most 20s extra across
    // the four repaired carriers, retaining the existing limit for others.
    const results=[];
    let reserve=20000;
    for(let i=0;i<selected.length;i+=CONCURRENCY){
      const batch=selected.slice(i,i+CONCURRENCY);
      const extra=batch.some(r=>managedCarrier(r.awb))?reserve:0;
      reserve-=extra;
      const round=await Promise.allSettled(batch.map(row=>
        refreshOne(sql,row,origin,key,REQUEST_TIMEOUT_MS+(managedCarrier(row.awb)?extra:0))));
      for(const item of round){
        results.push(item.status==='fulfilled'?item.value:
          {verified:false,error:String(item.reason?.message||item.reason).slice(0,200)});
      }
    }
    const summary={ok:true,checkedAt:now.toISOString(),mode:'Active only (Gulf Air excluded)',
      activeAirFrance:activeAirFrance.map(row=>digits(row.awb)),
      inspected:all.length,selected:selected.length,
      verified:results.filter(x=>x.verified).length,
      failed:results.filter(x=>!x.verified).length,results};
    console.log('mayavi_active_airline_cron',JSON.stringify(summary));
    return Response.json(summary,{headers:{'Cache-Control':'no-store'}});
  }catch(e){
    console.error('mayavi_active_airline_cron_error',String(e?.message||e));
    return Response.json({ok:false,error:'Active airline refresh failed'},{status:503});
  }
}
