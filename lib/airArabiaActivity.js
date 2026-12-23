import {normalizeShipmentTimesToIst} from './exportIst.js';
import {importIstMoment,importMailSixHoursBefore} from './importEtaTimeline.js';

const FORM='https://cargo.airarabia.com/cargo-tracking/';
const HISTORY='https://airarabia-api.ibsplc.aero/icargo-api/g9/enterprise/v1/trackings/awbs/';
const months='JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC'.split(' ');
const digits=value=>String(value||'').replace(/\D/g,'');
const pad=n=>String(n).padStart(2,'0');

function activityRows(text){
  const rx=/\bArrived\s+(\d+)\s*(?:pcs|pieces|bags)\s+([\d,.]+)\s*kgs?(?:\s+in\s+(\S+))?\s+on\s+(G9-?\d{2,4})\s*,?\s*(\d{1,2})\s+([a-z]{3})\s+(20\d\d)\s+(\d{1,2}:\d\d)\s+at\s+([a-z]{3})\b/gi;
  return Array.from(text.matchAll(rx),([,pieces,kg,uld,flight,day,month,year,time,station])=>({
    event_type:'ARR',airport_code:station.toUpperCase(),pieces,weight:kg.replaceAll(',',''),
    flight_details:{flight_number:flight},event_details:{uld_number:uld},
    transaction_date:year+'-'+pad(months.indexOf(month.toUpperCase())+1)+'-'+pad(day)+'T'+time.padStart(5,'0')
  }));
}

function arrival(event,destination){
  const f=event.flight_details||{};
  if(!/^(ARR|ARRIVAL)$/i.test(event.event_type)||event.airport_code!==destination||
    (f.segment_destination&&f.segment_destination!==destination))return null;
  const flightNo=String(f.flight_number||'').replace(/[-\s]/g,'').toUpperCase();
  const pieces=Number(event.pieces),weight=Number(event.weight);
  if(!/^G9\d{2,4}$/.test(flightNo)||!Number.isInteger(pieces)||pieces<=0||!(weight>0&&Number.isFinite(weight)))return null;
  const stamp=(/^(arrived|actual)$/i.test(f.arrival_date_status)&&f.flight_arrival_date)||
    event.transaction_date||event.transaction_date_utc;
  const match=String(stamp).match(/^(20\d\d-\d\d-\d\d)[T ](\d\d:\d\d)(?::\d\d(?:\.\d+)?)?(Z|[+-]\d\d:?\d\d)?$/);
  if(!match||importIstMoment(match[1],match[2])===null)return null;
  let date=match[1],time=match[2];
  if(match[3]){
    const ms=Date.parse(stamp);
    if(!Number.isFinite(ms))return null;
    const ist=new Date(ms+330*60000).toISOString();
    date=ist.slice(0,10);time=ist.slice(11,16);
  }else{
    const local=normalizeShipmentTimesToIst({destination,arrivalDate:date,arrivalTime:time,arrivalTimeZone:'LOCAL'});
    if(local.arrivalTimeZone!=='IST')return null;
    date=local.arrivalDate;time=local.arrivalTime;
  }
  return {flightNo,date,time,pieces,weight,uld:String(event.event_details?.uld_number||'BULK').toUpperCase()};
}

