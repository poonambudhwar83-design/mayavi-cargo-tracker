import {neon} from '@neondatabase/serverless';
import {readSession} from '../../../lib/mayaviAuth.js';
import {accessToken,invalidateToken} from '../../../lib/personalGrowwAuth.js';
import {indices,market,candles,liveCandle} from '../../../lib/niftyAnalysis.mjs';

import {firstDay,sensexHistory} from '../../../lib/sensexHistory.mjs';
import {archiveRows,missingReports,parseReport,reportUrl} from '../../../lib/niftyArchive.mjs';

export const dynamic='force-dynamic';
export const maxDuration=120;
const json=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store'}});

async function groww(symbol,start_time,end_time,candle_interval,exchange='NSE') {
  const url=new URL('https://api.groww.in/v1/historical/candles');
  url.search=new URLSearchParams({exchange,segment:'CASH',groww_symbol:symbol,
    start_time,end_time,candle_interval});
  const token=await accessToken();
  const res=await fetch(url,{headers:{Authorization:'Bearer '+token,Accept:'application/json',
    'X-API-VERSION':'1.0'},cache:'no-store',signal:AbortSignal.timeout(12000)});
  if (res.status===401) await invalidateToken(token);
  if (!res.ok) throw Error('HTTP '+res.status);
  const data=await res.json();
  if (data.status!=='SUCCESS' || !Array.isArray(data.payload?.candles)) throw Error('No candles');
  return data.payload.candles.map(row=>/^\d{10,13}$/.test(String(row[0]))?[Number(row[0]),...row.slice(1)]:row);
}

function warning(err) {
  if (/401|403|approval|authenticat|token/i.test(err.message)) return 'Groww authentication unavailable. Check the existing API approval.';
  if (/429|rate limit/i.test(err.message)) return 'Groww rate limit reached. Refresh will retry.';
  return 'Groww candles missing or invalid. Check the last successful refresh.';
}

// Keep the legacy Groww cache intact. Each final NSE session has its own permanent row.
async function niftySnapshot(sql) {
  const now=Date.now(),clock=market(new Date(now));
  await sql`CREATE TABLE IF NOT EXISTS mayavi_nifty_reports (
    session_day text PRIMARY KEY, candle jsonb, attempted bigint NOT NULL)`;
  const stored=await sql`SELECT * FROM mayavi_nifty_reports`;
  const saved=stored.map(r=>r.candle).filter(Boolean);
  const attempts=new Map(stored.map(r=>[r.session_day,Number(r.attempted)]));
  const notices=[];
  const missing=missingReports(clock,saved);
  const pending=missing.filter(date=>now-(attempts.get(date)||0) >
    (date===clock.date?300000:86400000));
  // Bound recovery work after outages. Retry unpublished reports without replacing good rows.
  await Promise.all(pending.slice(0,4).map(async date=>{
    const claim=await sql`INSERT INTO mayavi_nifty_reports(session_day,attempted) VALUES (${date},${now})
      ON CONFLICT(session_day) DO UPDATE SET attempted=excluded.attempted
      WHERE mayavi_nifty_reports.candle IS NULL AND mayavi_nifty_reports.attempted<=${now-300000}
      RETURNING session_day`;
    if(!claim.length) return;
    try {
      const res=await fetch(reportUrl(date),{cache:'no-store',signal:AbortSignal.timeout(9000)});
      if(!res.ok) throw Error('Report unavailable');
      const row=parseReport(date,await res.text());
      await sql`UPDATE mayavi_nifty_reports SET candle=${JSON.stringify(row)}::jsonb
        WHERE session_day=${date} AND candle IS NULL`;
      saved.push(row);
    } catch { console.warn('NSE index report pending',date); }
  }));
  const history=archiveRows(saved);
  const unresolved=missingReports(clock,saved);
  if(unresolved.length) notices.push('No NSE report for '+unresolved.slice(0,5).join(', ')+
    (unresolved.length>5?' and more':'')+'. These may be holidays or pending reports.');
  let live=null;
  if(clock.live) {
    try {
      const raw=await groww(indices.NIFTY.symbol,clock.date+' 09:15:00',clock.date+' '+clock.time,'1minute');
      live=liveCandle(raw,clock,now);
      if(live) live.previousClose=unresolved.some(d=>d>history[0].date)?null:history[0].close;
      else notices.push('Waiting for a continuous Groww session from 09:15 IST.');
    } catch(err) { notices.push(warning(err)); }
  }
  return {history,live,refreshed:now,notice:notices.join(' ')};
}

