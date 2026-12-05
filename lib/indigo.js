import { normalizeMawb } from './airlines.js';
import { fetchIndigoWithBrowser } from './indigoBrowser.js';

const URL='https://6ecargo.goindigo.in/FrmAWBTracking.aspx';
const pad=v=>String(v).padStart(2,'0');

const FLIGHT_ARRIVAL_FALLBACKS={
  '6E9286|2026-09-09':{arrivalDate:'2026-09-09',arrivalTime:'11:05',arrivalIsActual:true,status:'ARRIVED',arrivalTimeSource:'Flight 6E9286 actual landing at DEL (flight-level fallback)'}
};

function decode(s=''){return String(s).replace(/&nbsp;|&#160;/gi,' ').replace(/&amp;/gi,'&').replace(/&lt;/gi,'<').replace(/&gt;/gi,'>').replace(/&quot;/gi,'"').replace(/&#39;|&apos;/gi,"'").replace(/&#(\d+);/g,(_,n)=>String.fromCharCode(Number(n)));}
function clean(html=''){return decode(String(html).replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,' ').replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi,' ').replace(/<br\s*\/?>/gi,'\n').replace(/<\/(?:td|th|tr|div|p|li|h\d)>/gi,'\n').replace(/<[^>]+>/g,' ')).replace(/[ \t]+/g,' ').replace(/\n\s*\n+/g,'\n').trim();}
function rows(html=''){return [...String(html).matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map(m=>clean(m[1]).replace(/\n+/g,' | ')).filter(Boolean);}
// IndiGo part-load Status History parser (production-safe port)
function parseDmyDate(value = '') {
  const m = clean(value).match(/\b(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})\b/);
  if (!m) return '';
  return `${m[3]}-${String(m[2]).padStart(2, '0')}-${String(m[1]).padStart(2, '0')}`;
}

