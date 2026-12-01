import {createHash,timingSafeEqual} from 'node:crypto';
import {neon} from '@neondatabase/serverless';
import {exportAutoTrackingAllowed} from '../../../../lib/autoRefreshScope.js';
import {safeAirlineMovementPatch} from '../../../../lib/activeAirlineCron.js';
import {mergePartMail,mergePartCustoms} from '../../../../lib/partMail.js';
import {readableGulfFailure} from '../../../../lib/gulfAirDiagnostics.js';
import {trackFlightScheduleFast} from '../../../../lib/flightStatusSnapshot.js';
import {localAirportTimeToIst} from '../../../../lib/exportIst.js';

export const runtime='nodejs';
export const dynamic='force-dynamic';
export const maxDuration=300;
const digits=v=>String(v||'').replace(/\D/g,'');
const databaseUrl=()=>process.env.DATABASE_URL||process.env.POSTGRES_URL||
  process.env.NEON_DATABASE_URL||process.env.DATABASE_URL_UNPOOLED||'';
const cronKey=()=>process.env.MAYAVI_ADMIN_KEY||process.env.CRON_SECRET||
  (databaseUrl()?createHash('sha256').update('mayavi-cron|'+databaseUrl()).digest('hex'):'');
function authorized(request){
  const secret=process.env.CRON_SECRET;
  if(!secret)return false;
  const expected=Buffer.from('Bearer '+secret);
  const actual=Buffer.from(request.headers.get('authorization')||'');
  return expected.length===actual.length&&timingSafeEqual(expected,actual);
}

