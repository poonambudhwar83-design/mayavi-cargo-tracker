import { neon } from '@neondatabase/serverless';
import { createHash } from 'node:crypto';
import { readSession } from '../../../lib/mayaviAuth.js';
import {customsTarget} from '../../../lib/partCustoms.js';
import {ekReceiptState,emiratesArrival,setEmiratesMail,setEmiratesCustoms} from '../../../lib/emiratesGroup.js';
import { partIdentity, mergePartMail, mergePartCustoms } from '../../../lib/partMail.js';
import { preserveCathayFlight } from '../../../lib/cathayPreserve.js';
import { guardCathayFinalArrival } from '../../../lib/cathayFinalArrival.js';
import { consolidatedKuwaitDeparture } from '../../../lib/kuwaitUnifiedView.js';

export const runtime='nodejs';
export const dynamic='force-dynamic';

function connectionString(){
  return process.env.DATABASE_URL||process.env.POSTGRES_URL||process.env.NEON_DATABASE_URL||process.env.DATABASE_URL_UNPOOLED||'';
}
function db(){
  const url=connectionString();
  if(!url)throw new Error('DATABASE_URL is not configured in Vercel.');
  return neon(url);
}
function digits(v=''){return String(v).replace(/\D/g,'')}
function normalize(v=''){const d=digits(v);return d.length===11?d:''}
function normalizeSaudiaFlightNo(value=''){
  const raw=String(value||'').trim().toUpperCase().replace(/\s+/g,'');
  if(!raw)return'';
  const m=raw.match(/^(?:SV|SVA)?0*(\d{1,4}[A-Z]?)$/);
  if(m)return`SV${m[1]}`;
  return /^SV\d{1,4}[A-Z]?$/.test(raw)?raw:'';
}
function enforceSaudiaFlightNo(data={},awbValue=''){
  const awb=normalize(awbValue||data.mawb||data.awb);
  if(!awb.startsWith('065'))return data;
  const flightNo=normalizeSaudiaFlightNo(data.flightNo||data.flight||'');
  if(!flightNo)return data;
  return {...data,flightNo,flight:flightNo};
}
function fractionIsPartial(v=''){
  const m=String(v||'').trim().match(/^(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)/);
  if(!m)return false;
  const arrived=Number(m[1]),total=Number(m[2]);
  return Number.isFinite(arrived)&&Number.isFinite(total)&&total>0&&arrived>=0&&arrived<total;
}
function saudiaIsPartLoad(data={},awbValue=''){
  const awb=normalize(awbValue||data.mawb||data.awb);
  if(!awb.startsWith('065'))return false;
  // A completely arrived SAL master must not be rewritten as PART ARRIVED
  // merely because it had a historical split-load flag while in transit.
  const verifiedArrived=Number(data.arrivedPieces),verifiedTotal=Number(data.totalPieces);
  if(Number.isFinite(verifiedArrived)&&Number.isFinite(verifiedTotal)&&verifiedTotal>0&&verifiedArrived>=verifiedTotal&&data.arrivalIsActual===true&&String(data.status||'').toUpperCase()==='ARRIVED')return false;
  if(data.isPartLoad===true)return true;
  const arrivedPieces=Number(data.arrivedPieces),totalPieces=Number(data.totalPieces);
  if(Number.isFinite(arrivedPieces)&&Number.isFinite(totalPieces)&&totalPieces>0&&arrivedPieces>0&&arrivedPieces<totalPieces)return true;
  return fractionIsPartial(data.pieces)||fractionIsPartial(data.bags)||fractionIsPartial(data.weight);
}
function saudiaActiveMovement(data={},awbValue=''){
  const awb=normalize(awbValue||data.mawb||data.awb);
  if(!awb.startsWith('065'))return false;
  const status=String(data.status||'').toUpperCase();
  const sourceStatus=String(data.sourceStatus||'').toUpperCase();
  return status.includes('IN TRANSIT')||status.includes('DEPART')||status.includes('AIRBORNE')||/^(MAN|FOW|DEP)$/.test(sourceStatus);
}
function enforceSaudiaPartLoad(data={},awbValue=''){
  if(!saudiaIsPartLoad(data,awbValue))return data;
  if(saudiaActiveMovement(data,awbValue)){
    return {...data,isPartLoad:true,status:'IN TRANSIT',customsCleared:false,customsClearedAt:'',customsClearedBy:''};
  }
  return {...data,isPartLoad:true,status:'PART ARRIVED'};
}
function sanitizeKuwaitDetailsOnly(data={},awbValue=''){
  const awb=normalize(awbValue||data.mawb||data.awb);
  if(!awb.startsWith('229'))return data;
  return {...data};
}
function sanitizeShipment(data={},awbValue=''){
  let clean=sanitizeKuwaitDetailsOnly(data,awbValue);
  clean=enforceSaudiaFlightNo(clean,awbValue);
  return enforceSaudiaPartLoad(clean,awbValue);
}
function secureEqual(a='',b=''){
  const aa=Buffer.from(String(a)),bb=Buffer.from(String(b));
  return aa.length===bb.length&&aa.equals(bb);
}
function internalAccessKey(){
  const configured=process.env.MAYAVI_ADMIN_KEY||process.env.CRON_SECRET||'';
  if(configured)return configured;
  const url=connectionString();
  return url?createHash('sha256').update(`mayavi-cron|${url}`).digest('hex'):'';
}
function internalAllowed(request){
  const configured=internalAccessKey();
  const supplied=request.headers.get('x-mayavi-internal-key')||'';
  return Boolean(configured&&supplied&&secureEqual(supplied,configured));
}
function access(request){
  const session=readSession(request);
  const internal=internalAllowed(request);
  return {session,internal,allowed:Boolean(session||internal)};
}
function canManageWeightMinus(session=null,internal=false){
  return Boolean(internal||session?.role==='admin');
}
function canViewOtherCountries(session=null,internal=false){
  return Boolean(internal||session?.role==='admin');
}
function shipmentType(value=''){
  const t=String(value||'').trim().toUpperCase();
  return t==='OTHER_COUNTRIES_IMPORT'?'OTHER_COUNTRIES_IMPORT':t==='OTHER_COUNTRIES'?'OTHER_COUNTRIES':t==='EXPORT'?'EXPORT':'IMPORT';
}
function isOtherCountries(data={}){
  return ['OTHER_COUNTRIES','OTHER_COUNTRIES_IMPORT'].includes(shipmentType(data?.shipmentType));
}
function dataForViewer(data={},session=null,internal=false){
  const out={...data};
  if(!canManageWeightMinus(session,internal)){
    delete out.weightMinus;
    delete out.weightMinusUpdatedAt;
    delete out.weightMinusUpdatedBy;
  }
  return out;
}
function safeData(row={},session=null,markEntry=false,internal=false){
  const awb=normalize(row.mawb||row.awb);
  if(!awb)throw new Error('Invalid MAWB.');
  const type=shipmentType(row.shipmentType);
  if(isOtherCountries({shipmentType:type})&&!canViewOtherCountries(session,internal))throw new Error('Admin authorization required for Other Countries.');
  let data={...row,mawb:`${awb.slice(0,3)}-${awb.slice(3)}`,shipmentType:type};
  data=sanitizeShipment(data,awb);
  delete data._dbUpdatedAt;
  if(markEntry&&session){
    data.enteredBy=String(session.displayName||session.username||'').trim();
    data.enteredByUsername=String(session.username||'').trim();
    data.enteredAt=data.enteredAt||new Date().toISOString();
  }
  return {awb,data};
}

