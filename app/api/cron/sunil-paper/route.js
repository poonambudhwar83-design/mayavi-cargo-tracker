import {GET as stocks} from '../../stocks/route.js';
import {neon} from '@neondatabase/serverless';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(request){
 const secret=process.env.CRON_SECRET;
 if(!secret||request.headers.get('authorization')!=='Bearer '+secret)return Response.json({ok:false,error:'Unauthorized'},{status:401});
 const url=new URL(request.url);url.searchParams.set('sunil','1');url.searchParams.set('sunilCron','1');url.searchParams.set('symbol','BANKNIFTY');
 const response=await stocks(new Request(url,{headers:request.headers}));
 try{
  const body=await response.clone().json(),db=process.env.DATABASE_URL||process.env.POSTGRES_URL||process.env.NEON_DATABASE_URL||process.env.DATABASE_URL_UNPOOLED;
  if(db){
   const sql=neon(db),today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
   const snapshot={ok:body.ok===true,symbol:'BANKNIFTY',expiry:body.expiry||null,strike:body.strike??null,sunil:body.sunil||null,skipped:body.skipped===true,observed:body.observed??null,error:body.ok===true?null:String(body.error||'Sunil scan unavailable').slice(0,300),asOf:body.asOf||null};
   await sql.query("INSERT INTO mayavi_sunil_scan_status(trade_day,snapshot,captured_at) VALUES($1::date,$2::jsonb,now()) ON CONFLICT(trade_day) DO UPDATE SET snapshot=EXCLUDED.snapshot,captured_at=EXCLUDED.captured_at",[today,JSON.stringify(snapshot)]);
  }
 }catch(e){console.warn('sunil_status_snapshot_failed');}
 return response;
}
