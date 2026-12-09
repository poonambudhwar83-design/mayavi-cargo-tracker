import { localAirportTimeToIst } from './exportIst.js';

export function prepareAirFranceTracking(shipment) {
  const s = { ...shipment };
  const via=String(s.via||'').split(/\s*\/\s*/).filter(Boolean);
  const finalLeg=(s.flightSchedule||[]).find(leg=>leg.destination===s.destination&&
    leg.flightNo===(s.finalFlightNo||s.flightNo)&&leg.departureDate===(s.finalFlightDate||s.flightDate));
  const finalStation=s.finalDepartureOrigin||finalLeg?.origin||via.at(-1)||s.origin;
  s.airFranceOfficialSchedule=Boolean(finalLeg);
  if(finalLeg?.departureTime){
    const departure=localAirportTimeToIst(finalLeg.departureDate,finalLeg.departureTime,finalLeg.origin);
    s.airFranceScheduledDepartureDate=departure?.date||finalLeg.departureDate;
    s.airFranceScheduledDepartureTime=departure?.time||finalLeg.departureTime;
    s.airFranceScheduledDepartureTimeZone=departure?.timeZone||'LOCAL';
  }
  if(s.departureIsActual===true&&s.departureOrigin&&s.departureOrigin===finalStation){
    s.finalDepartureOrigin=finalStation;
    s.finalDepartureDestination=s.destination;
    s.finalDepartureIsActual=true;
    s.finalDepartureDate||=s.departureDate;
    s.finalDepartureTime||=s.departureTime;
    s.finalDepartureTimeZone||=s.departureTimeZone;
  }
  if(s.arrivalIsActual!==true&&s.status==='DEPARTED'&&s.finalDepartureIsActual!==true)
    s.status='IN TRANSIT';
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
const finalStation = row => row.finalDepartureOrigin ||
  String(row.via || '').split(/\s*\/\s*/).filter(Boolean).at(-1) || row.origin;
function finalDeparted(row) {
  return row.finalDepartureIsActual === true ||
    (row.departureIsActual === true && Boolean(row.departureOrigin) &&
      row.departureOrigin === finalStation(row));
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
    Boolean(oldFlight && newFlight !== oldFlight) ||
    legs.some(leg => leg.flightNo === oldFlight && leg.departureDate === flightDate(saved) &&
      leg.destination === saved.destination && /^(CANCELLED|CANCELED)$/.test(leg.flightStatus));
}

export function preserveAirFranceFlightDate(saved, live) {
  if (!live.airFranceLiveVerifiedAt) return live;
  const result = { ...live };
  if (saved.destination && live.destination && saved.destination !== live.destination) return result;

  const hadFinalDeparture = finalDeparted(saved);
  const hadActualArrival = saved.arrivalIsActual === true;
  const retainSchedule = hadFinalDeparture || hadActualArrival || !confirmedScheduleChange(saved, live);
  if (retainSchedule && flightDate(saved)) retain(result, saved, SCHEDULE.filter(key =>
    !key.startsWith('scheduledArrival') || Boolean(saved.scheduledArrivalDate)));
  if (retainSchedule && saved.scheduledArrivalDate && !flightDate(saved)) {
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

  if (hadActualArrival || (retainSchedule && live.arrivalIsActual !== true &&
      saved.arrivalDate && saved.arrivalEstimate === true)) retain(result, saved, ARRIVAL);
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
