import assert from 'node:assert/strict';
import { activeAirlineCandidates, BATCH_SIZE, safeAirlineMovementPatch } from '../lib/activeAirlineCron.js';

const now=new Date('2026-11-02T02:00:00Z');
const old='2026-10-31T00:00:00Z';
const recent='2026-11-02T01:54:00Z';
const entry=(awb,more={})=>({awb:awb.replace(/\D/g,''),data:{
  mawb:awb,shipmentType:'IMPORT',customsCleared:false,
  lastChecked:old,...more
}});
const selected=activeAirlineCandidates([
  entry('098-32251715'),
  entry('065-11493672'),
  entry('072-95056684'), // owner's GF pause
  entry('160-18860310',{customsCleared:true,customsClearedAt:recent}),
  entry('176-11111111',{backendCronAttemptAt:recent}),
  entry('229-22222222',{partShipments:[
    {customsCleared:true},{customsCleared:false}]}),
  entry('157-33333333',{shipmentType:'EXPORT',
    handoverDone:true,masterCopyReceived:true}),
  entry('932-44444444',{shipmentType:'EXPORT',handoverDone:true,
    masterCopyReceived:false}),
  entry('098-55555555',{lastChecked:recent})
],now);
assert.deepEqual(selected.map(x=>x.awb),[
  '06511493672','09832251715','15733333333','22922222222','93244444444'
].sort().sort((a,b)=>a.localeCompare(b)));
assert.ok(selected.every(x=>!x.awb.startsWith('072')));
assert.ok(selected.every(x=>!x.awb.startsWith('160')));
assert.ok(selected.length<=BATCH_SIZE);
// EK recent Customs Cleared remains eligible, without refreshing old archives.
const ekCleared=activeAirlineCandidates([
  entry('176-21773006',{customsCleared:true,customsClearedAt:'2026-11-01T01:00:00Z'}),
  entry('176-64478676',{customsCleared:false}),
  entry('176-21775515',{customsCleared:true,customsClearedAt:'2026-10-20T01:00:00Z'}),
  entry('160-18860310',{customsCleared:true,customsClearedAt:'2026-11-01T01:00:00Z'})
],now);
assert.ok(ekCleared.some(r=>r.awb==='17621773006'));
assert.ok(ekCleared.some(r=>r.awb==='17664478676'));
assert.ok(!ekCleared.some(r=>r.awb==='17621775515'));
assert.ok(!ekCleared.some(r=>r.awb==='16018860310'));
const ekSafe=safeAirlineMovementPatch(
 {status:'BOOKED',clientName:'EXISTING',mailSent:true,customsCleared:false},
 {status:'BOOKED',flightNo:'EK0510',origin:'KWI',destination:'DEL',
  pieces:'102',weight:'2935',arrivalDate:'2026-11-09',arrivalTime:'08:55',
  arrivalIsActual:false,clientName:'WRONG',customsCleared:true});
assert.equal(ekSafe.flightNo,'EK0510');
assert.equal(ekSafe.weight,'2935');
assert.equal(ekSafe.arrivalDate,'2026-11-09');
assert.ok(!('clientName' in ekSafe)&&!('customsCleared' in ekSafe));
const verified=safeAirlineMovementPatch(
  {status:'MANIFESTED',arrivalIsActual:false,clientName:'ACME',mailSent:true,
    customsCleared:false},
  {status:'ARRIVED',arrivalIsActual:true,arrivalDate:'2026-11-02',
    arrivalTime:'01:43',pieces:'41',weight:'2020',clientName:'WRONG',
    mailSent:false,customsCleared:true,rate:999,goodsDescription:'WRONG'}
);
assert.equal(verified.status,'ARRIVED');
assert.equal(verified.arrivalIsActual,true);
assert.equal(verified.arrivalTime,'01:43');
for(const field of ['clientName','mailSent','customsCleared','rate','goodsDescription'])
  assert.ok(!(field in verified),'Cron cannot update operator field '+field);
const stale=safeAirlineMovementPatch(
  {status:'ARRIVED',arrivalIsActual:true,arrivalTime:'01:43'},
  {status:'MANIFESTED',arrivalIsActual:false,arrivalVerifiedAbsent:true,
    arrivalDate:'',arrivalTime:''});
assert.equal(stale.status,undefined);
assert.equal(stale.arrivalIsActual,undefined);
assert.equal(stale.arrivalTime,undefined);
assert.equal(safeAirlineMovementPatch({}, {status:'TRACKING'}),null);
assert.deepEqual(activeAirlineCandidates([],now),[]);
console.log('Active-only server airline cron: GF excluded, bounded fairness, cooldown, split loads, and operator protection passed.');

const atlas={mawb:'369-12345678',status:'IN TRANSIT',pieces:'10',bags:'10',weight:'260.5'};
const existing={mawb:atlas.mawb,status:'ARRIVED',arrivalIsActual:true};
assert.deepEqual(safeAirlineMovementPatch(existing,atlas),{pieces:'10',bags:'10',weight:'260.5'});
assert.equal(safeAirlineMovementPatch({...existing,bags:'4/10',weight:'91'},atlas),null);
assert.deepEqual(safeAirlineMovementPatch({...existing,pieces:'10',weight:'250'},atlas),{bags:'10'});
assert.equal(safeAirlineMovementPatch(existing,{...atlas,mawb:'369-87654321'}),null);
assert.equal(safeAirlineMovementPatch(existing,{...atlas,pieces:'0',weight:'-2'}),null);
assert.deepEqual(safeAirlineMovementPatch(existing,{...atlas,status:'TRACKING',weight:''}),{pieces:'10',bags:'10'});
const route={mawb:atlas.mawb,status:'TRACKING',origin:'HKG',destination:'DEL'};
assert.deepEqual(safeAirlineMovementPatch(existing,route),{origin:'HKG',destination:'DEL'});
assert.deepEqual(safeAirlineMovementPatch({...existing,origin:'BKK'},route),{destination:'DEL'});
assert.deepEqual(safeAirlineMovementPatch({...existing,destination:'BOM'},route),{origin:'HKG'});
assert.equal(safeAirlineMovementPatch(existing,{...route,origin:'--',destination:'DEL1'}),null);
assert.equal(safeAirlineMovementPatch(existing,{...route,mawb:'369-87654321'}),null);
assert.equal(safeAirlineMovementPatch({...existing,...route},route),null);
