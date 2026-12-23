import test from 'node:test';
import assert from 'node:assert/strict';
import {enforceSaudiaArrivalEvidence as enforce,saudiaOffloadActive} from '../lib/saudiaTransitGuard.js';

const flight={flightNo:'SV758',flightDate:'2026-12-23',flightDestination:'DEL',sourceStatus:'DEP'};
const part={...flight,arrivalDate:'2026-12-23',arrivalTime:'18:25',arrivalEstimate:true,
  arrivalIsActual:false,saudiaArrivalStage:'CONFIRMED_ETA',remarks:'SAL DEP • Flight departed for DEL'};
const master={...flight,mawb:'065-18470804',destination:'DEL',arrivalDate:'',arrivalTime:'',
  remarks:'Offloaded / not loaded to flight',discrepancy:'FOW cancelled by DIS/DUS; movement recalculated'};
test('full departure supersedes a historical cancellation without marking cargo arrived',()=>{
  for(const pieces of [73,91]){
    const s={...master,masterPieces:pieces,partShipments:[{...part,pieces}]};
    assert.equal(saudiaOffloadActive(s),false);
    const result=enforce(s);
    assert.equal(result.arrivalTime,'18:25');
    assert.equal(result.arrivalDate,'2026-12-23');
    assert.equal(result.remarks,part.remarks);
    assert.equal(result.arrivalIsActual,false);
    assert.equal(result.arrivalEstimate,true);
  }
});
test('no copying from another flight, date, destination, split or unverified part',()=>{
  for(const patch of [{pieces:60},{flightNo:'SV756'},{flightDate:'2026-12-22'},
    {flightDestination:'JED'},{arrivalEstimate:false},{arrivalIsActual:true}]){
    assert.equal(enforce({...master,masterPieces:73,partShipments:[{...part,pieces:73,...patch}]}).arrivalTime,'');
  }
});
test('current cancellations keep precedence',()=>{
  for(const change of [{disAfterFow:true},{sourceStatus:'DIS'},{sourceStatus:'DUS'},{offloadedAfterDeparture:true}]){
    const s={...master,...change,masterPieces:73,partShipments:[{...part,pieces:73}]};
    assert.equal(saudiaOffloadActive(s),true);
    assert.equal(enforce(s).arrivalTime,'');
  }
});
