import { normalizeMawb } from './airlines.js';
import { parseKlmLiveJson } from './klmLive.js';

const HOST = 'https://api.airfranceklm.com';
const SOURCE = 'AFKLM authorized Cargo Service API';
const milestoneCodes = new Set(['BKG', 'BKD', 'RCS', 'DEP', 'ARR', 'RCF', 'DLV']);
const rows = value => Array.isArray(value) ? value : [];

export function parseAfklmCargoService(payload, mawb) {
  if (!/^057-\d{8}$/.test(mawb)) return null;
  const records = Array.isArray(payload?.Shipments) ? payload.Shipments : [payload];
  const record = records.find(row => normalizeMawb(row?.Shipment?.AirWaybillNumber) === mawb);
  if (!record) return null;

  const { Shipment, Milestones } = record;
  const history = rows(Milestones?.Events);
  // Booking/FWB describe the master quantity. DEP, ARR and RCF can describe only one split.
  const master = history.findLast(event => ['FWB', 'BKG', 'BKD'].includes(event.EventCode) &&
    Number(event.TotalPieceCount) > 0);
  const masterWeight = history.findLast(event => ['FWB', 'BKG', 'BKD'].includes(event.EventCode) &&
    Number(event.TotalGrossWeight?.Value) > 0)?.TotalGrossWeight;
  const events = history.filter(event => milestoneCodes.has(event.EventCode) && event.EventActualTime)
    .map(event => ({
      eventCode: event.EventCode,
      station: event.EventLocation,
      eventActualTime: event.EventActualTime,
      pieces: event.TotalPieceCount,
      flightNumber: event.TransportIdentifier,
      destination: event.ArrivalLocation,
      flightDate: event.TransportScheduledDepartureTime?.slice(0, 10)
    }));
  const shipment = parseKlmLiveJson({
    awbNumber: Shipment.AirWaybillNumber,
    origin: Shipment.OriginDestination?.DepartureLocation,
    destination: Shipment.OriginDestination?.ArrivalLocation,
    totalPieces: master?.TotalPieceCount,
    grossWeight: masterWeight?.Value,
    weightUnit: masterWeight?.Unit,
    events
  }, mawb, SOURCE);
  if (!shipment) return null;
  if (['TRACKING', 'BOOKED'].includes(shipment.status) &&
      (Shipment.ShipmentStage?.Phase === 'EN_ROUTE' ||
       events.some(event => event.eventCode === 'RCS'))) shipment.status = 'IN TRANSIT';
  return shipment;
}

const failed = (reason, http) => ({ ok: false, reason, debug: { source: SOURCE, http } });

export async function trackAirFranceCargoService(mawb, env = process.env) {
  if (!/^057-\d{8}$/.test(mawb)) return failed('Invalid Air France AWB');
  const clientId = env.AFKLM_CARGO_CLIENT_ID;
  const clientSecret = env.AFKLM_CARGO_CLIENT_SECRET;
  let token = env.AFKLM_CARGO_API_TOKEN;
  if (!token && !(clientId && clientSecret)) return failed('AFKLM Cargo Service credentials are not configured');

  try {
    const signal = AbortSignal.timeout(15000);
    if (!token) {
      const response = await fetch(HOST + '/authempl/oauth/token', {
        method: 'POST',
        headers: {
          authorization: 'Basic ' + Buffer.from(clientId + ':' + clientSecret).toString('base64'),
          'content-type': 'application/x-www-form-urlencoded',
          accept: 'application/json'
        },
        body: 'grant_type=client_credentials',
        cache: 'no-store', signal
      });
      if (!response.ok) return failed('AFKLM Cargo OAuth HTTP ' + response.status, response.status);
      token = (await response.json())?.access_token;
      if (typeof token !== 'string' || !token) return failed('AFKLM Cargo OAuth returned no token');
    }
    const url = new URL('/cargo/tracking/v2/shipments/' + mawb, HOST);
    url.searchParams.set('expand', 'shipment-characteristics,flight-plans,milestones');
    const response = await fetch(url.toString(), {
      headers: {
        authorization: 'Bearer ' + token,
        accept: 'application/json',
        ...(env.AFKLM_CARGO_API_KEY ? { 'api-key': env.AFKLM_CARGO_API_KEY } : {})
      },
      cache: 'no-store', signal
    });
    if (!response.ok) return failed('AFKLM Cargo Service HTTP ' + response.status, response.status);
    const shipment = parseAfklmCargoService(await response.json(), mawb);
    return shipment ? { ok: true, shipment } : failed('AFKLM Cargo Service returned no matching shipment', response.status);
  } catch (error) {
    return failed('AFKLM Cargo Service ' + (error?.name || 'request failed'));
  }
}