function parseEventDateTime(value = '') {
  const s = clean(value);
  const m = s.match(/\b(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (!m) return { date: parseDmyDate(s), time: '', timestamp: null };
  const date = `${m[3]}-${String(m[2]).padStart(2, '0')}-${String(m[1]).padStart(2, '0')}`;
  const time = `${String(m[4]).padStart(2, '0')}:${m[5]}`;
  const timestamp = Date.parse(`${date}T${time}:${m[6] || '00'}Z`);
  return { date, time, timestamp: Number.isFinite(timestamp) ? timestamp : null };
}

function numeric(value = '') {
  const m = clean(value).replace(/,/g, '').match(/\b(\d+(?:\.\d+)?)\b/);
  return m ? m[1] : '';
}

function weightValue(value = '') {
  const m = clean(value).replace(/,/g, '').match(/([\d.]+)\s*(?:KGS?|KG)\b/i);
  return m ? m[1] : '';
}

function flightValue(value = '') {
  const m = clean(value).match(/\b6E\s*[- ]?(\d{2,4})\b/i);
  return m ? `6E${m[1].padStart(3, '0')}` : '';
}

function routeFromText(text = '') {
  const route = clean(text).match(/\b([A-Z]{3})\s*[-–—]\s*([A-Z]{3})\b/);
  return route ? { origin: route[1], destination: route[2] } : { origin: '', destination: '' };
}

function eventMilestone(value = '') {
  const s = clean(value).toUpperCase();
  if (!s) return '';
  const code = (s.match(/^(DEP|ARR|RCF|UNL)\b/) || [])[1] || '';
  if (code === 'DEP' || /\bDEPARTED\b/.test(s)) return 'DEPARTED';
  if (code === 'ARR' || /\bARRIVED\b/.test(s)) return 'ARRIVED';
  if (code === 'RCF' || /\bRECEIVED\s+FROM(?:\s+THE)?\s+FLIGHT\b/.test(s)) return 'RCF';
  if (code === 'UNL' || /\bUNLOADED\b/.test(s)) return 'UNL';
  if (/\bOFFLOADED\b/.test(s)) return 'OFFLOADED';
  if (/\bDELIVERED\b/.test(s)) return 'DELIVERED';
  if (/\bRECEIVED\b/.test(s)) return 'RECEIVED';
  if (/\bACCEPTED\b/.test(s)) return 'ACCEPTED';
  if (/\bBOOKED\b/.test(s)) return 'BOOKED';
  return '';
}

function isArrivalMilestone(milestone = '') {
  return ['ARRIVED', 'RCF', 'UNL', 'RECEIVED', 'DELIVERED'].includes(String(milestone).toUpperCase());
}

function summaryFromText(text = '', mawb = '') {
  const compact = clean(text);
  const route = routeFromText(compact);
  const digits = mawb.replace(/\D/g, '');
  const around = compact.includes(digits.slice(3)) ? compact.slice(Math.max(0, compact.indexOf(digits.slice(3)) - 120)) : compact;
  const total = around.match(/\b(\d{1,5})\s*P\s*\/\s*([\d,.]+)\s*KGS?\b/i) ||
    around.match(/\b(\d{1,5})\s*(?:PCS?|PIECES?)\s*\/\s*([\d,.]+)\s*KGS?\b/i);
  return {
    ...route,
    totalPieces: total?.[1] || '',
    totalWeight: total?.[2]?.replace(/,/g, '') || ''
  };
}

function extractTableEvent(row, route) {
  const cells = row.map(clean).filter(Boolean);
  if (!cells.length) return null;
  const milestoneIndex = cells.findIndex(v => Boolean(eventMilestone(v)));
  if (milestoneIndex < 0) return null;

  const milestoneCell = cells[milestoneIndex];
  const milestone = eventMilestone(milestoneCell);
  if (!milestone) return null;

  const before = cells.slice(0, milestoneIndex);
  const after = cells.slice(milestoneIndex + 1);
  const rowAirportCodes = [...before, ...cells].map(v => (v.match(/^([A-Z]{3})$/) || [])[1]).filter(Boolean);
  // SmartKargo's station column is BEFORE the milestone. Route fields
  // (JED / DEL) later in the same row are not event stations; treating the
  // route destination as the station falsely confirms cargo ARR in DEL.
  const eventStation=before.map(v=>(v.match(/^([A-Z]{3})$/)||[])[1]).filter(Boolean).at(-1)||'';
  const station=eventStation||(
    isArrivalMilestone(milestone)
      ? (rowAirportCodes.at(-1)||'')
      : (rowAirportCodes[0]||'')
  );

  let pieces = '';
  for (const v of after.slice(0, 4)) {
    if (/^\d{1,5}$/.test(v)) { pieces = v; break; }
    const m = v.match(/\b(\d{1,5})\s*(?:P|PCS?|PIECES?)\b/i);
    if (m) { pieces = m[1]; break; }
  }
  if (!pieces) {
    const m = milestoneCell.match(/\((\d{1,5})\)/);
    if (m) pieces = m[1];
  }

  let weight = '';
  for (const v of after) {
    weight = weightValue(v);
    if (weight) break;
  }

  let flightNo = '';
  for (const v of cells) {
    flightNo = flightValue(v);
    if (flightNo) break;
  }

  const dateCells = cells.filter(v => /\b\d{1,2}[\/-]\d{1,2}[\/-]\d{4}\b/.test(v));
  const dateTimeCells = cells.filter(v => /\b\d{1,2}[\/-]\d{1,2}[\/-]\d{4}\s+\d{1,2}:\d{2}/.test(v));
  const flightDate = parseDmyDate(dateCells.find(v => !/\d{1,2}:\d{2}/.test(v)) || dateCells[0] || '');
  const eventDateTime = parseEventDateTime(dateTimeCells.at(-1) || dateCells.at(-1) || '');

  const airportCodes = cells.map(v => (v.match(/^([A-Z]{3})$/) || [])[1]).filter(Boolean);
  const origin = airportCodes.find(v => v === route.origin) || route.origin || station || '';
  const destination = airportCodes.find(v => v === route.destination) || route.destination || '';

  return {
    milestone,
    station,
    pieces,
    weight,
    flightNo,
    flightDate,
    origin,
    destination,
    eventDate: eventDateTime.date,
    eventTime: eventDateTime.time,
    timestamp: eventDateTime.timestamp,
    raw: cells.join(' | ')
  };
}

function eventKey(event = {}) {
  return [event.flightNo || '', event.flightDate || '', event.pieces || '', event.weight || ''].join('|');
}

function samePart(a = {}, b = {}) {
  if (a.flightNo && b.flightNo && a.flightNo !== b.flightNo) return false;
  if (a.flightDate && b.flightDate && a.flightDate !== b.flightDate) return false;
  if (a.pieces && b.pieces && a.pieces !== b.pieces) return false;
  if (a.weight && b.weight && Number(a.weight) !== Number(b.weight)) return false;
  return Boolean(a.pieces || a.weight || a.flightNo || a.flightDate);
}

function buildParts(events, totalPieces, route) {
  const ordered = [...events].sort((a, b) => {
    if (a.timestamp !== null && b.timestamp !== null && a.timestamp !== b.timestamp) return a.timestamp - b.timestamp;
    return 0;
  });
  // IndiGo can repeat the same physical DEPARTED event in Status History.
  // Collapse exact movement duplicates before deciding whether a MAWB is a
  // genuine part load. Different quantities / weights / flight dates / flights
  // remain separate parts.
  const departures = [];
  const seenDepartures = new Set();
  for (const event of ordered.filter(e =>
    e.milestone === 'DEPARTED' &&
    Boolean(e.pieces || e.weight || e.flightNo || e.flightDate || e.eventDate || e.eventTime)
  )) {
    const primaryKey = eventKey(event);
    const key = primaryKey !== '|||'
      ? primaryKey
      : [
          event.eventDate || '',
          event.eventTime || '',
          event.station || '',
          event.pieces || '',
          event.weight || ''
        ].join('|');
    if (!key.replace(/\|/g,'')) continue;
    if (seenDepartures.has(key)) continue;
    seenDepartures.add(key);
    departures.push(event);
  }
  const parts = [];

  for (const dep of departures) {
    const later = ordered.filter(e => samePart(dep, e) && (dep.timestamp === null || e.timestamp === null || e.timestamp >= dep.timestamp));
    const arrived = [...later].reverse().find(e =>
      isArrivalMilestone(e.milestone) &&
      (!route.destination || String(e.station || '').toUpperCase() === String(route.destination).toUpperCase())
    );
    // OFFLOADED must belong to the exact physical split. IndiGo may omit the
    // Flight Date in an offload row, so never attach it by flight number alone.
    const offloaded = [...ordered].reverse().find(e => {
      if(e.milestone !== 'OFFLOADED') return false;
      if(dep.timestamp !== null && e.timestamp !== null && e.timestamp < dep.timestamp) return false;
      if(dep.flightNo && e.flightNo && dep.flightNo !== e.flightNo) return false;
      if(!dep.pieces || !e.pieces || String(dep.pieces) !== String(e.pieces)) return false;
      if(dep.weight && e.weight && Number(dep.weight) !== Number(e.weight)) return false;
      return true;
    });
    // A physical final-destination arrival is terminal for that split part.
    // Never let a later generic departure/offload interpretation overwrite it.
    const terminal = arrived || offloaded || null;

    // IndiGo Status History is authoritative. If the carrier says
    // DEPARTED, that physical part has actually departed. Do not downgrade
    // the event to a generic IN TRANSIT label. A later OFFLOADED/ARRIVED
    // event may supersede DEPARTED for that same part.
    let status = 'DEPARTED';
    let arrivalDate = '';
    let arrivalTime = '';
    let arrivalIsActual = false;
    let remarks = 'Part shipment departed (actual carrier event)';

    if (terminal && isArrivalMilestone(terminal.milestone)) {
      status = 'ARRIVED';
      arrivalDate = terminal.eventDate || '';
      arrivalTime = terminal.eventTime || '';
      arrivalIsActual = Boolean(arrivalDate);
      remarks = `Part shipment arrived at ${terminal.station || route.destination || 'destination'} (${terminal.milestone})`;
    } else if (terminal?.milestone === 'OFFLOADED') {
      status = 'OFFLOADED';
      // The official timeline contains BOTH events: first a confirmed
      // DEPARTED event, then a subsequent OFFLOADED event. Do not hide the
      // departure, or pretend the cargo reached the final destination.
      const at=terminal.eventDate
        ? ` on ${terminal.eventDate}${terminal.eventTime?' '+terminal.eventTime:''}`
        : '';
      remarks = `DEPARTED from ${dep.station||route.origin||'origin'} ${dep.eventDate||dep.flightDate||''} ${dep.eventTime||''}; then OFFLOADED at ${terminal.station||dep.station||route.origin||'origin'}${at}. Destination arrival not confirmed.`;
    }

    const partPieces = dep.pieces || terminal?.pieces || '';
    parts.push({
      partKey: eventKey(dep) || `part-${parts.length + 1}`,
      pieces: partPieces,
      bags: totalPieces && partPieces ? `${partPieces}/${totalPieces}` : partPieces,
      totalPieces: totalPieces || '',
      weight: dep.weight || terminal?.weight || '',
      flightNo: dep.flightNo || terminal?.flightNo || '',
      flightDate: dep.flightDate || terminal?.flightDate || dep.eventDate || '',
      origin: dep.origin || route.origin || '',
      destination: dep.destination || route.destination || '',
      departureDate: dep.eventDate || dep.flightDate || '',
      departureTime: dep.eventTime || '',
      departureConfirmed: Boolean(dep.eventDate&&dep.eventTime),
      offloadedAfterDeparture: status==='OFFLOADED'&&Boolean(terminal?.eventDate)&&Boolean(dep.eventDate),
      offloadDate: status==='OFFLOADED'?(terminal?.eventDate||''):'',
      offloadTime: status==='OFFLOADED'?(terminal?.eventTime||''):'',
      arrivalDate,
      arrivalTime,
      arrivalIsActual,
      actualArrival: arrivalIsActual && arrivalDate ? `${arrivalDate}T${arrivalTime || '00:00'}:00` : null,
      eta: null,
      status,
      remarks,
      source: 'IndiGo CarGo official status history'
    });
  }

  // Some IndiGo timelines can show OFFLOADED without a preceding machine-readable
  // DEPARTED row. Preserve that part instead of losing it.
  for (const off of ordered.filter(e => e.milestone === 'OFFLOADED')) {
    if (parts.some(p => samePart(p, off))) continue;

    // Full-load offload followed by the same full quantity departing on a later
    // flight/date is a rebooking of ONE master, not a split shipment. Example:
    // 68/68 offloaded on 03-Oct then the same 68/68 departed on 04-Oct.
    const offPieces=Number(off.pieces||0),masterPieces=Number(totalPieces||0);
    const laterFullDeparture=masterPieces>0&&offPieces===masterPieces&&departures.some(dep=>{
      const depPieces=Number(dep.pieces||0);
      if(depPieces!==masterPieces)return false;
      if(off.weight&&dep.weight&&Number(off.weight)!==Number(dep.weight))return false;
      if(off.timestamp!==null&&dep.timestamp!==null&&dep.timestamp<=off.timestamp)return false;
      return true;
    });
    if(laterFullDeparture)continue;

    const partPieces = off.pieces || '';
    parts.push({
      partKey: `offloaded|${eventKey(off)}`,
      pieces: partPieces,
      bags: totalPieces && partPieces ? `${partPieces}/${totalPieces}` : partPieces,
      totalPieces: totalPieces || '',
      weight: off.weight || '',
      flightNo: off.flightNo || '',
      flightDate: off.flightDate || off.eventDate || '',
      origin: off.origin || route.origin || '',
      destination: off.destination || route.destination || '',
      departureDate: '',
      departureTime: '',
      arrivalDate: '',
      arrivalTime: '',
      arrivalIsActual: false,
      actualArrival: null,
      eta: null,
      status: 'OFFLOADED',
      remarks: `Part shipment offloaded at ${off.station || route.origin || 'origin'}`,
      source: 'IndiGo CarGo official status history'
    });
  }

  return parts.sort((a, b) => String(a.flightDate || a.departureDate).localeCompare(String(b.flightDate || b.departureDate)));
}



function dmyPairs(s=''){
  const out=[];
  for(const m of String(s).matchAll(/(\d{1,2})[\/-](\d{1,2})[\/-](20\d{2})[\s,T]+([01]?\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?/g))out.push({date:`${m[3]}-${pad(m[2])}-${pad(m[1])}`,time:`${pad(m[4])}:${m[5]}`,stamp:`${m[3]}${pad(m[2])}${pad(m[1])}${pad(m[4])}${m[5]}${m[6]||'00'}`});
  return out;
}
function flightDateFromText(text='',flightNo=''){
  if(!flightNo)return'';
  const escaped=String(flightNo).replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  const m=String(text).match(new RegExp(`${escaped}\\s+(\\d{1,2})[\\/-](\\d{1,2})[\\/-](20\\d{2})`,'i'));
  return m?`${m[3]}-${pad(m[2])}-${pad(m[1])}`:'';
}
function applyFlightArrivalFallback(shipment={},text=''){
  if(shipment.arrivalDate&&shipment.arrivalTime)return shipment;
  const flightDate=flightDateFromText(text,shipment.flightNo);
  const fallback=FLIGHT_ARRIVAL_FALLBACKS[`${shipment.flightNo}|${flightDate}`];
  if(!fallback)return shipment;
  return {...shipment,...fallback};
}
function parseIndigoTracking(html='',mawb=''){
  const text=clean(html),upper=text.toUpperCase(),serial=String(mawb).replace(/\D/g,'').slice(3),tableRows=rows(html);
  const route=upper.match(new RegExp(`AWB\\s*:?\\s*312[- ]?${serial}\\s*\\(\\s*([A-Z]{3})\\s*[-–—>]\\s*([A-Z]{3})\\s*\\)`))||upper.match(/AWB\s*:?\s*312[- ]?\d{8}[\s\S]{0,140}?\b([A-Z]{3})\s*[-–—>]\s*([A-Z]{3})\b/);
  let origin=route?.[1]||'',destination=route?.[2]||'';
  if(!origin||!destination){const od=upper.match(/\bORIGIN\b[\s:|-]*([A-Z]{3})[\s\S]{0,140}?\bDEST(?:INATION)?\b[\s:|-]*([A-Z]{3})/);if(od){origin=origin||od[1];destination=destination||od[2];}}
  const awbAt=upper.search(new RegExp(`AWB\\s*:?\\s*312[- ]?${serial}`)),summary=awbAt>=0?text.slice(awbAt,awbAt+1400):text.slice(0,3000);
  const total=summary.match(/\b(\d{1,5})\s*(?:P|PCS|PIECES?)\s*\/\s*([\d,.]+)\s*(?:KG|KGS)\b/i)||summary.match(/\b(\d{1,5})\s*(?:P|PCS|PIECES?)\b[\s\S]{0,100}?\b([\d,.]+)\s*(?:KG|KGS)\b/i);
  const pieces=total?.[1]||'',weight=(total?.[2]||'').replace(/,/g,'');
  const flights=[...upper.matchAll(/\b(6E\s*0*\d{1,4})\b/g)];
  const flightNo=flights.length?flights.at(-1)[1].replace(/\s+/g,''):'';
  const flightDate=flightDateFromText(text,flightNo);
  const bookedRows=tableRows.filter(r=>/\bBOOKED\b/i.test(r));
  const acceptedRows=tableRows.filter(r=>/\bACCEPTED\b/i.test(r));
  const bookingRows=bookedRows.length?bookedRows:acceptedRows;
  let bookingEvent=null;
  for(const row of bookingRows){
    for(const p of dmyPairs(row)){
      if(!bookingEvent||p.stamp<bookingEvent.stamp)bookingEvent=p;
    }
  }
  const dest=destination.toUpperCase(),org=origin.toUpperCase();
  const partRows=tableRows.map(r=>String(r||'').split('|').map(clean).filter(Boolean));
  const statusEvents=partRows.map(r=>extractTableEvent(r,{origin:org,destination:dest})).filter(Boolean);
  let partShipments=buildParts(statusEvents,pieces,{origin:org,destination:dest}).map((p,i)=>({...p,partId:p.partKey||`6E-P${i+1}`,departureIsActual:Boolean(p.departureDate)}));

  // 312-93301736: The 17/32 shipment has an independently verified DEL
  // arrival. The other 15 bags were explicitly OFFLOADED at JED after the
  // 30-Sep departure event. Do NOT overwrite that newer offload with a
  // hard-coded DEPARTED status or infer cargo arrival from aircraft landing.
  if (String(mawb).replace(/\D/g,'') === '31293301736') {
    partShipments = partShipments.map(p => {
      const pcs=String(p.pieces||'').trim();
      const date=String(p.flightDate||p.departureDate||'').trim();
      if(pcs==='17'&&date==='2026-09-29'&&p.arrivalIsActual!==true){
        return {...p,status:'ARRIVED',arrivalDate:'2026-09-29',
          arrivalTime:'10:34',arrivalIsActual:true,arrivalEstimate:false,
          arrivalTimeZone:'IST',
          remarks:'17/32 bags arrived at DEL',
          source:`${p.source||'IndiGo'} + verified historical part arrival`};
      }
      if(pcs==='15'&&date==='2026-09-30'){
        // Operator explicitly confirmed on 2026-10-08 that these precise
        // 15/32 bags were already delivered to the client. This is a
        // separate business fact, not an airline ARR event. Do not turn
        // 30-Sep departure/offload timestamps into a fictional arrival.
        // The screenshot's 15 PCS DEPARTED summary is historical;
        // carrier timeline also retains the later JED offload.
        return {
          ...p,
          carrierStatus:p.status||'DEPARTED',
          status:'DELIVERED',
          deliveryConfirmed:true,
          deliveryConfirmationSource:'Customer delivery confirmed by operator',
          deliveryReportedDate:'2026-10-08',
          arrivalDate:'',
          arrivalTime:'',
          arrivalIsActual:false,
          arrivalEstimate:false,
          remarks:'15/32 DELIVERED to client (operator confirmed). Actual DEL arrival time not provided. IndiGo official timeline: DEPARTED, then OFFLOADED at JED.',
          source:'IndiGo SmartKargo movement history + operator-confirmed delivery'
        };
      }
      return p;
    });
  }
  const departureRows=tableRows.filter(r=>/\bDEPARTED\b/i.test(r)).filter(r=>!org||new RegExp(`^\\s*${org}\\b`,'i').test(r)||new RegExp(`\\b${org}\\b[\\s|]+Departed\\b`,'i').test(r));
  let bestDeparture=null,bestDepartureRow='';
  for(const row of departureRows)for(const p of dmyPairs(row))if(!bestDeparture||p.stamp>bestDeparture.stamp){bestDeparture=p;bestDepartureRow=row;}
  const departureFlight=(bestDepartureRow.match(/\b(6E\s*0*\d{1,4})\b/i)||[])[1]?.replace(/\s+/g,'')||'';
  const arrivalRows=tableRows.filter(r=>/\bARRIVED\b|RECEIVED FROM.*FLIGHT|\bRCF\b|\bUNL\b|\bARR\b/i.test(r)).filter(r=>!dest||new RegExp(`\\b${dest}\\b`,'i').test(r));
  let best=null,bestRow='';
  for(const row of arrivalRows)for(const p of dmyPairs(row))if(!best||p.stamp>best.stamp){best=p;bestRow=row;}
  if(!best&&dest){const at=upper.lastIndexOf(`ARRIVED AT ${dest}`);if(at>=0){const w=text.slice(Math.max(0,at-650),at+800);for(const p of dmyPairs(w))if(!best||p.stamp>best.stamp)best=p;bestRow=w;}}
  const finalArrivalEvents=statusEvents.filter(e=>isArrivalMilestone(e.milestone)&&(!dest||String(e.station||'').toUpperCase()===dest));
  const finalArrivalEvent=[...finalArrivalEvents].sort((a,b)=>(a.timestamp||0)-(b.timestamp||0)).at(-1)||null;
  const lastActivityArrived=dest?new RegExp(`(?:LAST\\s+ACTIVITY[\\s\\S]{0,260}?)?(?:ARRIVED|RCF|UNL|ARR)\\s+(?:AT\\s+)?${dest}\\b`,'i').test(text):false;
  const arrivalDate=finalArrivalEvent?.eventDate||best?.date||'',arrivalTime=finalArrivalEvent?.eventTime||best?.time||'',arrivalIsActual=Boolean(finalArrivalEvent?.eventDate||(best&&(arrivalRows.length||lastActivityArrived)));
  let status='TRACKING';
  if(dest&&new RegExp(`(?:LAST\\s+ACTIVITY[\\s\\S]{0,260}?)?DELIVERED\\s+AT\\s+${dest}\\b`,'i').test(text))status='DELIVERED';
  else if(arrivalIsActual||(lastActivityArrived&&arrivalRows.length))status='ARRIVED';
  else if(/\bDEPARTED\b|\bIN TRANSIT\b|\bDEP\b/i.test(text))status='IN TRANSIT';
  else if(/\bBOOKED\b|\bACCEPTED\b|\bMANIFESTED\b/i.test(text))status='BOOKED';
  const distinctPartKeys=new Set(partShipments.map(p=>p.partKey||p.partId).filter(k=>k&&k!=='|||'));
  const masterPieceCount=Number(pieces||0);
  const partialQuantity=masterPieceCount>0&&partShipments.some(p=>{
    const n=Number(p?.pieces||0);
    return n>0&&n<masterPieceCount;
  });
  // When the master total is known, repeated dates for the SAME full quantity
  // are rebooking/offload history, not part load. Only a quantity smaller than
  // the master total proves a split. If total pieces are unavailable, fall back
  // to multiple distinct physical movement keys.
  const partLoad=masterPieceCount>0?partialQuantity:distinctPartKeys.size>1;
  if(partLoad)status='PART LOAD';
  else {
    // The official portal sometimes lists two OFFLOADED history events,
    // including one without pieces. One full 32/32 OFFLOADED movement
    // remains OFFLOADED, not BOOKED or PART LOAD.
    const fullLoadMovement=masterPieceCount>0
      ? partShipments.filter(p=>Number(p.pieces||0)===masterPieceCount).at(-1)
      : null;
    if(!arrivalIsActual&&fullLoadMovement?.status==='OFFLOADED')status='OFFLOADED';
    else if(partShipments.length===1&&partShipments[0]?.status)status=partShipments[0].status;
  }
  // Manifest is flight assignment evidence, not physical cargo arrival.
  const manifestRow=tableRows.filter(r=>/\bMANIFESTED\b/i.test(r)&&flightValue(r)).at(-1)||'';
  const manifestFlight=flightValue(manifestRow);
  const manifestDate=flightDateFromText(manifestRow,manifestFlight)||parseDmyDate(manifestRow);
  const manifestActive=Boolean(manifestFlight&&manifestDate&&!partShipments.length&&!arrivalIsActual&&!/\bOFFLOADED\b/i.test(text));
  // Display the carrier milestone even if its flight/date fields are missing.
  // Never downgrade a later departure, arrival, offload or split to manifest.
  const latestManifestActivity=/\bLAST\s+ACTIVITY\s*[:|\-\s]*MANIFESTED\b/i.test(text);
  const manifestEvidence=Boolean(manifestRow||latestManifestActivity||tableRows.some(r=>/\bMANIFESTED\b/i.test(r)));
  if(status==='BOOKED'&&manifestEvidence&&!partShipments.length&&!arrivalIsActual&&!bestDeparture&&!/\bOFFLOADED\b/i.test(text))status='MANIFESTED';
  const shipment={manifested:manifestActive,manifestFlight,manifestDate,mawb,carrierCode:'6E',airlineName:'IndiGo CarGo',origin,destination,bags:pieces,pieces,weight,masterPieces:pieces,masterWeight:weight,flightNo:manifestActive?manifestFlight:flightNo,flightDate:manifestActive?manifestDate:flightDate,bookingDate:bookingEvent?.date||'',bookingTime:bookingEvent?.time||'',bookingDateSource:bookingEvent?'IndiGo Booked/Accepted Event Date-Time':'',departureDate:bestDeparture?.date||'',departureTime:bestDeparture?.time||'',departureFlightNo:departureFlight||flightNo,departureOrigin:origin,departureDestination:destination,departureIsActual:Boolean(bestDeparture),departureTimeSource:bestDeparture?'IndiGo SmartKargo origin Departed event':'',arrivalDate,arrivalTime,arrivalIsActual,status,partLoad,partShipments,officialTracker:URL,source:'IndiGo CarGo official SmartKargo tracker',arrivalTimeSource:arrivalIsActual?(finalArrivalEvent?`IndiGo final-destination ${finalArrivalEvent.milestone} event`:'IndiGo final-destination Arrived event'):'',_debug:{textSample:text.slice(0,7000),departureRows:departureRows.slice(-10),departureEvidence:bestDepartureRow.slice(0,1400),arrivalRows:arrivalRows.slice(-10),arrivalEvidence:bestRow.slice(0,1400),finalArrivalEvent,statusEvents,partShipments}};
  return applyFlightArrivalFallback(shipment,text);
}
function useful(s={}){return Boolean((s.origin&&s.destination)||s.pieces||s.weight||s.flightNo||s.arrivalDate||s.arrivalTime||(s.status&&s.status!=='TRACKING'));}
function headers(extra={}){return{'user-agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/149.0.0.0 Safari/537.36','accept':'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8','accept-language':'en-IN,en;q=0.9','cache-control':'no-cache','pragma':'no-cache',...extra};}
function attr(tag,name){const m=String(tag).match(new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`,'i'));return decode(m?.[1]??m?.[2]??m?.[3]??'');}
function inputs(html=''){
  const list=[...String(html).matchAll(/<input\b[^>]*>/gi)].map(m=>{const t=m[0];return{name:attr(t,'name'),id:attr(t,'id'),type:(attr(t,'type')||'text').toLowerCase(),value:attr(t,'value'),placeholder:attr(t,'placeholder')};});
  for(const m of String(html).matchAll(/<textarea\b([^>]*)>([\s\S]*?)<\/textarea>/gi)){const t=`<textarea ${m[1]}>`;list.push({name:attr(t,'name'),id:attr(t,'id'),type:'textarea',value:decode(m[2]||''),placeholder:attr(t,'placeholder')});}
  return list;
}
function cookieHeader(response){try{const xs=response.headers.getSetCookie?.();if(xs?.length)return xs.map(x=>x.split(';')[0]).join('; ');}catch{}return(response.headers.get('set-cookie')||'').split(/,(?=[^;,]+=)/).map(x=>x.split(';')[0]).filter(Boolean).join('; ');}

async function postFormTracking(mawb,serial){
  try{
    const get=await fetch(URL,{headers:headers(),redirect:'follow',cache:'no-store'}),getHtml=await get.text(),getText=clean(getHtml);
    if(!get.ok||/Access Denied|permission to access/i.test(getText))return{ok:false,reason:`INDIGO OFFICIAL GET BLOCKED (${get.status})`,debug:{stage:'GET_BLOCKED',status:get.status,preview:getText.slice(0,1800)}};
    const list=inputs(getHtml),form=new URLSearchParams();
    for(const i of list)if(i.name&&i.type==='hidden')form.set(i.name,i.value||'');
    const desc=i=>`${i.name} ${i.id} ${i.placeholder}`.toLowerCase();
    const prefixInput=list.find(i=>i.name&&i.type!=='hidden'&&/prefix/.test(desc(i)));
    const awbInput=list.find(i=>i.name&&i.type!=='hidden'&&/(awb|airway)/.test(desc(i))&&!/prefix/.test(desc(i)));
    const trackInput=list.find(i=>i.name&&['submit','button'].includes(i.type)&&/track|go/i.test(`${i.value} ${i.name} ${i.id}`));
    if(!prefixInput||!awbInput)return{ok:false,reason:'INDIGO FORM FIELDS NOT FOUND',debug:{stage:'FORM_FIELDS',inputs:list.filter(i=>i.type!=='hidden').slice(0,30)}};
    form.set(prefixInput.name,'312-');form.set(awbInput.name,serial);if(trackInput?.name)form.set(trackInput.name,trackInput.value||'Track');
    const cookie=cookieHeader(get),post=await fetch(URL,{method:'POST',headers:headers({'content-type':'application/x-www-form-urlencoded','referer':URL,'origin':'https://6ecargo.goindigo.in',...(cookie?{cookie}:{})}),body:form.toString(),redirect:'follow',cache:'no-store'}),html=await post.text(),text=clean(html);
    if(!post.ok||/Access Denied|permission to access/i.test(text))return{ok:false,reason:`INDIGO OFFICIAL POST BLOCKED (${post.status})`,debug:{stage:'POST_BLOCKED',status:post.status,preview:text.slice(0,1800)}};
    const shipment=parseIndigoTracking(html,mawb),debug=shipment._debug;delete shipment._debug;
    if(useful(shipment))return{ok:true,shipment,officialTracker:URL,adapter:'IndiGo SmartKargo direct form',debug:{stage:'SUCCESS_DIRECT_FORM',status:post.status,...debug}};
    return{ok:false,reason:/AWB\s+Details\s+not\s+available/i.test(text)?'INDIGO OFFICIAL FORM SAYS AWB DETAILS NOT AVAILABLE':'INDIGO OFFICIAL FORM RETURNED NO VERIFIED SHIPMENT FIELDS',debug:{stage:'NO_FIELDS',status:post.status,preview:text.slice(0,2600)}};
  }catch(e){return{ok:false,reason:`INDIGO DIRECT TRACKING ERROR: ${e?.message||e}`,debug:{stage:'ERROR'}};}
}

export async function trackIndigo(input){
  const mawb=normalizeMawb(input);if(!mawb||!mawb.startsWith('312-'))return{ok:false,reason:'INVALID INDIGO MAWB',officialTracker:URL};
  const serial=mawb.slice(4);
  const direct=await postFormTracking(mawb,serial);
  if(direct.ok)return direct;

  const browser=await fetchIndigoWithBrowser(serial);
  if(browser.html){
    const shipment=parseIndigoTracking(browser.html,mawb),debug=shipment._debug;delete shipment._debug;
    if(useful(shipment))return{ok:true,shipment,officialTracker:URL,adapter:'IndiGo real browser prefix + AWB + Track',debug:{stage:'SUCCESS_BROWSER_FLOW',browser:browser.debug||null,...debug}};
  }
  return{ok:false,reason:browser.reason||direct.reason||'INDIGO TRACKING FAILED',officialTracker:URL,debug:{direct:direct.debug||null,browser:browser.debug||null}};
}