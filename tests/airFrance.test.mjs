import test from 'node:test';
import assert from 'node:assert/strict';
import { parseKlmLiveJson } from '../lib/klmLive.js';
import { parseKlmShipmentPageText } from '../lib/klmShipmentPage.js';

// Synthetic fixtures only: never stored or returned by the runtime adapter.
const af='057-12345675', kl='074-12345675';
const fixture=awb=>({awbNumber:awb,origin:'CDG',destination:'DEL',grossWeight:100,weightUnit:'KG',totalPieces:10,events:[{eventCode:'DEP',station:'CDG',eventDateTime:'2026-11-28T10:00:00Z'}]});
test('057 parses only matching AWB and keeps AF carrier identity',()=>{
  const s=parseKlmLiveJson(fixture(af),af);
  assert.equal(s.carrierCode,'AF');assert.equal(s.mawb,af);
  assert.equal(s.weight,'100');assert.equal(s.pieces,'10');
  assert.equal(s.arrivalIsActual,false);
  assert.equal(parseKlmLiveJson(fixture(kl),af),null);
});
test('074 remains KLM',()=>assert.equal(parseKlmLiveJson(fixture(kl),kl).carrierCode,'KL'));
test('057 rejects mismatched detail page',()=>{
  const page='07412345675 CDG → DEL Shipment details 10 pieces, 100 kg Flight schedule';
  assert.equal(parseKlmShipmentPageText(page,af),null);
});
test('057 public detail page maps carrier',()=>{
  const page='05712345675 CDG → DEL Shipment details 10 pieces, 100 kg Flight schedule';
  assert.equal(parseKlmShipmentPageText(page,af).carrierCode,'AF');
});
