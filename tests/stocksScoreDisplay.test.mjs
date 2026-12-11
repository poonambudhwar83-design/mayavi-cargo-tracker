import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hasLiveScoreData } from '../lib/stocksScoreDisplay.mjs';

const clock=Date.parse('2026-12-11T10:30:00+05:30');
const at=offset=>new Date(clock+offset).toISOString();
const snapshot={
  asOf:at(-1000),scoreCandleClosedAt:at(-60_000),inHours:true,candleFresh:true,
  signal:{side:'WAIT'},dataCheck:{indexAligned:true},
  quoteFeed:{status:'LIVE_QUOTES_VERIFIED',receivedAt:at(-5000)},
  atmQuote:{ce:{quoteTime:clock-20_000},pe:{quoteTime:clock-35_000}}
};

test('entry WAIT does not stop fresh verified scores from being live',()=>{
  assert.equal(hasLiveScoreData(snapshot,clock),true);
});

test('snapshots age out independently of the server freshness flag',()=>{
  assert.equal(hasLiveScoreData(snapshot,clock+90_000),false);
  assert.equal(hasLiveScoreData({...snapshot,scoreCandleClosedAt:at(-420_000)},clock),false);
  assert.equal(hasLiveScoreData({...snapshot,asOf:at(11_000)},clock),false);
});

test('unverified or expired exchange quotes cannot make scores live',()=>{
  assert.equal(hasLiveScoreData({...snapshot,dataCheck:{indexAligned:false}},clock),false);
  assert.equal(hasLiveScoreData({...snapshot,atmQuote:{...snapshot.atmQuote,pe:{quoteTime:clock-120_000}}},clock),false);
  assert.equal(hasLiveScoreData({...snapshot,dataCheck:{indexAligned:true,exchangeTimestamp:at(-120_000)}},clock),false);
  assert.equal(hasLiveScoreData({...snapshot,quoteFeed:{status:'CHAIN_RECEIVED_UNVERIFIED'}},clock),false);
  assert.equal(hasLiveScoreData({...snapshot,inHours:false},clock),false);
});

test('a recent snapshot stops being live at the exchange close',()=>{
  const close=Date.parse('2026-12-11T15:30:00+05:30');
  const data={
    ...snapshot,asOf:new Date(close-1000).toISOString(),
    scoreCandleClosedAt:new Date(close-300_000).toISOString(),
    quoteFeed:{...snapshot.quoteFeed,receivedAt:new Date(close-2000).toISOString()},
    atmQuote:{ce:{quoteTime:close-3000},pe:{quoteTime:close-4000}}
  };
  assert.equal(hasLiveScoreData(data,close-1000),true);
  assert.equal(hasLiveScoreData(data,close),false);
});
