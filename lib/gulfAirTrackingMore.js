import { normalizeMawb } from './airlines.js';
import { gulfPartsFromEvents } from './gulfAirParcels.js';

const API = 'https://api.trackingmore.com/v4/awb';
const SOURCE = 'TrackingMore Gulf Air AWB API';
const pending = new Map();
const list = value => Array.isArray(value) ? value : value && typeof value === 'object' ? [value] : [];
const clean = value => String(value ?? '').trim();
const airport = value => clean(value).toUpperCase().match(/^[A-Z]{3}$/)?.[0] || '';
const flight = value => clean(value).toUpperCase().replace(/[\s-]/g, '').match(/^GF\d{1,4}$/)?.[0] || '';
const quantity = value => clean(value).replace(/,/g, '').match(/^\d+(?:\.\d+)?/)?.[0] || '';
const stamp = value => {
  const match = clean(value).match(/^(\d{4}-\d{2}-\d{2})(?:[T ](\d{1,2}:\d{2}))?/);
  return { date: match?.[1] || '', time: match?.[2]?.padStart(5, '0') || '' };
};
const arrivalCodes = ['ARR', 'RCF', 'NFD', 'DLV'];
const eventCodes = [...arrivalCodes, 'DEP', 'BKD', 'PRE', 'MAN', 'RCS', 'OFF'];
const eventCode = (...values) => values.map(value =>
  clean(value).toUpperCase().match(new RegExp('\\b(' + eventCodes.join('|') + ')\\b'))?.[1]
).find(Boolean) || '';
const unique = (items, key) => [...new Map(items.map(item => [key(item), item])).values()];
const byDate = (a, b) => (a.date + a.time).localeCompare(b.date + b.time);

export function parseTrackingMoreGulf(data, mawb, airline = {}) {
  if (normalizeMawb(data?.awb_number) !== mawb) return null;
  const state = clean(data.awb_status).toLowerCase();
  if (['pending', 'notfound'].includes(state) || ['NOT', 'NFC', 'NFE'].includes(data.awb_substatus)) return null;
  const trackingHistory = unique(list(data.track_info), e => JSON.stringify([
    e.actual_date, e.plan_date, e.flight_number, e.station, e.piece, e.weight,
    e.status, e.event, e.checkpoint_status, e.checkpoint_substatus
  ]));
  const events = trackingHistory.map(e => ({
    ...stamp(e.actual_date || e.plan_date), actual: Boolean(stamp(e.actual_date).date),
    code: eventCode(e.checkpoint_substatus, e.status, e.event),
    station: airport(e.station), flightNo: flight(e.flight_number),
    pieces: quantity(e.piece), weight: quantity(e.weight), description: clean(e.event)
  })).filter(e => e.code).sort(byDate);
  const origin = airport(data.origin);
  const destination = airport(data.destination);
  const pieces = quantity(data.piece);
  const weight = quantity(data.weight);
  const flightRows = list(data.flight_info_new);
  const legacy = data.flight_info || data['flight_info (Legacy)'];
  const rows = flightRows.length ? flightRows : legacy?.depart_station ? [legacy] :
    Object.entries(legacy || {}).map(([flight_number, row]) => ({ ...row, flight_number }));
  const legs = unique(rows.map(row => {
    const from = airport(row.depart_station), to = airport(row.arrival_station);
    const dep = stamp(row.depart_time), planned = stamp(row.plan_depart_time);
    const arr = stamp(row.arrival_time), eta = stamp(row.plan_arrival_time);
    const flightNo = flight(row.flight_number) || events.findLast(e =>
      e.code === 'DEP' && e.station === from && e.date === (dep.date || planned.date))?.flightNo || '';
    return {
      flightNo, origin: from, destination: to, departureDate: dep.date || planned.date,
      departureTime: dep.time || planned.time, departureIsActual: Boolean(dep.date),
      aircraftArrivalDate: arr.date, aircraftArrivalTime: arr.time,
      aircraftArrivalIsActual: Boolean(arr.time), aircraftArrivalTimeSource: arr.time ? SOURCE : '',
      scheduledArrivalDate: eta.date, scheduledArrivalTime: eta.time,
      pieces: quantity(row.piece), weight: quantity(row.weight)
    };
  }).filter(leg => leg.flightNo && leg.origin && leg.destination), leg => JSON.stringify(leg));
  const departed = events.findLast(e => e.code === 'DEP' && e.actual);
  const finalLeg = legs.findLast(leg => leg.destination === destination) || legs.at(-1);
  const depLeg = legs.findLast(leg => leg.flightNo === departed?.flightNo &&
    leg.origin === departed.station && leg.departureDate === departed.date) || finalLeg;
  const arrived = events.findLast(e => e.actual && destination && e.station === destination &&
    arrivalCodes.includes(e.code) && (!e.pieces || Number(e.pieces) === Number(pieces)));
  const booking = events.find(e => e.code === 'BKD') || events.find(e => e.code === 'RCS');
  const airlineInfo = data.airline_info || {};
  let shipment = {
    mawb, carrierCode: 'GF', airlineName: clean(airlineInfo.name) || airline.name || 'Gulf Air Cargo',
    airlineInfo, officialTracker: clean(airlineInfo.track_url) || airline.url || '',
    origin, destination, via: list(data.flight_way_station).map(airport)
      .filter(station => station && station !== origin && station !== destination).join(' / '),
    pieces, bags: pieces, weight, bookingDate: booking?.date || '',
    flightNo: finalLeg?.flightNo || departed?.flightNo || arrived?.flightNo || events.findLast(e => e.flightNo)?.flightNo || '',
    flightDate: finalLeg?.departureDate || departed?.date || '',
    finalFlightNo: finalLeg?.flightNo || '', finalFlightDate: finalLeg?.departureDate || '',
    finalDepartureOrigin: finalLeg?.origin || '', finalDepartureDestination: finalLeg?.destination || '',
    departureFlightNo: departed?.flightNo || depLeg?.flightNo || '',
    departureOrigin: departed?.station || depLeg?.origin || origin,
    departureDate: departed?.date || depLeg?.departureDate || '',
    departureTime: departed?.time || depLeg?.departureTime || '',
    departureTimeZone: 'LOCAL', departureIsActual: Boolean(departed || depLeg?.departureIsActual),
    arrivalDate: arrived?.date || '', arrivalTime: arrived?.time || '',
    arrivalStation: arrived?.station || '', arrivalTimeZone: 'LOCAL', arrivalIsActual: Boolean(arrived),
    status: arrived ? (arrived.code === 'DLV' ? 'DELIVERED' : 'ARRIVED') :
      departed || depLeg?.departureIsActual || state === 'transit' ? 'IN TRANSIT' :
      events.some(e => e.code === 'MAN') ? 'MANIFESTED' : booking || ['booked', 'received'].includes(state) ? 'BOOKED' : 'TRACKING',
    scheduledArrivalDate: finalLeg?.scheduledArrivalDate || '', scheduledArrivalTime: finalLeg?.scheduledArrivalTime || '',
    aircraftArrivalDate: finalLeg?.aircraftArrivalDate || '', aircraftArrivalTime: finalLeg?.aircraftArrivalTime || '',
    aircraftArrivalIsActual: finalLeg?.aircraftArrivalIsActual || false,
    aircraftArrivalTimeSource: finalLeg?.aircraftArrivalTimeSource || '',
    flightLegs: legs, trackingHistory, shipmentEvents: events, source: SOURCE
  };
  // Use physical quantities from the final leg when available, avoiding
  // counting the same pieces again on connections or repeated checkpoints.
  const movement = events.filter(e => e.code !== 'NFD' &&
    (e.actual || ![...arrivalCodes, 'DEP'].includes(e.code)));
  for (const leg of legs) {
    if (!leg.pieces || !leg.weight || !leg.departureDate) continue;
    movement.push({
      code: leg.departureIsActual ? 'DEP' : 'BKD', date: leg.departureDate, time: leg.departureTime,
      station: leg.origin, flightNo: leg.flightNo, pieces: leg.pieces, weight: leg.weight
    });
  }
  const finalFlights = new Set(legs.filter(leg => leg.destination === destination).map(leg => leg.flightNo));
  const finalMovement = movement.filter(event => finalFlights.has(event.flightNo));
  const partSource = gulfPartsFromEvents(shipment, finalMovement, 'LOCAL', 'TrackingMore Gulf Air');
  shipment = partSource.isPartLoad ? partSource : gulfPartsFromEvents(shipment, movement, 'LOCAL', 'TrackingMore Gulf Air');
  if (shipment.isPartLoad && shipment.arrivedPieces === Number(pieces) && !shipment.arrivalDate) {
    const last = shipment.partShipments.map(part => ({date:part.arrivalDate,time:part.arrivalTime})).sort(byDate).at(-1);
    Object.assign(shipment, {arrivalDate:last.date, arrivalTime:last.time, arrivalStation:destination, arrivalIsActual:true});
  }
  return (origin && destination) || pieces || weight || shipment.flightNo || events.length ? shipment : null;
}

