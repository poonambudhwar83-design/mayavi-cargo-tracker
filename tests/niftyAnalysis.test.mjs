import test from 'node:test';
import assert from 'node:assert/strict';
import {market,candles,liveCandle,analyze,summary} from '../lib/niftyAnalysis.mjs';

const at=time=>market(new Date('2026-12-23T'+time+'+05:30'));
test('Kolkata open, close and weekend',()=>{
  assert.equal(at('09:14:59').live,false);
  assert.equal(at('09:15:00').live,true);
  assert.equal(at('15:29:59').closed,false);
  assert.equal(at('15:30:00').live,false);
  assert.equal(at('15:30:00').closed,true);
  assert.equal(market(new Date('2026-12-19T05:00Z')).live,false);
});
test('daily data excludes weekends, absent dates, future and partial sessions',()=>{
  const raw=[18,19,20,22,23,24].map(d=>['2026-12-'+d+'T00:00:00',100,105,90,95]);
  assert.deepEqual(candles(raw,at('15:29:59')).map(r=>r.date),['2026-12-22','2026-12-18']);
  assert.equal(candles(raw,at('15:30:00'))[0].date,'2026-12-23');
  for(const low of [null,0,NaN,101])assert.throws(()=>candles([['2026-12-18',100,105,low,95]],at('10:00:00')));
  assert.throws(()=>candles([raw[0],raw[0]],at('10:00:00')));
});
test('live data requires fresh, contiguous minutes from open',()=>{
  const raw=[['2026-12-23T09:15:00',100,105,95,99],['2026-12-23T09:16:00',99,101,90,92]];
  const now=Date.parse('2026-12-23T09:17:00+05:30');
  const read=(r,t=now)=>liveCandle(r,market(new Date(t)),t);
  assert.deepEqual(read(raw),{date:'2026-12-23',open:100,high:105,low:90,close:92});
  assert.equal(read(raw.slice(1)),null);
  assert.equal(read(raw,now+180000),null);
  assert.equal(read([]),null);
});
test('points, percent, inclusive boundaries, threshold and ten-session totals',()=>{
  const row=(close,t)=>analyze({open:200,high:270,low:140,close},t);
  assert.deepEqual(row(150),{open:200,high:270,low:140,close:150,positive:70,negative:-60,
    net:-50,volatility:130,change:-25,trend:'Sideways'});
  assert.equal(row(250).trend,'Sideways');
  assert.equal(row(250.01).trend,'Bullish');
  assert.equal(row(149.99).trend,'Bearish');
  assert.equal(row(250,49).trend,'Bullish');
  assert.equal(summary([row(150)]),null);
  const rows=[260,145,200,200,200,200,200,200,200,200].map(n=>row(n));
  rows[9]=analyze({open:200,high:280,low:140,close:200});
  assert.deepEqual(Object.values(summary(rows)),[1,1,8,710,-600,131,140,5]);
});
test('average retains the third decimal for display rounding',()=>{
  const days=Array.from({length:10},(_,i)=>analyze({open:100,high:i?550:569.15,low:100,close:100}));
  assert.equal(summary(days)['Average Daily Volatility'],451.915);
});
