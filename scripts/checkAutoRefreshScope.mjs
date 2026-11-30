import assert from 'node:assert/strict';
import { isActiveMaster, refreshScope } from '../lib/autoRefreshScope.js';

const now=new Date('2026-10-16T04:00:00.000Z');
const since=(hours)=>new Date(now.getTime()-hours*3600000).toISOString();
const scope=(row)=>refreshScope(row,now);

assert.equal(scope({shipmentType:'IMPORT',customsCleared:false,status:'ARRIVED'}),'ACTIVE');
assert.equal(scope({shipmentType:'EXPORT',handoverDone:true,masterCopyReceived:false}),'ACTIVE');
assert.equal(scope({shipmentType:'EXPORT',handoverDone:false,masterCopyReceived:true}),'ACTIVE');
const completedExport={shipmentType:'EXPORT',handoverDone:true,masterCopyReceived:true,flightNo:'AI185',origin:'DEL',destination:'YVR',departureDate:'2026-09-01',departureTime:'12:00',arrivalDate:'2026-09-02',arrivalTime:'04:00',handoverTime:'2026-09-01 7:00 AM',weight:'100',pieces:'2'};
assert.equal(scope({...completedExport,handoverUpdatedAt:since(719)}),'CLEARED_RECENT');
assert.equal(scope({...completedExport,handoverUpdatedAt:since(720)}),'SKIP');
assert.equal(scope({...completedExport,handoverUpdatedAt:since(800),exportTrackingCompletedAt:since(4)}),'CLEARED_RECENT');
assert.equal(scope({...completedExport,handoverUpdatedAt:since(800),departureTime:''}),'ACTIVE');
assert.equal(scope({...completedExport,handoverDone:false,handoverUpdatedAt:since(800)}),'ACTIVE');
assert.equal(scope({...completedExport,handoverUpdatedAt:since(6)}),'CLEARED_RECENT');
assert.equal(scope({shipmentType:'IMPORT',customsCleared:true,customsClearedAt:since(24)}),'CLEARED_RECENT');
assert.equal(scope({shipmentType:'IMPORT',customsCleared:true,customsClearedAt:since(96)}),'SKIP');
assert.equal(scope({shipmentType:'IMPORT',customsCleared:false,partShipments:[
  {customsCleared:true,customsClearedAt:since(100)},
  {customsCleared:false,arrivalDate:'2026-10-17'}]}),'ACTIVE');
assert.equal(scope({shipmentType:'IMPORT',customsCleared:false,partShipments:[
  {customsCleared:true,customsClearedAt:since(100)},
  {customsCleared:true,customsClearedAt:since(99)}]}),'SKIP');
assert.equal(scope({shipmentType:'IMPORT',customsCleared:false,partShipments:[
  {customsCleared:true,customsClearedAt:since(100)},
  {customsCleared:true,customsClearedAt:since(3)}]}),'CLEARED_RECENT');
assert.equal(scope({shipmentType:'IMPORT',customsCleared:true,customsClearedAt:since(96),
  partShipments:[{customsCleared:null},{customsCleared:null}]}),'SKIP');
assert.equal(scope({shipmentType:'OTHER_COUNTRIES_IMPORT',customsCleared:false}),'ACTIVE');
assert.equal(scope({shipmentType:'OTHER_COUNTRIES',handoverDone:true,masterCopyReceived:true,
  masterCopyReceivedAt:since(90)}),'SKIP');
assert.equal(isActiveMaster({shipmentType:'IMPORT',customsCleared:false,
  partShipments:[{customsCleared:true},{customsCleared:true}]}),false);
console.log('Mayavi refresh scope regression passed: Active, 30-day completed Export, 72h Customs Cleared, split parts and Other Countries.');
