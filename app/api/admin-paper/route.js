import {stopReviews} from '../../../lib/afterStop.mjs';
import {prepareSignals} from '../../../lib/tradeSignals.mjs';
import {resolveUnits} from '../../../lib/paperUnits.mjs';
import {lotSize} from '../../../lib/stocksPaperPerformance.js';
import {indices} from '../../../lib/t1Analysis.mjs';
import {neon} from '@neondatabase/serverless';
import {readSession} from '../../../lib/mayaviAuth.js';
import {owner} from '../../../lib/personalAccounts.mjs';
import {permitted,validDay,normalize,estimate} from '../../../lib/adminPaper.mjs';

const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}});
const denied=()=>reply({error:'Main Admin access required.'},403);

export async function GET(request){
  const session=readSession(request);
  if(!owner(session))return denied();
  const q=new URL(request.url).searchParams;
  const day=q.get('day'),algo=q.get('view')==='algo';
  const now=new Date(Date.now()+19800000).toISOString();
  const today=now.slice(0,10);
  if(!validDay(day,today))return reply({error:'Choose a valid date through today (IST).'},400);
  try{
    const sql=neon(process.env.DATABASE_URL||process.env.POSTGRES_URL||process.env.NEON_DATABASE_URL||process.env.DATABASE_URL_UNPOOLED);
    const [user]=await sql`SELECT role,branch_scope,is_active,session_version FROM mayavi_users WHERE username=${session.username} LIMIT 1`;
    if(!permitted(session,user))return denied();
    if(q.get('view')==='signals'){
      if(day!==today)return reply({error:'Choose today for paper signals.'},400);
      const records=await sql`SELECT id,trade_day::text AS day,symbol,plan,last_ms,hit_ms AS hit,status,gap,bid
        FROM mayavi_early_buy WHERE username=${session.username}
        AND trade_day BETWEEN ${day}::date - 60 AND ${day}::date`;
      return reply({signals:prepareSignals(records,today),asOf:Date.now()});
    }
    const days=algo?60:29;
    const [regular,early]=await Promise.all([
      !algo?[]:sql`SELECT trade_day::text AS day,symbol,side,strike,expiry::text AS expiry,cohort,strategy_version,contract_key,lot_size,
        opened_at,entry,stop,target1,target2,target1_at AS hit,status,coverage_gap AS gap,exit_price
        FROM mayavi_stocks_paper_performance WHERE username=${session.username} AND symbol<>'ITC'
        AND trade_day BETWEEN ${day}::date - ${days}::integer AND ${day}::date`,
      sql`SELECT id,trade_day::text AS day,symbol,contract AS contract_key,plan,last_ms,hit_ms AS hit,status,gap,bid
        FROM mayavi_early_buy WHERE username=${session.username}
        AND trade_day BETWEEN ${day}::date - ${days}::integer AND ${day}::date`
    ]);
    const reviews=algo?null:await stopReviews(sql,early);
    const data=[...regular,...early].filter(r=>algo||indices.includes(r.symbol)).map(r=>{
      const row=normalize(r,today,now.slice(11,16)>='15:30');
      return {...row,afterStop:reviews?.get(String(r.id)),fills:algo?undefined:r.plan?.fills,hitAt:r.hit?Number(r.hit):null,lastAt:Number(r.last_ms),key:r.contract_key,lot:Number(r.lot_size)||null,lots:r.plan?.fills?.length||1};
    });
    const rows=data.filter(r=>r.day===day).sort((a,b)=>b.opened-a.opened);
    if(algo)for(const row of rows)row.model=estimate(row,data);
    if(!algo)await resolveUnits(sql,session.username,data,lotSize);
    if(algo){
      const history=data.filter(r=>indices.includes(r.symbol)).map(
        ({day,symbol,side,setup,opened,entry,stop,t1,hit,status,exit,gap})=>
          ({day,symbol,side,setup,opened,entry,stop,t1,hit,status,exit,gap})
      );
      return reply({rows,history});
    }
    return reply({rows,register:data});
  }catch{
    return reply({error:'Paper records unavailable. Try refreshing.'},503);
  }
}
