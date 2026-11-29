import test from 'node:test';
import assert from 'node:assert/strict';
import {parseAirArabiaGuest} from '../lib/airArabiaTrackingOne.js';
const awb='514-12345675';
const payload={shipment:{number:awb,status:'DEPARTED',cargo:{pieces:12,weightKg:200},departure:{location:'SHJ',actual:'2026-11-29T06:00:00+04:00'},arrival:{location:'DEL',scheduled:'2026-11-29T10:30:00+05:30'},routeSegments:[{departure:{location:'SHJ',actual:'2026-11-29T06:00:00+04:00'},arrival:{location:'DEL',scheduled:'2026-11-29T10:30:00+05:30'},transport:{number:'G9435'}}]}};
test('exact AWB, destination ETA not actual',()=>{const x=parseAirArabiaGuest(payload,awb);assert.equal(x.carrierCode,'G9');assert.equal(x.pieces,'12');assert.equal(x.weight,'200');assert.equal(x.arrivalIsActual,false);assert.equal(x.arrivalTime,'10:30');assert.equal(parseAirArabiaGuest(payload,'514-00000000'),null);});
