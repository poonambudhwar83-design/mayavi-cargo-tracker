import {airportTimeZone} from './exportIst.js';
import {importMailSixHoursBefore} from './importEtaTimeline.js';

const numberOf = value => String(value||'').toUpperCase().replace(/\s/g,'').replace(/^([A-Z]{2})0+/,'$1');
const zoneFor = zone => zone==='Asia/Kolkata'||zone==='Asia/Calcutta'?'IST':zone||'LOCAL';

export function parseDatedFlight(html,leg){
  const data=html.match(/__NEXT_DATA__\s*=\s*({[\s\S]*?})\s*;/)?.[1];
  if(!data)return null;
  let flight;
  try{flight=JSON.parse(data).props.initialState.flightTracker.flight;}catch{return null;}
  const header=flight?.resultHeader,schedule=flight?.schedule;
  if(!header||header.diverted||flight.flightNote?.canceled||/cancel|divert/i.test(header.status)||
    numberOf(header.carrier?.fs+header.flightNumber)!==numberOf(leg.flightNo)||
    header.departureAirportFS!==leg.origin||header.arrivalAirportFS!==leg.destination||
    schedule?.scheduledDeparture?.slice(0,10)!==leg.date)return null;
  // FlightStats supplies airport wall clocks alongside UTC. Even aircraft ATA
  // remains provisional until IAG confirms cargo at the final station.
  const stamp=schedule.estimatedActualArrival||schedule.scheduledArrival;
  const date=stamp?.slice(0,10),time=stamp?.slice(11,16);
  if(!importMailSixHoursBefore(date,time))return null;
  return {arrivalDate:date,arrivalTime:time,
    arrivalTimeZone:zoneFor(flight.arrivalAirport?.timeZoneRegionName||airportTimeZone(leg.destination)),
    arrivalTimeSource:'FlightStats '+(schedule.estimatedActualArrival?'flight update':'schedule')+' '+leg.flightNo+' '+leg.date};
}

async function lookup(leg){
  const match=numberOf(leg.flightNo).match(/^([A-Z]{2})(\d{1,4})$/);
  if(!match||!/^20\d\d-\d\d-\d\d$/.test(leg.date))return null;
  const [year,month,date]=leg.date.split('-').map(Number);
  const url='https://www.flightstats.com/v2/flight-tracker/'+match[1]+'/'+match[2]+
    '?year='+year+'&month='+month+'&date='+date;
  const response=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(6500)});
  return response.ok?parseDatedFlight(await response.text(),leg):null;
}

export async function britishArrival(shipment,direct,stored={},find=lookup){
  if(!direct?.mawb?.startsWith('125-')||direct.mawb!==shipment.mawb)return shipment;
  const destination=direct.destination;
  async function resolve(row,leg,previous){
    let arrival;
    if(row.arrivalDate&&row.arrivalTime&&(row.arrivalIsActual||row.arrivalEstimate)){
      arrival={arrivalDate:row.arrivalDate,arrivalTime:row.arrivalTime,
        arrivalTimeZone:zoneFor(airportTimeZone(destination)),arrivalTimeSource:row.arrivalSource||'IAG Cargo'};
    }else if(leg?.origin&&leg.destination===destination&&leg.date&&leg.flightNo){
      const key=[numberOf(leg.flightNo),leg.origin,destination,leg.date].join('/');
      try{arrival=await find(leg);}catch{}
      if(!arrival&&previous?.baEtaKey===key&&previous.arrivalEstimate&&previous.arrivalTime){
        const {arrivalDate,arrivalTime,arrivalTimeZone,arrivalTimeSource}=previous;
        arrival={arrivalDate,arrivalTime,arrivalTimeZone,arrivalTimeSource};
      }
      if(arrival)arrival.baEtaKey=key;
    }
    if(!arrival)return {};
    return {...arrival,baDestinationLocal:true,arrivalVerifiedAbsent:false,arrivalIsActual:!!row.arrivalIsActual,
      arrivalEstimate:!row.arrivalIsActual,mailTime:importMailSixHoursBefore(arrival.arrivalDate,arrival.arrivalTime)};
  }
  const out={...shipment};
  if(direct.partShipments?.length){
    out.partShipments=await Promise.all(direct.partShipments.map(async part=>{
      const previous=stored.partShipments?.find(p=>p.partId===part.partId);
      return {...part,...await resolve(part,part.baLeg,previous)};
    }));
    if(!direct.arrivalIsActual){
      const pending=out.partShipments.filter(p=>!p.arrivalIsActual);
      const next=pending.filter(p=>p.arrivalTime).sort((a,b)=>a.mailTime.localeCompare(b.mailTime))[0];
      return {...out,baDestinationLocal:true,partLoad:true,isPartLoad:true,status:direct.status,arrivalIsActual:false,
        arrivalDate:next?.arrivalDate||'',arrivalTime:next?.arrivalTime||'',arrivalEstimate:!!next,
        arrivalTimeZone:next?.arrivalTimeZone,arrivalTimeSource:next?.arrivalTimeSource,
        arrivalVerifiedAbsent:!next,mailTime:next?.mailTime||''};
    }
  }
  const arrival=await resolve(direct,direct.status==='DEPARTED'?direct.baLeg:null,stored);
  if(arrival.arrivalDate)return {...out,...arrival};
  if(direct.status==='DEPARTED'&&!stored.arrivalIsActual){
    return {...out,arrivalDate:'',arrivalTime:'',mailTime:'',arrivalVerifiedAbsent:true,arrivalEstimate:false};
  }
  return out;
}
