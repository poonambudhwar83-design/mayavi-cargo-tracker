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
 const rows=await sql`SELECT awb,data FROM mayavi_shipments WHERE upper(data->>'shipmentType')='EXPORT'
 AND COALESCE(data->>'departureTime','')='' AND COALESCE(NULLIF(data->>'departureFlightNo',''),data->>'flightNo','')<>''
 AND COALESCE(NULLIF(data->>'departureDate',''),NULLIF(data->>'flightDate',''),data->>'scheduledDepartureDate','')<>''
 AND COALESCE(data->>'status','') NOT ILIKE '%OFFLOAD%'
 ORDER BY COALESCE(data->>'exportDepartureAttemptAt','') ASC, updated_at DESC LIMIT 250`;
 const pending=rows.map(r=>({...r,input:exportDepartureInput(r.data)})).filter(r=>r.input&&(!matchedExportDeparturePlan(r.data)||Date.now()-Date.parse(r.data.exportDeparturePlan.verifiedAt||0)>60*60000));
 const groups=new Map();
 for(const row of pending){if(!groups.has(row.input.key))groups.set(row.input.key,[]);groups.get(row.input.key).push(row)}
 const batches=[...groups.values()].slice(0,6);
 const results=(await Promise.all(batches.map(async group=>{
  const plan=await lookupExportDeparture(group[0].input).catch(()=>null);
  const out=[];
  for(const row of group){
   const current=await sql`SELECT data FROM mayavi_shipments WHERE awb=${row.awb}`;
   const saved=current[0]?.data||{};
   if(saved.departureTime||exportDepartureInput(saved)?.key!==row.input.key||/OFFLOAD/i.test(saved.status||''))continue;
   const patch={exportDepartureAttemptAt:new Date().toISOString()};
   if(plan){
    const previous=matchedExportDeparturePlan(saved);
    const previousHandover=previous?plannedHandover(previous):'';
    Object.assign(patch,{exportDeparturePlan:plan,expectedDepartureDate:plan.date,expectedDepartureTime:plan.time,expectedDepartureTimeZone:'IST'});
    if(!saved.handoverTime||(previousHandover&&saved.handoverTime===previousHandover))patch.handoverTime=plannedHandover(plan);
   }
   const changed=await sql`UPDATE mayavi_shipments SET data=data||${JSON.stringify(patch)}::jsonb,version=version+1,updated_at=now()
    WHERE awb=${row.awb} AND data=${JSON.stringify(saved)}::jsonb RETURNING awb`;
   out.push({mawb:row.awb,flight:row.input.flightNo,date:row.input.date,verified:Boolean(plan&&changed.length),departure:plan?plan.date+' '+plan.time:'',handover:patch.handoverTime||''});
  }
  return out;
 }))).flat();
 console.log('mayavi_export_departure_plan',JSON.stringify(results));
 return Response.json({ok:true,eligible:pending.length,verified:results.filter(r=>r.verified).length,results});
}
