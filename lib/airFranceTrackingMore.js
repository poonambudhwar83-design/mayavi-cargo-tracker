import { normalizeMawb } from './airlines.js';
import { parseKlmLiveJson } from './klmLive.js';

const API = 'https://api.trackingmore.com/v4/awb';
const SOURCE = 'TrackingMore AWB API — Air France Cargo';
const pending = new Map();
const clean = value => String(value ?? '').trim();
const list = value => Array.isArray(value) ? value : value && typeof value === 'object' ? [value] : [];
const quantity = value => clean(value).replace(/,/g, '');
const milestone = value => clean(value).toUpperCase()
  .match(/\b(BKG|BKD|RCS|DEP|ARR|RCF|DLV)\b/)?.[1];

export function parseAirFranceTrackingMore(data, mawb) {
  if (!/^057-\d{8}$/.test(mawb) || normalizeMawb(data?.awb_number) !== mawb) return null;
  if (/^(pending|not.?found)$/i.test(clean(data.awb_status)) ||
      /^(NOT|NFC|NFE)$/.test(clean(data.awb_substatus))) return null;

  const legacy = data.flight_info || data['flight_info (Legacy)'];
  const rows = list(data.flight_info_new);
  const flights = rows.length ? rows : legacy?.depart_station ? [legacy] :
    Object.entries(legacy || {}).map(([flight_number, row]) => ({ ...row, flight_number }));
  const flightFor = event => {
    if (!event.flight_number || !event.actual_date) return null;
    const date = clean(event.actual_date).slice(0, 10);
    const matches = flights.filter(leg => leg.flight_number === event.flight_number &&
      [leg.depart_station, leg.arrival_station].includes(event.station) &&
      [leg.depart_time, leg.plan_depart_time, leg.arrival_time, leg.plan_arrival_time]
        .some(value => clean(value).startsWith(date)));
    return matches.length === 1 ? matches[0] : null;
  };
  const events = list(data.track_info).flatMap(event => {
    const eventCode = [event.checkpoint_substatus, event.status, event.event].map(milestone).find(Boolean);
    if (!eventCode || !event.actual_date || !event.station) return [];
    const leg = flightFor(event);
    return [{
      eventCode,
      station: event.station,
      eventDateTime: event.actual_date,
      pieces: quantity(event.piece),
      flightNumber: event.flight_number,
      flightDate: clean(leg?.plan_depart_time || leg?.depart_time).slice(0, 10),
      destination: event.destination || (eventCode === 'DEP' ? leg?.arrival_station : undefined)
    }];
  });
  const shipment = parseKlmLiveJson({
    awbNumber: mawb,
    origin: data.origin,
    destination: data.destination,
    totalPieces: quantity(data.piece),
    grossWeight: quantity(data.gross_weight ?? data.weight),
    weightUnit: data.weight_unit || 'KG',
    flights: flights.map(leg => ({
      flightNumber: leg.flight_number,
      origin: leg.depart_station,
      destination: leg.arrival_station,
      scheduledDeparture: leg.plan_depart_time || leg.depart_time,
      scheduledArrival: leg.estimated_arrival_time || leg.plan_arrival_time,
      pieces: quantity(leg.piece),
      flightStatus: leg.flight_status || leg.booking_status
    })),
    events
  }, mawb, SOURCE);

  if (!shipment) return null;
  if (!shipment.pieces && !shipment.weight && !shipment.flightNo && !events.length) return null;
  if (shipment.status === 'TRACKING' && /^(booked|received)$/i.test(clean(data.awb_status)))
    shipment.status = 'BOOKED';
  return shipment;
}

async function request(key, path, body) {
  const response = await fetch(API + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'Tracking-Api-Key': key, 'content-type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(12000),
    cache: 'no-store'
  });
  const payload = await response.json().catch(() => null);
  return { code: Number(payload?.meta?.code ?? response.status), http: response.status, data: payload?.data };
}

const failure = (reason, http) => ({
  ok: false,
  reason: 'TrackingMore ' + reason,
  debug: { provider: 'trackingmore-awb-v4', http }
});

async function lookup(mawb, key) {
  const path = '/get?' + new URLSearchParams({ awb_numbers: mawb });
  const matches = row => normalizeMawb(row?.awb_number) === mawb;
  const result = await request(key, path);
  const existing = list(result.data?.success).find(matches);
  const error = list(result.data?.error).find(matches);
  if (result.code === 200 && existing) {
    const shipment = parseAirFranceTrackingMore(existing, mawb);
    return shipment ? { ok: true, shipment } :
      failure(clean(existing.awb_status) || 'returned no verified Air France fields', result.http);
  }
  if (result.code !== 4165 && Number(error?.errorcode) !== 4165)
    return failure(error?.errorcode || result.code, result.http);

  const created = await request(key, '', { awb_number: mawb });
  if (created.code !== 200 && created.code !== 4101) return failure(created.code, created.http);
  const shipment = parseAirFranceTrackingMore(created.data, mawb);
  return shipment ? { ok: true, shipment } : failure('registration awaiting carrier data', created.http);
}

export async function trackAirFranceTrackingMore(mawb, key = process.env.TRACKINGMORE_API_KEY) {
  if (!/^057-\d{8}$/.test(mawb)) return failure('invalid Air France AWB');
  if (!key) return failure('API key is not configured');
  if (!pending.has(mawb)) pending.set(mawb, lookup(mawb, key)
    .catch(error => failure(error?.name || 'request failed'))
    .finally(() => pending.delete(mawb)));
  return pending.get(mawb);
}
