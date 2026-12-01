import {neon} from '@neondatabase/serverless';
import {createHash} from 'node:crypto';
import {readSession} from '../../../lib/mayaviAuth.js';
import {parseDraft,validateRow,transactionIdentity,duplicateStatus} from '../../../lib/oldGrowwStatement.mjs';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export const maxDuration=60;
const respond=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}});
async function db(request){
 const user=readSession(request);if(user?.role!=='admin')return null;
 const url=process.env.DATABASE_URL||process.env.POSTGRES_URL||process.env.NEON_DATABASE_URL||process.env.DATABASE_URL_UNPOOLED;
 if(!url)throw Error('Database unavailable');
 const sql=neon(url);
 await sql`CREATE TABLE IF NOT EXISTS mayavi_old_groww_statement (owner text NOT NULL, row_key text NOT NULL, trade_date date NOT NULL, description text NOT NULL, category text NOT NULL, debit bigint NOT NULL, credit bigint NOT NULL, balance bigint, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(owner,row_key))`;
 await sql`CREATE TABLE IF NOT EXISTS mayavi_old_groww_image_cache (owner text NOT NULL,image_hash text NOT NULL,draft jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(owner,image_hash))`;
 return {sql,owner:user.username};
}
async function list({sql,owner}){return sql`SELECT row_key,trade_date::text AS date,description,category,debit::text,credit::text,balance::text FROM mayavi_old_groww_statement WHERE owner=${owner} ORDER BY trade_date DESC,created_at,row_key`;}
export async function GET(request){try{const ctx=await db(request);if(!ctx)return respond({ok:false,error:'Admin login required'},403);return respond({ok:true,rows:await list(ctx)});}catch{return respond({ok:false,error:'Statement ledger unavailable'},500);}}
export async function POST(request){
 let worker;
 try{
 const ctx=await db(request);if(!ctx)return respond({ok:false,error:'Admin login required'},403);
 const type=request.headers.get('content-type')||'';
 if(type.includes('multipart/form-data')){
 const form=await request.formData(),photo=form.get('photo');
 if(!photo||typeof photo.arrayBuffer!=='function'||!/^image\/(?:png|jpeg|webp|bmp|tiff)$/i.test(photo.type))return respond({ok:false,error:'Select a clear JPG, PNG or WebP screenshot'},400);
 if(photo.size<20||photo.size>4*1024*1024)return respond({ok:false,error:'Screenshot must be under 4 MB'},413);
 const bytes=Buffer.from(await photo.arrayBuffer()),hash=createHash('sha256').update(bytes).digest('hex');
 const cached=await ctx.sql`SELECT draft FROM mayavi_old_groww_image_cache WHERE owner=${ctx.owner} AND image_hash=${hash}`;
 if(cached.length)return respond({ok:true,...cached[0].draft,imageHash:hash,duplicateImage:true,warning:'This exact screenshot was already scanned. Reusing draft; saved transactions will not be imported twice.'});
 const sharp=(await import('sharp')).default,{createWorker,PSM}=await import('tesseract.js');
 const image=await sharp(bytes,{limitInputPixels:20e6}).rotate().resize({width:2100,height:2800,fit:'inside',withoutEnlargement:true}).greyscale().normalise().png().toBuffer();
 worker=await createWorker('eng',1,{cachePath:'/tmp/old-groww-ocr',cacheMethod:'none'});await worker.setParameters({tessedit_pageseg_mode:PSM.AUTO});
 const result=await worker.recognize(image,{}, {text:true});
 const text=String(result?.data?.text||'').slice(0,50000);
 const draft=parseDraft(text);
 if(draft.rows.length)await ctx.sql`INSERT INTO mayavi_old_groww_image_cache(owner,image_hash,draft) VALUES(${ctx.owner},${hash},${JSON.stringify(draft)}::jsonb) ON CONFLICT(owner,image_hash) DO NOTHING`;
 return respond({ok:true,...draft,text,imageHash:hash,warning:'Review all extracted dates, debit/credit columns and categories against your screenshot. Unclear rows are not automatically saved.'});
 }
 if(!type.includes('application/json'))return respond({ok:false,error:'JSON or image upload required'},415);
 const body=await request.json();
 if(body.action==='parse'){return respond({ok:true,...parseDraft(String(body.text||'').slice(0,50000))});}
 if(body.action!=='save'||!Array.isArray(body.rows)||body.rows.length<1||body.rows.length>200||body.reviewed!==true)return respond({ok:false,error:'Review and select up to 200 rows before saving'},400);
 let rows;try{rows=body.rows.map(validateRow);}catch(e){return respond({ok:false,error:e.message},400);}
 const {sql,owner}=ctx;
 const existing=await list(ctx),accepted=[],possible=[];
 for(let i=0;i<rows.length;i++){const r=rows[i],status=duplicateStatus(r,[...existing,...accepted]);if(status==='exact')continue;if(status==='possible'&&body.rows[i].confirmDistinct!==true){possible.push(i+1);continue;}accepted.push(r);}
 if(possible.length)return respond({ok:false,error:'Possible duplicate transactions at selected row(s) '+possible.join(', ')+'. Compare the running balance and description; confirm distinct transactions before saving.'},409);
 const normalized=accepted.map(r=>({...r,row_key:createHash('sha256').update(transactionIdentity(r)).digest('hex')}));
 if(!normalized.length)return respond({ok:true,inserted:0,skipped:rows.length,rows:existing});
 const inserted=await sql`INSERT INTO mayavi_old_groww_statement(owner,row_key,trade_date,description,category,debit,credit,balance) SELECT ${owner},x.row_key,x.date::date,x.description,x.category,x.debit,x.credit,x.balance FROM jsonb_to_recordset(${JSON.stringify(normalized)}::jsonb) AS x(row_key text,date text,description text,category text,debit bigint,credit bigint,balance bigint) ON CONFLICT(owner,row_key) DO NOTHING RETURNING row_key`;
 return respond({ok:true,inserted:inserted.length,skipped:rows.length-inserted.length,rows:await list(ctx)});
 }catch{return respond({ok:false,error:'Could not process statement. Try a clearer screenshot or enter/paste the rows for review.'},500);}
 finally{try{if(worker)await worker.terminate();}catch{}}
}
