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
 await sql`CREATE TABLE IF NOT EXISTS mayavi_paper_notes (owner text PRIMARY KEY, papers jsonb NOT NULL, revision integer NOT NULL)`;
 return {sql,owner:s.username};
}
import {problem} from '../../../lib/paperNotes.mjs';
export async function GET(request){
 try{
  const a=await access(request);
  if(!a)return reply({error:'Admin login required'},403);
  const [sheet]=await a.sql`SELECT papers,revision FROM mayavi_paper_notes WHERE owner=${a.owner}`;
  return reply(sheet || {papers:[],revision:0});
 }catch{return reply({error:'Could not load notes. Please refresh.'},503);}
}
export async function POST(request){
 try{
  const a=await access(request);
  if(!a)return reply({error:'Admin login required'},403);
  const {papers,revision}=await request.json().catch(()=>null)||{};
  if(!Number.isSafeInteger(revision)||!Array.isArray(papers)||papers.some(problem))return reply({error:'Check your entries'},400);
  const data=JSON.stringify(papers);
  const [saved]=revision===0
   ? await a.sql`INSERT INTO mayavi_paper_notes VALUES (${a.owner},${data}::jsonb,1) ON CONFLICT DO NOTHING RETURNING revision`
   : await a.sql`UPDATE mayavi_paper_notes SET papers=${data}::jsonb,revision=revision+1 WHERE owner=${a.owner} AND revision=${revision} RETURNING revision`;
  return saved?reply(saved):reply({error:'Notes changed elsewhere. Copy your edits and refresh before saving.'},409);
 }catch{return reply({error:'Save failed. Please try again.'},503);}
}