async function request(key, path, body) {
  const response = await fetch(API + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'Tracking-Api-Key': key, 'content-type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(15000), cache: 'no-store'
  });
  const payload = await response.json();
  return { code: Number(payload.meta?.code ?? response.status), data: payload.data };
}

async function lookup(mawb, airline, key) {
  const path = '/get?' + new URLSearchParams({ awb_numbers: mawb });
  const matches = row => normalizeMawb(row?.awb_number) === mawb;
  let result = await request(key, path);
  const existing = list(result.data?.success).find(matches);
  const lookupError = list(result.data?.error).find(matches);
  // 4165 means unregistered. A registered shipment with NotFound status is
  // queried again by the existing Gulf refresh schedule without recreating it.
  if (!existing && (result.code === 4165 || (result.code === 200 && Number(lookupError?.errorcode) === 4165))) {
    const created = await request(key, '', { awb_number: mawb });
    if (created.code === 200 && matches(created.data)) {
      return trackingResult(created.data, mawb, airline);
    }
    if (created.code !== 200 && created.code !== 4101) return failure(created.code);
    result = await request(key, path);
  }
  if (result.code !== 200) return failure(result.code);
  const data = list(result.data?.success).find(matches);
  return data ? trackingResult(data, mawb, airline) : failure(lookupError?.errorcode || 'NO_MATCHING_AWB');
}

function failure(code) {
  return { ok: false, reason: 'TRACKINGMORE ' + code, debug: { provider: SOURCE, code } };
}

function trackingResult(data, mawb, airline) {
  const shipment = parseTrackingMoreGulf(data, mawb, airline);
  return shipment ? { ok: true, shipment } :
    failure(clean(data.awb_status) || 'NO_VERIFIED_AWB_DATA');
}

export async function trackTrackingMoreGulf(input, airline, key) {
  const mawb = normalizeMawb(input);
  if (!/^072-\d{8}$/.test(mawb || '')) return failure('INVALID_GULF_AWB');
  if (!key) return failure('API KEY NOT CONFIGURED');
  if (!pending.has(mawb)) {
    pending.set(mawb, lookup(mawb, airline, key)
      .catch(() => failure('REQUEST FAILED')).finally(() => pending.delete(mawb)));
  }
  return pending.get(mawb);
}
