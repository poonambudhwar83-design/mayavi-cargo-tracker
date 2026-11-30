import test from 'node:test';
import assert from 'node:assert/strict';
import {wilderTrend,precisionResearch,precisionResearchV2,impulseThirty,directionalEfficiency,precisionResearchV3} from '../lib/stocksPrecisionResearch.mjs';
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

test('V2 requires price acceptance, fresh futures volume and contiguous candles',()=>{
 const session=trend.slice(-7).map(c=>[...c]);
 const prev=session.at(-2),last=session.at(-1);
 prev.splice(1,4,158,163,157,162);
 last.splice(1,4,162,168,161,167);
 const base={rows:trend,sessionRows:session,signal:{side:'CE'},scores:{ce:85,pe:30},leg:{bid:99.5,ask:100},fresh:true,aligned:true,futures:{available:true,fresh:true,direction:'BULLISH',volumeRatio:1.5}};
 assert.equal(precisionResearchV2(base).decision,'RESEARCH PASS');
 assert.equal(precisionResearchV2({...base,futures:{...base.futures,volumeRatio:0.8}}).decision,'WAIT');
 assert.equal(precisionResearchV2({...base,futures:{...base.futures,fresh:false}}).decision,'WAIT');
 assert.equal(precisionResearchV2({...base,sessionRows:session.slice(1)}).decision,'WAIT');
 const failed=session.map(c=>[...c]);failed.at(-1).splice(1,4,162,168,154,155);
 assert.equal(precisionResearchV2({...base,sessionRows:failed}).decision,'WAIT');
});

test('Books V3 detects directional efficiency and fails closed on candle gaps',()=>{
 const start=Date.parse('2026-11-30T09:15:00+05:30');
 const a=Array.from({length:7},(_,i)=>[new Date(start+i*300000).toISOString(),100+i,102+i,99+i,101+i]);
 assert.equal(directionalEfficiency(a).signed,1);
 assert.equal(directionalEfficiency(a.map((c,i)=>[...c.slice(0,4),i%2?110:100])).ratio,0);
 assert.equal(directionalEfficiency(a.filter((_,i)=>i!==3)),null);
 const many=[];for(let d=0;d<5;d++)for(let i=0;i<72;i++){const n=d*72+i,t=start+d*86400000+i*300000,p=100+n+n*n/1000;many.push([new Date(t).toISOString(),p,p+1,p-1,p]);}
 assert.equal(impulseThirty(many).color,'GREEN');
 assert.equal(impulseThirty(a),null);
 assert.equal(precisionResearchV3({rows:trend,sessionRows:a}).decision,'WAIT');
});

import {mayaviEntryQuality} from '../lib/stocksMayaviQuality.mjs';
test('Mayavi V4 quality rejects invalidated breakouts and stale premium plans',()=>{
 const now=Date.parse('2026-12-01T10:00:00+05:30'),rows=[[new Date(now-600000).toISOString(),100,102,99,101],[new Date(now-300000).toISOString(),101,105,100,104]];
 const a={side:'ce',setup:'Three-candle breakout',sessionRows:rows,triggerHigh:102,atr:4,spot:104,indexLtp:104,ema9:102,scoreMargin:25,entry:80,bid:79.5,stop:70,target1:90,target2:100,quoteTime:now-10000,now};
 const b={...a,side:'pe',setup:'Three-candle breakdown',sessionRows:[[rows[0][0],105,106,102,103],[rows[1][0],103,104,99,100]],triggerLow:102,spot:100,indexLtp:100,ema9:102};
 assert.equal(mayaviEntryQuality(a).ok,true);
 assert.equal(mayaviEntryQuality(b).ok,true);
 for(const x of [{spot:101},{quoteTime:now-61000},{bid:69},{indexLtp:115},{scoreMargin:5}])assert.equal(mayaviEntryQuality({...a,...x}).ok,false);
});
