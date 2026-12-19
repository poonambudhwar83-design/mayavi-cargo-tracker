import airports from 'airport-timezone' with {type:'json'};
import { localAirportTimeToIst, normalizeShipmentTimesToIst } from './exportIst.js';
import { importMailSixHoursBefore } from './importEtaTimeline.js';
import { trackFlightScheduleFast } from './flightStatusSnapshot.js';

const zones=new Map(airports.map(a=>[a.code,a.timezone]));
function clock(date,time,station){
  return localAirportTimeToIst(date,time,station,zones.get(station));
}
const number = v => String(v||'').replace(/\s/g,'').toUpperCase().replace(/^6E0+/,'6E');
const iso = seconds => new Date(seconds*1000).toISOString();
export function matchFlight(rows,{flightNo,date,origin,destination}){
  for(const row of rows){
    const {origin:o,destination:d}=row.airport||{};
    const t=row.time||{}, dep=t.scheduled?.departure;
    if(number(row.identification?.number?.default)!==number(flightNo)||
      o?.code?.iata!==origin||d?.code?.iata!==destination||
      !Number.isFinite(o?.timezone?.offset)||!Number.isFinite(dep)||
      iso(dep+o.timezone.offset).slice(0,10)!==date||
      /cancel|divert/i.test(row.status?.text||''))continue;
    const actual=t.real?.arrival, takeoff=t.real?.departure;
    const landed=Number.isFinite(actual)&&takeoff>0&&actual>takeoff&&actual*1000<=Date.now();
    const eta=t.estimated?.arrival||t.scheduled?.arrival;
    if(!landed&&(!Number.isFinite(eta)||eta<=dep))continue;
    const arrival=iso((landed?actual:eta)+19800);
    return {arrivalDate:arrival.slice(0,10),arrivalTime:arrival.slice(11,16),arrivalIsActual:landed,
      arrivalTimeZone:'IST',arrivalTimeSource:'Flightradar24 '+(landed?'landing':'dated schedule')};
  }
}

// FlightStats publishes local clocks separately for the two airports.
// Validate the displayed flight, stations and date, even after redirects.
export function flightStats(html,input){
  const text=html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi,' ')
    .replace(/<[^>]*>|&nbsp;/g,' ').replace(/\s+/g,' ');
  const header=text.match(/Flight Status 6E\s*(\d+) IndiGo ([A-Z]{3}) .{1,80}?\b([A-Z]{3}) .{1,180}?Flight Departure Times (\d{1,2}-[A-Za-z]{3}-\d{4}) (.{1,250}?)Flight Arrival Times (\d{1,2}-[A-Za-z]{3}-\d{4}) (.{1,130})/);
  if(!header||number('6E'+header[1])!==number(input.flightNo)||header[2]!==input.origin||
    header[3]!==input.destination||/cancel|divert/i.test(header[0]))return;
  const day=label=>new Date(label+' 00:00 UTC').toISOString().slice(0,10);
  if(day(header[4])!==input.date)return;
  const actual=header[7].match(/Actual (\d\d:\d\d)/)?.[1];
  const estimate=header[7].match(/Estimated (\d\d:\d\d)/)?.[1];
  const scheduled=header[7].match(/Scheduled (\d\d:\d\d)/)?.[1];
  const local=clock(day(header[6]),actual||estimate||scheduled,input.destination);
  if(!local||actual&&Date.parse(local.date+'T'+local.time+':00+05:30')>Date.now())return;
  return {arrivalDate:local.date,arrivalTime:local.time,arrivalTimeZone:'IST',arrivalIsActual:!!actual,
    arrivalTimeSource:'FlightStats '+(actual?'actual':estimate?'estimated':'scheduled')+' arrival'};
}

async function fetchStats(input){
  const [year,month,date]=input.date.split('-');
  const url='https://www.flightstats.com/v2/flight-tracker/6E/'+Number(input.flightNo.slice(2))+
    '?year='+year+'&month='+Number(month)+'&date='+Number(date);
  const r=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(8500),headers:{Accept:'text/html','Accept-Language':'en-US'}});
  if(r.ok)return flightStats(await r.text(),input);
}

