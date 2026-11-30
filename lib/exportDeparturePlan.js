import {localAirportTimeToIst} from './exportIst.js';
const code=x=>String(x||'').trim().toUpperCase();
const flight=x=>code(x).replace(/[\s-]/g,'').replace(/^([A-Z0-9]{2})0+(\d)/,'$1$2');
const airport=x=>/^[A-Z]{3}$/.test(code(x))?code(x):'';
const date=x=>/^20\d{2}-\d{2}-\d{2}$/.test(String(x||''))?String(x):'';
const time=x=>/^([01]\d|2[0-3]):[0-5]\d$/.test(String(x||''))?String(x):'';
const months=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const esc=x=>String(x).replace(/[.*+?^$\u007b\u007d()|[\]\\]/g,'\\$&');
export function exportDepartureInput(row={}){
 if(code(row.shipmentType)!=='EXPORT')return null;
 const origin=airport(row.origin),destination=airport(row.destination);
 if(!origin||!destination||origin===destination)return null;
 const explicit=flight(row.departureFlightNo);
 const depOrigin=airport(row.departureOrigin);
 if(depOrigin&&depOrigin!==origin)return null;
 const via=[row.departureDestination,row.transitAirport,row.via].map(airport).find(x=>x&&x!==origin&&x!==destination);
 // A known connecting shipment needs its origin-leg flight, not its final-leg number.
 if(via&&!explicit)return null;
 const flightNo=explicit||flight(row.flightNo);
 const departureDate=date(row.departureDate)||date(row.flightDate)||date(row.scheduledDepartureDate);
 const legDestination=via||destination;
 if(!/^[A-Z0-9]{2}\d{1,4}$/.test(flightNo)||!departureDate)return null;
 return {flightNo,date:departureDate,origin,destination:legDestination,key:[flightNo,departureDate,origin,legDestination].join('|')};
}
export function parseExportDeparturePage(html,input){
 if(!input)return null;
 const [y,m,day]=input.date.split('-').map(Number);
 const flat=String(html||'').replace(/<script[\s\S]*?<\/script>/gi,' ').replace(/<style[\s\S]*?<\/style>/gi,' ').replace(/<[^>]+>/g,' ').replace(/&nbsp;|&#160;/gi,' ').replace(/\s+/g,' ').trim();
 const label=day+' '+months[m-1]+' '+y;
 // Match only the dated published flight row, with both exact stations.
 const rx=new RegExp('\\b'+esc(label)+'\\s+(\\d{1,2}:\\d{2})\\s+[^()]{0,90}\\('+input.origin+'\\)\\s+[^()]{0,90}\\('+input.destination+'\\)','i');
 const hit=flat.match(rx);
 if(!hit)return null;
 const localTime=hit[1].padStart(5,'0');if(!time(localTime))return null;
 const ist=localAirportTimeToIst(input.date,localTime,input.origin);
 if(!ist)return null;
 return {key:input.key,flightNo:input.flightNo,origin:input.origin,destination:input.destination,flightDate:input.date,date:ist.date,time:ist.time,timeZone:'IST',source:'Flight.info exact dated origin-leg published schedule',verifiedAt:new Date().toISOString()};
}
function planFromLocal(input,localTime,source){
 const ist=localAirportTimeToIst(input.date,String(localTime||'').padStart(5,'0'),input.origin);
 if(!ist)return null;
 return {key:input.key,flightNo:input.flightNo,origin:input.origin,destination:input.destination,flightDate:input.date,date:ist.date,time:ist.time,timeZone:'IST',source,verifiedAt:new Date().toISOString()};
}
function parseFlightStatsDated(html,input){
 const [y,m,d]=input.date.split('-').map(Number);
 const label=String(d).padStart(2,'0')+'-'+months[m-1]+'-'+y;
 const flat=String(html||'').replace(/<script[\s\S]*?<\/script>/gi,' ').replace(/<style[\s\S]*?<\/style>/gi,' ').replace(/<[^>]+>/g,' ').replace(/&nbsp;|&#160;/gi,' ').replace(/\s+/g,' ').trim();
 const section=flat.match(new RegExp('Flights for [A-Za-z]+,\\s*'+esc(label)+'([\\s\\S]{0,1800}?)(?=Flights for [A-Za-z]+,|$)','i'))?.[1]||'';
 if(section){
   const row=section.match(new RegExp('(\\d{1,2}:\\d{2})\\s+(?:[+-]\\d{2}\\s+)?'+input.origin+'\\s+[A-Za-zÀ-ÿ .\\x27-]{1,55}?\\s+'+input.destination+'\\s+[A-Za-zÀ-ÿ .\\x27-]{1,55}?\\s+\\d{1,2}:\\d{2}','i'));
   if(row)return planFromLocal(input,row[1],'FlightStats exact dated origin-leg schedule');
 }
 const idx=flat.search(/Flight Departure Times/i),statusIdx=flat.search(/Flight Status/i);
 if(idx<0||statusIdx<0||idx<=statusIdx)return null;
 const header=flat.slice(statusIdx,idx),block=flat.slice(idx,idx+650).split(/Flight Arrival Times/i)[0];
 if(!new RegExp('\\b'+input.origin+'\\b[\\s\\S]*\\b'+input.destination+'\\b').test(header))return null;
 if(!new RegExp('\\b'+esc(label)+'\\b','i').test(block))return null;
 const shown=block.match(/\bScheduled\s+(\d{1,2}):([0-5]\d)(?:\s*([AP]M))?/i);
 if(!shown)return null;
 let h=Number(shown[1]);if(shown[3]){if(h<1||h>12)return null;h=h%12+(shown[3].toUpperCase()==='PM'?12:0);}
 return planFromLocal(input,String(h).padStart(2,'0')+':'+shown[2],'FlightStats dated published departure');
}
export async function lookupExportDeparture(input){
 if(!input)return null;
 const urls=[{url:'https://www.flight.info/'+encodeURIComponent(input.flightNo),parse:parseExportDeparturePage}];
 const f=input.flightNo.match(/^([A-Z0-9]{2})(\d{1,4})$/),[y,m,d]=input.date.split('-').map(Number);
 if(f)urls.push({url:'https://www.flightstats.com/v2/flight-tracker/'+encodeURIComponent(f[1])+'/'+Number(f[2])+'?year='+y+'&month='+m+'&date='+d,parse:parseFlightStatsDated});
 const results=await Promise.all(urls.map(async({url,parse})=>{
  try{
   const res=await fetch(url,{headers:{'user-agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/149 Safari/537.36','accept':'text/html,application/xhtml+xml'},cache:'no-store',signal:AbortSignal.timeout(12000)});
   return res.ok?parse(await res.text(),input):null;
  }catch{return null}
 }));
 if(results[0]&&results[1]&&(results[0].date!==results[1].date||results[0].time!==results[1].time))return null;
 return results.find(Boolean)||null;
}
export function matchedExportDeparturePlan(row={}){
 const input=exportDepartureInput(row),plan=row.exportDeparturePlan;
 return input&&plan?.key===input.key&&date(plan.date)&&time(plan.time)&&plan.timeZone==='IST'?plan:null;
}
export function exportDepartureDisplay(row={}){
 const actualTime=String(row.departureTime||row.etd||row.estimatedDepartureTime||row.scheduledDepartureTime||'');
 const actualDate=row.departureDate||row.flightDate||row.scheduledDepartureDate||'';
 if(actualTime)return {date:actualDate,time:actualTime,expected:row.departureIsActual!==true};
 const plan=matchedExportDeparturePlan(row);
 return plan?{date:plan.date,time:plan.time,expected:true}:{date:actualDate,time:'',expected:false};
}
export function plannedHandover(plan){
 if(!plan?.date||!plan?.time)return '';
 const stamp=Date.parse(plan.date+'T'+plan.time+':00Z');
 return Number.isFinite(stamp)?new Date(stamp-5*3600000).toISOString().slice(0,16).replace('T',' '):'';
}


// Carrier shipment data is preferred to a public flight timetable: exact AWB
// and a unique origin leg are required. Never use a connecting leg's departure.
export function parseAwbOriginDeparture(payload,awb,row={}){
 const s=payload?.shipment;
 const digits=x=>String(x||'').replace(/\D/g,'');
 const wanted=digits(awb);
 if(payload?.success===false||!s||!/^\d{11}$/.test(wanted)||digits(s.number)!==wanted)return null;
 const origin=airport(s.departure?.location),destination=airport(s.arrival?.location);
 if(!origin||!destination||origin===destination)return null;
 if(row.origin&&airport(row.origin)!==origin||row.destination&&airport(row.destination)!==destination)return null;
 const legs=(Array.isArray(s.routeSegments)?s.routeSegments:[]).filter(x=>airport(x.departure?.location)===origin);
 // Multiple physical origin legs can represent a part load; do not collapse them.
 if(legs.length!==1||row.isPartLoad||row.partLoad||((row.partShipments||[]).length>1))return null;
 const leg=legs[0],legDestination=airport(leg.arrival?.location),flightNo=flight(leg.transport?.number);
 if(!legDestination||!/^[A-Z0-9]{2}\d{1,4}$/.test(flightNo)||String(leg.transport?.mode||'AIR').toUpperCase()!=='AIR')return null;
 const dep=leg.departure||{},actual=Boolean(dep.actual),stamp=String(dep.actual||dep.estimated||dep.scheduled||'');
 const m=stamp.match(/^(20\d{2}-\d{2}-\d{2})T([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/i);
 if(!m)return null;
 let ist;
 if(m[4]){
  const ms=Date.parse(stamp);if(!Number.isFinite(ms))return null;
  const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(ms)).map(x=>[x.type,x.value]));
  ist={date:p.year+'-'+p.month+'-'+p.day,time:p.hour+':'+p.minute};
 }else ist=localAirportTimeToIst(m[1],m[2]+':'+m[3],origin);
 if(!ist)return null;
 const explicit=flight(row.departureFlightNo);
 if(explicit&&explicit!==flightNo)return null;
 if(!explicit&&origin!==destination&&legDestination===destination&&row.flightNo&&flight(row.flightNo)!==flightNo)return null;
 const source='Tracking One exact AWB origin-leg '+(actual?'actual':'published estimated/scheduled')+' departure';
 const key=[flightNo,m[1],origin,legDestination].join('|');
 return {actual,origin,destination,legDestination,flightNo,flightDate:m[1],plan:{key,flightNo,origin,destination:legDestination,flightDate:m[1],date:ist.date,time:ist.time,timeZone:'IST',source,verifiedAt:new Date().toISOString()}};
}
export async function lookupAwbOriginDeparture(awb,row){
 const n=String(awb||'').replace(/\D/g,'');
 if(!/^\d{11}$/.test(n))return null;
 try{
  const res=await fetch('https://tracking.one/api/guest/v1/shipments/air?number='+n.slice(0,3)+'-'+n.slice(3)+'&routePath=true',{headers:{accept:'application/json'},cache:'no-store',signal:AbortSignal.timeout(12000)});
  return res.ok?parseAwbOriginDeparture(await res.json(),n,row):null;
 }catch{return null}
}
