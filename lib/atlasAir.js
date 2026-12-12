import { airlineForMawb, normalizeMawb } from './airlines.js';
import { localAirportTimeToIst, normalizeShipmentTimesToIst } from './exportIst.js';

// This is the public endpoint used by Atlas Air's Track & Trace page.
const tracker = 'https://jumpseat.atlasair.com/tracktraceapi/api/FreightContProvdr/GetFrieghtDtlByAwbNo';
function flight(item) {
  const carrier = String(item.Carrier || '').trim().toUpperCase();
  const number = String(item.FlightNo || item.FlightNumber || '').toUpperCase().replace(/\s/g, '');
  if (carrier && carrier !== '5Y') return '';
  const id = number.startsWith('5Y') ? number : carrier + number;
  return /^5Y\d{1,4}$/.test(id) && Number(id.slice(2)) > 0 ? id : '';
}
const airport = value => /^[A-Z]{3}$/.test(value || '') ? value : '';
const positive = value => Number(String(value || '').replaceAll(',', '')) > 0
  ? String(value).replaceAll(',', '') : '';

function eventTime(value = '') {
  value = String(value || '').trim();
  const iso = value.match(/^(20\d{2})-(\d{1,2})-(\d{1,2})[ T]/);
  const us = value.match(/^(\d{1,2})\/(\d{1,2})\/(20\d{2})\s/);
  const [, year, month, day] = iso || (us ? [null, us[3], us[1], us[2]] : []);
  const dateMatch = iso || us;
  if (!dateMatch) return null;
  const clock = value.slice(dateMatch.index + dateMatch[0].length).match(/^(\d{1,2}):([0-5]\d)(?::[0-5]\d(?:\.\d+)?)?\s*(AM|PM)?(Z|[+-]\d{2}:\d{2})?$/i);
  if (!year || !clock || Number(clock[1]) > 23) return null;
  let hours = Number(clock[1]);
  if (clock[3]) {
    if (hours < 1 || hours > 12) return null;
    hours = hours % 12 + (clock[3].toUpperCase() === 'PM' ? 12 : 0);
  }
  const date = year + '-' + month.padStart(2, '0') + '-' + day.padStart(2, '0');
  const time = String(hours).padStart(2, '0') + ':' + clock[2];
  if (!Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date) return null;
  if (!clock[4]) return { date, time };
  const ms = Date.parse(date + 'T' + time + clock[4]);
  if (!Number.isFinite(ms)) return null;
  const ist = new Date(ms + 330 * 60000).toISOString();
  return { date: ist.slice(0, 10), time: ist.slice(11, 16), timeZone: 'IST' };
}

function toIst(moment, station) {
  if (!moment || moment.timeZone === 'IST') return moment;
  return localAirportTimeToIst(moment.date, moment.time, station);
}

// Atlas uses a midnight date placeholder with a separate arrival clock.
// FlightInfo.FlightDate can be the request instant even on unassigned AWBs.
function scheduledTime(item, destination) {
  const date = String(item.ArrivalDate || '').trim();
  const clock = String(item.ArrivalTime || '').trim().replace(/^(\d{2})(\d{2})$/, '$1:$2');
  if (!date || (!clock && /[T ]00:00(:00(\.0+)?)?$/.test(date))) return null;
  return toIst(eventTime(clock ? date.split(/[T ]/)[0] + ' ' + clock : date), destination);
}

