import test from 'node:test';
import assert from 'node:assert/strict';
import {wilderTrend,precisionResearch} from '../lib/stocksPrecisionResearch.mjs';
const trend=Array.from({length:60},(_,i)=>[new Date(i*300000).toISOString(),100+i,102+i,99+i,101+i]);
test('Wilder DMI/ADX recognizes sustained trend',()=>{const m=wilderTrend(trend);assert.equal(m.adx,100);assert.ok(m.plusDI>m.minusDI);assert.ok(m.atrRatio>=0.6&&m.atrRatio<=2);assert.equal(wilderTrend(trend.slice(0,10)),null)});
test('paper-only candidate fails closed on missing or conflicting evidence',()=>{
 const base={rows:trend,signal:{side:'CE'},scores:{ce:85,pe:30},leg:{bid:99.5,ask:100},fresh:true,aligned:true};
 assert.equal(precisionResearch(base).decision,'RESEARCH PASS');
 assert.equal(precisionResearch({...base,signal:{side:'WAIT'}}).decision,'WAIT');
 assert.equal(precisionResearch({...base,signal:{side:'PE'}}).decision,'WAIT');
 assert.equal(precisionResearch({...base,fresh:false}).decision,'WAIT');
 assert.equal(precisionResearch({...base,leg:{bid:95,ask:100}}).decision,'WAIT');
 assert.equal(precisionResearch({...base,rows:[]}).decision,'WAIT');
 assert.equal(precisionResearch(base).paperOnly,true);
});
