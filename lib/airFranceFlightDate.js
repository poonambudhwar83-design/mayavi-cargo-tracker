import { localAirportTimeToIst } from './exportIst.js';

const clock = (date, time, zone, airport) => {
  const padded = String(time || '').padStart(5, '0');
  return (zone !== 'IST' && localAirportTimeToIst(date, padded, airport)) ||
    { date, time: padded, timeZone: zone || 'LOCAL' };
};

function actualEvents(row) {
  const api = (row.airFranceEvents || []).map(event => ({
    ...event, code: event.eventCode, station: event.location, timeZone: event.zone
  }));
  const page = [...(row.klmListEvents || []), ...(row.klmStationEvents || [])];
  return [...api, ...page].filter(event => !event.estimated && event.station && event.date && event.time)
    .map(event => ({
      ...event, ...clock(event.date, event.time, event.timeZone, event.station)
    })).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
}

function applyArrival(row, events, saved) {
  const arrivals = events.filter(event => event.station === row.destination &&
    /^(ARR|RCF|DLV|ARRIVAL|ARRIVED|DELIVERED)$/.test(event.code));
  if (!arrivals.length) return;
  const total = Number(row.pieces || row.masterPieces || saved.pieces || saved.masterPieces);
  const quantified = arrivals.filter(event => Number(event.pieces) > 0);
  const byFlight = new Map();
  let arrived = 0;
  let complete;
  for (const event of quantified) {
    const pieces = Number(event.pieces);
    if (event.flightNo && event.flightDate && !/^(DLV|DELIVERED)$/.test(event.code)) {
      const key = event.flightNo + '|' + event.flightDate;
      byFlight.set(key, Math.max(pieces, byFlight.get(key) || 0));
    }
    arrived = Math.max(arrived, pieces, [...byFlight.values()].reduce((sum, value) => sum + value, 0));
    if (total > 0 && arrived >= total) {
      complete = event;
      break;
    }
  }
  const splitBooking = total > 0 && row.flightSchedule?.some(leg =>
    leg.destination === row.destination && Number(leg.pieces) > 0 && Number(leg.pieces) < total);
  if (!complete && !quantified.length && !splitBooking) complete = arrivals[0];
  if (arrived > 0) row.arrivedPieces = String(total > 0 ? Math.min(total, arrived) : arrived);
  if (total > 0 && (arrived > 0 || complete)) {
    row.totalPieces = String(total);
    row.remainingPieces = String(complete ? 0 : Math.max(0, total - arrived));
  }
  row.arrivalIsActual = Boolean(complete);
  row.arrivalVerifiedAbsent = false;
  if (complete) {
    row.status = arrivals.some(event => /^(DLV|DELIVERED)$/.test(event.code) &&
      (!total || Number(event.pieces) >= total || (!quantified.length && !splitBooking)))
      ? 'DELIVERED' : 'ARRIVED';
    row.arrivalDate = row.actualArrivalDate = complete.date;
    row.arrivalTime = row.actualArrivalTime = complete.time;
    row.arrivalTimeZone = row.actualArrivalTimeZone = complete.timeZone;
    row.arrivalTimeSource = (row.source || 'AFKLM') + ' destination ' + complete.code;
    row.arrivalEstimate = false;
    if (total > 0) row.arrivedPieces = String(total);
  } else {
    row.status = 'PART ARRIVED';
    row.arrivalDate = row.scheduledArrivalDate || '';
    row.arrivalTime = row.scheduledArrivalTime || '';
    row.arrivalTimeZone = row.scheduledArrivalTimeZone || '';
    row.arrivalTimeSource = row.scheduledArrivalTimeSource || '';
    row.arrivalEstimate = Boolean(row.arrivalDate && row.arrivalTime);
  }
}

