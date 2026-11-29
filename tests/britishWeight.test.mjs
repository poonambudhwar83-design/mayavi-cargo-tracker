import test from 'node:test';
import assert from 'node:assert/strict';
import {parseBritishWeight,positiveBritishKg} from '../lib/britishWeight.js';
test('only positive master kg for exact BA AWB',()=>{
 const obj={shipment:{number:'125-12345678',cargo:{weightKg:736.35}}};
 assert.equal(parseBritishWeight(obj,'125-12345678').weight,'736.35');
 assert.equal(parseBritishWeight(obj,'125-12345679'),null);
 assert.equal(parseBritishWeight({shipment:{number:'125-12345678',cargo:{weightKg:0},routeSegments:[{weightKg:99}]}},'125-12345678'),null);
 assert.equal(positiveBritishKg('0.00'),'');
});
