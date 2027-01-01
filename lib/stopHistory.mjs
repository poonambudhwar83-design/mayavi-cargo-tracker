import {indices} from './t1Analysis.mjs';
const minute=60000;
const close=day=>Date.parse(day+'T15:30:00+05:30');
export function instrument(r){
  const {expiry,strike,side}=r.plan;
  if(!indices.includes(r.symbol)||!['CE','PE'].includes(side)||!(Number(strike)>0)||
    !/^\d{4}-\d\d-\d\d$/.test(expiry)||!Number.isFinite(Date.parse(expiry)))return null;
  const d=new Date(expiry);
  const label=expiry.slice(-2)+['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][d.getUTCMonth()]+expiry.slice(2,4);
  const exchange=r.symbol==='SENSEX'?'BSE':'NSE';
  return {exchange,groww_symbol:[exchange,r.symbol,label,Number(strike),side].join('-')};
}

// Groww timestamps denote the beginning of a minute. A high inside
// the stop minute cannot establish that the stop happened first.
export function reviewCandles(r,candles){
  const end=close(r.day),start=Math.floor(Number(r.last_ms)/minute)*minute;
  const target=Number(r.plan.t1);
  if(!(target>0&&start>=end-375*minute&&start<end))return {state:'invalid'};
  const highs=new Map();
  for(const c of candles){
    const t=Date.parse(c[0]);
    if(t>=start&&t<end&&t%minute===0&&Number(c[2])>0)highs.set(t,Number(c[2]));
  }
  let missing=0,last=null;
  for(let t=start;t<end;t+=minute){
    if(!highs.has(t)){missing++;continue;}
    if(t===start)continue;
    last=t;
    if(highs.get(t)>=target)return {state:'hit',at:t,last,peak:highs.get(t),gap:missing>0};
  }
  if(!highs.size)return {state:'empty'};
  if(missing)return {state:'gaps',last,gap:true};
  if(highs.get(start)>=target)return {state:'ambiguous',last};
  return {state:'miss',last:last||start};
}

export async function backfillStops(sql,day,fetchBars){
  if(Date.now()<close(day)+minute)return {state:'pending',remaining:0};
  await sql`CREATE TABLE IF NOT EXISTS mayavi_stop_history (
    trade_id bigint PRIMARY KEY, review jsonb NOT NULL, checked_at timestamptz DEFAULT now())`;
  const trades=await sql`SELECT b.id,b.trade_day::text AS day,b.symbol,b.plan,b.last_ms,h.review,h.checked_at
    FROM mayavi_early_buy b LEFT JOIN mayavi_stop_history h ON h.trade_id=b.id
    WHERE b.username='admin' AND b.trade_day=${day}::date AND b.status='SL' AND b.hit_ms IS NULL
    ORDER BY h.checked_at NULLS FIRST,b.last_ms`;
  const groups=new Map();
  for(const r of trades){
    if(r.review&&(['hit','miss','ambiguous'].includes(r.review.state)||Date.now()-Date.parse(r.checked_at)<900000))continue;
    const key=instrument(r)?.groww_symbol;
    if(!key)continue;
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(r);
  }
  const updates=[];
  let processed=0,failed=false;
  for(const group of groups.values()){
    if(processed===4)break;
    let bars;
    try{
      bars=await fetchBars({...instrument(group[0]),segment:'FNO',start_time:day+' 09:15:00',end_time:day+' 15:30:00',candle_interval:'1minute'});
    }catch{failed=true;break;}
    processed++;
    for(const r of group){
      r.review=reviewCandles(r,bars);
      updates.push({trade_id:r.id,review:r.review});
    }
  }
  if(updates.length)await sql`INSERT INTO mayavi_stop_history AS h(trade_id,review)
    SELECT trade_id,review FROM jsonb_to_recordset(${JSON.stringify(updates)}::jsonb) AS u(trade_id bigint,review jsonb)
    ON CONFLICT(trade_id) DO UPDATE SET review=excluded.review,checked_at=now()
    WHERE h.review->>'state' NOT IN ('hit','miss','ambiguous')`;
  return {state:failed?'provider':groups.size>processed?'checking':'done',remaining:groups.size-processed,
    checked:trades.filter(r=>r.review).length,hits:trades.filter(r=>r.review?.state==='hit').length,
    incomplete:trades.filter(r=>!['hit','miss'].includes(r.review?.state)).length};
}