const dateOk=v=>/^20\d{2}-\d{2}-\d{2}$/.test(String(v||''))&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
const timeOk=v=>/^([01]\d|2[0-3]):[0-5]\d$/.test(String(v||''));
const airport=v=>/^[A-Z]{3}$/.test(String(v||''))?v:'';
const nextDay=d=>new Date(Date.parse(d+'T00:00:00Z')+86400000).toISOString().slice(0,10);
const istMs=(d,t)=>Date.parse(d+'T'+t+':00+05:30');
function gulfEtaInput(data={},now=new Date()){
  if(data.arrivalIsActual===true||/^(ARRIVED|DELIVERED|CANCELLED|CANCELED|OFFLOADED|RESCHEDULED)$/.test(String(data.status||'').toUpperCase())||data.isPartLoad===true||data.partLoad===true||(Array.isArray(data.partShipments)&&data.partShipments.length>0))return null;
  const flightNo=String(data.flightNo||'').toUpperCase().replace(/[\s-]/g,''),date=String(data.flightDate||''),destination=airport(data.destination);
  // A multi-leg AWB must explicitly identify its final departure airport.
  // Do not use the initial DOH/DEL origin for the final Bahrain flight.
  const origin=airport(data.finalDepartureOrigin)||(data.origin==='BAH'&&(!data.via||data.via==='BAH')?'BAH':'');
  if(!/^GF\d{1,4}$/.test(flightNo)||!dateOk(date)||!origin||!destination||origin===destination)return null;
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
  const offset=(Date.parse(date)-Date.parse(today))/86400000;
  if(offset< -1||offset>2)return null;
  return {flightNo,date,origin,destination};
}
function arrivalPatch(input,flight,now=new Date()){
  if(!input||!flight?.ok||flight.departureDate!==input.date||flight.departureOrigin!==input.origin||flight.departureDestination!==input.destination)return null;
  if(flight.flightNo&&String(flight.flightNo).replace(/[\s-]/g,'').toUpperCase().replace(/^GF0+/,'GF')!==input.flightNo.replace(/^GF0+/,'GF'))return null;
  if(/CANCEL|DIVERT/i.test(String(flight.status||'')))return null;
  const time=flight.arrivalTime||flight.scheduledArrivalTime,day=flight.arrivalDate||flight.scheduledArrivalDate;
  if(!dateOk(day)||!timeOk(time)||!timeOk(flight.departureTime)||![input.date,nextDay(input.date)].includes(day))return null;
  const az=String(flight.arrivalTimeZone||flight.scheduledArrivalTimeZone||'LOCAL').toUpperCase(),dz=String(flight.departureTimeZone||'LOCAL').toUpperCase();
  const convert=(d,t,a,z)=>{
    if(!['IST','LOCAL','UTC','GMT','Z'].includes(z))return null;
    if(z==='LOCAL')return localAirportTimeToIst(d,t,a);
    if(z==='IST')return {date:d,time:t};
    const n=new Date(Date.parse(d+'T'+t+':00Z')+19800000).toISOString();return {date:n.slice(0,10),time:n.slice(11,16)};
  };
  const dep=convert(input.date,flight.departureTime,input.origin,dz);
  let arr=convert(day,time,input.destination,az);
  if(!dep||!arr)return null;
  // Some dated flight sources use the departure date for an overnight arrival.
  let elapsed=istMs(arr.date,arr.time)-istMs(dep.date,dep.time);
  if(elapsed<=0&&day===input.date){arr=convert(nextDay(day),time,input.destination,az);if(!arr)return null;elapsed=istMs(arr.date,arr.time)-istMs(dep.date,dep.time);}
  if(elapsed<20*60000||elapsed>20*3600000)return null;
  const source=String(flight.arrivalTimeSource||flight.source||'Dated flight schedule').slice(0,180);
  const aircraftActual=flight.arrivalIsActual===true;
  const flightKey=input.flightNo+'|'+input.date+'|'+input.origin+'|'+input.destination;
  return {arrivalDate:arr.date,arrivalTime:arr.time,arrivalTimeZone:'IST',arrivalIsActual:false,arrivalEstimate:true,arrivalVerifiedAbsent:false,
    scheduledArrivalDate:arr.date,scheduledArrivalTime:arr.time,scheduledArrivalTimeZone:'IST',
    arrivalTimeSource:input.flightNo+' '+source+'; '+(aircraftActual?'actual aircraft landing only':'aircraft ETA only')+', cargo arrival/loading unconfirmed',
    arrivalSource:aircraftActual?'Verified aircraft landing; not cargo RCF':'Dated aircraft ETA; not cargo RCF',
    backendGulfAircraftActual:aircraftActual,backendGulfEtaVerifiedAt:now.toISOString(),backendGulfEtaFlight:flightKey,
    backendGulfEtaError:''};
}
async function refreshGulfEta(sql){
  // Independent from AWB lookups, so provider 429 / NO_DATA cannot block mail ETA.
  const rows=await sql`SELECT awb,version,data FROM mayavi_shipments WHERE awb LIKE '072%' AND LENGTH(awb)=11 ORDER BY COALESCE(data->>'backendGulfEtaAttemptAt','') ASC,awb ASC`;
  const now=new Date();
  const row=rows.find(r=>gulfEtaInput(r.data,now)&&(!r.data.backendGulfEtaAttemptAt||now.getTime()-Date.parse(r.data.backendGulfEtaAttemptAt)>=20*60000));
  if(!row)return {attempted:0,updated:0};
  const input=gulfEtaInput(row.data,now);
  let patch=null,error='';
  try{
    const flight=await trackFlightScheduleFast({...input,preferActualArrival:true});
    patch=arrivalPatch(input,flight,now);
    if(patch&&row.data.backendGulfAircraftActual===true&&row.data.backendGulfEtaFlight===patch.backendGulfEtaFlight&&!patch.backendGulfAircraftActual){patch=null;error='Preserved previously verified aircraft landing; current source only offers schedule';}
    if(!patch&&!error)error='No verified dated final-leg aircraft schedule';
  }catch(e){error='Flight schedule lookup unavailable';}
  const changes={backendGulfEtaAttemptAt:now.toISOString(),backendGulfEtaError:error,...(patch||{})};
  const saved=await sql`UPDATE mayavi_shipments SET data=data||${JSON.stringify(changes)}::jsonb,version=version+1,updated_at=now() WHERE awb=${row.awb} AND version=${row.version} AND COALESCE(data->>'arrivalIsActual','false')<>'true' RETURNING awb`;
  return {attempted:1,updated:patch&&saved.length?1:0,awb:row.awb,flight:input.flightNo,eta:patch?patch.arrivalDate+' '+patch.arrivalTime+' IST':null,error:saved.length?error:'Concurrent shipment update; retry next run'};
}

