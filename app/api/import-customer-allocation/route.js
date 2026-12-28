import {neon} from '@neondatabase/serverless';
import {readSession} from '../../../lib/mayaviAuth.js';
import {groupedImportRowMonths,monthOptionsForRows} from '../../../lib/importCustomerMonth.js';

export const runtime='nodejs';
export const dynamic='force-dynamic';

const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store'}});
const authorized=request=>readSession(request)?.role==='admin';
function db(){
  const url=process.env.DATABASE_URL||process.env.POSTGRES_URL||process.env.NEON_DATABASE_URL||process.env.DATABASE_URL_UNPOOLED;
  if(!url)throw Error('Mayavi shared database is not configured.');
  return neon(url);
}
async function ensureTable(sql){
  await sql.query("CREATE TABLE IF NOT EXISTS mayavi_import_customer_batches (id UUID PRIMARY KEY, file_name TEXT NOT NULL, sheet_name TEXT NOT NULL DEFAULT '', data_rows JSONB NOT NULL DEFAULT '[]'::jsonb, row_count INTEGER NOT NULL DEFAULT 0, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now())");
}
export async function GET(request){
  if(!authorized(request))return reply({ok:false,error:'Admin login required.'},403);
  try{
    const sql=db();await ensureTable(sql);
    const params=new URL(request.url).searchParams;
      // Existing saved batches are kept intact. Re-index their rows by Flight Date
      // so each month combines customers from every saved import (not upload date).
      const batches=await sql.query("SELECT id::text,file_name,sheet_name,data_rows FROM mayavi_import_customer_batches ORDER BY updated_at DESC LIMIT 250");
      const all=[];
      for(const batch of batches){
        const data=Array.isArray(batch.data_rows)?batch.data_rows:[];
        data.forEach((r,index)=>all.push({...r,id:batch.id+':'+String(r.id??index),_batchId:batch.id,_fileName:batch.file_name,_sheetName:batch.sheet_name}));
      }
      const months=monthOptionsForRows(all);
      const requested=params.get('month')||'';
      const chosen=months.some(m=>m.key===requested)?requested:(months[0]?.key||'');
      const rows=groupedImportRowMonths(all).filter(x=>x.month===chosen).map(x=>x.row);
      return reply({ok:true,month:chosen,months,rows,limitedToMostRecentBatches:batches.length===250});
  }catch(error){return reply({ok:false,error:String(error.message||error).slice(0,300)},500)}
}
