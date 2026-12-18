import assert from 'node:assert/strict';
import {emiratesGroup,setEmiratesMail} from '../lib/emiratesGroup.js';
const leg={flightNo:'EK0516',arrivalTime:'16:05',arrivalDate:'2026-12-17',arrivalIsActual:true};
const row={mawb:'176-00000000',totalPieces:'69',totalWeight:'1847',mailSent:true,partShipments:[
  {...leg,partKey:'first',pieces:59,weight:1579.32},{...leg,partKey:'second',pieces:10,weight:267.68}
]};
const group=emiratesGroup(row)._emiratesMailGroup;
assert.ok(group);
const yes=setEmiratesMail(row,group,true,'time');
assert.equal(emiratesGroup(yes).mailSent,true);
assert.deepEqual(yes.partShipments.map(p=>p.mailSent),[true,true]);
assert.equal(emiratesGroup(setEmiratesMail(yes,group,false,'later')).mailSent,false);
assert.equal(row.partShipments[0].mailSent,undefined);
for(const change of [{flightNo:'EK510'},{mailSent:true},{arrivalTime:'16:07'},{partKey:'new'},{customsCleared:true},{pieces:11},{weight:250}]){
  assert.equal(setEmiratesMail({...row,partShipments:[row.partShipments[0],{...row.partShipments[1],...change}]},group,true,'time'),null);
}
assert.equal(emiratesGroup({...row,mawb:'229-00000000'}),null);
console.log('Combined Emirates Mail YES/NO and stale-group protection passed');
