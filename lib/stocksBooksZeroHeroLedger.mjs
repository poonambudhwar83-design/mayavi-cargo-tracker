// Separate Books-confirmed NIFTY expiry paper ledger; no real orders and no modifications to regular entries.
import {lotSize} from './stocksPaperPerformance.js';
let initialized;
export async function initZero(sql){
 if(!initialized)initialized=(async()=>{
 await sql`CREATE TABLE IF NOT EXISTS mayavi_stocks_books_zero_hero_v1 (
 id bigserial PRIMARY KEY, username text NOT NULL, trade_day date NOT NULL, symbol text NOT NULL DEFAULT 'NIFTY',
 expiry date NOT NULL, contract_key text NOT NULL, strike numeric NOT NULL, side text NOT NULL,
 entry numeric NOT NULL, stop numeric NOT NULL, target1 numeric NOT NULL,target2 numeric NOT NULL, lot_size integer NOT NULL,
 opened_at timestamptz NOT NULL, last_observed_at timestamptz, last_price numeric,
 target1_at timestamptz,target2_at timestamptz,status text NOT NULL DEFAULT 'OPEN',exit_price numeric,closed_at timestamptz,
 coverage_gap boolean NOT NULL DEFAULT false, UNIQUE(username,trade_day,symbol)
 )`;
 })().catch(e=>{initialized=null;throw e});return initialized;
}
export async function expireZero(sql,user,today){
 await sql`UPDATE mayavi_stocks_books_zero_hero_v1 SET status='UNVERIFIED',coverage_gap=true,closed_at=now() WHERE username=${user} AND status='OPEN' AND (trade_day<${today}::date OR (trade_day=${today}::date AND now()>=((trade_day::timestamp+interval '15 hours 30 minutes') AT TIME ZONE 'Asia/Kolkata')))`;
}
export async function activeZero(sql,user,today){
 const [r]=await sql`SELECT * FROM mayavi_stocks_books_zero_hero_v1 WHERE username=${user} AND trade_day=${today}::date AND symbol='NIFTY' LIMIT 1`;return r||null;
}
export async function registerZero(sql,user,today,plan){
 const t=Date.parse(plan?.quoteTime||''),now=Date.now();
 if(!plan||plan.booksConfirmation?.decision!=='RESEARCH PASS'||plan.booksConfirmation?.version!=='BOOK_RESEARCH_V3'||!['CE','PE'].includes(plan.side)||!plan.key||!Number.isFinite(t)||now-t>=30000||t>now||!(plan.entry>=3&&plan.entry<=30&&plan.stop>0&&plan.stop<plan.entry&&plan.target1>plan.entry&&plan.target>plan.target1))return false;
 const local=new Date(now+19800000),minute=local.getUTCHours()*60+local.getUTCMinutes();
 if(local.toISOString().slice(0,10)!==today||minute<575||minute>=870)return false;
 const lot=await lotSize('NIFTY',today,plan.key,plan.side,plan.strike);
 if(!Number.isInteger(lot)||lot<=0||Date.now()-t>=30000)return false;
 const rows=await sql`INSERT INTO mayavi_stocks_books_zero_hero_v1(username,trade_day,expiry,contract_key,strike,side,entry,stop,target1,target2,lot_size,opened_at) VALUES(${user},${today}::date,${today}::date,${plan.key},${plan.strike},${plan.side},${plan.entry},${plan.stop},${plan.target1},${plan.target},${lot},now()) ON CONFLICT DO NOTHING RETURNING id`;return rows.length>0;
}
export function zeroObservation(p,leg,now){
 const t=leg?.quoteTime,px=leg?.bid,previous=Date.parse(p.last_observed_at||p.opened_at);
 if(p.status!=='OPEN'||leg?.key!==p.contract_key||!Number.isFinite(t)||t<=previous||t>now||now-t>=30000||!Number.isFinite(px)||px<=0)return null;
 const d=new Date(t+19800000),m=d.getUTCHours()*60+d.getUTCMinutes();
 if(m<555||m>=930)return null;
 const timed=m>=920,stop=px<=Number(p.stop),t1=!timed&&!stop&&px>=Number(p.target1),t2=!timed&&!stop&&px>=Number(p.target2);
 return {at:new Date(t).toISOString(),px,t1,t2,status:timed?'TIME_EXIT':stop?'STOP':t2?'T2':'OPEN',gap:t-previous>180000};
}
export async function observeZero(sql,user,p,leg){
 const o=zeroObservation(p,leg,Date.now());if(!o)return false;
 const rows=await sql`UPDATE mayavi_stocks_books_zero_hero_v1 SET last_observed_at=${o.at}::timestamptz,last_price=${o.px},coverage_gap=coverage_gap OR ${o.gap},target1_at=CASE WHEN ${o.t1} THEN COALESCE(target1_at,${o.at}::timestamptz) ELSE target1_at END,target2_at=CASE WHEN ${o.t2} THEN COALESCE(target2_at,${o.at}::timestamptz) ELSE target2_at END,status=${o.status},exit_price=CASE WHEN ${o.status}<>'OPEN' THEN ${o.px} ELSE NULL END,closed_at=CASE WHEN ${o.status}<>'OPEN' THEN ${o.at}::timestamptz ELSE NULL END WHERE id=${p.id} AND username=${user} AND status='OPEN' AND COALESCE(last_observed_at,opened_at)<${o.at}::timestamptz RETURNING id`;return rows.length>0;
}
export async function zeroReport(sql,user,today){
 return await sql`SELECT id,trade_day::text,expiry::text,symbol,strike,side,entry,stop,target1,target2,lot_size,opened_at,last_observed_at,last_price,target1_at,target2_at,status,exit_price,closed_at,coverage_gap FROM mayavi_stocks_books_zero_hero_v1 WHERE username=${user} AND trade_day>=${today}::date-730 ORDER BY opened_at DESC LIMIT 1000`;
}