export function prepareAirFranceTracking(shipment, saved = {}) {
  const s = { ...shipment };
  const events = actualEvents(s);
  const finalLeg = (s.flightSchedule || []).find(leg => leg.destination === s.destination &&
    leg.flightNo === (s.finalFlightNo || s.flightNo) &&
    leg.departureDate === (s.finalFlightDate || s.flightDate));
  const savedLeg = saved.destination === s.destination
    ? (saved.flightSchedule || []).find(leg => leg.destination === s.destination &&
      leg.flightNo === (saved.finalFlightNo || saved.flightNo) &&
      leg.departureDate === (saved.finalFlightDate || saved.flightDate))
    : null;
  const leg = finalLeg || savedLeg;
  const via = String(s.via || saved.via || '').split(/\s*\/\s*/).filter(Boolean);
  const station = leg?.origin || via.at(-1) || s.origin;
  const routeKnown = Boolean(leg || via.length || (s.origin && s.destination));
  s.airFranceOfficialSchedule = Boolean(finalLeg);
  if (finalLeg?.departureTime) {
    const departure = clock(finalLeg.departureIstDate || finalLeg.departureDate, finalLeg.departureTime,
      finalLeg.departureTimeZone, finalLeg.origin);
    s.airFranceScheduledDepartureDate = departure.date;
    s.airFranceScheduledDepartureTime = departure.time;
    s.airFranceScheduledDepartureTimeZone = departure.timeZone;
  }
  const finalDeparture = events.findLast(event => /^(DEP|DEPARTED)$/.test(event.code) &&
    (event.destination ? event.destination === s.destination :
      routeKnown && event.station === station &&
      (!event.flightNo || !leg || event.flightNo.replace(/^(\D+)0+(?=\d)/,'$1') ===
       leg.flightNo.replace(/^(\D+)0+(?=\d)/,'$1'))));
  if (finalDeparture) {
    s.finalDepartureOrigin = finalDeparture.station;
    s.finalDepartureDestination = s.destination;
    s.finalDepartureIsActual = true;
    s.airFranceFinalLegVerified = true;
    s.finalDepartureDate = s.departureDate = finalDeparture.date;
    s.finalDepartureTime = s.departureTime = finalDeparture.time;
    s.finalDepartureTimeZone = s.departureTimeZone = finalDeparture.timeZone;
    s.departureOrigin = finalDeparture.station;
    s.departureDestination = s.destination;
    s.departureFlightNo = finalDeparture.flightNo || leg?.flightNo || '';
    s.departureIsActual = true;
    s.departureTimeSource = (s.source || 'AFKLM') + ' actual final departure';
  }
  const originDeparture = events.find(event => /^(DEP|DEPARTED)$/.test(event.code) &&
    event.station === s.origin);
  if (originDeparture) {
    s.originDepartureDate = originDeparture.date;
    s.originDepartureTime = originDeparture.time;
    s.originDepartureTimeZone = originDeparture.timeZone;
  }
  const hubArrival = events.findLast(event => event.station !== s.destination &&
    event.station !== s.origin && /^(ARR|RCF|ARRIVAL|ARRIVED)$/.test(event.code));
  if (hubArrival && !finalDeparture && s.finalDepartureIsActual !== true) s.finalDepartureIsActual = false;
  if (s.finalDepartureIsActual === true && s.finalDepartureDate && s.finalDepartureTime) {
    const departure = clock(s.finalDepartureDate,s.finalDepartureTime,s.finalDepartureTimeZone,s.finalDepartureOrigin);
    s.finalDepartureDate = departure.date;
    s.finalDepartureTime = departure.time;
    s.finalDepartureTimeZone = departure.timeZone;
  }
  if (s.arrivalIsActual !== true && s.status !== 'PART ARRIVED') {
    if (finalDeparture || s.finalDepartureIsActual === true) s.status = 'DEPARTED';
    else if (s.departureIsActual || hubArrival || s.status === 'DEPARTED') s.status = 'IN TRANSIT';
  }
  if (hubArrival && !finalDeparture) s.currentLocation = hubArrival.station;
  applyArrival(s, events, saved);
  delete s.airFranceEvents;
  return s;
}