export async function GET(request){
  try{
    const auth=access(request);if(!auth.allowed)return Response.json({ok:false,error:'Login required.'},{status:401});
    const sql=db();
    const rawRows=auth.session?.role==='haryana_admin'
      ? await sql`SELECT awb,data,version,updated_at,tracking_checked_at FROM mayavi_shipments WHERE COALESCE(data->>'shipmentType','IMPORT')='IMPORT' ORDER BY updated_at DESC`
      : canViewOtherCountries(auth.session,auth.internal)
      ? await sql`SELECT awb,data,version,updated_at,tracking_checked_at FROM mayavi_shipments ORDER BY updated_at DESC`
      : await sql`SELECT awb,data,version,updated_at,tracking_checked_at FROM mayavi_shipments WHERE COALESCE(data->>'shipmentType','IMPORT') NOT IN ('OTHER_COUNTRIES','OTHER_COUNTRIES_IMPORT') ORDER BY updated_at DESC`;
    const newestByAwb=new Map();
    for(const row of rawRows){
      const key=normalize(row.awb);
      if(key&&!newestByAwb.has(key))newestByAwb.set(key,row);
    }
    const rows=[...newestByAwb.values()].map(row=>({...row,data:dataForViewer(sanitizeShipment(row.data||{},row.awb),auth.session,auth.internal)}));
    return Response.json({ok:true,shared:true,count:rows.length,rows});
  }catch(e){
    return Response.json({ok:false,shared:false,error:e?.message||String(e)},{status:503});
  }
}

