import {GET as stocks} from '../../stocks/route.js';
import {activeStockMarkets} from '../../../../lib/stocksMarkets.mjs';
import {neon} from '@neondatabase/serverless';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export const maxDuration=120;
export async function GET(request){
 const secret=process.env.CRON_SECRET;
 if(!secret||request.headers.get('authorization')!=='Bearer '+secret)return Response.json({ok:false,error:'Unauthorized'},{status:401});
 const ist=new Date(Date.now()+19800000),minute=ist.getUTCHours()*60+ist.getUTCMinutes();
 if(minute>=932&&minute<990&&![0,6].includes(ist.getUTCDay())){
   const url=new URL(request.url);url.search='?stopHistory=1';
   const result=await stocks(new Request(url,{headers:request.headers}));
   const report=await result.json();
   console.info('after_stop_review',report.state||'error',report.checked,report.remaining,report.incomplete,report.hits,report.ambiguous);
   return Response.json({ok:report.ok===true},{status:result.status});
 }
 if([0,6].includes(ist.getUTCDay())||minute<555||minute>=930)return Response.json({ok:true,skipped:true});
 const db=process.env.DATABASE_URL||process.env.POSTGRES_URL||process.env.NEON_DATABASE_URL||process.env.DATABASE_URL_UNPOOLED;
 if(!db)return Response.json({ok:false,error:'Paper DB unavailable'},{status:503});
 const sql=neon(db);
 await sql`CREATE TABLE IF NOT EXISTS mayavi_stocks_auto_enrollment (username text PRIMARY KEY, enrolled_at timestamptz NOT NULL DEFAULT now())`;
 const users=await sql`SELECT e.username FROM mayavi_stocks_auto_enrollment e JOIN mayavi_users u ON lower(u.username)=e.username WHERE u.role='admin' AND u.is_active=true ORDER BY e.username`;
 if(!users.length)return Response.json({ok:true,skipped:true,reason:'No enrolled Stocks admin yet'});
 // Alternate pairs to reduce provider bursts; actual scan gaps are disclosed in the ledger.
 const markets=activeStockMarkets.filter((_,index)=>index%2===minute%2);
 const results=[];
 for(const u of users){for(const symbol of markets){
  if(Date.now()+15000>=ist.getTime()-19800000+120000)break;
  try{
   const url=new URL(request.url);url.search='';url.searchParams.set('regularCron','1');url.searchParams.set('paperUser',u.username);url.searchParams.set('symbol',symbol);url.searchParams.set('scan','1');
   const response=await stocks(new Request(url,{headers:request.headers}));const body=await response.json();
   results.push({symbol,ok:body.ok===true,signal:body.signal?.side??null,recording:body.paperRecording?.status??null,error:body.ok?body.paperError??null:String(body.error||'Scan unavailable').slice(0,150)});
   if(response.status===429||/429|rate limit/i.test(body.error||''))return Response.json({ok:false,reason:'Provider rate limit',results},{status:503});
  }catch{results.push({symbol,ok:false,error:'Scan failed'});}
 }}
 console.info('regular_paper_cron',JSON.stringify(results));
 return Response.json({ok:results.every(r=>r.ok),results});
}