const DEPARTURE = [
  'departureDate', 'departureTime', 'departureOrigin', 'departureDestination',
  'departureFlightNo', 'departureIsActual', 'departureTimeZone', 'departureTimeSource'
];
const FINAL_DEPARTURE = [
  'finalDepartureOrigin', 'finalDepartureDestination', 'finalDepartureIsActual',
  'finalDepartureDate', 'finalDepartureTime', 'finalDepartureTimeZone'
];
const ORIGIN_DEPARTURE = ['originDepartureDate', 'originDepartureTime', 'originDepartureTimeZone'];
const SCHEDULE = [
  'flightNo', 'flightDate', 'finalFlightNo', 'finalFlightDate', 'flightSchedule',
  'airFranceFinalLegVerified', 'scheduledArrivalDate', 'scheduledArrivalTime',
  'scheduledArrivalTimeZone', 'scheduledArrivalTimeSource', 'airFranceScheduledDepartureTime',
  'airFranceScheduledDepartureTimeZone', 'airFranceScheduledDepartureDate'
];
const ARRIVAL = [
  'arrivalDate', 'arrivalTime', 'arrivalTimeZone', 'arrivalTimeSource', 'arrivalIsActual',
  'arrivalEstimate', 'arrivalVerifiedAbsent', 'actualArrival', 'actualArrivalDate',
  'actualArrivalTime', 'actualArrivalTimeZone', 'eta'
];

const flightDate = row => row.finalFlightDate || row.flightDate;
function finalDeparted(row) {
  return row.finalDepartureIsActual === true &&
    (!row.finalDepartureDestination || row.finalDepartureDestination === row.destination);
}

function retain(result, saved, keys) {
  for (const key of keys) {
    if (Object.hasOwn(saved, key)) result[key] = saved[key];
    else delete result[key];
  }
}

function confirmedScheduleChange(saved, live) {
  if (live.airFranceOfficialSchedule !== true || !flightDate(live)) return false;
  const oldFlight = saved.finalFlightNo || saved.flightNo;
  const newFlight = live.finalFlightNo || live.flightNo;
  const legs = live.flightSchedule || [];
  const replacement = legs.find(leg => leg.flightNo === newFlight &&
    leg.departureDate === flightDate(live) && leg.destination === live.destination &&
    /^(CONFIRMED|BOOKED|REBOOKED|RESCHEDULED|BKD)$/.test(leg.flightStatus));
  if (!replacement) return false;
  return /^(REBOOKED|RESCHEDULED)$/.test(replacement.flightStatus) ||
    legs.some(leg => leg.flightNo === oldFlight && leg.departureDate === flightDate(saved) &&
      leg.destination === saved.destination && /^(CANCELLED|CANCELED)$/.test(leg.flightStatus));
}

