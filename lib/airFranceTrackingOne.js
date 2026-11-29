import {normalizeMawb} from './airlines.js';
const API='https://tracking.one/api/guest/v1/shipments/air';
const digits=v=>String(v??'').replace(/\D/g,'');
const clean=v=>String(v??'').trim();
const airport=v=>{if(v&&typeof v==='object')v=v.iataCode||v.code||v.iata||v.name||'';return clean(v).toUpperCase().match(/\b[A-Z]{3}\b/)?.[0]||''};
const number=v=>{if(typeof v==='object')v=v?.value??v?.amount;const s=clean(v).replace(/,/g,'');return /^\d+(?:\.\d+)?(?:\s*kg)?$/i.test(s)?String(parseFloat(s)):''};
const stamp=(v,station)=>{const t=clean(v),m=t.match(/^(20\d{2}-\d{2}-\d{2})[T ](\d{2}:\d{2})(?::\d{2}(?:\.\d+)?)?([Zz]|[+-]\d{2}:?\d{2})?$/);if(!m)return{};if(m[3]){const d=new Date(t);if(!Number.isNaN(d.getTime())){const p=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(d).map(x=>[x.type,x.value]));return{date:p.year+'-'+p.month+'-'+p.day,time:p.hour+':'+p.minute,zone:'IST'}}}return{date:m[1],time:m[2],zone:station==='DEL'?'IST':'LOCAL'}};
function matches(s,mawb){
 const wanted=digits(mawb);return ['number','awb','awbNumber','airWaybill','airWaybillNumber','mawb','trackingNumber','shipmentNumber','reference'].some(k=>digits(s?.[k])===wanted);
}
export function parseAirFranceGuest(obj,mawb){
 if(obj?.success===false||/NO_RESPONSE|NOT_FOUND|INVALID/i.test(String(obj?.statusCode||'')))return null;
 const s=obj?.shipment;if(!s||typeof s!=='object'||(!matches(s,mawb)&&!matches(obj,mawb)))return null;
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
 const at=stamp(arr.actual||arrivalScheduled,destination),dt=stamp(dep.actual||dep.estimated||dep.scheduled,depOrigin),eta=stamp(arrivalScheduled,destination);
 const raw=clean(s.status).toUpperCase().replace(/_/g,' ');
 const actualCargo=/^(DELIVERED|ARRIVED|RECEIVED FROM FLIGHT|RCF|DLV)$/.test(raw)&&!!arr.actual&&!!at.date&&airport(arr.location)===destination;
 const status=actualCargo?(/DELIVERED|DLV/.test(raw)?'DELIVERED':'ARRIVED'):/OFFLOAD|DELAY/.test(raw)?'DELAYED':finalDeparted?'DEPARTED':(originActual.date||/TRANSIT|EN ROUTE|DEPART|ARRIV/.test(raw))?'IN TRANSIT':/BOOK|ACCEPT|RCS/.test(raw)?'BOOKED':'TRACKING';
 const flightNo=clean(final.transport?.number).toUpperCase().replace(/\s/g,'');
 if(!pieces&&!weight&&!flightNo&&!at.date&&!dt.date)return null;
 return {mawb,carrierCode:'AF',airlineName:'Air France Cargo',origin,destination,via:[...new Set(legs.map(x=>airport(x.arrival?.location)).filter(x=>x&&x!==origin&&x!==destination))].join(' / '),
 pieces,bags:pieces,weight,flightNo,flightDate:clean(finalDep.scheduled||finalDep.estimated||finalDep.actual).match(/^20\d{2}-\d{2}-\d{2}/)?.[0]||'',
 departureDate:dt.date||'',departureTime:dt.time||'',departureTimeZone:dt.zone||'',departureOrigin:depOrigin,departureIsActual:!!dep.actual&&!!dt.date,
 finalDepartureOrigin:finalOrigin,finalDepartureDestination:destination,finalDepartureIsActual:finalDeparted,finalDepartureDate:finalActual.date||'',finalDepartureTime:finalActual.time||'',finalDepartureTimeZone:finalActual.zone||'',
 originDepartureDate:originActual.date||'',originDepartureTime:originActual.time||'',originDepartureTimeZone:originActual.zone||'',
 finalFlightNo:flightNo,airFranceFinalLegVerified:Boolean(finalOrigin&&airport(arr.location)===destination),arrivalVerifiedAbsent:false,
 arrivalDate:(actualCargo?at:eta).date||'',arrivalTime:(actualCargo?at:eta).time||'',arrivalTimeZone:(actualCargo?at:eta).zone||'',arrivalIsActual:actualCargo,arrivalEstimate:!actualCargo&&!!eta.date,
 scheduledArrivalDate:eta.date||'',scheduledArrivalTime:eta.time||'',scheduledArrivalTimeZone:eta.zone||'',
 status,source:'Tracking One AWB-matched live carrier data (Air France)',arrivalTimeSource:actualCargo?'Tracking One final cargo status and destination actual time':'Tracking One destination ETA',
 bookingDate:stamp(s.bookingDate||s.bookedAt,origin).date||''};
}
export async function trackAirFranceGuest(input){
 const mawb=normalizeMawb(input);if(!mawb?.startsWith('057-'))return{ok:false,reason:'INVALID AF AWB'};
 try{const res=await fetch(API+'?number='+encodeURIComponent(mawb)+'&routePath=true',{headers:{accept:'application/json'},cache:'no-store',signal:AbortSignal.timeout(12000)});
 if(!res.ok)return{ok:false,reason:'Tracking One HTTP '+res.status,debug:{http:res.status}};
 const obj=await res.json(),shipment=parseAirFranceGuest(obj,mawb);
 return shipment?{ok:true,shipment,debug:{http:res.status,awbMatched:true}}:{ok:false,reason:'Tracking One did not provide AWB-verified fields',debug:{http:res.status,statusCode:obj?.statusCode||'',shipmentKeys:Object.keys(obj?.shipment||{}).slice(0,25),rootKeys:Object.keys(obj||{}).slice(0,25)}};
 }catch(e){return{ok:false,reason:'Tracking One request: '+String(e?.message||e).slice(0,140)}}
}
