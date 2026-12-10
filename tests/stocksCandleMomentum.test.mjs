import test from 'node:test';
import assert from 'node:assert/strict';
import { completedCandleMomentum } from '../lib/stocksCandleMomentum.mjs';

const open = Date.parse('2026-12-10T09:15:00+05:30');
const minute = 60_000;
const rows = Array.from({length:12}, (_, index) => [
  new Date(open+index*5*minute).toISOString(),100+index,102+index,100+index,102+index
]);
const neutral = {known:false,ce:false,pe:false};
const bullish = {known:true,ce:true,pe:false};

test('only the latest complete session-aligned candle is eligible for each interval', () => {
  assert.deepEqual(completedCandleMomentum(rows,open,open+5*minute,5),bullish);
  assert.deepEqual(completedCandleMomentum(rows,open,open+14*minute,15),neutral);
  assert.deepEqual(completedCandleMomentum(rows,open,open+15*minute,15),bullish);
  assert.deepEqual(completedCandleMomentum(rows,open,open+59*minute,60),neutral);
  assert.deepEqual(completedCandleMomentum(rows,open,open+60*minute,60),bullish);
  assert.deepEqual(completedCandleMomentum(rows,open,open+120*minute,60),neutral);
});

test('a gap invalidates its bucket and a bearish candle scores the put side', () => {
  assert.deepEqual(completedCandleMomentum(rows.filter((_, index)=>index!==4),open,open+60*minute,60),neutral);
  assert.deepEqual(completedCandleMomentum([[rows[0][0],109,110,100,101]],open,open+5*minute,5),
    {known:true,ce:false,pe:true});
});
