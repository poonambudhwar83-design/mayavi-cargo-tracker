const marketTime=new Intl.DateTimeFormat('en-GB',{
  timeZone:'Asia/Kolkata',weekday:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'
});

function recent(clock, timestamp, limit) {
  const age=clock-timestamp;
  return age>=-10_000&&age<limit;
}

export function hasLiveScoreData(data, clock) {
  if (!data?.inHours||!data.candleFresh||!data.dataCheck?.indexAligned||
      data.quoteFeed?.status!=='LIVE_QUOTES_VERIFIED') return false;
  const {weekday,hour,minute}=Object.fromEntries(marketTime.formatToParts(clock).map(part=>[part.type,part.value]));
  const minutes=Number(hour)*60+Number(minute);
  if (weekday==='Sat'||weekday==='Sun'||!(minutes>=555&&minutes<930)) return false;
  return recent(clock,Date.parse(data.asOf),90_000)&&
    recent(clock,Date.parse(data.quoteFeed.receivedAt),90_000)&&
    recent(clock,Date.parse(data.scoreCandleClosedAt),420_000)&&
    [data.atmQuote?.ce,data.atmQuote?.pe].every(leg=>recent(clock,leg?.quoteTime,120_000))&&
    (!data.dataCheck.exchangeTimestamp||recent(clock,Date.parse(data.dataCheck.exchangeTimestamp),120_000));
}

// Display only. Keep confirmed signals and ledger entries independent of this threshold.
export function earlyPaperPlan(data, side, live, clock) {
  const score=data?.weighted?.scores?.[side];
  const watch=data?.expectedWatch, contract=watch?.base?.[side], leg=data?.atmQuote?.[side];
  if (!live||!(score>37&&score<=100)||watch?.historical||!contract?.key||
      contract.key!==leg?.key||contract.strike!==data.atmQuote.strike||
      !data.expiry||watch.expiry!==data.expiry||data.signal?.side===side.toUpperCase()) return null;

  const result={ltp:leg.quoteLtp};
  const ist=new Date(clock+19800000);
  if (ist.getUTCHours()*60+ist.getUTCMinutes()>=910||data.expiry<=ist.toISOString().slice(0,10))
    return {...result,pending:'Outside entry window'};
  const entry=leg.ask;
  if (!(leg.bid>0&&entry>=leg.bid&&(entry-leg.bid)/entry<=0.02&&leg.volume>0))
    return {...result,pending:'Awaiting liquid quote'};

  const plan=data.conditionalPlan;
  if (plan?.side===side.toUpperCase()&&plan.strike===contract.strike&&plan.expiry===data.expiry&&
      plan.referencePrice===entry&&plan.stop>0&&plan.stop<entry&&entry<plan.target1&&plan.target1<plan.target2)
    return {...result,entry,stop:plan.stop,target1:plan.target1,target2:plan.target2,source:'Technical levels'};

  const delta=Math.abs(leg.delta), step=data.metrics?.atr*delta;
  if (!(delta>0&&delta<=1&&step>=0.10&&step<entry))
    return {...result,entry,pending:'SL & targets awaiting valid ATR / delta'};
  const tick=value=>Math.floor((value+1e-8)*20)/20;
  if (tick(entry-step)<=0) return {...result,entry,pending:'No valid stop'};
  return {...result,entry,stop:tick(entry-step),target1:tick(entry+step),target2:tick(entry+2*step),source:'ATR × |delta| estimate'};
}