export function parseAirArabiaActivity(payload,mawb){
  const s=payload?.shipment_summary;
  if(!/^514\d{8}$/.test(digits(mawb))||digits(s?.awb||s?.awbNumber)!==digits(mawb)||
    !/^[A-Z]{3}$/.test(s.destination)||!/^kg$/i.test(payload.unit_of_measures?.weight||'kg'))return null;
  const history=Array.isArray(payload.shipment_history)?payload.shipment_history:[];
  const events=history.flatMap(e=>typeof e==='string'?activityRows(e):e?.description&&/^(ARR|ARRIVAL)$/i.test(e.event_type)
    ?[e,...activityRows(e.description)]:[e]);
  // Repeated messages for the same flight and container are updates, not new bags.
  const loads=new Map();
  for(const event of events){
    if(!event)continue;
    const a=arrival(event,s.destination);
    if(!a)continue;
    const id=[Number(a.flightNo.slice(2)),a.date,a.uld].join('/');
    const old=loads.get(id);
    if(!old||a.pieces>old.pieces||(a.pieces===old.pieces&&a.time>old.time))loads.set(id,a);
  }
  const parts=[...loads.values()].sort((a,b)=>(a.date+a.time).localeCompare(b.date+b.time));
  const last=parts.at(-1);
  if(!last)return null;
  const pieces=parts.reduce((n,p)=>n+p.pieces,0);
  const kg=Number(parts.reduce((n,p)=>n+p.weight,0).toFixed(3));
  const total=Number(s.stated_pieces)||pieces,totalKg=Number(s.stated_weight)||kg;
  if(pieces>total||kg>totalKg+0.001)return null;
  const partial=pieces<total;
  return {mawb,origin:s.origin,destination:s.destination,airlineName:'Air Arabia Cargo',carrierCode:'G9',
    status:partial?'PART ARRIVED':'ARRIVED',sourceStatus:'ARR',flightNo:last.flightNo,
    arrivalDate:last.date,arrivalTime:last.time,arrivalTimeZone:'IST',arrivalIsActual:true,
    arrivalEstimate:false,arrivalVerifiedAbsent:false,arrivalTimeSource:'Air Arabia destination ARR',
    pieces:String(pieces),bags:String(pieces),weight:String(kg),arrivedPieces:String(pieces),arrivedWeight:String(kg),
    masterPieces:String(total),masterWeight:String(totalKg),remainingPieces:String(total-pieces),
    remainingWeight:String(Number((totalKg-kg).toFixed(3))),isPartLoad:partial,partLoad:partial,
    source:'Air Arabia Cargo official shipment history',officialTracker:FORM,airArabiaLiveVerifiedAt:new Date().toISOString()};
}

export async function officialAirArabiaArrival(mawb){
  if(!/^514-\d{8}$/.test(mawb))return null;
  const signal=AbortSignal.timeout(15000);
  // Follow the public cargo form's current AJAX configuration. Never store or log its key.
  const agent='MayaviCargoTracker/3.8 (+https://tracker.mayavicargo.com)';
  const form=await fetch(FORM,{signal,cache:'no-store',headers:{accept:'text/html','user-agent':agent}});
  if(!form.ok)throw new Error('Air Arabia form HTTP '+form.status);
  const html=await form.text();
  const key=html.match(/url:\s*trackingScriptUrl,\s*headers:\s*\{\s*['"]x-api-key['"]\s*:\s*['"]([^'"]+)['"]/i)?.[1];
  if(!key||!html.includes(HISTORY))throw new Error('Air Arabia form configuration changed');
  const response=await fetch(HISTORY+mawb,{signal,cache:'no-store',redirect:'error',
    headers:{accept:'application/json','user-agent':agent,'x-api-key':key,Origin:new URL(FORM).origin,Referer:FORM}});
  if(!response.ok)throw new Error('Air Arabia history HTTP '+response.status);
  return parseAirArabiaActivity(await response.json(),mawb);
}

export function preserveAirArabiaArrival(saved,fresh){
  const result={...fresh};
  const confirmed=row=>row.arrivalIsActual===true&&importIstMoment(row.arrivalDate,row.arrivalTime)!==null;
  if(confirmed(saved)&&(!confirmed(fresh)||(saved.sourceStatus==='ARR'&&
    (fresh.sourceStatus!=='ARR'||Number(fresh.arrivedPieces)<Number(saved.arrivedPieces))))){
    for(const key of ['arrivalDate','arrivalTime','arrivalTimeZone','arrivalTimeSource','arrivalIsActual',
      'arrivalEstimate','arrivalVerifiedAbsent','status','sourceStatus','flightNo','destination','pieces','bags','weight',
      'arrivedPieces','arrivedWeight','masterPieces','masterWeight','remainingPieces','remainingWeight','partLoad','isPartLoad','source']){
      if(saved[key]!=null)result[key]=saved[key];
    }
  }
  if(confirmed(result)&&['IMPORT','OTHER_COUNTRIES_IMPORT'].includes(saved.shipmentType||fresh.shipmentType||'IMPORT'))
    result.mailTime=importMailSixHoursBefore(result.arrivalDate,result.arrivalTime);
  return result;
}