export async function POST(request){
  try{
    const auth=access(request);if(!auth.allowed)return Response.json({ok:false,error:'Login required.'},{status:401});
    const body=await request.json();
    const incoming=Array.isArray(body?.rows)?body.rows:(body?.row?[body.row]:[]);
    if(!incoming.length)return Response.json({ok:false,error:'No shipment rows supplied.'},{status:400});
    const markEntry=body?.markEntry===true&&!auth.internal;
    // Client ownership is operator-entered master data. Normal tracking refreshes,
    // company/goods edits and stale browser saves must never overwrite it.
    // Only an explicit authenticated client-edit request may change clientName/client.
    const allowClientUpdate=body?.allowClientUpdate===true&&Boolean(auth.internal||auth.session?.role==='admin'||auth.session?.role==='employee'||auth.session?.role==='haryana_admin');
    const sql=db();
    const saved=[];
    const weightMinusAllowed=canManageWeightMinus(auth.session,auth.internal);
    for(const row of incoming){
      const incomingAwb=normalize(row?.mawb||row?.awb);
      if(!incomingAwb)throw new Error('Invalid MAWB.');
      let rowForSave={...row};
      const [existingRow]=await sql`SELECT data FROM mayavi_shipments WHERE awb=${incomingAwb} LIMIT 1`;
      // CX tracking and stale browser saves may update only an existing master.
      // An explicit operator ADD (markEntry) is required to create a new CX master.
      // Without this guard, an in-flight refresh can recreate a just-deleted test MAWB.
      if(incomingAwb.startsWith('160')&&!existingRow&&!markEntry){
        return Response.json({ok:false,error:`CX MAWB ${incomingAwb} is not in shared masters. Refresh cannot recreate a deleted MAWB.`},{status:409});
      }
      if(auth.session?.role==='haryana_admin'&&(
        shipmentType(rowForSave.shipmentType)!=='IMPORT'||
        (existingRow&&shipmentType(existingRow.data?.shipmentType)!=='IMPORT'))){
        return Response.json({ok:false,error:'Haryana Admin can manage Import masters only.'},{status:403});
      }
      if((isOtherCountries(rowForSave)||isOtherCountries(existingRow?.data||{}))&&!canViewOtherCountries(auth.session,auth.internal)){
        return Response.json({ok:false,error:'Admin authorization required for Other Countries.'},{status:403});
      }
      if(incomingAwb.startsWith('160-'))rowForSave=preserveCathayFlight(existingRow?.data||{},rowForSave,incomingAwb);
      if(incomingAwb.startsWith('160-'))rowForSave=guardCathayFinalArrival(rowForSave);
      // Import part-load decisions belong to each physical movement; tracking
      // refreshes must never copy the first part's flags to all other parts.
      const supportsPartCustoms=incomingAwb.startsWith('141')||['065','098','176','312','229'].some(p=>incomingAwb.startsWith(p));
      if(supportsPartCustoms&&(!Array.isArray(rowForSave.partShipments)||!rowForSave.partShipments.length)
         &&Array.isArray(existingRow?.data?.partShipments)&&existingRow.data.partShipments.length>=2){
        rowForSave.partShipments=existingRow.data.partShipments;
      }
      if(Array.isArray(rowForSave.partShipments)){
        rowForSave.partShipments=mergePartMail(rowForSave.partShipments,existingRow?.data?.partShipments);
        if(supportsPartCustoms&&rowForSave.partShipments.length>=1){
          rowForSave.partShipments=mergePartCustoms(rowForSave.partShipments,existingRow?.data?.partShipments);
          if(rowForSave.partShipments.length>=2||
             (incomingAwb.startsWith('065')&&(rowForSave.partLoad===true||rowForSave.isPartLoad===true))){
            Object.assign(rowForSave,ekReceiptState(rowForSave));
          }
        }
      }
      // Air India: the client saves an entire row after Refresh. Never let an
      // old PART OFFLOAD • VERIFY display label overwrite verified physical
      // parts (e.g. 35 pcs departed + 6 pcs offloaded on the same MAWB).
      if(incomingAwb.startsWith('098-')&&rowForSave.airIndiaPartReconciled===true&&
        Array.isArray(rowForSave.partShipments)&&rowForSave.partShipments.length>=2){
        const physical=rowForSave.partShipments.filter(p=>p&&Number(p.pieces)>0);
        const master=Number(rowForSave.masterPieces||rowForSave.totalPieces||0);
        if(master>0&&physical.length===rowForSave.partShipments.length&&
          physical.reduce((n,p)=>n+Number(p.pieces||0),0)===master){
          const arrived=physical.filter(p=>p.arrivalIsActual===true&&
            String(p.status||'').toUpperCase()==='ARRIVED');
          const departed=physical.filter(p=>p.departureIsActual===true&&
            String(p.status||'').toUpperCase()==='DEPARTED');
          const offloaded=physical.filter(p=>String(p.status||'').toUpperCase()==='OFFLOADED');
          const count=physical.length;
          rowForSave.status=arrived.length?(arrived.length===count?'ARRIVED':'PART ARRIVED'):
            departed.length?(departed.length===count?'DEPARTED':'PART DEPARTED'):
            offloaded.length?(offloaded.length===count?'OFFLOADED':'PART OFFLOADED'):
            physical.some(p=>p.status==='MANIFESTED')?'MANIFESTED':'BOOKED';
          rowForSave.offloadReconciliationPending=false;
          rowForSave.arrivedPieces=String(arrived.reduce((n,p)=>n+Number(p.pieces||0),0));
          rowForSave.departedPieces=String(departed.reduce((n,p)=>n+Number(p.pieces||0),0));
          rowForSave.offloadedPieces=String(offloaded.reduce((n,p)=>n+Number(p.pieces||0),0));
        }
      }
       const hasWeightMinus=Object.prototype.hasOwnProperty.call(rowForSave,'weightMinus');
      if(!weightMinusAllowed||!hasWeightMinus){
        const existing=existingRow;
        if(existing?.data&&Object.prototype.hasOwnProperty.call(existing.data,'weightMinus')){
          rowForSave.weightMinus=existing.data.weightMinus;
          if(existing.data.weightMinusUpdatedAt!==undefined)rowForSave.weightMinusUpdatedAt=existing.data.weightMinusUpdatedAt;
          if(existing.data.weightMinusUpdatedBy!==undefined)rowForSave.weightMinusUpdatedBy=existing.data.weightMinusUpdatedBy;
        }else{
          delete rowForSave.weightMinus;
          delete rowForSave.weightMinusUpdatedAt;
          delete rowForSave.weightMinusUpdatedBy;
        }
      }
      const {awb,data}=safeData(rowForSave,auth.session,markEntry,auth.internal);
      // The two historic spellings refer to one customer. Standardize on
      // the saved master, including explicit client edits and stale browsers.
      const enteredClient=String(data.clientName||data.client||'').trim().toUpperCase().replace(/\s+/g,' ');
      if(enteredClient==='JFK SONU'||enteredClient==='SONU JFK'){
        data.clientName='SONU JFK';
        data.client='SONU JFK';
      }
      const checked=data.lastChecked?new Date(data.lastChecked):null;
      const [result]=await sql`
        INSERT INTO mayavi_shipments (awb,data,version,updated_at,tracking_checked_at)
        VALUES (${awb},${JSON.stringify(data)}::jsonb,1,now(),${checked})
        ON CONFLICT (awb) DO UPDATE SET
          data=(EXCLUDED.data || jsonb_build_object(
            'enteredBy',COALESCE(mayavi_shipments.data->>'enteredBy',EXCLUDED.data->>'enteredBy'),
            'enteredByUsername',COALESCE(mayavi_shipments.data->>'enteredByUsername',EXCLUDED.data->>'enteredByUsername'),
            'enteredAt',COALESCE(mayavi_shipments.data->>'enteredAt',EXCLUDED.data->>'enteredAt'),
            'clientName',CASE
              WHEN ${allowClientUpdate} THEN COALESCE(NULLIF(EXCLUDED.data->>'clientName',''),NULLIF(EXCLUDED.data->>'client',''),mayavi_shipments.data->>'clientName',mayavi_shipments.data->>'client','')
              ELSE COALESCE(NULLIF(mayavi_shipments.data->>'clientName',''),NULLIF(mayavi_shipments.data->>'client',''),EXCLUDED.data->>'clientName',EXCLUDED.data->>'client','')
            END,
            'client',CASE
              WHEN ${allowClientUpdate} THEN COALESCE(NULLIF(EXCLUDED.data->>'client',''),NULLIF(EXCLUDED.data->>'clientName',''),mayavi_shipments.data->>'client',mayavi_shipments.data->>'clientName','')
              ELSE COALESCE(NULLIF(mayavi_shipments.data->>'client',''),NULLIF(mayavi_shipments.data->>'clientName',''),EXCLUDED.data->>'client',EXCLUDED.data->>'clientName','')
            END,
            'bookingDate',COALESCE(NULLIF(EXCLUDED.data->>'bookingDate',''),mayavi_shipments.data->>'bookingDate',''),
            'bookingTime',COALESCE(NULLIF(EXCLUDED.data->>'bookingTime',''),mayavi_shipments.data->>'bookingTime',''),
            'bookingDateSource',COALESCE(NULLIF(EXCLUDED.data->>'bookingDateSource',''),mayavi_shipments.data->>'bookingDateSource',''),
            'flightNo',COALESCE(NULLIF(EXCLUDED.data->>'flightNo',''),mayavi_shipments.data->>'flightNo',''),
            'flightDate',COALESCE(NULLIF(EXCLUDED.data->>'flightDate',''),mayavi_shipments.data->>'flightDate',''),
            'origin',COALESCE(NULLIF(EXCLUDED.data->>'origin',''),mayavi_shipments.data->>'origin',''),
            'destination',COALESCE(NULLIF(EXCLUDED.data->>'destination',''),mayavi_shipments.data->>'destination',''),
            'pieces',COALESCE(NULLIF(EXCLUDED.data->>'pieces',''),mayavi_shipments.data->>'pieces',''),
            'bags',COALESCE(NULLIF(EXCLUDED.data->>'bags',''),mayavi_shipments.data->>'bags',''),
            'weight',COALESCE(NULLIF(EXCLUDED.data->>'weight',''),mayavi_shipments.data->>'weight',''),
            'departureDate',COALESCE(NULLIF(EXCLUDED.data->>'departureDate',''),mayavi_shipments.data->>'departureDate',''),
            'departureTime',COALESCE(NULLIF(EXCLUDED.data->>'departureTime',''),mayavi_shipments.data->>'departureTime',''),
            'arrivalDate',CASE WHEN EXCLUDED.data->>'arrivalVerifiedAbsent'='true' THEN '' ELSE COALESCE(NULLIF(EXCLUDED.data->>'arrivalDate',''),mayavi_shipments.data->>'arrivalDate','') END,
            'arrivalTime',CASE WHEN EXCLUDED.data->>'arrivalVerifiedAbsent'='true' THEN '' ELSE COALESCE(NULLIF(EXCLUDED.data->>'arrivalTime',''),mayavi_shipments.data->>'arrivalTime','') END,
            'scheduledArrivalDate',CASE WHEN LEFT(EXCLUDED.awb,3)='065' AND EXCLUDED.data->>'arrivalVerifiedAbsent'='true' THEN '' WHEN LEFT(EXCLUDED.awb,3)='900' AND EXCLUDED.data->>'airasiaLiveVerifiedAt' IS NOT NULL THEN COALESCE(EXCLUDED.data->>'scheduledArrivalDate','') ELSE COALESCE(NULLIF(EXCLUDED.data->>'scheduledArrivalDate',''),mayavi_shipments.data->>'scheduledArrivalDate','') END,
            'scheduledArrivalTime',CASE WHEN LEFT(EXCLUDED.awb,3)='065' AND EXCLUDED.data->>'arrivalVerifiedAbsent'='true' THEN '' WHEN LEFT(EXCLUDED.awb,3)='900' AND EXCLUDED.data->>'airasiaLiveVerifiedAt' IS NOT NULL THEN COALESCE(EXCLUDED.data->>'scheduledArrivalTime','') ELSE COALESCE(NULLIF(EXCLUDED.data->>'scheduledArrivalTime',''),mayavi_shipments.data->>'scheduledArrivalTime','') END,
            'goodsDescription',COALESCE(NULLIF(EXCLUDED.data->>'goodsDescription',''),mayavi_shipments.data->>'goodsDescription',''),
            'companyType',COALESCE(NULLIF(EXCLUDED.data->>'companyType',''),mayavi_shipments.data->>'companyType',''),
            'companyName',COALESCE(NULLIF(EXCLUDED.data->>'companyName',''),mayavi_shipments.data->>'companyName',''),
            'duplicateAlert',COALESCE((mayavi_shipments.data->>'duplicateAlert')::boolean,false),
            'duplicateCount',COALESCE((mayavi_shipments.data->>'duplicateCount')::integer,0),
            'duplicateAlertAt',COALESCE(mayavi_shipments.data->>'duplicateAlertAt','')
          )) || CASE
            WHEN LEFT(EXCLUDED.awb,3)='141' AND (
              (mayavi_shipments.data->>'arrivalIsActual'='true' AND COALESCE(mayavi_shipments.data->>'arrivalTime','')<>''
                AND (EXCLUDED.data->>'arrivalIsActual' IS DISTINCT FROM 'true'
                  OR COALESCE(EXCLUDED.data->>'arrivalTime','')='' OR COALESCE(EXCLUDED.data->>'arrivalDate','')=''))
              OR COALESCE(EXCLUDED.data->>'flydubaiLiveVerifiedAt','') < COALESCE(mayavi_shipments.data->>'flydubaiLiveVerifiedAt',''))
            THEN (SELECT COALESCE(jsonb_object_agg(key,value),'{}'::jsonb) FROM jsonb_each(mayavi_shipments.data)
              WHERE key=ANY(ARRAY['arrivalDate','arrivalTime','arrivalIsActual','arrivalTimeZone','arrivalEstimate',
                'arrivalVerifiedAbsent','arrivalTimeSource','mailTime','flightNo','destination','status','arrivalStation',
                'bags','pieces','weight','masterPieces','masterWeight','arrivedPieces','remainingPieces','partShipments',
                'partLoad','isPartLoad','flydubaiLiveVerifiedAt','flydubaiEvidence','weightSource']))
            WHEN LEFT(EXCLUDED.awb,3)='514' AND mayavi_shipments.data->>'arrivalIsActual'='true'
              AND (EXCLUDED.data->>'arrivalIsActual' IS DISTINCT FROM 'true'
                OR COALESCE(EXCLUDED.data->>'arrivalDate','')=''
                OR COALESCE(EXCLUDED.data->>'arrivalTime','')=''
                OR COALESCE(EXCLUDED.data->>'airArabiaLiveVerifiedAt','') < COALESCE(mayavi_shipments.data->>'airArabiaLiveVerifiedAt',''))
            THEN (SELECT COALESCE(jsonb_object_agg(key,value),'{}'::jsonb)
              FROM jsonb_each(mayavi_shipments.data)
              WHERE key=ANY(ARRAY['arrivalDate','arrivalTime','arrivalIsActual','arrivalTimeZone','arrivalEstimate',
                'arrivalVerifiedAbsent','arrivalTimeSource','mailTime','flightNo','destination','status','sourceStatus',
                'bags','pieces','weight','masterPieces','masterWeight','arrivedPieces','arrivedWeight','remainingPieces',
                'remainingWeight','partLoad','isPartLoad','airArabiaLiveVerifiedAt','source']))
            WHEN LEFT(EXCLUDED.awb,3)='057'
              AND COALESCE(mayavi_shipments.data->>'airFranceLiveVerifiedAt','')<>''
              AND COALESCE(EXCLUDED.data->>'airFranceLiveVerifiedAt','')<=COALESCE(mayavi_shipments.data->>'airFranceLiveVerifiedAt','')
            THEN (
              SELECT COALESCE(jsonb_object_agg(key,value),'{}'::jsonb)
              FROM jsonb_each(mayavi_shipments.data)
              WHERE key=ANY(ARRAY['status','source','flightNo','flightDate','origin','destination','via','pieces','bags','weight','departureDate','departureTime','departureOrigin','departureTimeZone','departureIsActual','arrivalDate','arrivalTime','arrivalTimeZone','arrivalIsActual','arrivalEstimate','arrivalVerifiedAbsent','arrivalTimeSource','scheduledArrivalDate','scheduledArrivalTime','scheduledArrivalTimeZone','finalFlightNo','finalFlightDate','flightSchedule','airFranceScheduledDepartureDate','airFranceScheduledDepartureTime','airFranceScheduledDepartureTimeZone','finalDepartureOrigin','finalDepartureDestination','finalDepartureIsActual','finalDepartureDate','finalDepartureTime','finalDepartureTimeZone','originDepartureDate','originDepartureTime','originDepartureTimeZone','airFranceLiveVerifiedAt','airFranceFinalLegVerified','lastChecked','officialTracker',
                'departureDestination','departureFlightNo','departureTimeSource','currentLocation',
                'scheduledArrivalTimeSource','airFranceOfficialSchedule','actualArrival','actualArrivalDate',
                'actualArrivalTime','actualArrivalTimeZone','eta','arrivedPieces','remainingPieces',
                'arrivedWeight','remainingWeight','totalPieces','totalWeight',
                'backendAutoRefresh','backendCronAttemptAt','backendCronVerifiedAt','backendCronSucceeded','backendCronError'])
            )
            -- CX/WY: a stale browser or failed client fetch must not replace
            -- a newer AWB-verified server tracking result. Preserve movement
            -- fields atomically at conflict time, while allowing operator
            -- edits (client, Mail, Customs, remarks, etc.) to be saved.
            WHEN LEFT(EXCLUDED.awb,3) IN ('160','910')
              AND COALESCE(mayavi_shipments.data->>'source','')<>''
              AND (
                COALESCE(EXCLUDED.data->>'source','')=''
                OR COALESCE(EXCLUDED.data->>'lastChecked','')<=COALESCE(mayavi_shipments.data->>'lastChecked','')
              )
            THEN (
              SELECT COALESCE(jsonb_object_agg(key,value),'{}'::jsonb)
              FROM jsonb_each(mayavi_shipments.data)
              WHERE key=ANY(ARRAY[
                'status','source','sourceStatus','statusSource',
                'flightNo','flightDate','origin','destination',
                'pieces','bags','weight','bookingDate','bookingTime','bookingDateSource',
                'departureDate','departureTime','departureIsActual',
                'departureTimeZone','departureTimeSource',
                'arrivalDate','arrivalTime','arrivalIsActual','arrivalEstimate',
                'arrivalTimeZone','arrivalTimeSource',
                'scheduledArrivalDate','scheduledArrivalTime','scheduledArrivalTimeZone',
                'cxBookingDetailsPending','cxBookingDetailsMessage',
                'lastChecked','trackingError','manualHint','liveTracking',
                'savedSnapshot','officialTracker',
                'via','transitAirport','transitArrivalDate','transitArrivalTime',
                'transitArrivalTimeZone','currentLocation','finalArrivalPending',
                'arrivalVerifiedAbsent','omanFinalDestination'
              ])
            )
            ELSE '{}'::jsonb
          END,
          version=mayavi_shipments.version+1,
          updated_at=now(),
          tracking_checked_at=CASE WHEN LEFT(EXCLUDED.awb,3) IN ('160','910')
            THEN GREATEST(mayavi_shipments.tracking_checked_at,EXCLUDED.tracking_checked_at)
            ELSE EXCLUDED.tracking_checked_at END
        RETURNING awb,data,version,updated_at,tracking_checked_at
      `;
      saved.push({...result,data:dataForViewer(sanitizeShipment(result.data||{},result.awb),auth.session,auth.internal)});
    }
    return Response.json({ok:true,shared:true,rows:saved});
  }catch(e){
    return Response.json({ok:false,shared:false,error:e?.message||String(e)},{status:503});
  }
}

