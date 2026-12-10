import { normalizeMawb } from './airlines.js';
import { parseKlmLiveJson } from './klmLive.js';

const API = 'https://parcelsapp.com/api/v4/trackings';
const SOURCE = 'ParcelsApp Air France cargo feed';
const clean = value => String(value ?? '').trim();
const station = value => clean(value).toUpperCase().match(/^[A-Z]{3}$/)?.[0];
const rows = value => Array.isArray(value) ? value : [];

export function parseAirFranceParcels(payload, mawb) {
  if (!/^057-\d{8}$/.test(mawb)) return null;
  const records = Array.isArray(payload?.results) ? payload.results : [payload];
  const record = records.find(row => normalizeMawb(row?.tracking_number ||
    row?.trackingNumber || row?.shipment?.trackingId) === mawb);
  const sh = record?.shipment;
  if (!sh || sh.error || (sh.trackingId && normalizeMawb(sh.trackingId) !== mawb)) return null;
  const carrier = clean(sh.carrier_code || sh.carrierCode || record.carrier_code);
  if (carrier && !/^(AF|057|AIR[- ]FRANCE(?:[- ]CARGO)?)$/i.test(carrier)) return null;

  const events = rows(sh.states).flatMap(event => {
    const description = clean(event.state || event.status);
    if (event.estimated || event.isEstimated || /estimated|expected|scheduled|planned/i.test(description)) return [];
    const eventCode = clean(event.code).toUpperCase() ||
      description.match(/\((DEP|ARR|RCF|RCS|DLV|BKD)\)/i)?.[1]?.toUpperCase();
    const location = station(event.airport || event.station || event.location);
    if (!location || !/^(DEP|ARR|RCF|RCS|DLV|BKD)$/.test(eventCode || '') || !event.date) return [];
    return [{
      eventCode, station: location, eventDateTime: event.date,
      pieces: event.pieces || event.piece_count,
      flightNumber: event.flight_number || event.flight,
      flightDate: event.flight_date,
      destination: station(event.destination || event.toAirport)
    }];
  });
  const shipment = parseKlmLiveJson({
    awbNumber: mawb,
    origin: station(sh.fromAirport || sh.origin),
    destination: station(sh.toAirport || sh.destination),
    totalPieces: sh.pieces || sh.bags || sh.pieceCount,
    grossWeight: sh.grossWeight || sh.weight,
    weightUnit: sh.weightUnit,
    flights: rows(sh.flight_legs).map(leg => ({
      flightNumber: leg.flight_number,
      origin: station(leg.origin),
      destination: station(leg.destination),
      scheduledDeparture: leg.scheduled_departure || leg.estimated_departure,
      scheduledArrival: leg.estimated_arrival || leg.scheduled_arrival,
      pieces: leg.pieces
    })),
    events
  }, mawb, SOURCE);
  if (!shipment || (!shipment.departureIsActual && !shipment.arrivalIsActual &&
      !shipment.bookingDate && !shipment.flightNo && !shipment.pieces && !shipment.weight)) return null;
  if (shipment.status === 'TRACKING' && events.some(event => event.eventCode === 'RCS'))
    shipment.status = 'IN TRANSIT';
  return shipment;
}

export async function trackAirFranceParcels(mawb, key = process.env.PARCELSAPP_API_KEY) {
  if (!key || !/^057-\d{8}$/.test(mawb)) return { ok: false, reason: 'ParcelsApp unavailable' };
  const signal = AbortSignal.timeout(18000);
  const request = async (url, body) => {
    const response = await fetch(url, {
      method: body ? 'POST' : 'GET',
      headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
      cache: 'no-store', signal
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error('ParcelsApp HTTP ' + response.status +
      (typeof data.error?.code === 'string' && /^[A-Z_]+$/.test(data.error.code) ? ' ' + data.error.code : ''));
    return data;
  };
  try {
    let data = await request(API, { language: 'en', shipments: [{ tracking_number: mawb }] });
    for (let attempt = 0; attempt < 5 && !data.done && data.request_id; attempt++) {
      await new Promise(resolve => setTimeout(resolve, 800));
      data = await request(API + '/' + encodeURIComponent(data.request_id));
    }
    const shipment = parseAirFranceParcels(data, mawb);
    return shipment ? { ok: true, shipment } : { ok: false, reason: 'ParcelsApp returned no verified Air France fields' };
  } catch (error) {
    return { ok: false, reason: /^ParcelsApp HTTP /.test(error.message) ? error.message : 'ParcelsApp ' + error.name };
  }
}