async function trackOne(sql,origin,key,row){
  const awb=digits(row.awb);
  const mawb=awb.slice(0,3)+'-'+awb.slice(3);
  const checkedAt=new Date().toISOString();
  let result=null,reason='';
  try{
    // Run Gulf-only lookups through the dedicated Mumbai function, instead of
    // the US-region generic tracker. This route delegates to the same shared
    // AWB-verified logic but isolates the Gulf carrier and its source region.
    const response=await fetch(origin+'/api/gulf-track',{
      method:'POST',cache:'no-store',
      headers:{'content-type':'application/json','x-mayavi-internal-key':key},
      body:JSON.stringify({mawb,currentShipment:row.data||{}}),
      signal:AbortSignal.timeout(210000)
    });
    result=await response.json().catch(()=>null);
    if(!response.ok||!result?.ok){
      const cause=result?.trackingError||result?.directAdapterError||result?.error;
      reason=readableGulfFailure(cause)||'Gulf track HTTP '+response.status;
      const diagnostic=result?.debug?.direct;
      if(reason==='[object Object]'||!reason)
        reason=readableGulfFailure(diagnostic)||'Gulf carrier did not return verified tracking details';
    }
  }catch(e){reason=readableGulfFailure(e)||'Gulf request failed';}
  const movement=result?.ok?safeAirlineMovementPatch(row.data||{},result.shipment||{}):null;
  const verified=Boolean(result?.ok&&movement);
  const patch={
    backendGulfAutoRefresh:true,backendGulfAttemptAt:checkedAt,
    backendGulfVerifiedAt:verified?checkedAt:row.data?.backendGulfVerifiedAt||'',
    backendGulfVerified:verified,
    backendGulfError:verified?'':(reason||'No AWB-verified ParcelsApp or CHAMP data'),
    backendGulfProvider:verified?String(result?.provider||'Gulf Air verified tracking'):'',
    lastChecked:checkedAt,
    trackingError:verified?'':(reason||'No current verified 072 tracking data')
  };
  if(verified&&result.serverSaved!==true){
    // Preserve operator decisions even if the adapter could not save itself.
    // The dedicated 072 cron must not reset Mail/Customs to false on refresh.
    if(Array.isArray(movement.partShipments)&&Array.isArray(row.data?.partShipments)){
      movement.partShipments=mergePartCustoms(
        mergePartMail(movement.partShipments,row.data.partShipments),row.data.partShipments);
    }
    // The airline adapter normally persists its own fully verified response.
    // This fallback may copy only airline fields, never client/admin/finance data.
    Object.assign(patch,movement);
    const oldStatus=String(row.data?.status||'').toUpperCase();
    if(['DELIVERED','ARRIVED'].includes(oldStatus)&&
      !['DELIVERED','ARRIVED'].includes(String(movement.status||'').toUpperCase())){
      for(const field of ['status','arrivalDate','arrivalTime','arrivalIsActual','arrivalEstimate'])
        delete patch[field];
    }
  }
  // On NO_DATA, overwrite only diagnostic fields. NEVER erase the previous
  // verified route, bags, weight, booking, events or cargo arrival.
  await sql`UPDATE mayavi_shipments
    SET data=data||${JSON.stringify(patch)}::jsonb,updated_at=now(),version=version+1
    WHERE awb=${awb}`;
  return {mawb,verified,serverSaved:result?.serverSaved===true,
    status:verified?String(result.shipment?.status||''):'',
    error:verified?'':patch.backendGulfError};
}
export async function GET(request){
  if(!authorized(request))return Response.json({ok:false,error:'Unauthorized'},{status:401});
  const url=databaseUrl(),key=cronKey();
  if(!url||!key)return Response.json({ok:false,error:'Missing tracker backend'},{status:503});
  try{
    const sql=neon(url);
    let eta;
    try{eta=await refreshGulfEta(sql);}catch(e){eta={attempted:0,updated:0,error:'Gulf flight ETA refresh failed'};}
    console.log('mayavi_gulf_eta_cron',JSON.stringify(eta));
    // Rotate oldest or never-checked 072 AWBs first; include previous months.
    // One request per run avoids simultaneous Chromium extraction (ETXTBSY)
    // and provider throttling. Rotate oldest attempts; missing data wins ties.
    const allCandidates=await sql`SELECT awb,data FROM mayavi_shipments
      WHERE awb LIKE '072%' AND LENGTH(awb)=11
      ORDER BY NULLIF(data->>'backendGulfAttemptAt','')::timestamptz ASC NULLS FIRST,
        CASE WHEN COALESCE(data->>'weight','')='' OR COALESCE(data->>'flightNo','')='' THEN 0 ELSE 1 END,awb ASC
      `; 
    const candidates=allCandidates.filter(row=>exportAutoTrackingAllowed(row.data)).slice(0,1);
    // Vercel cron arrives on a protected deployment hostname; that hostname
    // returns 401 for internal tracking calls. Use the public production
    // custom domain while preserving the Gulf-only 072 query.
    const origin=process.env.VERCEL_ENV==='production'
      ?'https://tracker.mayavicargo.com':new URL(request.url).origin;
    const output=[];
    for(const row of candidates){try{output.push({status:'fulfilled',value:await trackOne(sql,origin,key,row)});}catch(reason){output.push({status:'rejected',reason});}}
    const results=output.map((item,i)=>item.status==='fulfilled'?item.value:
      {mawb:candidates[i]?.awb,verified:false,error:String(item.reason?.message||item.reason).slice(0,250)});
    const summary={ok:true,checkedAt:new Date().toISOString(),eta,selected:candidates.length,
      verified:results.filter(x=>x.verified).length,failed:results.filter(x=>!x.verified).length,
      results};
    console.log('mayavi_gulf_air_cron',JSON.stringify(summary));
    return Response.json(summary,{headers:{'Cache-Control':'no-store'}});
  }catch(e){
    console.error('mayavi_gulf_air_cron_error',String(e?.message||e));
    return Response.json({ok:false,error:'Gulf Air scheduled tracking failed'},{status:503});
  }
}
