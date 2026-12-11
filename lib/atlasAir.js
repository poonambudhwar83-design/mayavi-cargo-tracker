import { airlineForMawb, normalizeMawb } from './airlines.js';
import { normalizeShipmentTimesToIst } from './exportIst.js';

// This is the public endpoint used by Atlas Air's Track & Trace page.
const tracker = 'https://jumpseat.atlasair.com/tracktraceapi/api/FreightContProvdr/GetFrieghtDtlByAwbNo';
const flight = item => (String(item.Carrier || '').trim() + String(item.FlightNo || '').trim()).toUpperCase();
const airport = value => /^[A-Z]{3}$/.test(value || '') ? value : '';
const positive = value => Number(String(value || '').replaceAll(',', '')) > 0
  ? String(value).replaceAll(',', '') : '';

function eventTime(value = '') {
  const iso = value.match(/\b(20\d{2})-(\d{1,2})-(\d{1,2})[ T]/);
  const us = value.match(/\b(\d{1,2})\/(\d{1,2})\/(20\d{2})\s/);
  const [, year, month, day] = iso || (us ? [null, us[3], us[1], us[2]] : []);
  const dateMatch = iso || us;
  if (!dateMatch) return null;
  const clock = value.slice(dateMatch.index + dateMatch[0].length).match(/^(\d{1,2}):([0-5]\d)(?::[0-5]\d)?\s*(AM|PM)?/i);
  if (!year || !clock || Number(clock[1]) > 23) return null;
  let hours = Number(clock[1]);
  if (clock[3]) hours = hours % 12 + (clock[3].toUpperCase() === 'PM' ? 12 : 0);
  return {
    date: year + '-' + month.padStart(2, '0') + '-' + day.padStart(2, '0'),
    time: String(hours).padStart(2, '0') + ':' + clock[2],
  };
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
    const movement = eventTime(timestamp);
    return movement && airport(station) && /^(BKD|RCS|MAN|DEP|ARR|RCF|DLV)$/.test(code)
      ? [{ station, code, eventFlight, pieces: positive(eventPieces), ...movement }] : [];
  }).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  const arrival = events.findLast(event => event.station === destination && /^(ARR|RCF|DLV)$/.test(event.code)
    && (event.pieces ? Number(event.pieces) >= Number(pieces) && Boolean(pieces) : event.code === 'DLV'));
  const departure = events.findLast(event => event.station === origin && event.code === 'DEP');
  const booked = events.find(event => /^(BKD|RCS)$/.test(event.code));
  const flightNo = [arrival?.eventFlight, departure?.eventFlight, ...(result.bookings || []).map(row => String(row[1] || '').replaceAll(' ', ''))]
    .find(value => /^5Y\d{1,4}$/.test(value || '')) || '';
  if (!events.length && !(origin && destination && (pieces || weight))) return null;
  const status = arrival?.code === 'DLV' ? 'DELIVERED' : arrival ? 'ARRIVED'
    : events.some(event => /^(DEP|ARR|RCF)$/.test(event.code)) ? 'IN TRANSIT'
    : events.some(event => event.code === 'MAN') ? 'MANIFESTED' : booked ? 'BOOKED' : 'TRACKING';
  return normalizeShipmentTimesToIst({
    mawb, carrierCode: airline.iata, airlineName: airline.name, officialTracker: airline.url,
    source: 'Atlas Air official Track & Trace', origin, destination, pieces, bags: pieces, weight,
    status, sourceStatus: events.at(-1)?.code || '', flightNo,
    ...(booked && { bookingDate: booked.date }),
    ...(departure && { departureDate: departure.date, departureTime: departure.time,
      departureOrigin: origin, departureIsActual: true, departureTimeZone: 'LOCAL' }),
    ...(arrival && { arrivalDate: arrival.date, arrivalTime: arrival.time,
      arrivalIsActual: true, arrivalTimeZone: 'LOCAL' }),
  });
}

export function parseAtlasFeed(mawb, payload) {
  const details = Array.isArray(payload?.LstFrieghtDtlEnhanced)
    ? payload.LstFrieghtDtlEnhanced.filter(item => item && typeof item === 'object') : [];
  return parseAtlasTracking(mawb, {
    awb: payload?.AirwyBill || '',
    summary: [payload?.Origin, payload?.Destination, payload?.Pieces, payload?.Weight],
    bookings: details.filter(item => item.Status === 'BKD' && !['CN', 'XX', 'UU', 'UN'].includes(item.IssueCode))
      .map(item => [item.Origin + '-' + item.Destination, flight(item)]),
    events: details.filter(item => item.Status !== 'BKD' || !['CN', 'XX', 'UU', 'UN'].includes(item.IssueCode))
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
