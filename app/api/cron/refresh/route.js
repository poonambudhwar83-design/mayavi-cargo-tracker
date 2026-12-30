import { managedCarrier } from '../../../../lib/carrierRefresh.js';
import { atlasMovement } from '../../../../lib/atlasMovement.js';
import { createHash } from 'node:crypto';
import { refreshScope } from '../../../../lib/autoRefreshScope.js';
import { enforceSaudiaArrivalEvidence } from '../../../../lib/saudiaTransitGuard.js';
import { importMailSixHoursBefore } from '../../../../lib/importEtaTimeline.js';
import { saudiaRcsProvisionalMailTime } from '../../../../lib/saudiaProvisionalMail.js';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export const maxDuration=300;

function digits(v=''){return String(v||'').replace(/\D/g,'')}
function normalize(v=''){const d=digits(v);return d.length===11?`${d.slice(0,3)}-${d.slice(3)}`:''}
function shipmentTypeOf(value=''){const t=String(value||'').trim().toUpperCase();return t==='OTHER_COUNTRIES_IMPORT'?'OTHER_COUNTRIES_IMPORT':t==='OTHER_COUNTRIES'?'OTHER_COUNTRIES':t==='EXPORT'?'EXPORT':'IMPORT'}
function pad(v){return String(v).padStart(2,'0')}
function dateTimeValue(date='',time=''){
  const dm=String(date).match(/^(\d{4})-(\d{2})-(\d{2})$/),tm=String(time).match(/^(\d{1,2}):(\d{2})/);
  if(!dm||!tm)return null;
  const d=new Date(Number(dm[1]),Number(dm[2])-1,Number(dm[3]),Number(tm[1]),Number(tm[2]),0,0);
  return Number.isFinite(d.getTime())?d:null;
}
function formatTime12(value=''){
  const m=String(value||'').match(/^(\d{1,2}):([0-5]\d)$/);if(!m)return value||'';
  const h=Number(m[1]);return `${pad(h%12||12)}:${m[2]} ${h>=12?'PM':'AM'}`;
}
function mailTimeFrom(date='',time=''){return importMailSixHoursBefore(date,time)}
function isFiveAirline(mawb=''){return /^(098|157|160|176|910)-/.test(String(mawb||''));}
function isAirIndia(mawb=''){return /^098-/.test(String(mawb||''));}
function airportCode(value=''){const m=String(value||'').toUpperCase().match(/\b([A-Z]{3})\b/);return m?.[1]||''}
function explicitMovementStation(row={}){
  for(const value of [row.arrivalStation,row.arrivalAirport,row.currentLocation,row.lastLocation,row.eventStation,row.deliveryStation,row.airport,row.location]){
    const code=airportCode(value);if(code)return code;
  }
  return'';
}
function explicitViaForStatus(row={}){
  const origin=airportCode(row.origin),destination=airportCode(row.destination);
  for(const value of [row.via,row.transitAirport,row.routeVia,row.connectionAirport,row.hub,row.departureDestination]){
    const code=airportCode(value);if(code&&code!==origin&&code!==destination)return code;
  }
  return'';
}
function businessStatus(raw='',timingStatus='',arrivalIsActual=false,mawb='',row={}){
  const s=String(raw||'').toUpperCase();

  if(mawb.startsWith('369-') && s)return s;
  // AIR INDIA: official Activity View movement always wins over ETA/timing calculations.
  // Keep actual Activity View stages: Manifested, Build Up, FOW, Accepted, Executed, Booked
  // Departed = IN TRANSIT
  // Arrived/Delivered = ARRIVED
  if(mawb.startsWith('229-')&&s.includes('PART LOAD'))return'PART LOAD';
  // Kuwait Cargo confirmed a full direct KWI -> DEL uplift. Do not remap
  // verified DEPARTED to IN TRANSIT during the 10-minute backend refresh.
  if(mawb.startsWith('229-')&&row.kuwaitCargoDepartureConfirmed===true
    &&airportCode(row.origin)==='KWI'&&airportCode(row.destination)==='DEL'
    &&!explicitViaForStatus(row)
    &&(s==='DEPARTED'||s==='IN TRANSIT'||s==='DEP'))return'DEPARTED';
  if(isAirIndia(mawb)){
    if(s.includes('PART ARRIVED'))return'PART ARRIVED';
    if(s.includes('PART DEPARTED'))return'PART DEPARTED';
    if(s.includes('PART OFFLOADED'))return'PART OFFLOADED';
    if(s.includes('OFFLOAD'))return'OFFLOADED';
    if(['MANIFESTED','BUILD UP','EXECUTED','ACCEPTED','FREIGHT ON HAND','DEPARTED'].includes(s))return s;
    if(s.includes('PART ARRIVED'))return'PART ARRIVED';
    if(s.includes('DELIVER'))return'DELIVERED';
    if(s.includes('ARRIVED')||s.includes('DESTINATION')||s.includes('LANDED')||s.includes('RCF')){
    const destination=airportCode(row.destination),station=explicitMovementStation(row),via=explicitViaForStatus(row);
    if(destination&&((station&&station!==destination)||(!station&&via&&airportCode(row.departureDestination)===via)))return'IN TRANSIT';
    return'ARRIVED';
  }
    if(s.includes('IN TRANSIT')||s.includes('TRANSIT')||s.includes('DEPART')||s.includes('AIRBORNE')||s.includes('IN FLIGHT')||s==='DEP')return'IN TRANSIT';
    if(s.includes('MANIFEST')||s.includes('ACCEPT')||s.includes('BUILT')||s.includes('EXECUT')||s.includes('BOOK'))return'BOOKED';
    return'BOOKED';
  }

  if(s.includes('PART ARRIVED'))return'PART ARRIVED';
  if(s.includes('DELIVER'))return'DELIVERED';
  // Verified Thai destination RCF takes precedence over saved BKK transit-leg metadata.
  if(normalize(mawb).startsWith('217-')&&arrivalIsActual===true&&airportCode(row.destination)&&s==='ARRIVED')return'ARRIVED';
  if(s.includes('DELAY')||s.includes('LATE'))return'DELAYED';
  if(isFiveAirline(mawb)&&!arrivalIsActual&&(s.includes('ARRIVED')||s.includes('DESTINATION')||s.includes('LANDED')||s.includes('RCF')))return'IN TRANSIT';
  if(s.includes('ARRIVED')||s.includes('DESTINATION')||s.includes('LANDED')||s.includes('RCF')){
    const destination=airportCode(row.destination),station=explicitMovementStation(row),via=explicitViaForStatus(row);
    if(destination&&((station&&station!==destination)||(!station&&via&&airportCode(row.departureDestination)===via)))return'IN TRANSIT';
    return'ARRIVED';
  }
  if(s.includes('IN TRANSIT')||s.includes('TRANSIT')||s.includes('DEPART')||s.includes('AIRBORNE')||s.includes('IN FLIGHT')||s==='DEP')return'IN TRANSIT';
  if(timingStatus==='EARLY'||s.includes('EARLY'))return'EARLY ARRIVAL';
  if(timingStatus==='DELAYED')return'DELAYED';
  return'BOOKED';
}
function decorateTiming(existing={},incoming={}){
  // Background refresh must clear stale 24 Oct Saudia RCS arrivals too;
  // never resurrect a historic flight time from an existing DB row.
  incoming=enforceSaudiaArrivalEvidence({...existing,...incoming});
  const shipmentType=shipmentTypeOf(incoming.shipmentType||existing.shipmentType);
  const mawb=normalize(incoming.mawb||existing.mawb||incoming.awb||existing.awb)||incoming.mawb||existing.mawb||'';
  const clearArrival=incoming.arrivalVerifiedAbsent===true;
  const clearUnverifiedEta=clearArrival&&(mawb.startsWith('065-')||isAirIndia(mawb));
  const scheduledArrivalDate=clearUnverifiedEta?'':(incoming.scheduledArrivalDate||existing.scheduledArrivalDate||(mawb.startsWith('369-')?'':incoming.arrivalDate||existing.arrivalDate)||'');
  const scheduledArrivalTime=clearUnverifiedEta?'':(incoming.scheduledArrivalTime||existing.scheduledArrivalTime||(mawb.startsWith('369-')?'':incoming.arrivalTime||existing.arrivalTime)||'');
  const arrivalDate=clearArrival?'':(incoming.arrivalDate||existing.arrivalDate||'');
  const arrivalTime=clearArrival?'':(incoming.arrivalTime||existing.arrivalTime||'');
  const incomingActualKnown=Object.prototype.hasOwnProperty.call(incoming,'arrivalIsActual');
  const arrivalIsActual=clearArrival?false:(incomingActualKnown?incoming.arrivalIsActual===true:existing.arrivalIsActual===true);
  const planned=dateTimeValue(scheduledArrivalDate,scheduledArrivalTime),current=dateTimeValue(arrivalDate,arrivalTime);
  let timingDeltaMinutes=null,timingStatus='';
  if(planned&&current&&(!mawb.startsWith('369-')||arrivalIsActual)){timingDeltaMinutes=Math.round((current-planned)/60000);timingStatus=timingDeltaMinutes>60?'DELAYED':timingDeltaMinutes<-60?'EARLY':'ON TIME';}
  const combined={...existing,...incoming,mawb,shipmentType,arrivalDate,arrivalTime,arrivalIsActual};
  let status=businessStatus(incoming.status||existing.status||'',timingStatus,arrivalIsActual,mawb,combined);
  if(!isAirIndia(mawb)&&isFiveAirline(mawb)&&!arrivalIsActual&&(arrivalDate||arrivalTime)&&status==='BOOKED')status='IN TRANSIT';
  return {...existing,...incoming,mawb,shipmentType,scheduledArrivalDate,scheduledArrivalTime,arrivalDate,arrivalTime,arrivalIsActual,timingDeltaMinutes,timingStatus,status,mailTime:['IMPORT','OTHER_COUNTRIES_IMPORT'].includes(shipmentType)?(mailTimeFrom(arrivalDate,arrivalTime)||saudiaRcsProvisionalMailTime({...combined,status})):'',mailSent:['IMPORT','OTHER_COUNTRIES_IMPORT'].includes(shipmentType)?Boolean((incoming.mailSent??existing.mailSent)===true):undefined};
}
async function readJson(res){try{return await res.json()}catch{return null}}
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function cronInternalKey(){
  const configured=process.env.MAYAVI_ADMIN_KEY||process.env.CRON_SECRET||'';
  if(configured)return configured;
  const url=process.env.DATABASE_URL||process.env.POSTGRES_URL||process.env.NEON_DATABASE_URL||process.env.DATABASE_URL_UNPOOLED||'';
  return url?createHash('sha256').update(`mayavi-cron|${url}`).digest('hex'):'';
}