export async function DELETE(request){
  try{
    const session=readSession(request);
    if(!session||!['admin','haryana_admin'].includes(session.role))return Response.json({ok:false,error:'Admin authorization required.'},{status:403});
    const awb=normalize(new URL(request.url).searchParams.get('awb')||'');
    if(!awb)return Response.json({ok:false,error:'Invalid MAWB.'},{status:400});
    const sql=db();
    const deleted=session.role==='haryana_admin'
      ?await sql`DELETE FROM mayavi_shipments WHERE awb=${awb} AND COALESCE(data->>'shipmentType','IMPORT')='IMPORT' RETURNING awb`
      :await sql`DELETE FROM mayavi_shipments WHERE awb=${awb} RETURNING awb`;
    if(!deleted.length)return Response.json({ok:false,error:'Import master not found or access denied.'},{status:404});
    return Response.json({ok:true,shared:true,awb});
  }catch(e){
    return Response.json({ok:false,shared:false,error:e?.message||String(e)},{status:503});
  }
}

/** Save one Mail flag without overwriting other part rows or shipment fields. */
export async function PATCH(request){
  try{
    const auth=access(request);
    if(!auth.allowed)return Response.json({ok:false,error:'Login required.'},{status:401});
    const body=await request.json();
    const awb=normalize(body?.mawb||body?.awb||'');
    // Operator-owned Import documentation flag. A targeted JSON patch
    // avoids overwriting tracking, Customs, Mail or another user's edits.
    if(body?.operation==='docsReceived'){
      if(!awb||typeof body?.docsReceived!=='boolean')
        return Response.json({ok:false,error:'Invalid Docs Received update.'},{status:400});
      const sql=db();
      const [existing]=await sql`SELECT data FROM mayavi_shipments WHERE awb=${awb} LIMIT 1`;
      if(!existing)return Response.json({ok:false,error:'Shipment not found. Refresh the dashboard.'},{status:404});
      if(!['IMPORT','OTHER_COUNTRIES_IMPORT'].includes(shipmentType(existing.data?.shipmentType)))
        return Response.json({ok:false,error:'Docs Received is available for Import only.'},{status:400});
      if(auth.session?.role==='haryana_admin'&&shipmentType(existing.data?.shipmentType)!=='IMPORT')
        return Response.json({ok:false,error:'Import masters only.'},{status:403});
      if(isOtherCountries(existing.data||{})&&!canViewOtherCountries(auth.session,auth.internal))
        return Response.json({ok:false,error:'Admin authorization required.'},{status:403});
      const checked=body.docsReceived,now=new Date().toISOString();
      const actor=String(auth.session?.displayName||auth.session?.username||'Operator');
      const patch={docsReceived:checked,docsReceivedAt:checked?now:'',docsReceivedBy:checked?actor:''};
      const [saved]=await sql`UPDATE mayavi_shipments
        SET data=data||${JSON.stringify(patch)}::jsonb,version=version+1,updated_at=now()
        WHERE awb=${awb}
        RETURNING awb,data,version,updated_at,tracking_checked_at`;
      return Response.json({ok:true,row:{...saved,
        data:dataForViewer(sanitizeShipment(saved.data||{},saved.awb),auth.session,auth.internal)}});
    }
    // A repeated MAWB alerts the ORIGINAL master throughout Mayavi, including
    // Active Masters in other open browser sessions. This SQL update touches
    // only alert metadata, never client, customs, carrier or account data.
    if(body?.operation==='markDuplicate'||body?.operation==='acknowledgeDuplicate'){
      if(!awb)return Response.json({ok:false,error:'Invalid MAWB.'},{status:400});
      if(!auth.internal&&!['admin','employee'].includes(auth.session?.role)){
        return Response.json({ok:false,error:'Operator authorization required.'},{status:403});
      }
      const sql=db();
      const [existing]=await sql`SELECT data FROM mayavi_shipments WHERE awb=${awb} LIMIT 1`;
      if(!existing)return Response.json({ok:false,error:'Original MAWB not found.'},{status:404});
      if(isOtherCountries(existing.data||{})&&!canViewOtherCountries(auth.session,auth.internal)){
        return Response.json({ok:false,error:'Admin authorization required.'},{status:403});
      }
      const mark=body.operation==='markDuplicate',now=new Date().toISOString();
      const [saved]=mark
        ?await sql`UPDATE mayavi_shipments
          SET data=jsonb_set(jsonb_set(jsonb_set(data,
            '{duplicateAlert}','true'::jsonb,true),
            '{duplicateCount}',to_jsonb(COALESCE((data->>'duplicateCount')::integer,0)+1),true),
            '{duplicateAlertAt}',to_jsonb(${now}::text),true),
            version=version+1,updated_at=now()
          WHERE awb=${awb}
          RETURNING awb,data,version,updated_at,tracking_checked_at`
        :await sql`UPDATE mayavi_shipments
          SET data=jsonb_set(data,'{duplicateAlert}','false'::jsonb,true),
            version=version+1,updated_at=now()
          WHERE awb=${awb}
          RETURNING awb,data,version,updated_at,tracking_checked_at`;
      return Response.json({ok:true,duplicateAlert:mark,
        row:{...saved,data:dataForViewer(sanitizeShipment(saved.data||{},saved.awb),auth.session,auth.internal)}});
    }
    const partKey=String(body?.partKey||'').trim();
    const partCustoms=body?.operation==='partCustoms'||body?.operation==='emiratesPartCustoms';
    const ekCustoms=body?.operation==='emiratesGroupCustoms';
    const kuwaitBulkMail=body?.operation==='kuwaitMasterMail';
    const kuwaitBulkCustoms=body?.operation==='kuwaitMasterCustoms';
    const kuwaitBulk=kuwaitBulkMail||kuwaitBulkCustoms;
    const supportedPart=Boolean(awb&&(awb.startsWith('141')||['065','072','098','176','312','229'].some(prefix=>awb.startsWith(prefix))));
    if(!awb||partKey.length>256||(
        ekCustoms ? (!awb.startsWith('176')||Boolean(partKey)||!body.group||typeof body.customsCleared!=='boolean') : kuwaitBulk
          ? (!awb.startsWith('229')||Boolean(partKey)||
             typeof (kuwaitBulkCustoms?body?.customsCleared:body?.mailSent)!=='boolean')
          : partCustoms
          ? (!supportedPart||!partKey||typeof body?.customsCleared!=='boolean')
          : typeof body?.mailSent!=='boolean'
      )){
      return Response.json({ok:false,error:'Invalid per-part update.'},{status:400});
    }
    const sql=db();
    for(let attempt=0;attempt<5;attempt++){
      const [previous]=await sql`SELECT awb,data,version,updated_at,tracking_checked_at FROM mayavi_shipments WHERE awb=${awb} LIMIT 1`;
      if(!previous)return Response.json({ok:false,error:'Shipment not found. Refresh the dashboard.'},{status:404});
      if(auth.session?.role==='haryana_admin'&&shipmentType(previous.data?.shipmentType)!=='IMPORT')return Response.json({ok:false,error:'Import masters only.'},{status:403});
      if(!['IMPORT','OTHER_COUNTRIES_IMPORT'].includes(shipmentType(previous.data?.shipmentType))){
        return Response.json({ok:false,error:'Mail is only available for Import.'},{status:400});
      }
      if(isOtherCountries(previous.data)&&!canViewOtherCountries(auth.session,auth.internal)){
        return Response.json({ok:false,error:'Admin authorization required.'},{status:403});
      }
      const date=new Date().toISOString();
      const updated={...previous.data};
      if(ekCustoms){
        const next=setEmiratesCustoms(previous.data,body.group,body.customsCleared,date,
          String(auth.session?.displayName||auth.session?.username||'Operator'));
        if(!next)return Response.json({ok:false,error:'Verify Emirates arrival and Mail YES. Refresh the load.'},{status:409});
        if(next===previous.data)return Response.json({ok:true,row:{...previous,data:dataForViewer(sanitizeShipment(previous.data,awb),auth.session,auth.internal)}});
        Object.assign(updated,next);
      }else if(body.operation==='emiratesGroupMail'){
        const grouped=awb.startsWith('176')&&!partKey&&shipmentType(updated.shipmentType)==='IMPORT'
          &&setEmiratesMail({...updated,mawb:awb},body.group,body.mailSent,date);
        if(!grouped)return Response.json({ok:false,error:'Emirates load changed. Refresh and check the parts.'},{status:409});
        updated.mailSent=grouped.mailSent;
        updated.mailUpdatedAt=date;
        updated.partShipments=grouped.partShipments;
      }else if(kuwaitBulk){
        // A full KU cargo DEP is one operator-visible master, yet historical
        // physical parts retain their IDs, weights, timestamps and notes.
        // Validate again during each compare-and-swap retry.
        if(!consolidatedKuwaitDeparture(updated)){
          return Response.json({ok:false,error:'Kuwait load no longer consolidated. Refresh and select the physical part.'},{status:409});
        }
        const date=new Date().toISOString();
        const actor=String(auth.session?.displayName||auth.session?.username||'Operator');
        if(kuwaitBulkCustoms&&body.customsCleared===true&&updated.partShipments.some(p=>p.mailSent!==true)){
          return Response.json({ok:false,error:'Select Mail YES before Customs Clear.'},{status:409});
        }
        if(kuwaitBulkMail){
          updated.mailSent=body.mailSent;updated.mailUpdatedAt=date;
          updated.partShipments=updated.partShipments.map(p=>({...p,mailSent:body.mailSent,mailUpdatedAt:date}));
        }else{
          updated.customsCleared=body.customsCleared;
          updated.customsClearedAt=body.customsCleared?date:'';
          updated.customsClearedBy=body.customsCleared?actor:'';
          updated.partShipments=updated.partShipments.map(p=>({...p,
            customsCleared:body.customsCleared,customsClearedAt:body.customsCleared?date:'',
            customsClearedBy:body.customsCleared?actor:''}));
        }
      }else if(partKey){
        if(emiratesArrival(updated))return Response.json({ok:false,error:'Complete Emirates load. Refresh and use the master row.'},{status:409});
        if(!Array.isArray(updated.partShipments)){
          return Response.json({ok:false,error:'Part shipment changed. Refresh and try again.'},{status:409});
        }
        if(partCustoms){
          const target=customsTarget(updated.partShipments,partKey,body.customsCleared);
          if(!target)return Response.json({ok:false,error:'Part changed. Refresh and select one physical part.'},{status:409});
          if((target.part.customsCleared===true)===body.customsCleared){
            return Response.json({ok:true,row:{...previous,data:dataForViewer(sanitizeShipment(previous.data,awb),auth.session,auth.internal)}});
          }
          if(body.solePending && customsTarget(updated.partShipments,'',body.customsCleared)?.id!==partKey){
            return Response.json({ok:false,error:'Pending parts changed. Refresh and check the load.'},{status:409});
          }
        }
        let matches=0,withoutMailYes=false;
        updated.partShipments=updated.partShipments.map((part,index)=>{
          if(partIdentity(part,index)!==partKey)return part;
          matches++;
          if(partCustoms&&body.customsCleared===true&&!awb.startsWith('065-')&&part.mailSent!==true){
            withoutMailYes=true;
            return part;
          }
          return partCustoms
            ? {...part,customsCleared:body.customsCleared,
                customsClearedAt:body.customsCleared?date:'',
                customsClearedBy:body.customsCleared?String(auth.session?.displayName||auth.session?.username||'Operator'):''}
            : {...part,mailSent:body.mailSent,mailUpdatedAt:date};
        });
        if(matches!==1){
          return Response.json({ok:false,error:'Part movement changed. Refresh and try again.'},{status:409});
        }
        if(partCustoms){
          if(withoutMailYes)return Response.json({ok:false,error:'Please select Mail YES for this part before Customs Clear.'},{status:409});
          const saudiaSingle=(awb.startsWith('065')||awb.startsWith('141'))&&updated.partShipments.length===1&&
            (updated.partLoad===true||updated.isPartLoad===true);
          if(updated.partShipments.length<2&&!saudiaSingle)
            return Response.json({ok:false,error:'This is not a split shipment.'},{status:409});
          updated.customsCleared=false;
          updated.customsClearedAt='';
          updated.customsClearedBy='';
        }
      }else{
        if(partCustoms)return Response.json({ok:false,error:'Part ID required.'},{status:400});
        if(Array.isArray(updated.partShipments)&&updated.partShipments.length>1){
          return Response.json({ok:false,error:'Select a specific part row to update Mail.'},{status:409});
        }
        updated.mailSent=body.mailSent;
        updated.mailUpdatedAt=date;
      }
      const [saved]=await sql`
        UPDATE mayavi_shipments
        SET data=${JSON.stringify(updated)}::jsonb,version=version+1,updated_at=now()
        WHERE awb=${awb} AND version=${previous.version}
        RETURNING awb,data,version,updated_at,tracking_checked_at
      `;
      if(saved){
        return Response.json({ok:true,row:{...saved,data:dataForViewer(sanitizeShipment(saved.data||{},saved.awb),auth.session,auth.internal)}});
      }
    }
    return Response.json({ok:false,error:'Shipment changed during the save. Try again.'},{status:409});
  }catch(e){
    return Response.json({ok:false,error:e?.message||String(e)},{status:503});
  }
}
