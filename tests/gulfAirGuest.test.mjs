import test from 'node:test';
import assert from 'node:assert/strict';
import {parseGulfAirGuest} from '../lib/gulfAirTrackingOne.js';
const awb='072-12345675';
const base={shipment:{number:awb,status:'IN_TRANSIT',cargo:{pieces:20,weightKg:500},departure:{location:'DEL',actual:'2026-11-28T10:00:00'},arrival:{location:'DXB',scheduled:'2026-11-29T14:00:00'},routeSegments:[{sequence:1,departure:{location:'DEL',actual:'2026-11-28T10:00:00'},arrival:{location:'BAH',actual:'2026-11-28T12:00:00'},transport:{number:'GF131'}},{sequence:2,departure:{location:'BAH',scheduled:'2026-11-29T12:00:00'},arrival:{location:'DXB',scheduled:'2026-11-29T14:00:00'},transport:{number:'GF512'}}]}};
test('exact Gulf AWB, final ETA and transit protection',()=>{const s=parseGulfAirGuest(base,awb);assert.equal(s.via,'BAH');assert.equal(s.status,'IN TRANSIT');assert.equal(s.flightNo,'GF512');assert.equal(s.arrivalIsActual,false);assert.equal(s.weight,'500');assert.equal(parseGulfAirGuest(base,'072-12345676'),null)});
test('split cargo does not become a complete arrival',()=>{const a=structuredClone(base);a.shipment.routeSegments[1].cargo={pieces:10};assert.equal(parseGulfAirGuest(a,awb),null)});
