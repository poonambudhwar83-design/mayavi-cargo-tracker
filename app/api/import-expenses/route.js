import {neon} from '@neondatabase/serverless';
import {loadExpenseWorkbook} from '../../../lib/expenseWorkbook.mjs';
import JSZip from 'jszip';
import {readSession} from '../../../lib/mayaviAuth.js';
import {physicalImportProfitRows} from '../../../lib/importProfitPhysicalRows.js';
import {readExpenses,planExpenses} from '../../../lib/importExpenses.mjs';

export const runtime='nodejs';
const db=()=>neon(process.env.DATABASE_URL||process.env.POSTGRES_URL||
  process.env.NEON_DATABASE_URL||process.env.DATABASE_URL_UNPOOLED);
const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}});
const denied=()=>reply({error:'Admin authorization required.'},403);

export async function GET(request){
  if(readSession(request)?.role!=='admin')return denied();
  try{
    const sql=db();
    const [store]=await sql`SELECT to_regclass('mayavi_import_expenses') AS name`;
    if(!store.name)return reply({amounts:{}});
    const rows=await sql`SELECT e.amounts FROM mayavi_import_expenses e
      JOIN mayavi_shipments s USING(awb)
      WHERE COALESCE(s.data->>'shipmentType','IMPORT')='IMPORT'`;
    return reply({amounts:Object.assign({},...rows.map(r=>r.amounts))});
  }catch{return reply({error:'Unable to load import expenses.'},503)}
}

export async function POST(request){
  const user=readSession(request);
  if(user?.role!=='admin')return denied();
  if(request.headers.get('x-mayavi-upload')!=='expense')return denied();
  let parsed;
  try{
    const bytes=Buffer.from(await request.arrayBuffer());
    if(!bytes.length||bytes.length>4000000)return reply({error:'Choose an .xlsx file up to 4 MB.'},400);
    const zip=await JSZip.loadAsync(bytes);
    const files=Object.values(zip.files);
    if(!zip.file('xl/workbook.xml')||files.length>1000||
       files.reduce((total,f)=>total+(f._data?.uncompressedSize||0),0)>32000000)
      return reply({error:'Invalid or oversized Excel workbook.'},400);
    const workbook=await loadExpenseWorkbook(bytes,zip);
    parsed=readExpenses(workbook.worksheets);
  }catch(error){return reply({error:error.message||'Cannot read this .xlsx workbook.'},400)}
  try{
    const sql=db();
    const shipments=await sql`SELECT awb,data,version FROM mayavi_shipments
      WHERE COALESCE(data->>'shipmentType','IMPORT')='IMPORT'
      AND awb IN (SELECT jsonb_array_elements_text(${JSON.stringify([...parsed.entries.keys()])}::jsonb))`;
    const {updates,summary}=planExpenses(parsed,shipments,physicalImportProfitRows);
    if(updates.length){
      await sql`CREATE TABLE IF NOT EXISTS mayavi_import_expenses(
        awb text PRIMARY KEY REFERENCES mayavi_shipments(awb) ON DELETE CASCADE,
        amounts jsonb NOT NULL,updated_at timestamptz NOT NULL DEFAULT now(),updated_by text NOT NULL)`;
      // Merge individual part uploads under the row lock. Master uploads replace the map.
      const saved=await sql`WITH input AS (
        SELECT * FROM jsonb_to_recordset(${JSON.stringify(updates)}::jsonb)
          AS i(awb text,version integer,amounts jsonb,partial boolean)
      ), checked AS MATERIALIZED (
        SELECT s.awb,i.amounts FROM mayavi_shipments s JOIN input i USING(awb,version)
        WHERE COALESCE(s.data->>'shipmentType','IMPORT')='IMPORT'
        ORDER BY s.awb FOR UPDATE OF s
      )
      INSERT INTO mayavi_import_expenses(awb,amounts,updated_by)
      SELECT awb,amounts,${user.username||'admin'} FROM checked
      WHERE (SELECT count(*) FROM checked)=(SELECT count(*) FROM input)
      ON CONFLICT(awb) DO UPDATE SET amounts=CASE
          WHEN (SELECT i.partial FROM input i WHERE i.awb=EXCLUDED.awb)
          THEN (mayavi_import_expenses.amounts - EXCLUDED.awb) || EXCLUDED.amounts
          ELSE EXCLUDED.amounts END,
        updated_at=now(),updated_by=EXCLUDED.updated_by RETURNING awb`;
      if(saved.length!==updates.length)return reply({error:'Shipments changed. No expenses saved. Please upload again.'},409);
    }
    return reply({summary});
  }catch{return reply({error:'Could not save import expenses. Refresh and retry.'},503)}
}
