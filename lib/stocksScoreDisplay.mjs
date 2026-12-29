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
  const today=ist.toISOString().slice(0,10);
  if (ist.getUTCHours()*60+ist.getUTCMinutes()>=910||data.expiry<today)
    return {...result,pending:'Outside entry window'};
  result.watchOnly=data.expiry===today;
  const entry=leg.ask;
  if (!(Number.isFinite(entry)&&leg.bid>0&&entry>=leg.bid&&(entry-leg.bid)/entry<=0.02&&leg.volume>0))
    return {...result,pending:'Awaiting liquid quote'};

  // Both CE and PE are long premiums. Estimate the loss to the nearest
  // adverse index band using absolute delta, then round risk up to a tick.
  const {bbLower,bbMid,bbUpper,atr}=data.metrics||{};
  const delta=Math.abs(leg.delta), spot=data.spot;
  const validDelta=delta>0&&delta<=1;
  const bands=[bbLower,bbMid,bbUpper,spot].every(Number.isFinite)&&
    bbLower>0&&bbLower<bbMid&&bbMid<bbUpper&&spot>0;
  const levels=(loss,source,band)=>{
    if (!Number.isFinite(loss)||loss<0.10) return null;
    const cents=Math.round(entry*100), risk=5*Math.ceil(loss*20-1e-8);
    if (risk>=cents||cents-risk>=Math.round(leg.bid*100)) return null;
    return {...result,entry,risk:risk/100,stop:(cents-risk)/100,
      target1:(cents+risk)/100,target2:(cents+2*risk)/100,source,band};
  };
  if (bands&&validDelta) {
    const call=side==='ce';
    const useMid=call?spot>bbMid:spot<bbMid;
    const band=useMid?bbMid:call?bbLower:bbUpper;
    const loss=(call?spot-band:band-spot)*delta;
    const label=useMid?'mid':call?'lower':'upper';
    const estimate=levels(loss,'BB (20, 2) · 5m '+label+' · Δ estimate',band);
    if (estimate) return estimate;
    return {...result,pending:'Waiting for a valid Bollinger stop'};
  }
  if (result.watchOnly) return {...result,pending:'Awaiting bands / delta'};
  const plan=data.conditionalPlan;
  if (plan?.side===side.toUpperCase()&&plan.strike===contract.strike&&plan.expiry===data.expiry&&
      plan.referencePrice===entry&&plan.stop>0&&plan.stop<entry) {
    const technical=levels(entry-plan.stop,'Fallback · technical stop');
    if (technical) return technical;
  }
  return (validDelta&&levels(atr*delta,'Fallback · ATR × |Δ|'))||
    {...result,entry,pending:'SL & targets awaiting valid risk data'};
}
