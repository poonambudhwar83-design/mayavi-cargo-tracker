// Mayavi regular paper-entry quality filter, not a new trading system. No broker orders.
export function mayaviEntryQuality({side,setup,sessionRows=[],openingHigh,openingLow,triggerHigh,triggerLow,atr,spot,indexLtp,ema9,scoreMargin,entry,bid,stop,target1,target2,quoteTime,now=Date.now()}={}){
 const sign=side==='ce'?1:side==='pe'?-1:0;
 const last=sessionRows.at(-1),prev=sessionRows.at(-2);
 const numeric=x=>typeof x==='number'&&Number.isFinite(x);
 const pair=Boolean(last&&prev&&last.slice(1,5).every(numeric)&&prev.slice(1,5).every(numeric)&&Date.parse(last[0])-Date.parse(prev[0])===300000);
 const level=setup?.startsWith('Opening range')?(sign===1?openingHigh:openingLow):setup?.startsWith('EMA pullback')?(sign===1?prev?.[2]:prev?.[3]):(sign===1?triggerHigh:triggerLow);
 const close=last?.[4],range=pair?last[2]-last[3]:0;
 const closePosition=range>0?(sign===1?(close-last[3])/range:(last[2]-close)/range):null;
 const buffer=numeric(atr)&&atr>0?atr*0.05:null;
 const qa=now-quoteTime;
 const gates=[
 {label:'Mayavi V4: completed session candles, directional close beyond actual trigger',ok:Boolean(sign&&setup&&pair&&numeric(level)&&buffer!==null&&sign*(close-level)>=buffer&&closePosition>=0.6)},
 {label:'Mayavi V4: current spot and index quote still beyond trigger; no chase',ok:Boolean(sign&&numeric(level)&&numeric(spot)&&numeric(indexLtp)&&numeric(ema9)&&numeric(atr)&&atr>0&&sign*(spot-level)>0&&sign*(indexLtp-level)>0&&Math.abs(spot-ema9)<=1.5*atr&&Math.abs(indexLtp-ema9)<=1.5*atr)},
 {label:'Mayavi V4: directional score lead at least 10 points',ok:numeric(scoreMargin)&&scoreMargin>=10},
 {label:'Mayavi V4: recent quote ≤60s, executable bid above stop, ordered targets',ok:Boolean(numeric(quoteTime)&&qa>=-10000&&qa<=60000&&[entry,bid,stop,target1,target2].every(numeric)&&stop>0&&bid>stop&&entry>=bid&&target1>entry&&target2>target1)}
 ];
 return {version:'MAYAVI_V4_QUALITY',gates,ok:gates.every(g=>g.ok),trigger:level??null,closePosition,quoteAgeMs:numeric(quoteTime)?qa:null,scoreMargin:scoreMargin??null,note:'Experimental quality gates; no proven accuracy. Original score and technical targets retained.'};
}
