import { trackEmirates as trackEmiratesBase } from './emiratesFast.js';
import { readTrackingScreenshot } from './screenshotOcr.js';
import { localAirportTimeToIst } from './exportIst.js';

const MONTH={JAN:'01',FEB:'02',MAR:'03',APR:'04',MAY:'05',JUN:'06',JUL:'07',AUG:'08',SEP:'09',OCT:'10',NOV:'11',DEC:'12'};
const pad=v=>String(v).padStart(2,'0');
function parseDate(s=''){
  const t=String(s).toUpperCase();
  let m=t.match(/(\d{1,2})\s+(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)[A-Z]*\s+(20\d{2})/);if(m)return `${m[3]}-${MONTH[m[2]]}-${pad(m[1])}`;
  m=t.match(/(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)[A-Z]*\s+(\d{1,2}),?\s+(20\d{2})/);if(m)return `${m[3]}-${MONTH[m[1]]}-${pad(m[2])}`;
  m=t.match(/\b(20\d{2})[-\/.](\d{1,2})[-\/.](\d{1,2})\b/);if(m)return `${m[1]}-${pad(m[2])}-${pad(m[3])}`;
  m=t.match(/\b(\d{1,2})[-\/.](\d{1,2})[-\/.](20\d{2})\b/);if(m)return `${m[3]}-${pad(m[2])}-${pad(m[1])}`;
  return'';
}
function parseTime12(s=''){
  const t=String(s||'').trim().toUpperCase();
  const m=t.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/);if(!m)return /^\d{1,2}:\d{2}$/.test(t)?t.padStart(5,'0'):'';
  let h=Number(m[1]);if(h===12)h=0;if(m[3]==='PM')h+=12;return `${pad(h)}:${m[2]}`;
}
function headlineArrival(text='',destination=''){
  const dest=String(destination||'').toUpperCase()||'[A-Z]{3}';
  const actual=new RegExp(`Shipment\\s+(?:has\\s+)?arrived\\s+at\\s+${dest}\\s+on\\s+(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun),?\\s+(\\d{1,2}\\s+[A-Za-z]{3}\\s+20\\d{2})\\s+(\\d{1,2}:\\d{2})`,'i').exec(text);
  if(actual){const date=parseDate(actual[1]);if(date)return{date,time:actual[2].padStart(5,'0'),actual:true,source:'arrival headline'};}
  const expected=new RegExp(`Expected\\s+to\\s+arrive\\s+at\\s+${dest}\\s+on\\s+(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun),?\\s+(\\d{1,2}\\s+[A-Za-z]{3}\\s+20\\d{2})\\s+(\\d{1,2}:\\d{2})`,'i').exec(text);
  if(expected){const date=parseDate(expected[1]);if(date)return{date,time:expected[2].padStart(5,'0'),actual:false,source:'expected-arrival headline'};}
  return null;
}
function actualArrMilestone(tracking='',destination=''){
  const dest=String(destination||'').toUpperCase();if(!dest)return null;
  const rx=new RegExp(`\\bARR\\s+${dest},\\s*(\\d{1,2}:\\d{2}\\s*(?:AM|PM)),\\s*([A-Za-z]{3}\\s+\\d{1,2},\\s*20\\d{2})`,'i');
  const m=tracking.match(rx);if(!m)return null;
  const date=parseDate(m[2]),time=parseTime12(m[1]);
  return date&&time?{date,time,actual:true,source:'ARR milestone'}:null;
}
function finalLegMovement(tracking='',destination=''){
  const dest=String(destination||'').toUpperCase();if(!dest)return null;
  const dateToken='(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun),?\\s+[A-Za-z]{3}\\s+\\d{1,2},?\\s+20\\d{2}';
  const rx=new RegExp(`([A-Z]{3})\\s+${dest}\\s+(ATD|ETD)\\s+(\\d{1,2}:\\d{2}),\\s+(ATA|ETA)\\s+(\\d{1,2}:\\d{2}),\\s+(${dateToken})(?:\\s+(${dateToken}))?`,'ig');
  const matches=[...tracking.matchAll(rx)];if(!matches.length)return null;
  const m=matches[matches.length-1];
  const date=parseDate(m[7]||m[6]);if(!date)return null;
  return{
    date,
    time:m[5].padStart(5,'0'),
    actual:String(m[4]).toUpperCase()==='ATA',
    origin:String(m[1]).toUpperCase(),
    departType:String(m[2]).toUpperCase(),
    departTime:m[3].padStart(5,'0'),
    arrivalType:String(m[4]).toUpperCase(),
    source:String(m[4]).toUpperCase()==='ATA'?'final-leg ATA':'final-leg ETA'
  };
}
function finalDestinationArrivalEvidence(tracking='',destination=''){
  const dest=String(destination||'').toUpperCase();if(!dest)return false;
  return new RegExp(`(?:\\bARR\\s+${dest}\\b|\\bRCF\\s+${dest}\\b|Arrived\\s+at\\s+${dest}\\b|Received\\s+at\\s+${dest}\\b|Notified\\s+of\\s+arrival\\s+of\\s+Shipment\\s+at\\s+${dest}\\b)`,'i').test(tracking);
}
function finalFlightNumber(tracking='',destination=''){
  const dest=String(destination||'').toUpperCase();if(!dest)return'';
  const patterns=[
    new RegExp(`(?:Arrived\\s+at\\s+${dest}\\s+on\\s+Flight\\s+EK[- ]?(\\d{2,4}[A-Z]?)|Received\\s+at\\s+${dest}\\s+from\\s+Flight\\s+No\\.\\s*EK[- ]?(\\d{2,4}[A-Z]?))`,'i'),
    new RegExp(`Booked\\s+on\\s+Flight\\s+EK[- ]?(\\d{2,4}[A-Z]?).{0,100}?[A-Z]{3}-${dest}`,'i'),
    new RegExp(`Flight\\s+EK[- ]?(\\d{2,4}[A-Z]?).{0,100}?[A-Z]{3}-${dest}`,'i')
  ];
  for(const rx of patterns){const m=tracking.match(rx);if(m)return`EK${m[1]||m[2]}`;}
  return'';
}
function parseEmiratesMilestones(tracking=''){
  const text=String(tracking||'').replace(/\s+/g,' ').trim();
  const rx=/\b(RCF|ARR|DEP|MAN|RCS|BKD)\s+([A-Z]{3}),\s*(\d{1,2}:\d{2}\s*(?:AM|PM)),\s*([A-Za-z]{3}\s+\d{1,2},\s*20\d{2})([\s\S]*?)(?=\b(?:RCF|ARR|DEP|MAN|RCS|BKD)\s+[A-Z]{3},|$)/gi;
  const out=[],seen=new Set();
  for(const m of text.matchAll(rx)){
    const code=String(m[1]).toUpperCase(),airport=String(m[2]).toUpperCase();
    const date=parseDate(m[4]),time=parseTime12(m[3]),body=String(m[5]||'');
    const qty=[...body.matchAll(/\b(\d{1,6})\s+Pieces?\s+([\d,.]+)\s*K(?:G|GS)?\b/gi)][0];
    const pieces=qty?Number(qty[1]):0,weight=qty?Number(String(qty[2]).replace(/,/g,'')):0;
    const flightMatch=body.match(/Flight(?:\s+No\.)?\s*EK[- ]?(\d{2,4}[A-Z]?)/i)||body.match(/Flight\s+EK[- ]?(\d{2,4}[A-Z]?)/i);
    const flightNo=flightMatch?`EK${flightMatch[1]}`:'';
    const route=body.match(/\b([A-Z]{3})\s*[-–—]\s*([A-Z]{3})\b/);
    const key=[code,airport,date,time,pieces,weight,flightNo].join('|');
    if(seen.has(key))continue;seen.add(key);
    out.push({code,airport,date,time,pieces,weight,flightNo,origin:route?.[1]||'',destination:route?.[2]||''});
  }
  return out;
}
function applyEmiratesPartLoad(shipment={},tracking='',expectedArrival=null){
  const events=parseEmiratesMilestones(tracking);
  if(!events.length)return shipment;
  const masterEvent=[...events].reverse().find(e=>e.code==='RCS'&&e.pieces)||[...events].reverse().find(e=>e.code==='MAN'&&e.pieces)||[...events].reverse().find(e=>e.code==='BKD'&&e.pieces);
  const totalPieces=Math.max(0,...events.filter(e=>['RCS','BKD','MAN'].includes(e.code)).map(e=>Number(e.pieces)||0),Number(shipment.totalPieces)||0,Number(shipment.pieces)||0,Number(shipment.bags)||0);
  const totalWeight=Number(events.find(e=>e.pieces===totalPieces&&e.code==='RCS'&&e.weight)?.weight||events.find(e=>e.pieces===totalPieces&&['BKD','MAN'].includes(e.code)&&e.weight)?.weight||shipment.totalWeight||(Number(shipment.pieces)===totalPieces?shipment.weight:0)||0);
  if(!totalPieces)return shipment;

  // Find a verified physical split: multiple smaller movement quantities at the
  // same station/milestone/date whose pieces add exactly to the master total.
  const groups=new Map();
  for(const e of events.filter(e=>['RCF','ARR','DEP','MAN'].includes(e.code)&&e.pieces>0&&e.pieces<totalPieces)){
    const key=[e.airport,e.code,e.date].join('|');
    if(!groups.has(key))groups.set(key,[]);
    const arr=groups.get(key);
    if(!arr.some(x=>x.time===e.time&&x.pieces===e.pieces&&Math.abs(Number(x.weight||0)-Number(e.weight||0))<.01&&x.flightNo===e.flightNo))arr.push(e);
  }
  const verifiedSplits=[...groups.values()]
    .filter(g=>g.length>=2&&g.reduce((n,e)=>n+Number(e.pieces||0),0)===totalPieces)
    .sort((a,b)=>{
      const at=Math.max(...a.map(e=>Date.parse(`${e.date}T${e.time}:00Z`)||0));
      const bt=Math.max(...b.map(e=>Date.parse(`${e.date}T${e.time}:00Z`)||0));
      return at-bt;
    });
  const split=verifiedSplits.at(-1);
  // A later full-master final ARR supersedes historical transit splits.
  const dest=String(shipment.destination||'').toUpperCase();
  const latestSplit=split?split.map(e=>e.date+'T'+e.time).sort().at(-1):'';
  const complete=events.filter(e=>e.code==='ARR'&&e.airport===dest&&(!e.destination||e.destination===dest)&&
    e.pieces===totalPieces&&totalWeight>0&&Math.abs(e.weight-totalWeight)<0.01&&
    e.flightNo&&e.date&&e.time&&(!latestSplit||e.date+'T'+e.time>=latestSplit))
    .sort((a,b)=>(a.date+'T'+a.time).localeCompare(b.date+'T'+b.time)).at(-1);
  if(complete)return {...shipment,totalPieces,totalWeight,pieces:String(totalPieces),bags:String(totalPieces),
    weight:String(totalWeight),arrivedPieces:totalPieces,arrivedWeight:totalWeight,pendingPieces:0,pendingWeight:0,
    status:'ARRIVED',arrivalIsActual:true,arrivalEstimate:false,arrivalDate:complete.date,arrivalTime:complete.time,
    arrivalTimeZone:dest==='DEL'?'IST':'LOCAL',flightNo:complete.flightNo,
    arrivalEvidence:'Emirates official full-master final destination ARR milestone',
    emiratesFullMasterArrival:true,partLoad:false,isPartLoad:false,partShipments:[],
    loadStatus:'Complete Load Arrived',discrepancy:''};
  // A full quantity on one later flight out of a transit station is a reunited load.
  // Keep it in transit until final-destination arrival is independently verified.
  const reunited=split&&events.filter(e=>e.code==='DEP'&&e.airport!==dest&&
    e.destination===dest&&e.pieces===totalPieces&&e.flightNo&&e.date&&e.time&&
    totalWeight>0&&Math.abs(e.weight-totalWeight)<0.01&&e.date+'T'+e.time>latestSplit)
    .sort((a,b)=>(a.date+'T'+a.time).localeCompare(b.date+'T'+b.time)).at(-1);
  if(reunited&&!events.some(e=>e.airport===dest&&['ARR','RCF'].includes(e.code)&&e.date+'T'+e.time>=reunited.date+'T'+reunited.time)){
    return {...shipment,totalPieces,totalWeight,pieces:String(totalPieces),bags:String(totalPieces),weight:String(totalWeight),
      flightNo:reunited.flightNo,status:'DEPARTED',arrivalIsActual:false,
      arrivalEstimate:Boolean(expectedArrival?.date&&expectedArrival?.time&&String(shipment.flightNo||'').replace(/^EK0+/i,'EK')===String(reunited.flightNo||'').replace(/^EK0+/i,'EK')),
      arrivalDate:expectedArrival?.date&&String(shipment.flightNo||'').replace(/^EK0+/i,'EK')===String(reunited.flightNo||'').replace(/^EK0+/i,'EK')?expectedArrival.date:'',
      arrivalTime:expectedArrival?.time&&String(shipment.flightNo||'').replace(/^EK0+/i,'EK')===String(reunited.flightNo||'').replace(/^EK0+/i,'EK')?expectedArrival.time:'',
      arrivedPieces:0,arrivedWeight:0,pendingPieces:totalPieces,pendingWeight:totalWeight,
      partLoad:false,isPartLoad:false,partShipments:[],emiratesFullMasterArrival:false,
      loadStatus:'Complete Load in transit',discrepancy:''};
  }
  if(!split)return shipment;

  const finalDest=String(shipment.destination||'').toUpperCase();
  // Shipment-level ETA is not evidence that BOTH portions arrived. It must be
  // mapped to a pending physical part only when its final flight matches.
  const planned=expectedArrival||(shipment.arrivalIsActual!==true&&shipment.arrivalDate&&shipment.arrivalTime
    ?{date:shipment.arrivalDate,time:shipment.arrivalTime}:null);
  const finalFlight=String(shipment.flightNo||'').trim().toUpperCase();
  const partShipments=split.map((base,idx)=>{
    // Follow this exact physical quantity through later milestones. This lets
    // one part become ARRIVED at DEL while the other remains at DXB/in transit.
    const matches=events.filter(e=>{
      if(Number(e.pieces||0)!==Number(base.pieces||0))return false;
      if(base.weight&&e.weight&&Math.abs(Number(e.weight)-Number(base.weight))>.5)return false;
      return ['RCF','ARR','DEP','MAN'].includes(e.code);
    }).sort((a,b)=>`${a.date}T${a.time}`.localeCompare(`${b.date}T${b.time}`));
    const latest=matches.at(-1)||base;
    // A part is arrived if ANY verified RCF/ARR event for this physical
    // quantity reached the final destination. Do not let a later non-arrival
    // milestone for the same quantity blank its already verified arrival time.
    // Use the airline ARR timestamp as physical landing time. RCF can be
    // hours later (cargo receipt), and must not overwrite the true ARR time.
    const finalArrival=[...matches].reverse().find(e=>e.airport===finalDest&&e.code==='ARR')
      ||[...matches].reverse().find(e=>e.airport===finalDest&&e.code==='RCF');
    const atFinal=Boolean(finalArrival);
    const operatingFlight=String(finalArrival?.flightNo||latest.flightNo||base.flightNo||'').trim().toUpperCase();
    const matchingFinalFlight=Boolean(planned?.date&&planned?.time&&
      (!operatingFlight||!finalFlight||operatingFlight===finalFlight));
    // Convert official destination-local timestamps into IST for this tracker.
    const actualIst=atFinal&&finalArrival?.date&&finalArrival?.time
      ?localAirportTimeToIst(finalArrival.date,finalArrival.time,finalDest):null;
    const pendingIst=!atFinal&&matchingFinalFlight
      ?localAirportTimeToIst(planned.date,planned.time,finalDest):null;
    const partArrivalDate=atFinal?(actualIst?.date||finalArrival.date||'')
      :matchingFinalFlight?(pendingIst?.date||planned.date||''):'';
    const partArrivalTime=atFinal?(actualIst?.time||finalArrival.time||'')
      :matchingFinalFlight?(pendingIst?.time||planned.time||''):'';
    return{
      partId:`EK|${base.pieces}|${base.weight}|${idx+1}`,
      partKey:`EK|${base.pieces}|${base.weight}|${idx+1}`,
      pieces:Number(base.pieces||0),
      weight:Number(base.weight||0),
      totalPieces,
      totalWeight,
      flightNo:(finalArrival?.flightNo||latest.flightNo||shipment.flightNo||''),
      flightDate:(finalArrival?.date||latest.date||''),
      arrivalDate:partArrivalDate,
      arrivalTime:partArrivalTime,
      arrivalIsActual:atFinal,
      arrivalEstimate:!atFinal&&Boolean(partArrivalDate&&partArrivalTime),
      arrivalTimeZone:'IST',
      arrivalTimeSource:atFinal?'Emirates part RCF/ARR at final destination'
        :partArrivalDate?'Emirates matching final-flight expected arrival':'',
      status:atFinal?'ARRIVED':latest.code==='DEP'?'DEPARTED':'IN TRANSIT',
      remarks:atFinal?'Part shipment arrived':(partArrivalDate?'Expected flight arrival (part not yet confirmed arrived)':(['RCF','ARR'].includes(latest.code)?`Part shipment received at ${latest.airport}`:'Part shipment in movement')),
      currentAirport:latest.airport||''
    };
  });

  const arrivedRows=partShipments.filter(p=>p.status==='ARRIVED');
  const arrivedPieces=arrivedRows.reduce((n,p)=>n+Number(p.pieces||0),0);
  const arrivedWeight=arrivedRows.reduce((n,p)=>n+Number(p.weight||0),0);
  const pendingPieces=Math.max(0,totalPieces-arrivedPieces);
  const pendingWeight=Math.max(0,totalWeight-arrivedWeight);
  const fullyArrived=arrivedPieces>=totalPieces&&totalPieces>0;
  // Consolidate only verified final ARR events on the same operating flight/time.
  // RCF, estimated arrival and inherited flight numbers are not landing evidence.
  const finalArrivals=split.map(base=>events.filter(e=>e.code==='ARR'&&e.airport===finalDest&&
    (!e.destination||e.destination===finalDest)&&e.pieces===base.pieces&&
    Math.abs(Number(e.weight)-Number(base.weight))<0.01&&e.flightNo&&e.date&&e.time)
    .sort((a,b)=>(a.date+'T'+a.time).localeCompare(b.date+'T'+b.time)).at(-1));
  const flightKey=e=>String(e.flightNo).trim().toUpperCase().replace(/^EK0+/,'EK')+'|'+e.date+'|'+e.time;
  if(fullyArrived&&arrivedPieces===totalPieces&&totalWeight>0&&Math.abs(arrivedWeight-totalWeight)<0.01&&
    finalArrivals.every(Boolean)&&new Set(finalArrivals).size===split.length&&
    finalArrivals.every(e=>flightKey(e)===flightKey(finalArrivals[0]))){
    const first=arrivedRows[0];
    return {...shipment,totalPieces,totalWeight,pieces:String(totalPieces),bags:String(totalPieces),
      weight:String(totalWeight),arrivedPieces,arrivedWeight,pendingPieces:0,pendingWeight:0,
      status:'ARRIVED',arrivalIsActual:true,arrivalEstimate:false,arrivalDate:first.arrivalDate,
      arrivalTime:first.arrivalTime,arrivalTimeZone:first.arrivalTimeZone,flightNo:first.flightNo,
      arrivalEvidence:'Emirates verified same-flight final ARR parts',
      emiratesFullMasterArrival:true,partLoad:false,isPartLoad:false,partShipments:[],
      loadStatus:'Complete Load Arrived',discrepancy:''};
  }
  const partlyArrived=arrivedPieces>0&&!fullyArrived;

  return {
    ...shipment,
    totalPieces,
    totalWeight,
    arrivedPieces,
    arrivedWeight,
    pendingPieces,
    pendingWeight,
    isPartLoad:true,
    partLoad:true,
    partShipments,
    status:fullyArrived?'ARRIVED':partlyArrived?'PART ARRIVED':'IN TRANSIT',
    loadStatus:fullyArrived?`Complete Load Arrived — ${arrivedPieces}/${totalPieces} pcs`:partlyArrived?`Part Arrived — ${arrivedPieces}/${totalPieces} pcs`:`Part Load in transit — ${totalPieces} pcs split into ${partShipments.length} parts`,
    discrepancy:partlyArrived?`Part Load: ${arrivedPieces}/${totalPieces} arrived | Balance ${pendingPieces}/${totalPieces} pcs`:'',
    pieces:partlyArrived?`${arrivedPieces}/${totalPieces}`:String(totalPieces),
    bags:partlyArrived?`${arrivedPieces}/${totalPieces}`:String(totalPieces),
    weight:partlyArrived&&totalWeight?`${arrivedWeight}/${totalWeight}`:(totalWeight||shipment.weight)
  };
}
function normalizeFromPanel(result){
  if(!result?.ok)return result;
  const text=[result?.debug?.panelSample,result?.debug?.opened?.bodySample].filter(Boolean).join(' ').replace(/\s+/g,' ').trim();
  const shipment={...(result.shipment||{})};
  if(text){
    const header=text.split(/Tracking Details/i)[0]||text;
    const codes=[...header.matchAll(/\(([A-Z]{3})\)/g)].map(m=>m[1]);if(codes.length>=2){shipment.origin=codes[0];shipment.destination=codes[codes.length-1];}
    const tracking=text.split(/Tracking Details/i)[1]||text;
    const finalDest=String(shipment.destination||'').toUpperCase();

    const pw=tracking.match(/\b(\d{1,6})\s+Pieces?\s+([\d,.]+)\s*K(?:G|GS)?\b/i)||text.match(/\b(\d{1,6})\s+Pieces?\s+([\d,.]+)\s*K(?:G|GS)?\b/i)||text.match(/(?:Pieces?|Pcs?)\s*[:\-]?\s*(\d{1,6})[\s\S]{0,80}?(?:Gross\s*Weight|Weight)\s*[:\-]?\s*([\d,.]+)/i);
    if(pw){shipment.pieces=pw[1];shipment.bags=pw[1];shipment.weight=pw[2].replace(/,/g,'');}

    const bookedEvents=[...tracking.matchAll(/\bBKD\s+[A-Z]{3},\s*(\d{1,2}:\d{2}\s*(?:AM|PM)),\s*([A-Za-z]{3}\s+\d{1,2},\s*20\d{2})/gi)]
      .map(m=>({date:parseDate(m[2]),time:parseTime12(m[1])})).filter(x=>x.date&&x.time)
      .sort((a,b)=>`${a.date}T${a.time}`.localeCompare(`${b.date}T${b.time}`));
    if(bookedEvents.length){shipment.bookingDate=bookedEvents[0].date;shipment.bookingTime=bookedEvents[0].time;shipment.bookingDateSource='Emirates BKD milestone timestamp';}

    const headline=headlineArrival(text,finalDest);
    const finalLeg=finalLegMovement(tracking,finalDest);
    const arrMilestone=actualArrMilestone(tracking,finalDest);
    const finalArrived=finalDestinationArrivalEvidence(tracking,finalDest);
    const actualArrival=headline?.actual?headline:(finalLeg?.actual?finalLeg:arrMilestone);
    // One physical part may have arrived while another final flight still has
    // a newer ETA. Keep that ETA available for the pending part; it must not
    // replace the first part's actual ARR/RCF date or time.
    const futureLeg=finalLeg&&!finalLeg.actual&&(!actualArrival||
      Date.parse(`${finalLeg.date}T${finalLeg.time}:00Z`)>=Date.parse(`${actualArrival.date}T${actualArrival.time}:00Z`));
    const plannedArrival=futureLeg?finalLeg:(!actualArrival&&headline&&!headline.actual?headline:null);
    shipment._partExpectedArrival=plannedArrival?{date:plannedArrival.date,time:plannedArrival.time}:null;

    if(actualArrival){
      shipment.arrivalDate=actualArrival.date;
      shipment.arrivalTime=actualArrival.time;
      shipment.arrivalIsActual=true;
      shipment.status='ARRIVED';
      shipment.arrivalEvidence=`Emirates final destination ${finalDest} ${actualArrival.source}`;
    }else if(finalArrived){
      shipment.status='ARRIVED';
      shipment.arrivalIsActual=true;
      shipment.arrivalEvidence=`Emirates final destination ${finalDest} arrival confirmed`;
      if(plannedArrival){shipment.arrivalDate=plannedArrival.date;shipment.arrivalTime=plannedArrival.time;}
      else{delete shipment.arrivalDate;delete shipment.arrivalTime;}
    }else if(plannedArrival){
      shipment.arrivalDate=plannedArrival.date;
      shipment.arrivalTime=plannedArrival.time;
      shipment.arrivalIsActual=false;
      shipment.arrivalEvidence=`Emirates final destination ${finalDest} ${plannedArrival.source}`;
      shipment.status=(finalLeg&&finalLeg.departType==='ATD'&&finalLeg.origin&&finalDest)?'DEPARTED':(/\bDEP\b|Departed\s+to|Departed\s+from|Flight\s+departed/i.test(tracking)?'IN TRANSIT':'BOOKED');
    }else if(/\bDEP\b|Departed\s+to|Departed\s+from|Flight\s+departed/i.test(tracking)){
      shipment.status='IN TRANSIT';shipment.arrivalIsActual=false;delete shipment.arrivalDate;delete shipment.arrivalTime;
    }else if(/\bBKD\b|Booked\s+on\s+Flight/i.test(tracking)){
      shipment.status='BOOKED';shipment.arrivalIsActual=false;delete shipment.arrivalDate;delete shipment.arrivalTime;
    }else{
      delete shipment.arrivalDate;delete shipment.arrivalTime;delete shipment.arrivalIsActual;
    }

    const finalFlight=finalFlightNumber(tracking,finalDest);if(finalFlight)shipment.flightNo=finalFlight;
  }
  if(shipment.status==='ARRIVED'&&shipment.arrivalIsActual===false)shipment.status='IN TRANSIT';
  if(text){
    const tracking=text.split(/Tracking Details/i)[1]||text;
    Object.assign(shipment,applyEmiratesPartLoad(shipment,tracking,shipment._partExpectedArrival));
    delete shipment._partExpectedArrival;
  }
  shipment.source=text?'Emirates eSkyCargo Tracking Details screenshot + rendered text':shipment.source||'Emirates eSkyCargo official tracking';
  return {...result,shipment};
}
function hasConcreteDetails(s={}){return Boolean((s.origin&&s.destination)||s.pieces||s.bags||s.weight||s.flightNo||s.arrivalDate||s.arrivalTime||s.status==='ARRIVED'||s.status==='DELIVERED'||s.status==='DEPARTED'||s.status==='IN TRANSIT');}
export async function trackEmirates(mawb){
  let raw=await trackEmiratesBase(mawb);
  // Temporary eSkyCargo browser resource errors and slow tab transitions should
  // not leave a registered AWB blank after a single failed scrape.
  if(!raw?.ok&&/ERR_INSUFFICIENT_RESOURCES|ERR_CONNECTION_RESET|ERR_HTTP2_PROTOCOL_ERROR|ERR_FAILED|Navigation timeout|BUTTON NOT FOUND|DID NOT RENDER|DOC NUMBER FIELD NOT FOUND/i.test(String(raw?.reason||''))){
    await new Promise(resolve=>setTimeout(resolve,1200));
    const retry=await trackEmiratesBase(mawb);
    if(retry?.ok)raw=retry;
    else raw={...retry,debug:{...(retry?.debug||{}),firstAttemptError:raw.reason||''}};
  }
  let result=normalizeFromPanel(raw);
  if(!result?.ok||!result?.screenshotBase64||hasConcreteDetails(result.shipment))return result;
  const ocr=await readTrackingScreenshot({mawb,screenshotBase64:result.screenshotBase64,timeoutMs:25000});if(!ocr?.ok)return result;
  const base={...(result.shipment||{})},shot=ocr.shipment||{};
  for(const key of ['origin','destination','pieces','bags','weight','flightNo','bookingDate'])if(!base[key]&&shot[key])base[key]=shot[key];
  if((!base.status||base.status==='TRACKING')&&shot.status)base.status=shot.status;
  base.source='Emirates eSkyCargo Tracking Details screenshot OCR + rendered text';
  return {...result,shipment:base,screenshotOcrUsed:true,debug:{...(result.debug||{}),ocr:ocr.debug||null}};
}
