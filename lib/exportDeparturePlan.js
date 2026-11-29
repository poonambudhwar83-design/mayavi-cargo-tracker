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
export async function lookupExportDeparture(input){
 if(!input)return null;
 const url='https://www.flight.info/'+encodeURIComponent(input.flightNo);
 try{
 const res=await fetch(url,{headers:{'user-agent':'Mozilla/5.0 (compatible; Mayavi Cargo Tracker)','accept':'text/html,application/xhtml+xml'},cache:'no-store',signal:AbortSignal.timeout(12000)});
 if(!res.ok)return null;
 return parseExportDeparturePage(await res.text(),input);
 }catch{return null}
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
