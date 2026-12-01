import {neon} from '@neondatabase/serverless';
import {createHash} from 'node:crypto';
import {readSession} from '../../../lib/mayaviAuth.js';
import {extractEquitySheets,reportTotals} from '../../../lib/growwEquityExcel.mjs';
import {dateValue,amount} from '../../../lib/oldGrowwStatement.mjs';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export const maxDuration=300;
const respond=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store'}});
async function db(request){
 const user=readSession(request);if(user?.role!=='admin')return null;
 const url=process.env.DATABASE_URL||process.env.POSTGRES_URL||process.env.NEON_DATABASE_URL||process.env.DATABASE_URL_UNPOOLED;
 if(!url)throw Error('Database unavailable');const sql=neon(url);
 await sql`CREATE TABLE IF NOT EXISTS mayavi_old_fno_reports(owner text NOT NULL,file_hash text NOT NULL,filename text NOT NULL,period_start date NOT NULL,period_end date NOT NULL,report_charges bigint,details jsonb NOT NULL,totals jsonb NOT NULL,created_at timestamptz DEFAULT now(),PRIMARY KEY(owner,file_hash))`;
 await sql`CREATE TABLE IF NOT EXISTS mayavi_old_fno_drafts(owner text NOT NULL,file_hash text NOT NULL,filename text NOT NULL,details jsonb NOT NULL,PRIMARY KEY(owner,file_hash))`;
 return {sql,owner:user.username};
}
async function list({sql,owner}){return sql`SELECT file_hash,filename,period_start::text,period_end::text,report_charges::text,details,totals FROM mayavi_old_fno_reports WHERE owner=${owner} ORDER BY period_start DESC`;}
export async function GET(request){try{const ctx=await db(request);if(!ctx)return respond({ok:false,error:'Admin login required'},403);const hash=new URL(request.url).searchParams.get('draft');if(hash){const row=(await ctx.sql`SELECT filename,details FROM mayavi_old_fno_drafts WHERE owner=${ctx.owner} AND file_hash=${hash}`)[0];if(!row)return respond({ok:false,error:'Draft not found'},404);return respond({ok:true,hash,filename:row.filename,...row.details});}const drafts=await ctx.sql`SELECT file_hash,filename FROM mayavi_old_fno_drafts WHERE owner=${ctx.owner} ORDER BY filename`;const reports=await list(ctx);return respond({ok:true,reports,drafts:drafts.filter(d=>!reports.some(r=>r.file_hash===d.file_hash))});}catch{return respond({ok:false,error:'F&O report unavailable'},500);}}
export async function POST(request){
 try{
 const ctx=await db(request);if(!ctx)return respond({ok:false,error:'Admin login required'},403);
 const {sql,owner}=ctx,type=request.headers.get('content-type')||'';
 if(type.includes('multipart/form-data')){
 const form=await request.formData(),file=form.get('file');
 if(!file||typeof file.arrayBuffer!=='function'||!/\.xlsx$/i.test(file.name||''))return respond({ok:false,error:'Choose the Groww F&O P&L .xlsx file'},400);
 if(file.size<20||file.size>4*1024*1024)return respond({ok:false,error:'Excel file must be under 4 MB'},413);
 const bytes=Buffer.from(await file.arrayBuffer()),hash=createHash('sha256').update(bytes).digest('hex');
 const saved=await sql`SELECT filename FROM mayavi_old_fno_reports WHERE owner=${owner} AND file_hash=${hash}`;
 if(saved.length)return respond({ok:true,duplicate:true,message:'This exact Excel report is already saved.'});
 const existing=await sql`SELECT details FROM mayavi_old_fno_drafts WHERE owner=${owner} AND file_hash=${hash}`;
 if(existing.length)return respond({ok:true,hash,filename:file.name,...existing[0].details});
 const excel=(await import('exceljs')).default;const workbook=new excel.Workbook();
 try{await workbook.xlsx.load(bytes);}catch{return respond({ok:false,error:'Unable to open workbook. If protected, save an unlocked .xlsx copy in Excel first.'},422);}
 const sheets=[];let count=0;
 // Avoid materializing all empty cells across formatted worksheet ranges.
 for(const ws of workbook.worksheets){
 if(ws.state==='veryHidden'||ws.state==='hidden')continue;
 const rows=[];let tooLarge=false;
 ws.eachRow({includeEmpty:false},(row,i)=>{
 if(tooLarge)return;
 if(++count>100000||i>150000){tooLarge=true;return;}
 const a=[];row.eachCell({includeEmpty:false},(cell,j)=>{if(j<=100)a[j-1]=cell.value;});
 if(a.length)rows.push({i,a});
 });
 if(tooLarge)return respond({ok:false,error:'Workbook has over 100,000 populated rows. Export smaller date periods.'},413);
 sheets.push({name:ws.name,rows:rows.map(r=>r.a),rowNumbers:rows.map(r=>r.i)});
 }
 console.info('Groww F&O workbook loaded',{bytes:bytes.length,sheets:sheets.map(s=>({name:s.name,rows:s.rows.length}))});
 const details=extractEquitySheets(sheets,!!workbook.properties.date1904,'fno');
 if(details.sheets.reduce((n,s)=>n+s.rows.length,0)>12000){
 const compact=details.sheets.filter(s=>/contract\s*level/i.test(s.name)&&s.rows.length&&!s.issues.length);
 if(compact.length!==1||compact[0].rows.length>12000)return respond({ok:false,error:'Too many detail rows; export smaller date periods'},413);
 details.sheets=compact;details.warnings.push('Large workbook: imported complete Contract Level totals only. Trade Level detail omitted to prevent duplicate counting and oversized upload.');
 }
 console.info('Groww F&O report parsed',{sheets:details.sheets.map(s=>({name:s.name,rows:s.rows.length,issues:s.issues.length}))});
 if(!details.sheets.some(s=>s.rows.length))return respond({ok:false,error:'No recognized F&O contract and P&L detail columns found. Check the workbook headings.'},422);
 await sql`INSERT INTO mayavi_old_fno_drafts(owner,file_hash,filename,details) VALUES(${owner},${hash},${String(file.name).slice(0,200)},${JSON.stringify(details)}::jsonb) ON CONFLICT(owner,file_hash) DO NOTHING`;
 return respond({ok:true,hash,filename:file.name,...details});
 }
 if(!type.includes('application/json'))return respond({ok:false,error:'Excel file or JSON required'},415);
 const b=await request.json(),start=dateValue(b.start),end=dateValue(b.end);
 if(b.action!=='save'||b.reviewed!==true||!start||!end||start>end||!/^[a-f0-9]{64}$/.test(b.hash||'')||!Array.isArray(b.sheets)||!b.sheets.length)return respond({ok:false,error:'Confirm report date range and detail sheets before saving'},400);
 const draft=(await sql`SELECT filename,details FROM mayavi_old_fno_drafts WHERE owner=${owner} AND file_hash=${b.hash}`)[0];
 if(!draft)return respond({ok:false,error:'Upload the workbook again'},404);
 if(b.sheets.length!==1)return respond({ok:false,error:'Select only one detail sheet. Summary and trade-level sheets may contain the same P&L.'},400);
 const chosen=draft.details.sheets.filter(s=>b.sheets.includes(s.name));
 if(!chosen.length||chosen.some(s=>s.issues.length))return respond({ok:false,error:'A selected sheet has unresolved parsing errors. Correct the source workbook before saving.'},422);
 const details=chosen.flatMap(s=>s.rows.map(r=>({...r,sheet:s.name})));
 if(details.some(r=>r.sellDate&&(r.sellDate<start||r.sellDate>end)))return respond({ok:false,error:'Some sale dates fall outside the selected report period'},422);
 let reportCharges=null;try{reportCharges=amount(b.reportCharges,true);}catch(e){return respond({ok:false,error:e.message},400);}
 const computed=reportTotals(details,reportCharges);
 const existing=await list(ctx);
 if(existing.some(r=>r.file_hash===b.hash))return respond({ok:true,duplicate:true,reports:existing});
 if(existing.some(r=>r.period_start<=end&&r.period_end>=start))return respond({ok:false,error:'Report date range overlaps a saved F&O P&L report. Upload only non-overlapping periods to avoid double counting.'},409);
 const inserted=await sql`INSERT INTO mayavi_old_fno_reports(owner,file_hash,filename,period_start,period_end,report_charges,details,totals) VALUES(${owner},${b.hash},${draft.filename},${start}::date,${end}::date,${reportCharges},${JSON.stringify(details)}::jsonb,${JSON.stringify(computed)}::jsonb) ON CONFLICT(owner,file_hash) DO NOTHING RETURNING file_hash`;
 return respond({ok:true,duplicate:!inserted.length,reports:await list(ctx)});
 }catch(e){console.error('Groww F&O import failed',e?.name||'Error',String(e?.message||'').slice(0,300));return respond({ok:false,error:'Could not process the F&O P&L workbook. Retry once or upload a smaller date range.'},500);}
}
