import {neon} from '@neondatabase/serverless';
import {readSession} from '../../../lib/mayaviAuth.js';
import {accessToken,invalidateToken} from '../../../lib/personalGrowwAuth.js';
import {market,candles,liveCandle} from '../../../lib/niftyAnalysis.mjs';

export const dynamic='force-dynamic';
export const maxDuration=60;
const json=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store'}});

async function groww(start_time,end_time,candle_interval) {
  const url=new URL('https://api.groww.in/v1/historical/candles');
  url.search=new URLSearchParams({exchange:'NSE',segment:'CASH',groww_symbol:'NSE-NIFTY',
    start_time,end_time,candle_interval});
  const token=await accessToken();
  const res=await fetch(url,{headers:{Authorization:'Bearer '+token,Accept:'application/json',
    'X-API-VERSION':'1.0'},cache:'no-store',signal:AbortSignal.timeout(12000)});
  if (res.status===401) await invalidateToken(token);
  if (!res.ok) throw Error('HTTP '+res.status);
  const data=await res.json();
  if (data.status!=='SUCCESS' || !Array.isArray(data.payload?.candles)) throw Error('No candles');
  return data.payload.candles;
}

function warning(err) {
  if (/401|403|approval|authenticat|token/i.test(err.message)) return 'Groww authentication unavailable. Check the existing API approval.';
  if (/429|rate limit/i.test(err.message)) return 'Groww rate limit reached. Refresh will retry.';
  return 'Groww candles missing or invalid. Check the last successful refresh.';
}

async function snapshot(sql) {
  const now=Date.now(), clock=market(new Date(now));
  await sql`CREATE TABLE IF NOT EXISTS mayavi_nifty_daily (
    id int PRIMARY KEY, history jsonb, refreshed bigint, attempted bigint, notice text)`;
  let [cache]=await sql`SELECT * FROM mayavi_nifty_daily WHERE id=1`;
  const previous=cache?.refreshed && market(new Date(Number(cache.refreshed)));
  const stale=!previous || previous.date!==clock.date || previous.closed!==clock.closed;
  const pending=clock.closed && cache?.history?.[0]?.date!==clock.date;
  const retry=now-Number(cache?.attempted||0);
  // Recheck for late official candles and closing corrections. Never promote intraday bars.
  if ((stale || pending || (clock.closed && previous.time<'16:00:00' && clock.time>='16:00:00'))
      && retry>=(pending && !stale ? 300000 : 60000)) {
    const claim=await sql`INSERT INTO mayavi_nifty_daily(id,attempted) VALUES(1,${now})
      ON CONFLICT(id) DO UPDATE SET attempted=excluded.attempted
      WHERE mayavi_nifty_daily.attempted <= ${now-60000} RETURNING id`;
    if (claim.length) {
      try {
        const start=market(new Date(now-35*86400000)).date;
        const raw=await groww(start+' 00:00:00',clock.date+' '+clock.time,'1day');
        const history=candles(raw,clock).slice(0,10);
        if (history.length!==10 || history[0].date<cache?.history?.[0]?.date) throw Error('Incomplete');
        [cache]=await sql`UPDATE mayavi_nifty_daily SET history=${JSON.stringify(history)}::jsonb,
          refreshed=${now},notice=null WHERE id=1 RETURNING *`;
        const matched=history.filter((r,i)=>['date','open','high','low','close'].every(k=>r[k]===cache.history[i][k])).length;
        console.info('NIFTY Groww CASH daily verified',matched,history[0].date,history[9].date);
      } catch(err) {
        const notice=warning(err);
        console.warn('NIFTY daily refresh',notice,/^HTTP \d+$/.test(err.message)?err.message:'');
        [cache]=await sql`UPDATE mayavi_nifty_daily SET notice=${notice} WHERE id=1 RETURNING *`;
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
      const raw=await groww(clock.date+' 09:15:00',clock.date+' '+clock.time,'1minute');
      live=liveCandle(raw,clock,now);
      if (live) refreshed=now;
      else notices.push('No complete, current session from Groww. The market may be closed.');
    } catch(err) { notices.push(warning(err)); }
  }
  return {history,live,refreshed,notice:notices.filter(Boolean).join(' ')};
}

let recent;
export async function GET(request) {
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
    if (recent?.minute!==minute) recent={minute,result:snapshot(sql)};
    const result=await recent.result;
    return json(cron?{sessions:result.history.length,latest:result.history[0]?.date,notice:result.notice}:result);
  } catch {
    return json({error:'NIFTY analysis temporarily unavailable.'},503);
  }
}
