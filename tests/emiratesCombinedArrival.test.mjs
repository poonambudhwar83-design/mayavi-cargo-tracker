import test from 'node:test';
import assert from 'node:assert/strict';
import { emiratesCombinedArrival } from '../lib/emiratesCombinedArrival.js';
import { physicalImportProfitRows, selectImportProfitRows } from '../lib/importProfitPhysicalRows.js';
import { figures } from '../lib/importProfitFigures.js';

const mawb = '176-12345678';
const actual = {arrivalIsActual:true, status:'ARRIVED', arrivalDate:'2026-12-10', arrivalTime:'09:15',
  emiratesArrivalAirport:'DEL', emiratesArrivalFlight:'EK0510'};
const master = {mawb,destination:'DEL',partLoad:true,totalPieces:30,totalWeight:300,partShipments:[
  {...actual,partId:'A',pieces:10,weight:100},
  {...actual,partId:'B',pieces:20,weight:200,emiratesArrivalFlight:'EK510'}
]};

test('verified simultaneous final arrival uses one row and one full driver charge', () => {
  const [row,...rest] = selectImportProfitRows(master,mawb,'2026-12','2026-12');
  assert.equal(rest.length,0);
  assert.deepEqual([row.bags,row.weight,row.allocationRatio],[30,300,1]);
  assert.deepEqual(row.combinedEmiratesPartKeys,['17612345678::A','17612345678::B']);
  const costs = figures({...row,totalDuty:3000,goodsCategory:'CLOTHES'});
  assert.equal(costs.driverExpense,2600);
  assert.equal(costs.totalCost,3000+4500+45000+9000+2600);
  assert.equal(master.partShipments.length,2);
  assert.equal(selectImportProfitRows(master,mawb,'2026-11','2026-12').length,0);
});

test('pending, differently timed, and unverified movements remain separate', () => {
  for (const changes of [
    {arrivalIsActual:false},{arrivalEstimate:true},{arrivalTime:'09:16'},
    {arrivalDate:'2026-12-11'},{emiratesArrivalAirport:'DXB'},
    {emiratesArrivalFlight:''},{emiratesArrivalFlight:'EK514'},{pieces:19}
  ]) {
    const split = {...master,partShipments:[master.partShipments[0],{...master.partShipments[1],...changes}]};
    assert.equal(emiratesCombinedArrival(split),null,JSON.stringify(changes));
    assert.equal(physicalImportProfitRows(split,mawb).length,2);
  }
  assert.equal(emiratesCombinedArrival({...master,destination:'DXB'}),null);
  assert.equal(emiratesCombinedArrival({...master,pendingPieces:1}),null);
});
