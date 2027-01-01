import {monitorStops} from './afterStop.mjs';
import {momentumSide,averagedPlan,entries,observe,sessionDay} from './earlyBuy.mjs';

let setup;
export async function initEarly(sql){
  if(!setup)setup=(async()=>{
    await sql`CREATE TABLE IF NOT EXISTS mayavi_early_buy (
      id bigserial PRIMARY KEY,username text NOT NULL,trade_day date NOT NULL,symbol text NOT NULL,
      contract text NOT NULL,plan jsonb NOT NULL,last_ms bigint NOT NULL,bid numeric,
      hit_ms bigint,status text NOT NULL DEFAULT 'OPEN',gap boolean NOT NULL DEFAULT false,
      active boolean NOT NULL DEFAULT true)`;
    await sql`CREATE UNIQUE INDEX IF NOT EXISTS mayavi_early_active
      ON mayavi_early_buy(username,trade_day,symbol,contract) WHERE active OR status='OPEN'`;
    await sql`CREATE TABLE IF NOT EXISTS mayavi_early_scans (
      username text,trade_day date,symbol text,stamp bigint NOT NULL,verified boolean NOT NULL,
      PRIMARY KEY(username,trade_day,symbol))`;
  })().catch(e=>{setup=null;throw e;});
  await setup;
}
export async function scanEarly(sql,user,d,quotes,now){
  await initEarly(sql);
  const date=sessionDay(now),symbol=d.symbol,plans=entries(d,now);
  const [accepted]=await sql`INSERT INTO mayavi_early_scans(username,trade_day,symbol,stamp,verified)
    VALUES(${user},${date},${symbol},${now},${!!plans})
    ON CONFLICT(username,trade_day,symbol) DO UPDATE SET stamp=excluded.stamp,verified=excluded.verified
    WHERE mayavi_early_scans.stamp<excluded.stamp RETURNING stamp`;
  if(accepted&&plans){
    // A new episode requires the prior position to close and the signal to clear.
    // A stale feed or a temporarily illiquid quote cannot reset the same setup.
    for(const k of ['ce','pe']){
      const score=d.weighted?.scores?.[k];
      if(momentumSide(d,now)===k||!Number.isFinite(score)||
         (score>37&&d.signal?.side!==k.toUpperCase()))continue;
      await sql`UPDATE mayavi_early_buy SET active=false WHERE username=${user} AND trade_day=${date}
        AND symbol=${symbol} AND contract=${d.atmQuote[k].key} AND active AND last_ms<${now}`;
    }
    for(const p of plans){
      await sql`INSERT INTO mayavi_early_buy(username,trade_day,symbol,contract,plan,last_ms)
        VALUES(${user},${date},${symbol},${p.key},${JSON.stringify(p)}::jsonb,${Math.max(now,p.quote)})
        ON CONFLICT DO NOTHING`;
    }
  }
  const rows=await sql`SELECT * FROM mayavi_early_buy WHERE username=${user} AND trade_day=${date}
    AND symbol=${symbol} AND status='OPEN'`;
  await markEarly(sql,rows,quotes,now);
  // Apply stops and targets first. The compare-and-set also protects against
  // a concurrent monitor, a newer quote or another scanner saving the same fill.
  if(accepted&&plans?.length)for(const r of rows){
    const p=plans.find(plan=>plan.key===r.contract);
    const updated=averagedPlan(r,p);
    if(!updated)continue;
    await sql`UPDATE mayavi_early_buy SET plan=${JSON.stringify(updated)}::jsonb,active=true
      WHERE id=${r.id} AND status='OPEN' AND hit_ms IS NULL AND last_ms=${p.quote}
        AND plan=${JSON.stringify(r.plan)}::jsonb`;
  }
  if(user==='admin')try{await monitorStops(sql,date,symbol,quotes);}
  catch{console.warn('after_stop_snapshot_failed');}
  if(!plans?.length)return {};
  const current=await sql`SELECT plan,status,hit_ms FROM mayavi_early_buy WHERE username=${user}
    AND trade_day=${date} AND symbol=${symbol} AND (active OR status='OPEN')
    AND contract IN (${d.atmQuote.ce.key},${d.atmQuote.pe.key})`;
  return Object.fromEntries(current.map(r=>[r.plan.side.toLowerCase(),r]));
}
async function markEarly(sql,rows,quotes,now){
  for(const r of rows){
    const mark=observe(r,quotes.get(r.contract),now);
    if(!mark)continue;
    await sql`UPDATE mayavi_early_buy SET last_ms=${mark.at},bid=${mark.bid},
      hit_ms=COALESCE(hit_ms,${mark.hit}),status=${mark.status},gap=gap OR ${mark.gap}
      WHERE id=${r.id} AND status='OPEN' AND last_ms<${mark.at}`;
  }
}

// Follow original option keys even after ATM and selected expiry move.
export async function monitorEarly(sql,day,quote,symbol=null){
  await initEarly(sql);
  const rows=await sql`SELECT * FROM mayavi_early_buy WHERE trade_day=${day} AND status='OPEN'
    AND (${symbol}::text IS NULL OR symbol=${symbol}) AND last_ms<${Date.now()-15000}
    ORDER BY last_ms LIMIT 60`;
  const quotes=new Map();
  for(const r of rows){
    if(quotes.has(r.contract))continue;
    if(quotes.size>=12)break;
    quotes.set(r.contract,await quote(r.symbol,r.contract));
  }
  await markEarly(sql,rows,quotes,Date.now());
  try{await monitorStops(sql,day,symbol,quotes,quote);}
  catch{console.warn('after_stop_monitor_failed');}
}
export async function earlyReport(sql,user,date,today,closed,symbol=null){
  await initEarly(sql);
  const rows=await sql`SELECT symbol,plan,status,last_ms,hit_ms,bid,gap FROM mayavi_early_buy
    WHERE username=${user} AND trade_day=${date} AND (${symbol}::text IS NULL OR symbol=${symbol}) ORDER BY id DESC`;
  const scans=await sql`SELECT symbol,stamp,verified FROM mayavi_early_scans
    WHERE username=${user} AND trade_day=${date} AND (${symbol}::text IS NULL OR symbol=${symbol})`;
  if(date<today||closed)for(const r of rows)if(r.status==='OPEN')r.status='UNVERIFIED';
  return {rows,scans,date};
}
