import assert from 'node:assert/strict';
import { test } from 'node:test';
import { airlineForMawb } from '../lib/airlines.js';
import { parseAtlasFeed, parseAtlasTracking, trackAtlasAir } from '../lib/atlasAir.js';
import { activeAirlineCandidates, safeAirlineMovementPatch } from '../lib/activeAirlineCron.js';

const mawb = '369-00000000';
const report = {
  awb: mawb, summary: ['JFK', 'DEL', '10', '200 KG'],
  bookings: [['JFK-DEL', '5Y 123']],
  events: [
    ['JFK', '', 'DEP', '12/10/2026 10:00 PM'],
    ['LHR', '', 'ARR', '12/11/2026 10:00 AM'],
    ['DEL', '', 'RCF', '12/11/2026 6:00 PM', '', '4'],
  ],
};

test('Atlas prefix resolves and active shipments are eligible for the scheduled refresh', () => {
  assert.equal(airlineForMawb(mawb).iata, '5Y');
  const row = { awb: '36900000000', data: { shipmentType: 'IMPORT', customsCleared: false } };
  assert.deepEqual(activeAirlineCandidates([row], new Date('2026-12-11T00:00:00Z')), [row]);
});

test('Atlas requires an exact returned AWB and withholds final arrival for transit or partial events', () => {
  assert.equal(parseAtlasTracking(mawb, { ...report, awb: '369-00000011' }), null);
  assert.equal(parseAtlasTracking(mawb, { awb: mawb }), null);
  const transit = parseAtlasTracking(mawb, report);
  assert.equal(transit.status, 'IN TRANSIT');
  assert.equal(transit.arrivalDate, undefined);
  assert.equal(transit.flightNo, '5Y123');
  assert.equal(transit.departureDate, '2026-12-11');
  const arrived = parseAtlasTracking(mawb, { ...report, events: [
    ...report.events, ['DEL', '', 'RCF', '12/11/2026 8:00 PM', '', '10'],
  ] });
  assert.equal(arrived.status, 'ARRIVED');
  assert.equal(arrived.arrivalTime, undefined, 'RCF is not an aircraft landing');
});

test('official Atlas JSON supplies actual flight events and rejects an empty feed', async () => {
  const payload = {
    AirwyBill: '369 - 00000000', Origin: 'JFK', Destination: 'DEL', Pieces: 10, Weight: 200,
    LstFrieghtDtlEnhanced: [
      { Status: 'ULD', Origin: 'JFK', Destination: 'DEL', Carrier: '5Y', FlightNo: '123',
        DtTime: '2026-12-10T22:00:00', Pieces: 10 },
      { Status: 'RCF', Origin: 'JFK', Destination: 'DEL', Carrier: '5Y', FlightNo: '123',
        DtTime: '2026-12-11T20:00:00', Pieces: 10 },
    ],
  };
  const result = await trackAtlasAir(mawb, async url => {
    assert.equal(url.hostname, 'jumpseat.atlasair.com');
    assert.equal(url.searchParams.get('prfx'), '369');
    assert.equal(url.searchParams.get('serial'), '00000000');
    return Response.json(payload);
  });
  assert.equal(result.shipment.status, 'ARRIVED');
  assert.equal(result.shipment.flightNo, '5Y123');
  assert.equal(result.shipment.departureIsActual, true);
  assert.equal(result.shipment.arrivalTime, undefined, 'RCF is not an aircraft landing');
  assert.equal((await trackAtlasAir(mawb, async () => Response.json({ AirwyBill: null }))).ok, false);
});

const master = { AirwyBill: mawb, Origin: 'HKG', Destination: 'DEL', Pieces: 8, Weight: 234 };
const booking = { Origin: 'HKG', Destination: 'DEL', Status: 'BKD', Carrier: '5Y', FlightNo: '123',
  ArrivalDate: '2025-12-12T00:00:00', ArrivalTime: '0215', Pieces: 8 };
const read = (...rows) => parseAtlasFeed(mawb, { ...master, LstFrieghtDtlEnhanced: rows });

