import assert from 'node:assert/strict';
import { test } from 'node:test';
import { airlineForMawb } from '../lib/airlines.js';
import { parseAtlasTracking } from '../lib/atlasAir.js';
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
