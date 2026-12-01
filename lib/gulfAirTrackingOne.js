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
export function parseGulfAirGuest(obj,mawb){
 if(obj?.success===false||/NO_RESPONSE|NOT_FOUND|INVALID/i.test(String(obj?.statusCode||'')))return null;
 if(!/^072\d{8}$/.test(digits(mawb)))return null;
 const s=obj?.shipment;if(!s||typeof s!=='object'||(!matches(s,mawb)&&!matches(obj,mawb)))return null;
 const legs=Array.isArray(s.routeSegments)?[...s.routeSegments].sort((a,b)=>(+a.sequence||0)-(+b.sequence||0)):[];
 const first=legs[0]||{},last=legs.at(-1)||{};
 const origin=airport(s.departure?.location||first.departure?.location),destination=airport(s.arrival?.location||last.arrival?.location);
 if(!origin||!destination)return null;
 const final=legs.findLast(x=>airport(x.arrival?.location)===destination)||{};
 const depLeg=legs.find(x=>airport(x.departure?.location)===origin)||{};
 const originDep=depLeg.departure||s.departure||{},finalDep=final.departure||{},finalOrigin=airport(finalDep.location);
 const arr=final.arrival||(airport(s.arrival?.location)===destination?s.arrival:{})||{};
 const rootArr=airport(s.arrival?.location)===destination?s.arrival:{};
 const finalActual=stamp(finalDep.actual,finalOrigin),originActual=stamp(originDep.actual,origin);
 const finalDeparted=Boolean(finalOrigin&&airport(arr.location)===destination&&finalActual.date&&finalActual.time);
 const dep=finalDeparted?finalDep:originDep,depOrigin=finalDeparted?finalOrigin:origin;
 const schedule=arr.estimated||arr.scheduled||rootArr.estimated||rootArr.scheduled;
 const cargo=s.cargo||{},pieces=number(cargo.pieces),weight=number(cargo.weightKg??(String(cargo.weightUnit||'').toUpperCase()==='KG'?cargo.weight:undefined));
 // Aggregate route data cannot safely replace a split physical load.
 const partial=legs.some(l=>{const n=Number(number(l.cargo?.pieces));return n>0&&Number(pieces)>0&&n<Number(pieces);});
 if(partial||/PARTIAL|PART LOAD|PART ARRIVED/.test(clean(s.status).toUpperCase()))return null;
 const at=stamp(arr.actual||schedule,destination),dt=stamp(dep.actual||dep.estimated||dep.scheduled,depOrigin),eta=stamp(schedule,destination);
 const raw=clean(s.status).toUpperCase().replace(/_/g,' ');
 const actualCargo=/^(DELIVERED|ARRIVED|RECEIVED FROM FLIGHT|RCF|DLV)$/.test(raw)&&!!arr.actual&&!!at.date&&airport(arr.location)===destination;
 const status=actualCargo?(/DELIVERED|DLV/.test(raw)?'DELIVERED':'ARRIVED'):/OFFLOAD|DELAY/.test(raw)?'DELAYED':finalDeparted?'DEPARTED':(originActual.date||/TRANSIT|EN ROUTE|DEPART/.test(raw))?'IN TRANSIT':/BOOK|ACCEPT|RCS|RECEIVED/.test(raw)?'BOOKED':'TRACKING';
 const flightNo=clean(final.transport?.number).toUpperCase().replace(/[-\s]/g,'');
 const originFlightNo=clean(depLeg.transport?.number).toUpperCase().replace(/[-\s]/g,'');
 const originStamp=stamp(originDep.actual||originDep.estimated||originDep.scheduled,origin);
 if(!pieces&&!weight&&!flightNo&&!at.date&&!dt.date)return null;
 return {mawb,carrierCode:'GF',airlineName:'Gulf Air Cargo',origin,destination,via:[...new Set(legs.map(x=>airport(x.arrival?.location)).filter(x=>x&&x!==origin&&x!==destination))].join(' / '),
 pieces,bags:pieces,weight,masterWeight:weight,flightNo,flightDate:clean(finalDep.scheduled||finalDep.estimated||finalDep.actual||(finalOrigin===origin?(originDep.scheduled||originDep.estimated||originDep.actual):'')).match(/^20\d{2}-\d{2}-\d{2}/)?.[0]||'',
 departureDate:dt.date||'',departureTime:dt.time||'',departureTimeZone:dt.zone||'',departureOrigin:depOrigin,departureIsActual:!!dep.actual&&!!dt.date,finalDepartureOrigin:finalOrigin,finalDepartureIsActual:finalDeparted,
 departureFlightNo:originFlightNo,originDepartureDate:originStamp.date||'',originDepartureTime:originStamp.time||'',originDepartureTimeZone:originStamp.zone||'',originDepartureIsActual:!!originDep.actual&&!!originStamp.date,departureDestination:airport(depLeg.arrival?.location),
 arrivalDate:(actualCargo?at:eta).date||'',arrivalTime:(actualCargo?at:eta).time||'',arrivalTimeZone:(actualCargo?at:eta).zone||'',arrivalIsActual:actualCargo,arrivalEstimate:!actualCargo&&!!eta.date,
 scheduledArrivalDate:eta.date||'',scheduledArrivalTime:eta.time||'',scheduledArrivalTimeZone:eta.zone||'',
 status,sourceStatus:raw,arrivalVerifiedAbsent:false,officialTracker:'https://www.gulfair.com/cargo',gulfAirLiveVerifiedAt:new Date().toISOString(),source:'Tracking One AWB-matched live carrier data (Gulf Air)',arrivalTimeSource:actualCargo?'Tracking One final cargo status and destination actual time':'Tracking One destination ETA',
 bookingDate:stamp(s.bookingDate||s.bookedAt,origin).date||(/^20\d{2}-\d{2}-\d{2}$/.test(clean(s.bookingDate))?s.bookingDate:'')};
}
let guestRetryAfter=0;
export async function trackGulfAirGuest(input){
 const mawb=normalizeMawb(input);if(!mawb?.startsWith('072-'))return{ok:false,reason:'INVALID GF AWB'};
 if(Date.now()<guestRetryAfter)return{ok:false,reason:'Tracking One HTTP 429 cooldown; use official fallback'};
 try{const res=await fetch(API+'?number='+encodeURIComponent(mawb)+'&routePath=true',{headers:{accept:'application/json'},cache:'no-store',signal:AbortSignal.timeout(12000)});
 if(res.status===429){const header=res.headers.get('retry-after');const seconds=header&&/^\d+$/.test(header)?Number(header)*1000:NaN;const until=header?Date.parse(header):NaN;guestRetryAfter=Math.max(Date.now()+20*60000,Number.isFinite(seconds)?Date.now()+seconds:0,Number.isFinite(until)?until:0);}
 if(!res.ok)return{ok:false,reason:'Tracking One HTTP '+res.status,debug:{http:res.status}};
 const obj=await res.json(),shipment=parseGulfAirGuest(obj,mawb);
 return shipment?{ok:true,shipment,debug:{http:res.status,awbMatched:true}}:{ok:false,reason:'Tracking One did not provide AWB-verified fields',debug:{http:res.status,statusCode:obj?.statusCode||'',shipmentKeys:Object.keys(obj?.shipment||{}).slice(0,25),rootKeys:Object.keys(obj||{}).slice(0,25)}};
 }catch(e){return{ok:false,reason:'Tracking One request: '+String(e?.message||e).slice(0,140)}}
}
