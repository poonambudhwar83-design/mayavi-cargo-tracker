import assert from 'node:assert/strict';
import {test} from 'node:test';
import {emiratesArrival} from '../lib/emiratesGroup.js';
import {customsTarget} from '../lib/partCustoms.js';
import {physicalImportProfitRows} from '../lib/importProfitPhysicalRows.js';
import {masterCustomsClearance} from '../lib/importClientReceivables.js';

const leg={arrivalIsActual:true,arrivalDate:'2026-01-01',arrivalTime:'10:00',flightNo:'EK510',mailSent:true,status:'ARRIVED'};
const parts=[1,2,3,4].map(n=>({...leg,partKey:'p'+n,pieces:n,weight:n*10}));
const master={mawb:'176-00000000',totalPieces:10,totalWeight:100,partLoad:true,partShipments:parts};
const stamp='2026-01-02T00:00:00.000Z';
const cleared=p=>({...p,customsCleared:true,customsClearedAt:stamp});

test('same-flight receipts stay one master after Mail YES',()=>{
  assert.equal(emiratesArrival(master).partShipments.length,0);
  assert.ok(emiratesArrival({...master,partShipments:parts.map(p=>({...p,mailSent:false}))})._emiratesMailGroup);
  assert.equal(customsTarget(parts,'',true),null);
  assert.equal(customsTarget(parts,'p4',true).index,3);
  assert.equal(masterCustomsClearance(master),'');
});

test('only an unambiguous pending target can be inferred',()=>{
  const split=parts.map((p,i)=>i===3?p:cleared(p));
  assert.equal(customsTarget(split,'',true).id,'p4');
  assert.equal(customsTarget(split,'',false),null);
  assert.equal(customsTarget(split,'stale',true),null);
  assert.equal(customsTarget([...split,parts[3]],'',true),null);
  assert.equal(customsTarget([...split,{_saudiaPendingVirtual:true}],'',true).id,'p4');
  assert.equal(masterCustomsClearance({...master,partShipments:split}),'');
  const complete=split.map(cleared);
  assert.equal(customsTarget(complete,'',true),null);
  assert.equal(masterCustomsClearance({...master,partShipments:complete}),stamp);
  const rows=physicalImportProfitRows({...master,partShipments:complete},master.mawb);
  assert.equal(new Set(rows.map(r=>r.rowKey)).size,1);
  assert.equal(rows.reduce((s,r)=>s+r.weight,0),100);
  assert.ok(rows.every(r=>!r.isActiveMaster));
});

import {ekFinancials,ekReceiptState,setEmiratesCustoms} from '../lib/emiratesGroup.js';
test('EK customs is an explicit, retry-safe decision for the verified movement',()=>{
  const prior={...master,partShipments:parts.map((p,i)=>i===3?p:cleared(p))};
  const group=emiratesArrival(prior)._emiratesCustomsGroup;
  assert.equal(emiratesArrival(prior).customsCleared,false);
  const saved=setEmiratesCustoms(prior,group,true,'2026-01-03T00:00:00Z','operator');
  assert.deepEqual(saved.partShipments.slice(0,3),prior.partShipments.slice(0,3));
  assert.equal(saved.partShipments[3].customsCleared,true);
  assert.equal(ekReceiptState(saved).customsCleared,true);
  assert.equal(setEmiratesCustoms(saved,group,true,'later','someone'),saved);
  assert.equal(setEmiratesCustoms(saved,group,false,'later','someone').customsCleared,false);
  for(const patch of [{flightNo:'EK511'},{arrivalDate:'2026-01-02'},{arrivalTime:'10:01'},{arrivalIsActual:false},{weight:22}]){
    const changed={...master,partShipments:[{...parts[0],...patch},...parts.slice(1)]};
    assert.equal(emiratesArrival(changed),null);
    assert.equal(setEmiratesCustoms(changed,group,true,stamp,'operator'),null);
    assert.equal(physicalImportProfitRows(changed,master.mawb).length,4);
  }
  const awb='17600000000';
  const cost=[{part_key:awb+'::p1',total_duty:5},{part_key:awb+'::p2',total_duty:7}];
  assert.equal(ekFinancials(master,awb,{},cost).total_duty,12);
  assert.equal(ekFinancials(master,awb,{total_duty:9},cost).total_duty,9);
});
