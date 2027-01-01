import {test} from 'node:test';
import assert from 'node:assert/strict';
import {averagedPlan,entries,observe,summarize,indices} from '../lib/earlyBuy.mjs';
const now=Date.parse('2026-12-11T10:30:00+05:30');
const expiry='2026-12-17',stamp=new Date(now).toISOString();
const leg={strike:25000,bid:99,ask:100,quoteTime:now,volume:100,quoteLtp:99,delta:0.5};
const atmQuote={strike:25000,ce:{...leg,key:'CALL'},pe:{...leg,key:'PUT'}};
const d={symbol:'NIFTY',expiry,asOf:stamp,scoreCandleClosedAt:stamp,inHours:true,candleFresh:true,
 dataCheck:{indexAligned:true},quoteFeed:{status:'LIVE_QUOTES_VERIFIED',receivedAt:stamp},atmQuote,
 expectedWatch:{expiry,base:atmQuote},weighted:{availablePoints:10,scores:{ce:60,pe:40}},metrics:{atr:12}};
const [plan]=entries(d,now);
const r={plan,status:'OPEN',last_ms:now};
const mark=(bid,ms=now+1000,key='CALL')=>observe(r,{bid,ask:bid+1,quoteTime:ms,key},ms);
test('both buys for each index, entry locked to ask and fallback only when needed',()=>{
 for(const symbol of indices){
  const plans=entries({...d,symbol},now);
  assert.deepEqual(plans.map(p=>p.side),['CE','PE']);
  assert.deepEqual(plans.map(p=>[p.entry,p.stop,p.t1,p.t2]),[[100,94,106,112],[100,94,106,112]]);
 }
 const [p]=entries({...d,metrics:{}},now);
 assert.deepEqual([p.stop,p.t1,p.t2],[90,110,120]);
 const [technical]=entries({...d,conditionalPlan:{side:'CE',strike:25000,expiry,referencePrice:100,stop:91,target1:107,target2:121}},now);
 assert.equal(technical.t2,121);
});
test('no stale, invalid, duplicate confirmed or out-of-window entries',()=>{
 assert.equal(entries(d,now+92000),null);
 assert.deepEqual(entries({...d,signal:{side:'CE'},weighted:{availablePoints:1,scores:{ce:60,pe:37}}},now),[]);
 assert.deepEqual(entries({...d,atmQuote:{...atmQuote,ce:{...leg,key:'CALL',ask:0},pe:{...leg,key:'PUT',bid:1}}},now),[]);
 assert.deepEqual(entries({...d,expiry:'2026-12-11',expectedWatch:{...d.expectedWatch,expiry:'2026-12-11'}},now),[]);
});
test('only later same-contract bids count and T1 survives SL',()=>{
 assert.equal(mark(112,now),null);
 assert.equal(mark(112,now+1000,'PUT'),null);
 assert.equal(mark(112).status,'T2');
 assert.equal(mark(94).status,'SL');
 const first=mark(106);
 assert.equal(first.status,'OPEN');
 const end=observe({...r,hit_ms:first.hit,last_ms:first.at},{key:'CALL',bid:92,ask:93,quoteTime:now+2000},now+2000);
 assert.equal(end.hit,first.at);
 assert.equal(end.status,'SL');
 assert.equal(mark(100,Date.parse('2026-12-11T15:26:00+05:30')).status,'EOD');
 assert.equal(mark(100,Date.parse('2026-12-11T15:30:00+05:30')),null);
});
test('T1 uses decided outcomes and T2 uses verified closures',()=>{
 const s=summarize([{status:'SL',hit_ms:now},{status:'T2',hit_ms:now},{status:'EOD'},{status:'OPEN'},{status:'UNVERIFIED'}]);
 assert.deepEqual([s.wins,s.t2,s.miss,s.t1Rate,s.t2Rate],[2,1,1,'66.67%','33.33%']);
 assert.equal(summarize([]).t1Rate,'—');
});
test('three distinct equal buys count as one with original targets',()=>{
 const next=(entry,t)=>({...plan,entry,opened:now+t,quote:now+t});
 const two=averagedPlan(r,next(96,1000));
 assert.equal(two.entry,98);
 const three=averagedPlan({...r,plan:two},next(101,2000));
 assert.equal(three.entry,99);
 assert.equal(three.t1,plan.t1);
 assert.equal(three.stop,plan.stop);
 assert.equal(averagedPlan({...r,plan:three},next(97,3000)),null);
 for(const p of [next(100,1000),next(96,0),{...next(96,1000),side:'PE'},{...next(96,1000),expiry:'2026-12-24'}])
   assert.equal(averagedPlan(r,p),null);
 assert.equal(averagedPlan({...r,hit_ms:now+1},next(98,1000)),null);
 assert.equal(averagedPlan({...r,status:'SL'},next(98,1000)),null);
 assert.equal(summarize([{plan:three,status:'T2',hit_ms:now+3000}]).total,1);
});
test('momentum alone and simultaneous signals produce just one matching plan',()=>{
 for(const symbol of indices)for(const side of ['CE','PE']){
  const snapshot={...d,symbol,earlyWatch:{side,strike:25000},weighted:{availablePoints:100,scores:{ce:15,pe:18}}};
  const trades=entries(snapshot,now);
  assert.equal(trades.length,1);
  const [p]=trades;
  assert.equal(p.side,side);
  assert.equal(p.trigger,'Early Momentum');
  assert.deepEqual([p.entry,p.t1,p.t2,p.stop],[100,112,118,88]);
  const both=entries({...snapshot,weighted:d.weighted},now).filter(x=>x.side===side);
  assert.equal(both.length,1);
  assert.equal(both[0].trigger,'Both');
  assert.equal(both[0].t1,106);
  assert.deepEqual(entries({...snapshot,earlyWatch:{side,strike:1}},now),[]);
  assert.equal(entries(snapshot,now+121000),null);
 }
});
test('two BANKNIFTY T1 hits count while open and do not double count after exit',()=>{
 const rows=[{status:'OPEN',hit_ms:now},{status:'OPEN',hit_ms:now+1},{status:'SL'},{status:'OPEN'}];
 const s=summarize(rows);
 assert.deepEqual([s.wins,s.miss,s.pending,s.open,s.closed,s.decided],[2,1,1,3,1,3]);
 assert.deepEqual([s.t1AllRate,s.t1Rate,s.t2Rate],['50%','66.67%','0%']);
 rows[0].status='T2';
 rows[1].status='SL';
 assert.equal(summarize(rows).wins,2);
 assert.equal(summarize(rows).miss,1);
 assert.equal(summarize(rows).t2Rate,'33.33%');
});
test('unknown exit preserves a recorded T1 and never invents a miss',()=>{
 const s=summarize([{status:'UNVERIFIED',hit_ms:now},{status:'UNVERIFIED'},{status:'OPEN'}]);
 assert.deepEqual([s.wins,s.decided,s.miss,s.pending,s.t1Rate,s.t2Rate],[1,1,0,1,'100%','—']);
 assert.equal(summarize([{status:'OPEN'}]).t1Rate,'—');
});
