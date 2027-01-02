import assert from 'node:assert/strict';
import {test} from 'node:test';
import {emiratesActiveRow} from '../lib/emiratesGroup.js';
import {customsTarget} from '../lib/partCustoms.js';
import {physicalImportProfitRows} from '../lib/importProfitPhysicalRows.js';
import {masterCustomsClearance} from '../lib/importClientReceivables.js';

const leg={arrivalIsActual:true,arrivalDate:'2026-01-01',arrivalTime:'10:00',flightNo:'EK510',mailSent:true,status:'ARRIVED'};
const parts=[1,2,3,4].map(n=>({...leg,partKey:'p'+n,pieces:n,weight:n*10}));
const master={mawb:'176-00000000',totalPieces:10,totalWeight:100,partLoad:true,partShipments:parts};
const stamp='2026-01-02T00:00:00.000Z';
const cleared=p=>({...p,customsCleared:true,customsClearedAt:stamp});

test('same-flight Mail group exposes four independent customs controls after YES',()=>{
  assert.equal(emiratesActiveRow(master).partShipments.length,4);
  assert.ok(emiratesActiveRow({...master,partShipments:parts.map(p=>({...p,mailSent:false}))})._emiratesMailGroup);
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
  assert.equal(new Set(rows.map(r=>r.rowKey)).size,4);
  assert.equal(rows.reduce((s,r)=>s+r.weight,0),100);
  assert.ok(rows.every(r=>!r.isActiveMaster));
});
