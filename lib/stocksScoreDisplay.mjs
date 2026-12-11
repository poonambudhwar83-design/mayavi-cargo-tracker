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
