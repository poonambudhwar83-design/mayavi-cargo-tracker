import {neon} from '@neondatabase/serverless';
import {readSession} from '../../../lib/mayaviAuth.js';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const json=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store'}});
async function db(request){
 const session=readSession(request);
 if(session?.role!=='admin')return null;
 const url=process.env.DATABASE_URL||process.env.POSTGRES_URL||process.env.NEON_DATABASE_URL||process.env.DATABASE_URL_UNPOOLED;
 if(!url)throw Error('Database unavailable');
 const sql=neon(url);
 await sql`CREATE TABLE IF NOT EXISTS mayavi_actual_groww_daily (owner text NOT NULL, entry_date date NOT NULL, opening numeric(14,2) NOT NULL, deposit numeric(14,2) NOT NULL DEFAULT 0, withdrawal numeric(14,2) NOT NULL DEFAULT 0, closing numeric(14,2), remarks text NOT NULL DEFAULT '', PRIMARY KEY(owner,entry_date))`;
 return {sql,owner:session.username};
}
async function list({sql,owner}){
 return await sql`SELECT entry_date::text AS date, opening::text, deposit::text, withdrawal::text, closing::text, remarks FROM mayavi_actual_groww_daily WHERE owner=${owner} ORDER BY entry_date ASC`;
}
export async function GET(request){
 try{const ctx=await db(request);if(!ctx)return json({ok:false,error:'Admin access required'},403);return json({ok:true,rows:await list(ctx)});}catch{return json({ok:false,error:'Ledger unavailable'},500);}
}
const money=(v,optional=false)=>{
 if(v==null||String(v).trim()===''){if(optional)return null;throw Error('Enter opening balance (zero is allowed)');}
 if(typeof v!=='string'&&typeof v!=='number')throw Error('Invalid amount');
 let raw=String(v).trim();
 if(!/^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(raw))throw Error('Enter a non-negative amount with up to two decimal places');
 if(raw.startsWith('.'))raw='0'+raw;
 let [whole,fraction='']=raw.split('.');
 whole=whole.replace(/^0+(?=\d)/,'');
 if(whole.length>11)throw Error('Amount exceeds the allowed balance limit');
 return whole+'.'+fraction.padEnd(2,'0');
};
export async function POST(request){
 try{
 const ctx=await db(request);if(!ctx)return json({ok:false,error:'Admin access required'},403);
 if(!request.headers.get('content-type')?.includes('application/json'))return json({ok:false,error:'JSON required'},415);
 let date,opening,deposit,withdrawal,closing,remarks;
 try{
 const b=await request.json();date=String(b.date||'');
 const d=new Date(date+'T00:00:00Z');
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==date||date<'2000-01-01'||date>new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'}))throw Error('Choose a valid date not in the future');
 opening=money(b.opening);deposit=money(b.deposit??0);withdrawal=money(b.withdrawal??0);closing=money(b.closing,true);remarks=String(b.remarks||'').trim().slice(0,1000);
 }catch(e){return json({ok:false,error:e.message},400);}
 const {sql,owner}=ctx;
 await sql`INSERT INTO mayavi_actual_groww_daily(owner,entry_date,opening,deposit,withdrawal,closing,remarks) VALUES(${owner},${date},${opening},${deposit},${withdrawal},${closing},${remarks}) ON CONFLICT(owner,entry_date) DO UPDATE SET opening=EXCLUDED.opening,deposit=EXCLUDED.deposit,withdrawal=EXCLUDED.withdrawal,closing=EXCLUDED.closing,remarks=EXCLUDED.remarks`;
 return json({ok:true,rows:await list(ctx)});
 }catch{return json({ok:false,error:'Could not save ledger entry'},500);}
}