test('unassigned booking, RCS and changing map dates never supply flight or arrival', () => {
  for (const day of ['12','13']) {
    const row = parseAtlasFeed(mawb, { ...master, FrieghtDisp: { AWBNo: mawb,
      LstFrgtDispDtl: [{ LstFrgtDispTrack: [{ Destination: 'DEL',
        FlightInfo: { FlightDate: '2025-12-' + day + 'T00:00:00Z' } }] }] },
      LstFrieghtDtlEnhanced: [{ ...booking, FlightNo: '', ArrivalDate: null },
        { Status: 'RCS', Origin: 'HKG', Destination: 'DEL', DtTime: '2025-12-12T08:57:00' }] });
    assert.equal(row.status, 'ACCEPTED');
    assert.equal(row.flightNo, '');
    assert.equal(row.arrivalDate, undefined);
    assert.equal(row.scheduledArrivalDate, undefined);
  }
});

test('fixed schedule, actual ARR, later receipt and delivery have separate meanings', () => {
  const plan = read(booking);
  assert.equal(plan.flightNo, '5Y123');
  assert.equal(plan.arrivalEstimate, true);
  assert.equal(plan.arrivalTime, '02:15');
  assert.equal(plan.arrivalDate, '2025-12-12');
  assert.equal(plan.arrivalIsActual, false);
  const landed = read(booking, { ...booking, Status: 'ARR', DtTime: '2025-12-11T21:05:00Z' },
    { ...booking, Status: 'RCF', DtTime: '2025-12-12T03:30:00' },
    { ...booking, Status: 'DLV', DtTime: '2025-12-12T05:10:00' });
  assert.equal(landed.status, 'DELIVERED');
  assert.equal(landed.arrivalIsActual, true);
  assert.equal(landed.arrivalTimeZone, 'IST');
  assert.equal(landed.actualArrivalDate, '2025-12-12');
  assert.equal(landed.arrivalTime, '02:35');
  assert.equal(landed.scheduledArrivalTime, '02:15');
  const stored = { mawb, clientName: 'example', bags: 8, weight: 234, pieces: 8 };
  const patch = safeAirlineMovementPatch(stored, { ...landed, weight: 444, bags: 4, clientName: 'wrong' });
  for (const key of Object.keys(stored)) assert.ok(!(key in patch));
  assert.equal(patch.actualArrivalTime, '02:35');
  assert.deepEqual(safeAirlineMovementPatch({ ...stored, ...patch }, plan), {});
});

test('skip cancelled, ambiguous, incomplete, invalid and future evidence', () => {
  for (const invalid of [{ IssueCode: 'CN' }, { ArrivalTime: '' }, { ArrivalTime: '25:00' },
    { ArrivalDate: '2025-02-30' }, { Pieces: 3 }]) {
    assert.equal(read({ ...booking, ...invalid }).arrivalDate, undefined);
  }
  assert.equal(read(booking, { ...booking, FlightNo: '999' }).arrivalTime, undefined);
  assert.equal(read({ ...booking, Status: 'ARR', DtTime: '2099-01-01T12:00:00' }).arrivalDate, undefined);
});

test('local airport schedule converts to IST once, including the date boundary', () => {
  const row = parseAtlasFeed(mawb, { ...master, Destination: 'JFK', LstFrieghtDtlEnhanced: [
    { ...booking, Destination: 'JFK', ArrivalTime: '22:15' }] });
  assert.equal(row.arrivalDate, '2025-12-13');
  assert.equal(row.scheduledArrivalTime, '08:45');
  assert.equal(row.arrivalTime, '08:45');
});

test('flight date comes from the numbered booking only, independently of ETA and RCS', () => {
  const dated = { ...booking, FlightDate: '2025-12-11T00:00:00', ArrivalDate: null, ArrivalTime: '' };
  const row = read(dated);
  assert.equal(row.flightDate, '2025-12-11');
  assert.equal(row.arrivalDate, undefined);
  assert.equal(safeAirlineMovementPatch({ mawb }, row).flightDate, row.flightDate);
  assert.equal(read({ ...dated, FlightNo: '' }).flightDate, undefined);
  assert.equal(read({ ...dated, Status: 'RCS' }).flightDate, undefined);
  assert.equal(read(dated, { ...dated, FlightDate: '2025-12-12' }).flightDate, undefined);
});