export async function lookupFlight(input){
  const stats=fetchStats(input).catch(()=>null);
  let radar;
  try{
    const url=new URL('https://api.flightradar24.com/common/v1/flight/list.json');
    url.search=new URLSearchParams({query:number(input.flightNo),fetchBy:'flight',page:'1',limit:'100'});
    const res=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(8500)});
    if(res.ok){
      const flight=matchFlight((await res.json()).result.response.data,input);
      if(flight?.arrivalIsActual)return flight;
      radar=flight;
    }
  }catch{}
  const best=await stats||radar;
  if(best)return best;
  const schedule=await trackFlightScheduleFast(input).catch(()=>null);
  if(schedule?.ok&&!schedule.arrivalIsActual){
    const converted=normalizeShipmentTimesToIst({...schedule,destination:input.destination});
    if(converted.arrivalTimeZone==='IST')return converted;
    const local=clock(schedule.arrivalDate,schedule.arrivalTime,input.destination);
    if(local)return {...schedule,arrivalTimeZone:'IST',arrivalDate:local.date,arrivalTime:local.time};
  }
}

export const clearable=new Set(['departureDate','departureTime','manifestDate','manifestTime',
  'indigoFlightArrivalDate','indigoFlightArrivalTime','indigoFlightArrivalSource','arrivalDate',
  'arrivalTime','scheduledArrivalDate','scheduledArrivalTime','mailTime','trackingError','manualHint']);

export async function enrichIndigo(row,lookup=lookupFlight){
  const cache=new Map();
  async function movement(raw){
    const p=normalizeShipmentTimesToIst(raw);
    for(const field of ['departure','arrival','offload']){
      if(!p[field+'Time']||p[field+'TimeZone']==='IST')continue;
      const local=clock(p[field+'Date'],p[field+'Time'],field==='arrival'?p.destination:p.origin);
      if(local){
        p[field+'Date']=local.date;
        p[field+'Time']=local.time;
        p[field+'TimeZone']='IST';
      }else p[field+'Time']='';
    }
    const input={flightNo:p.flightNo,date:p.flightDate,origin:p.origin,destination:p.destination};
    const key=JSON.stringify(input);
    let flight;
    if(/^6E\d{1,4}$/.test(input.flightNo)&&/^20\d\d-\d\d-\d\d$/.test(input.date)&&
      input.origin&&input.destination&&!/OFFLOAD/.test(p.status)){
      if(!cache.has(key))cache.set(key,lookup(input));
      flight=await cache.get(key);
    }
    const landed=flight?.arrivalIsActual;
    p.indigoFlightArrivalDate=landed?flight.arrivalDate:'';
    p.indigoFlightArrivalTime=landed?flight.arrivalTime:'';
    p.indigoFlightArrivalSource=landed?flight.arrivalTimeSource:'';
    p.scheduledArrivalDate=!landed&&flight?flight.arrivalDate:'';
    p.scheduledArrivalTime=!landed&&flight?flight.arrivalTime:'';
    p.scheduledArrivalTimeZone='IST';
    if(!p.arrivalIsActual){
      p.arrivalDate=flight?.arrivalDate||'';
      p.arrivalTime=flight?.arrivalTime||'';
      p.arrivalTimeZone='IST';
      p.arrivalTimeSource=flight?.arrivalTimeSource||'';
    }
    p.arrivalEstimate=Boolean(flight&&!landed&&!p.arrivalIsActual);
    p.arrivalVerifiedAbsent=!p.arrivalDate;
    p.mailTime=importMailSixHoursBefore(p.indigoFlightArrivalDate||p.arrivalDate,p.indigoFlightArrivalTime||p.arrivalTime);
    return p;
  }
  const parts=await Promise.all(row.partShipments.map(movement));
  const result=await movement(row);
  for(const field of ['manifest','booking']){
    const v=clock(row[field+'Date'],row[field+'Time'],row.origin);
    if(v){result[field+'Date']=v.date;result[field+'Time']=v.time;}
  }
  return {...result,partShipments:parts,isPartLoad:row.partLoad};
}