function retryDelay(attempt){
  // 1.25s, 2.5s, 5s. Keeps one temporary Vercel/Neon/SAL failure
  // from cancelling the whole hourly refresh cycle.
  return Math.min(5000,1250*(2**attempt));
}
async function fetchJsonWithRetry(url,options={},attempts=3,label='request'){
  let lastError='';
  for(let i=0;i<attempts;i+=1){
    try{
      const res=await fetch(url,{...options,cache:'no-store'});
      const data=await readJson(res);
      if(res.ok)return{res,data,attempt:i+1};

      lastError=data?.trackingError||data?.error||`${label} HTTP ${res.status}`;
      const retryable=res.status===408||res.status===425||res.status===429||res.status>=500;
      if(data?.notFound&&/^Tracking (125|176)-/.test(label))return {res,data,attempt:i+1};
      if(!retryable||i===attempts-1)break;
    }catch(e){
      lastError=e?.message||String(e);
      if(i===attempts-1)break;
    }
    await sleep(retryDelay(i));
  }
  throw new Error(`${label} failed after ${attempts} attempt${attempts===1?'':'s'}: ${lastError||'unknown error'}`);
}

export async function GET(request){
  const secret=process.env.CRON_SECRET;
  if(secret&&request.headers.get('authorization')!==`Bearer ${secret}`)return Response.json({ok:false,error:'Unauthorized'},{status:401});
  // Vercel schedules call the deployment hostname, which can be protected
  // by SSO. Use the unprotected custom production domain for self-requests.
  const origin=process.env.VERCEL_ENV==='production'
    ?'https://tracker.mayavicargo.com':new URL(request.url).origin;
  const internalKey=cronInternalKey();
  const internalHeaders=internalKey?{'x-mayavi-internal-key':internalKey}:{};

  // Previously one temporary /api/shipments 503 aborted the entire cron run.
  // Retry the shared list before giving up, so a transient DB/function error
  // does not postpone movement updates until the next hourly schedule.
  let shipmentsCall;
  try{
    shipmentsCall=await fetchJsonWithRetry(`${origin}/api/shipments`,{headers:internalHeaders},4,'Shipment list');
  }catch(e){
    console.error('mayavi_air_cron_list_error',String(e?.message||e));
    return Response.json({ok:false,error:e?.message||'Could not read shipments',retryExhausted:true},{status:503});
  }
  const shipments=shipmentsCall.data;
  if(!shipments?.ok)return Response.json({ok:false,error:shipments?.error||'Could not read shipments',retryExhausted:true},{status:503});

  const allRows=(shipments.rows||[]).map(r=>r?.data||{}).filter(r=>normalize(r.mawb||r.awb));
  const checkedAt=new Date();
  const selected=allRows.map(row=>({row,scope:refreshScope(row,checkedAt)}));
  const saudiaRapid=new URL(request.url).pathname==='/api/cron/saudia';
  // Airline polling is limited to the Active sheet; cleared/archived masters
  // continue to be displayed and remain editable but do not trigger carrier calls.
  // Dedicated CX cron owns Cathay: do not launch duplicate full browser probes
  // from this shared two-hour catch-up job while CX is unavailable.
  const rows=selected.filter(item=>(item.scope==='ACTIVE'||(item.scope==='CLEARED_RECENT'&&shipmentTypeOf(item.row.shipmentType)==='EXPORT'))&&
    // The bounded active-airlines job owns these retries. Avoid a second
    // unbounded Promise.all of browser launches on the catch-up schedule.
    !managedCarrier(normalize(item.row.mawb||item.row.awb))&&
    !normalize(item.row.mawb||item.row.awb).startsWith('160-')&&
    !normalize(item.row.mawb||item.row.awb).startsWith('072-')&&
    (!saudiaRapid||normalize(item.row.mawb||item.row.awb).startsWith('065-'))).map(item=>item.row);
  const scopeCounts={
    active:selected.filter(item=>item.scope==='ACTIVE').length,
    recentlyCompleted:selected.filter(item=>item.scope==='CLEARED_RECENT').length,
    skippedArchived:selected.filter(item=>item.scope==='SKIP').length
  };
  console.log('mayavi_air_cron_started',JSON.stringify({selected:rows.length,scopeCounts,at:new Date().toISOString()}));
  const refreshExisting=async existing=>{
    const mawb=normalize(existing.mawb||existing.awb);
    let track=null,trackAttempts=0,trackError='';

    try{
      // Saudia gets one extra attempt because its SAL chronology may briefly
      // lag or time out while FOW/flight cards are being published.
      const call=await fetchJsonWithRetry(
        `${origin}/api/track`,
        {method:'POST',headers:{'content-type':'application/json',...internalHeaders},body:JSON.stringify({mawb,currentShipment:existing})},
        mawb.startsWith('065-')?3:2,
        `Tracking ${mawb}`
      );
      track=call.data;
      trackAttempts=call.attempt;
    }catch(e){
      trackError=e?.message||String(e);
    }

    // Active-airlines writes failure metadata against a version. Never
    // re-save the pre-request snapshot after a failed BA or EK lookup.
    if(/^(125|176)-/.test(mawb)&&!track?.ok){
      return {mawb,status:existing.status,shipmentType:existing.shipmentType,
        trackingSucceeded:false,trackingAttempts:trackAttempts,saveAttempts:0,
        error:track?.trackingError||trackError};
    }
    // FZ /api/track owns the versioned save. Never replay the pre-fetch snapshot.
    if(mawb.startsWith('141-')){
      return {mawb,status:track?.shipment?.status||existing.status,shipmentType:existing.shipmentType,
        trackingSucceeded:Boolean(track?.ok&&track.serverSaved),trackingAttempts:trackAttempts,saveAttempts:0};
    }
    let next;
    if(track?.ok&&track.shipment){
      next=decorateTiming(existing,{...(mawb.startsWith('369-')?atlasMovement(existing,track.shipment):track.shipment),mawb,shipmentType:shipmentTypeOf(existing.shipmentType),clientName:existing.clientName||existing.client||'',enteredBy:existing.enteredBy||'',enteredByUsername:existing.enteredByUsername||'',enteredAt:existing.enteredAt||'',mailSent:existing.mailSent===true,lastChecked:new Date().toISOString(),trackingError:'',manualHint:'',backendAutoRefresh:true,backendAutoRefreshAttempts:trackAttempts||1,backendOcrUsed:Boolean(track.screenshotOcrUsed),backendScreenshotCaptured:Boolean(track.screenshotCaptured)});
    }else{
      next=decorateTiming(existing,{mawb,status:existing.status||'BOOKED',lastChecked:new Date().toISOString(),trackingError:trackError||track?.trackingError||track?.error||'Auto refresh failed',backendAutoRefresh:true,backendAutoRefreshAttempts:trackAttempts||0});
    }

    const saveCall=await fetchJsonWithRetry(
      `${origin}/api/shipments`,
      {method:'POST',headers:{'content-type':'application/json',...internalHeaders},body:JSON.stringify({rows:[next]})},
      3,
      `Save ${mawb}`
    );
    const saved=saveCall.data;
    if(!saved?.ok)throw new Error(saved?.error||'Save failed');

    return {mawb,status:next.status||'',shipmentType:next.shipmentType,trackingSucceeded:Boolean(track?.ok&&track?.shipment),trackingAttempts:trackAttempts||0,saveAttempts:saveCall.attempt,backendOcrUsed:Boolean(next.backendOcrUsed)};

  };
  // Archived BA export masters with missing weight get weight-only retry.
  // Never move them back to Active or overwrite handover/master-copy flags.
  const baMissingWeight=saudiaRapid?[]:allRows.filter(r=>normalize(r.mawb||r.awb).startsWith('125-')&&shipmentTypeOf(r.shipmentType)==='EXPORT'&&r.handoverDone===true&&r.masterCopyReceived===true&&(!r.weight||Number(r.weight)===0)).slice(0,12);
  const baWeightResults=[];
  // Respect provider throttling; defer remaining masters to the next scheduled run.
  for(const row of baMissingWeight.slice(0,3)){
    try{const value=await fetchJsonWithRetry(origin+'/api/track?mawb='+encodeURIComponent(normalize(row.mawb||row.awb))+'&baWeightOnly=true',{headers:internalHeaders},1,'BA weight-only');baWeightResults.push({status:'fulfilled',value});}
    catch(error){baWeightResults.push({status:'rejected',reason:String(error?.message||error)});if(/429/.test(String(error?.message||error)))break;}
  }
  console.log('mayavi_ba_missing_weight_retry',baMissingWeight.length,baWeightResults.filter(x=>x.status==='fulfilled').length);
  const importRows=rows.filter(r=>shipmentTypeOf(r.shipmentType)==='IMPORT');
  const exportRows=rows.filter(r=>shipmentTypeOf(r.shipmentType)==='EXPORT');
  const privateRows=rows.filter(r=>['OTHER_COUNTRIES','OTHER_COUNTRIES_IMPORT'].includes(shipmentTypeOf(r.shipmentType)));
  const importResults=await Promise.allSettled(importRows.map(refreshExisting));
  const exportResults=await Promise.allSettled(exportRows.map(refreshExisting));
  const privateResults=await Promise.allSettled(privateRows.map(refreshExisting));
  const results=[...importResults,...exportResults,...privateResults];

  const ok=results.filter(r=>r.status==='fulfilled').map(r=>r.value);
  const failed=results.filter(r=>r.status==='rejected').map(r=>String(r.reason?.message||r.reason||'Failed'));
  const verified=ok.filter(r=>r.trackingSucceeded).length;
  console.log('mayavi_air_cron_complete',JSON.stringify({selected:rows.length,saved:ok.length,verified,failed:failed.length,at:new Date().toISOString()}));
  return Response.json({
    ok:true,
    shipmentListAttempts:shipmentsCall.attempt,
    scopeCounts,
    selected:rows.length,
    refreshed:ok.length,
    verified,
    failed:failed.length,
    results:ok,
    errors:failed
  });
}
