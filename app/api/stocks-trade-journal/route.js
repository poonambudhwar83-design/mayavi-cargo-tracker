import {neon} from '@neondatabase/serverless';
import {readSession} from '../../../lib/mayaviAuth.js';
import {randomUUID} from 'node:crypto';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const json=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store'}});
const sizes={NIFTY:65,BANKNIFTY:30,SENSEX:20};
async function db(request){
 const session=readSession(request);if(session?.role!=='admin')return null;
 const url=process.env.DATABASE_URL||process.env.POSTGRES_URL||process.env.NEON_DATABASE_URL||process.env.DATABASE_URL_UNPOOLED;
 if(!url)throw Error('Database unavailable');
 const sql=neon(url);
 await sql`CREATE TABLE IF NOT EXISTS mayavi_personal_trade_journal (owner text NOT NULL,id uuid NOT NULL,trade_date date NOT NULL,market text NOT NULL,expiry date NOT NULL,strike numeric(12,2) NOT NULL,option_type text NOT NULL,side text NOT NULL,lots integer NOT NULL,lot_size integer NOT NULL,entry numeric(12,2) NOT NULL,exit numeric(12,2),close_premium numeric(12,2),remarks text NOT NULL DEFAULT '',PRIMARY KEY(owner,id))`;
 await sql`ALTER TABLE mayavi_personal_trade_journal ADD COLUMN IF NOT EXISTS reported_pl numeric(16,2), ADD COLUMN IF NOT EXISTS deleted boolean NOT NULL DEFAULT false, ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'manual', ADD COLUMN IF NOT EXISTS exact_exit numeric(16,6), ADD COLUMN IF NOT EXISTS avg_entry_time timestamptz, ADD COLUMN IF NOT EXISTS avg_exit_time timestamptz`;
 return {sql,owner:session.username};
}
async function list({sql,owner}){return sql`SELECT id::text,trade_date::text AS date,market,expiry::text,strike::text,option_type,side,lots,lot_size,entry::text,exit::text,close_premium::text,reported_pl::text,source,exact_exit::text,avg_entry_time::text,avg_exit_time::text,remarks FROM mayavi_personal_trade_journal WHERE owner=${owner} AND NOT deleted ORDER BY trade_date DESC,id`;}
export async function GET(request){try{const ctx=await db(request);if(!ctx)return json({ok:false,error:'Admin access required'},403);return json({ok:true,rows:await list(ctx)});}catch{return json({ok:false,error:'Journal unavailable'},500);}}
const dateValue=v=>{const s=String(v||'');const d=new Date(s+'T00:00:00Z');if(!/^\d{4}-\d{2}-\d{2}$/.test(s)||!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==s||s<'2000-01-01')throw Error('Invalid date');return s;};
const amount=(v,optional=false)=>{if(optional&&(v==null||v===''))return null;if(!/^(?:0|[1-9]\d{0,8})(?:\.\d{1,2})?$/.test(String(v)))throw Error('Enter valid non-negative prices with up to two decimals');return String(v);};
export async function POST(request){try{
 const ctx=await db(request);if(!ctx)return json({ok:false,error:'Admin access required'},403);
 if(!request.headers.get('content-type')?.includes('application/json'))return json({ok:false,error:'JSON required'},415);
 let b,id,date,expiry,market,strike,type,side,lots,lotSize,entry,exit,close,remarks,reported;
 try{b=await request.json();id=b.id||randomUUID();if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))throw Error('Invalid ID');
 date=dateValue(b.date);expiry=dateValue(b.expiry);if(date>new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'})||expiry<date)throw Error('Check trade and expiry dates');
 market=b.market;type=b.option_type;side=b.side;lots=Number(b.lots);if(!Object.hasOwn(sizes,market)||!['CE','PE'].includes(type)||!['BUY','SELL'].includes(side)||!Number.isInteger(lots)||lots<1||lots>10000)throw Error('Check index, option, side and number of lots');
 lotSize=sizes[market];if(b.id){const existing=await ctx.sql`SELECT market,lot_size FROM mayavi_personal_trade_journal WHERE owner=${ctx.owner} AND id=${id}`;if(existing[0]?.market===market)lotSize=Number(existing[0].lot_size);}
 strike=amount(b.strike);if(Number(strike)<=0)throw Error('Strike must be positive');exit=amount(b.exit);
 reported=String(b.reported_pl??'');if(!/^-?(?:0|[1-9]\d{0,11})(?:\.\d{1,2})?$/.test(reported))throw Error('Enter gross profit or negative loss, up to two decimals');
 const calculated=Number(exit)-(side==='SELL'?-1:1)*Number(reported)/(lots*lotSize);
 if(!Number.isFinite(calculated)||calculated<0||calculated>=1e10)throw Error('Calculated entry premium is invalid; check profit/loss, side and lots');
 entry=calculated.toFixed(2);close=amount(b.close_premium,true);remarks=String(b.remarks||'').slice(0,1000);
 }catch(e){return json({ok:false,error:e.message},400);}
 const {sql,owner}=ctx;
 await sql`INSERT INTO mayavi_personal_trade_journal(owner,id,trade_date,market,expiry,strike,option_type,side,lots,lot_size,entry,exit,close_premium,remarks,reported_pl) VALUES(${owner},${id},${date},${market},${expiry},${strike},${type},${side},${lots},${lotSize},${entry},${exit},${close},${remarks},${reported}) ON CONFLICT(owner,id) DO UPDATE SET trade_date=EXCLUDED.trade_date,market=EXCLUDED.market,expiry=EXCLUDED.expiry,strike=EXCLUDED.strike,option_type=EXCLUDED.option_type,side=EXCLUDED.side,lots=EXCLUDED.lots,lot_size=CASE WHEN mayavi_personal_trade_journal.market=EXCLUDED.market THEN mayavi_personal_trade_journal.lot_size ELSE EXCLUDED.lot_size END,entry=EXCLUDED.entry,exit=EXCLUDED.exit,close_premium=EXCLUDED.close_premium,remarks=EXCLUDED.remarks,reported_pl=EXCLUDED.reported_pl,exact_exit=NULL,avg_entry_time=CASE WHEN mayavi_personal_trade_journal.trade_date=EXCLUDED.trade_date AND mayavi_personal_trade_journal.market=EXCLUDED.market AND mayavi_personal_trade_journal.expiry=EXCLUDED.expiry AND mayavi_personal_trade_journal.strike=EXCLUDED.strike AND mayavi_personal_trade_journal.option_type=EXCLUDED.option_type AND mayavi_personal_trade_journal.side=EXCLUDED.side AND mayavi_personal_trade_journal.lots=EXCLUDED.lots AND mayavi_personal_trade_journal.entry=EXCLUDED.entry AND mayavi_personal_trade_journal.exit=EXCLUDED.exit THEN mayavi_personal_trade_journal.avg_entry_time ELSE NULL END,avg_exit_time=CASE WHEN mayavi_personal_trade_journal.trade_date=EXCLUDED.trade_date AND mayavi_personal_trade_journal.market=EXCLUDED.market AND mayavi_personal_trade_journal.expiry=EXCLUDED.expiry AND mayavi_personal_trade_journal.strike=EXCLUDED.strike AND mayavi_personal_trade_journal.option_type=EXCLUDED.option_type AND mayavi_personal_trade_journal.side=EXCLUDED.side AND mayavi_personal_trade_journal.lots=EXCLUDED.lots AND mayavi_personal_trade_journal.entry=EXCLUDED.entry AND mayavi_personal_trade_journal.exit=EXCLUDED.exit THEN mayavi_personal_trade_journal.avg_exit_time ELSE NULL END WHERE NOT mayavi_personal_trade_journal.deleted`;
 return json({ok:true,rows:await list(ctx)});
 }catch{return json({ok:false,error:'Could not save trade'},500);}}

export async function DELETE(request){
 try{
 const ctx=await db(request);if(!ctx)return json({ok:false,error:'Admin access required'},403);
 if(!request.headers.get('content-type')?.includes('application/json'))return json({ok:false,error:'JSON required'},415);
 let id;try{const b=await request.json();id=b?.id;if(typeof id!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))throw Error('Invalid ID');}catch{return json({ok:false,error:'Invalid trade ID'},400);}
 const {sql,owner}=ctx;
 const deleted=await sql`UPDATE mayavi_personal_trade_journal SET deleted=true WHERE owner=${owner} AND id=${id} AND NOT deleted RETURNING id`;
 if(!deleted.length)return json({ok:false,error:'Trade not found'},404);
 return json({ok:true,rows:await list(ctx)});
 }catch{return json({ok:false,error:'Could not delete trade'},500);}
}
