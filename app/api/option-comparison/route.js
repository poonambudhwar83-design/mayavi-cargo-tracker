import {neon} from '@neondatabase/serverless';
import {readSession} from '../../../lib/mayaviAuth.js';
import {accessToken,invalidateToken} from '../../../lib/personalGrowwAuth.js';
import {market} from '../../../lib/niftyAnalysis.mjs';
import {setup,contracts,settle} from '../../../lib/optionComparison.mjs';

export const dynamic='force-dynamic';
export const maxDuration=120;
const json=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store'}});

async function simulate(date){
  const token=await accessToken();
  async function bars(groww_symbol,segment){
    const url=new URL('https://api.groww.in/v1/historical/candles');
    url.search=new URLSearchParams({exchange:'NSE',segment,groww_symbol,candle_interval:'5minute',
      start_time:date+' 09:15:00',end_time:date+' 15:20:00'});
    const res=await fetch(url,{headers:{Authorization:'Bearer '+token,Accept:'application/json','X-API-VERSION':'1.0'},
      cache:'no-store',signal:AbortSignal.timeout(12000)});
    if(res.status===401)await invalidateToken(token);
    if(!res.ok)throw Error('Groww HTTP '+res.status);
    const body=await res.json();
    if(body.status!=='SUCCESS'||!Array.isArray(body.payload?.candles))throw Error('Missing candles');
    return body.payload.candles;
  }
  const signal=setup(await bars('NSE-NIFTY','CASH'),date);
  if(!signal)return {date,skip:true};
  const master=await fetch('https://growwapi-assets.groww.in/instruments/instrument.csv',
    {cache:'no-store',signal:AbortSignal.timeout(15000)});
  if(!master.ok)throw Error('Master unavailable');
  const plan=contracts(await master.text(),signal),quotes=[];
  for(const leg of plan.legs){
    quotes.push(await bars(leg.key,'FNO'));
    await new Promise(resolve=>setTimeout(resolve,600));
  }
  return settle(plan,quotes);
}

export async function GET(request){
  const cron=process.env.CRON_SECRET&&request.headers.get('authorization')==='Bearer '+process.env.CRON_SECRET;
  const session=cron?null:readSession(request);
  if(!cron&&session?.role!=='admin')return json({error:'Admin access required'},403);
  try{
    const sql=neon(process.env.DATABASE_URL||process.env.POSTGRES_URL||process.env.NEON_DATABASE_URL||process.env.DATABASE_URL_UNPOOLED);
    if(!cron){
      const [u]=await sql`SELECT role,session_version,is_active FROM mayavi_users WHERE lower(username)=${session.username} LIMIT 1`;
      if(!u?.is_active||u.role!=='admin'||Number(u.session_version)!==Number(session.sessionVersion||0))return json({error:'Admin access required'},403);
    }
    await sql`CREATE TABLE IF NOT EXISTS mayavi_nifty_comparison(day text PRIMARY KEY, result jsonb, attempted bigint NOT NULL)`;
    const {date,time}=market(),weekday=new Date(date).getUTCDay()%6!==0;
    let notice=weekday?'Today’s comparison runs after 3:20 pm IST.':'Weekend · No scheduled session.';
    if(weekday&&time>='15:20:00'){
      const now=Date.now();
      const claimed=await sql`INSERT INTO mayavi_nifty_comparison(day,attempted) VALUES(${date},${now})
        ON CONFLICT(day) DO UPDATE SET attempted=excluded.attempted
        WHERE mayavi_nifty_comparison.result IS NULL AND mayavi_nifty_comparison.attempted<${now-180000} RETURNING day`;
      if(claimed.length){
        try{
          const row=await simulate(date);
          await sql`UPDATE mayavi_nifty_comparison SET result=${JSON.stringify(row)}::jsonb WHERE day=${date} AND result IS NULL`;
        }catch(e){console.warn('Nifty comparison incomplete',date,String(e.message).slice(0,60));}
      }
      notice='Today pending · Check Groww approval or market holiday. Retry after 3 minutes.';
    }
    const records=await sql`SELECT day,result FROM mayavi_nifty_comparison ORDER BY day DESC`;
    if(records[0]?.day===date&&records[0].result)notice=records[0].result.skip?'Flat opening range · No trade today.':'Today’s pair recorded.';
    if(cron)return json({date,notice});
    return json({notice,rows:records.map(r=>r.result||{date:r.day,missing:true})});
  }catch{return json({error:'Comparison unavailable. Please retry.'},503);}
}
