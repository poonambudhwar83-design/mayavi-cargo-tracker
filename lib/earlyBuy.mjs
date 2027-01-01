import {momentumOrder} from './stocksMomentum.mjs';
import {activeStockMarkets} from './stocksMarkets.mjs';
import {earlyPaperPlan,hasLiveScoreData} from './stocksScoreDisplay.mjs';

export const indices=activeStockMarkets;
export const sessionDay=ms=>new Date(ms+19800000).toISOString().slice(0,10);
const minute=ms=>Math.floor((ms+19800000)/60000)%1440;
const sides=['ce','pe'];

// Keep the original technical levels when available. This fixed scenario is
// exclusive to early paper buys, never to the confirmed strategy.
export function buyPlan(d,k,live,now){
  const plan=earlyPaperPlan(d,k,live,now);
  if(!indices.includes(d.symbol)||!plan?.pending||!(plan.entry>0))return plan;
  const {entry,ltp}=plan;
  const tick=n=>Math.round(n*20)/20;
  const step=Math.max(0.05,tick(entry*0.10));
  const stop=tick(entry-step),target1=tick(entry+step),target2=tick(entry+2*step);
  if(!(stop>0&&stop<entry&&entry<target1&&target1<target2))return plan;
  return {entry,ltp,stop,target1,target2,source:'Paper fallback · 10% risk, 1R / 2R (tick rounded)'};
}

function momentumPreview(data,side,clock){
 const leg=data.atmQuote[side],signal=data.signal;
 if(signal?.side===side.toUpperCase()&&signal.key===leg.key&&signal.strike===data.atmQuote.strike&&
    signal.stop>0&&signal.stop<signal.entry&&signal.entry<signal.target1&&signal.target1<signal.target)
   return {ltp:leg.quoteLtp,entry:signal.entry,stop:signal.stop,target1:signal.target1,target2:signal.target,source:'Confirmed paper setup'};
 const order=momentumOrder(leg,clock);
 if(!order)return {ltp:leg.quoteLtp,pending:'Waiting for a valid bid and ask'};
 // Keep the existing momentum target as T2 and mark one risk unit as T1.
 const target1=Math.round((2*order.entry-order.stop)*20)/20;
 if(!(order.entry<target1&&target1<order.target))return {ltp:leg.quoteLtp,pending:'Waiting for valid levels'};
 return {ltp:leg.quoteLtp,entry:order.entry,stop:order.stop,target1,target2:order.target,
   source:'Momentum · 1R / 1.5R'};
}

export function momentumSide(d,now){
  const watch=d?.earlyWatch;
  if(!watch||!['CE','PE'].includes(watch.side)||minute(now)>=910||
     !(d.expiry>sessionDay(now))||watch.strike!==d.atmQuote?.strike)return null;
  return watch.side.toLowerCase();
}

function scoresReady(w){
  return w?.availablePoints>0&&sides.every(k=>Number.isFinite(w.scores?.[k])&&w.scores[k]>=0&&w.scores[k]<=100);
}

// Both the card and the scanner use this choice. A score plan takes priority
// when both signals fire together. A pending quote never bypasses its gate.
export function cardPlan(d,k,now){
  if(!indices.includes(d?.symbol)||!hasLiveScoreData(d,now))return null;
  const momentum=momentumSide(d,now)===k;
  const plan=scoresReady(d.weighted)?buyPlan(d,k,true,now):null;
  if(plan)return {...plan,trigger:momentum?'Both':'Early Entry'};
  if(!momentum)return null;
  return {...momentumPreview(d,k,now),trigger:'Early Momentum'};
}

export function entries(d,now){
  if(!indices.includes(d.symbol)||!hasLiveScoreData(d,now)||
     (!scoresReady(d.weighted)&&!momentumSide(d,now)))return null;
  return sides.flatMap(k=>{
    const p=cardPlan(d,k,now),leg=d.atmQuote[k];
    if(!leg?.key||!p||p.pending||![p.entry,p.stop,p.target1,p.target2].every(Number.isFinite)||
       !(p.stop>0&&p.stop<p.entry&&p.entry<p.target1&&p.target1<p.target2))return [];
    return [{key:leg.key,side:k.toUpperCase(),strike:d.atmQuote.strike,expiry:d.expiry,
      score:d.weighted?.scores?.[k]??null,trigger:p.trigger,source:p.source,entry:p.entry,stop:p.stop,t1:p.target1,t2:p.target2,
      opened:now,quote:leg.quoteTime}];
  });
}

// One buy, two independent exit benchmarks. Never infer touches from candles or LTP.
export function observe(r,q,now){
  const at=q?.quoteTime,bid=q?.bid,p=r.plan;
  if(r.status!=='OPEN'||q?.key!==p.key||!Number.isFinite(at)||!Number.isFinite(bid)||
    !(bid>0&&q.ask>=bid)||at<=Math.max(p.opened,Number(r.last_ms))||
    at>now+10000||now-at>=120000||sessionDay(at)!==sessionDay(p.opened)||minute(at)>=930)return null;
  const hit=Number(r.hit_ms)|| (bid>=p.t1?at:null);
  const status=bid>=p.t2?'T2':bid<=p.stop?'SL':minute(at)>=925?'EOD':'OPEN';
  return {at,bid,hit,status,gap:at-Number(r.last_ms)>180000};
}

export function summarize(rows){
  const closed=rows.filter(r=>['T2','SL','EOD'].includes(r.status));
  // T1 is settled on the first observed hit, independently of the final exit.
  const hit=r=>Boolean(r.hit_ms)||r.status==='T2';
  const wins=rows.filter(hit).length;
  const miss=closed.filter(r=>!hit(r)).length;
  const decided=wins+miss;
  const pending=rows.filter(r=>r.status==='OPEN'&&!hit(r)).length;
  const t2=closed.filter(r=>r.status==='T2').length;
  const rate=(n,d)=>d?Number((100*n/d).toFixed(2))+'%':'—';
  return {total:rows.length,closed:closed.length,wins,t2,miss,decided,pending,
    t1AllRate:rate(wins,rows.length),t1Rate:rate(wins,decided),
    t2Rate:rate(t2,closed.length),open:rows.filter(r=>r.status==='OPEN').length,
    unknown:rows.filter(r=>r.status==='UNVERIFIED').length,
    stopped:closed.filter(r=>r.status==='SL').length,
    timed:closed.filter(r=>r.status==='EOD').length};
}

// The first recommendation owns the targets. Add equal paper lots only on
// later, distinct, eligible asks for that exact option before the first exit.
export function averagedPlan(row,next){
  const p=row.plan;
  if(!next||row.status!=='OPEN'||row.hit_ms||p.key!==next.key||
     p.side!==next.side||p.expiry!==next.expiry||p.strike!==next.strike||
     !Number.isFinite(next.quote)||next.quote<=p.opened||
     !Number.isFinite(next.entry)||next.entry<=p.stop||next.entry>=p.t1)return null;
  const fills=p.fills??[{price:p.entry,at:p.opened,quote:p.quote}];
  if(fills.length>=3||next.quote<=fills.at(-1).quote||
     fills.some(f=>f.price===next.entry))return null;
  const updated=[...fills,{price:next.entry,at:next.opened,quote:next.quote}];
  const totalPaise=updated.reduce((sum,f)=>sum+Math.round(f.price*100),0);
  return {...p,entry:totalPaise/(100*updated.length),fills:updated};
}
