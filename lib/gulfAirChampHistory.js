import { normalizeMawb } from './airlines.js';
import { normalizeShipmentTimesToIst } from './exportIst.js';
import { gulfPartsFromEvents } from './gulfAirParcels.js';

const ENDPOINT='https://ebooking.champ.aero/trace/trace.asp';
const SOURCE='Gulf Air CHAMP public shipment history';
const MONTHS=['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'];
const AIRPORTS={BAH:'Bahrain',DOH:'Doha',DEL:'Delhi',BOM:'Mumbai',MAA:'Chennai',BLR:'Bangalore',HYD:'Hyderabad',
  COK:'Cochin',TRV:'Trivandrum',DXB:'Dubai',AUH:'Abu Dhabi',MCT:'Muscat',KWI:'Kuwait',RUH:'Riyadh',JED:'Jeddah',
  DMM:'Dammam',LHR:'London',CAI:'Cairo',DAC:'Dhaka',KHI:'Karachi',LHE:'Lahore',ISB:'Islamabad',BKK:'Bangkok',
  SIN:'Singapore',MNL:'Manila',CDG:'Paris',FRA:'Frankfurt',ATH:'Athens',IST:'Istanbul'};
const clean=html=>html.replace(/<[^>]*>/g,' ').replace(/&nbsp;|&#160;/gi,' ').replace(/&amp;/gi,'&').replace(/\s+/g,' ').trim();
const rows=html=>[...html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map(row=>
  [...row[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(cell=>clean(cell[1])));
const codeForCity=(city,destination)=>Object.entries(AIRPORTS).find(([,label])=>label.toLowerCase()===city?.toLowerCase())?.[0] ||
  (/^[A-Z]{3}$/.test(city||'')?city:city&&city.toLowerCase()===AIRPORTS[destination]?.toLowerCase()?destination:'');
const dateOf=(value,now)=>{
  const match=value.match(/\b(\d{1,2})([A-Z]{3})(?:\s*(20\d{2}))?\b/i);
  if(!match)return '';
  const month=MONTHS.indexOf(match[2].toUpperCase()),day=Number(match[1]);
  if(month<0||day<1||day>31)return '';
  let year=Number(match[3])||now.getUTCFullYear();
  // The legacy history drops the year. Resolve recent dates across New Year.
  if(!match[3]&&Date.UTC(year,month,day)>Number(now)+14*86400000)year--;
  const stamp=new Date(Date.UTC(year,month,day));
  return stamp.getUTCMonth()===month?stamp.toISOString().slice(0,10):'';
};
const classifications=[
  [/delivered\b/i,'DLV'],[/received (?:on|from) flight/i,'RCF'],[/\barrived\b/i,'ARR'],
  [/\bdeparted\b/i,'DEP'],[/offloaded/i,'OFF'],[/manifested|prepared for loading/i,'MAN'],
  [/received from shipper/i,'RCS'],[/booking confirmed/i,'BKD']
];
const newest=(events,predicate)=>events.filter(predicate).sort((a,b)=>
  (b.date+b.time).localeCompare(a.date+a.time))[0];

export function parseGulfAirChampHistory(html,mawb,now=new Date()){
  const tables=rows(html);
  const summary=tables.filter(row=>row.length===6&&normalizeMawb(row[0])===mawb&&/^\d+$/.test(row[1]));
  if(!summary.length||!tables.some(row=>row[0]?.includes('of Shipment '+mawb)))return null;
  const destination=summary[0][5];
  if(!/^[A-Z]{3}$/.test(destination))return null;
  const unique=new Map();
  for(const [description,day] of tables.filter(row=>row.length===2)){
    const qty=description.match(/^(\d+) pieces? at ([\d,.]+) kilos?\b/i);
    const code=classifications.find(([pattern])=>pattern.test(description))?.[1];
    const date=dateOf(day,now);
    if(!qty||!code||!date)continue;
    const route=description.match(/\bfrom ([^,]+),.+?\bto ([^,]+),/i);
    const location=description.match(/\b(?:at|from) ([A-Za-z .'-]+),/i)?.[1];
    const flightNo=description.match(/\bGF\d{1,4}\b/i)?.[0].toUpperCase()||'';
    const clock=description.match(/\bat ([01]\d|2[0-3])([0-5]\d)\b/i);
    const airport=codeForCity(route?.[1]||location,destination);
    const to=codeForCity(route?.[2],destination);
    const event={code,date,time:clock?clock[1]+':'+clock[2]:'',station:airport,
      flightNo,pieces:qty[1],weight:qty[2].replace(/,/g,''),description,flightDestination:to,
      sourceCity:route?.[1]||location||'',destinationCity:route?.[2]||''};
    unique.set(JSON.stringify([code,date,event.time,airport,event.sourceCity,event.destinationCity,flightNo,event.pieces,event.weight]),event);
  }
  const events=[...unique.values()];
  const master=events.reduce((largest,event)=>Number(event.pieces)>Number(largest?.pieces||0)?event:largest,null);
  if(!master)return null;
  const departed=newest(events,e=>e.code==='DEP'&&e.flightDestination===destination);
  const booked=newest(events,e=>e.code==='BKD'||e.code==='RCS');
  const cargoArrival=newest(events,e=>['RCF','DLV'].includes(e.code)&&e.station===destination&&e.pieces===master.pieces);
  const initial=events.filter(e=>e.code==='RCS'&&e.station).sort((a,b)=>(a.date+a.time).localeCompare(b.date+b.time))[0];
  const incoming=events.find(e=>e.code==='DEP'&&e.flightDestination===departed?.station);
  const origin=incoming?.station||initial?.station||departed?.station||master.station;
  const shipment={mawb,carrierCode:'GF',airlineName:'Gulf Air Cargo',source:SOURCE,
    officialTracker:historyUrl(mawb),origin,destination,via:departed?.station&&departed.station!==origin?departed.station:'',
    pieces:master.pieces,bags:master.pieces,weight:master.weight,masterWeight:master.weight,
    flightNo:departed?.flightNo||summary[0][3],flightDate:departed?.date||dateOf(summary[0][4],now),
    finalDepartureOrigin:departed?.station||'',departureOrigin:departed?.station||'',
    departureDate:departed?.date||'',departureTime:departed?.time||'',departureIsActual:Boolean(departed),
    departureTimeZone:'LOCAL',bookingDate:booked?.date||'',
    arrivalDate:cargoArrival?.date||'',arrivalTime:cargoArrival?.time||'',
    arrivalIsActual:Boolean(cargoArrival),arrivalTimeZone:'LOCAL',
    status:cargoArrival?(cargoArrival.code==='DLV'?'DELIVERED':'ARRIVED'):departed?'IN TRANSIT':booked?'BOOKED':'TRACKING',
    shipmentEvents:events};
  const finalDepartures=events.filter(e=>e.code==='DEP'&&e.flightDestination===destination);
  const finalFlights=new Set(finalDepartures.map(e=>e.flightNo));
  const finalMovements=events.filter(e=>finalFlights.has(e.flightNo)&&
    (e.code==='DEP'&&e.flightDestination===destination||['RCF','DLV'].includes(e.code)&&e.station===destination));
  const result=normalizeShipmentTimesToIst(gulfPartsFromEvents(shipment,finalMovements,'LOCAL','Gulf Air CHAMP'));
  if(result.partShipments)result.partShipments=result.partShipments.map(part=>normalizeShipmentTimesToIst({...part,destination}));
  return result;
}

function historyUrl(mawb){
  return ENDPOINT+'?'+new URLSearchParams({Carrier:'GF',Shipment_text:mawb,Header:'no',Site:'GulfAir'});
}

export async function trackGulfAirChampHistory(input){
  const mawb=normalizeMawb(input);
  if(!mawb?.startsWith('072-'))return {ok:false,reason:'INVALID GULF AIR AWB'};
  try{
    const response=await fetch(historyUrl(mawb),{cache:'no-store',signal:AbortSignal.timeout(10000)});
    if(!response.ok)return {ok:false,reason:'GULF AIR CHAMP HISTORY HTTP '+response.status};
    const html=new TextDecoder('windows-1252').decode(await response.arrayBuffer());
    const shipment=parseGulfAirChampHistory(html,mawb);
    return shipment?{ok:true,shipment,officialTracker:shipment.officialTracker}:
      {ok:false,reason:'GULF AIR CHAMP HISTORY HAS NO AWB-VERIFIED DETAILS'};
  }catch{
    return {ok:false,reason:'GULF AIR CHAMP HISTORY REQUEST FAILED'};
  }
}

export function preserveGulfChampArrival(saved,live){
  if(live.source!==SOURCE)return live;
  const final=saved.arrivalIsActual===true||['ARRIVED','DELIVERED'].includes(saved.status);
  if(!final||(live.arrivalIsActual===true&&(saved.status!=='DELIVERED'||live.status==='DELIVERED')))return live;
  if(saved.destination&&saved.destination!==live.destination)return live;
  const oldPieces=Number(saved.masterPieces||saved.totalPieces||saved.pieces||saved.bags||0);
  const oldWeight=Number(saved.masterWeight||saved.totalWeight||saved.weight||0);
  if((oldPieces&&oldPieces!==Number(live.pieces))||(oldWeight&&Math.abs(oldWeight-Number(live.weight))>0.6))return live;

  const arrival={};
  for(const key of ['status','arrivalDate','arrivalTime','arrivalIsActual','arrivalTimeZone','arrivalTimeSource',
    'arrivalStation','arrivalEstimate','arrivedPieces','arrivedWeight','pendingPieces','pendingWeight']){
    if(Object.hasOwn(saved,key))arrival[key]=saved[key];
  }
  const parts=(live.partShipments||[]).map(part=>{
    const prior=saved.partShipments?.find(p=>(p.partKey||p.partId)===(part.partKey||part.partId));
    if(!prior||prior.arrivalIsActual!==true)return part;
    return {...part,status:prior.status,arrivalDate:prior.arrivalDate,arrivalTime:prior.arrivalTime,
      arrivalIsActual:true,arrivalTimeZone:prior.arrivalTimeZone,arrivalTimeSource:prior.arrivalTimeSource};
  });
  return {...live,...arrival,previouslyVerifiedGulfArrival:true,...(parts.length?{partShipments:parts}:{})};
}
