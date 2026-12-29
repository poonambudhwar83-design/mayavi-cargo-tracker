import assert from 'node:assert/strict';
import { test } from 'node:test';
import { earlyPaperPlan, hasLiveScoreData } from '../lib/stocksScoreDisplay.mjs';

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

const leg={key:'25700PE',ask:100,bid:99,quoteLtp:99.5,volume:100,delta:-0.5};
const put={
  weighted:{scores:{pe:38}},expiry:'2026-12-22',metrics:{atr:20},
  expectedWatch:{expiry:'2026-12-22',base:{pe:{key:leg.key,strike:25700}}},
  atmQuote:{strike:25700,pe:leg}
};
test('early paper levels start above 37 and use the selected ask',()=>{
  assert.equal(earlyPaperPlan({...put,weighted:{scores:{pe:37}}},'pe',true,clock),null);
  const p=earlyPaperPlan(put,'pe',true,clock);
  assert.deepEqual([p.ltp,p.entry,p.stop,p.target1,p.target2],[99.5,100,90,110,120]);
  const call={...leg,key:'25700CE',delta:0.4};
  const both={...put,weighted:{scores:{ce:39,pe:38}},atmQuote:{...put.atmQuote,ce:call},
    expectedWatch:{...put.expectedWatch,base:{...put.expectedWatch.base,ce:{key:call.key,strike:25700}}}};
  assert.equal(earlyPaperPlan(both,'ce',true,clock).target2,116);
  assert.equal(earlyPaperPlan(both,'pe',true,clock).target2,120);
});

test('early levels require live matching quotes and usable risk data',()=>{
  assert.equal(earlyPaperPlan(put,'pe',false,clock),null);
  assert.equal(earlyPaperPlan({...put,expiry:'2026-12-23'},'pe',true,clock),null);
  assert.equal(earlyPaperPlan({...put,metrics:{}},'pe',true,clock).target1,undefined);
  assert.equal(earlyPaperPlan({...put,atmQuote:{...put.atmQuote,pe:{...leg,bid:85}}},'pe',true,clock).entry,undefined);
  assert.equal(earlyPaperPlan({...put,signal:{side:'PE'}},'pe',true,clock),null);
});

const metrics={bbLower:25650,bbMid:25700,bbUpper:25750,atr:20};
test('PE uses distance to mid and fixed multiples of tick-rounded risk',()=>{
  const p=earlyPaperPlan({...put,metrics,spot:25689.97},'pe',true,clock);
  assert.deepEqual([p.band,p.risk,p.stop,p.target1,p.target2],[25700,5.05,94.95,105.05,110.1]);
  const upper=earlyPaperPlan({...put,metrics,spot:25720},'pe',true,clock);
  assert.equal(upper.band,25750);
  assert.equal(upper.target2,130);
});
test('CE uses support and increases the long premium targets',()=>{
  const ce={...leg,key:'25700CE',delta:0.4};
  const data={...put,metrics,weighted:{scores:{ce:50}},atmQuote:{strike:25700,ce},
    expectedWatch:{expiry:put.expiry,base:{ce:{key:ce.key,strike:25700}}}};
  const p=earlyPaperPlan({...data,spot:25680},'ce',true,clock);
  assert.deepEqual([p.band,p.stop,p.target1,p.target2],[25650,88,112,124]);
  assert.equal(earlyPaperPlan({...data,spot:25710},'ce',true,clock).stop,96);
});
test('expiry levels are watch only and invalid stops stay pending',()=>{
  const expiry='2026-12-11';
  const data={...put,metrics,spot:25680,expiry,expectedWatch:{...put.expectedWatch,expiry}};
  const p=earlyPaperPlan(data,'pe',true,clock);
  assert.equal(p.watchOnly,true);
  assert.equal(p.target2,120);
  assert.equal(earlyPaperPlan({...data,spot:25760},'pe',true,clock).target1,undefined);
  assert.equal(earlyPaperPlan({...data,spot:25699},'pe',true,clock).target1,undefined);
  assert.equal(earlyPaperPlan({...data,metrics:{}},'pe',true,clock).target1,undefined);
});