export function preserveAirFranceFlightDate(saved, live) {
  if (!live.airFranceLiveVerifiedAt) return { ...saved };
  if (Date.parse(saved.airFranceLiveVerifiedAt) > Date.parse(live.airFranceLiveVerifiedAt))
    return { ...saved };
  const result = { ...live };
  if (saved.destination && live.destination && saved.destination !== live.destination) return result;

  if (live.status === 'TRACKING' && saved.status) result.status = saved.status;
  const hadFinalDeparture = finalDeparted(saved);
  const hadActualArrival = saved.arrivalIsActual === true;
  const retainSchedule = hadFinalDeparture || hadActualArrival || !confirmedScheduleChange(saved, live);
  const sameLeg = live.airFranceOfficialSchedule && flightDate(saved) === flightDate(live) &&
    (saved.finalFlightNo || saved.flightNo) === (live.finalFlightNo || live.flightNo);
  const freshEta = sameLeg && live.scheduledArrivalDate && live.scheduledArrivalTime &&
    (!saved.scheduledArrivalDate || live.scheduledArrivalDate === saved.scheduledArrivalDate);
  if (retainSchedule && flightDate(saved))
    retain(result, saved, SCHEDULE.filter(key => !key.startsWith('scheduledArrival') &&
      (!sameLeg || (!live[key] && Boolean(saved[key])))));
  if (retainSchedule && !freshEta && (saved.scheduledArrivalDate || (flightDate(saved) && !sameLeg))) {
    retain(result, saved, SCHEDULE.filter(key => key.startsWith('scheduledArrival')));
  }
  if (hadFinalDeparture) retain(result, saved, FINAL_DEPARTURE);
  if (saved.originDepartureDate && saved.originDepartureTime) retain(result, saved, ORIGIN_DEPARTURE);
  else if (saved.departureIsActual === true && saved.origin && saved.departureOrigin === saved.origin) {
    result.originDepartureDate = saved.departureDate;
    result.originDepartureTime = saved.departureTime;
    result.originDepartureTimeZone = saved.departureTimeZone;
  }
  if (saved.departureIsActual === true &&
      (hadFinalDeparture || !finalDeparted(live) || saved.departureOrigin === live.departureOrigin)) {
    retain(result, saved, DEPARTURE);
  } else if (flightDate(saved) && retainSchedule && live.departureIsActual !== true &&
      saved.departureDate && saved.departureIsActual !== true) {
    retain(result, saved, DEPARTURE);
  }

  if (hadActualArrival || (retainSchedule && !freshEta && live.arrivalIsActual !== true &&
      saved.arrivalDate && saved.arrivalEstimate === true)) retain(result, saved, ARRIVAL);
  else if (retainSchedule && !freshEta && live.arrivalIsActual !== true && flightDate(saved) && !sameLeg) {
    for (const key of ARRIVAL) delete result[key];
    if (saved.scheduledArrivalDate) {
      result.arrivalDate = saved.scheduledArrivalDate;
      result.arrivalTime = saved.scheduledArrivalTime;
      result.arrivalTimeZone = saved.scheduledArrivalTimeZone;
      result.arrivalIsActual = false;
      result.arrivalEstimate = true;
    }
  }
  if (live.arrivalIsActual !== true && saved.status === 'PART ARRIVED' &&
      (live.status !== 'PART ARRIVED' || Number(saved.arrivedPieces) > Number(live.arrivedPieces || 0))) {
    retain(result, saved, ['arrivedPieces', 'arrivedWeight', 'remainingPieces', 'remainingWeight']);
    result.status = 'PART ARRIVED';
  }
  result.arrivalVerifiedAbsent = false;
  if (hadActualArrival) {
    result.status = /DELIVERED/i.test(saved.status) || live.status === 'DELIVERED' ? 'DELIVERED' : 'ARRIVED';
  } else if (live.arrivalIsActual !== true && !/DELAY|OFFLOAD|PART ARRIVED/.test(live.status || '')) {
    if (hadFinalDeparture) result.status = 'DEPARTED';
    else if (saved.departureIsActual === true && !finalDeparted(live)) result.status = 'IN TRANSIT';
  }
  return result;
}

function passed(date, time, now) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) return false;
  const clock = String(time || '').padStart(5, '0');
  return clock.match(/^\d{2}:\d{2}$/)
    ? `${date}T${clock}` < now.slice(0, 16)
    : date < now.slice(0, 10);
}

export function airFranceDelayStatus(row, now = new Date()) {
  if (!/^057\D?\d{8}$/.test(String(row.mawb || row.awb || '')) ||
      row.arrivalIsActual === true || /DELIVERED|CANCELLED|CANCELED/.test(row.status || '')) return '';
  // Tracking dates displayed by Mayavi are normalized to IST.
  const ist = new Date(now.getTime() + 330 * 60_000).toISOString();
  const arrival = row.scheduledArrivalDate || (row.arrivalEstimate === true ? row.arrivalDate : '');
  const arrivalTime = row.scheduledArrivalDate ? row.scheduledArrivalTime : row.arrivalTime;
  if (passed(arrival, arrivalTime, ist) || (!finalDeparted(row) &&
      passed(row.airFranceScheduledDepartureDate || flightDate(row) || (!row.departureIsActual && row.departureDate),
        row.airFranceScheduledDepartureTimeZone === 'IST' ? row.airFranceScheduledDepartureTime : '', ist))) {
    return 'DELAYED';
  }
  return '';
}
