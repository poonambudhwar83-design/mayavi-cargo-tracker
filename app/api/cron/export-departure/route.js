import {neon} from '@neondatabase/serverless';
import {timingSafeEqual} from 'node:crypto';
import {exportDepartureInput,lookupExportDeparture,matchedExportDeparturePlan,plannedHandover} from '../../../../lib/exportDeparturePlan.js';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export const maxDuration=120;
const dbUrl=()=>process.env.DATABASE_URL||process.env.POSTGRES_URL||process.env.NEON_DATABASE_URL||process.env.DATABASE_URL_UNPOOLED;
function authorized(req){
 const secret=process.env.CRON_SECRET;if(!secret)return false;
 const a=Buffer.from(req.headers.get('authorization')||''),b=Buffer.from('Bearer '+secret);
 return a.length===b.length&&timingSafeEqual(a,b);
}
export async function GET(request){
 if(!authorized(request))return Response.json({ok:false,error:'Unauthorized'},{status:401});
 if(!dbUrl())return Response.json({ok:false,error:'Missing database'},{status:503});
 const sql=neon(dbUrl());
 const rows=await sql`SELECT awb,data FROM mayavi_shipments WHERE data->>'shipmentType'='EXPORT'
 AND (data->>'handoverDone' IS DISTINCT FROM 'true' OR data->>'masterCopyReceived' IS DISTINCT FROM 'true')
 AND COALESCE(data->>'departureTime','')='' AND COALESCE(NULLIF(data->>'departureFlightNo',''),data->>'flightNo','')<>''
 AND COALESCE(NULLIF(data->>'departureDate',''),NULLIF(data->>'flightDate',''),data->>'scheduledDepartureDate','')<>''
 ORDER BY updated_at DESC LIMIT 100`;
 const pending=rows.map(r=>({...r,input:exportDepartureInput(r.data)})).filter(r=>r.input&&(!matchedExportDeparturePlan(r.data)||Date.now()-Date.parse(r.data.exportDeparturePlan.verifiedAt||0)>60*60000));
 const groups=new Map();
 for(const row of pending){if(!groups.has(row.input.key))groups.set(row.input.key,[]);groups.get(row.input.key).push(row)}
 const results=[];
 for(const group of [...groups.values()].slice(0,6)){
  const plan=await lookupExportDeparture(group[0].input);
  if(!plan){results.push({flight:group[0].input.flightNo,date:group[0].input.date,verified:false});continue}
  for(const row of group){
   // Re-check the live record to avoid attaching an old flight's time to a rebooking.
   const current=await sql`SELECT data FROM mayavi_shipments WHERE awb=${row.awb}`;
   const saved=current[0]?.data||{};
   if(saved.departureTime||exportDepartureInput(saved)?.key!==plan.key)continue;
   const patch={exportDeparturePlan:plan,expectedDepartureDate:plan.date,expectedDepartureTime:plan.time,expectedDepartureTimeZone:'IST',handoverTime:plannedHandover(plan)};
   const changed=await sql`UPDATE mayavi_shipments SET data=data||${JSON.stringify(patch)}::jsonb,version=version+1,updated_at=now()
    WHERE awb=${row.awb} AND data=${JSON.stringify(saved)}::jsonb RETURNING awb`;
   results.push({mawb:row.awb,flight:plan.flightNo,verified:Boolean(changed.length),departure:plan.date+' '+plan.time,handover:patch.handoverTime});
  }
 }
 console.log('mayavi_export_departure_plan',JSON.stringify(results));
 return Response.json({ok:true,eligible:pending.length,verified:results.filter(r=>r.verified).length,results});
}
