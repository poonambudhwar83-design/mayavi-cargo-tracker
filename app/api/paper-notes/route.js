import {neon} from '@neondatabase/serverless';
import {readSession} from '../../../lib/mayaviAuth.js';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const reply=(b,status=200)=>Response.json(b,{status,headers:{'Cache-Control':'private, no-store'}});
async function access(request){
 const s=readSession(request);if(s?.role!=='admin')return null;
 const db=process.env.DATABASE_URL||process.env.POSTGRES_URL||process.env.NEON_DATABASE_URL||process.env.DATABASE_URL_UNPOOLED;if(!db)throw Error('Database unavailable');
 const sql=neon(db),[u]=await sql`SELECT role,session_version,is_active FROM mayavi_users WHERE lower(username)=${s.username} LIMIT 1`;
 if(!u?.is_active||u.role!=='admin'||Number(u.session_version)!==Number(s.sessionVersion||0))return null;
 const kind=new URL(request.url).searchParams.get('sheet')??'papers';
 if(kind!=='mcq' && kind!=='papers')return null;
 const table=kind==='mcq'?'mayavi_mcq_notes':'mayavi_paper_notes';
 await sql.query(`CREATE TABLE IF NOT EXISTS ${table} (owner text PRIMARY KEY, papers jsonb NOT NULL, revision integer NOT NULL)`);
 return {sql,table,owner:s.username};
}
import {problem,duplicatePaper} from '../../../lib/paperNotes.mjs';
export async function GET(request){
 try{
  const a=await access(request);
  if(!a)return reply({error:'Admin login required'},403);
  const [sheet]=await a.sql.query(`SELECT papers,revision FROM ${a.table} WHERE owner=$1`,[a.owner]);
  return reply(sheet || {papers:[],revision:0});
 }catch{return reply({error:'Could not load notes. Please refresh.'},503);}
}
export async function POST(request){
 try{
  const a=await access(request);
  if(!a)return reply({error:'Admin login required'},403);
  const {papers,revision,allowDuplicates}=await request.json().catch(()=>null)||{};
  if(!Number.isSafeInteger(revision)||!Array.isArray(papers)||papers.some(problem))return reply({error:'Check your entries'},400);
  if(allowDuplicates!==true && duplicatePaper(papers)){
    const [previous]=revision===0?[]:await a.sql.query(`SELECT papers FROM ${a.table} WHERE owner=$1 AND revision=$2`,[a.owner,revision]);
    if(revision===0 || previous){
      const duplicate=duplicatePaper(papers,previous?.papers);
      if(duplicate)return reply({error:duplicate.label+' already exists in this sheet. Edit the existing entry.'},409);
    }
  }
  const data=JSON.stringify(papers);
  const [saved]=revision===0
   ? await a.sql.query(`INSERT INTO ${a.table} (owner,papers,revision) VALUES ($1,$2::jsonb,1) ON CONFLICT DO NOTHING RETURNING revision`,[a.owner,data])
   : await a.sql.query(`UPDATE ${a.table} SET papers=$1::jsonb,revision=revision+1 WHERE owner=$2 AND revision=$3 RETURNING revision`,[data,a.owner,revision]);
  return saved?reply(saved):reply({error:'Notes changed elsewhere. Copy your edits and refresh before saving.'},409);
 }catch{return reply({error:'Save failed. Please try again.'},503);}
}
