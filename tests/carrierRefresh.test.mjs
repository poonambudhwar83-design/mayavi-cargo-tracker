import test from 'node:test';
import assert from 'node:assert/strict';
import {movementPatch,retryDue,unifiedArrival,managedCarrier} from '../lib/carrierRefresh.js';
import {parseTkSmart} from '../lib/turkish.js';
import {parseGuest} from '../lib/turkishTrackingOne.js';
import {parseBritishShipment} from '../lib/britishEntry.js';
import {activeAirlineCandidates} from '../lib/activeAirlineCron.js';
test('active imports and exports only, bounded retries',()=>{
  for(const prefix of ['098','235','738','125']){
    const awb=prefix+'12345678';
    assert.ok(managedCarrier(awb));
    for(const shipmentType of ['IMPORT','EXPORT'])
      assert.equal(activeAirlineCandidates([{awb,data:{shipmentType}}]).length,1);
  }
  assert.equal(managedCarrier('05712345678'),false);
  const d={backendCronAttemptAt:'2026-01-01T00:00:00Z',carrierFailures:3};
  assert.equal(retryDue(d,Date.parse(d.backendCronAttemptAt)+3600000),false);
  assert.equal(retryDue(d,Date.parse(d.backendCronAttemptAt)+4800000),true);
});
test('zero and empty updates cannot erase movement or actual arrival',()=>{
  const old={status:'ARRIVED',bags:'2',weight:'45',arrivalIsActual:true,partShipments:[{partId:'P1'}]};
  const patch=movementPatch({status:'BOOKED',arrivalDate:'2026-12-10',arrivalIsActual:false,bags:'0',pieces:0,weight:'0.00',flightNo:' ',partShipments:[]},old);
  assert.deepEqual(patch,{});
});
test('one verified final flight counts master once and keeps physical history',()=>{
  const part={arrivalIsActual:true,flightNo:'AI310',flightDate:'2026-12-12',arrivalDate:'2026-12-13',destination:'MEL',pieces:'2',weight:'20'};
  const r={mawb:'098-12345678',destination:'MEL',masterPieces:'4',masterWeight:'40',partShipments:[{...part,partId:'P1'},{...part,partId:'P2'}]};
  assert.equal(unifiedArrival(r).weight,'40');
  assert.equal(unifiedArrival(r).bags,'4');
  assert.equal(unifiedArrival(r).partShipments.length,2);
  for(const change of [{partId:'P1'},{flightDate:'2026-12-14'},{arrivalStation:'IST'},{arrivalIsActual:false},{weight:0},{pieces:'4'},{customsCleared:true}]){
    assert.equal(unifiedArrival({...r,partShipments:[r.partShipments[0],{...r.partShipments[1],...change}]}),null);
  }
});
test('Turkish departure at origin and transit receipt are distinct',()=>{
 const card='Cargo Tracking Information 235-79197801 48 piece(s) 639.00 kg From DEL To JFK In Transit - IST';
 const history='DEP Shipment Departed DEL TK0717 48 / 639 kg 48 / 639 kg 13.12.2026 06:52 RCF Shipment Received From Flight IST TK0717 48 / 639 kg 48 / 639 kg 13.12.2026 16:18';
 const s=parseTkSmart(card,history,'235-79197801').shipment;
 assert.deepEqual([s.bags,s.weight,s.status,s.departureTime,s.arrivalIsActual],['48','639.00','IN TRANSIT','06:52',false]);
 assert.equal(parseTkSmart(card,history,'235-12345678'),null);
 assert.equal(parseGuest({shipment:{number:'235-12345678',cargo:{pieces:48}}},'235-79197801'),null);
});
test('IAG missing or different shipment cannot supply fields',()=>{
 assert.equal(parseBritishShipment('Shipment not found 125-24549403','125-24549403'),null);
 assert.equal(parseBritishShipment('235-24549403 2 Packages 20 kg','125-24549403'),null);
});
