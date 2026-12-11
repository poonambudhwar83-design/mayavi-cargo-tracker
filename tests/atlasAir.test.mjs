import assert from 'node:assert/strict';
import { test } from 'node:test';
import { airlineForMawb } from '../lib/airlines.js';
import { parseAtlasTracking, trackAtlasAir } from '../lib/atlasAir.js';
import { activeAirlineCandidates } from '../lib/activeAirlineCron.js';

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
  assert.equal(arrived.arrivalTime, '20:00');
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
  assert.equal(result.shipment.arrivalTime, '20:00');
  assert.equal((await trackAtlasAir(mawb, async () => Response.json({ AirwyBill: null }))).ok, false);
});