export function parseAtlasTracking(mawb, result) {
  const airline = airlineForMawb(mawb);
  if (!mawb.startsWith('369-') || normalizeMawb(result.awb) !== mawb) return null;
  const [from, to, count, kg] = result.summary || [];
  const origin = airport(from);
  const destination = airport(to);
  const pieces = positive(count);
  const weight = positive(String(kg || '').replace(/\s*KG\s*$/i, ''));
  const events = (result.events || []).flatMap(([station, , code, timestamp, eventFlight, eventPieces]) => {
    const local = eventTime(timestamp);
    const movement = /^(BKD|RCS|MAN)$/.test(code) ? local : toIst(local, station);
    if (movement && /^(ARR|RCF|DLV)$/.test(code)
      && Date.parse(movement.date + 'T' + movement.time + '+05:30') > Date.now()) return [];
    return movement && airport(station) && /^(BKD|RCS|MAN|DEP|ARR|RCF|DLV)$/.test(code)
      ? [{ station, code, eventFlight, pieces: positive(eventPieces), ...movement }] : [];
  }).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  const finalEvents = events.filter(event => event.station === destination
    && pieces && Number(event.pieces) === Number(pieces));
  const arrival = finalEvents.findLast(event => event.code === 'ARR');
  const received = finalEvents.findLast(event => event.code === 'RCF');
  const delivered = events.some(event => event.station === destination && event.code === 'DLV'
    && (!event.pieces || finalEvents.includes(event)));
  const departure = events.findLast(event => event.station === origin && event.code === 'DEP');
  const booked = events.find(event => /^(BKD|RCS)$/.test(event.code));
  const legs = (result.bookings || []).filter(([route]) => destination && route.endsWith('-' + destination));
  const assigned = [...new Set(legs.map(row => String(row[1] || '').replaceAll(' ', '')).filter(Boolean))];
  const finalFlight = [arrival?.eventFlight, received?.eventFlight,
    assigned.length === 1 ? assigned[0] : '', !legs.length ? departure?.eventFlight : '']
    .find(value => /^5Y\d{1,4}$/.test(String(value || '').replaceAll(' ', '')));
  const flightNo = String(finalFlight || '').replaceAll(' ', '');
  const flightDates = new Set(legs.filter(row => flightNo && row[1] === flightNo && row[3]).map(row => row[3]));
  const estimates = legs.filter(row => flightNo && row[1] === flightNo && row[2]).map(row => row[2]);
  const eta = estimates.every(t => t.date === estimates[0].date && t.time === estimates[0].time)
    ? estimates[0] : undefined;
  // RCF and DLV confirm cargo progress, but their timestamps are not landing times.
  const current = arrival || eta;
  if (!events.length && !(origin && destination && (pieces || weight))) return null;
  const status = delivered ? 'DELIVERED' : arrival || received ? 'ARRIVED'
    : events.some(event => /^(DEP|ARR|RCF)$/.test(event.code)) ? 'IN TRANSIT'
    : events.some(event => event.code === 'MAN') ? 'MANIFESTED' : events.some(event => event.code === 'RCS') ? 'ACCEPTED'
    : booked || legs.length ? 'BOOKED' : 'TRACKING';
  return normalizeShipmentTimesToIst({
    mawb, carrierCode: airline.iata, airlineName: airline.name, officialTracker: airline.url,
    source: 'Atlas Air official Track & Trace', origin, destination, pieces, bags: pieces, weight,
    status, sourceStatus: events.at(-1)?.code || '', flightNo,
    ...(flightDates.size === 1 && { flightDate: [...flightDates][0] }),
    ...(booked && { bookingDate: booked.date }),
    ...(departure && { departureDate: departure.date, departureTime: departure.time,
      departureOrigin: origin, departureIsActual: true, departureTimeZone: 'IST' }),
    ...(eta && { scheduledArrivalDate: eta.date, scheduledArrivalTime: eta.time, scheduledArrivalTimeZone: 'IST' }),
    ...(current && { arrivalDate: current.date, arrivalTime: current.time, arrivalTimeZone: 'IST',
      arrivalIsActual: Boolean(arrival), arrivalEstimate: !arrival,
      arrivalTimeSource: arrival ? 'Atlas ARR' : 'Atlas scheduled arrival' }),
    ...(arrival && { actualArrivalDate: arrival.date, actualArrivalTime: arrival.time, actualArrivalTimeZone: 'IST' }),
  });
}

export function parseAtlasFeed(mawb, payload) {
  const details = Array.isArray(payload?.LstFrieghtDtlEnhanced)
    ? payload.LstFrieghtDtlEnhanced.filter(item => item && typeof item === 'object'
      && !['CN', 'XX', 'UU', 'UN'].includes(item.IssueCode)) : [];
  const legs = details.filter(item => ['BKD','MAN','DEP','ULD','RCS','ARR','RCF'].includes(item.Status)
    && item.Destination === payload.Destination && flight(item))
    .map(item => [item.Origin + '-' + item.Destination, flight(item),
      ['BKD','MAN','DEP','ULD'].includes(item.Status) && (!item.Pieces || Number(item.Pieces) === Number(payload.Pieces))
        ? scheduledTime(item, payload.Destination) : null,
      // An RCS date identifies cargo receipt. A flight date must belong to a numbered flight.
      item.Status !== 'RCS' && /^(20\d{2}-\d{2}-\d{2})(?:T00:00:00(?:\.0+)?)?$/.test(item.FlightDate)
        ? eventTime(item.FlightDate.slice(0, 10) + ' 00:00')?.date : undefined]);
  const display = payload?.FrieghtDisp;
  const groups = normalizeMawb(display?.AWBNo || '') === mawb ? display.LstFrgtDispDtl : [];
  for (const group of Array.isArray(groups) ? groups : []) {
    for (const leg of group.LstFrgtDispTrack || []) {
      if (leg.Destination === payload.Destination && flight(leg.FlightInfo || {}))
        legs.push([leg.Origin + '-' + leg.Destination, flight(leg.FlightInfo)]);
    }
  }
  return parseAtlasTracking(mawb, {
    awb: payload?.AirwyBill || '',
    summary: [payload?.Origin, payload?.Destination, payload?.Pieces, payload?.Weight],
    bookings: legs,
    events: details
      .map(item => [
        ['ARR', 'RCF', 'DLV'].includes(item.Status) ? item.Destination : item.Origin,
        '', item.Status === 'ULD' ? 'DEP' : item.Status, String(item.DtTime || ''), flight(item), item.Pieces,
      ]),
  });
}

export async function trackAtlasAir(mawb, fetchFeed = fetch) {
  const [prefix, serial] = mawb.split('-');
  if (prefix !== '369' || !/^\d{8}$/.test(serial || '')) {
    return { ok: false, reason: 'Enter a valid Atlas Air MAWB.' };
  }
  const url = new URL(tracker);
  url.search = new URLSearchParams({ prfx: prefix, serial });
  try {
    const response = await fetchFeed(url, { cache: 'no-store', signal: AbortSignal.timeout(12000) });
    if (!response.ok) return { ok: false, reason: 'Atlas Air official tracking is temporarily unavailable.' };
    const shipment = parseAtlasFeed(mawb, await response.json());
    return shipment ? { ok: true, shipment } : { ok: false, reason: 'Atlas Air returned no verified shipment for this MAWB.' };
  } catch {
    return { ok: false, reason: 'Atlas Air official tracking is temporarily unavailable.' };
  }
}