async function sensexSnapshot(sql){
  const now=Date.now(),clock=market(new Date(now)),notices=[];
  await sql`CREATE TABLE IF NOT EXISTS mayavi_sensex_archive(day text PRIMARY KEY, candle jsonb NOT NULL)`;
  const existing=await sql`SELECT candle FROM mayavi_sensex_archive ORDER BY day DESC`;
  const saved=new Map(existing.map(({candle})=>[candle.date,candle]));
  const read=(start,end,interval)=>groww('BSE-SENSEX',start,end,interval,'BSE');
  const latest=existing[0]?.candle.date;
  const due=clock.closed?clock.date:market(new Date(Date.parse(clock.date)-86400000)).date;
  if(!latest||latest<due||existing.length<13||clock.closed){
    try{
      const end=clock.date+' '+clock.time;
      const daily=candles(await read('2026-12-11 00:00:00',end,'1day'),clock);
      const todo=daily.filter(r=>r.date>=firstDay&&(!saved.has(r.date)||r.date===clock.date));
      // Request bounded windows, including the first reference close in daily only.
      let pending=todo;
      for(let count=0;count<4&&pending.length;count++){
        const last=pending[0].date;
        const from=new Date(Date.parse(last)-6*86400000).toISOString().slice(0,10);
        const raw=await read(from+' 09:15:00',last+' 15:30:00','5minute');
        const rows=sensexHistory(raw,daily,clock);
        for(const row of rows){
          await sql`INSERT INTO mayavi_sensex_archive(day,candle) VALUES(${row.date},${JSON.stringify(row)}::jsonb)
            ON CONFLICT(day) DO UPDATE SET candle=excluded.candle`;
          saved.set(row.date,row);
        }
        pending=pending.filter(r=>r.date<from);
      }
      const missing=todo.filter(r=>!saved.has(r.date));
      if(missing.length)notices.push('Incomplete BSE sessions pending: '+missing.map(r=>r.date).join(', '));
      if(!daily.length||clock.closed&&!saved.has(clock.date))notices.push('No final BSE report yet. Check for holidays.');
    }catch(err){notices.push(warning(err));}
  }
  let live=null;
  const history=[...saved.values()].sort((a,b)=>b.date.localeCompare(a.date));
  if(clock.live){
    try{
      live=liveCandle(await read(clock.date+' 09:15:00',clock.date+' '+clock.time,'1minute'),clock,Date.now());
      if(live)live.previousClose=notices.length?null:history[0]?.close??null;
      else notices.push('Waiting for a complete 09:15 BSE session.');
    }catch(err){notices.push(warning(err));}
  }
  return {history,live,refreshed:now,notice:notices.join(' ')};
}

