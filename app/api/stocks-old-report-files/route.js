import {neon} from '@neondatabase/serverless';
import {createHash} from 'node:crypto';
import {readSession} from '../../../lib/mayaviAuth.js';
import {balanceDraft,pdfBalanceRows,cell} from '../../../lib/growwReportFiles.mjs';
import {decodeBankCsv,parseBankCsv} from '../../../lib/personalAccountsUpload.js';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export const maxDuration=60;
const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}});
const kinds=['balance','orders','holdings','dividend'];
async function context(request){
 const user=readSession(request);if(user?.role!=='admin')return null;
 const url=process.env.DATABASE_URL||process.env.POSTGRES_URL||process.env.NEON_DATABASE_URL||process.env.DATABASE_URL_UNPOOLED;
 if(!url)throw Error('Database unavailable');const sql=neon(url);
 await sql`CREATE TABLE IF NOT EXISTS mayavi_old_report_sources(owner text NOT NULL,kind text NOT NULL,file_hash text NOT NULL,filename text NOT NULL,content jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(owner,kind,file_hash))`;
 return {sql,owner:user.username};
}
async function list({sql,owner},kind){return sql`SELECT file_hash,filename,created_at::text,format,count FROM (SELECT DISTINCT ON (md5((content->'sheets')::text)) file_hash,filename,created_at,content->>'format' AS format,content->>'count' AS count FROM mayavi_old_report_sources WHERE owner=${owner} AND kind=${kind} ORDER BY md5((content->'sheets')::text),created_at DESC) dedup ORDER BY created_at DESC`;}
function refreshed(kind,content){return kind==='balance'&&['xlsx','csv'].includes(content.format)?{...content,...balanceDraft(content.sheets||[])}:content;}
export async function GET(request){
 try{const ctx=await context(request);if(!ctx)return reply({ok:false,error:'Admin login required'},403);const u=new URL(request.url),kind=u.searchParams.get('kind');if(!kinds.includes(kind))return reply({ok:false,error:'Invalid report category'},400);
 const hash=u.searchParams.get('hash');if(hash){const r=(await ctx.sql`SELECT filename,content FROM mayavi_old_report_sources WHERE owner=${ctx.owner} AND kind=${kind} AND file_hash=${hash}`)[0];return r?reply({ok:true,...refreshed(kind,r.content),filename:r.filename,hash}):reply({ok:false,error:'Report not found'},404);}
 return reply({ok:true,files:await list(ctx,kind)});
 }catch{return reply({ok:false,error:'Report list unavailable'},500);}
}
export async function POST(request){
 try{
 const ctx=await context(request);if(!ctx)return reply({ok:false,error:'Admin login required'},403);
 const form=await request.formData(),kind=String(form.get('kind')||''),f=form.get('file');
 if(!kinds.includes(kind)||!f||typeof f.arrayBuffer!=='function')return reply({ok:false,error:'Choose a report file'},400);
 const ext=String(f.name||'').split('.').at(-1).toLowerCase();if(!['pdf','xlsx','csv'].includes(ext))return reply({ok:false,error:'Choose PDF, XLSX or CSV'},400);
 if(f.size<10||f.size>4*1024*1024)return reply({ok:false,error:'File must be below 4 MB; split larger reports'},413);
 const bytes=Buffer.from(await f.arrayBuffer()),hash=createHash('sha256').update(bytes).digest('hex');
 const {sql,owner}=ctx;
 const existing=(await sql`SELECT filename,content FROM mayavi_old_report_sources WHERE owner=${owner} AND kind=${kind} AND file_hash=${hash}`)[0];
 if(existing)return reply({ok:true,...refreshed(kind,existing.content),filename:existing.filename,hash,duplicate:true,files:await list(ctx,kind)});
 let sheets=[],pages=[],draft={rows:[],issues:[]},count=0;
 if(ext==='xlsx'){
 const Excel=(await import('exceljs')).default,wb=new Excel.Workbook();
 try{await wb.xlsx.load(bytes);}catch{return reply({ok:false,error:'Cannot open Excel. Save an unlocked XLSX copy and retry.'},422);}
 for(const ws of wb.worksheets){if(ws.state==='hidden'||ws.state==='veryHidden')continue;if(ws.rowCount>12000||ws.columnCount>100)throw Error('Workbook too large; split by year');const rows=[];for(let i=1;i<=ws.rowCount;i++){const a=[];for(let j=1;j<=ws.columnCount;j++)a.push(cell(ws.getRow(i).getCell(j).value).slice(0,1000));if(a.some(Boolean))rows.push(a);}sheets.push({name:ws.name,rows});count+=rows.length;}
 }else if(ext==='csv'){const rows=parseBankCsv(decodeBankCsv(bytes),12000,100);sheets=[{name:'CSV',rows}];count=rows.length;}
 else{
 const {getDocument}=await import('pdfjs-dist/legacy/build/pdf.mjs');
 const task=getDocument({data:new Uint8Array(bytes),password:String(form.get('password')||''),isEvalSupported:false,useSystemFonts:true});
 try{
 const pdf=await task.promise;if(pdf.numPages>100)throw Error('PDF exceeds 100 pages; split into smaller files');
 for(let p=1;p<=pdf.numPages;p++){const page=await pdf.getPage(p),tc=await page.getTextContent(),lines=[];
 for(const v of tc.items){if(typeof v.str!=='string'||!v.str.trim()||!v.transform)continue;const x=v.transform[4],y=v.transform[5];let l=lines.find(l=>Math.abs(l.y-y)<2.5);if(!l){l={y,items:[]};lines.push(l);}l.items.push({x,str:v.str.trim()});}
 lines.sort((a,b)=>b.y-a.y);for(const l of lines)l.items.sort((a,b)=>a.x-b.x);
 pages.push({page:p,lines});count+=lines.length;page.cleanup();}
 }catch(e){if(e.name==='PasswordException')return reply({ok:false,error:'PDF password required or incorrect. Enter it below or upload an unlocked PDF.'},422);throw e;}finally{await task.destroy().catch(()=>{});}
 if(!count)return reply({ok:false,error:'No readable PDF text found. Use an original text PDF or Excel export.'},422);
 }
 if(count>20000)throw Error('Report too large; split by period');
 if(kind==='balance')draft=ext==='pdf'?pdfBalanceRows(pages):balanceDraft(sheets);
 const content={format:ext,count,sheets:ext==='pdf'?pages.map(p=>({name:'PDF page '+p.page,rows:p.lines.map(l=>l.items.map(t=>t.str))})):sheets,...draft};
 if(JSON.stringify(content).length>6000000)return reply({ok:false,error:'Extracted report too large; split the file'},413);
 await sql`INSERT INTO mayavi_old_report_sources(owner,kind,file_hash,filename,content) VALUES(${owner},${kind},${hash},${String(f.name).slice(0,200)},${JSON.stringify(content)}::jsonb) ON CONFLICT(owner,kind,file_hash) DO NOTHING`;
 return reply({ok:true,...content,hash,filename:f.name,files:await list(ctx,kind)});
 }catch(e){return reply({ok:false,error:String(e.message||'Report extraction failed').slice(0,200)},422);}
}
