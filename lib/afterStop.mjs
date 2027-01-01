// This observer only writes to its own table. A stopped position stays closed.
let ready;
async function ensure(sql){
  if(!ready)ready=sql`CREATE TABLE IF NOT EXISTS mayavi_early_after_stop (
    trade_id bigint PRIMARY KEY, checked_ms bigint NOT NULL, last_ms bigint,
    hit_ms bigint, peak numeric, gap boolean NOT NULL DEFAULT false)`.catch(e=>{ready=null;throw e});
  await ready;
}
const date=ms=>new Date(ms+19800000).toISOString().slice(0,10);
const minute=ms=>Math.floor((ms+19800000)/60000)%1440;
export function postStopQuote(row,q,now){
  const at=q?.quoteTime;
  if(row.status!=='SL'||row.hit_ms||q?.key!==row.contract||!(row.plan.t1>0)||
     !Number.isFinite(at)||at<=Number(row.last_ms)||at>now+10000||now-at>=120000||
     date(at)!==date(Number(row.last_ms))||minute(at)>=930||
     !Number.isFinite(q.bid)||q.bid<=0||!(q.ask>=q.bid))return null;
  return {at,bid:q.bid,hit:q.bid>=row.plan.t1?at:null};
}

// Consume existing snapshots first. Rotate original contracts through at most
// two spare scanner slots per index, always after monitoring open positions.
export async function monitorStops(sql,day,symbol,quotes,quote){
  if(!symbol||minute(Date.now())>=930)return;
  await ensure(sql);
  const rows=await sql`SELECT b.id,b.status,b.contract,b.plan,b.hit_ms,b.last_ms,s.last_ms AS previous
    FROM mayavi_early_buy b LEFT JOIN mayavi_early_after_stop s ON s.trade_id=b.id
    WHERE b.trade_day=${day} AND b.username='admin' AND b.symbol=${symbol}
      AND b.status='SL' AND b.hit_ms IS NULL AND s.hit_ms IS NULL
    ORDER BY COALESCE(s.checked_ms,0),b.last_ms`;
  let spare=quote?Math.min(2,12-quotes.size):0;
  for(const r of rows){
    if(!quotes.has(r.contract)){
      if(spare<=0)continue;
      spare--;
      try{quotes.set(r.contract,await quote(symbol,r.contract));}
      catch{quotes.set(r.contract,null);}
    }
    const now=Date.now();
    const m=postStopQuote(r,quotes.get(r.contract),now);
    if(!m&&!quote)continue;
    const gap=!!m&&m.at-Number(r.previous||r.last_ms)>180000;
    await sql`INSERT INTO mayavi_early_after_stop AS s(trade_id,checked_ms,last_ms,hit_ms,peak,gap)
      VALUES(${r.id},${now},${m?.at??null},${m?.hit??null},${m?.bid??null},${gap})
      ON CONFLICT(trade_id) DO UPDATE SET checked_ms=GREATEST(s.checked_ms,excluded.checked_ms),
      last_ms=GREATEST(s.last_ms,excluded.last_ms),hit_ms=LEAST(s.hit_ms,excluded.hit_ms),
      peak=GREATEST(s.peak,excluded.peak),gap=s.gap OR excluded.gap`;
  }
}

export async function stopReviews(sql,records){
  const stopped=records.filter(r=>r.status==='SL'&&!r.hit);
  const saved=new Map();
  if(!stopped.length)return saved;
  try{
    await ensure(sql);
    const marks=await sql`SELECT trade_id,hit_ms,last_ms,peak,gap FROM mayavi_early_after_stop
      WHERE trade_id=ANY(${stopped.map(r=>r.id)}::bigint[])`;
    for(const m of marks)if(m.last_ms)saved.set(String(m.trade_id),{
      at:Number(m.hit_ms)||null,last:Number(m.last_ms),peak:Number(m.peak),gap:m.gap});
  }catch{ /* Show only independently recorded evidence when tracking is unavailable. */ }
  // Older sessions can sometimes be verified from the last observed bid of
  // another position on the identical instrument. Never infer a miss.
  const bids=new Map();
  for(const r of records){
    if(!(Number(r.bid)>0)||!r.contract_key)continue;
    const k=r.day+'|'+r.symbol+'|'+r.contract_key;
    if(!bids.has(k))bids.set(k,[]);
    bids.get(k).push(r);
  }
  for(const r of stopped){
    const key=String(r.id);
    for(const other of bids.get(r.day+'|'+r.symbol+'|'+r.contract_key)||[]){
      const at=Number(other.last_ms),bid=Number(other.bid);
      if(at<=Number(r.last_ms)||bid<r.plan.t1||!Number.isFinite(at)||minute(at)>=930||date(at)!==r.day)continue;
      const m=saved.get(key);
      if(!m?.at||m.at>at)saved.set(key,{at,last:at,peak:bid,gap:true});
    }
  }
  try{
    const history=await sql`SELECT trade_id,review FROM mayavi_stop_history
      WHERE trade_id=ANY(${stopped.map(r=>r.id)}::bigint[])`;
    for(const {trade_id,review} of history){
      const key=String(trade_id),bid=saved.get(key);
      if(bid?.at)continue;
      saved.set(key,{...bid,...review,last:review.last||bid?.last,source:review.interval===5?'Groww 5m':'Groww 1m'});
    }
  }catch{ /* The first historical run creates the cache. */ }
  return saved;
}
