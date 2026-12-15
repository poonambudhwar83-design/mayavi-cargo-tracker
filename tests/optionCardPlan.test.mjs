import test from 'node:test';
import assert from 'node:assert/strict';
import {optionCardPlan} from '../lib/optionCardPlan.mjs';

const clock=Date.parse('2026-12-15T05:00:00Z');
const leg={key:'call',quoteTime:clock,quoteLtp:100,bid:100,ask:101,lotSize:60,delta:0.5};
const d={asOf:new Date(clock).toISOString(),expiry:'2026-12-17',spot:24999,dataCheck:{indexAligned:true},
 metrics:{atr:20},weighted:{scores:{ce:80,pe:40}},earlyWatch:{side:'CE',strike:25000,breakout:25005,invalidation:24990},
 signal:{side:'WAIT'},atmQuote:{strike:25000,ce:leg,pe:{...leg,key:'put',delta:-0.5}},inHours:true,candleFresh:true};
const plan=(patch={},side='ce',ready=false)=>optionCardPlan({...d,...patch},side,clock,true,ready);
const quote=patch=>plan({atmQuote:{...d.atmQuote,ce:{...leg,...patch}}});

test('unconfirmed levels use absolute delta and verified lot',()=>{
 for(const side of ['ce','pe']){
  const p=plan({},side);
  assert.deepEqual([p.entry,p.target1,p.target2,p.stop,p.gross1,p.gross2,p.confirmed],[101,111,121,91,600,1200,false]);
 }
 assert.equal(quote({lotSize:null}).gross1,null);
 assert.equal(quote({delta:null}).target1,null);
});
test('early watch follows leading direction before breakout only',()=>{
 assert.equal(plan().early.side,'CE');
 assert.equal(plan({},'pe').early,null);
 assert.equal(plan({weighted:{scores:{pe:75,ce:50}},earlyWatch:{side:'PE',strike:25000,breakout:24990,invalidation:25005}},'pe').early.side,'PE');
 for(const patch of [{spot:25006},{spot:24990},{expiry:'2026-12-15'},{weighted:{scores:{ce:74,pe:65}}},{weighted:{scores:{ce:80,pe:80}}}])
  assert.equal(plan(patch).early,null);
 assert.equal(quote({bid:85}).early,null);
});
test('reject stale, unaligned and unavailable quotes',()=>{
 for(const patch of [{asOf:new Date(clock-91000).toISOString()},{inHours:false},{candleFresh:false},{dataCheck:{indexAligned:false}}])
  assert.equal(plan(patch),null);
 assert.equal(quote({quoteTime:clock-120000}),null);
 assert.equal(optionCardPlan(d,'ce',clock,false),null);
});
test('preserve confirmed setup',()=>{
 const p=plan({signal:{side:'CE',key:'call',strike:25000,entry:102,target1:117,target:127,stop:96}},'ce',true);
 assert.deepEqual([p.entry,p.target1,p.target2,p.stop,p.confirmed,p.early],[102,117,127,96,true,null]);
});

test('forming watch requires momentum and a ten-point lead below 75',()=>{
 const scan=(ce,pe,patch={})=>plan({weighted:{scores:{ce,pe}},...patch}).early;
 assert.equal(scan(49,20),null);
 assert.equal(scan(50,41),null);
 assert.equal(scan(50,40).forming,true);
 assert.equal(scan(74,64).lead,10);
 assert.equal(scan(75,74).forming,false);
 assert.equal(scan(65,null),null);
 assert.equal(scan(65,25,{earlyWatch:null}),null);
 assert.equal(scan(65,25,{spot:25005}),null);
 assert.equal(scan(65,25,{signal:{side:'PE'}}),null);
 const put=plan({weighted:{scores:{ce:45,pe:55}},earlyWatch:{side:'PE',strike:25000,breakout:24990,invalidation:25005}},'pe');
 assert.equal(put.early.forming,true);
 assert.equal(put.confirmed,false);
});
