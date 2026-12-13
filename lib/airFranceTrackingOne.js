import {normalizeMawb} from './airlines.js';
const API='https://api.tracking.one/v1/shipments/air';
const GUEST_API='https://tracking.one/api/guest/v1/shipments/air';
const pending=new Map();
let retryAfter=0;
const digits=v=>String(v??'').replace(/\D/g,'');
const clean=v=>String(v??'').trim();
const iata=v=>{if(v&&typeof v==='object')v=v.iataCode||v.code||v.iata||v.name||'';return clean(v).toUpperCase().match(/^[A-Z]{3}$/)?.[0]||''};
const number=v=>{if(typeof v==='object')v=v?.value??v?.amount;const s=clean(v).replace(/,/g,'');return /^\d+(?:\.\d+)?(?:\s*kg)?$/i.test(s)?String(parseFloat(s)):''};
const stamp=(v,station)=>{const t=clean(v),m=t.match(/^(20\d{2}-\d{2}-\d{2})[T ](\d{2}:\d{2})(?::\d{2}(?:\.\d+)?)?([Zz]|[+-]\d{2}:?\d{2})?$/);if(!m)return{};if(m[3]){const d=new Date(t);if(!Number.isNaN(d.getTime())){const p=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(d).map(x=>[x.type,x.value]));return{date:p.year+'-'+p.month+'-'+p.day,time:p.hour+':'+p.minute,zone:'IST'}}}return{date:m[1],time:m[2],zone:station==='DEL'?'IST':'LOCAL'}};
function awbs(s){
 return ['number','awb','awbNumber','airWaybill','airWaybillNumber','mawb','trackingNumber','shipmentNumber','reference']
   .map(key=>digits(s?.[key])).filter(value=>value.length===11);
}
export function parseAirFranceGuest(obj,mawb){
 if(obj?.success===false||(obj?.statusCode&&obj.statusCode!=='OK'))return null;
 const s=obj?.shipment;
 const wanted=digits(mawb),identified=awbs(s);
 if(!/^057\d{8}$/.test(wanted)||!s||typeof s!=='object'||
    !(identified.length?identified:awbs(obj)).includes(wanted)||
    identified.some(value=>value!==wanted)||
    (s.carrier?.code&&clean(s.carrier.code).toUpperCase()!=='AF'))return null;
 const locations=new Map((Array.isArray(s.locations)?s.locations:[]).map(item=>[item.id,iata(item.iata)]));
 const airport=value=>locations.get(value)||iata(value);
 const legs=Array.isArray(s.routeSegments)?[...s.routeSegments].sort((a,b)=>(+a.sequence||0)-(+b.sequence||0)):[];
 const first=legs[0]||{},last=legs.at(-1)||{};
 const origin=airport(s.departure?.location||first.departure?.location),destination=airport(s.arrival?.location||last.arrival?.location);
 if(!origin||!destination)return null;
 const final=legs.findLast(x=>airport(x.arrival?.location)===destination)||{};
 const depLeg=legs.find(x=>airport(x.departure?.location)===origin)||{};
 const originDep=depLeg.departure||s.departure||{},finalDep=final.departure||{},finalOrigin=airport(finalDep.location);
 const rootArr=airport(s.arrival?.location)===destination?s.arrival:{};
 const arr=final.arrival||{},arrivalScheduled=arr.estimated||arr.scheduled||rootArr.estimated||rootArr.scheduled;
 const originActual=stamp(originDep.actual,origin),finalActual=stamp(finalDep.actual,finalOrigin);
 const finalDeparted=Boolean(finalOrigin&&airport(arr.location)===destination&&finalActual.date&&finalActual.time);
 const dep=finalDeparted?finalDep:originDep,depOrigin=finalDeparted?finalOrigin:origin;
 const cargo=s.cargo||{},pieces=number(cargo.pieces),weight=number(cargo.weightKg??(String(cargo.weightUnit||'').toUpperCase()==='KG'?cargo.weight:undefined));
 const at=stamp(arr.actual||rootArr.actual,destination);
 const dt=stamp(dep.actual||dep.estimated||dep.scheduled,depOrigin),eta=stamp(arrivalScheduled,destination);
 const arrivedPieces=number(cargo.arrivedPieces);
 const partial=/^(PART ARRIVED|PARTIALLY ARRIVED|PARTIAL ARRIVAL)$/.test(clean(s.status).replace(/_/g,' ').toUpperCase())||
   (Number(pieces)>0&&Number(arrivedPieces)>0&&Number(arrivedPieces)<Number(pieces));
 const raw=clean(s.status).toUpperCase().replace(/_/g,' ');
 const actualCargo=!partial&&/^(DELIVERED|ARRIVED|NOTIFIED|RECEIVED FROM FLIGHT|RCF|DLV)$/.test(raw)&&!!at.date;
 const status=partial?'PART ARRIVED':actualCargo?(/DELIVERED|DLV/.test(raw)?'DELIVERED':'ARRIVED'):/OFFLOAD|DELAY/.test(raw)?'DELAYED':finalDeparted?'DEPARTED':(originActual.date||/TRANSIT|EN ROUTE|DEPART|ARRIV/.test(raw))?'IN TRANSIT':/BOOK|ACCEPT|RCS/.test(raw)?'BOOKED':'TRACKING';
 const flightNo=clean(final.transport?.number).toUpperCase().replace(/\s/g,'');
 const flightDate=clean(finalDep.scheduled||finalDep.estimated||finalDep.actual).match(/^20\d{2}-\d{2}-\d{2}/)?.[0]||'';
 const flightSchedule=legs.flatMap(leg=>{
   const from=airport(leg.departure?.location),to=airport(leg.arrival?.location);
   const flight=clean(leg.transport?.number).toUpperCase().replace(/\s/g,'');
   const scheduled=leg.departure?.scheduled||leg.departure?.estimated;
   const day=clean(scheduled||leg.departure?.actual).slice(0,10);
   if(!from||!to||!flight||!day)return [];
   const departure=stamp(scheduled,from);
   return [{origin:from,destination:to,flightNo:flight,departureDate:day,pieces:number(leg.cargo?.pieces),
     departureTime:departure.time||'',departureTimeZone:departure.zone||'',
     departureIstDate:departure.zone==='IST'?departure.date:'',
     flightStatus:clean(leg.bookingStatus||leg.status).toUpperCase()}];
 });
 const airFranceEvents=(Array.isArray(s.events)?s.events:[]).flatMap(event=>{
   const eventCode=clean(event.code).toUpperCase();
   if(!/^(DEP|ARR|RCF|DLV)$/.test(eventCode))return [];
   const location=airport(event.location||(eventCode==='DEP'?event.departure?.location:event.arrival?.location));
   const actual=stamp(event.dateTime?.actual,location);
   if(!location||!actual.date)return [];
   const flight=clean(event.transport?.number).toUpperCase().replace(/\s/g,'');
   const day=clean(event.departure?.estimated).match(/^20\d{2}-\d{2}-\d{2}/)?.[0];
   const matchingLegs=flightSchedule.filter(leg=>leg.flightNo===flight&&
     (eventCode==='DEP'?leg.origin:leg.destination)===location);
   const matched=matchingLegs.length===1?matchingLegs[0]:null;
   return [{eventCode,location,...actual,flightNo:flight,flightDate:day||matched?.departureDate,
     destination:airport(event.arrival?.location)||matched?.destination,pieces:number(event.cargo?.pieces)}];
 });
 if(!pieces&&!weight&&!flightNo&&!at.date&&!dt.date&&!airFranceEvents.length)return null;
 return {mawb,carrierCode:'AF',airlineName:'Air France Cargo',origin,destination,via:[...new Set(legs.map(x=>airport(x.arrival?.location)).filter(x=>x&&x!==origin&&x!==destination))].join(' / '),
 pieces,bags:pieces,weight,flightNo,flightDate,flightSchedule,airFranceEvents,
 departureDate:dt.date||'',departureTime:dt.time||'',departureTimeZone:dt.zone||'',departureOrigin:depOrigin,departureIsActual:!!dep.actual&&!!dt.date,
 finalDepartureOrigin:finalOrigin,finalDepartureDestination:destination,finalDepartureIsActual:finalDeparted,finalDepartureDate:finalActual.date||'',finalDepartureTime:finalActual.time||'',finalDepartureTimeZone:finalActual.zone||'',
 originDepartureDate:originActual.date||'',originDepartureTime:originActual.time||'',originDepartureTimeZone:originActual.zone||'',
 finalFlightNo:flightNo,finalFlightDate:flightDate,airFranceFinalLegVerified:Boolean(finalOrigin&&airport(arr.location)===destination),arrivalVerifiedAbsent:false,
 arrivalDate:(actualCargo?at:eta).date||'',arrivalTime:(actualCargo?at:eta).time||'',arrivalTimeZone:(actualCargo?at:eta).zone||'',arrivalIsActual:actualCargo,arrivalEstimate:!actualCargo&&!!eta.date,
 scheduledArrivalDate:eta.date||'',scheduledArrivalTime:eta.time||'',scheduledArrivalTimeZone:eta.zone||'',
 ...(actualCargo?{actualArrivalDate:at.date,actualArrivalTime:at.time,actualArrivalTimeZone:at.zone}:{}),
 ...(arrivedPieces?{arrivedPieces,remainingPieces:pieces?String(Math.max(0,Number(pieces)-Number(arrivedPieces))):''}:{}),
 status,source:'Tracking One AWB-matched live carrier data (Air France)',arrivalTimeSource:actualCargo?'Tracking One final cargo status and destination actual time':'Tracking One destination ETA',
 bookingDate:stamp(s.bookingDate||s.bookedAt,origin).date||''};
}
async function lookup(mawb,token){
 const access=token?'authenticated':'guest';
 try{
 const url=(token?API:GUEST_API)+'?'+new URLSearchParams({number:mawb});
 const headers={accept:'application/json',...(token?{authorization:'Bearer '+token}:{})};
 const res=await fetch(url,{headers,cache:'no-store',signal:AbortSignal.timeout(12000)});
 if(!res.ok){
   if(res.status===429){
     const header=res.headers.get('retry-after');
     const seconds=header&&/^\d+$/.test(header)?Number(header)*1000:NaN;
     const until=header?Date.parse(header):NaN;
     retryAfter=Number.isFinite(seconds)?Date.now()+seconds:
       Number.isFinite(until)?until:Date.now()+60_000;
   }
   return{ok:false,reason:'Tracking One HTTP '+res.status,debug:{http:res.status,access}};
 }
 const obj=await res.json(),shipment=parseAirFranceGuest(obj,mawb);
 return shipment?{ok:true,shipment,debug:{http:res.status,awbMatched:true,access}}:{ok:false,reason:'Tracking One did not provide AWB-verified fields',debug:{http:res.status,access,statusCode:obj?.statusCode||'',shipmentKeys:Object.keys(obj?.shipment||{}).slice(0,25),rootKeys:Object.keys(obj||{}).slice(0,25)}};
 }catch(e){return{ok:false,reason:'Tracking One request: '+String(e?.name||'failed'),debug:{access}}}
}

export async function trackAirFranceGuest(input){
 const mawb=normalizeMawb(input);
 if(!mawb?.startsWith('057-'))return{ok:false,reason:'INVALID AF AWB'};
 if(Date.now()<retryAfter)return{ok:false,reason:'Tracking One rate-limit cooldown',debug:{http:429}};
 if(!pending.has(mawb))pending.set(mawb,(async()=>{
   const token=process.env.TRACKING_ONE_API_KEY;
   const primary=await lookup(mawb,token);
   if(primary.ok||!token||primary.debug?.http===429||Date.now()<retryAfter)return primary;
   const guest=await lookup(mawb,undefined);
   return guest.ok?guest:{...guest,debug:{...guest.debug,authenticatedFailure:primary.reason,authenticatedHttp:primary.debug?.http}};
 })().finally(()=>pending.delete(mawb)));
 return pending.get(mawb);
}