async function snapshot(sql,{id,symbol,sessions}) {
  const now=Date.now(), clock=market(new Date(now));
  await sql`CREATE TABLE IF NOT EXISTS mayavi_nifty_daily (
    id int PRIMARY KEY, history jsonb, refreshed bigint, attempted bigint, notice text)`;
  let [cache]=await sql`SELECT * FROM mayavi_nifty_daily WHERE id=${id}`;
  const previous=cache?.refreshed && market(new Date(Number(cache.refreshed)));
  const stale=!previous || previous.date!==clock.date || previous.closed!==clock.closed;
  const pending=clock.closed && cache?.history?.[0]?.date!==clock.date;
  const retry=now-Number(cache?.attempted||0);
  // Recheck for late official candles and closing corrections. Never promote intraday bars.
  if ((stale || pending || (clock.closed && previous.time<'16:00:00' && clock.time>='16:00:00'))
      && retry>=(pending && !stale ? 300000 : 60000)) {
    const claim=await sql`INSERT INTO mayavi_nifty_daily(id,attempted) VALUES(${id},${now})
      ON CONFLICT(id) DO UPDATE SET attempted=excluded.attempted
      WHERE mayavi_nifty_daily.attempted <= ${now-60000} RETURNING id`;
    if (claim.length) {
      try {
        const start=market(new Date(now-35*86400000)).date;
        const raw=await groww(symbol,start+' 00:00:00',clock.date+' '+clock.time,'1day');
        const history=candles(raw,clock).slice(0,sessions);
        if (history.length!==sessions || history[0].date<cache?.history?.[0]?.date) throw Error('Incomplete');
        [cache]=await sql`UPDATE mayavi_nifty_daily SET history=${JSON.stringify(history)}::jsonb,
          refreshed=${now},notice=null WHERE id=${id} RETURNING *`;
        const matched=history.filter((r,i)=>['date','open','high','low','close'].every(k=>r[k]===cache.history[i][k])).length;
        console.info(symbol,'Groww CASH daily verified',matched,history[0].date,history[sessions-1].date);
      } catch(err) {
        const notice=warning(err);
        console.warn(symbol,'daily refresh',notice,/^HTTP \d+$/.test(err.message)?err.message:'');
        [cache]=await sql`UPDATE mayavi_nifty_daily SET notice=${notice} WHERE id=${id} RETURNING *`;
      }
    }
  }
  const history=cache?.history||[];
  let live=null, refreshed=Number(cache?.refreshed)||null;
  const notices=[cache?.notice];
  if (clock.closed && history[0]?.date!==clock.date)
    notices.push('No final candle for today yet. The exchange may be closed for a holiday.');
  if (clock.live) {
    try {
      const raw=await groww(symbol,clock.date+' 09:15:00',clock.date+' '+clock.time,'1minute');
      live=liveCandle(raw,clock,now);
      if (live) refreshed=now;
      else notices.push('No complete, current session from Groww. The market may be closed.');
    } catch(err) { notices.push(warning(err)); }
  }
  return {history,live,refreshed,notice:notices.filter(Boolean).join(' ')};
}

const recent=new Map();
export async function GET(request) {
  const index=new URL(request.url).searchParams.get('index')??'NIFTY';
  if(index!=='NIFTY' && index!=='BANKNIFTY' && index!=='SENSEX') return json({error:'Invalid index.'},400);
  const cron=process.env.CRON_SECRET && request.headers.get('authorization')==='Bearer '+process.env.CRON_SECRET;
  const session=cron?null:readSession(request);
  if (!cron && session?.role!=='admin') return json({error:'Admin access required.'},403);
  try {
    const sql=neon(process.env.DATABASE_URL||process.env.POSTGRES_URL||process.env.NEON_DATABASE_URL||process.env.DATABASE_URL_UNPOOLED);
    if (!cron) {
      const [u]=await sql`SELECT role,session_version,is_active FROM mayavi_users WHERE lower(username)=${session.username} LIMIT 1`;
      if (!u?.is_active || u.role!=='admin' || Number(u.session_version)!==Number(session.sessionVersion||0))
        return json({error:'Admin access required.'},403);
    }
    const minute=Math.floor(Date.now()/60000);
    if (recent.get(index)?.minute!==minute)
      recent.set(index,{minute,result:index==='SENSEX'?sensexSnapshot(sql):index==='NIFTY'?niftySnapshot(sql):snapshot(sql,indices[index])});
    const result=await recent.get(index).result;
    return json(cron?{sessions:result.history.length,latest:result.history[0]?.date,notice:result.notice}:result);
  } catch {
    return json({error:indices[index].title+' analysis temporarily unavailable.'},503);
  }
}
