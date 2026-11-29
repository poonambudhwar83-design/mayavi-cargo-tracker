import { neon } from '@neondatabase/serverless';
import { createHash } from 'node:crypto';
import { readSession } from '../../../lib/mayaviAuth.js';
import { trackCathay } from '../../../lib/cathay.js';
import { preserveCathayFlight } from '../../../lib/cathayPreserve.js';
import { guardCathayFinalArrival } from '../../../lib/cathayFinalArrival.js';
import { positiveBritishKg, trackBritishWeight } from '../../../lib/britishWeight.js';
import { trackBritishEntry } from '../../../lib/britishEntry.js';
import { trackSaudiaDirect } from '../../../lib/saudiaDirect.js';
import { applySaudiaPartFlightEtas } from '../../../lib/saudiaPartEta.js';
import { reconcileSaudiaPhysicalParts } from '../../../lib/saudiaPhysicalParts.js';
import { resolveSaudiaArrivedMasterFlight } from '../../../lib/saudiaArrivedMasterFlight.js';
import { guardSaudiaFromLatestSal, enforceSaudiaArrivalEvidence } from '../../../lib/saudiaTransitGuard.js';
import { trackTurkish } from '../../../lib/turkish.js';
import { trackTurkishTrackingOne } from '../../../lib/turkishTrackingOne.js';
import { trackTurkishFreight } from '../../../lib/turkishFreight.js';
import { trackLufthansa } from '../../../lib/lufthansa.js';
import { trackQatar } from '../../../lib/qatar.js';
import { trackEmirates } from '../../../lib/emirates.js';
import { trackAirIndia } from '../../../lib/airIndia.js';
import { reconcileAirIndiaPartialOffload } from '../../../lib/airIndiaOffloadReconcile.js';
import { reconcileAirIndiaPartLoads } from '../../../lib/airIndiaPartLoads.js';
import { trackAirArabia } from '../../../lib/airArabia.js';
import { trackAirArabiaGuest } from '../../../lib/airArabiaTrackingOne.js';
import { trackOman } from '../../../lib/oman.js';
import { trackFlydubai } from '../../../lib/flydubai.js';
import { trackKuwait } from '../../../lib/kuwait.js';
import { kuwaitPartLoadFromActivity } from '../../../lib/kuwaitPartLoads.js';
import { kuwaitDatedArrivalEta, applyKuwaitDatedEta } from '../../../lib/kuwaitFlightEta.js';
import { reconcileKuwaitMasterEvents } from '../../../lib/kuwaitMasterEvents.js';
import { markKuwaitAircraftDeparture } from '../../../lib/kuwaitAircraftDeparture.js';
import { trackGulfAir } from '../../../lib/gulfAir.js';
import { trackGulfAirParcels } from '../../../lib/gulfAirParcels.js';
import { trackVirgin } from '../../../lib/virgin.js';
import { trackIndigo } from '../../../lib/indigo.js';
import { trackAirAsia } from '../../../lib/airAsia.js';
import { trackKlm } from '../../../lib/klm.js';
import { trackAirFrance } from '../../../lib/airFrance.js';
import { trackEthiopian } from '../../../lib/ethiopian.js';
import { markEthiopianReschedulePending } from '../../../lib/ethiopianReschedule.js';
import { trackThai } from '../../../lib/thai.js';
import { trackMalaysia } from '../../../lib/malaysia.js';
import { trackMalaysiaTrackingOne } from '../../../lib/malaysiaTrackingOne.js';
import { trackVietnam } from '../../../lib/vietnam.js';
import { trackVietnamFreight } from '../../../lib/vietnamFreight.js';
import { trackWithTrackingMore } from '../../../lib/trackingmore.js';
import { trackWithBrowser } from '../../../lib/browserTracker.js';
import { trackEtihad } from '../../../lib/etihad.js';
import { readTrackingScreenshot } from '../../../lib/screenshotOcr.js';
import { normalizeMawb, airlineForMawb, CONFIGURED_PREFIXES } from '../../../lib/airlines.js';
import { trackFlightStatusSnapshot, trackFlightArrivalEstimate, trackFlightScheduleFast } from '../../../lib/flightStatusSnapshot.js';
import { acceptAirIndiaDatedEta, flightInfoAirIndiaEta, latestAirIndiaEventDate } from '../../../lib/airIndiaScheduleEta.js';
import { parseAirIndiaTrackingView, recentAirIndiaTrackingEta } from '../../../lib/airIndiaTrackingView.js';
import { normalizeShipmentTimesToIst } from '../../../lib/exportIst.js';
import { mergePartMail, mergePartCustoms, mergeEmiratesPartCustoms } from '../../../lib/partMail.js';
import { safeAirlineMovementPatch } from '../../../lib/activeAirlineCron.js';

export const runtime='nodejs';
export const dynamic='force-dynamic';
export const maxDuration=300;
const VERSION='3.9.42-fz141-flight-eta';
const MONTH={JAN:'01',FEB:'02',MAR:'03',APR:'04',MAY:'05',JUN:'06',JUL:'07',AUG:'08',SEP:'09',OCT:'10',NOV:'11',DEC:'12'};
const pad=v=>String(v).padStart(2,'0');
const INDIGO_VERIFIED_FLIGHT_ARRIVALS={
  // Immutable historical flight result verified against the dated FR24 history.
  // Keep route in the key so a reused flight number cannot affect another leg.
  '6E64|2026-09-29|JED|DEL':{arrivalDate:'2026-09-29',arrivalTime:'10:34',arrivalTimeZone:'IST',source:'Verified FR24 historical landing'}
};
function canonicalFlightNo(value=''){
  return String(value||'').toUpperCase().replace(/[^A-Z0-9]/g,'').replace(/^([A-Z0-9]{2})0+(\d+)$/,'$1$2');
}
function plusIsoDays(date='',days=1){
  const m=String(date||'').match(/^(20\d{2})-(\d{2})-(\d{2})$/);if(!m)return'';
  const d=new Date(Date.UTC(Number(m[1]),Number(m[2])-1,Number(m[3])+days));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth()+1)}-${pad(d.getUTCDate())}`;
}
function istWallClockMs(date='',time=''){
  if(!/^20\d{2}-\d{2}-\d{2}$/.test(String(date||''))||!/^\d{2}:\d{2}$/.test(String(time||'')))return NaN;
  return Date.parse(`${date}T${time}:00+05:30`);
}
function persistedHandoverTime(date='',time=''){
  const dm=String(date||'').match(/^(20\d{2})-(\d{2})-(\d{2})$/),tm=String(time||'').match(/^(\d{1,2}):(\d{2})$/);
  if(!dm||!tm)return'';
  const d=new Date(Number(dm[1]),Number(dm[2])-1,Number(dm[3]),Number(tm[1]),Number(tm[2]),0,0);
  if(!Number.isFinite(d.getTime()))return'';
  d.setHours(d.getHours()-5);
  let h=d.getHours(),suffix=h>=12?'PM':'AM';h=h%12||12;
  return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())} ${h}:${pad(d.getMinutes())} ${suffix}`;
}

function trackingDbUrl(){
  return process.env.DATABASE_URL||process.env.POSTGRES_URL||process.env.NEON_DATABASE_URL||process.env.DATABASE_URL_UNPOOLED||'';
}
function trackInternalKey(){
  const configured=process.env.MAYAVI_ADMIN_KEY||process.env.CRON_SECRET||'';
  if(configured)return configured;
  const url=trackingDbUrl();
  return url?createHash('sha256').update(`mayavi-cron|${url}`).digest('hex'):'';
}
function trackInternalAllowed(request){
  const configured=trackInternalKey();
  const supplied=request?.headers?.get('x-mayavi-internal-key')||'';
  return Boolean(configured&&supplied&&configured===supplied);
}
async function privateTrackingBlocked(request,mawb=''){
  const url=trackingDbUrl();if(!url)return false;
  const awb=String(mawb||'').replace(/\D/g,'');if(!awb)return false;
  try{
    const sql=neon(url);
    const rows=await sql`SELECT data->>'shipmentType' AS shipment_type FROM mayavi_shipments WHERE awb=${awb} LIMIT 1`;
    const session=readSession(request);
    const type=String(rows?.[0]?.shipment_type||'IMPORT').toUpperCase();
    if(session?.role==='haryana_admin')return Boolean(rows?.length&&type!=='IMPORT');
    if(type!=='OTHER_COUNTRIES')return false;
    return !(session?.role==='admin'||trackInternalAllowed(request));
  }catch{return false}
}
async function loadStoredTrackingFallback(mawb=''){
  const url=trackingDbUrl();if(!url)return{};
  const awb=String(mawb||'').replace(/\D/g,'');if(!awb)return{};
  try{
    const sql=neon(url);
    const rows=await sql`SELECT data FROM mayavi_shipments WHERE awb=${awb} LIMIT 1`;
    return rows?.[0]?.data||{};
  }catch{return{};}
}

async function persistBritishWeight(mawb,verified){
 const url=trackingDbUrl();const awb=String(mawb).replace(/\D/g,'');
 const weight=positiveBritishKg(verified?.weight);
 if(!url||!/^125\d{8}$/.test(awb)||!weight||normalizeMawb(verified?.mawb)!==mawb||!verified?.baWeightVerifiedAt)return false;
 const sql=neon(url);
 const rows=await sql`UPDATE mayavi_shipments SET data=data||jsonb_build_object('weight',${weight}::text,'weightSource',${verified.weightSource}::text,'baWeightVerifiedAt',${verified.baWeightVerifiedAt}::text),version=version+1,updated_at=now()
 WHERE awb=${awb} AND data->>'shipmentType'='EXPORT' AND COALESCE(NULLIF(TRIM(data->>'weight'),''),'0') IN ('0','0.0','0.00') RETURNING awb`;
 return Boolean(rows?.length);
}
async function britishWeightOnly(mawb){
 const saved=await loadStoredTrackingFallback(mawb);
 if(saved.shipmentType!=='EXPORT')return Response.json({ok:false,error:'Existing BA export master required'},{status:404});
 if(positiveBritishKg(saved.weight))return Response.json({ok:true,mawb,weight:saved.weight,alreadyPresent:true,serverSaved:false});
 const v=await trackBritishWeight(mawb);
 if(!v.ok)return Response.json({ok:false,mawb,trackingError:v.reason},{status:503});
 const serverSaved=await persistBritishWeight(mawb,v);
 return Response.json({...v,serverSaved,liveTracking:true});
}

async function persistAirIndiaVirginResult(mawb,shipment={}){
  if(!(mawb.startsWith('072-')||mawb.startsWith('065-')||mawb.startsWith('071-')||mawb.startsWith('074-')||mawb.startsWith('160-')||mawb.startsWith('098-')||mawb.startsWith('157-')||mawb.startsWith('232-')||mawb.startsWith('235-')||mawb.startsWith('312-')||mawb.startsWith('607-')||mawb.startsWith('932-')||mawb.startsWith('738-')||mawb.startsWith('807-')||mawb.startsWith('229-')||mawb.startsWith('141-')||mawb.startsWith('900-')||mawb.startsWith('910-')||mawb.startsWith('057-')||mawb.startsWith('514-')))return{saved:false,skipped:true};
  const url=trackingDbUrl();if(!url)return{saved:false,reason:'NO_DATABASE_URL'};
  const awb=String(mawb).replace(/\D/g,'');
  const sql=neon(url);
  // Tracking refresh owns movement data, but the operator owns Mail YES/NO.
  // Preserve the saved per-part mail choice when fresh tracking rebuilds partShipments.
  let tracked={...shipment};
  if(Array.isArray(tracked.partShipments)){
    const existing=await sql`SELECT data FROM mayavi_shipments WHERE awb=${awb} LIMIT 1`;
    const savedParts=Array.isArray(existing?.[0]?.data?.partShipments)?existing[0].data.partShipments:[];
    // Operator Mail/Customs choices persist by stable physical-part identity.
    tracked.partShipments=mergePartMail(tracked.partShipments,savedParts);
    if((mawb.startsWith('072-')||mawb.startsWith('065-')||mawb.startsWith('098-')||mawb.startsWith('312-')||mawb.startsWith('229-'))&&tracked.partShipments.length>=2){
      tracked.partShipments=mergePartCustoms(tracked.partShipments,savedParts);
      tracked.customsCleared=false;
      tracked.customsClearedAt='';
      tracked.customsClearedBy='';
    }
  }
  if((mawb.startsWith('098-')||mawb.startsWith('157-')||mawb.startsWith('232-')||mawb.startsWith('235-')||mawb.startsWith('312-')||mawb.startsWith('607-')||mawb.startsWith('932-')||mawb.startsWith('738-'))&&tracked.departureDate&&tracked.departureTime){
    tracked.handoverTime=persistedHandoverTime(tracked.departureDate,tracked.departureTime);
  }
  if(mawb.startsWith('160-')){
    const existingCx=await sql`SELECT data FROM mayavi_shipments WHERE awb=${awb} LIMIT 1`;
    tracked=preserveCathayFlight(existingCx?.[0]?.data||{},tracked,mawb);
    tracked=guardCathayFinalArrival(tracked);
  }
  const clearStaleArrival=tracked.arrivalVerifiedAbsent===true;
  const patch={...tracked,mawb,lastChecked:new Date().toISOString(),trackingError:'',manualHint:''};
  const airIndiaClearableFields=new Set(['departureDate','departureTime','departureEvidence','offloadEvidence','offloadStation','arrivalDate','arrivalTime','scheduledArrivalDate','scheduledArrivalTime']);
  for(const key of Object.keys(patch)){
    const value=patch[key];
    // A successful, verified CX lookup must clear a previous failed lookup.
    // Keep deliberate empty strings for these two CX-only operational fields.
    if(value===''||value===null||value===undefined){
      if(mawb.startsWith('098-')&&['MANIFESTED','BUILD UP','EXECUTED','ACCEPTED','FREIGHT ON HAND'].includes(tracked.status)&&airIndiaClearableFields.has(key)&&value==='')continue;
      if(mawb.startsWith('160-')&&(key==='trackingError'||key==='manualHint')&&value==='')continue;
      delete patch[key];
    }
  }
  // AF: refresh explicit final-leg evidence; never retain earlier leg as final departure.
  if(mawb.startsWith('057')&&tracked.airFranceLiveVerifiedAt&&tracked.airFranceFinalLegVerified){
    for(const key of ['finalDepartureOrigin','finalDepartureDestination','finalDepartureIsActual','finalDepartureDate','finalDepartureTime','finalDepartureTimeZone'])if(Object.hasOwn(tracked,key))patch[key]=tracked[key];
    if(tracked.arrivalEstimate===true&&tracked.scheduledArrivalDate&&tracked.scheduledArrivalTime){
      patch.arrivalDate=tracked.scheduledArrivalDate;patch.arrivalTime=tracked.scheduledArrivalTime;
      patch.arrivalTimeZone=tracked.scheduledArrivalTimeZone||'IST';patch.arrivalVerifiedAbsent=false;patch.arrivalIsActual=false;
    }
  }
  // Flydubai: do not retain an old, unverified gross weight after successful
  // AWB-matched live tracking. Await Show Details or complete RCF master kg.
  // This deliberately affects prefix 141 only; operator flags are untouched.
  if(mawb.startsWith('141-')&&tracked.flydubaiLiveVerifiedAt&&!tracked.weightSource){
    patch.weight='';
    patch.masterWeight='';
    patch.weightSource='';
  }
  // FZ only: a confirmed final cargo RCF may omit the actual clock.
  // Clear the old ETA rather than mislabelling it as the actual arrival time.
  if(mawb.startsWith('141-')&&tracked.flydubaiEvidence?.finalArrivalConfirmed===true&&!tracked.arrivalTime){
    patch.arrivalTime='';
  }
  if(clearStaleArrival){
    patch.arrivalDate='';
    patch.arrivalTime='';
    patch.arrivalIsActual=false;
    patch.arrivalTimeZone='IST';
    patch.arrivalTimeSource=mawb.startsWith('071-')&&shipment.status==='RESCHEDULED'
      ?'Previous ETA expired; waiting for confirmed revised Ethiopian final-flight ETA'
      :'Official refresh returned no current arrival; stale value cleared';
  }
  // A confirmed complete Delhi cargo ARR replaces stale JED transit
  // metadata in persistent storage. Empty transitAirport must be written
  // explicitly; the generic patch sanitizer otherwise drops blank values.
  if(mawb.startsWith('065-')&&tracked.status==='ARRIVED'&&
    tracked.arrivalIsActual===true&&
    /^(ARR|DLV)$/.test(String(tracked.sourceStatus||'').toUpperCase())&&
    String(tracked.airport||'').toUpperCase()===String(tracked.destination||'').toUpperCase()&&
    Number(tracked.totalPieces)>0&&Number(tracked.arrivedPieces)>=Number(tracked.totalPieces)){
    patch.currentLocation=tracked.destination;
    patch.transitAirport='';
    patch.finalFlightSourceStatus=tracked.sourceStatus;
    patch.arrivalVerifiedAbsent=false;
    patch.finalArrivalPending=false;
    patch.saudiaArrivalStage='ACTUAL';
  }
  if(mawb.startsWith('098-')){
    patch.offloadReconciliationPending=tracked.status==='PART OFFLOADED';
    if(/OFFLOAD/.test(String(tracked.status||''))){
      // A newer partial offload supersedes any stale departure ETA/timestamp.
      patch.departureDate='';patch.departureTime='';patch.departureIsActual=false;
    }else if(tracked.airIndiaPartReconciled===true&&
      Array.isArray(tracked.partShipments)&&
      tracked.partShipments.some(part=>String(part.status||'').toUpperCase()==='OFFLOADED')){
      // PART DEPARTED can coexist with a separate verified OFFLOADED part.
      // Preserve its physical quantity during storage; do not overwrite 6
      // offloaded pieces with zero just because 35 other pieces departed.
      patch.offloadedPieces=String(tracked.partShipments
        .filter(part=>String(part.status||'').toUpperCase()==='OFFLOADED')
        .reduce((n,part)=>n+Number(part.pieces||0),0));
      patch.offloadedWeight='';
      patch.offloadedWeightUnknown=true;
      patch.offloadEvidence=tracked.partShipments
        .filter(part=>String(part.status||'').toUpperCase()==='OFFLOADED')
        .map(part=>part.activityEvidence||'').filter(Boolean).join(' || ');
    }else{
      // After a fresh manifest/departure/arrival, don't retain old offload flags.
      patch.offloadedPieces='0';patch.offloadedWeight='0';
      patch.offloadedWeightUnknown=false;patch.departureReportedPieces='';
      patch.offloadEvidence='';patch.offloadStation='';
    }
  }
  const rows=await sql`
    UPDATE mayavi_shipments
    SET data=data || ${JSON.stringify(patch)}::jsonb,
        version=version+1,
        updated_at=now(),
        tracking_checked_at=now()
    WHERE awb=${awb}
    RETURNING awb
  `;
  return{saved:Boolean(rows?.length)};
}


/**
 * Emirates is an independently split cargo movement: the operator's Mail and
 * Customs flags belong to each physical part, while the official source owns
 * each physical part's arrival timestamps. The dashboard may be closed when
 * the second part lands; persist confirmed EK movement directly to shared DB.
 *
 * CAS prevents racing a user's Customs/Mail click with a tracking refresh.
 * Other airlines and user-entered master metadata are never altered here.
 */
async function persistEmiratesSplitResult(mawb,shipment={}){
  if(!mawb.startsWith('176-')||!Array.isArray(shipment.partShipments)||
    shipment.partShipments.length<2||!shipment.partShipments.some(p=>p.arrivalIsActual===true&&p.arrivalDate&&p.arrivalTime))
    return{saved:false,skipped:true};
  const url=trackingDbUrl();if(!url)return{saved:false,reason:'NO_DATABASE_URL'};
  const sql=neon(url),awb=String(mawb).replace(/\D/g,'');
  const keys=['carrierCode','airlineName','origin','destination','via',
    'bags','pieces','weight','totalPieces','totalWeight','arrivedPieces',
    'arrivedWeight','pendingPieces','pendingWeight','isPartLoad','partLoad',
    'status','arrivalDate','arrivalTime','arrivalIsActual','arrivalEstimate',
    'arrivalTimeZone','arrivalTimeSource','flightNo','flightDate',
    'bookingDate','bookingTime','bookingDateSource','loadStatus','discrepancy',
    'arrivalEvidence','scheduledArrivalDate','scheduledArrivalTime','source'];
  for(let attempt=0;attempt<5;attempt++){
    const [current]=await sql`SELECT data,version FROM mayavi_shipments WHERE awb=${awb} LIMIT 1`;
    if(!current)return{saved:false,reason:'MAWB_NOT_REGISTERED'};
    const old=current.data||{};
    if(String(old.shipmentType||'IMPORT').toUpperCase()!=='IMPORT')return{saved:false,reason:'NON_IMPORT'};
    const updated={...old};
    for(const k of keys){
      const value=shipment[k];
      if(value!==undefined&&value!==null&&value!=='')updated[k]=value;
    }
    updated.partShipments=mergeEmiratesPartCustoms(
      mergePartMail(shipment.partShipments,old.partShipments||[]),
      old.partShipments||[]);
    // Old whole-master flag was incorrectly clearing both physical parts.
    updated.customsCleared=false;
    updated.customsClearedAt='';
    updated.customsClearedBy='';
    updated.lastChecked=new Date().toISOString();
    updated.trackingError='';
    updated.manualHint='';
    const [saved]=await sql`
      UPDATE mayavi_shipments
      SET data=${JSON.stringify(updated)}::jsonb,
          version=version+1,updated_at=now(),tracking_checked_at=now()
      WHERE awb=${awb} AND version=${current.version}
      RETURNING awb`;
    if(saved)return{saved:true};
  }
  return{saved:false,reason:'CONCURRENT_UPDATE'};
}

/**
 * Verified EK movements must persist for non-split masters, not only split ARR.
 * The CAS and movement-only patch preserve client, Mail, Customs and charges.
 */
async function persistEmiratesLiveResult(mawb,shipment={},officialAwbMatched=false){
  // Save a verified Emirates shipment even when it has only one physical load.
  // Older code only persisted split loads with an actual arrival timestamp.
  if(!mawb.startsWith('176-')||officialAwbMatched!==true||
     normalizeMawb(shipment.mawb)!==mawb||
     !String(shipment.source||'').includes('Emirates eSkyCargo'))
    return{saved:false,reason:'EK_OFFICIAL_AWB_NOT_VERIFIED'};
  if(!concrete(shipment)||!shipment.status||shipment.status==='TRACKING')
    return{saved:false,reason:'EK_NO_VERIFIED_MOVEMENT'};
  const freshParts=Array.isArray(shipment.partShipments)?shipment.partShipments:[];
  if(freshParts.length>=2&&freshParts.some(p=>
    p.arrivalIsActual===true&&p.arrivalDate&&p.arrivalTime))
    return persistEmiratesSplitResult(mawb,shipment);
  const url=trackingDbUrl();
  if(!url)return{saved:false,reason:'NO_DATABASE_URL'};
  const sql=neon(url),awb=mawb.replace(/\D/g,'');
  for(let attempt=0;attempt<5;attempt++){
    const [current]=await sql`SELECT data,version FROM mayavi_shipments WHERE awb=${awb} LIMIT 1`;
    if(!current)return{saved:false,reason:'MAWB_NOT_REGISTERED'};
    const stored=current.data||{};
    const patch=safeAirlineMovementPatch(stored,shipment);
    if(!patch)return{saved:false,reason:'EK_NO_MOVEMENT_PATCH'};
    const preserveActual=stored.arrivalIsActual===true&&shipment.arrivalIsActual!==true;
    for(const key of ['arrivalEvidence','loadStatus','discrepancy',
      'pendingPieces','pendingWeight','source']){
      const value=shipment[key];
      if(value===null||value===undefined||value==='')continue;
      if(preserveActual&&key==='arrivalEvidence')continue;
      patch[key]=value;
    }
    if(freshParts.length>=2){
      const oldParts=Array.isArray(stored.partShipments)?stored.partShipments:[];
      patch.partShipments=mergeEmiratesPartCustoms(
        mergePartMail(freshParts,oldParts),oldParts);
    }else{
      // An aggregate result must not destroy the physical part ledger.
      delete patch.partShipments;
    }
    patch.lastChecked=new Date().toISOString();
    patch.trackingError='';
    patch.manualHint='';
    const saved=await sql`UPDATE mayavi_shipments
      SET data=data||${JSON.stringify(patch)}::jsonb,
          version=version+1,updated_at=now(),tracking_checked_at=now()
      WHERE awb=${awb} AND version=${current.version} RETURNING awb`;
    if(saved?.length)return{saved:true};
  }
  return{saved:false,reason:'CONCURRENT_UPDATE'};
}

function concrete(s={}){
  return Boolean((s.origin&&s.destination)||s.bags||s.pieces||s.weight||s.flightNo||s.bookingDate||s.arrivalDate||s.arrivalTime);
}
function airportCode(value=''){const m=String(value||'').toUpperCase().match(/\b([A-Z]{3})\b/);return m?.[1]||''}
function movementStation(shipment={}){
  for(const value of [shipment.arrivalStation,shipment.arrivalAirport,shipment.currentLocation,shipment.lastLocation,shipment.eventStation,shipment.deliveryStation,shipment.airport,shipment.location]){
    const code=airportCode(value);if(code)return code;
  }
  return'';
}
function explicitVia(shipment={}){
  const origin=airportCode(shipment.origin),destination=airportCode(shipment.destination);
  for(const value of [shipment.via,shipment.transitAirport,shipment.routeVia,shipment.connectionAirport,shipment.hub,shipment.departureDestination]){
    const code=airportCode(value);if(code&&code!==origin&&code!==destination)return code;
  }
  return'';
}
function guardFinalDestinationArrival(shipment={}){
  const out={...shipment};
  const s=String(out.status||'').toUpperCase();
  const arrived=/ARRIVED|DESTINATION|LANDED|\bRCF\b/.test(s)&&!s.includes('PART ARRIVED');
  if(!arrived)return out;
  // THAI CHORUS destination Received from Flight is a verified actual arrival.
  // Saved BKK transit-leg metadata must not demote it to IN TRANSIT.
  if(String(out.mawb||'').startsWith('217-')&&out.arrivalIsActual===true&&
     /THAI Cargo CHORUS/i.test(String(out.source||'')))return out;
  const destination=airportCode(out.destination);
  const station=movementStation(out);
  const via=explicitVia(out);
  const clearlyAtVia=destination&&((station&&station!==destination)||(!station&&via&&airportCode(out.departureDestination)===via));
  if(clearlyAtVia){
    out.status='IN TRANSIT';
    out.transitAirport=station||via;
    out.finalArrivalPending=true;
    out.statusSource='Transit arrival detected; final destination not reached';
  }
  return out;
}
function statusRank(status=''){
  const s=String(status).toUpperCase();
  if(s.includes('DELIVER'))return 6;
  if(s.includes('ARRIVED')||s.includes('DESTINATION')||s.includes('LANDED'))return 5;
  if(s.includes('DELAY'))return 4;
  if(s.includes('TRANSIT')||s.includes('DEPART')||s.includes('FLIGHT'))return 3;
  if(s.includes('BOOK')||s.includes('ACCEPT'))return 2;
  return 0;
}
function mergeNonEmpty(base={},next={}){
  const out={...base};
  for(const [k,v] of Object.entries(next||{})){
    if(v!==''&&v!==null&&v!==undefined&&k!=='status')out[k]=v;
  }
  return out;
}
function isFalseArrival(s={}){
  const status=String(s?.status||'').toUpperCase();
  // PART ARRIVED means a real portion reached destination while the master is
  // still incomplete. arrivalIsActual=false applies to the whole master and
  // must not downgrade this valid partial-arrival milestone to TRACKING.
  if(status.includes('PART ARRIVED'))return false;
  return statusRank(status)>=5&&s?.arrivalIsActual===false;
}
function chooseStatus({api,direct,browser,ocr,cathay}){
  const all=[direct,browser,api,ocr,cathay].filter(Boolean);
  const valid=all.filter(s=>!isFalseArrival(s));
  const arrived=valid.find(s=>statusRank(s.status)>=5);
  if(arrived)return arrived.status;
  if(ocr?.status==='DELAYED'&&ocr?.statusEvidence==='strong')return'DELAYED';
  const browserDelayed=browser?.status==='DELAYED'&&concrete(browser);
  if(browserDelayed)return'DELAYED';
  const reliable=valid.filter(s=>s.status&&s.status!=='TRACKING').sort((a,b)=>statusRank(b.status)-statusRank(a.status));
  return reliable[0]?.status||'TRACKING';
}
function preferredArrival(...candidates){
  const all=candidates.filter(s=>s&&(s.arrivalDate||s.arrivalTime));
  const actual=all.find(s=>s.arrivalIsActual===true);
  const chosen=actual||all[0];
  if(!chosen)return null;
  return {arrivalDate:chosen.arrivalDate||'',arrivalTime:chosen.arrivalTime||'',arrivalIsActual:chosen.arrivalIsActual===true,arrivalTimeSource:chosen.arrivalTimeSource||chosen.source||''};
}
function applyPreferredArrival(base={},...candidates){
  const out={...base};
  const chosen=preferredArrival(...candidates);
  if(!chosen)return out;
  if(chosen.arrivalDate)out.arrivalDate=chosen.arrivalDate;
  if(chosen.arrivalTime)out.arrivalTime=chosen.arrivalTime;
  out.arrivalIsActual=chosen.arrivalIsActual;
  if(chosen.arrivalTimeSource)out.arrivalTimeSource=chosen.arrivalTimeSource;
  return out;
}
function parseBookingDate(text='',fallbackYear=''){
  const s=String(text||'').toUpperCase();
  let m=s.match(/\b(20\d{2})[-\/.](\d{1,2})[-\/.](\d{1,2})\b/);if(m)return`${m[1]}-${pad(m[2])}-${pad(m[3])}`;
  m=s.match(/\b(\d{1,2})[-\/.](\d{1,2})[-\/.](20\d{2})\b/);if(m)return`${m[3]}-${pad(m[2])}-${pad(m[1])}`;
  m=s.match(/\b(\d{1,2})[\s\-,]+(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)[A-Z]*[\s\-,]+(20\d{2})\b/);if(m)return`${m[3]}-${MONTH[m[2]]}-${pad(m[1])}`;
  m=s.match(/\b(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)[A-Z]*[\s\-,]+(\d{1,2})[\s\-,]+(20\d{2})\b/);if(m)return`${m[3]}-${MONTH[m[1]]}-${pad(m[2])}`;
  const year=/^20\d{2}$/.test(String(fallbackYear||''))?String(fallbackYear):'';
  if(year){
    m=s.match(/\b(\d{1,2})[\s\-,]+(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)[A-Z]*\b/);if(m)return`${year}-${MONTH[m[2]]}-${pad(m[1])}`;
    m=s.match(/\b(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)[A-Z]*[\s\-,]+(\d{1,2})\b/);if(m)return`${year}-${MONTH[m[1]]}-${pad(m[2])}`;
  }
  return'';
}
function bookingDateFromOfficialText(text='',arrivalDate=''){
  const flat=String(text||'').replace(/\s+/g,' ').trim();if(!flat)return'';
  const fallbackYear=String(arrivalDate||'').match(/^(20\d{2})/)?.[1]||String(new Date().getUTCFullYear());
  const priorities=[
    /\bBOOKED\b|BOOKING\s+DATE|BOOKED\s+(?:ON|AT)|BOOKING\s+CONFIRMED/ig,
    /\bRCS\b|RECEIVED\s+FROM\s+SHIPPER|\bACCEPTED\b|\bACCEPT\b/ig
  ];
  for(const rx of priorities){
    const matches=[...flat.matchAll(rx)];
    for(const match of matches){
      const at=match.index||0;
      const window=flat.slice(Math.max(0,at-120),Math.min(flat.length,at+360));
      const d=parseBookingDate(window,fallbackYear);if(d)return d;
    }
  }
  return'';
}
function debugText(result={}){
  const d=result?.debug||{};
  return [d.summarySample,d.activitySample,d.panelSample,d.bodySample,d.textSample,d.arrivalEvidence,d.preview,d.sample,d.pageText]
    .filter(Boolean).join(' ');
}

async function dedicatedOfficial(mawb,options={}){
  if(mawb.startsWith('071-')) return trackEthiopian(mawb);
  if(mawb.startsWith('072-')){
    // ParcelsApp Track Cargo -> scroll to events/summary; CHAMP retained as fallback.
    const parcels=await trackGulfAirParcels(mawb);
    if(parcels.ok)return parcels;
    const official=await trackGulfAir(mawb);
    if(official.ok)return official;
    return {ok:false,reason:parcels.reason||official.reason,
      officialTracker:parcels.officialTracker||official.officialTracker,
      manualHint:parcels.manualHint||official.manualHint,
      debug:{stage:'GULF_AIR_PARCELS_AND_CHAMP_FAILED',parcels:parcels.debug||{},champ:official.debug||{}}};
  }
  if(mawb.startsWith('141-')) return trackFlydubai(mawb);
  if(mawb.startsWith('057-')) return trackAirFrance(mawb);
  if(mawb.startsWith('074-')){
    // Run the KLM-only official AWB reader directly in this Vercel function.
    // A signed request back to this very deployment used to stall for 120s
    // before the Frankfurt worker even returned an error. It neither grants
    // extra AFKL access nor supplies new live shipment data. The direct call
    // removes the broken round trip without touching other airline adapters.
    // Accept only validated first-party AWB details, never stored fixtures.
    return trackKlm(mawb);
  }
  if(mawb.startsWith('020-')) return trackLufthansa(mawb);
  if(mawb.startsWith('065-')) return {ok:false,skipped:true,reason:'SAUDIA USES DEEP DIRECT TRACK-SHIPMENT READER'};
  if(mawb.startsWith('098-')) return trackAirIndia(mawb);
  if(mawb.startsWith('125-')) return trackBritishEntry(mawb);
  if(mawb.startsWith('157-')) return trackQatar(mawb);
  if(mawb.startsWith('160-')) return trackCathay(mawb,{fastTerminal:options?.fastTerminal===true});
  if(mawb.startsWith('176-')) return trackEmirates(mawb);
  if(mawb.startsWith('217-')) return trackThai(mawb);
  if(mawb.startsWith('229-')) return trackKuwait(mawb);
  if(mawb.startsWith('232-')) {
    // MASkargo is authoritative for shipment details. Do not let the
    // Tracking One fallback short-circuit official route/weight/date fields.
    const official=await trackMalaysia(mawb);
    if(official?.ok)return official;
    const guest=await trackMalaysiaTrackingOne(mawb);
    if(guest?.ok)return {...guest,debug:{...(guest?.debug||{}),maskargoError:official?.reason||'',maskargoDebug:official?.debug||null}};
    return {...official,debug:{...(official?.debug||{}),trackingOneFallback:guest?.debug||null,trackingOneError:guest?.reason||''}};
  }
  if(mawb.startsWith('235-')) {
    const official=await trackTurkish(mawb);
    if(official?.ok)return official;

    // Turkish Cargo can present a Press & Hold human-verification screen after
    // the correct Add -> Search flow. Do not automate around that challenge.
    // Instead use structured shipment feeds as fallbacks.
    const guest=await trackTurkishTrackingOne(mawb).catch(()=>null);
    if(guest?.ok)return {...guest,debug:{...(guest?.debug||{}),officialError:official?.reason||'',officialDebug:official?.debug||null}};

    const freight=await trackTurkishFreight(mawb).catch(()=>null);
    if(freight?.ok)return {...freight,debug:{...(freight?.debug||{}),officialError:official?.reason||'',trackingOneError:guest?.reason||''}};

    return {
      ...official,
      debug:{
        ...(official?.debug||{}),
        trackingOneFallback:guest?.reason||'TRACKING ONE FALLBACK FAILED',
        freightFallback:freight?.reason||'FREIGHT FALLBACK FAILED'
      }
    };
  }
  if(mawb.startsWith('312-')) return trackIndigo(mawb);
  if(mawb.startsWith('514-')) return trackAirArabia(mawb);
  if(mawb.startsWith('738-')) {
    const freight=await trackVietnamFreight(mawb);
    // Freight.aero is fast for pieces/weight/events, but CHAMP's visible route
    // panel can carry a newer transferred-flight date (e.g. VN055/27Sep).
    // Read that scrolled Details/route panel when the final leg is still
    // pending or its date is not newer than the HAN transit arrival.
    if(freight?.ok){
      const fs=freight.shipment||{};
      const transitDate=String(fs.transitArrivalDate||'');
      const finalDate=String(fs.finalFlightDate||'');
      const needChampRoute=!fs.finalFlightNo||!finalDate||fs.finalFlightDeparted!==true||(transitDate&&finalDate<=transitDate);
      if(needChampRoute){
        const champ=await trackVietnam(mawb).catch(()=>null);
        if(champ?.ok){
          const cs=champ.shipment||{};
          const merged={...fs};
          for(const k of ['finalFlightNo','finalFlightDate','finalFlightDestination']){
            if(cs[k])merged[k]=cs[k];
          }
          if(cs.finalFlightNo){
            merged.flightNo=cs.finalFlightNo;
            merged.flightDate=cs.finalFlightDate||merged.flightDate||'';
          }
          // Do not let an intermediate HAN receipt become final ARRIVED.
          if(String(merged.destination||'').toUpperCase()!=='HAN'&&merged.finalFlightNo&&merged.arrivalIsActual!==true){
            merged.status='IN TRANSIT';
          }
          return {...freight,shipment:merged,screenshotBase64:champ.screenshotBase64||null,screenshotCaptured:champ.screenshotCaptured===true,screenshotVerified:champ.screenshotVerified===true,debug:{...(freight.debug||{}),champRoute:champ.debug||null}};
        }
      }
      return freight;
    }
    return trackVietnam(mawb);
  }
  if(mawb.startsWith('607-')) return trackEtihad(mawb);
  if(mawb.startsWith('910-')) return trackOman(mawb,{finalDestination:options?.omanFinalDestination||''});
  if(mawb.startsWith('932-')){
    let result=await trackVirgin(mawb);
    if(!result?.ok&&/ETXTBSY|EBUSY/i.test(String(result?.reason||''))){
      await new Promise(resolve=>setTimeout(resolve,650));
      result=await trackVirgin(mawb);
    }
    return result;
  }
  return {ok:false,skipped:true,reason:'NO DEDICATED OFFICIAL ADAPTER FOR THIS PREFIX'};
}
async function browserOfficial(mawb){
  if(mawb.startsWith('072-')) return {ok:false,skipped:true,reason:'GULF AIR USES DEDICATED CHAMP AWB VERIFIED ADAPTER'};
  if(mawb.startsWith('141-')) return {ok:false,skipped:true,reason:'FLYDUBAI USES DEDICATED OFFICIAL ACCELYA TRACKING DETAILS ADAPTER'};
  if(mawb.startsWith('057-')||mawb.startsWith('074-')) return {ok:false,skipped:true,reason:'AFKLM USES OFFICIAL TRACK & TRACE ADAPTER'};
  if(mawb.startsWith('125-')) return {ok:false,skipped:true,reason:'BRITISH AIRWAYS USES DEDICATED IAG TRACK AND TRACE ADAPTER'};
  if(mawb.startsWith('157-')) return {ok:false,skipped:true,reason:'QATAR USES DEDICATED OFFICIAL BROWSER ADAPTER'};
  if(mawb.startsWith('160-')) return {ok:false,skipped:true,reason:'CATHAY USES FAST DEDICATED TERMINAL ADAPTER'};
  if(mawb.startsWith('176-')) return {ok:false,skipped:true,reason:'EMIRATES USES DEDICATED ESKYCARGO LIVE PAGE ADAPTER'};
  if(mawb.startsWith('098-')) return {ok:false,skipped:true,reason:'AIR INDIA USES DEDICATED CARGO PORTAL ADAPTER'};
  if(mawb.startsWith('217-')) return {ok:false,skipped:true,reason:'THAI CARGO USES DEDICATED CHORUS PUBLIC TRACKER'};
  if(mawb.startsWith('229-')) return {ok:false,skipped:true,reason:'KUWAIT AIRWAYS USES DEDICATED DETAILS TABLE ADAPTER'};
  if(mawb.startsWith('232-')) return {ok:false,skipped:true,reason:'MALAYSIA AIRLINES USES DEDICATED MASKARGO TRACKER'};
  if(mawb.startsWith('235-')) return {ok:false,skipped:true,reason:'TURKISH CARGO USES DEDICATED OFFICIAL TRACKER'};
  if(mawb.startsWith('312-')) return {ok:false,skipped:true,reason:'INDIGO USES DEDICATED SMARTKARGO FORM ADAPTER'};
  if(mawb.startsWith('514-')) return {ok:false,skipped:true,reason:'AIR ARABIA USES DEDICATED DETAILS-SCREEN ADAPTER'};
  if(mawb.startsWith('738-')) return {ok:false,skipped:true,reason:'VIETNAM AIRLINES USES CHAMP TRACK & TRACE DEDICATED ADAPTER'};
  if(mawb.startsWith('607-')) return {ok:false,skipped:true,reason:'ETIHAD USES AWB-VERIFIED OFFICIAL TRACKING HISTORY ADAPTER'};
  if(mawb.startsWith('910-')) return {ok:false,skipped:true,reason:'OMAN AIR CARGO USES DEDICATED OFFICIAL TRACKER'};
  if(mawb.startsWith('932-')) return {ok:false,skipped:true,reason:'VIRGIN ATLANTIC USES DEDICATED TRACK CARGO ADAPTER'};
  return mawb.startsWith('065-')?trackSaudiaDirect(mawb):trackWithBrowser(mawb);
}

async function handle(mawb,fallback={}){
  const airline=airlineForMawb(mawb);
  if(!airline)return Response.json({ok:false,error:`Airline prefix ${mawb.slice(0,3)} is not mapped yet.`},{status:422});

  if(mawb.startsWith('807-')||mawb.startsWith('900-')){
    // AirAsia is isolated from the multi-carrier extraction/merge chain.
    // Never convert the mere existence of an AWB input form into verified
    // tracking, nor persist guessed booking, flight or arrival values.
    const official=await trackAirAsia(mawb);
    if(!official?.ok||!official.shipment||official.shipment.mawb!==mawb){
      const trackingError=official?.reason||'AIRASIA OFFICIAL AWB NOT VERIFIED';
      console.warn('airasia_track_unverified',mawb,trackingError);
      return Response.json({ok:false,mawb,trackingError,
        officialTracker:airline.url||'',debug:official?.debug||null},{status:503});
    }
    // AirAsia's freight route may contain multiple carrier flights.
    // EXPORT and OTHER_COUNTRIES handover belongs to the origin's FIRST leg;
    // IMPORT flight/ETA belongs to the FINAL destination leg.
    const saved=await loadStoredTrackingFallback(mawb);
    const shipmentType=String(saved.shipmentType||fallback.shipmentType||'').toUpperCase();
    const exportLike=shipmentType==='EXPORT'||shipmentType==='OTHER_COUNTRIES';
    let shipment=normalizeShipmentTimesToIst(official.shipment);
    const legs=Array.isArray(shipment.flightSchedule)?shipment.flightSchedule:[];
    const first=legs.find(leg=>leg.origin===shipment.origin)||legs[0]||null;
    const last=legs.filter(leg=>leg.destination===shipment.destination).at(-1)||legs.at(-1)||null;
    const activeLeg=exportLike?first:last;
    if(activeLeg?.flightNo){
      shipment.flightNo=activeLeg.flightNo;
      shipment.flightDate=activeLeg.date||'';
    }
    if(first?.flightNo){
      shipment.departureFlightNo=first.flightNo;
      shipment.departureOrigin=first.origin||shipment.origin;
      shipment.departureDestination=first.destination||'';
      if(exportLike)shipment.departureDate=shipment.departureIsActual===true&&shipment.departureDate
        ?shipment.departureDate:(first.date||'');
    }
    if(last?.flightNo){
      shipment.finalFlightNo=last.flightNo;
      shipment.finalFlightDate=last.date||'';
    }
    if(activeLeg?.flightNo&&activeLeg?.date&&activeLeg?.origin&&activeLeg?.destination){
      const schedule=await trackFlightScheduleFast({
        flightNo:activeLeg.flightNo,date:activeLeg.date,
        origin:activeLeg.origin,destination:activeLeg.destination
      }).catch(()=>null);
      // A date/route mismatch could be a reused flight number on a different
      // sector: never persist a time from an unverified mismatched movement.
      const matching=Boolean(schedule?.ok&&
        (!schedule.departureDate||schedule.departureDate===activeLeg.date)&&
        (!schedule.departureOrigin||schedule.departureOrigin===activeLeg.origin)&&
        (!schedule.departureDestination||schedule.departureDestination===activeLeg.destination)&&
        // 900 SmartKargo bookings have a specific onward flight date.
        // A reused FD flight number must never populate today's DEL arrival.
        (!mawb.startsWith('900-')||(schedule.departureDate===activeLeg.date&&
          schedule.departureOrigin===activeLeg.origin&&
          schedule.departureDestination===activeLeg.destination)));
      if(matching&&exportLike&&schedule.departureTime&&shipment.departureIsActual!==true){
        const converted=normalizeShipmentTimesToIst({
          departureDate:activeLeg.date,departureTime:schedule.departureTime,
          departureOrigin:activeLeg.origin,
          departureTimeZone:schedule.departureTimeZone||'LOCAL',
          departureTimeSource:schedule.source||'Dated matching origin flight schedule'
        });
        if(converted.departureTime){
          shipment.departureDate=converted.departureDate;
          shipment.departureTime=converted.departureTime;
          shipment.departureTimeZone='IST';
          shipment.departureEstimate=true;
          shipment.departureTimeSource='First leg '+activeLeg.flightNo+' DEL/route verified flight schedule (not cargo DEP); IST';
        }
      }
      if(matching&&!exportLike&&shipment.arrivalIsActual!==true){
        const etaTime=schedule.arrivalTime||schedule.scheduledArrivalTime||'';
        const etaDate=schedule.arrivalDate||schedule.scheduledArrivalDate||'';
        if(etaDate&&etaTime&&(!mawb.startsWith('900-')||etaDate>=activeLeg.date)){
          const converted=normalizeShipmentTimesToIst({
            destination:activeLeg.destination,arrivalDate:etaDate,arrivalTime:etaTime,
            arrivalTimeZone:schedule.arrivalTimeZone||schedule.scheduledArrivalTimeZone||'LOCAL',
            arrivalTimeSource:schedule.arrivalTimeSource||schedule.source||'Dated matching final-leg flight schedule'
          });
          if(converted.arrivalTime){
            if(!mawb.startsWith('900-')){
              shipment.arrivalDate=converted.arrivalDate;
              shipment.arrivalTime=converted.arrivalTime;
            }
            shipment.scheduledArrivalDate=converted.arrivalDate;
            shipment.scheduledArrivalTime=converted.arrivalTime;
            shipment.arrivalTimeZone='IST';
            shipment.scheduledArrivalTimeZone='IST';
            shipment.arrivalIsActual=false;
            shipment.arrivalEstimate=true;
            shipment.arrivalTimeSource='Final leg '+activeLeg.flightNo+' flight ETA/schedule (cargo arrival unconfirmed); IST';
          }
        }
      }
    }
    // Only a DEL cargo milestone is an arrival. A scheduled DMK→DEL
    // flight is not proof that the cargo has arrived, even on the same day.
    if(mawb.startsWith('900-')&&shipment.arrivalIsActual!==true){
      shipment.arrivalDate='';
      shipment.arrivalTime='';
      shipment.arrivalIsActual=false;
      shipment.arrivalVerifiedAbsent=true;
      if(!shipment.scheduledArrivalDate&&last?.date){
        shipment.scheduledArrivalDate=last.date;
        shipment.scheduledArrivalTime='';
        shipment.scheduledArrivalTimeSource='SmartKargo booked final-flight date (not an arrival ETA)';
      }
      shipment.arrivalEstimate=Boolean(shipment.scheduledArrivalDate);
      shipment.arrivalTimeSource='';
      if(shipment.status==='ARRIVED')shipment.status='IN TRANSIT';
    }
    if(exportLike&&shipment.departureDate&&shipment.departureTime)
      shipment.handoverTime=persistedHandoverTime(shipment.departureDate,shipment.departureTime);
    let serverSaved=false;
    try{serverSaved=(await persistAirIndiaVirginResult(mawb,shipment)).saved===true;}
    catch(e){console.warn('airasia_db_save_failed',mawb,String(e?.message||e));}
    console.log('airasia_tracking_result',mawb,shipment.status||'TRACKING',
      shipment.flightNo||'',shipment.arrivalDate||'',shipment.arrivalTime||'','saved',serverSaved);
    return Response.json({ok:true,version:VERSION,provider:mawb.startsWith('900-')?'Thai AirAsia Cargo / Teleport official SmartKargo':'AirAsia Cargo / Teleport official SmartKargo',
      shipment,serverSaved,verification:{officialPage:airline.url||'',liveVerified:true},
      screenshotCaptured:false,screenshotVerified:false,screenshotOcrUsed:false});
  }

  // AF 057 uses its own bounded live-only request. Never fall through to
  // generic OCR, saved data or unrelated flight lookups.
  if(mawb.startsWith('057-')){
    const direct=await trackAirFrance(mawb);
    const shipment=direct?.shipment;
    if(!direct?.ok||shipment?.mawb!==mawb||!shipment.airFranceLiveVerifiedAt||!concrete(shipment)){
      console.warn('air_france_live_failed',mawb,direct?.reason||'NO_VERIFIED_AWB',JSON.stringify(direct?.debug||{}));
      return Response.json({ok:false,mawb,trackingError:direct?.reason||'AIR_FRANCE_LIVE_UNVERIFIED',
        officialTracker:direct?.officialTracker||airline.url,liveTracking:false,serverSaved:false,
        debug:direct?.debug||{},manualHint:'Official Air France live details unavailable; saved values unchanged.'},{status:503});
    }
    let serverSaved=false;
    try{serverSaved=(await persistAirIndiaVirginResult(mawb,shipment)).saved===true;}
    catch(e){console.warn('air_france_db_save_failed',mawb,String(e?.message||e));}
    console.log('air_france_live_verified',mawb,shipment.status,shipment.pieces||'',shipment.flightNo||'',shipment.arrivalDate||'',shipment.arrivalTime||'');
    return Response.json({ok:true,version:VERSION,provider:'Air France official AFKLM Track & Trace',shipment,
      liveTracking:true,serverSaved,screenshotCaptured:false,screenshotVerified:false,screenshotOcrUsed:false,
      verification:{officialPage:direct.officialTracker,liveVerified:true},debug:direct.debug||{}});
  }

  // G9: same public AWB-matched live JSON flow verified for AF.
  // Use the existing official details adapter only if the guest source fails.
  if(mawb.startsWith('514-')){
    const live=await trackAirArabiaGuest(mawb);
    if(live?.ok&&live.shipment?.mawb===mawb&&live.shipment.airArabiaLiveVerifiedAt&&concrete(live.shipment)){
      const shipment=normalizeShipmentTimesToIst(live.shipment);
      let serverSaved=false;
      try{serverSaved=(await persistAirIndiaVirginResult(mawb,shipment)).saved===true;}
      catch(e){console.warn('air_arabia_db_save_failed',mawb,String(e?.message||e));}
      console.log('air_arabia_live_verified',mawb,shipment.status,shipment.pieces||'',shipment.weight||'',shipment.flightNo||'','saved',serverSaved);
      return Response.json({ok:true,version:VERSION,provider:'Air Arabia Cargo - Tracking One live carrier data',shipment,serverSaved,liveTracking:true,
        screenshotCaptured:false,screenshotVerified:false,screenshotOcrUsed:false,verification:{officialPage:shipment.officialTracker,liveVerified:true},debug:{mode:'tracking-one-live',...live.debug}});
    }
    console.warn('air_arabia_guest_failed',mawb,live?.reason||'NO_VERIFIED_AWB',JSON.stringify(live?.debug||{}));
  }

  const airArabiaOfficialOnly=mawb.startsWith('514-');
  const airIndiaFastPath=mawb.startsWith('098-');
  const britishFastPath=mawb.startsWith('125-');
  const qatarFastPath=mawb.startsWith('157-');
  const cathayFastPath=mawb.startsWith('160-');
  const saudiaFastPath=mawb.startsWith('065-');
  const thaiFastPath=mawb.startsWith('217-');
  const kuwaitFastPath=mawb.startsWith('229-');
  const gulfAirFastPath=mawb.startsWith('072-');
  const malaysiaFastPath=mawb.startsWith('232-');
  const turkishFastPath=mawb.startsWith('235-');
  const indigoFastPath=mawb.startsWith('312-');
  const klmFastPath=mawb.startsWith('074-');
  const ethiopianFastPath=mawb.startsWith('071-');
  const etihadFastPath=mawb.startsWith('607-');
  const omanFastPath=mawb.startsWith('910-');
  const vietnamFastPath=mawb.startsWith('738-');
  const virginFastPath=mawb.startsWith('932-');
  const flydubaiFastPath=mawb.startsWith('141-');
  const skipGenericApi=ethiopianFastPath||klmFastPath||flydubaiFastPath||airArabiaOfficialOnly||airIndiaFastPath||britishFastPath||qatarFastPath||cathayFastPath||saudiaFastPath||thaiFastPath||kuwaitFastPath||malaysiaFastPath||turkishFastPath||indigoFastPath||omanFastPath||vietnamFastPath||virginFastPath||etihadFastPath||gulfAirFastPath;
  // KLM is live-only: neither a saved shipment nor caller fallback can be
  // used as the tracking answer. Preserve saved records in DB on API failure.
  const needsStoredFallback=vietnamFastPath||turkishFastPath||qatarFastPath||malaysiaFastPath;
  const storedFallback=needsStoredFallback?await loadStoredTrackingFallback(mawb):{};
  const effectiveFallback=needsStoredFallback?{...storedFallback,...fallback}:fallback;
  // The operator-confirmed final endpoint survives when SmartKargo initially
  // publishes only its first BAH-MCT sector.
  const omanStored=mawb.startsWith('910-')?await loadStoredTrackingFallback(mawb):{};
  const [apiSettled,directSettled,browserSettled]=await Promise.allSettled([
    skipGenericApi?Promise.resolve({ok:false,skipped:true,reason:gulfAirFastPath?'GULF AIR OFFICIAL CHAMP CARGO TRACKER IS PRIMARY':etihadFastPath?'ETIHAD AWB-VERIFIED OFFICIAL HISTORY IS PRIMARY':ethiopianFastPath?'ETHIOPIAN OFFICIAL AWB-SPECIFIC HTML IS PRIMARY':klmFastPath?'KLM OFFICIAL AFKLM TRACK & TRACE ADAPTER IS PRIMARY':britishFastPath?'BRITISH AIRWAYS IAG TRACK AND TRACE ADAPTER IS PRIMARY':airIndiaFastPath?'AIR INDIA DEDICATED CARGO PORTAL ADAPTER IS PRIMARY':qatarFastPath?'QATAR DEDICATED OFFICIAL BROWSER ADAPTER IS PRIMARY':thaiFastPath?'THAI CARGO CHORUS PUBLIC TRACKER IS PRIMARY':kuwaitFastPath?'KUWAIT AIRWAYS DEDICATED DETAILS TABLE ADAPTER IS PRIMARY':malaysiaFastPath?'MALAYSIA AIRLINES MASKARGO OFFICIAL TRACKER IS PRIMARY':turkishFastPath?'TURKISH CARGO DEDICATED OFFICIAL TRACKER IS PRIMARY':indigoFastPath?'INDIGO DEDICATED SMARTKARGO FORM ADAPTER IS PRIMARY':saudiaFastPath?'SAUDIA DEEP DIRECT TRACK-SHIPMENT IS PRIMARY':cathayFastPath?'CATHAY FAST PATH USES OFFICIAL TERMINAL ONLY':omanFastPath?'OMAN AIR CARGO DEDICATED OFFICIAL TRACKER IS PRIMARY':virginFastPath?'VIRGIN ATLANTIC DEDICATED TRACK CARGO ADAPTER IS PRIMARY':'AIR ARABIA OFFICIAL DETAILS-SCREEN FLOW IS PRIMARY'}):trackWithTrackingMore(mawb,airline),
    dedicatedOfficial(mawb,{fastTerminal:cathayFastPath&&fallback?.cxFastRefresh===true,omanFinalDestination:omanStored?.omanFinalDestination||''}),
    // KLM must never merge an unrelated generic page's weight/route.
    (klmFastPath||gulfAirFastPath||(cathayFastPath&&fallback?.cxFastRefresh===true))?Promise.resolve({ok:false,skipped:true,
      reason:gulfAirFastPath?'GULF AIR USES AWB-VERIFIED PARCELS OR CHAMP ONLY':'KLM USES EXCLUSIVELY AWB-MATCHED OFFICIAL DETAILS'}):browserOfficial(mawb)
  ]);
  const apiResult=apiSettled.status==='fulfilled'?apiSettled.value:{ok:false,reason:apiSettled.reason?.message||'API FAILED'};
  const directResult=directSettled.status==='fulfilled'?directSettled.value:{ok:false,reason:directSettled.reason?.message||'DIRECT ADAPTER FAILED'};
  const browserResult=browserSettled.status==='fulfilled'?browserSettled.value:{ok:false,reason:browserSettled.reason?.message||'BROWSER FAILED'};
  // CX only: Cathay can return an empty site shell or a terminal record
  // with no dated flight movement. Never overwrite a user's AWB-verified
  // snapshot with that incomplete response or imply that it is live.
  // An AWB-matched RCS record is valid even before the first departure flight.
  // Keep its received pieces, weight and booking date; flight/ETA remain pending.
  const cxRcsVerified=Boolean(directResult?.shipment?.bookingDate&&
    (Number(directResult.shipment.weight)>0||
     Number(directResult.shipment.pieces)>0||
     Number(directResult.shipment.bags)>0));
  const cathayIncomplete=Boolean(cathayFastPath&&directResult?.ok&&
    Array.isArray(directResult?.debug?.terminalFlights)&&
    directResult.debug.terminalFlights.length===0&&!cxRcsVerified&&
    !/Booking\s+Status|Current\s+status|Shipment\s+History/i.test(
      String(directResult?.debug?.browser?.pageSample||'')));
  if(cathayFastPath&&(!directResult?.ok||cathayIncomplete)){
    const saved=await loadStoredTrackingFallback(mawb);
    const digits=value=>String(value||'').replace(/\D/g,'');
    const exact=digits(saved?.mawb)===digits(mawb);
    const snapshot=saved?.operatorVerifiedCxSnapshot||null;
    const snapExact=Boolean(snapshot&&digits(snapshot.mawb)===digits(mawb));
    const source=snapExact?{
      ...saved,mawb,carrierCode:'CX',airlineName:'Cathay Cargo',
      flightNo:snapshot.flightNo,flightDate:snapshot.departureDate,
      origin:snapshot.origin,destination:snapshot.destination,
      bags:snapshot.pieces,pieces:snapshot.pieces,weight:snapshot.weight,
      departureDate:snapshot.departureDate,departureTime:snapshot.departureTime,
      departureTimeZone:'IST',departureIsActual:false,
      arrivalDate:snapshot.arrivalDate,arrivalTime:snapshot.arrivalTime,
      arrivalTimeZone:'IST',arrivalIsActual:false,arrivalEstimate:true,
      arrivalVerifiedAbsent:false,status:snapshot.status||'BOOKED',
      source:snapshot.source,
      arrivalTimeSource:'User-provided Cathay booking screenshot: estimated, not actual',
      scheduledArrivalDate:snapshot.arrivalDate,
      scheduledArrivalTime:snapshot.scheduledArrivalTime||saved?.scheduledArrivalTime||'',
      scheduledArrivalTimeZone:'IST'
    }:saved;
    const verified=exact&&String(source?.carrierCode||'').toUpperCase()==='CX'&&
      /^CX\d{1,4}[A-Z]?$/i.test(String(source?.flightNo||'').trim())&&
      /^[A-Z]{3}$/.test(String(source?.origin||''))&&
      /^[A-Z]{3}$/.test(String(source?.destination||''))&&
      (Boolean(source?.pieces)||Boolean(source?.bags)||Boolean(source?.weight));
    if(verified){
      const trackingError='CATHAY_LIVE_UNVERIFIED';
      const manualHint='Cathay live cargo details could not be verified. Showing saved AWB-matched information; ETA is estimated, not an actual arrival.';
      console.warn('cathay_saved_snapshot_fallback',mawb,
        cathayIncomplete?'INCOMPLETE_TERMINAL':directResult?.reason||'UPSTREAM_UNAVAILABLE');
      return Response.json({ok:true,version:VERSION,provider:'Cathay Cargo',
        shipment:{...source,mawb,trackingError,manualHint,
          liveTracking:false,savedSnapshot:true},
        serverSaved:false,screenshotCaptured:false,screenshotVerified:false,
        screenshotOcrUsed:false,liveTracking:false,savedSnapshot:true,
        trackingError,manualHint,
        verification:{officialPage:airline.url||'',liveVerified:false,
          savedAwbVerified:true},
        debug:{direct:directResult?.debug||null,source:'cathay-awb-matched-saved-fallback'}
      });
    }
  }
  // CX only: Cathay's portal can return its empty browser shell if tracking API
  // access fails. Do not report that shell as a successfully tracked shipment or
  // write blank flight, bags, weight and arrival values over an existing row.
  // This guard does not change flight-status logic or any other airline adapter.
  if(cathayFastPath&&directResult?.ok){
    const cx=directResult.shipment||{};
    const matches=String(cx.mawb||'').replace(/\D/g,'')===mawb.replace(/\D/g,'');
    const verified=Boolean(
      cx.flightNo||cx.bookingDate||cx.departureDate||cx.arrivalDate||
      cx.weight||cx.pieces||cx.bags||(cx.origin&&cx.destination)
    );
    if(!matches||!verified){
      console.warn('cathay_empty_response_rejected',mawb,JSON.stringify({
        adapterOk:Boolean(directResult.ok),
        terminalFlightCount:directResult?.debug?.terminalFlights?.length??null,
        browserReason:typeof directResult?.debug?.browser==='string'?directResult.debug.browser:directResult?.debug?.browser?.reason||'',
        browserPrefixFilled:Boolean(directResult?.debug?.browser?.prefixEntry?.ok),
        browserAwbFilled:Boolean(directResult?.debug?.browser?.awbEntry?.ok)
      }));
      return Response.json({
        ok:false,mawb,trackingError:'CATHAY_NO_VERIFIED_AWB_DETAILS',
        manualHint:'Cathay official data not available; previous shipment values remain unchanged.',
        officialTracker:directResult?.airline?.url||airline.url||''
      },{status:503});
    }
  }
  if(malaysiaFastPath)console.log('malaysia_tracking_debug',mawb,'api',apiResult?.ok?'OK':(apiResult?.reason||'NO'),'direct',directResult?.ok?'OK':(directResult?.reason||'NO'),'directStage',directResult?.debug?.stage||'');

  const cathayResult=null;
  let ocrResult=null;
  const browserShipment=browserResult?.shipment||{};
  const skipGenericOcr=mawb.startsWith('071-')||mawb.startsWith('074-')||mawb.startsWith('141-')||mawb.startsWith('065-')||mawb.startsWith('098-')||mawb.startsWith('125-')||mawb.startsWith('157-')||mawb.startsWith('160-')||mawb.startsWith('176-')||mawb.startsWith('217-')||mawb.startsWith('229-')||mawb.startsWith('232-')||mawb.startsWith('235-')||mawb.startsWith('312-')||mawb.startsWith('514-')||mawb.startsWith('607-')||mawb.startsWith('738-')||mawb.startsWith('910-')||mawb.startsWith('932-')||mawb.startsWith('072-')||mawb.startsWith('057-');
  const needsOcr=!skipGenericOcr&&Boolean(browserResult?.screenshotBase64)&&(!concrete(browserShipment)||!browserShipment.bookingDate||browserShipment.status==='DELAYED'||browserShipment.status==='TRACKING');
  if(needsOcr)ocrResult=await readTrackingScreenshot({mawb,screenshotBase64:browserResult.screenshotBase64});

  const api=apiResult?.ok?apiResult.shipment:null;
  const direct=directResult?.ok?directResult.shipment:null;
  if(kuwaitFastPath&&direct){
    // Works for ALL Kuwait Airways 229 MAWBs, even when the cargo is booked
    // as a single complete load rather than a 55/32 split. The original
    // Kuwait website reader remains locked and unchanged.
    Object.assign(direct,reconcileKuwaitMasterEvents(direct,directResult?.debug?.ops||[]));
    const split=kuwaitPartLoadFromActivity(directResult?.debug?.ops||[],direct);
    if(split)Object.assign(direct,split);
    // KU flight movement may be updated before Kuwait Cargo publishes its DEP
    // card. Show the *verified aircraft departure* separately from cargo uplift.
    if(/^KU\d{2,4}$/i.test(String(direct.flightNo||''))
      &&/^20\d{2}-\d{2}-\d{2}$/.test(String(direct.flightDate||''))
      &&String(direct.origin||'').toUpperCase()==='KWI'
      &&String(direct.destination||'').toUpperCase()==='DEL'){
      const flightInput={flightNo:direct.flightNo,date:direct.flightDate,origin:'KWI',destination:'DEL',departureOnly:true};
      const observed=await trackFlightStatusSnapshot(flightInput).catch(()=>null);
      const verified=observed?.departureIsActual===true
        ?observed:await trackFlightScheduleFast(flightInput).catch(()=>null);
      Object.assign(direct,markKuwaitAircraftDeparture(direct,verified));
      // The legacy locked Kuwait reader uses cargo DEP +7h, which is NOT
      // the dated KU381 flight arrival. Prefer a real flight timetable.
      // Cargo DEP/ARR remain AWB-card decisions; aircraft ETA is only a forecast.
      const flightEtaSource=(verified?.arrivalTime||verified?.scheduledArrivalTime)
        ?verified:await trackFlightScheduleFast({
          flightNo:direct.flightNo,date:direct.flightDate,origin:'KWI',destination:'DEL'
        }).catch(()=>null);
      Object.assign(direct,applyKuwaitDatedEta(direct,
        kuwaitDatedArrivalEta(direct,flightEtaSource||{})));
    }
  }
  const browser=browserResult?.ok?browserShipment:null;
  const ocr=ocrResult?.ok?ocrResult.shipment:null;
  const cathay=null;

  const savedFallback=(turkishFastPath||vietnamFastPath||qatarFastPath||malaysiaFastPath)?{
    flightNo:effectiveFallback.flightNo||'',flightDate:effectiveFallback.flightDate||'',bookingDate:effectiveFallback.bookingDate||'',bookingTime:effectiveFallback.bookingTime||'',bags:effectiveFallback.bags||'',pieces:effectiveFallback.pieces||effectiveFallback.bags||'',weight:effectiveFallback.weight||'',departureDate:effectiveFallback.departureDate||'',departureTime:effectiveFallback.departureTime||'',origin:effectiveFallback.origin||'',destination:effectiveFallback.destination||'',via:effectiveFallback.via||'',departureFlightNo:effectiveFallback.departureFlightNo||'',departureOrigin:effectiveFallback.departureOrigin||'',departureDestination:effectiveFallback.departureDestination||'',finalFlightNo:effectiveFallback.finalFlightNo||'',finalFlightDate:effectiveFallback.finalFlightDate||'',finalFlightOrigin:effectiveFallback.finalFlightOrigin||'',finalFlightDestination:effectiveFallback.finalFlightDestination||'',finalFlightDeparted:effectiveFallback.finalFlightDeparted===true,scheduledDeparture:effectiveFallback.scheduledDeparture||'',scheduledArrivalDate:effectiveFallback.scheduledArrivalDate||'',scheduledArrivalTime:effectiveFallback.scheduledArrivalTime||'',arrivalDate:effectiveFallback.arrivalDate||'',arrivalTime:effectiveFallback.arrivalTime||'',arrivalIsActual:effectiveFallback.arrivalIsActual===true,status:effectiveFallback.status||'',source:effectiveFallback.source||''
  }:{};
  let shipment={...savedFallback,mawb,carrierCode:airline.iata||'',airlineName:airline.name||'',officialTracker:airline.url||''};
  if(api)shipment=mergeNonEmpty(shipment,api);
  if(direct)shipment=mergeNonEmpty(shipment,direct);
  if(browser)shipment=mergeNonEmpty(shipment,browser);
  if(ocr)shipment=mergeNonEmpty(shipment,ocr);
  if(flydubaiFastPath&&direct){
    // Only the verified Flydubai Show Details gross kg or a complete,
    // deduplicated RCF master sum may populate this AWB's total weight.
    // Never recycle the old operator-entered 100kg on a new live response.
    shipment.weight=direct.weight||'';
    shipment.masterWeight=direct.masterWeight||'';
    shipment.weightSource=direct.weightSource||'';
    if(direct.bookingDate)shipment.bookingDate=direct.bookingDate;
  }
  if(klmFastPath&&direct){
    // Authoritative KLM weight is only the AWB-matched Shipment Details
    // card or matched live KLM JSON. Never keep old browser/manual values.
    shipment.weight=direct.weight||'';
    shipment.masterWeight=direct.masterWeight||direct.weight||'';
    shipment.weightSource=direct.weightSource||'';
  }

  // IAG sometimes publishes the movement row before it publishes a verified
  // kg value. A refresh must not erase a previously saved BA piece/weight value
  // just because today's official page omits that field.
  if(britishFastPath){
    const officialWeight=direct?.mawb===mawb?positiveBritishKg(direct.weight):'';
    const verified=officialWeight?{mawb,weight:officialWeight,weightSource:'IAG Cargo official AWB weight',baWeightVerifiedAt:new Date().toISOString()}:await trackBritishWeight(mawb);
    const stored=await loadStoredTrackingFallback(mawb);
    shipment.weight=verified?.weight||positiveBritishKg(stored.weight)||positiveBritishKg(effectiveFallback.weight)||'';
    if(verified?.weight&&verified.baWeightVerifiedAt){
      shipment.weightSource=verified.weightSource;shipment.baWeightVerifiedAt=verified.baWeightVerifiedAt;
      try{await persistBritishWeight(mawb,verified)}catch(e){console.warn('ba_weight_save_failed',mawb,String(e?.message||e))}
    }
    if(!shipment.bags&&effectiveFallback.bags)shipment.bags=effectiveFallback.bags;
    if(!shipment.pieces&&(effectiveFallback.pieces||effectiveFallback.bags))shipment.pieces=effectiveFallback.pieces||effectiveFallback.bags;

  }

  shipment=applyPreferredArrival(shipment,direct,browser,api,ocr);
  // Saudia-only: an FOW-to-DEP transition confirms flight departure, not cargo
  // arrival. A newly departed pending part needs the *dated flight's* Delhi
  // ETA/arrival time; do not borrow an older arrived part's clock.
  // All locked airline adapters (including Saudia's) remain untouched.
  if(saudiaFastPath&&direct&&String(shipment.destination||'').toUpperCase()==='DEL'
      &&Array.isArray(shipment.partShipments)){
    const pending=shipment.partShipments.filter(p=>p&&p.arrivalIsActual!==true
      &&/^(DEPARTED|IN TRANSIT)$/.test(String(p.status||'').toUpperCase())
      &&!String(p.arrivalTime||'').trim()
      &&/^SV\d{2,4}$/i.test(String(p.flightNo||'').trim())
      &&/^20\d{2}-\d{2}-\d{2}$/.test(String(p.flightDate||'').trim())
      &&String(p.flightDate||'')===String(p.arrivalDate||''));
    const datedFlightEtas=new Map();
    for(const p of pending.slice(0,3)){
      const flightNo=String(p.flightNo).toUpperCase(),flightDate=String(p.flightDate);
      const key=`${flightNo}|${flightDate}`;
      if(datedFlightEtas.has(key))continue;
      datedFlightEtas.set(key,null);
      try{
        let eta=await trackFlightScheduleFast({flightNo,date:flightDate,origin:'RUH',destination:'DEL'});
        if(!eta?.arrivalTime&&!eta?.scheduledArrivalTime)
          eta=await trackFlightArrivalEstimate({flightNo,date:flightDate,destination:'DEL'});
        const rawTime=eta?.arrivalTime||eta?.scheduledArrivalTime||'';
        if(!eta?.ok||!rawTime)continue;
        const ist=normalizeShipmentTimesToIst({
          destination:'DEL',
          arrivalDate:eta.arrivalDate||eta.scheduledArrivalDate||flightDate,
          arrivalTime:rawTime,
          arrivalTimeZone:eta.arrivalTimeZone||eta.scheduledArrivalTimeZone||'LOCAL',
          arrivalTimeSource:eta.arrivalTimeSource||eta.source||'Dated flight-status ETA'
        });
        if(ist.arrivalDate===flightDate&&/^([01]\d|2[0-3]):[0-5]\d$/.test(ist.arrivalTime||''))
          datedFlightEtas.set(key,{date:ist.arrivalDate,time:ist.arrivalTime,
            source:ist.arrivalTimeSource||'Dated flight-status ETA',
            flightActuallyLanded:eta.arrivalIsActual===true});
      }catch(e){console.warn('saudia_part_flight_eta_unavailable',key,e?.message||String(e));}
    }
    const previousParts=Array.isArray(fallback?.partShipments)?fallback.partShipments:[];
    shipment.partShipments=shipment.partShipments.map(p=>{
      if(!pending.includes(p))return p;
      const key=`${String(p.flightNo).toUpperCase()}|${p.flightDate}`;
      const fresh=datedFlightEtas.get(key);
      const saved=previousParts.find(old=>old&&old.arrivalIsActual!==true
        &&old.flightNo===p.flightNo&&old.flightDate===p.flightDate
        &&Number(old.pieces||0)===Number(p.pieces||0)
        &&Number(old.weight||0)===Number(p.weight||0)
        &&old.arrivalDate===p.arrivalDate&&/^([01]\d|2[0-3]):[0-5]\d$/.test(old.arrivalTime||''));
      // Retain a previously verified live estimate if today's schedule reader
      // only has the original published timetable, not a newer flight ETA.
      const keepLiveEstimate=Boolean(saved&&/Plane Finder live estimated arrival/i.test(saved.arrivalTimeSource||'')
        &&!fresh?.flightActuallyLanded);
      const chosen=keepLiveEstimate?{date:saved.arrivalDate,time:saved.arrivalTime,
        source:saved.arrivalTimeSource}:fresh||(saved?{date:saved.arrivalDate,
        time:saved.arrivalTime,source:saved.arrivalTimeSource}:null);
      if(!chosen)return p;
      return {...p,arrivalDate:chosen.date,arrivalTime:chosen.time,
        arrivalTimeZone:'IST',arrivalTimeSource:chosen.source,
        arrivalEstimate:true,arrivalIsActual:false};
    });
  }
  // A verified Malaysia response with no final-destination arrival must clear
  // stale UI/database arrival values instead of preserving an old date.
  if(malaysiaFastPath&&direct?.arrivalVerifiedAbsent===true){
    shipment.arrivalVerifiedAbsent=true;
    shipment.arrivalDate='';
    shipment.arrivalTime='';
    shipment.arrivalIsActual=false;
    shipment.arrivalTimeSource='Malaysia final DEL arrival not yet published';
  }
  // Saudia part clock resilience: the locked SAL adapter may provide DEP/FOW
  // with a dated final Delhi flight but no per-part ETA. Reuse ONLY the matching
  // master flight/date ETA (never another flight, an ARR time, or an actual arrival).
  if(saudiaFastPath&&Array.isArray(shipment.partShipments)&&shipment.partShipments.length
      &&shipment.arrivalIsActual!==true&&String(shipment.destination||'').toUpperCase()==='DEL'){
    const masterFlight=String(shipment.flightNo||'').toUpperCase();
    const masterDate=String(shipment.arrivalDate||'').slice(0,10);
    const masterEta=String(shipment.arrivalTime||'');
    if(/^SV\d{2,4}$/.test(masterFlight)&&/^20\d{2}-\d{2}-\d{2}$/.test(masterDate)
        &&/^([01]\d|2[0-3]):[0-5]\d$/.test(masterEta)){
      shipment.partShipments=shipment.partShipments.map(part=>{
        if(part.arrivalIsActual===true||part.arrivalTime||
            !/^(DEPARTED|IN TRANSIT)$/i.test(String(part.status||''))||
            String(part.flightNo||'').toUpperCase()!==masterFlight||
            String(part.flightDate||'').slice(0,10)!==masterDate||
            String(part.arrivalDate||'').slice(0,10)!==masterDate)return part;
        return {...part,arrivalTime:masterEta,arrivalTimeZone:'IST',
          arrivalEstimate:true,arrivalIsActual:false,
          arrivalTimeSource:'Same dated SV flight published master ETA; IST, not actual cargo arrival'};
      });
    }
  }
  // Air India dedicated adapter already normalizes international arrival date/time to IST.
  // Do not let generic preferred-arrival selection replace it with an unconverted value.
  if(airIndiaFastPath&&direct){
    if(direct.arrivalDate)shipment.arrivalDate=direct.arrivalDate;
    if(direct.arrivalTime)shipment.arrivalTime=direct.arrivalTime;
    if(direct.arrivalTimeZone)shipment.arrivalTimeZone=direct.arrivalTimeZone;
    if(direct.arrivalTimeSource)shipment.arrivalTimeSource=direct.arrivalTimeSource;
  }
  // Export departure must use the shipment's origin leg. For Turkish Cargo,
  // never use the final TK flight (for example IST->YUL) as the DEL departure leg.
  if(turkishFastPath){
    const directOrigin=String(direct?.origin||shipment.origin||'').toUpperCase();
    const directDepartureOrigin=String(direct?.departureOrigin||'').toUpperCase();
    const directHasOriginDeparture=Boolean(direct?.departureTime&&directOrigin&&directDepartureOrigin===directOrigin);
    if(directHasOriginDeparture){
      shipment.departureDate=direct.departureDate||shipment.departureDate||'';
      shipment.departureTime=direct.departureTime;
      shipment.departureOrigin=directDepartureOrigin;
      shipment.departureDestination=direct.departureDestination||'';
      shipment.departureFlightNo=direct.departureFlightNo||'';
      shipment.departureIsActual=direct.departureIsActual===true;
      shipment.departureTimeSource=direct.departureTimeSource||'Turkish Cargo TK SMART origin-leg ETD';
    }else{
      const scheduled=String(shipment.scheduledDeparture||fallback.scheduledDeparture||'');
      const m=scheduled.match(/^(20\d{2}-\d{2}-\d{2})[T\s](\d{2}:\d{2})/);
      if(m&&shipment.origin){
        shipment.departureDate=m[1];
        shipment.departureTime=m[2];
        shipment.departureOrigin=String(shipment.origin).toUpperCase();
        shipment.departureDestination='';
        shipment.departureFlightNo='';
        shipment.departureIsActual=false;
        shipment.departureTimeSource='Turkish Cargo TK SMART origin-leg scheduled departure';
      }
    }
  }

  // THAI origin-leg departure fallback: CHORUS may publish the flight leg/STD
  // before a separate Departed event. Use only the origin leg; never the final leg.
  if(thaiFastPath&&!shipment.departureTime&&(shipment.departureFlightNo||shipment.flightNo)&&shipment.origin){
    const tgOriginFlight=shipment.departureFlightNo||shipment.flightNo;
    const tgBaseDate=shipment.departureDate||shipment.bookingDate||shipment.flightDate||'';
    const dm=String(tgBaseDate).match(/^(20\d{2})-(\d{2})-(\d{2})$/);
    if(dm){
      const base=new Date(Date.UTC(Number(dm[1]),Number(dm[2])-1,Number(dm[3])));
      for(let add=0;add<=7;add++){
        const d=new Date(base.getTime()+add*86400000);
        const candidate=`${d.getUTCFullYear()}-${String(d.getUTCMonth()+1).padStart(2,'0')}-${String(d.getUTCDate()).padStart(2,'0')}`;
        const dep=await trackFlightStatusSnapshot({flightNo:tgOriginFlight,origin:shipment.origin,destination:shipment.departureDestination||'',date:candidate,departureOnly:true}).catch(()=>null);
        if(dep?.ok&&dep.departureTime&&(!dep.departureOrigin||String(dep.departureOrigin).toUpperCase()===String(shipment.origin).toUpperCase())){
          shipment.departureDate=dep.departureDate||candidate;
          shipment.departureTime=dep.departureTime;
          shipment.departureIsActual=dep.departureIsActual===true;
          shipment.departureOrigin=dep.departureOrigin||shipment.origin;
          shipment.departureDestination=dep.departureDestination||shipment.departureDestination||'';
          shipment.departureFlightNo=tgOriginFlight;
          shipment.departureTimeSource=dep.source||'THAI origin-leg flight status';
          break;
        }
      }
    }
  }

  // VN origin departure: fast HTTP schedule/history path only.
  if(vietnamFastPath&&!shipment.departureTime&&shipment.origin){
    const originCode=String(shipment.origin||'').toUpperCase();
    const viaCode=String(shipment.via||shipment.departureDestination||'').toUpperCase();
    const candidateFlights=[...new Set([
      ...(originCode==='VTE'&&viaCode==='HAN'?['VN920']:[]),
      shipment.departureFlightNo,shipment.originFlightNo,shipment.flightNo,
      ...(Array.isArray(shipment.flightLegs)?shipment.flightLegs.map(l=>l?.flightNo):[])
    ].map(x=>String(x||'').toUpperCase()).filter(Boolean))];
    const anchor=shipment.transitArrivalDate||shipment.originFlightDate||shipment.departureDate||shipment.bookingDate||effectiveFallback.bookingDate||shipment.flightDate||'';
    const dm=String(anchor).match(/^(20\d{2})-(\d{2})-(\d{2})$/);
    if(dm){
      const base=new Date(Date.UTC(Number(dm[1]),Number(dm[2])-1,Number(dm[3])));
      const dates=[];
      for(const offset of [0,-1,1,-2,2]){
        const d=new Date(base.getTime()+offset*86400000);
        dates.push(d.getUTCFullYear()+'-'+String(d.getUTCMonth()+1).padStart(2,'0')+'-'+String(d.getUTCDate()).padStart(2,'0'));
      }
      outer:
      for(const vnOriginFlight of candidateFlights){
        for(const candidate of dates){
          const dep=await trackFlightScheduleFast({flightNo:vnOriginFlight,date:candidate,destination:viaCode}).catch(()=>null);
          const depOrigin=String(dep?.departureOrigin||'').toUpperCase();
          const depDestination=String(dep?.departureDestination||'').toUpperCase();
          if(dep?.ok&&dep.departureTime&&(!depOrigin||depOrigin===originCode)&&(!depDestination||depDestination===viaCode)){
            shipment.departureDate=dep.departureDate||candidate;
            shipment.departureTime=dep.departureTime;
            shipment.departureIsActual=dep.departureIsActual===true;
            shipment.departureOrigin=depOrigin||originCode;
            shipment.departureDestination=depDestination||viaCode;
            shipment.departureFlightNo=vnOriginFlight;
            shipment.originFlightNo=vnOriginFlight;
            shipment.departureTimeSource=dep.source||'VN fast origin-leg schedule';
            break outer;
          }
        }
      }
    }
  }
  // Vietnam multi-leg export:
  // departure comes from the shipment origin leg, while arrival comes from the
  // final leg whose destination matches the MAWB's final destination (e.g. LHR).
  if(vietnamFastPath&&shipment.arrivalIsActual!==true){
    if(!shipment.finalFlightNo&&Array.isArray(shipment.flightLegs)&&shipment.destination){
      const viaCode=String(shipment.via||'').toUpperCase();
      const candidates=shipment.flightLegs
        .filter(l=>l?.flightNo&&String(l?.origin||'').toUpperCase()===viaCode&&(l?.manifested===true||l?.departed===true))
        .sort((a,b)=>String(a?.date||'').localeCompare(String(b?.date||'')));
      for(const leg of candidates){
        const probeDate=leg.date||leg.departureDate||shipment.flightDate||shipment.bookingDate||'';
        if(!probeDate)continue;
        const etaProbe=await trackFlightArrivalEstimate({
          flightNo:leg.flightNo,
          date:probeDate,
          destination:shipment.destination
        }).catch(()=>null);
        if(etaProbe?.ok&&etaProbe.arrivalTime){
          shipment.finalFlightNo=leg.flightNo;
          shipment.finalFlightDate=probeDate;
          shipment.finalFlightOrigin=viaCode||leg.origin||'';
          shipment.finalFlightDestination=shipment.destination;
          break;
        }
      }
    }
    const finalFlightNo=shipment.finalFlightNo||'';
    let finalFlightDate=shipment.finalFlightDate||shipment.flightDate||'';
    const finalDestination=String(shipment.finalFlightDestination||shipment.destination||'').toUpperCase();
    const viaCode=String(shipment.via||shipment.finalFlightOrigin||'').toUpperCase();
    const transitDate=shipment.transitArrivalDate||'';
    const transitTime=shipment.transitArrivalTime||'';

    // A final-flight booking/event dated before the cargo reached the via hub
    // cannot be the carried leg. Search the next verified schedule occurrence.
    if(finalFlightNo&&finalDestination&&transitDate){
      const transitStamp=Date.parse(`${transitDate}T${transitTime||'00:00'}:00Z`);
      const recordedStamp=finalFlightDate?Date.parse(`${finalFlightDate}T00:00:00Z`):0;
      if(!finalFlightDate||(!Number.isNaN(transitStamp)&&recordedStamp<transitStamp)){
        const base=new Date(`${transitDate}T00:00:00Z`);
        for(let add=0;add<=7;add++){
          const d=new Date(base.getTime()+add*86400000);
          const candidate=`${d.getUTCFullYear()}-${String(d.getUTCMonth()+1).padStart(2,'0')}-${String(d.getUTCDate()).padStart(2,'0')}`;
          const probe=await trackFlightScheduleFast({flightNo:finalFlightNo,date:candidate,destination:finalDestination}).catch(()=>null);
          if(probe?.ok&&probe.departureTime&&(!probe.departureOrigin||String(probe.departureOrigin).toUpperCase()===viaCode)&&(!probe.departureDestination||String(probe.departureDestination).toUpperCase()===finalDestination)){
            // If cargo reached the via hub later on the same calendar day,
            // this flight had already left and cannot carry the shipment.
            if(candidate===transitDate&&transitTime&&String(probe.departureTime).padStart(5,'0')<=String(transitTime).padStart(5,'0'))continue;
            finalFlightDate=candidate;
            shipment.finalFlightDate=candidate;
            shipment.finalFlightOrigin=probe.departureOrigin||viaCode;
            shipment.finalFlightDestination=probe.departureDestination||finalDestination;
            shipment.finalFlightScheduledDepartureTime=probe.departureTime;
            break;
          }
        }
      }
    }

    if(finalFlightNo&&finalFlightDate&&finalDestination){
      const fastEta=await trackFlightScheduleFast({flightNo:finalFlightNo,date:finalFlightDate,destination:finalDestination}).catch(()=>null);
      const eta=(fastEta?.scheduledArrivalTime||fastEta?.arrivalTime)
        ? {...fastEta,arrivalDate:fastEta.arrivalDate||fastEta.scheduledArrivalDate||finalFlightDate,arrivalTime:fastEta.arrivalTime||fastEta.scheduledArrivalTime,arrivalIsActual:fastEta.arrivalIsActual===true}
        : await trackFlightArrivalEstimate({flightNo:finalFlightNo,date:finalFlightDate,destination:finalDestination}).catch(()=>null);
      if(eta?.ok&&eta.arrivalTime){
        shipment.scheduledArrivalDate=eta.arrivalDate||shipment.scheduledArrivalDate||'';
        shipment.scheduledArrivalTime=eta.arrivalTime;
        shipment.arrivalDate=eta.arrivalDate||shipment.arrivalDate||'';
        shipment.arrivalTime=eta.arrivalTime;
        shipment.arrivalIsActual=eta.arrivalIsActual===true;
        shipment.arrivalEstimate=eta.arrivalIsActual!==true;
        shipment.arrivalTimeZone=eta.arrivalTimeZone||'';
        shipment.arrivalTimeSource=eta.arrivalTimeSource||eta.source||'Final-leg flight ETA';
        shipment.arrivalEstimate=shipment.arrivalIsActual!==true;
        shipment.status=shipment.arrivalIsActual===true?'ARRIVED':'IN TRANSIT';
      }
      // Even when the final-flight ETA source is temporarily unavailable,
      // an intermediate-station arrival can never be promoted to final ARRIVED.
      if(shipment.status==='ARRIVED'&&shipment.arrivalIsActual!==true)shipment.status='IN TRANSIT';
    }
  }

  const departureFlightNo=turkishFastPath?(shipment.departureFlightNo||''):(shipment.departureFlightNo||shipment.flightNo||'');
  const departureOrigin=turkishFastPath?(shipment.departureOrigin||shipment.origin||''):(shipment.departureOrigin||shipment.origin||'');
  const departureDestination=turkishFastPath?(shipment.departureDestination||''):(shipment.departureDestination||shipment.destination||'');
  if(departureFlightNo&&departureOrigin){
    const departureDate=shipment.departureDate||shipment.flightDate||shipment.arrivalDate||'';
    if(departureDate){
      const dep=await trackFlightStatusSnapshot({flightNo:departureFlightNo,origin:departureOrigin,destination:departureDestination,date:departureDate,departureOnly:true}).catch(()=>null);
      if(dep?.ok&&dep.departureTime&&(!turkishFastPath||String(dep.departureOrigin||'').toUpperCase()===String(shipment.origin||'').toUpperCase())){
        // CX: the AWB's official booking allotment is the source for scheduled
        // departure. A separate passenger-flight schedule must not overwrite
        // it with a different clock (or cause a second local->IST conversion).
        const preserveCxSchedule=cathayFastPath&&Boolean(direct?.departureTime&&direct?.departureDate)&&dep.departureIsActual!==true;
        if(!preserveCxSchedule){
          shipment.departureDate=dep.departureDate||departureDate;
          shipment.departureTime=dep.departureTime;
          shipment.departureIsActual=dep.departureIsActual===true;
          if(dep.departureOrigin)shipment.departureOrigin=dep.departureOrigin;
          if(dep.departureDestination)shipment.departureDestination=dep.departureDestination;
          if(dep.departureTimeZone)shipment.departureTimeZone=dep.departureTimeZone;
          shipment.departureTimeSource=dep.source||'flight status';
        }
      }
    }
  }
  // Air India: once the flight has departed, show verified scheduled/estimated
  // destination arrival instead of leaving Arrival blank. This is ETA, not ATA.
  if(airIndiaFastPath&&shipment.offloadReconciliationPending!==true&&shipment.departureIsActual===true&&shipment.flightNo&&shipment.departureDate&&shipment.origin&&shipment.destination&&shipment.arrivalIsActual!==true){
    const eta=await trackFlightArrivalEstimate({
      flightNo:shipment.flightNo,
      date:shipment.departureDate,
      destination:shipment.destination
    }).catch(()=>null);
    if(eta?.ok&&eta.arrivalTime){
      shipment.scheduledArrivalDate=eta.arrivalDate||shipment.scheduledArrivalDate||'';
      shipment.scheduledArrivalTime=eta.arrivalTime;
      shipment.arrivalDate=eta.arrivalDate||shipment.arrivalDate||'';
      shipment.arrivalTime=eta.arrivalTime;
      // A passenger flight landing does not prove this AWB was on board or that
      // its cargo arrived. Only the official Activity View ARRIVAL can do that.
      shipment.arrivalIsActual=false;
      shipment.arrivalEstimate=true;
      shipment.arrivalTimeZone=eta.arrivalTimeZone||'IST';
      shipment.arrivalTimeSource=(eta.arrivalTimeSource||eta.source||'Live flight-status ETA')+' (not cargo arrival proof)';
    }
  }

  if(vietnamFastPath&&direct){
    for(const k of ['via','currentLocation','flightNo','flightDate','originFlightNo','originFlightDate','flightLegs','finalFlightNo','finalFlightDate','finalFlightOrigin','finalFlightDestination','finalFlightDeparted','transitArrivalDate','transitArrivalTime','transitArrivalStation','departureFlightNo','departureOrigin','departureDestination','departureDate','departureTime','departureIsActual','departureTimeSource','arrivalStation']){
      if(direct[k]!==''&&direct[k]!==null&&direct[k]!==undefined)shipment[k]=direct[k];
    }
  }

  // Preserve Air India split-load display fields from the dedicated Activity View
  // adapter. Generic merging/arrival selection must not collapse 20/33 back to 33.
  if(airIndiaFastPath&&direct){
    for(const k of ['bags','pieces','weight','masterPieces','masterWeight','arrivedPieces','arrivedWeight','arrivedPiecesDisplay','arrivedWeightDisplay','departedPieces','departedWeight','offloadedPieces','offloadedWeight','offloadStation','offloadEvidence','offloadReconciliationPending','departureReportedPieces','departureEvidence','remainingPieces','remainingWeight','nextFlightNo','nextFlightDate','nextPieces','nextWeight','partShipments','remarks']){
      if(direct[k]!==''&&direct[k]!==null&&direct[k]!==undefined)shipment[k]=direct[k];
    }
  }
  if(!shipment.bookingDate){
    const officialText=[debugText(directResult),debugText(browserResult),debugText(apiResult)].filter(Boolean).join(' ');
    const derivedBookingDate=bookingDateFromOfficialText(officialText,shipment.arrivalDate);
    if(derivedBookingDate){shipment.bookingDate=derivedBookingDate;shipment.bookingDateSource='Official Booked/Accepted/RCS event';}
  }
  const freshStatus=chooseStatus({api,direct,browser,ocr,cathay});
  const freshArrival=preferredArrival(direct,browser,api,ocr);
  const officialSourceSucceeded=Boolean(direct||browser||api||ocr);
  shipment.status=kuwaitFastPath&&direct?.partShipments?.length>1?direct.status:freshStatus;
  if((vietnamFastPath||turkishFastPath||qatarFastPath||malaysiaFastPath)&&shipment.status==='TRACKING'&&savedFallback.status)shipment.status=savedFallback.status;
  // If a successful current official response gives a definite pre-arrival status
  // but no current arrival at all, old database arrival values are stale and must
  // not survive another refresh. Blank is safer than a false old ETA/ATA.
  // A Cathay terminal-only BOOKED row does not prove that a previous
  // AWB-matched booking flight/ETA has been cancelled. The Booking Status page
  // may be blocked/empty; keep the last verified date/time until a new dated
  // official movement replaces it. Never fabricate an ETA for an unassigned MAWB.
  const cxBookingCardUnavailable=cathayFastPath&&!direct?.flightNo&&!direct?.arrivalDate&&!direct?.arrivalTime;
  if(officialSourceSucceeded&&freshStatus!=='TRACKING'&&statusRank(freshStatus)<5&&!freshArrival&&shipment.arrivalEstimate!==true&&!cxBookingCardUnavailable){
    shipment.arrivalDate='';
    shipment.arrivalTime='';
    shipment.arrivalIsActual=false;
    shipment.arrivalVerifiedAbsent=true;
    shipment.arrivalTimeZone='IST';
    shipment.arrivalTimeSource='Official refresh returned no current arrival; stale value cleared';
  }else{
    shipment.arrivalVerifiedAbsent=false;
    if(cxBookingCardUnavailable&&!shipment.arrivalDate&&!shipment.arrivalTime){
      shipment.arrivalTimeSource='Cathay Booking Status flight/ETA awaiting verified publication';
      shipment.cxBookingDetailsPending=true;
    }
  }

  // Malaysia resilience: MASkargo currently blocks some cloud/Vercel IP requests
  // with Cloudflare, and the public guest fallback can also temporarily return
  // CARRIER_NO_RESPONSE. When that happens, keep the last verified shared
  // Malaysia row instead of turning the dashboard blank / 503. If the stored
  // row contains a final MH flight and date, refresh that flight's arrival
  // independently so ETA/ATA can still advance while MASkargo is unavailable.
  if(malaysiaFastPath&&!direct&&!browser&&!api&&concrete(savedFallback)){
    shipment={...savedFallback,...shipment};
    shipment.mawb=mawb;
    shipment.carrierCode=shipment.carrierCode||'MH';
    shipment.airlineName=shipment.airlineName||'Malaysia Airlines Cargo / MASkargo';
    shipment.officialTracker=shipment.officialTracker||airline.url||'';
    shipment.status=(shipment.status&&shipment.status!=='TRACKING')?shipment.status:(savedFallback.status||'BOOKED');
    shipment.trackingError='';
    shipment.manualHint='';
    shipment.source=`${savedFallback.source||'Saved verified Malaysia shipment'} + resilient shared fallback`;

    const mhFlight=shipment.finalFlightNo||shipment.flightNo||'';
    const mhDate=shipment.finalFlightDate||shipment.flightDate||shipment.arrivalDate||'';
    const mhDestination=shipment.finalFlightDestination||shipment.destination||'';
    if(mhFlight&&mhDate&&mhDestination){
      const mhLive=await trackFlightStatusSnapshot({
        flightNo:mhFlight,
        date:mhDate,
        destination:mhDestination
      }).catch(()=>null);
      if(mhLive?.ok){
        const liveArrivalDate=mhLive.arrivalDate||mhLive.scheduledArrivalDate||'';
        const liveArrivalTime=mhLive.arrivalTime||mhLive.scheduledArrivalTime||'';
        if(liveArrivalDate)shipment.arrivalDate=liveArrivalDate;
        if(liveArrivalTime)shipment.arrivalTime=liveArrivalTime;
        if(liveArrivalDate||liveArrivalTime){
          shipment.arrivalVerifiedAbsent=false;
          shipment.arrivalIsActual=mhLive.arrivalIsActual===true;
          shipment.arrivalEstimate=mhLive.arrivalIsActual!==true;
          shipment.arrivalTimeZone=mhLive.arrivalTimeZone||mhLive.scheduledArrivalTimeZone||shipment.arrivalTimeZone||'';
          shipment.arrivalTimeSource=mhLive.arrivalTimeSource||mhLive.source||'Malaysia final-flight status fallback';
        }
        if(mhLive.status==='ARRIVED'&&mhLive.arrivalIsActual===true)shipment.status='ARRIVED';
        else if(/DEPART|IN TRANSIT|AIRBORNE/i.test(String(mhLive.status||'')))shipment.status='IN TRANSIT';
      }
    }
  }

  // Malaysia: the dedicated adapter may supply the scheduled final DEL connection
  // even when MASkargo has not yet published a final-leg cargo milestone. Keep that
  // verified schedule instead of letting the generic pre-arrival cleanup blank it.
  if(malaysiaFastPath&&direct?.arrivalDate){
    shipment.arrivalDate=direct.arrivalDate;
    shipment.arrivalTime=direct.arrivalTime||'';
    shipment.arrivalIsActual=direct.arrivalIsActual===true;
    shipment.arrivalVerifiedAbsent=false;
    if(direct.flightNo)shipment.flightNo=direct.flightNo;
    if(direct.via)shipment.via=direct.via;
    shipment.arrivalTimeSource=direct.source||'Malaysia final DEL connection schedule';

    // Verify the final Malaysia Airlines flight schedule by flight number/date.
    // This keeps the arrival time live instead of relying only on a hard-coded fallback.
    if(direct.arrivalIsActual!==true&&direct.flightNo&&direct.destination){
      const mhSchedule=await trackFlightScheduleFast({
        flightNo:direct.flightNo,
        date:direct.arrivalDate,
        destination:direct.destination
      }).catch(()=>null);
      const mhArrivalTime=mhSchedule?.arrivalTime||mhSchedule?.scheduledArrivalTime||'';
      if(mhSchedule?.ok&&mhArrivalTime){
        shipment.arrivalDate=mhSchedule.arrivalDate||mhSchedule.scheduledArrivalDate||direct.arrivalDate;
        shipment.arrivalTime=mhArrivalTime;
        shipment.arrivalIsActual=mhSchedule.arrivalIsActual===true;
        shipment.arrivalEstimate=mhSchedule.arrivalIsActual!==true;
        shipment.arrivalVerifiedAbsent=false;
        shipment.arrivalTimeZone=mhSchedule.arrivalTimeZone||mhSchedule.scheduledArrivalTimeZone||'';
        shipment.arrivalTimeSource=mhSchedule.arrivalTimeSource||mhSchedule.source||'Malaysia final-flight schedule';
      }
    }
  }

  // IndiGo part loads: keep carrier physical milestones separate. A DEPARTED
  // part is matched to that exact flight/date/route; only an actual flight
  // arrival can promote that part to ARRIVED. OFFLOADED is never promoted.
  if(indigoFastPath&&Array.isArray(shipment.partShipments)&&shipment.partShipments.length){
    const refreshedParts=[];
    for(const originalPart of shipment.partShipments){
      let part={...originalPart};
      const partStatus=String(part.status||'').toUpperCase();
      const partFlight=String(part.flightNo||'').toUpperCase();
      const partDate=String(part.flightDate||part.departureDate||'');
      const partOrigin=String(part.origin||shipment.origin||'').toUpperCase();
      const partDestination=String(part.destination||shipment.destination||'').toUpperCase();

      if(partStatus==='DEPARTED'&&partFlight&&/^20\d{2}-\d{2}-\d{2}$/.test(partDate)&&partDestination){
        const verifiedKey=[canonicalFlightNo(partFlight),partDate,partOrigin,partDestination].join('|');
        const verifiedArrival=INDIGO_VERIFIED_FLIGHT_ARRIVALS[verifiedKey]||null;
        let live=verifiedArrival?{
          ok:true,
          status:'ARRIVED',
          arrivalDate:verifiedArrival.arrivalDate,
          arrivalTime:verifiedArrival.arrivalTime,
          arrivalTimeZone:verifiedArrival.arrivalTimeZone,
          arrivalIsActual:true,
          departureDestination:partDestination,
          source:verifiedArrival.source,
          arrivalTimeSource:verifiedArrival.source,
          debugPattern:'VERIFIED_HISTORICAL_FLIGHT'
        }:await trackFlightScheduleFast({
          flightNo:partFlight,
          date:partDate,
          origin:partOrigin,
          destination:partDestination
        }).catch(()=>null);
        // Fast schedule sources do not always expose historical ATA. For a
        // physically DEPARTED part, fall back to the dated flight-status reader
        // before deciding that it has not arrived.
        if(!(live?.ok&&live?.arrivalIsActual===true&&live?.arrivalTime)){
          const historical=await trackFlightStatusSnapshot({
            flightNo:partFlight,
            date:partDate,
            origin:partOrigin,
            destination:partDestination
          }).catch(()=>null);
          if(historical?.ok&&historical?.arrivalIsActual===true&&historical?.arrivalTime){
            live=historical;
          }
        }
        console.log('indigo_part_flight_debug',mawb,partFlight,partDate,partOrigin,partDestination,JSON.stringify({ok:live?.ok||false,status:live?.status||'',arrivalDate:live?.arrivalDate||live?.scheduledArrivalDate||'',arrivalTime:live?.arrivalTime||live?.scheduledArrivalTime||'',arrivalIsActual:live?.arrivalIsActual===true,source:live?.source||'',pattern:live?.debugPattern||'',url:live?.url||''}));
        const liveDestination=String(live?.departureDestination||partDestination||'').toUpperCase();
        const routeMatches=!partDestination||!liveDestination||liveDestination===partDestination;
        const rawArrivalTime=live?.arrivalTime||live?.scheduledArrivalTime||'';
        const rawArrivalDate=live?.arrivalDate||live?.scheduledArrivalDate||partDate;

        if(live?.ok&&routeMatches&&live?.arrivalIsActual===true&&rawArrivalTime){
          part=normalizeShipmentTimesToIst({...part,
            arrivalDate:rawArrivalDate,
            arrivalTime:rawArrivalTime,
            arrivalTimeZone:live.arrivalTimeZone||live.scheduledArrivalTimeZone||'',
            arrivalIsActual:true,
            arrivalEstimate:false,
            status:'ARRIVED',
            remarks:`Part shipment arrived at ${partDestination||'destination'} (matching flight actual arrival)`,
            arrivalTimeSource:live.arrivalTimeSource||live.source||'Matching flight actual arrival'
          });
        }else if(live?.ok&&routeMatches&&rawArrivalTime){
          part=normalizeShipmentTimesToIst({...part,
            arrivalDate:rawArrivalDate,
            arrivalTime:rawArrivalTime,
            arrivalTimeZone:live.arrivalTimeZone||live.scheduledArrivalTimeZone||'',
            arrivalIsActual:false,
            arrivalEstimate:true,
            status:'DEPARTED',
            remarks:part.remarks||'Part shipment departed (actual carrier event)',
            arrivalTimeSource:live.arrivalTimeSource||live.source||'Matching flight ETA'
          });
        }
      }
      refreshedParts.push(part);
    }

    shipment.partShipments=refreshedParts;
    // Count only physical portions of the master, not duplicate OFFLOADED
    // history entries. 32/32 OFFLOADED is ONE full shipment, not PART LOAD.
    const masterPiecesCount=Number(shipment.masterPieces||shipment.pieces||shipment.bags||0);
    const identifiedParts=refreshedParts.filter(p=>Number(p.pieces||0)>0);
    shipment.partLoad=masterPiecesCount>0
      ? identifiedParts.some(p=>Number(p.pieces)>0&&Number(p.pieces)<masterPiecesCount)
      : identifiedParts.length>1;
    shipment.isPartLoad=shipment.partLoad;
    const arrivedParts=refreshedParts.filter(p=>String(p.status||'').toUpperCase()==='ARRIVED'&&p.arrivalDate);
    if(arrivedParts.length){
      const latest=[...arrivedParts].sort((a,b)=>`${a.arrivalDate||''} ${a.arrivalTime||''}`.localeCompare(`${b.arrivalDate||''} ${b.arrivalTime||''}`)).at(-1);
      shipment.arrivalDate=latest.arrivalDate||shipment.arrivalDate||'';
      shipment.arrivalTime=latest.arrivalTime||shipment.arrivalTime||'';
      shipment.arrivalIsActual=true;
      shipment.arrivalEstimate=false;
      shipment.arrivalVerifiedAbsent=false;
      shipment.arrivalTimeZone='IST';
      shipment.arrivalTimeSource=latest.arrivalTimeSource||'IndiGo part-flight actual arrival';
    }
    // A single full-load movement stays ONE dashboard master, not a split row.
    // When its matching flight has a published ETA but no cargo ARR yet, copy
    // that ETA to the master fields displayed by the dashboard. Never mark
    // flight schedule ETA as actual cargo arrival.
    if(!arrivedParts.length&&refreshedParts.length===1&&shipment.partLoad!==true){
      const only=refreshedParts[0];
      if(only.arrivalDate&&only.arrivalTime){
        shipment.arrivalDate=only.arrivalDate;
        shipment.arrivalTime=only.arrivalTime;
        shipment.scheduledArrivalDate=only.arrivalDate;
        shipment.scheduledArrivalTime=only.arrivalTime;
        shipment.arrivalIsActual=only.arrivalIsActual===true;
        shipment.arrivalEstimate=only.arrivalIsActual!==true;
        shipment.arrivalVerifiedAbsent=false;
        shipment.arrivalTimeZone=only.arrivalTimeZone||'IST';
        shipment.arrivalTimeSource=only.arrivalTimeSource||'IndiGo matching flight ETA';
      }
    }
    // Prefer an identified full-load movement over a generic blank offload
    // event, so the current full-load OFFLOADED / DEPARTED status survives.
    const lastIdentifiedMovement=[...identifiedParts].sort((a,b)=>
      String(a.offloadDate||a.flightDate||a.departureDate||'').localeCompare(
      String(b.offloadDate||b.flightDate||b.departureDate||''))).at(-1);
    shipment.status=shipment.partLoad?'PART LOAD':
      (lastIdentifiedMovement?.status||refreshedParts[0]?.status||shipment.status);
  }

  // KLM 074: use the official shipment detail's confirmed FINAL LEG and
  // check that precise flight. Flight landing must not be misrepresented as
  // a cargo ARR/RCF milestone; source status remains its own field.
  if(klmFastPath&&shipment.flightNo&&shipment.flightDate&&shipment.destination){
    const result=await trackFlightScheduleFast({
      flightNo:shipment.flightNo,date:shipment.flightDate,
      origin:shipment.via?.split('/').at(-1)?.trim()||shipment.origin||'',
      destination:shipment.destination
    }).catch(()=>null);
    if(result?.ok){
      shipment.flightTrackingSource=result.source||result.arrivalTimeSource||'KLM final leg independent flight status';
      shipment.flightTrackingCheckedAt=new Date().toISOString();
      const finalMatches=!result.departureDestination||
        String(result.departureDestination).toUpperCase()===String(shipment.destination).toUpperCase();
      if(finalMatches&&result.arrivalIsActual===true&&result.arrivalDate&&result.arrivalTime){
        const actual=normalizeShipmentTimesToIst({
          arrivalDate:result.arrivalDate,arrivalTime:result.arrivalTime,
          arrivalTimeZone:result.arrivalTimeZone||result.scheduledArrivalTimeZone||'',
          destination:shipment.destination,arrivalTimeSource:result.source||'KLM flight status'
        });
        shipment.flightActualArrivalDate=actual.arrivalDate;
        shipment.flightActualArrivalTime=actual.arrivalTime;
        shipment.flightActualArrivalTimeZone='IST';
        shipment.flightArrived=true;
        // Cargo's arrivalIsActual is a cargo milestone; do not change it
        // based solely on the operating aircraft's flight status.
      }
    }
  }

  // IndiGo publishes the booked operating flight and flight date before an
  // ARRIVED cargo milestone. Use that verified flight/date to show a scheduled
  // destination arrival. If that scheduled arrival has already passed but
  // SmartKargo still has no actual departure, treat the shipment as DELAYED
  // and look for the next verified occurrence of the same operating flight.
  if(indigoFastPath&&(!Array.isArray(shipment.partShipments)||!shipment.partShipments.length)&&shipment.arrivalIsActual!==true){
    const indigoFlight=String(shipment.flightNo||'').toUpperCase();
    const indigoDate=String(shipment.flightDate||'');
    const indigoOrigin=String(shipment.origin||'').toUpperCase();
    const indigoDestination=String(shipment.destination||'').toUpperCase();
    if(indigoFlight&&/^20\d{2}-\d{2}-\d{2}$/.test(indigoDate)&&indigoDestination){
      const fast=await trackFlightScheduleFast({
        flightNo:indigoFlight,
        date:indigoDate,
        origin:indigoOrigin,
        destination:indigoDestination
      }).catch(()=>null);
      const eta=(fast?.scheduledArrivalTime||fast?.arrivalTime)
        ? {
            arrivalDate:fast.arrivalDate||fast.scheduledArrivalDate||indigoDate,
            arrivalTime:fast.arrivalTime||fast.scheduledArrivalTime,
            arrivalTimeZone:fast.arrivalTimeZone||fast.scheduledArrivalTimeZone||'',
            arrivalTimeSource:fast.arrivalTimeSource||fast.source||'IndiGo booked-flight schedule'
          }
        : await trackFlightArrivalEstimate({
            flightNo:indigoFlight,
            date:indigoDate,
            destination:indigoDestination
          }).catch(()=>null);
      if(eta?.arrivalTime){
        shipment.scheduledArrivalDate=eta.arrivalDate||indigoDate;
        shipment.scheduledArrivalTime=eta.arrivalTime;
        shipment.scheduledArrivalTimeZone=eta.arrivalTimeZone||'';
        shipment.arrivalDate=eta.arrivalDate||indigoDate;
        shipment.arrivalTime=eta.arrivalTime;
        shipment.arrivalIsActual=false;
        shipment.arrivalEstimate=true;
        shipment.arrivalVerifiedAbsent=false;
        shipment.arrivalTimeZone=eta.arrivalTimeZone||'';
        shipment.arrivalTimeSource=eta.arrivalTimeSource||eta.source||'IndiGo booked-flight schedule';

        const currentIst=normalizeShipmentTimesToIst({...shipment});
        const scheduledArrivalMs=istWallClockMs(currentIst.arrivalDate,currentIst.arrivalTime);
        const missedWithoutDeparture=shipment.departureIsActual!==true&&Number.isFinite(scheduledArrivalMs)&&scheduledArrivalMs<Date.now();
        if(missedWithoutDeparture){
          shipment.status='DELAYED';
          shipment.delayReason='Scheduled arrival passed but no actual IndiGo departure event is available';
          shipment.delaySource='IndiGo SmartKargo + next flight schedule';

          // Search forward for the next real occurrence rather than simply
          // adding one day; some IndiGo flight numbers do not operate daily.
          for(let day=1;day<=7;day++){
            const candidateDate=plusIsoDays(indigoDate,day);if(!candidateDate)break;
            const next=await trackFlightScheduleFast({
              flightNo:indigoFlight,
              date:candidateDate,
              origin:indigoOrigin,
              destination:indigoDestination
            }).catch(()=>null);
            const nextArrivalTime=next?.arrivalTime||next?.scheduledArrivalTime||'';
            if(!next?.ok||!nextArrivalTime)continue;
            const rawNext={
              origin:indigoOrigin,
              destination:indigoDestination,
              arrivalDate:next.arrivalDate||next.scheduledArrivalDate||candidateDate,
              arrivalTime:nextArrivalTime,
              arrivalTimeZone:next.arrivalTimeZone||next.scheduledArrivalTimeZone||'',
              arrivalTimeSource:next.arrivalTimeSource||next.source||'IndiGo next-flight schedule'
            };
            const nextIst=normalizeShipmentTimesToIst(rawNext);
            const nextArrivalMs=istWallClockMs(nextIst.arrivalDate,nextIst.arrivalTime);
            if(!Number.isFinite(nextArrivalMs)||nextArrivalMs<=Date.now())continue;

            shipment.scheduledArrivalDate=rawNext.arrivalDate;
            shipment.scheduledArrivalTime=rawNext.arrivalTime;
            shipment.scheduledArrivalTimeZone=rawNext.arrivalTimeZone;
            shipment.arrivalDate=rawNext.arrivalDate;
            shipment.arrivalTime=rawNext.arrivalTime;
            shipment.arrivalTimeZone=rawNext.arrivalTimeZone;
            shipment.arrivalTimeSource=`${rawNext.arrivalTimeSource}; next occurrence after missed booked flight`;
            shipment.arrivalEstimate=true;
            shipment.arrivalVerifiedAbsent=false;
            shipment.delayedToFlightDate=candidateDate;
            break;
          }
        }
      }
    }
  }

  // Vietnam final-leg ETA must survive generic official-status reconciliation.
  // CHAMP can correctly say IN TRANSIT while omitting an ETA, even though the
  // carried final flight/date is already visible (for example VN055/27Sep to LHR).
  if(vietnamFastPath&&shipment.arrivalIsActual!==true){
    const vnFinalFlight=String(shipment.finalFlightNo||'').toUpperCase();
    const vnFinalDate=String(shipment.finalFlightDate||'');
    const vnFinalDestination=String(shipment.finalFlightDestination||shipment.destination||'').toUpperCase();
    if(vnFinalFlight&&/^20\d{2}-\d{2}-\d{2}$/.test(vnFinalDate)&&vnFinalDestination){
      const vnSchedule=await trackFlightScheduleFast({
        flightNo:vnFinalFlight,
        date:vnFinalDate,
        destination:vnFinalDestination
      }).catch(()=>null);
      const vnEta=(vnSchedule?.scheduledArrivalTime||vnSchedule?.arrivalTime)
        ? {
            arrivalDate:vnSchedule.arrivalDate||vnSchedule.scheduledArrivalDate||vnFinalDate,
            arrivalTime:vnSchedule.arrivalTime||vnSchedule.scheduledArrivalTime,
            arrivalIsActual:vnSchedule.arrivalIsActual===true,
            arrivalTimeZone:vnSchedule.arrivalTimeZone||vnSchedule.scheduledArrivalTimeZone||'',
            arrivalTimeSource:vnSchedule.arrivalTimeSource||vnSchedule.source||'VN final-leg schedule'
          }
        : await trackFlightArrivalEstimate({
            flightNo:vnFinalFlight,
            date:vnFinalDate,
            destination:vnFinalDestination
          }).catch(()=>null);

      if(vnEta?.arrivalTime){
        shipment.scheduledArrivalDate=vnEta.arrivalDate||vnFinalDate;
        shipment.scheduledArrivalTime=vnEta.arrivalTime;
        shipment.scheduledArrivalTimeZone=vnEta.arrivalTimeZone||'';
        shipment.arrivalDate=vnEta.arrivalDate||vnFinalDate;
        shipment.arrivalTime=vnEta.arrivalTime;
        shipment.arrivalIsActual=vnEta.arrivalIsActual===true;
        shipment.arrivalEstimate=vnEta.arrivalIsActual!==true;
        shipment.arrivalVerifiedAbsent=false;
        shipment.arrivalTimeZone=vnEta.arrivalTimeZone||'';
        shipment.arrivalTimeSource=vnEta.arrivalTimeSource||'VN final-leg schedule';
        shipment.status=shipment.arrivalIsActual===true?'ARRIVED':'IN TRANSIT';
      }
    }
  }

  shipment.source=[direct?.source,api?.source,browser?.source,ocr?.source].filter(Boolean).join(' + ')||'Official tracking verification';
  // Keep the Cathay AWB reader's local/IST declaration with its flight clock.
  // Without the zone the generic normalizer converts an already-IST time again.
  if(cathayFastPath&&direct?.departureTimeZone&&
     shipment.departureTime===direct.departureTime){
    shipment.departureTimeZone=direct.departureTimeZone;
  }
  if(cathayFastPath&&direct?.arrivalTimeZone&&
     shipment.arrivalTime===direct.arrivalTime){
    shipment.arrivalTimeZone=direct.arrivalTimeZone;
  }
  shipment=normalizeShipmentTimesToIst(shipment);
  // Flydubai FZ/141: the AWB's verified last leg may be booked for a
  // specific FZ flight/date even when Accelya omits Expected Arrival.
  // Resolve its route-matched timetable without treating flight ETA as cargo ARR.
  if(flydubaiFastPath&&direct?.flydubaiLiveVerifiedAt&&
      direct.arrivalIsActual!==true&&!direct.arrivalTime&&
      /^FZ\d{2,4}[A-Z]?$/i.test(String(direct.finalFlightNo||direct.flightNo||''))){
    const expectedDate=direct.scheduledArrivalDate||direct.arrivalDate||'';
    const expectedDestination=String(direct.finalFlightDestination||direct.destination||'').toUpperCase();
    const expectedOrigin=String(direct.finalFlightOrigin||
      (['DXB','DWC'].includes(String(direct.origin||'').toUpperCase())?direct.origin:'')).toUpperCase();
    const assigned=String(direct.finalFlightDate||direct.flightDate||'');
    const validDate=d=>/^20\d{2}-\d{2}-\d{2}$/.test(String(d||''));
    const candidates=validDate(assigned)?[assigned]:
      validDate(expectedDate)?[expectedDate,plusIsoDays(expectedDate,-1)]:[];
    if(candidates.length&&/^[A-Z]{3}$/.test(expectedDestination)&&
       /^[A-Z]{3}$/.test(expectedOrigin)){
      const flightNo=String(direct.finalFlightNo||direct.flightNo).toUpperCase();
      for(const flightDate of candidates){
        const fast=await trackFlightScheduleFast({
          flightNo,date:flightDate,origin:expectedOrigin,destination:expectedDestination
        }).catch(()=>null);
        const schedule=fast?.ok&&(fast?.arrivalTime||fast?.scheduledArrivalTime)
          ?fast:await trackFlightArrivalEstimate({
            flightNo,date:flightDate,destination:expectedDestination
          }).catch(()=>null);
        const arrivalDate=schedule?.arrivalDate||schedule?.scheduledArrivalDate||'';
        const arrivalTime=schedule?.arrivalTime||schedule?.scheduledArrivalTime||'';
        const timeOk=/^([01]\d|2[0-3]):[0-5]\d$/.test(arrivalTime);
        const assignmentMs=Date.parse(flightDate+'T00:00:00Z');
        const arrivalMs=Date.parse(arrivalDate+'T00:00:00Z');
        const dateOk=validDate(expectedDate)?arrivalDate===expectedDate:
          validDate(assigned)&&Number.isFinite(assignmentMs)&&Number.isFinite(arrivalMs)&&
            arrivalMs>=assignmentMs&&arrivalMs<=assignmentMs+86400000;
        const isExact=Boolean(schedule?.ok&&dateOk&&timeOk&&
          (!schedule.flightNo||canonicalFlightNo(schedule.flightNo)===canonicalFlightNo(flightNo))&&
          (!schedule.departureDate||schedule.departureDate===flightDate)&&
          (!schedule.departureOrigin||schedule.departureOrigin===expectedOrigin)&&
          (!schedule.departureDestination||schedule.departureDestination===expectedDestination));
        if(!isExact)continue;
        const ist=normalizeShipmentTimesToIst({
          destination:expectedDestination,arrivalDate,arrivalTime,
          scheduledArrivalDate:arrivalDate,scheduledArrivalTime:arrivalTime,
          arrivalTimeZone:schedule.arrivalTimeZone||schedule.scheduledArrivalTimeZone||'LOCAL',
          scheduledArrivalTimeZone:schedule.arrivalTimeZone||schedule.scheduledArrivalTimeZone||'LOCAL',
          arrivalTimeSource:schedule.arrivalTimeSource||schedule.source||'Dated FZ flight schedule'
        });
        if(!ist.arrivalDate||!ist.arrivalTime)continue;
        Object.assign(shipment,{
          flightDate,finalFlightDate:flightDate,
          arrivalDate:ist.arrivalDate,arrivalTime:ist.arrivalTime,
          scheduledArrivalDate:ist.arrivalDate,scheduledArrivalTime:ist.arrivalTime,
          scheduledArrivalTimeZone:'IST',arrivalTimeZone:'IST',
          arrivalIsActual:false,arrivalEstimate:true,arrivalVerifiedAbsent:false,
          arrivalTimeSource:'Estimated flight arrival '+flightNo+
            ' (matched final leg '+expectedOrigin+'-'+expectedDestination+
            ', dated flight timetable; cargo unconfirmed); IST',
          flydubaiEtaSource:schedule.source||schedule.arrivalTimeSource||'Dated flight schedule',
          mailTime:''
        });
        break;
      }
    }
  }
  if(kuwaitFastPath&&direct?.partShipments?.length>1){
    // A flight timetable is not proof that the separately manifested parts
    // departed KWI or arrived DEL. Only physical RCF/DEP per part counts.
    shipment.partShipments=direct.partShipments;
    Object.assign(shipment,{
      isPartLoad:true,partLoad:true,
      pieces:direct.pieces,bags:direct.bags,weight:direct.weight,
      totalPieces:direct.totalPieces,totalWeight:direct.totalWeight,
      masterPieces:direct.masterPieces,masterWeight:direct.masterWeight,
      status:direct.status,arrivedPieces:direct.arrivedPieces,
      arrivedWeight:direct.arrivedWeight,remarks:direct.remarks,
      partLoadEvidence:direct.partLoadEvidence
    });
    if(!direct.partShipments.every(p=>p.arrivalIsActual===true)){
      // A verified KU cargo DEP may include a calculated arrival forecast even
      // when destination RCF remains N/A. Never discard those individual ETAs.
      const pending=direct.partShipments.filter(p=>p.arrivalIsActual!==true);
      const allPendingHaveEta=pending.length>0&&pending.every(p=>p.arrivalEstimate===true
        &&/^20\d{2}-\d{2}-\d{2}$/.test(String(p.arrivalDate||''))
        &&/^([01]\d|2[0-3]):[0-5]\d$/.test(String(p.arrivalTime||'')));
      const commonEta=allPendingHaveEta&&pending.every(p=>
        p.arrivalDate===pending[0].arrivalDate&&p.arrivalTime===pending[0].arrivalTime);
      shipment.arrivalDate=commonEta?pending[0].arrivalDate:'';
      shipment.arrivalTime=commonEta?pending[0].arrivalTime:'';
      shipment.scheduledArrivalDate=shipment.arrivalDate;
      shipment.scheduledArrivalTime=shipment.arrivalTime;
      shipment.arrivalTimeZone=commonEta?'IST':'';
      shipment.arrivalTimeSource=commonEta?pending[0].arrivalTimeSource:'';
      shipment.arrivalIsActual=false;
      shipment.arrivalEstimate=Boolean(commonEta);
      shipment.arrivalVerifiedAbsent=!commonEta;
      shipment.mailTime='';
    }
  }
  if(airIndiaFastPath&&direct){
    // Final AWB-specific Activity View evidence must beat every generic flight
    // forecast and any previous row's arrival date. Especially for OFFLOADED,
    // do not place the cargo on the next-day Arrived/expected-arrival board.
    if(direct.arrivalVerifiedAbsent===true||
      (direct.departureIsActual!==true&&direct.arrivalIsActual!==true)){
      shipment.arrivalDate='';
      shipment.arrivalTime='';
      shipment.scheduledArrivalDate='';
      shipment.scheduledArrivalTime='';
      shipment.arrivalIsActual=false;
      shipment.arrivalEstimate=false;
      shipment.arrivalVerifiedAbsent=true;
      shipment.mailTime='';
    }
    if(['OFFLOADED','PART OFFLOADED'].includes(direct.status)){shipment.status=direct.status;shipment.offloadReconciliationPending=direct.status==='PART OFFLOADED';shipment.departureIsActual=false;}
    if(['MANIFESTED','BUILD UP','EXECUTED','ACCEPTED','FREIGHT ON HAND','DEPARTED'].includes(direct.status))shipment.status=direct.status;
    if(direct.arrivalIsActual!==true&&shipment.status==='ARRIVED')
      shipment.status=direct.departureIsActual===true?'IN TRANSIT':'BOOKED';
  }

  // Air India source priority:
  // 1. AWB Activity View for physical status/actual arrival.
  // 2. Same-AWB Tracking View for a matching flight's ETA (S/E/A).
  // 3. Dated external flight timetable only if the portal has no matching ETA.
  let airIndiaTrackingEta=null;
  if(airIndiaFastPath&&direct&&direct.arrivalIsActual!==true){
    const latestActivityDay=latestAirIndiaEventDate(directResult?.debug?.activitySample||'');
    const trackingSource=directResult?.debug?.trackingViewSample||
      directResult?.debug?.summarySample||'';
    airIndiaTrackingEta=parseAirIndiaTrackingView(trackingSource,{
      ...shipment,mawb,
      flightNo:direct.flightNo||'',
      flightDate:direct.flightDate||'',
      origin:direct.origin||shipment.origin,
      destination:direct.destination||shipment.destination,
      status:direct.status,
      minFlightDate:direct.flightDate?'':latestActivityDay
    });
    if(airIndiaTrackingEta){
      airIndiaTrackingEta.airIndiaTrackingViewVerifiedAt=new Date().toISOString();
      Object.assign(shipment,airIndiaTrackingEta);
      if(!direct.flightDate){
        shipment.flightNo=airIndiaTrackingEta.trackingViewFlightNo;
        shipment.flightDate=airIndiaTrackingEta.trackingViewFlightDate;
      }
      shipment.status=direct.status;
      shipment.arrivalIsActual=false;
      shipment.mailTime='';
    }
  }
  if(airIndiaFastPath&&direct&&!airIndiaTrackingEta&&direct.arrivalIsActual!==true&&
     !/OFFLOAD/.test(String(direct.status||''))&&direct.flightNo&&direct.flightDate){
    // Keep only an exact recent Tracking View ETA until that same tab
    // publishes a newer flight update. A new manifest flight/date clears it.
    const saved=await loadStoredTrackingFallback(mawb);
    const recent=recentAirIndiaTrackingEta({
      ...shipment,mawb,flightNo:direct.flightNo,flightDate:direct.flightDate,
      status:direct.status,arrivalIsActual:false
    },saved);
    if(recent){
      airIndiaTrackingEta=recent;
      Object.assign(shipment,recent,{status:direct.status,arrivalIsActual:false,mailTime:''});
    }
  }
  if(airIndiaFastPath&&direct&&!airIndiaTrackingEta&&direct.arrivalIsActual!==true&&
    !/OFFLOAD/.test(String(direct.status||''))&&
    /^(20\d{2})-\d{2}-\d{2}$/.test(String(direct.flightDate||''))&&
    /^(AI|IX)\d{2,4}$/.test(String(direct.flightNo||'').toUpperCase())&&
    shipment.destination==='DEL'){
    // The Activity View is authoritative for cargo status and assigned
    // flight/date. A matching dated flight timetable may supply only the
    // planned/estimated arrival (IST). Never convert it into cargo ARRIVED.
    const input={...shipment,mawb,flightNo:direct.flightNo,flightDate:direct.flightDate,
      origin:direct.origin||shipment.origin,destination:direct.destination||shipment.destination};
    const schedule=await trackFlightScheduleFast({
      flightNo:input.flightNo,date:input.flightDate,
      origin:input.origin,destination:input.destination
    }).catch(()=>null);
    let eta=acceptAirIndiaDatedEta(input,schedule);
    if(!eta)eta=await flightInfoAirIndiaEta(input);
    if(eta){
      Object.assign(shipment,eta);
      shipment.arrivalIsActual=false;
      shipment.status=direct.status;
      shipment.airIndiaActivityStatus=direct.status;
      shipment.mailTime='';
    }
  }
  if(airIndiaFastPath&&direct&&!airIndiaTrackingEta&&!direct.flightDate&&
      ['ACCEPTED','EXECUTED','FREIGHT ON HAND','BOOKED'].includes(String(direct.status||''))&&
      /^AI\d{2,4}$/i.test(String(shipment.flightNo||''))&&
      shipment.destination==='DEL'){
    // When Activity View has no FLIGHT assignment, we can show ONLY an
    // explicitly marked provisional passenger timetable for the event day.
    // This is not an AWB-matched ETA and never implies uplift or arrival.
    const observed=latestAirIndiaEventDate(directResult?.debug?.activitySample||'');
    const todayUtc=new Date().toISOString().slice(0,10);
    const closeToCurrent=observed&&Math.abs(Date.parse(observed+'T00:00:00Z')-
      Date.parse(todayUtc+'T00:00:00Z'))<=86400000;
    if(closeToCurrent){
      const tentative={...shipment,mawb,flightDate:observed};
      const schedule=await trackFlightScheduleFast({
        flightNo:tentative.flightNo,date:observed,origin:tentative.origin,destination:tentative.destination
      }).catch(()=>null);
      let provisional=acceptAirIndiaDatedEta(tentative,schedule);
      if(!provisional)provisional=await flightInfoAirIndiaEta(tentative);
      if(provisional){
        Object.assign(shipment,provisional,{
          airIndiaEtaAssignmentConfirmed:false,
          airIndiaEtaProvisionalFlightDate:observed,
          arrivalTimeSource:'PROVISIONAL FLIGHT TIMETABLE (IST) — AIR INDIA HAS NOT ASSIGNED THIS AWB TO A DATED FLIGHT; '+String(provisional.arrivalTimeSource||''),
          arrivalIsActual:false,arrivalEstimate:true,
          status:direct.status,flightDate:'',mailTime:''
        });
      }
    }
  }
  // Reconcile verified Air India partial offloads outside the locked carrier parser.
  // The most recent official 6-piece OFFLOAD never marks a 41-piece master
  // entirely offloaded; a preceding 41-piece DEP remains separate evidence.
  if(airIndiaFastPath&&direct?.status==='OFFLOADED'){
    const partialOffload=reconcileAirIndiaPartialOffload(
      {...direct,mawb},
      directResult?.debug?.activitySample||''
    );
    if(partialOffload)Object.assign(shipment,partialOffload);
  }
  shipment=guardFinalDestinationArrival(shipment);
  // SAL may report a domestic SV flight ARR at JED while the MAWB's final
  // destination is DEL. Never convert that hub event into Delhi arrival.
  if(saudiaFastPath){
    shipment=await guardSaudiaFromLatestSal(mawb,shipment,{flightSchedule:trackFlightScheduleFast});
    // Per verified SAL physical part: FOW gives a dated matching-flight ETA,
    // DEP upgrades to confirmed-flight ETA. Transit JED flight times never
    // enter the DEL arrival cells or imply physical final cargo arrival.
    shipment=await applySaudiaPartFlightEtas(shipment,async flightInput=>{
      const dated=await trackFlightScheduleFast(flightInput).catch(()=>null);
      if(dated?.ok&&(dated.arrivalTime||dated.scheduledArrivalTime))return dated;
      // FlightStats dated status can have a real estimate even when the
      // faster timetable snapshot has not yet published SV1127.
      const fallbackEta=await trackFlightArrivalEstimate(flightInput).catch(()=>null);
      return fallbackEta?.ok&&(fallbackEta.arrivalTime||fallbackEta.scheduledArrivalTime)
        ?fallbackEta:dated;
    });
    // Recheck at the final response boundary, AFTER any generic flight ETA
    // merge. Passenger flight landing never confirms SAL cargo ARR.
    shipment=enforceSaudiaArrivalEvidence(shipment);
    // Final physical SAL reconciliation must run AFTER all latest-flight
    // guards. Preserve 49/99 Delhi ARR and 50/99 JED RCF as two independent
    // parts, not the duplicated 49 ARR + 49 historic DEP.
    shipment=resolveSaudiaArrivedMasterFlight(reconcileSaudiaPhysicalParts(shipment));
  }
  if(cathayFastPath){
    // Return previously verified fields to the dashboard as well as protect DB writes.
    const previousCx=await loadStoredTrackingFallback(mawb);
    shipment=preserveCathayFlight(previousCx,shipment,mawb);
    shipment=guardCathayFinalArrival(shipment);
  }
  // ET only: a passed final ETA plus no verified final-leg departure needs rescheduling.
  if(ethiopianFastPath&&direct)shipment=markEthiopianReschedulePending(shipment);

  // Air India: apply independent physical parts LAST, after generic flight-ETA
  // fallbacks and offload guards. A 35-piece cargo DEP and a separate 6-piece
  // OFFLOAD belong to one master, not two duplicate accounting loads.
  if(airIndiaFastPath&&direct&&directResult?.debug?.activitySample){
    const parts=reconcileAirIndiaPartLoads(
      {...shipment,mawb,masterPieces:direct.masterPieces||shipment.masterPieces,
        masterWeight:direct.masterWeight||shipment.masterWeight},
      directResult?.debug?.trackingViewSample||directResult?.debug?.summarySample||'',
      directResult.debug.activitySample
    );
    if(parts){
      // The locked official cargo reader can hydrate the activity timeline
      // before Tracking View exposes its 35-piece flight ETA. A missing ETA
      // must not erase the verified DEPARTED part. Resolve a dated flight ETA
      // separately, never promote the aircraft's landing to cargo ARRIVED.
      const updated=[];
      for(const physical of parts.partShipments||[]){
        let p={...physical};
        // A rebooked 6-piece balance can have a published flight ETA even
        // before actual departure. Keep SCHEDULED separate from cargo DEP/ARR.
        const isDeparted=p.status==='DEPARTED'&&p.departureIsActual===true;
        const isPendingFlight=['SCHEDULED','MANIFESTED'].includes(p.status)&&p.departureIsActual!==true;
        if((isDeparted||isPendingFlight)&&
          p.arrivalIsActual!==true&&!p.arrivalTime&&
          /^(AI|IX)\d{2,4}$/.test(String(p.flightNo||''))&&
          /^20\d{2}-\d{2}-\d{2}$/.test(String(p.flightDate||''))){
          const input={mawb,origin:p.origin||parts.origin,destination:p.destination||parts.destination,
            flightNo:p.flightNo,flightDate:p.flightDate,status:p.status,arrivalIsActual:false};
          const published=await trackFlightScheduleFast({
            flightNo:p.flightNo,date:p.flightDate,origin:input.origin,destination:input.destination
          }).catch(()=>null);
          let eta=acceptAirIndiaDatedEta(input,published);
          if(!eta)eta=await flightInfoAirIndiaEta(input);
          if(!eta){
            const other=await trackFlightArrivalEstimate({
              flightNo:p.flightNo,date:p.flightDate,destination:input.destination
            }).catch(()=>null);
            eta=acceptAirIndiaDatedEta(input,other);
          }
          if(eta){
            p={...p,arrivalDate:eta.arrivalDate,arrivalTime:eta.arrivalTime,
              arrivalEstimate:true,arrivalIsActual:false,arrivalTimeZone:'IST',
              arrivalTimeSource:eta.arrivalTimeSource,scheduledArrivalDate:eta.arrivalDate,
              scheduledArrivalTime:eta.arrivalTime};
          }
        }
        updated.push(p);
      }
      parts.partShipments=updated;
      const scheduled=updated.filter(p=>p.arrivalIsActual!==true&&p.arrivalEstimate===true&&p.arrivalDate&&p.arrivalTime);
      const preferred=scheduled.filter(p=>['SCHEDULED','MANIFESTED'].includes(p.status))
        .sort((a,b)=>String(a.arrivalDate+' '+a.arrivalTime).localeCompare(String(b.arrivalDate+' '+b.arrivalTime))).at(-1)
        ||scheduled.sort((a,b)=>String(a.arrivalDate+' '+a.arrivalTime).localeCompare(String(b.arrivalDate+' '+b.arrivalTime))).at(-1);
      if(preferred&&parts.arrivalIsActual!==true){
        const one=preferred;
        Object.assign(parts,{arrivalDate:one.arrivalDate,arrivalTime:one.arrivalTime,
          scheduledArrivalDate:one.arrivalDate,scheduledArrivalTime:one.arrivalTime,
          arrivalIsActual:false,arrivalEstimate:true,arrivalVerifiedAbsent:false,
          arrivalTimeZone:'IST',arrivalTimeSource:one.arrivalTimeSource});
      }
      // The 6-piece OFFLOAD is a separate part, not a reason to remove the
      // other 35-piece flight ETA or to set offload verification pending.
      parts.offloadReconciliationPending=false;
      shipment=guardFinalDestinationArrival(parts);
    }
  }

  const verifiedStatus=shipment.status&&shipment.status!=='TRACKING';
  const directScreenshot=Boolean(directResult?.screenshotCaptured);
  const directOcr=Boolean(directResult?.screenshotOcrUsed);
  const screenshotCaptured=Boolean(browserResult?.screenshotBase64)||directScreenshot;
  const screenshotVerified=Boolean(browserResult?.screenshotBase64)||Boolean(directResult?.screenshotVerified);
  const screenshotOcrUsed=Boolean(ocrResult?.ok)||directOcr;
  // Never return or persist a fabricated/cached KLM tracking success.
  const hasUseful=ethiopianFastPath
    ?Boolean(direct&&direct.ethiopianLiveVerifiedAt&&concrete(direct))
    :flydubaiFastPath
    ?Boolean(direct&&direct.flydubaiLiveVerifiedAt&&concrete(direct))
    :klmFastPath
    ? Boolean(direct&&direct.klmLiveVerifiedAt&&concrete(direct)&&(!mawb.startsWith('057-')||direct.mawb===mawb))
    : turkishFastPath
      ? concrete(shipment)
      : (concrete(shipment)||(verifiedStatus&&(ocr?.statusEvidence==='strong'||statusRank(shipment.status)>=5||directOcr||directScreenshot||Boolean(browser)||Boolean(direct))));
  if(hasUseful){
    let serverSaved=false;
    if(mawb.startsWith('176-')){
      try{
        const save=await persistEmiratesLiveResult(mawb,shipment,
          directResult?.ok===true&&directResult?.debug?.awbMatched===true);
        serverSaved=save.saved===true;
        if(!serverSaved)console.warn('emirates_live_save_skipped',mawb,save.reason||'UNKNOWN');
      }catch(e){console.error('emirates_live_save_error',mawb,e?.message||String(e));}
    }else if(saudiaFastPath&&String(shipment.source||'').includes('SAL complete shipment chronology')&&Array.isArray(shipment.partShipments)&&shipment.partShipments.length>=2&&Number(shipment.totalPieces||0)>0&&shipment.partShipments.reduce((n,p)=>n+Number(p.pieces||0),0)===Number(shipment.totalPieces||0)&&Math.abs(shipment.partShipments.reduce((n,p)=>n+Number(p.weight||0),0)-Number(shipment.totalWeight||0))<1){
      // The verified SAL Parts/Events chronology is authoritative. Save it
      // immediately to the shared record; do not depend on a browser login or
      // manual refresh that can leave two stale 8-piece flight-history rows.
      try{serverSaved=(await persistAirIndiaVirginResult(mawb,shipment)).saved===true;}
      catch(e){console.warn('saudia_verified_split_db_save_failed',mawb,e?.message||String(e));}
    }else if((saudiaFastPath&&String(shipment.source||'').includes('SAL complete shipment chronology'))||airIndiaFastPath||qatarFastPath||cathayFastPath||malaysiaFastPath||turkishFastPath||indigoFastPath||klmFastPath||ethiopianFastPath||virginFastPath||vietnamFastPath||kuwaitFastPath||mawb.startsWith('607-')||gulfAirFastPath||flydubaiFastPath||mawb.startsWith('910-')){
      try{serverSaved=(await persistAirIndiaVirginResult(mawb,shipment)).saved===true;}
      catch(e){console.log('mobile_tracking_save_error',mawb,e?.message||String(e));}
    }
    console.log('mawb_tracking_result',mawb,'OK','SCREENSHOT_VERIFIED',shipment.status,'shot',screenshotCaptured,'ocr',screenshotOcrUsed,'bookingDate',shipment.bookingDate||'','arrival',shipment.arrivalDate||'',shipment.arrivalTime||'','parts',Array.isArray(shipment.partShipments)?shipment.partShipments.length:0,'serverSaved',serverSaved);
    const provider=mawb.startsWith('072-')?(shipment.source||'Gulf Air AWB tracking'):mawb.startsWith('141-')?'flydubai Cargo official Accelya Tracking Details':mawb.startsWith('071-')?'Ethiopian Cargo official Track Your Shipment':mawb.startsWith('057-')?'Air France Cargo AFKLM official Track & Trace':mawb.startsWith('074-')?'KLM Cargo AFKLM official Track & Trace':mawb.startsWith('065-')?'Saudia Cargo deep direct track-shipment':mawb.startsWith('098-')?'Air India Cargo Portal':mawb.startsWith('125-')?'British Airways / IAG Cargo official Track & Trace':mawb.startsWith('157-')?'Qatar Cargo dedicated official browser':mawb.startsWith('160-')?'Cathay Cargo Terminal official tracking':mawb.startsWith('176-')?'Emirates eSkyCargo live page':mawb.startsWith('217-')?'THAI Cargo CHORUS public tracking':mawb.startsWith('229-')?'Kuwait Airways Cargo official tracking':mawb.startsWith('232-')?'Malaysia Airlines MASkargo official tracking':mawb.startsWith('235-')?'Turkish Cargo official tracking':mawb.startsWith('312-')?'IndiGo CarGo SmartKargo official form':mawb.startsWith('514-')?'Air Arabia Cargo details-screen screenshot':mawb.startsWith('910-')?'Oman Air Cargo dedicated official tracker':mawb.startsWith('738-')?'Vietnam Airlines CHAMP Track & Trace':mawb.startsWith('932-')?'Virgin Atlantic Cargo Track Cargo':etihadFastPath?'Etihad Cargo official shipment history':'Official page + screenshot verified';
    return Response.json({ok:true,version:VERSION,provider,shipment,serverSaved,screenshotCaptured,screenshotVerified,screenshotOcrUsed,verification:{officialPage:browserResult?.officialTracker||direct?.officialTracker||airline.url||'',browserStage:browserResult?.debug?.stage||directResult?.debug?.stage||'',browserClicked:browserResult?.debug?.attempts?.[0]?.clicked||browserResult?.debug?.setup?.mode||browserResult?.debug?.clicked||directResult?.debug?.nextClicked||'',ocrStatusEvidence:ocr?.statusEvidence||'',ocrSnippet:ocr?.screenshotSnippet||'',bookingDateSource:shipment.bookingDateSource||'',emiratesShipmentId:mawb.startsWith('176-')?(directResult?.debug?.shipmentId||''):'',cathayFlightScreenshot:false,airArabiaNextClicked:mawb.startsWith('514-')?(directResult?.debug?.nextClicked||''):''},debug:{api:apiResult?.debug||null,direct:directResult?.debug||null,browser:browserResult?.debug||null,ocr:ocrResult?.debug||null}});
  }

  const apiConfigured=Boolean(process.env.TRACKINGMORE_API_KEY);
  const klmCargoApiConfigured=Boolean(process.env.AFKLM_CARGO_API_TOKEN||process.env.AFKLM_CARGO_API_KEY||
    (process.env.AFKLM_CARGO_CLIENT_ID&&process.env.AFKLM_CARGO_CLIENT_SECRET));
  const trackingError=directResult?.reason||browserResult?.reason||ocrResult?.reason||apiResult?.reason||'NO VERIFIED SHIPMENT DATA';
  console.log('mawb_tracking_result',mawb,'FAIL',trackingError);
  return Response.json({ok:false,version:VERSION,mawb,airline,trackingError,apiError:apiResult?.reason||'',directAdapterError:directResult?.reason||'',browserError:browserResult?.reason||'',screenshotOcrError:ocrResult?.reason||'',apiConfigured,requiredSecret:gulfAirFastPath?null:klmFastPath?(klmCargoApiConfigured?null:'Approved AFKLM Cargo Tracking API credentials'):apiConfigured?null:'TRACKINGMORE_API_KEY',officialTracker:directResult?.officialTracker||browserResult?.officialTracker||airline.url||null,manualHint:directResult?.manualHint||(gulfAirFastPath?'Gulf Air ParcelsApp / CHAMP did not return verified cargo details. Open tracking manually; previous saved fields are unchanged.':null),screenshotCaptured,screenshotVerified,debug:{direct:directResult?.debug||null,browser:browserResult?.debug||null,ocr:ocrResult?.debug||null}},{status:503});
}

export async function POST(request){
  let body={};try{body=await request.json()}catch{return Response.json({ok:false,error:'Invalid request body.'},{status:400})}
  const mawb=normalizeMawb(body?.mawb);if(!mawb)return Response.json({ok:false,error:'Enter a valid 11-digit MAWB.'},{status:400});
  if(await privateTrackingBlocked(request,mawb))return Response.json({ok:false,error:'Admin authorization required for this private master.'},{status:403});
  // CX scheduled refresh can skip the blocked web browser while retaining
  // the existing AWB-matched terminal + flight-status pipeline.
  return handle(mawb,{...(body?.currentShipment||{}),
    cxFastRefresh:mawb.startsWith('160-')&&body?.cxFastRefresh===true});
}

export async function GET(request){
  const q=new URL(request.url).searchParams.get('mawb');
  if(!q)return Response.json({ok:true,version:VERSION,mode:'Every MAWB → official airline page → automatic extraction → shared tracker save',apiProvider:'TrackingMore Air Cargo',apiConfigured:Boolean(process.env.TRACKINGMORE_API_KEY),dedicatedAdapters:['141 flydubai Mercator SkyChain','020 Lufthansa','074 KLM AFKLM Track & Trace','057 Air France AFKLM Track & Trace','065 Saudia deep direct track-shipment','098 Air India Cargo Portal','125 British Airways / IAG Cargo','157 Qatar dedicated official browser','160 Cathay fast terminal','176 Emirates eSkyCargo live page','217 THAI Cargo CHORUS public tracking','229 Kuwait Airways Cargo details table','072 Gulf Air CHAMP AWB tracking','232 Malaysia Airlines MASkargo','235 Turkish Cargo official tracking','312 IndiGo SmartKargo form','807 AirAsia Cargo SmartKargo','900 Thai AirAsia Cargo SmartKargo','514 Air Arabia Cargo details-screen screenshot','738 Vietnam Airlines CHAMP Track & Trace','910 Oman Air Cargo dedicated official tracker','932 Virgin Atlantic Track Cargo'],automaticBrowserCapture:true,automaticScreenshotVerification:true,screenshotOcrFallback:true,bookingDateOcr:true,bookingDateEventBackfill:true,carrierCount:CONFIGURED_PREFIXES.length,configuredPrefixes:CONFIGURED_PREFIXES});
  const mawb=normalizeMawb(q);if(!mawb)return Response.json({ok:false,error:'Enter a valid 11-digit MAWB.'},{status:400});
  if(await privateTrackingBlocked(request,mawb))return Response.json({ok:false,error:'Admin authorization required for this private master.'},{status:403});
  if(mawb.startsWith('125-')&&new URL(request.url).searchParams.get('baWeightOnly')==='true')return britishWeightOnly(mawb);
  return handle(mawb,{cxFastRefresh:mawb.startsWith('160-')&&
    new URL(request.url).searchParams.get('cxFast')==='true'});
}
 RETURNING awb`;
 return Boolean(rows?.length);
}
async function britishWeightOnly(mawb){
 const saved=await loadStoredTrackingFallback(mawb);
 if(saved.shipmentType!=='EXPORT')return Response.json({ok:false,error:'Existing BA export master required'},{status:404});
 if(positiveBritishKg(saved.weight))return Response.json({ok:true,mawb,weight:saved.weight,alreadyPresent:true,serverSaved:false});
 const v=await trackBritishWeight(mawb);
 if(!v.ok)return Response.json({ok:false,mawb,trackingError:v.reason},{status:503});
 const serverSaved=await persistBritishWeight(mawb,v);
 return Response.json({...v,serverSaved,liveTracking:true});
}

async function persistAirIndiaVirginResult(mawb,shipment={}){
  if(!(mawb.startsWith('072-')||mawb.startsWith('065-')||mawb.startsWith('071-')||mawb.startsWith('074-')||mawb.startsWith('160-')||mawb.startsWith('098-')||mawb.startsWith('157-')||mawb.startsWith('232-')||mawb.startsWith('235-')||mawb.startsWith('312-')||mawb.startsWith('607-')||mawb.startsWith('932-')||mawb.startsWith('738-')||mawb.startsWith('807-')||mawb.startsWith('229-')||mawb.startsWith('141-')||mawb.startsWith('900-')||mawb.startsWith('910-')||mawb.startsWith('057-')||mawb.startsWith('514-')))return{saved:false,skipped:true};
  const url=trackingDbUrl();if(!url)return{saved:false,reason:'NO_DATABASE_URL'};
  const awb=String(mawb).replace(/\D/g,'');
  const sql=neon(url);
  // Tracking refresh owns movement data, but the operator owns Mail YES/NO.
  // Preserve the saved per-part mail choice when fresh tracking rebuilds partShipments.
  let tracked={...shipment};
  if(Array.isArray(tracked.partShipments)){
    const existing=await sql`SELECT data FROM mayavi_shipments WHERE awb=${awb} LIMIT 1`;
    const savedParts=Array.isArray(existing?.[0]?.data?.partShipments)?existing[0].data.partShipments:[];
    // Operator Mail/Customs choices persist by stable physical-part identity.
    tracked.partShipments=mergePartMail(tracked.partShipments,savedParts);
    if((mawb.startsWith('072-')||mawb.startsWith('065-')||mawb.startsWith('098-')||mawb.startsWith('312-')||mawb.startsWith('229-'))&&tracked.partShipments.length>=2){
      tracked.partShipments=mergePartCustoms(tracked.partShipments,savedParts);
      tracked.customsCleared=false;
      tracked.customsClearedAt='';
      tracked.customsClearedBy='';
    }
  }
  if((mawb.startsWith('098-')||mawb.startsWith('157-')||mawb.startsWith('232-')||mawb.startsWith('235-')||mawb.startsWith('312-')||mawb.startsWith('607-')||mawb.startsWith('932-')||mawb.startsWith('738-'))&&tracked.departureDate&&tracked.departureTime){
    tracked.handoverTime=persistedHandoverTime(tracked.departureDate,tracked.departureTime);
  }
  if(mawb.startsWith('160-')){
    const existingCx=await sql`SELECT data FROM mayavi_shipments WHERE awb=${awb} LIMIT 1`;
    tracked=preserveCathayFlight(existingCx?.[0]?.data||{},tracked,mawb);
    tracked=guardCathayFinalArrival(tracked);
  }
  const clearStaleArrival=tracked.arrivalVerifiedAbsent===true;
  const patch={...tracked,mawb,lastChecked:new Date().toISOString(),trackingError:'',manualHint:''};
  const airIndiaClearableFields=new Set(['departureDate','departureTime','departureEvidence','offloadEvidence','offloadStation','arrivalDate','arrivalTime','scheduledArrivalDate','scheduledArrivalTime']);
  for(const key of Object.keys(patch)){
    const value=patch[key];
    // A successful, verified CX lookup must clear a previous failed lookup.
    // Keep deliberate empty strings for these two CX-only operational fields.
    if(value===''||value===null||value===undefined){
      if(mawb.startsWith('098-')&&['MANIFESTED','BUILD UP','EXECUTED','ACCEPTED','FREIGHT ON HAND'].includes(tracked.status)&&airIndiaClearableFields.has(key)&&value==='')continue;
      if(mawb.startsWith('160-')&&(key==='trackingError'||key==='manualHint')&&value==='')continue;
      delete patch[key];
    }
  }
  // AF: refresh explicit final-leg evidence; never retain earlier leg as final departure.
  if(mawb.startsWith('057')&&tracked.airFranceLiveVerifiedAt&&tracked.airFranceFinalLegVerified){
    for(const key of ['finalDepartureOrigin','finalDepartureDestination','finalDepartureIsActual','finalDepartureDate','finalDepartureTime','finalDepartureTimeZone'])if(Object.hasOwn(tracked,key))patch[key]=tracked[key];
    if(tracked.arrivalEstimate===true&&tracked.scheduledArrivalDate&&tracked.scheduledArrivalTime){
      patch.arrivalDate=tracked.scheduledArrivalDate;patch.arrivalTime=tracked.scheduledArrivalTime;
      patch.arrivalTimeZone=tracked.scheduledArrivalTimeZone||'IST';patch.arrivalVerifiedAbsent=false;patch.arrivalIsActual=false;
    }
  }
  // Flydubai: do not retain an old, unverified gross weight after successful
  // AWB-matched live tracking. Await Show Details or complete RCF master kg.
  // This deliberately affects prefix 141 only; operator flags are untouched.
  if(mawb.startsWith('141-')&&tracked.flydubaiLiveVerifiedAt&&!tracked.weightSource){
    patch.weight='';
    patch.masterWeight='';
    patch.weightSource='';
  }
  // FZ only: a confirmed final cargo RCF may omit the actual clock.
  // Clear the old ETA rather than mislabelling it as the actual arrival time.
  if(mawb.startsWith('141-')&&tracked.flydubaiEvidence?.finalArrivalConfirmed===true&&!tracked.arrivalTime){
    patch.arrivalTime='';
  }
  if(clearStaleArrival){
    patch.arrivalDate='';
    patch.arrivalTime='';
    patch.arrivalIsActual=false;
    patch.arrivalTimeZone='IST';
    patch.arrivalTimeSource=mawb.startsWith('071-')&&shipment.status==='RESCHEDULED'
      ?'Previous ETA expired; waiting for confirmed revised Ethiopian final-flight ETA'
      :'Official refresh returned no current arrival; stale value cleared';
  }
  // A confirmed complete Delhi cargo ARR replaces stale JED transit
  // metadata in persistent storage. Empty transitAirport must be written
  // explicitly; the generic patch sanitizer otherwise drops blank values.
  if(mawb.startsWith('065-')&&tracked.status==='ARRIVED'&&
    tracked.arrivalIsActual===true&&
    /^(ARR|DLV)$/.test(String(tracked.sourceStatus||'').toUpperCase())&&
    String(tracked.airport||'').toUpperCase()===String(tracked.destination||'').toUpperCase()&&
    Number(tracked.totalPieces)>0&&Number(tracked.arrivedPieces)>=Number(tracked.totalPieces)){
    patch.currentLocation=tracked.destination;
    patch.transitAirport='';
    patch.finalFlightSourceStatus=tracked.sourceStatus;
    patch.arrivalVerifiedAbsent=false;
    patch.finalArrivalPending=false;
    patch.saudiaArrivalStage='ACTUAL';
  }
  if(mawb.startsWith('098-')){
    patch.offloadReconciliationPending=tracked.status==='PART OFFLOADED';
    if(/OFFLOAD/.test(String(tracked.status||''))){
      // A newer partial offload supersedes any stale departure ETA/timestamp.
      patch.departureDate='';patch.departureTime='';patch.departureIsActual=false;
    }else if(tracked.airIndiaPartReconciled===true&&
      Array.isArray(tracked.partShipments)&&
      tracked.partShipments.some(part=>String(part.status||'').toUpperCase()==='OFFLOADED')){
      // PART DEPARTED can coexist with a separate verified OFFLOADED part.
      // Preserve its physical quantity during storage; do not overwrite 6
      // offloaded pieces with zero just because 35 other pieces departed.
      patch.offloadedPieces=String(tracked.partShipments
        .filter(part=>String(part.status||'').toUpperCase()==='OFFLOADED')
        .reduce((n,part)=>n+Number(part.pieces||0),0));
      patch.offloadedWeight='';
      patch.offloadedWeightUnknown=true;
      patch.offloadEvidence=tracked.partShipments
        .filter(part=>String(part.status||'').toUpperCase()==='OFFLOADED')
        .map(part=>part.activityEvidence||'').filter(Boolean).join(' || ');
    }else{
      // After a fresh manifest/departure/arrival, don't retain old offload flags.
      patch.offloadedPieces='0';patch.offloadedWeight='0';
      patch.offloadedWeightUnknown=false;patch.departureReportedPieces='';
      patch.offloadEvidence='';patch.offloadStation='';
    }
  }
  const rows=await sql`
    UPDATE mayavi_shipments
    SET data=data || ${JSON.stringify(patch)}::jsonb,
        version=version+1,
        updated_at=now(),
        tracking_checked_at=now()
    WHERE awb=${awb}
    RETURNING awb
  `;
  return{saved:Boolean(rows?.length)};
}


/**
 * Emirates is an independently split cargo movement: the operator's Mail and
 * Customs flags belong to each physical part, while the official source owns
 * each physical part's arrival timestamps. The dashboard may be closed when
 * the second part lands; persist confirmed EK movement directly to shared DB.
 *
 * CAS prevents racing a user's Customs/Mail click with a tracking refresh.
 * Other airlines and user-entered master metadata are never altered here.
 */
async function persistEmiratesSplitResult(mawb,shipment={}){
  if(!mawb.startsWith('176-')||!Array.isArray(shipment.partShipments)||
    shipment.partShipments.length<2||!shipment.partShipments.some(p=>p.arrivalIsActual===true&&p.arrivalDate&&p.arrivalTime))
    return{saved:false,skipped:true};
  const url=trackingDbUrl();if(!url)return{saved:false,reason:'NO_DATABASE_URL'};
  const sql=neon(url),awb=String(mawb).replace(/\D/g,'');
  const keys=['carrierCode','airlineName','origin','destination','via',
    'bags','pieces','weight','totalPieces','totalWeight','arrivedPieces',
    'arrivedWeight','pendingPieces','pendingWeight','isPartLoad','partLoad',
    'status','arrivalDate','arrivalTime','arrivalIsActual','arrivalEstimate',
    'arrivalTimeZone','arrivalTimeSource','flightNo','flightDate',
    'bookingDate','bookingTime','bookingDateSource','loadStatus','discrepancy',
    'arrivalEvidence','scheduledArrivalDate','scheduledArrivalTime','source'];
  for(let attempt=0;attempt<5;attempt++){
    const [current]=await sql`SELECT data,version FROM mayavi_shipments WHERE awb=${awb} LIMIT 1`;
    if(!current)return{saved:false,reason:'MAWB_NOT_REGISTERED'};
    const old=current.data||{};
    if(String(old.shipmentType||'IMPORT').toUpperCase()!=='IMPORT')return{saved:false,reason:'NON_IMPORT'};
    const updated={...old};
    for(const k of keys){
      const value=shipment[k];
      if(value!==undefined&&value!==null&&value!=='')updated[k]=value;
    }
    updated.partShipments=mergeEmiratesPartCustoms(
      mergePartMail(shipment.partShipments,old.partShipments||[]),
      old.partShipments||[]);
    // Old whole-master flag was incorrectly clearing both physical parts.
    updated.customsCleared=false;
    updated.customsClearedAt='';
    updated.customsClearedBy='';
    updated.lastChecked=new Date().toISOString();
    updated.trackingError='';
    updated.manualHint='';
    const [saved]=await sql`
      UPDATE mayavi_shipments
      SET data=${JSON.stringify(updated)}::jsonb,
          version=version+1,updated_at=now(),tracking_checked_at=now()
      WHERE awb=${awb} AND version=${current.version}
      RETURNING awb`;
    if(saved)return{saved:true};
  }
  return{saved:false,reason:'CONCURRENT_UPDATE'};
}

/**
 * Verified EK movements must persist for non-split masters, not only split ARR.
 * The CAS and movement-only patch preserve client, Mail, Customs and charges.
 */
async function persistEmiratesLiveResult(mawb,shipment={},officialAwbMatched=false){
  // Save a verified Emirates shipment even when it has only one physical load.
  // Older code only persisted split loads with an actual arrival timestamp.
  if(!mawb.startsWith('176-')||officialAwbMatched!==true||
     normalizeMawb(shipment.mawb)!==mawb||
     !String(shipment.source||'').includes('Emirates eSkyCargo'))
    return{saved:false,reason:'EK_OFFICIAL_AWB_NOT_VERIFIED'};
  if(!concrete(shipment)||!shipment.status||shipment.status==='TRACKING')
    return{saved:false,reason:'EK_NO_VERIFIED_MOVEMENT'};
  const freshParts=Array.isArray(shipment.partShipments)?shipment.partShipments:[];
  if(freshParts.length>=2&&freshParts.some(p=>
    p.arrivalIsActual===true&&p.arrivalDate&&p.arrivalTime))
    return persistEmiratesSplitResult(mawb,shipment);
  const url=trackingDbUrl();
  if(!url)return{saved:false,reason:'NO_DATABASE_URL'};
  const sql=neon(url),awb=mawb.replace(/\D/g,'');
  for(let attempt=0;attempt<5;attempt++){
    const [current]=await sql`SELECT data,version FROM mayavi_shipments WHERE awb=${awb} LIMIT 1`;
    if(!current)return{saved:false,reason:'MAWB_NOT_REGISTERED'};
    const stored=current.data||{};
    const patch=safeAirlineMovementPatch(stored,shipment);
    if(!patch)return{saved:false,reason:'EK_NO_MOVEMENT_PATCH'};
    const preserveActual=stored.arrivalIsActual===true&&shipment.arrivalIsActual!==true;
    for(const key of ['arrivalEvidence','loadStatus','discrepancy',
      'pendingPieces','pendingWeight','source']){
      const value=shipment[key];
      if(value===null||value===undefined||value==='')continue;
      if(preserveActual&&key==='arrivalEvidence')continue;
      patch[key]=value;
    }
    if(freshParts.length>=2){
      const oldParts=Array.isArray(stored.partShipments)?stored.partShipments:[];
      patch.partShipments=mergeEmiratesPartCustoms(
        mergePartMail(freshParts,oldParts),oldParts);
    }else{
      // An aggregate result must not destroy the physical part ledger.
      delete patch.partShipments;
    }
    patch.lastChecked=new Date().toISOString();
    patch.trackingError='';
    patch.manualHint='';
    const saved=await sql`UPDATE mayavi_shipments
      SET data=data||${JSON.stringify(patch)}::jsonb,
          version=version+1,updated_at=now(),tracking_checked_at=now()
      WHERE awb=${awb} AND version=${current.version} RETURNING awb`;
    if(saved?.length)return{saved:true};
  }
  return{saved:false,reason:'CONCURRENT_UPDATE'};
}

function concrete(s={}){
  return Boolean((s.origin&&s.destination)||s.bags||s.pieces||s.weight||s.flightNo||s.bookingDate||s.arrivalDate||s.arrivalTime);
}
function airportCode(value=''){const m=String(value||'').toUpperCase().match(/\b([A-Z]{3})\b/);return m?.[1]||''}
function movementStation(shipment={}){
  for(const value of [shipment.arrivalStation,shipment.arrivalAirport,shipment.currentLocation,shipment.lastLocation,shipment.eventStation,shipment.deliveryStation,shipment.airport,shipment.location]){
    const code=airportCode(value);if(code)return code;
  }
  return'';
}
function explicitVia(shipment={}){
  const origin=airportCode(shipment.origin),destination=airportCode(shipment.destination);
  for(const value of [shipment.via,shipment.transitAirport,shipment.routeVia,shipment.connectionAirport,shipment.hub,shipment.departureDestination]){
    const code=airportCode(value);if(code&&code!==origin&&code!==destination)return code;
  }
  return'';
}
function guardFinalDestinationArrival(shipment={}){
  const out={...shipment};
  const s=String(out.status||'').toUpperCase();
  const arrived=/ARRIVED|DESTINATION|LANDED|\bRCF\b/.test(s)&&!s.includes('PART ARRIVED');
  if(!arrived)return out;
  // THAI CHORUS destination Received from Flight is a verified actual arrival.
  // Saved BKK transit-leg metadata must not demote it to IN TRANSIT.
  if(String(out.mawb||'').startsWith('217-')&&out.arrivalIsActual===true&&
     /THAI Cargo CHORUS/i.test(String(out.source||'')))return out;
  const destination=airportCode(out.destination);
  const station=movementStation(out);
  const via=explicitVia(out);
  const clearlyAtVia=destination&&((station&&station!==destination)||(!station&&via&&airportCode(out.departureDestination)===via));
  if(clearlyAtVia){
    out.status='IN TRANSIT';
    out.transitAirport=station||via;
    out.finalArrivalPending=true;
    out.statusSource='Transit arrival detected; final destination not reached';
  }
  return out;
}
function statusRank(status=''){
  const s=String(status).toUpperCase();
  if(s.includes('DELIVER'))return 6;
  if(s.includes('ARRIVED')||s.includes('DESTINATION')||s.includes('LANDED'))return 5;
  if(s.includes('DELAY'))return 4;
  if(s.includes('TRANSIT')||s.includes('DEPART')||s.includes('FLIGHT'))return 3;
  if(s.includes('BOOK')||s.includes('ACCEPT'))return 2;
  return 0;
}
function mergeNonEmpty(base={},next={}){
  const out={...base};
  for(const [k,v] of Object.entries(next||{})){
    if(v!==''&&v!==null&&v!==undefined&&k!=='status')out[k]=v;
  }
  return out;
}
function isFalseArrival(s={}){
  const status=String(s?.status||'').toUpperCase();
  // PART ARRIVED means a real portion reached destination while the master is
  // still incomplete. arrivalIsActual=false applies to the whole master and
  // must not downgrade this valid partial-arrival milestone to TRACKING.
  if(status.includes('PART ARRIVED'))return false;
  return statusRank(status)>=5&&s?.arrivalIsActual===false;
}
function chooseStatus({api,direct,browser,ocr,cathay}){
  const all=[direct,browser,api,ocr,cathay].filter(Boolean);
  const valid=all.filter(s=>!isFalseArrival(s));
  const arrived=valid.find(s=>statusRank(s.status)>=5);
  if(arrived)return arrived.status;
  if(ocr?.status==='DELAYED'&&ocr?.statusEvidence==='strong')return'DELAYED';
  const browserDelayed=browser?.status==='DELAYED'&&concrete(browser);
  if(browserDelayed)return'DELAYED';
  const reliable=valid.filter(s=>s.status&&s.status!=='TRACKING').sort((a,b)=>statusRank(b.status)-statusRank(a.status));
  return reliable[0]?.status||'TRACKING';
}
function preferredArrival(...candidates){
  const all=candidates.filter(s=>s&&(s.arrivalDate||s.arrivalTime));
  const actual=all.find(s=>s.arrivalIsActual===true);
  const chosen=actual||all[0];
  if(!chosen)return null;
  return {arrivalDate:chosen.arrivalDate||'',arrivalTime:chosen.arrivalTime||'',arrivalIsActual:chosen.arrivalIsActual===true,arrivalTimeSource:chosen.arrivalTimeSource||chosen.source||''};
}
function applyPreferredArrival(base={},...candidates){
  const out={...base};
  const chosen=preferredArrival(...candidates);
  if(!chosen)return out;
  if(chosen.arrivalDate)out.arrivalDate=chosen.arrivalDate;
  if(chosen.arrivalTime)out.arrivalTime=chosen.arrivalTime;
  out.arrivalIsActual=chosen.arrivalIsActual;
  if(chosen.arrivalTimeSource)out.arrivalTimeSource=chosen.arrivalTimeSource;
  return out;
}
function parseBookingDate(text='',fallbackYear=''){
  const s=String(text||'').toUpperCase();
  let m=s.match(/\b(20\d{2})[-\/.](\d{1,2})[-\/.](\d{1,2})\b/);if(m)return`${m[1]}-${pad(m[2])}-${pad(m[3])}`;
  m=s.match(/\b(\d{1,2})[-\/.](\d{1,2})[-\/.](20\d{2})\b/);if(m)return`${m[3]}-${pad(m[2])}-${pad(m[1])}`;
  m=s.match(/\b(\d{1,2})[\s\-,]+(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)[A-Z]*[\s\-,]+(20\d{2})\b/);if(m)return`${m[3]}-${MONTH[m[2]]}-${pad(m[1])}`;
  m=s.match(/\b(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)[A-Z]*[\s\-,]+(\d{1,2})[\s\-,]+(20\d{2})\b/);if(m)return`${m[3]}-${MONTH[m[1]]}-${pad(m[2])}`;
  const year=/^20\d{2}$/.test(String(fallbackYear||''))?String(fallbackYear):'';
  if(year){
    m=s.match(/\b(\d{1,2})[\s\-,]+(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)[A-Z]*\b/);if(m)return`${year}-${MONTH[m[2]]}-${pad(m[1])}`;
    m=s.match(/\b(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)[A-Z]*[\s\-,]+(\d{1,2})\b/);if(m)return`${year}-${MONTH[m[1]]}-${pad(m[2])}`;
  }
  return'';
}
function bookingDateFromOfficialText(text='',arrivalDate=''){
  const flat=String(text||'').replace(/\s+/g,' ').trim();if(!flat)return'';
  const fallbackYear=String(arrivalDate||'').match(/^(20\d{2})/)?.[1]||String(new Date().getUTCFullYear());
  const priorities=[
    /\bBOOKED\b|BOOKING\s+DATE|BOOKED\s+(?:ON|AT)|BOOKING\s+CONFIRMED/ig,
    /\bRCS\b|RECEIVED\s+FROM\s+SHIPPER|\bACCEPTED\b|\bACCEPT\b/ig
  ];
  for(const rx of priorities){
    const matches=[...flat.matchAll(rx)];
    for(const match of matches){
      const at=match.index||0;
      const window=flat.slice(Math.max(0,at-120),Math.min(flat.length,at+360));
      const d=parseBookingDate(window,fallbackYear);if(d)return d;
    }
  }
  return'';
}
function debugText(result={}){
  const d=result?.debug||{};
  return [d.summarySample,d.activitySample,d.panelSample,d.bodySample,d.textSample,d.arrivalEvidence,d.preview,d.sample,d.pageText]
    .filter(Boolean).join(' ');
}

async function dedicatedOfficial(mawb,options={}){
  if(mawb.startsWith('071-')) return trackEthiopian(mawb);
  if(mawb.startsWith('072-')){
    // ParcelsApp Track Cargo -> scroll to events/summary; CHAMP retained as fallback.
    const parcels=await trackGulfAirParcels(mawb);
    if(parcels.ok)return parcels;
    const official=await trackGulfAir(mawb);
    if(official.ok)return official;
    return {ok:false,reason:parcels.reason||official.reason,
      officialTracker:parcels.officialTracker||official.officialTracker,
      manualHint:parcels.manualHint||official.manualHint,
      debug:{stage:'GULF_AIR_PARCELS_AND_CHAMP_FAILED',parcels:parcels.debug||{},champ:official.debug||{}}};
  }
  if(mawb.startsWith('141-')) return trackFlydubai(mawb);
  if(mawb.startsWith('057-')) return trackAirFrance(mawb);
  if(mawb.startsWith('074-')){
    // Run the KLM-only official AWB reader directly in this Vercel function.
    // A signed request back to this very deployment used to stall for 120s
    // before the Frankfurt worker even returned an error. It neither grants
    // extra AFKL access nor supplies new live shipment data. The direct call
    // removes the broken round trip without touching other airline adapters.
    // Accept only validated first-party AWB details, never stored fixtures.
    return trackKlm(mawb);
  }
  if(mawb.startsWith('020-')) return trackLufthansa(mawb);
  if(mawb.startsWith('065-')) return {ok:false,skipped:true,reason:'SAUDIA USES DEEP DIRECT TRACK-SHIPMENT READER'};
  if(mawb.startsWith('098-')) return trackAirIndia(mawb);
  if(mawb.startsWith('125-')) return trackBritishEntry(mawb);
  if(mawb.startsWith('157-')) return trackQatar(mawb);
  if(mawb.startsWith('160-')) return trackCathay(mawb,{fastTerminal:options?.fastTerminal===true});
  if(mawb.startsWith('176-')) return trackEmirates(mawb);
  if(mawb.startsWith('217-')) return trackThai(mawb);
  if(mawb.startsWith('229-')) return trackKuwait(mawb);
  if(mawb.startsWith('232-')) {
    // MASkargo is authoritative for shipment details. Do not let the
    // Tracking One fallback short-circuit official route/weight/date fields.
    const official=await trackMalaysia(mawb);
    if(official?.ok)return official;
    const guest=await trackMalaysiaTrackingOne(mawb);
    if(guest?.ok)return {...guest,debug:{...(guest?.debug||{}),maskargoError:official?.reason||'',maskargoDebug:official?.debug||null}};
    return {...official,debug:{...(official?.debug||{}),trackingOneFallback:guest?.debug||null,trackingOneError:guest?.reason||''}};
  }
  if(mawb.startsWith('235-')) {
    const official=await trackTurkish(mawb);
    if(official?.ok)return official;

    // Turkish Cargo can present a Press & Hold human-verification screen after
    // the correct Add -> Search flow. Do not automate around that challenge.
    // Instead use structured shipment feeds as fallbacks.
    const guest=await trackTurkishTrackingOne(mawb).catch(()=>null);
    if(guest?.ok)return {...guest,debug:{...(guest?.debug||{}),officialError:official?.reason||'',officialDebug:official?.debug||null}};

    const freight=await trackTurkishFreight(mawb).catch(()=>null);
    if(freight?.ok)return {...freight,debug:{...(freight?.debug||{}),officialError:official?.reason||'',trackingOneError:guest?.reason||''}};

    return {
      ...official,
      debug:{
        ...(official?.debug||{}),
        trackingOneFallback:guest?.reason||'TRACKING ONE FALLBACK FAILED',
        freightFallback:freight?.reason||'FREIGHT FALLBACK FAILED'
      }
    };
  }
  if(mawb.startsWith('312-')) return trackIndigo(mawb);
  if(mawb.startsWith('514-')) return trackAirArabia(mawb);
  if(mawb.startsWith('738-')) {
    const freight=await trackVietnamFreight(mawb);
    // Freight.aero is fast for pieces/weight/events, but CHAMP's visible route
    // panel can carry a newer transferred-flight date (e.g. VN055/27Sep).
    // Read that scrolled Details/route panel when the final leg is still
    // pending or its date is not newer than the HAN transit arrival.
    if(freight?.ok){
      const fs=freight.shipment||{};
      const transitDate=String(fs.transitArrivalDate||'');
      const finalDate=String(fs.finalFlightDate||'');
      const needChampRoute=!fs.finalFlightNo||!finalDate||fs.finalFlightDeparted!==true||(transitDate&&finalDate<=transitDate);
      if(needChampRoute){
        const champ=await trackVietnam(mawb).catch(()=>null);
        if(champ?.ok){
          const cs=champ.shipment||{};
          const merged={...fs};
          for(const k of ['finalFlightNo','finalFlightDate','finalFlightDestination']){
            if(cs[k])merged[k]=cs[k];
          }
          if(cs.finalFlightNo){
            merged.flightNo=cs.finalFlightNo;
            merged.flightDate=cs.finalFlightDate||merged.flightDate||'';
          }
          // Do not let an intermediate HAN receipt become final ARRIVED.
          if(String(merged.destination||'').toUpperCase()!=='HAN'&&merged.finalFlightNo&&merged.arrivalIsActual!==true){
            merged.status='IN TRANSIT';
          }
          return {...freight,shipment:merged,screenshotBase64:champ.screenshotBase64||null,screenshotCaptured:champ.screenshotCaptured===true,screenshotVerified:champ.screenshotVerified===true,debug:{...(freight.debug||{}),champRoute:champ.debug||null}};
        }
      }
      return freight;
    }
    return trackVietnam(mawb);
  }
  if(mawb.startsWith('607-')) return trackEtihad(mawb);
  if(mawb.startsWith('910-')) return trackOman(mawb,{finalDestination:options?.omanFinalDestination||''});
  if(mawb.startsWith('932-')){
    let result=await trackVirgin(mawb);
    if(!result?.ok&&/ETXTBSY|EBUSY/i.test(String(result?.reason||''))){
      await new Promise(resolve=>setTimeout(resolve,650));
      result=await trackVirgin(mawb);
    }
    return result;
  }
  return {ok:false,skipped:true,reason:'NO DEDICATED OFFICIAL ADAPTER FOR THIS PREFIX'};
}
async function browserOfficial(mawb){
  if(mawb.startsWith('072-')) return {ok:false,skipped:true,reason:'GULF AIR USES DEDICATED CHAMP AWB VERIFIED ADAPTER'};
  if(mawb.startsWith('141-')) return {ok:false,skipped:true,reason:'FLYDUBAI USES DEDICATED OFFICIAL ACCELYA TRACKING DETAILS ADAPTER'};
  if(mawb.startsWith('057-')||mawb.startsWith('074-')) return {ok:false,skipped:true,reason:'AFKLM USES OFFICIAL TRACK & TRACE ADAPTER'};
  if(mawb.startsWith('125-')) return {ok:false,skipped:true,reason:'BRITISH AIRWAYS USES DEDICATED IAG TRACK AND TRACE ADAPTER'};
  if(mawb.startsWith('157-')) return {ok:false,skipped:true,reason:'QATAR USES DEDICATED OFFICIAL BROWSER ADAPTER'};
  if(mawb.startsWith('160-')) return {ok:false,skipped:true,reason:'CATHAY USES FAST DEDICATED TERMINAL ADAPTER'};
  if(mawb.startsWith('176-')) return {ok:false,skipped:true,reason:'EMIRATES USES DEDICATED ESKYCARGO LIVE PAGE ADAPTER'};
  if(mawb.startsWith('098-')) return {ok:false,skipped:true,reason:'AIR INDIA USES DEDICATED CARGO PORTAL ADAPTER'};
  if(mawb.startsWith('217-')) return {ok:false,skipped:true,reason:'THAI CARGO USES DEDICATED CHORUS PUBLIC TRACKER'};
  if(mawb.startsWith('229-')) return {ok:false,skipped:true,reason:'KUWAIT AIRWAYS USES DEDICATED DETAILS TABLE ADAPTER'};
  if(mawb.startsWith('232-')) return {ok:false,skipped:true,reason:'MALAYSIA AIRLINES USES DEDICATED MASKARGO TRACKER'};
  if(mawb.startsWith('235-')) return {ok:false,skipped:true,reason:'TURKISH CARGO USES DEDICATED OFFICIAL TRACKER'};
  if(mawb.startsWith('312-')) return {ok:false,skipped:true,reason:'INDIGO USES DEDICATED SMARTKARGO FORM ADAPTER'};
  if(mawb.startsWith('514-')) return {ok:false,skipped:true,reason:'AIR ARABIA USES DEDICATED DETAILS-SCREEN ADAPTER'};
  if(mawb.startsWith('738-')) return {ok:false,skipped:true,reason:'VIETNAM AIRLINES USES CHAMP TRACK & TRACE DEDICATED ADAPTER'};
  if(mawb.startsWith('607-')) return {ok:false,skipped:true,reason:'ETIHAD USES AWB-VERIFIED OFFICIAL TRACKING HISTORY ADAPTER'};
  if(mawb.startsWith('910-')) return {ok:false,skipped:true,reason:'OMAN AIR CARGO USES DEDICATED OFFICIAL TRACKER'};
  if(mawb.startsWith('932-')) return {ok:false,skipped:true,reason:'VIRGIN ATLANTIC USES DEDICATED TRACK CARGO ADAPTER'};
  return mawb.startsWith('065-')?trackSaudiaDirect(mawb):trackWithBrowser(mawb);
}

async function handle(mawb,fallback={}){
  const airline=airlineForMawb(mawb);
  if(!airline)return Response.json({ok:false,error:`Airline prefix ${mawb.slice(0,3)} is not mapped yet.`},{status:422});

  if(mawb.startsWith('807-')||mawb.startsWith('900-')){
    // AirAsia is isolated from the multi-carrier extraction/merge chain.
    // Never convert the mere existence of an AWB input form into verified
    // tracking, nor persist guessed booking, flight or arrival values.
    const official=await trackAirAsia(mawb);
    if(!official?.ok||!official.shipment||official.shipment.mawb!==mawb){
      const trackingError=official?.reason||'AIRASIA OFFICIAL AWB NOT VERIFIED';
      console.warn('airasia_track_unverified',mawb,trackingError);
      return Response.json({ok:false,mawb,trackingError,
        officialTracker:airline.url||'',debug:official?.debug||null},{status:503});
    }
    // AirAsia's freight route may contain multiple carrier flights.
    // EXPORT and OTHER_COUNTRIES handover belongs to the origin's FIRST leg;
    // IMPORT flight/ETA belongs to the FINAL destination leg.
    const saved=await loadStoredTrackingFallback(mawb);
    const shipmentType=String(saved.shipmentType||fallback.shipmentType||'').toUpperCase();
    const exportLike=shipmentType==='EXPORT'||shipmentType==='OTHER_COUNTRIES';
    let shipment=normalizeShipmentTimesToIst(official.shipment);
    const legs=Array.isArray(shipment.flightSchedule)?shipment.flightSchedule:[];
    const first=legs.find(leg=>leg.origin===shipment.origin)||legs[0]||null;
    const last=legs.filter(leg=>leg.destination===shipment.destination).at(-1)||legs.at(-1)||null;
    const activeLeg=exportLike?first:last;
    if(activeLeg?.flightNo){
      shipment.flightNo=activeLeg.flightNo;
      shipment.flightDate=activeLeg.date||'';
    }
    if(first?.flightNo){
      shipment.departureFlightNo=first.flightNo;
      shipment.departureOrigin=first.origin||shipment.origin;
      shipment.departureDestination=first.destination||'';
      if(exportLike)shipment.departureDate=shipment.departureIsActual===true&&shipment.departureDate
        ?shipment.departureDate:(first.date||'');
    }
    if(last?.flightNo){
      shipment.finalFlightNo=last.flightNo;
      shipment.finalFlightDate=last.date||'';
    }
    if(activeLeg?.flightNo&&activeLeg?.date&&activeLeg?.origin&&activeLeg?.destination){
      const schedule=await trackFlightScheduleFast({
        flightNo:activeLeg.flightNo,date:activeLeg.date,
        origin:activeLeg.origin,destination:activeLeg.destination
      }).catch(()=>null);
      // A date/route mismatch could be a reused flight number on a different
      // sector: never persist a time from an unverified mismatched movement.
      const matching=Boolean(schedule?.ok&&
        (!schedule.departureDate||schedule.departureDate===activeLeg.date)&&
        (!schedule.departureOrigin||schedule.departureOrigin===activeLeg.origin)&&
        (!schedule.departureDestination||schedule.departureDestination===activeLeg.destination)&&
        // 900 SmartKargo bookings have a specific onward flight date.
        // A reused FD flight number must never populate today's DEL arrival.
        (!mawb.startsWith('900-')||(schedule.departureDate===activeLeg.date&&
          schedule.departureOrigin===activeLeg.origin&&
          schedule.departureDestination===activeLeg.destination)));
      if(matching&&exportLike&&schedule.departureTime&&shipment.departureIsActual!==true){
        const converted=normalizeShipmentTimesToIst({
          departureDate:activeLeg.date,departureTime:schedule.departureTime,
          departureOrigin:activeLeg.origin,
          departureTimeZone:schedule.departureTimeZone||'LOCAL',
          departureTimeSource:schedule.source||'Dated matching origin flight schedule'
        });
        if(converted.departureTime){
          shipment.departureDate=converted.departureDate;
          shipment.departureTime=converted.departureTime;
          shipment.departureTimeZone='IST';
          shipment.departureEstimate=true;
          shipment.departureTimeSource='First leg '+activeLeg.flightNo+' DEL/route verified flight schedule (not cargo DEP); IST';
        }
      }
      if(matching&&!exportLike&&shipment.arrivalIsActual!==true){
        const etaTime=schedule.arrivalTime||schedule.scheduledArrivalTime||'';
        const etaDate=schedule.arrivalDate||schedule.scheduledArrivalDate||'';
        if(etaDate&&etaTime&&(!mawb.startsWith('900-')||etaDate>=activeLeg.date)){
          const converted=normalizeShipmentTimesToIst({
            destination:activeLeg.destination,arrivalDate:etaDate,arrivalTime:etaTime,
            arrivalTimeZone:schedule.arrivalTimeZone||schedule.scheduledArrivalTimeZone||'LOCAL',
            arrivalTimeSource:schedule.arrivalTimeSource||schedule.source||'Dated matching final-leg flight schedule'
          });
          if(converted.arrivalTime){
            if(!mawb.startsWith('900-')){
              shipment.arrivalDate=converted.arrivalDate;
              shipment.arrivalTime=converted.arrivalTime;
            }
            shipment.scheduledArrivalDate=converted.arrivalDate;
            shipment.scheduledArrivalTime=converted.arrivalTime;
            shipment.arrivalTimeZone='IST';
            shipment.scheduledArrivalTimeZone='IST';
            shipment.arrivalIsActual=false;
            shipment.arrivalEstimate=true;
            shipment.arrivalTimeSource='Final leg '+activeLeg.flightNo+' flight ETA/schedule (cargo arrival unconfirmed); IST';
          }
        }
      }
    }
    // Only a DEL cargo milestone is an arrival. A scheduled DMK→DEL
    // flight is not proof that the cargo has arrived, even on the same day.
    if(mawb.startsWith('900-')&&shipment.arrivalIsActual!==true){
      shipment.arrivalDate='';
      shipment.arrivalTime='';
      shipment.arrivalIsActual=false;
      shipment.arrivalVerifiedAbsent=true;
      if(!shipment.scheduledArrivalDate&&last?.date){
        shipment.scheduledArrivalDate=last.date;
        shipment.scheduledArrivalTime='';
        shipment.scheduledArrivalTimeSource='SmartKargo booked final-flight date (not an arrival ETA)';
      }
      shipment.arrivalEstimate=Boolean(shipment.scheduledArrivalDate);
      shipment.arrivalTimeSource='';
      if(shipment.status==='ARRIVED')shipment.status='IN TRANSIT';
    }
    if(exportLike&&shipment.departureDate&&shipment.departureTime)
      shipment.handoverTime=persistedHandoverTime(shipment.departureDate,shipment.departureTime);
    let serverSaved=false;
    try{serverSaved=(await persistAirIndiaVirginResult(mawb,shipment)).saved===true;}
    catch(e){console.warn('airasia_db_save_failed',mawb,String(e?.message||e));}
    console.log('airasia_tracking_result',mawb,shipment.status||'TRACKING',
      shipment.flightNo||'',shipment.arrivalDate||'',shipment.arrivalTime||'','saved',serverSaved);
    return Response.json({ok:true,version:VERSION,provider:mawb.startsWith('900-')?'Thai AirAsia Cargo / Teleport official SmartKargo':'AirAsia Cargo / Teleport official SmartKargo',
      shipment,serverSaved,verification:{officialPage:airline.url||'',liveVerified:true},
      screenshotCaptured:false,screenshotVerified:false,screenshotOcrUsed:false});
  }

  // AF 057 uses its own bounded live-only request. Never fall through to
  // generic OCR, saved data or unrelated flight lookups.
  if(mawb.startsWith('057-')){
    const direct=await trackAirFrance(mawb);
    const shipment=direct?.shipment;
    if(!direct?.ok||shipment?.mawb!==mawb||!shipment.airFranceLiveVerifiedAt||!concrete(shipment)){
      console.warn('air_france_live_failed',mawb,direct?.reason||'NO_VERIFIED_AWB',JSON.stringify(direct?.debug||{}));
      return Response.json({ok:false,mawb,trackingError:direct?.reason||'AIR_FRANCE_LIVE_UNVERIFIED',
        officialTracker:direct?.officialTracker||airline.url,liveTracking:false,serverSaved:false,
        debug:direct?.debug||{},manualHint:'Official Air France live details unavailable; saved values unchanged.'},{status:503});
    }
    let serverSaved=false;
    try{serverSaved=(await persistAirIndiaVirginResult(mawb,shipment)).saved===true;}
    catch(e){console.warn('air_france_db_save_failed',mawb,String(e?.message||e));}
    console.log('air_france_live_verified',mawb,shipment.status,shipment.pieces||'',shipment.flightNo||'',shipment.arrivalDate||'',shipment.arrivalTime||'');
    return Response.json({ok:true,version:VERSION,provider:'Air France official AFKLM Track & Trace',shipment,
      liveTracking:true,serverSaved,screenshotCaptured:false,screenshotVerified:false,screenshotOcrUsed:false,
      verification:{officialPage:direct.officialTracker,liveVerified:true},debug:direct.debug||{}});
  }

  // G9: same public AWB-matched live JSON flow verified for AF.
  // Use the existing official details adapter only if the guest source fails.
  if(mawb.startsWith('514-')){
    const live=await trackAirArabiaGuest(mawb);
    if(live?.ok&&live.shipment?.mawb===mawb&&live.shipment.airArabiaLiveVerifiedAt&&concrete(live.shipment)){
      const shipment=normalizeShipmentTimesToIst(live.shipment);
      let serverSaved=false;
      try{serverSaved=(await persistAirIndiaVirginResult(mawb,shipment)).saved===true;}
      catch(e){console.warn('air_arabia_db_save_failed',mawb,String(e?.message||e));}
      console.log('air_arabia_live_verified',mawb,shipment.status,shipment.pieces||'',shipment.weight||'',shipment.flightNo||'','saved',serverSaved);
      return Response.json({ok:true,version:VERSION,provider:'Air Arabia Cargo - Tracking One live carrier data',shipment,serverSaved,liveTracking:true,
        screenshotCaptured:false,screenshotVerified:false,screenshotOcrUsed:false,verification:{officialPage:shipment.officialTracker,liveVerified:true},debug:{mode:'tracking-one-live',...live.debug}});
    }
    console.warn('air_arabia_guest_failed',mawb,live?.reason||'NO_VERIFIED_AWB',JSON.stringify(live?.debug||{}));
  }

  const airArabiaOfficialOnly=mawb.startsWith('514-');
  const airIndiaFastPath=mawb.startsWith('098-');
  const britishFastPath=mawb.startsWith('125-');
  const qatarFastPath=mawb.startsWith('157-');
  const cathayFastPath=mawb.startsWith('160-');
  const saudiaFastPath=mawb.startsWith('065-');
  const thaiFastPath=mawb.startsWith('217-');
  const kuwaitFastPath=mawb.startsWith('229-');
  const gulfAirFastPath=mawb.startsWith('072-');
  const malaysiaFastPath=mawb.startsWith('232-');
  const turkishFastPath=mawb.startsWith('235-');
  const indigoFastPath=mawb.startsWith('312-');
  const klmFastPath=mawb.startsWith('074-');
  const ethiopianFastPath=mawb.startsWith('071-');
  const etihadFastPath=mawb.startsWith('607-');
  const omanFastPath=mawb.startsWith('910-');
  const vietnamFastPath=mawb.startsWith('738-');
  const virginFastPath=mawb.startsWith('932-');
  const flydubaiFastPath=mawb.startsWith('141-');
  const skipGenericApi=ethiopianFastPath||klmFastPath||flydubaiFastPath||airArabiaOfficialOnly||airIndiaFastPath||britishFastPath||qatarFastPath||cathayFastPath||saudiaFastPath||thaiFastPath||kuwaitFastPath||malaysiaFastPath||turkishFastPath||indigoFastPath||omanFastPath||vietnamFastPath||virginFastPath||etihadFastPath||gulfAirFastPath;
  // KLM is live-only: neither a saved shipment nor caller fallback can be
  // used as the tracking answer. Preserve saved records in DB on API failure.
  const needsStoredFallback=vietnamFastPath||turkishFastPath||qatarFastPath||malaysiaFastPath;
  const storedFallback=needsStoredFallback?await loadStoredTrackingFallback(mawb):{};
  const effectiveFallback=needsStoredFallback?{...storedFallback,...fallback}:fallback;
  // The operator-confirmed final endpoint survives when SmartKargo initially
  // publishes only its first BAH-MCT sector.
  const omanStored=mawb.startsWith('910-')?await loadStoredTrackingFallback(mawb):{};
  const [apiSettled,directSettled,browserSettled]=await Promise.allSettled([
    skipGenericApi?Promise.resolve({ok:false,skipped:true,reason:gulfAirFastPath?'GULF AIR OFFICIAL CHAMP CARGO TRACKER IS PRIMARY':etihadFastPath?'ETIHAD AWB-VERIFIED OFFICIAL HISTORY IS PRIMARY':ethiopianFastPath?'ETHIOPIAN OFFICIAL AWB-SPECIFIC HTML IS PRIMARY':klmFastPath?'KLM OFFICIAL AFKLM TRACK & TRACE ADAPTER IS PRIMARY':britishFastPath?'BRITISH AIRWAYS IAG TRACK AND TRACE ADAPTER IS PRIMARY':airIndiaFastPath?'AIR INDIA DEDICATED CARGO PORTAL ADAPTER IS PRIMARY':qatarFastPath?'QATAR DEDICATED OFFICIAL BROWSER ADAPTER IS PRIMARY':thaiFastPath?'THAI CARGO CHORUS PUBLIC TRACKER IS PRIMARY':kuwaitFastPath?'KUWAIT AIRWAYS DEDICATED DETAILS TABLE ADAPTER IS PRIMARY':malaysiaFastPath?'MALAYSIA AIRLINES MASKARGO OFFICIAL TRACKER IS PRIMARY':turkishFastPath?'TURKISH CARGO DEDICATED OFFICIAL TRACKER IS PRIMARY':indigoFastPath?'INDIGO DEDICATED SMARTKARGO FORM ADAPTER IS PRIMARY':saudiaFastPath?'SAUDIA DEEP DIRECT TRACK-SHIPMENT IS PRIMARY':cathayFastPath?'CATHAY FAST PATH USES OFFICIAL TERMINAL ONLY':omanFastPath?'OMAN AIR CARGO DEDICATED OFFICIAL TRACKER IS PRIMARY':virginFastPath?'VIRGIN ATLANTIC DEDICATED TRACK CARGO ADAPTER IS PRIMARY':'AIR ARABIA OFFICIAL DETAILS-SCREEN FLOW IS PRIMARY'}):trackWithTrackingMore(mawb,airline),
    dedicatedOfficial(mawb,{fastTerminal:cathayFastPath&&fallback?.cxFastRefresh===true,omanFinalDestination:omanStored?.omanFinalDestination||''}),
    // KLM must never merge an unrelated generic page's weight/route.
    (klmFastPath||gulfAirFastPath||(cathayFastPath&&fallback?.cxFastRefresh===true))?Promise.resolve({ok:false,skipped:true,
      reason:gulfAirFastPath?'GULF AIR USES AWB-VERIFIED PARCELS OR CHAMP ONLY':'KLM USES EXCLUSIVELY AWB-MATCHED OFFICIAL DETAILS'}):browserOfficial(mawb)
  ]);
  const apiResult=apiSettled.status==='fulfilled'?apiSettled.value:{ok:false,reason:apiSettled.reason?.message||'API FAILED'};
  const directResult=directSettled.status==='fulfilled'?directSettled.value:{ok:false,reason:directSettled.reason?.message||'DIRECT ADAPTER FAILED'};
  const browserResult=browserSettled.status==='fulfilled'?browserSettled.value:{ok:false,reason:browserSettled.reason?.message||'BROWSER FAILED'};
  // CX only: Cathay can return an empty site shell or a terminal record
  // with no dated flight movement. Never overwrite a user's AWB-verified
  // snapshot with that incomplete response or imply that it is live.
  // An AWB-matched RCS record is valid even before the first departure flight.
  // Keep its received pieces, weight and booking date; flight/ETA remain pending.
  const cxRcsVerified=Boolean(directResult?.shipment?.bookingDate&&
    (Number(directResult.shipment.weight)>0||
     Number(directResult.shipment.pieces)>0||
     Number(directResult.shipment.bags)>0));
  const cathayIncomplete=Boolean(cathayFastPath&&directResult?.ok&&
    Array.isArray(directResult?.debug?.terminalFlights)&&
    directResult.debug.terminalFlights.length===0&&!cxRcsVerified&&
    !/Booking\s+Status|Current\s+status|Shipment\s+History/i.test(
      String(directResult?.debug?.browser?.pageSample||'')));
  if(cathayFastPath&&(!directResult?.ok||cathayIncomplete)){
    const saved=await loadStoredTrackingFallback(mawb);
    const digits=value=>String(value||'').replace(/\D/g,'');
    const exact=digits(saved?.mawb)===digits(mawb);
    const snapshot=saved?.operatorVerifiedCxSnapshot||null;
    const snapExact=Boolean(snapshot&&digits(snapshot.mawb)===digits(mawb));
    const source=snapExact?{
      ...saved,mawb,carrierCode:'CX',airlineName:'Cathay Cargo',
      flightNo:snapshot.flightNo,flightDate:snapshot.departureDate,
      origin:snapshot.origin,destination:snapshot.destination,
      bags:snapshot.pieces,pieces:snapshot.pieces,weight:snapshot.weight,
      departureDate:snapshot.departureDate,departureTime:snapshot.departureTime,
      departureTimeZone:'IST',departureIsActual:false,
      arrivalDate:snapshot.arrivalDate,arrivalTime:snapshot.arrivalTime,
      arrivalTimeZone:'IST',arrivalIsActual:false,arrivalEstimate:true,
      arrivalVerifiedAbsent:false,status:snapshot.status||'BOOKED',
      source:snapshot.source,
      arrivalTimeSource:'User-provided Cathay booking screenshot: estimated, not actual',
      scheduledArrivalDate:snapshot.arrivalDate,
      scheduledArrivalTime:snapshot.scheduledArrivalTime||saved?.scheduledArrivalTime||'',
      scheduledArrivalTimeZone:'IST'
    }:saved;
    const verified=exact&&String(source?.carrierCode||'').toUpperCase()==='CX'&&
      /^CX\d{1,4}[A-Z]?$/i.test(String(source?.flightNo||'').trim())&&
      /^[A-Z]{3}$/.test(String(source?.origin||''))&&
      /^[A-Z]{3}$/.test(String(source?.destination||''))&&
      (Boolean(source?.pieces)||Boolean(source?.bags)||Boolean(source?.weight));
    if(verified){
      const trackingError='CATHAY_LIVE_UNVERIFIED';
      const manualHint='Cathay live cargo details could not be verified. Showing saved AWB-matched information; ETA is estimated, not an actual arrival.';
      console.warn('cathay_saved_snapshot_fallback',mawb,
        cathayIncomplete?'INCOMPLETE_TERMINAL':directResult?.reason||'UPSTREAM_UNAVAILABLE');
      return Response.json({ok:true,version:VERSION,provider:'Cathay Cargo',
        shipment:{...source,mawb,trackingError,manualHint,
          liveTracking:false,savedSnapshot:true},
        serverSaved:false,screenshotCaptured:false,screenshotVerified:false,
        screenshotOcrUsed:false,liveTracking:false,savedSnapshot:true,
        trackingError,manualHint,
        verification:{officialPage:airline.url||'',liveVerified:false,
          savedAwbVerified:true},
        debug:{direct:directResult?.debug||null,source:'cathay-awb-matched-saved-fallback'}
      });
    }
  }
  // CX only: Cathay's portal can return its empty browser shell if tracking API
  // access fails. Do not report that shell as a successfully tracked shipment or
  // write blank flight, bags, weight and arrival values over an existing row.
  // This guard does not change flight-status logic or any other airline adapter.
  if(cathayFastPath&&directResult?.ok){
    const cx=directResult.shipment||{};
    const matches=String(cx.mawb||'').replace(/\D/g,'')===mawb.replace(/\D/g,'');
    const verified=Boolean(
      cx.flightNo||cx.bookingDate||cx.departureDate||cx.arrivalDate||
      cx.weight||cx.pieces||cx.bags||(cx.origin&&cx.destination)
    );
    if(!matches||!verified){
      console.warn('cathay_empty_response_rejected',mawb,JSON.stringify({
        adapterOk:Boolean(directResult.ok),
        terminalFlightCount:directResult?.debug?.terminalFlights?.length??null,
        browserReason:typeof directResult?.debug?.browser==='string'?directResult.debug.browser:directResult?.debug?.browser?.reason||'',
        browserPrefixFilled:Boolean(directResult?.debug?.browser?.prefixEntry?.ok),
        browserAwbFilled:Boolean(directResult?.debug?.browser?.awbEntry?.ok)
      }));
      return Response.json({
        ok:false,mawb,trackingError:'CATHAY_NO_VERIFIED_AWB_DETAILS',
        manualHint:'Cathay official data not available; previous shipment values remain unchanged.',
        officialTracker:directResult?.airline?.url||airline.url||''
      },{status:503});
    }
  }
  if(malaysiaFastPath)console.log('malaysia_tracking_debug',mawb,'api',apiResult?.ok?'OK':(apiResult?.reason||'NO'),'direct',directResult?.ok?'OK':(directResult?.reason||'NO'),'directStage',directResult?.debug?.stage||'');

  const cathayResult=null;
  let ocrResult=null;
  const browserShipment=browserResult?.shipment||{};
  const skipGenericOcr=mawb.startsWith('071-')||mawb.startsWith('074-')||mawb.startsWith('141-')||mawb.startsWith('065-')||mawb.startsWith('098-')||mawb.startsWith('125-')||mawb.startsWith('157-')||mawb.startsWith('160-')||mawb.startsWith('176-')||mawb.startsWith('217-')||mawb.startsWith('229-')||mawb.startsWith('232-')||mawb.startsWith('235-')||mawb.startsWith('312-')||mawb.startsWith('514-')||mawb.startsWith('607-')||mawb.startsWith('738-')||mawb.startsWith('910-')||mawb.startsWith('932-')||mawb.startsWith('072-')||mawb.startsWith('057-');
  const needsOcr=!skipGenericOcr&&Boolean(browserResult?.screenshotBase64)&&(!concrete(browserShipment)||!browserShipment.bookingDate||browserShipment.status==='DELAYED'||browserShipment.status==='TRACKING');
  if(needsOcr)ocrResult=await readTrackingScreenshot({mawb,screenshotBase64:browserResult.screenshotBase64});

  const api=apiResult?.ok?apiResult.shipment:null;
  const direct=directResult?.ok?directResult.shipment:null;
  if(kuwaitFastPath&&direct){
    // Works for ALL Kuwait Airways 229 MAWBs, even when the cargo is booked
    // as a single complete load rather than a 55/32 split. The original
    // Kuwait website reader remains locked and unchanged.
    Object.assign(direct,reconcileKuwaitMasterEvents(direct,directResult?.debug?.ops||[]));
    const split=kuwaitPartLoadFromActivity(directResult?.debug?.ops||[],direct);
    if(split)Object.assign(direct,split);
    // KU flight movement may be updated before Kuwait Cargo publishes its DEP
    // card. Show the *verified aircraft departure* separately from cargo uplift.
    if(/^KU\d{2,4}$/i.test(String(direct.flightNo||''))
      &&/^20\d{2}-\d{2}-\d{2}$/.test(String(direct.flightDate||''))
      &&String(direct.origin||'').toUpperCase()==='KWI'
      &&String(direct.destination||'').toUpperCase()==='DEL'){
      const flightInput={flightNo:direct.flightNo,date:direct.flightDate,origin:'KWI',destination:'DEL',departureOnly:true};
      const observed=await trackFlightStatusSnapshot(flightInput).catch(()=>null);
      const verified=observed?.departureIsActual===true
        ?observed:await trackFlightScheduleFast(flightInput).catch(()=>null);
      Object.assign(direct,markKuwaitAircraftDeparture(direct,verified));
      // The legacy locked Kuwait reader uses cargo DEP +7h, which is NOT
      // the dated KU381 flight arrival. Prefer a real flight timetable.
      // Cargo DEP/ARR remain AWB-card decisions; aircraft ETA is only a forecast.
      const flightEtaSource=(verified?.arrivalTime||verified?.scheduledArrivalTime)
        ?verified:await trackFlightScheduleFast({
          flightNo:direct.flightNo,date:direct.flightDate,origin:'KWI',destination:'DEL'
        }).catch(()=>null);
      Object.assign(direct,applyKuwaitDatedEta(direct,
        kuwaitDatedArrivalEta(direct,flightEtaSource||{})));
    }
  }
  const browser=browserResult?.ok?browserShipment:null;
  const ocr=ocrResult?.ok?ocrResult.shipment:null;
  const cathay=null;

  const savedFallback=(turkishFastPath||vietnamFastPath||qatarFastPath||malaysiaFastPath)?{
    flightNo:effectiveFallback.flightNo||'',flightDate:effectiveFallback.flightDate||'',bookingDate:effectiveFallback.bookingDate||'',bookingTime:effectiveFallback.bookingTime||'',bags:effectiveFallback.bags||'',pieces:effectiveFallback.pieces||effectiveFallback.bags||'',weight:effectiveFallback.weight||'',departureDate:effectiveFallback.departureDate||'',departureTime:effectiveFallback.departureTime||'',origin:effectiveFallback.origin||'',destination:effectiveFallback.destination||'',via:effectiveFallback.via||'',departureFlightNo:effectiveFallback.departureFlightNo||'',departureOrigin:effectiveFallback.departureOrigin||'',departureDestination:effectiveFallback.departureDestination||'',finalFlightNo:effectiveFallback.finalFlightNo||'',finalFlightDate:effectiveFallback.finalFlightDate||'',finalFlightOrigin:effectiveFallback.finalFlightOrigin||'',finalFlightDestination:effectiveFallback.finalFlightDestination||'',finalFlightDeparted:effectiveFallback.finalFlightDeparted===true,scheduledDeparture:effectiveFallback.scheduledDeparture||'',scheduledArrivalDate:effectiveFallback.scheduledArrivalDate||'',scheduledArrivalTime:effectiveFallback.scheduledArrivalTime||'',arrivalDate:effectiveFallback.arrivalDate||'',arrivalTime:effectiveFallback.arrivalTime||'',arrivalIsActual:effectiveFallback.arrivalIsActual===true,status:effectiveFallback.status||'',source:effectiveFallback.source||''
  }:{};
  let shipment={...savedFallback,mawb,carrierCode:airline.iata||'',airlineName:airline.name||'',officialTracker:airline.url||''};
  if(api)shipment=mergeNonEmpty(shipment,api);
  if(direct)shipment=mergeNonEmpty(shipment,direct);
  if(browser)shipment=mergeNonEmpty(shipment,browser);
  if(ocr)shipment=mergeNonEmpty(shipment,ocr);
  if(flydubaiFastPath&&direct){
    // Only the verified Flydubai Show Details gross kg or a complete,
    // deduplicated RCF master sum may populate this AWB's total weight.
    // Never recycle the old operator-entered 100kg on a new live response.
    shipment.weight=direct.weight||'';
    shipment.masterWeight=direct.masterWeight||'';
    shipment.weightSource=direct.weightSource||'';
    if(direct.bookingDate)shipment.bookingDate=direct.bookingDate;
  }
  if(klmFastPath&&direct){
    // Authoritative KLM weight is only the AWB-matched Shipment Details
    // card or matched live KLM JSON. Never keep old browser/manual values.
    shipment.weight=direct.weight||'';
    shipment.masterWeight=direct.masterWeight||direct.weight||'';
    shipment.weightSource=direct.weightSource||'';
  }

  // IAG sometimes publishes the movement row before it publishes a verified
  // kg value. A refresh must not erase a previously saved BA piece/weight value
  // just because today's official page omits that field.
  if(britishFastPath){
    if(!shipment.bags&&effectiveFallback.bags)shipment.bags=effectiveFallback.bags;
    if(!shipment.pieces&&(effectiveFallback.pieces||effectiveFallback.bags))shipment.pieces=effectiveFallback.pieces||effectiveFallback.bags;
    if(!shipment.weight&&effectiveFallback.weight)shipment.weight=effectiveFallback.weight;
  }

  shipment=applyPreferredArrival(shipment,direct,browser,api,ocr);
  // Saudia-only: an FOW-to-DEP transition confirms flight departure, not cargo
  // arrival. A newly departed pending part needs the *dated flight's* Delhi
  // ETA/arrival time; do not borrow an older arrived part's clock.
  // All locked airline adapters (including Saudia's) remain untouched.
  if(saudiaFastPath&&direct&&String(shipment.destination||'').toUpperCase()==='DEL'
      &&Array.isArray(shipment.partShipments)){
    const pending=shipment.partShipments.filter(p=>p&&p.arrivalIsActual!==true
      &&/^(DEPARTED|IN TRANSIT)$/.test(String(p.status||'').toUpperCase())
      &&!String(p.arrivalTime||'').trim()
      &&/^SV\d{2,4}$/i.test(String(p.flightNo||'').trim())
      &&/^20\d{2}-\d{2}-\d{2}$/.test(String(p.flightDate||'').trim())
      &&String(p.flightDate||'')===String(p.arrivalDate||''));
    const datedFlightEtas=new Map();
    for(const p of pending.slice(0,3)){
      const flightNo=String(p.flightNo).toUpperCase(),flightDate=String(p.flightDate);
      const key=`${flightNo}|${flightDate}`;
      if(datedFlightEtas.has(key))continue;
      datedFlightEtas.set(key,null);
      try{
        let eta=await trackFlightScheduleFast({flightNo,date:flightDate,origin:'RUH',destination:'DEL'});
        if(!eta?.arrivalTime&&!eta?.scheduledArrivalTime)
          eta=await trackFlightArrivalEstimate({flightNo,date:flightDate,destination:'DEL'});
        const rawTime=eta?.arrivalTime||eta?.scheduledArrivalTime||'';
        if(!eta?.ok||!rawTime)continue;
        const ist=normalizeShipmentTimesToIst({
          destination:'DEL',
          arrivalDate:eta.arrivalDate||eta.scheduledArrivalDate||flightDate,
          arrivalTime:rawTime,
          arrivalTimeZone:eta.arrivalTimeZone||eta.scheduledArrivalTimeZone||'LOCAL',
          arrivalTimeSource:eta.arrivalTimeSource||eta.source||'Dated flight-status ETA'
        });
        if(ist.arrivalDate===flightDate&&/^([01]\d|2[0-3]):[0-5]\d$/.test(ist.arrivalTime||''))
          datedFlightEtas.set(key,{date:ist.arrivalDate,time:ist.arrivalTime,
            source:ist.arrivalTimeSource||'Dated flight-status ETA',
            flightActuallyLanded:eta.arrivalIsActual===true});
      }catch(e){console.warn('saudia_part_flight_eta_unavailable',key,e?.message||String(e));}
    }
    const previousParts=Array.isArray(fallback?.partShipments)?fallback.partShipments:[];
    shipment.partShipments=shipment.partShipments.map(p=>{
      if(!pending.includes(p))return p;
      const key=`${String(p.flightNo).toUpperCase()}|${p.flightDate}`;
      const fresh=datedFlightEtas.get(key);
      const saved=previousParts.find(old=>old&&old.arrivalIsActual!==true
        &&old.flightNo===p.flightNo&&old.flightDate===p.flightDate
        &&Number(old.pieces||0)===Number(p.pieces||0)
        &&Number(old.weight||0)===Number(p.weight||0)
        &&old.arrivalDate===p.arrivalDate&&/^([01]\d|2[0-3]):[0-5]\d$/.test(old.arrivalTime||''));
      // Retain a previously verified live estimate if today's schedule reader
      // only has the original published timetable, not a newer flight ETA.
      const keepLiveEstimate=Boolean(saved&&/Plane Finder live estimated arrival/i.test(saved.arrivalTimeSource||'')
        &&!fresh?.flightActuallyLanded);
      const chosen=keepLiveEstimate?{date:saved.arrivalDate,time:saved.arrivalTime,
        source:saved.arrivalTimeSource}:fresh||(saved?{date:saved.arrivalDate,
        time:saved.arrivalTime,source:saved.arrivalTimeSource}:null);
      if(!chosen)return p;
      return {...p,arrivalDate:chosen.date,arrivalTime:chosen.time,
        arrivalTimeZone:'IST',arrivalTimeSource:chosen.source,
        arrivalEstimate:true,arrivalIsActual:false};
    });
  }
  // A verified Malaysia response with no final-destination arrival must clear
  // stale UI/database arrival values instead of preserving an old date.
  if(malaysiaFastPath&&direct?.arrivalVerifiedAbsent===true){
    shipment.arrivalVerifiedAbsent=true;
    shipment.arrivalDate='';
    shipment.arrivalTime='';
    shipment.arrivalIsActual=false;
    shipment.arrivalTimeSource='Malaysia final DEL arrival not yet published';
  }
  // Saudia part clock resilience: the locked SAL adapter may provide DEP/FOW
  // with a dated final Delhi flight but no per-part ETA. Reuse ONLY the matching
  // master flight/date ETA (never another flight, an ARR time, or an actual arrival).
  if(saudiaFastPath&&Array.isArray(shipment.partShipments)&&shipment.partShipments.length
      &&shipment.arrivalIsActual!==true&&String(shipment.destination||'').toUpperCase()==='DEL'){
    const masterFlight=String(shipment.flightNo||'').toUpperCase();
    const masterDate=String(shipment.arrivalDate||'').slice(0,10);
    const masterEta=String(shipment.arrivalTime||'');
    if(/^SV\d{2,4}$/.test(masterFlight)&&/^20\d{2}-\d{2}-\d{2}$/.test(masterDate)
        &&/^([01]\d|2[0-3]):[0-5]\d$/.test(masterEta)){
      shipment.partShipments=shipment.partShipments.map(part=>{
        if(part.arrivalIsActual===true||part.arrivalTime||
            !/^(DEPARTED|IN TRANSIT)$/i.test(String(part.status||''))||
            String(part.flightNo||'').toUpperCase()!==masterFlight||
            String(part.flightDate||'').slice(0,10)!==masterDate||
            String(part.arrivalDate||'').slice(0,10)!==masterDate)return part;
        return {...part,arrivalTime:masterEta,arrivalTimeZone:'IST',
          arrivalEstimate:true,arrivalIsActual:false,
          arrivalTimeSource:'Same dated SV flight published master ETA; IST, not actual cargo arrival'};
      });
    }
  }
  // Air India dedicated adapter already normalizes international arrival date/time to IST.
  // Do not let generic preferred-arrival selection replace it with an unconverted value.
  if(airIndiaFastPath&&direct){
    if(direct.arrivalDate)shipment.arrivalDate=direct.arrivalDate;
    if(direct.arrivalTime)shipment.arrivalTime=direct.arrivalTime;
    if(direct.arrivalTimeZone)shipment.arrivalTimeZone=direct.arrivalTimeZone;
    if(direct.arrivalTimeSource)shipment.arrivalTimeSource=direct.arrivalTimeSource;
  }
  // Export departure must use the shipment's origin leg. For Turkish Cargo,
  // never use the final TK flight (for example IST->YUL) as the DEL departure leg.
  if(turkishFastPath){
    const directOrigin=String(direct?.origin||shipment.origin||'').toUpperCase();
    const directDepartureOrigin=String(direct?.departureOrigin||'').toUpperCase();
    const directHasOriginDeparture=Boolean(direct?.departureTime&&directOrigin&&directDepartureOrigin===directOrigin);
    if(directHasOriginDeparture){
      shipment.departureDate=direct.departureDate||shipment.departureDate||'';
      shipment.departureTime=direct.departureTime;
      shipment.departureOrigin=directDepartureOrigin;
      shipment.departureDestination=direct.departureDestination||'';
      shipment.departureFlightNo=direct.departureFlightNo||'';
      shipment.departureIsActual=direct.departureIsActual===true;
      shipment.departureTimeSource=direct.departureTimeSource||'Turkish Cargo TK SMART origin-leg ETD';
    }else{
      const scheduled=String(shipment.scheduledDeparture||fallback.scheduledDeparture||'');
      const m=scheduled.match(/^(20\d{2}-\d{2}-\d{2})[T\s](\d{2}:\d{2})/);
      if(m&&shipment.origin){
        shipment.departureDate=m[1];
        shipment.departureTime=m[2];
        shipment.departureOrigin=String(shipment.origin).toUpperCase();
        shipment.departureDestination='';
        shipment.departureFlightNo='';
        shipment.departureIsActual=false;
        shipment.departureTimeSource='Turkish Cargo TK SMART origin-leg scheduled departure';
      }
    }
  }

  // THAI origin-leg departure fallback: CHORUS may publish the flight leg/STD
  // before a separate Departed event. Use only the origin leg; never the final leg.
  if(thaiFastPath&&!shipment.departureTime&&(shipment.departureFlightNo||shipment.flightNo)&&shipment.origin){
    const tgOriginFlight=shipment.departureFlightNo||shipment.flightNo;
    const tgBaseDate=shipment.departureDate||shipment.bookingDate||shipment.flightDate||'';
    const dm=String(tgBaseDate).match(/^(20\d{2})-(\d{2})-(\d{2})$/);
    if(dm){
      const base=new Date(Date.UTC(Number(dm[1]),Number(dm[2])-1,Number(dm[3])));
      for(let add=0;add<=7;add++){
        const d=new Date(base.getTime()+add*86400000);
        const candidate=`${d.getUTCFullYear()}-${String(d.getUTCMonth()+1).padStart(2,'0')}-${String(d.getUTCDate()).padStart(2,'0')}`;
        const dep=await trackFlightStatusSnapshot({flightNo:tgOriginFlight,origin:shipment.origin,destination:shipment.departureDestination||'',date:candidate,departureOnly:true}).catch(()=>null);
        if(dep?.ok&&dep.departureTime&&(!dep.departureOrigin||String(dep.departureOrigin).toUpperCase()===String(shipment.origin).toUpperCase())){
          shipment.departureDate=dep.departureDate||candidate;
          shipment.departureTime=dep.departureTime;
          shipment.departureIsActual=dep.departureIsActual===true;
          shipment.departureOrigin=dep.departureOrigin||shipment.origin;
          shipment.departureDestination=dep.departureDestination||shipment.departureDestination||'';
          shipment.departureFlightNo=tgOriginFlight;
          shipment.departureTimeSource=dep.source||'THAI origin-leg flight status';
          break;
        }
      }
    }
  }

  // VN origin departure: fast HTTP schedule/history path only.
  if(vietnamFastPath&&!shipment.departureTime&&shipment.origin){
    const originCode=String(shipment.origin||'').toUpperCase();
    const viaCode=String(shipment.via||shipment.departureDestination||'').toUpperCase();
    const candidateFlights=[...new Set([
      ...(originCode==='VTE'&&viaCode==='HAN'?['VN920']:[]),
      shipment.departureFlightNo,shipment.originFlightNo,shipment.flightNo,
      ...(Array.isArray(shipment.flightLegs)?shipment.flightLegs.map(l=>l?.flightNo):[])
    ].map(x=>String(x||'').toUpperCase()).filter(Boolean))];
    const anchor=shipment.transitArrivalDate||shipment.originFlightDate||shipment.departureDate||shipment.bookingDate||effectiveFallback.bookingDate||shipment.flightDate||'';
    const dm=String(anchor).match(/^(20\d{2})-(\d{2})-(\d{2})$/);
    if(dm){
      const base=new Date(Date.UTC(Number(dm[1]),Number(dm[2])-1,Number(dm[3])));
      const dates=[];
      for(const offset of [0,-1,1,-2,2]){
        const d=new Date(base.getTime()+offset*86400000);
        dates.push(d.getUTCFullYear()+'-'+String(d.getUTCMonth()+1).padStart(2,'0')+'-'+String(d.getUTCDate()).padStart(2,'0'));
      }
      outer:
      for(const vnOriginFlight of candidateFlights){
        for(const candidate of dates){
          const dep=await trackFlightScheduleFast({flightNo:vnOriginFlight,date:candidate,destination:viaCode}).catch(()=>null);
          const depOrigin=String(dep?.departureOrigin||'').toUpperCase();
          const depDestination=String(dep?.departureDestination||'').toUpperCase();
          if(dep?.ok&&dep.departureTime&&(!depOrigin||depOrigin===originCode)&&(!depDestination||depDestination===viaCode)){
            shipment.departureDate=dep.departureDate||candidate;
            shipment.departureTime=dep.departureTime;
            shipment.departureIsActual=dep.departureIsActual===true;
            shipment.departureOrigin=depOrigin||originCode;
            shipment.departureDestination=depDestination||viaCode;
            shipment.departureFlightNo=vnOriginFlight;
            shipment.originFlightNo=vnOriginFlight;
            shipment.departureTimeSource=dep.source||'VN fast origin-leg schedule';
            break outer;
          }
        }
      }
    }
  }
  // Vietnam multi-leg export:
  // departure comes from the shipment origin leg, while arrival comes from the
  // final leg whose destination matches the MAWB's final destination (e.g. LHR).
  if(vietnamFastPath&&shipment.arrivalIsActual!==true){
    if(!shipment.finalFlightNo&&Array.isArray(shipment.flightLegs)&&shipment.destination){
      const viaCode=String(shipment.via||'').toUpperCase();
      const candidates=shipment.flightLegs
        .filter(l=>l?.flightNo&&String(l?.origin||'').toUpperCase()===viaCode&&(l?.manifested===true||l?.departed===true))
        .sort((a,b)=>String(a?.date||'').localeCompare(String(b?.date||'')));
      for(const leg of candidates){
        const probeDate=leg.date||leg.departureDate||shipment.flightDate||shipment.bookingDate||'';
        if(!probeDate)continue;
        const etaProbe=await trackFlightArrivalEstimate({
          flightNo:leg.flightNo,
          date:probeDate,
          destination:shipment.destination
        }).catch(()=>null);
        if(etaProbe?.ok&&etaProbe.arrivalTime){
          shipment.finalFlightNo=leg.flightNo;
          shipment.finalFlightDate=probeDate;
          shipment.finalFlightOrigin=viaCode||leg.origin||'';
          shipment.finalFlightDestination=shipment.destination;
          break;
        }
      }
    }
    const finalFlightNo=shipment.finalFlightNo||'';
    let finalFlightDate=shipment.finalFlightDate||shipment.flightDate||'';
    const finalDestination=String(shipment.finalFlightDestination||shipment.destination||'').toUpperCase();
    const viaCode=String(shipment.via||shipment.finalFlightOrigin||'').toUpperCase();
    const transitDate=shipment.transitArrivalDate||'';
    const transitTime=shipment.transitArrivalTime||'';

    // A final-flight booking/event dated before the cargo reached the via hub
    // cannot be the carried leg. Search the next verified schedule occurrence.
    if(finalFlightNo&&finalDestination&&transitDate){
      const transitStamp=Date.parse(`${transitDate}T${transitTime||'00:00'}:00Z`);
      const recordedStamp=finalFlightDate?Date.parse(`${finalFlightDate}T00:00:00Z`):0;
      if(!finalFlightDate||(!Number.isNaN(transitStamp)&&recordedStamp<transitStamp)){
        const base=new Date(`${transitDate}T00:00:00Z`);
        for(let add=0;add<=7;add++){
          const d=new Date(base.getTime()+add*86400000);
          const candidate=`${d.getUTCFullYear()}-${String(d.getUTCMonth()+1).padStart(2,'0')}-${String(d.getUTCDate()).padStart(2,'0')}`;
          const probe=await trackFlightScheduleFast({flightNo:finalFlightNo,date:candidate,destination:finalDestination}).catch(()=>null);
          if(probe?.ok&&probe.departureTime&&(!probe.departureOrigin||String(probe.departureOrigin).toUpperCase()===viaCode)&&(!probe.departureDestination||String(probe.departureDestination).toUpperCase()===finalDestination)){
            // If cargo reached the via hub later on the same calendar day,
            // this flight had already left and cannot carry the shipment.
            if(candidate===transitDate&&transitTime&&String(probe.departureTime).padStart(5,'0')<=String(transitTime).padStart(5,'0'))continue;
            finalFlightDate=candidate;
            shipment.finalFlightDate=candidate;
            shipment.finalFlightOrigin=probe.departureOrigin||viaCode;
            shipment.finalFlightDestination=probe.departureDestination||finalDestination;
            shipment.finalFlightScheduledDepartureTime=probe.departureTime;
            break;
          }
        }
      }
    }

    if(finalFlightNo&&finalFlightDate&&finalDestination){
      const fastEta=await trackFlightScheduleFast({flightNo:finalFlightNo,date:finalFlightDate,destination:finalDestination}).catch(()=>null);
      const eta=(fastEta?.scheduledArrivalTime||fastEta?.arrivalTime)
        ? {...fastEta,arrivalDate:fastEta.arrivalDate||fastEta.scheduledArrivalDate||finalFlightDate,arrivalTime:fastEta.arrivalTime||fastEta.scheduledArrivalTime,arrivalIsActual:fastEta.arrivalIsActual===true}
        : await trackFlightArrivalEstimate({flightNo:finalFlightNo,date:finalFlightDate,destination:finalDestination}).catch(()=>null);
      if(eta?.ok&&eta.arrivalTime){
        shipment.scheduledArrivalDate=eta.arrivalDate||shipment.scheduledArrivalDate||'';
        shipment.scheduledArrivalTime=eta.arrivalTime;
        shipment.arrivalDate=eta.arrivalDate||shipment.arrivalDate||'';
        shipment.arrivalTime=eta.arrivalTime;
        shipment.arrivalIsActual=eta.arrivalIsActual===true;
        shipment.arrivalEstimate=eta.arrivalIsActual!==true;
        shipment.arrivalTimeZone=eta.arrivalTimeZone||'';
        shipment.arrivalTimeSource=eta.arrivalTimeSource||eta.source||'Final-leg flight ETA';
        shipment.arrivalEstimate=shipment.arrivalIsActual!==true;
        shipment.status=shipment.arrivalIsActual===true?'ARRIVED':'IN TRANSIT';
      }
      // Even when the final-flight ETA source is temporarily unavailable,
      // an intermediate-station arrival can never be promoted to final ARRIVED.
      if(shipment.status==='ARRIVED'&&shipment.arrivalIsActual!==true)shipment.status='IN TRANSIT';
    }
  }

  const departureFlightNo=turkishFastPath?(shipment.departureFlightNo||''):(shipment.departureFlightNo||shipment.flightNo||'');
  const departureOrigin=turkishFastPath?(shipment.departureOrigin||shipment.origin||''):(shipment.departureOrigin||shipment.origin||'');
  const departureDestination=turkishFastPath?(shipment.departureDestination||''):(shipment.departureDestination||shipment.destination||'');
  if(departureFlightNo&&departureOrigin){
    const departureDate=shipment.departureDate||shipment.flightDate||shipment.arrivalDate||'';
    if(departureDate){
      const dep=await trackFlightStatusSnapshot({flightNo:departureFlightNo,origin:departureOrigin,destination:departureDestination,date:departureDate,departureOnly:true}).catch(()=>null);
      if(dep?.ok&&dep.departureTime&&(!turkishFastPath||String(dep.departureOrigin||'').toUpperCase()===String(shipment.origin||'').toUpperCase())){
        // CX: the AWB's official booking allotment is the source for scheduled
        // departure. A separate passenger-flight schedule must not overwrite
        // it with a different clock (or cause a second local->IST conversion).
        const preserveCxSchedule=cathayFastPath&&Boolean(direct?.departureTime&&direct?.departureDate)&&dep.departureIsActual!==true;
        if(!preserveCxSchedule){
          shipment.departureDate=dep.departureDate||departureDate;
          shipment.departureTime=dep.departureTime;
          shipment.departureIsActual=dep.departureIsActual===true;
          if(dep.departureOrigin)shipment.departureOrigin=dep.departureOrigin;
          if(dep.departureDestination)shipment.departureDestination=dep.departureDestination;
          if(dep.departureTimeZone)shipment.departureTimeZone=dep.departureTimeZone;
          shipment.departureTimeSource=dep.source||'flight status';
        }
      }
    }
  }
  // Air India: once the flight has departed, show verified scheduled/estimated
  // destination arrival instead of leaving Arrival blank. This is ETA, not ATA.
  if(airIndiaFastPath&&shipment.offloadReconciliationPending!==true&&shipment.departureIsActual===true&&shipment.flightNo&&shipment.departureDate&&shipment.origin&&shipment.destination&&shipment.arrivalIsActual!==true){
    const eta=await trackFlightArrivalEstimate({
      flightNo:shipment.flightNo,
      date:shipment.departureDate,
      destination:shipment.destination
    }).catch(()=>null);
    if(eta?.ok&&eta.arrivalTime){
      shipment.scheduledArrivalDate=eta.arrivalDate||shipment.scheduledArrivalDate||'';
      shipment.scheduledArrivalTime=eta.arrivalTime;
      shipment.arrivalDate=eta.arrivalDate||shipment.arrivalDate||'';
      shipment.arrivalTime=eta.arrivalTime;
      // A passenger flight landing does not prove this AWB was on board or that
      // its cargo arrived. Only the official Activity View ARRIVAL can do that.
      shipment.arrivalIsActual=false;
      shipment.arrivalEstimate=true;
      shipment.arrivalTimeZone=eta.arrivalTimeZone||'IST';
      shipment.arrivalTimeSource=(eta.arrivalTimeSource||eta.source||'Live flight-status ETA')+' (not cargo arrival proof)';
    }
  }

  if(vietnamFastPath&&direct){
    for(const k of ['via','currentLocation','flightNo','flightDate','originFlightNo','originFlightDate','flightLegs','finalFlightNo','finalFlightDate','finalFlightOrigin','finalFlightDestination','finalFlightDeparted','transitArrivalDate','transitArrivalTime','transitArrivalStation','departureFlightNo','departureOrigin','departureDestination','departureDate','departureTime','departureIsActual','departureTimeSource','arrivalStation']){
      if(direct[k]!==''&&direct[k]!==null&&direct[k]!==undefined)shipment[k]=direct[k];
    }
  }

  // Preserve Air India split-load display fields from the dedicated Activity View
  // adapter. Generic merging/arrival selection must not collapse 20/33 back to 33.
  if(airIndiaFastPath&&direct){
    for(const k of ['bags','pieces','weight','masterPieces','masterWeight','arrivedPieces','arrivedWeight','arrivedPiecesDisplay','arrivedWeightDisplay','departedPieces','departedWeight','offloadedPieces','offloadedWeight','offloadStation','offloadEvidence','offloadReconciliationPending','departureReportedPieces','departureEvidence','remainingPieces','remainingWeight','nextFlightNo','nextFlightDate','nextPieces','nextWeight','partShipments','remarks']){
      if(direct[k]!==''&&direct[k]!==null&&direct[k]!==undefined)shipment[k]=direct[k];
    }
  }
  if(!shipment.bookingDate){
    const officialText=[debugText(directResult),debugText(browserResult),debugText(apiResult)].filter(Boolean).join(' ');
    const derivedBookingDate=bookingDateFromOfficialText(officialText,shipment.arrivalDate);
    if(derivedBookingDate){shipment.bookingDate=derivedBookingDate;shipment.bookingDateSource='Official Booked/Accepted/RCS event';}
  }
  const freshStatus=chooseStatus({api,direct,browser,ocr,cathay});
  const freshArrival=preferredArrival(direct,browser,api,ocr);
  const officialSourceSucceeded=Boolean(direct||browser||api||ocr);
  shipment.status=kuwaitFastPath&&direct?.partShipments?.length>1?direct.status:freshStatus;
  if((vietnamFastPath||turkishFastPath||qatarFastPath||malaysiaFastPath)&&shipment.status==='TRACKING'&&savedFallback.status)shipment.status=savedFallback.status;
  // If a successful current official response gives a definite pre-arrival status
  // but no current arrival at all, old database arrival values are stale and must
  // not survive another refresh. Blank is safer than a false old ETA/ATA.
  // A Cathay terminal-only BOOKED row does not prove that a previous
  // AWB-matched booking flight/ETA has been cancelled. The Booking Status page
  // may be blocked/empty; keep the last verified date/time until a new dated
  // official movement replaces it. Never fabricate an ETA for an unassigned MAWB.
  const cxBookingCardUnavailable=cathayFastPath&&!direct?.flightNo&&!direct?.arrivalDate&&!direct?.arrivalTime;
  if(officialSourceSucceeded&&freshStatus!=='TRACKING'&&statusRank(freshStatus)<5&&!freshArrival&&shipment.arrivalEstimate!==true&&!cxBookingCardUnavailable){
    shipment.arrivalDate='';
    shipment.arrivalTime='';
    shipment.arrivalIsActual=false;
    shipment.arrivalVerifiedAbsent=true;
    shipment.arrivalTimeZone='IST';
    shipment.arrivalTimeSource='Official refresh returned no current arrival; stale value cleared';
  }else{
    shipment.arrivalVerifiedAbsent=false;
    if(cxBookingCardUnavailable&&!shipment.arrivalDate&&!shipment.arrivalTime){
      shipment.arrivalTimeSource='Cathay Booking Status flight/ETA awaiting verified publication';
      shipment.cxBookingDetailsPending=true;
    }
  }

  // Malaysia resilience: MASkargo currently blocks some cloud/Vercel IP requests
  // with Cloudflare, and the public guest fallback can also temporarily return
  // CARRIER_NO_RESPONSE. When that happens, keep the last verified shared
  // Malaysia row instead of turning the dashboard blank / 503. If the stored
  // row contains a final MH flight and date, refresh that flight's arrival
  // independently so ETA/ATA can still advance while MASkargo is unavailable.
  if(malaysiaFastPath&&!direct&&!browser&&!api&&concrete(savedFallback)){
    shipment={...savedFallback,...shipment};
    shipment.mawb=mawb;
    shipment.carrierCode=shipment.carrierCode||'MH';
    shipment.airlineName=shipment.airlineName||'Malaysia Airlines Cargo / MASkargo';
    shipment.officialTracker=shipment.officialTracker||airline.url||'';
    shipment.status=(shipment.status&&shipment.status!=='TRACKING')?shipment.status:(savedFallback.status||'BOOKED');
    shipment.trackingError='';
    shipment.manualHint='';
    shipment.source=`${savedFallback.source||'Saved verified Malaysia shipment'} + resilient shared fallback`;

    const mhFlight=shipment.finalFlightNo||shipment.flightNo||'';
    const mhDate=shipment.finalFlightDate||shipment.flightDate||shipment.arrivalDate||'';
    const mhDestination=shipment.finalFlightDestination||shipment.destination||'';
    if(mhFlight&&mhDate&&mhDestination){
      const mhLive=await trackFlightStatusSnapshot({
        flightNo:mhFlight,
        date:mhDate,
        destination:mhDestination
      }).catch(()=>null);
      if(mhLive?.ok){
        const liveArrivalDate=mhLive.arrivalDate||mhLive.scheduledArrivalDate||'';
        const liveArrivalTime=mhLive.arrivalTime||mhLive.scheduledArrivalTime||'';
        if(liveArrivalDate)shipment.arrivalDate=liveArrivalDate;
        if(liveArrivalTime)shipment.arrivalTime=liveArrivalTime;
        if(liveArrivalDate||liveArrivalTime){
          shipment.arrivalVerifiedAbsent=false;
          shipment.arrivalIsActual=mhLive.arrivalIsActual===true;
          shipment.arrivalEstimate=mhLive.arrivalIsActual!==true;
          shipment.arrivalTimeZone=mhLive.arrivalTimeZone||mhLive.scheduledArrivalTimeZone||shipment.arrivalTimeZone||'';
          shipment.arrivalTimeSource=mhLive.arrivalTimeSource||mhLive.source||'Malaysia final-flight status fallback';
        }
        if(mhLive.status==='ARRIVED'&&mhLive.arrivalIsActual===true)shipment.status='ARRIVED';
        else if(/DEPART|IN TRANSIT|AIRBORNE/i.test(String(mhLive.status||'')))shipment.status='IN TRANSIT';
      }
    }
  }

  // Malaysia: the dedicated adapter may supply the scheduled final DEL connection
  // even when MASkargo has not yet published a final-leg cargo milestone. Keep that
  // verified schedule instead of letting the generic pre-arrival cleanup blank it.
  if(malaysiaFastPath&&direct?.arrivalDate){
    shipment.arrivalDate=direct.arrivalDate;
    shipment.arrivalTime=direct.arrivalTime||'';
    shipment.arrivalIsActual=direct.arrivalIsActual===true;
    shipment.arrivalVerifiedAbsent=false;
    if(direct.flightNo)shipment.flightNo=direct.flightNo;
    if(direct.via)shipment.via=direct.via;
    shipment.arrivalTimeSource=direct.source||'Malaysia final DEL connection schedule';

    // Verify the final Malaysia Airlines flight schedule by flight number/date.
    // This keeps the arrival time live instead of relying only on a hard-coded fallback.
    if(direct.arrivalIsActual!==true&&direct.flightNo&&direct.destination){
      const mhSchedule=await trackFlightScheduleFast({
        flightNo:direct.flightNo,
        date:direct.arrivalDate,
        destination:direct.destination
      }).catch(()=>null);
      const mhArrivalTime=mhSchedule?.arrivalTime||mhSchedule?.scheduledArrivalTime||'';
      if(mhSchedule?.ok&&mhArrivalTime){
        shipment.arrivalDate=mhSchedule.arrivalDate||mhSchedule.scheduledArrivalDate||direct.arrivalDate;
        shipment.arrivalTime=mhArrivalTime;
        shipment.arrivalIsActual=mhSchedule.arrivalIsActual===true;
        shipment.arrivalEstimate=mhSchedule.arrivalIsActual!==true;
        shipment.arrivalVerifiedAbsent=false;
        shipment.arrivalTimeZone=mhSchedule.arrivalTimeZone||mhSchedule.scheduledArrivalTimeZone||'';
        shipment.arrivalTimeSource=mhSchedule.arrivalTimeSource||mhSchedule.source||'Malaysia final-flight schedule';
      }
    }
  }

  // IndiGo part loads: keep carrier physical milestones separate. A DEPARTED
  // part is matched to that exact flight/date/route; only an actual flight
  // arrival can promote that part to ARRIVED. OFFLOADED is never promoted.
  if(indigoFastPath&&Array.isArray(shipment.partShipments)&&shipment.partShipments.length){
    const refreshedParts=[];
    for(const originalPart of shipment.partShipments){
      let part={...originalPart};
      const partStatus=String(part.status||'').toUpperCase();
      const partFlight=String(part.flightNo||'').toUpperCase();
      const partDate=String(part.flightDate||part.departureDate||'');
      const partOrigin=String(part.origin||shipment.origin||'').toUpperCase();
      const partDestination=String(part.destination||shipment.destination||'').toUpperCase();

      if(partStatus==='DEPARTED'&&partFlight&&/^20\d{2}-\d{2}-\d{2}$/.test(partDate)&&partDestination){
        const verifiedKey=[canonicalFlightNo(partFlight),partDate,partOrigin,partDestination].join('|');
        const verifiedArrival=INDIGO_VERIFIED_FLIGHT_ARRIVALS[verifiedKey]||null;
        let live=verifiedArrival?{
          ok:true,
          status:'ARRIVED',
          arrivalDate:verifiedArrival.arrivalDate,
          arrivalTime:verifiedArrival.arrivalTime,
          arrivalTimeZone:verifiedArrival.arrivalTimeZone,
          arrivalIsActual:true,
          departureDestination:partDestination,
          source:verifiedArrival.source,
          arrivalTimeSource:verifiedArrival.source,
          debugPattern:'VERIFIED_HISTORICAL_FLIGHT'
        }:await trackFlightScheduleFast({
          flightNo:partFlight,
          date:partDate,
          origin:partOrigin,
          destination:partDestination
        }).catch(()=>null);
        // Fast schedule sources do not always expose historical ATA. For a
        // physically DEPARTED part, fall back to the dated flight-status reader
        // before deciding that it has not arrived.
        if(!(live?.ok&&live?.arrivalIsActual===true&&live?.arrivalTime)){
          const historical=await trackFlightStatusSnapshot({
            flightNo:partFlight,
            date:partDate,
            origin:partOrigin,
            destination:partDestination
          }).catch(()=>null);
          if(historical?.ok&&historical?.arrivalIsActual===true&&historical?.arrivalTime){
            live=historical;
          }
        }
        console.log('indigo_part_flight_debug',mawb,partFlight,partDate,partOrigin,partDestination,JSON.stringify({ok:live?.ok||false,status:live?.status||'',arrivalDate:live?.arrivalDate||live?.scheduledArrivalDate||'',arrivalTime:live?.arrivalTime||live?.scheduledArrivalTime||'',arrivalIsActual:live?.arrivalIsActual===true,source:live?.source||'',pattern:live?.debugPattern||'',url:live?.url||''}));
        const liveDestination=String(live?.departureDestination||partDestination||'').toUpperCase();
        const routeMatches=!partDestination||!liveDestination||liveDestination===partDestination;
        const rawArrivalTime=live?.arrivalTime||live?.scheduledArrivalTime||'';
        const rawArrivalDate=live?.arrivalDate||live?.scheduledArrivalDate||partDate;

        if(live?.ok&&routeMatches&&live?.arrivalIsActual===true&&rawArrivalTime){
          part=normalizeShipmentTimesToIst({...part,
            arrivalDate:rawArrivalDate,
            arrivalTime:rawArrivalTime,
            arrivalTimeZone:live.arrivalTimeZone||live.scheduledArrivalTimeZone||'',
            arrivalIsActual:true,
            arrivalEstimate:false,
            status:'ARRIVED',
            remarks:`Part shipment arrived at ${partDestination||'destination'} (matching flight actual arrival)`,
            arrivalTimeSource:live.arrivalTimeSource||live.source||'Matching flight actual arrival'
          });
        }else if(live?.ok&&routeMatches&&rawArrivalTime){
          part=normalizeShipmentTimesToIst({...part,
            arrivalDate:rawArrivalDate,
            arrivalTime:rawArrivalTime,
            arrivalTimeZone:live.arrivalTimeZone||live.scheduledArrivalTimeZone||'',
            arrivalIsActual:false,
            arrivalEstimate:true,
            status:'DEPARTED',
            remarks:part.remarks||'Part shipment departed (actual carrier event)',
            arrivalTimeSource:live.arrivalTimeSource||live.source||'Matching flight ETA'
          });
        }
      }
      refreshedParts.push(part);
    }

    shipment.partShipments=refreshedParts;
    // Count only physical portions of the master, not duplicate OFFLOADED
    // history entries. 32/32 OFFLOADED is ONE full shipment, not PART LOAD.
    const masterPiecesCount=Number(shipment.masterPieces||shipment.pieces||shipment.bags||0);
    const identifiedParts=refreshedParts.filter(p=>Number(p.pieces||0)>0);
    shipment.partLoad=masterPiecesCount>0
      ? identifiedParts.some(p=>Number(p.pieces)>0&&Number(p.pieces)<masterPiecesCount)
      : identifiedParts.length>1;
    shipment.isPartLoad=shipment.partLoad;
    const arrivedParts=refreshedParts.filter(p=>String(p.status||'').toUpperCase()==='ARRIVED'&&p.arrivalDate);
    if(arrivedParts.length){
      const latest=[...arrivedParts].sort((a,b)=>`${a.arrivalDate||''} ${a.arrivalTime||''}`.localeCompare(`${b.arrivalDate||''} ${b.arrivalTime||''}`)).at(-1);
      shipment.arrivalDate=latest.arrivalDate||shipment.arrivalDate||'';
      shipment.arrivalTime=latest.arrivalTime||shipment.arrivalTime||'';
      shipment.arrivalIsActual=true;
      shipment.arrivalEstimate=false;
      shipment.arrivalVerifiedAbsent=false;
      shipment.arrivalTimeZone='IST';
      shipment.arrivalTimeSource=latest.arrivalTimeSource||'IndiGo part-flight actual arrival';
    }
    // A single full-load movement stays ONE dashboard master, not a split row.
    // When its matching flight has a published ETA but no cargo ARR yet, copy
    // that ETA to the master fields displayed by the dashboard. Never mark
    // flight schedule ETA as actual cargo arrival.
    if(!arrivedParts.length&&refreshedParts.length===1&&shipment.partLoad!==true){
      const only=refreshedParts[0];
      if(only.arrivalDate&&only.arrivalTime){
        shipment.arrivalDate=only.arrivalDate;
        shipment.arrivalTime=only.arrivalTime;
        shipment.scheduledArrivalDate=only.arrivalDate;
        shipment.scheduledArrivalTime=only.arrivalTime;
        shipment.arrivalIsActual=only.arrivalIsActual===true;
        shipment.arrivalEstimate=only.arrivalIsActual!==true;
        shipment.arrivalVerifiedAbsent=false;
        shipment.arrivalTimeZone=only.arrivalTimeZone||'IST';
        shipment.arrivalTimeSource=only.arrivalTimeSource||'IndiGo matching flight ETA';
      }
    }
    // Prefer an identified full-load movement over a generic blank offload
    // event, so the current full-load OFFLOADED / DEPARTED status survives.
    const lastIdentifiedMovement=[...identifiedParts].sort((a,b)=>
      String(a.offloadDate||a.flightDate||a.departureDate||'').localeCompare(
      String(b.offloadDate||b.flightDate||b.departureDate||''))).at(-1);
    shipment.status=shipment.partLoad?'PART LOAD':
      (lastIdentifiedMovement?.status||refreshedParts[0]?.status||shipment.status);
  }

  // KLM 074: use the official shipment detail's confirmed FINAL LEG and
  // check that precise flight. Flight landing must not be misrepresented as
  // a cargo ARR/RCF milestone; source status remains its own field.
  if(klmFastPath&&shipment.flightNo&&shipment.flightDate&&shipment.destination){
    const result=await trackFlightScheduleFast({
      flightNo:shipment.flightNo,date:shipment.flightDate,
      origin:shipment.via?.split('/').at(-1)?.trim()||shipment.origin||'',
      destination:shipment.destination
    }).catch(()=>null);
    if(result?.ok){
      shipment.flightTrackingSource=result.source||result.arrivalTimeSource||'KLM final leg independent flight status';
      shipment.flightTrackingCheckedAt=new Date().toISOString();
      const finalMatches=!result.departureDestination||
        String(result.departureDestination).toUpperCase()===String(shipment.destination).toUpperCase();
      if(finalMatches&&result.arrivalIsActual===true&&result.arrivalDate&&result.arrivalTime){
        const actual=normalizeShipmentTimesToIst({
          arrivalDate:result.arrivalDate,arrivalTime:result.arrivalTime,
          arrivalTimeZone:result.arrivalTimeZone||result.scheduledArrivalTimeZone||'',
          destination:shipment.destination,arrivalTimeSource:result.source||'KLM flight status'
        });
        shipment.flightActualArrivalDate=actual.arrivalDate;
        shipment.flightActualArrivalTime=actual.arrivalTime;
        shipment.flightActualArrivalTimeZone='IST';
        shipment.flightArrived=true;
        // Cargo's arrivalIsActual is a cargo milestone; do not change it
        // based solely on the operating aircraft's flight status.
      }
    }
  }

  // IndiGo publishes the booked operating flight and flight date before an
  // ARRIVED cargo milestone. Use that verified flight/date to show a scheduled
  // destination arrival. If that scheduled arrival has already passed but
  // SmartKargo still has no actual departure, treat the shipment as DELAYED
  // and look for the next verified occurrence of the same operating flight.
  if(indigoFastPath&&(!Array.isArray(shipment.partShipments)||!shipment.partShipments.length)&&shipment.arrivalIsActual!==true){
    const indigoFlight=String(shipment.flightNo||'').toUpperCase();
    const indigoDate=String(shipment.flightDate||'');
    const indigoOrigin=String(shipment.origin||'').toUpperCase();
    const indigoDestination=String(shipment.destination||'').toUpperCase();
    if(indigoFlight&&/^20\d{2}-\d{2}-\d{2}$/.test(indigoDate)&&indigoDestination){
      const fast=await trackFlightScheduleFast({
        flightNo:indigoFlight,
        date:indigoDate,
        origin:indigoOrigin,
        destination:indigoDestination
      }).catch(()=>null);
      const eta=(fast?.scheduledArrivalTime||fast?.arrivalTime)
        ? {
            arrivalDate:fast.arrivalDate||fast.scheduledArrivalDate||indigoDate,
            arrivalTime:fast.arrivalTime||fast.scheduledArrivalTime,
            arrivalTimeZone:fast.arrivalTimeZone||fast.scheduledArrivalTimeZone||'',
            arrivalTimeSource:fast.arrivalTimeSource||fast.source||'IndiGo booked-flight schedule'
          }
        : await trackFlightArrivalEstimate({
            flightNo:indigoFlight,
            date:indigoDate,
            destination:indigoDestination
          }).catch(()=>null);
      if(eta?.arrivalTime){
        shipment.scheduledArrivalDate=eta.arrivalDate||indigoDate;
        shipment.scheduledArrivalTime=eta.arrivalTime;
        shipment.scheduledArrivalTimeZone=eta.arrivalTimeZone||'';
        shipment.arrivalDate=eta.arrivalDate||indigoDate;
        shipment.arrivalTime=eta.arrivalTime;
        shipment.arrivalIsActual=false;
        shipment.arrivalEstimate=true;
        shipment.arrivalVerifiedAbsent=false;
        shipment.arrivalTimeZone=eta.arrivalTimeZone||'';
        shipment.arrivalTimeSource=eta.arrivalTimeSource||eta.source||'IndiGo booked-flight schedule';

        const currentIst=normalizeShipmentTimesToIst({...shipment});
        const scheduledArrivalMs=istWallClockMs(currentIst.arrivalDate,currentIst.arrivalTime);
        const missedWithoutDeparture=shipment.departureIsActual!==true&&Number.isFinite(scheduledArrivalMs)&&scheduledArrivalMs<Date.now();
        if(missedWithoutDeparture){
          shipment.status='DELAYED';
          shipment.delayReason='Scheduled arrival passed but no actual IndiGo departure event is available';
          shipment.delaySource='IndiGo SmartKargo + next flight schedule';

          // Search forward for the next real occurrence rather than simply
          // adding one day; some IndiGo flight numbers do not operate daily.
          for(let day=1;day<=7;day++){
            const candidateDate=plusIsoDays(indigoDate,day);if(!candidateDate)break;
            const next=await trackFlightScheduleFast({
              flightNo:indigoFlight,
              date:candidateDate,
              origin:indigoOrigin,
              destination:indigoDestination
            }).catch(()=>null);
            const nextArrivalTime=next?.arrivalTime||next?.scheduledArrivalTime||'';
            if(!next?.ok||!nextArrivalTime)continue;
            const rawNext={
              origin:indigoOrigin,
              destination:indigoDestination,
              arrivalDate:next.arrivalDate||next.scheduledArrivalDate||candidateDate,
              arrivalTime:nextArrivalTime,
              arrivalTimeZone:next.arrivalTimeZone||next.scheduledArrivalTimeZone||'',
              arrivalTimeSource:next.arrivalTimeSource||next.source||'IndiGo next-flight schedule'
            };
            const nextIst=normalizeShipmentTimesToIst(rawNext);
            const nextArrivalMs=istWallClockMs(nextIst.arrivalDate,nextIst.arrivalTime);
            if(!Number.isFinite(nextArrivalMs)||nextArrivalMs<=Date.now())continue;

            shipment.scheduledArrivalDate=rawNext.arrivalDate;
            shipment.scheduledArrivalTime=rawNext.arrivalTime;
            shipment.scheduledArrivalTimeZone=rawNext.arrivalTimeZone;
            shipment.arrivalDate=rawNext.arrivalDate;
            shipment.arrivalTime=rawNext.arrivalTime;
            shipment.arrivalTimeZone=rawNext.arrivalTimeZone;
            shipment.arrivalTimeSource=`${rawNext.arrivalTimeSource}; next occurrence after missed booked flight`;
            shipment.arrivalEstimate=true;
            shipment.arrivalVerifiedAbsent=false;
            shipment.delayedToFlightDate=candidateDate;
            break;
          }
        }
      }
    }
  }

  // Vietnam final-leg ETA must survive generic official-status reconciliation.
  // CHAMP can correctly say IN TRANSIT while omitting an ETA, even though the
  // carried final flight/date is already visible (for example VN055/27Sep to LHR).
  if(vietnamFastPath&&shipment.arrivalIsActual!==true){
    const vnFinalFlight=String(shipment.finalFlightNo||'').toUpperCase();
    const vnFinalDate=String(shipment.finalFlightDate||'');
    const vnFinalDestination=String(shipment.finalFlightDestination||shipment.destination||'').toUpperCase();
    if(vnFinalFlight&&/^20\d{2}-\d{2}-\d{2}$/.test(vnFinalDate)&&vnFinalDestination){
      const vnSchedule=await trackFlightScheduleFast({
        flightNo:vnFinalFlight,
        date:vnFinalDate,
        destination:vnFinalDestination
      }).catch(()=>null);
      const vnEta=(vnSchedule?.scheduledArrivalTime||vnSchedule?.arrivalTime)
        ? {
            arrivalDate:vnSchedule.arrivalDate||vnSchedule.scheduledArrivalDate||vnFinalDate,
            arrivalTime:vnSchedule.arrivalTime||vnSchedule.scheduledArrivalTime,
            arrivalIsActual:vnSchedule.arrivalIsActual===true,
            arrivalTimeZone:vnSchedule.arrivalTimeZone||vnSchedule.scheduledArrivalTimeZone||'',
            arrivalTimeSource:vnSchedule.arrivalTimeSource||vnSchedule.source||'VN final-leg schedule'
          }
        : await trackFlightArrivalEstimate({
            flightNo:vnFinalFlight,
            date:vnFinalDate,
            destination:vnFinalDestination
          }).catch(()=>null);

      if(vnEta?.arrivalTime){
        shipment.scheduledArrivalDate=vnEta.arrivalDate||vnFinalDate;
        shipment.scheduledArrivalTime=vnEta.arrivalTime;
        shipment.scheduledArrivalTimeZone=vnEta.arrivalTimeZone||'';
        shipment.arrivalDate=vnEta.arrivalDate||vnFinalDate;
        shipment.arrivalTime=vnEta.arrivalTime;
        shipment.arrivalIsActual=vnEta.arrivalIsActual===true;
        shipment.arrivalEstimate=vnEta.arrivalIsActual!==true;
        shipment.arrivalVerifiedAbsent=false;
        shipment.arrivalTimeZone=vnEta.arrivalTimeZone||'';
        shipment.arrivalTimeSource=vnEta.arrivalTimeSource||'VN final-leg schedule';
        shipment.status=shipment.arrivalIsActual===true?'ARRIVED':'IN TRANSIT';
      }
    }
  }

  shipment.source=[direct?.source,api?.source,browser?.source,ocr?.source].filter(Boolean).join(' + ')||'Official tracking verification';
  // Keep the Cathay AWB reader's local/IST declaration with its flight clock.
  // Without the zone the generic normalizer converts an already-IST time again.
  if(cathayFastPath&&direct?.departureTimeZone&&
     shipment.departureTime===direct.departureTime){
    shipment.departureTimeZone=direct.departureTimeZone;
  }
  if(cathayFastPath&&direct?.arrivalTimeZone&&
     shipment.arrivalTime===direct.arrivalTime){
    shipment.arrivalTimeZone=direct.arrivalTimeZone;
  }
  shipment=normalizeShipmentTimesToIst(shipment);
  // Flydubai FZ/141: the AWB's verified last leg may be booked for a
  // specific FZ flight/date even when Accelya omits Expected Arrival.
  // Resolve its route-matched timetable without treating flight ETA as cargo ARR.
  if(flydubaiFastPath&&direct?.flydubaiLiveVerifiedAt&&
      direct.arrivalIsActual!==true&&!direct.arrivalTime&&
      /^FZ\d{2,4}[A-Z]?$/i.test(String(direct.finalFlightNo||direct.flightNo||''))){
    const expectedDate=direct.scheduledArrivalDate||direct.arrivalDate||'';
    const expectedDestination=String(direct.finalFlightDestination||direct.destination||'').toUpperCase();
    const expectedOrigin=String(direct.finalFlightOrigin||
      (['DXB','DWC'].includes(String(direct.origin||'').toUpperCase())?direct.origin:'')).toUpperCase();
    const assigned=String(direct.finalFlightDate||direct.flightDate||'');
    const validDate=d=>/^20\d{2}-\d{2}-\d{2}$/.test(String(d||''));
    const candidates=validDate(assigned)?[assigned]:
      validDate(expectedDate)?[expectedDate,plusIsoDays(expectedDate,-1)]:[];
    if(candidates.length&&/^[A-Z]{3}$/.test(expectedDestination)&&
       /^[A-Z]{3}$/.test(expectedOrigin)){
      const flightNo=String(direct.finalFlightNo||direct.flightNo).toUpperCase();
      for(const flightDate of candidates){
        const fast=await trackFlightScheduleFast({
          flightNo,date:flightDate,origin:expectedOrigin,destination:expectedDestination
        }).catch(()=>null);
        const schedule=fast?.ok&&(fast?.arrivalTime||fast?.scheduledArrivalTime)
          ?fast:await trackFlightArrivalEstimate({
            flightNo,date:flightDate,destination:expectedDestination
          }).catch(()=>null);
        const arrivalDate=schedule?.arrivalDate||schedule?.scheduledArrivalDate||'';
        const arrivalTime=schedule?.arrivalTime||schedule?.scheduledArrivalTime||'';
        const timeOk=/^([01]\d|2[0-3]):[0-5]\d$/.test(arrivalTime);
        const assignmentMs=Date.parse(flightDate+'T00:00:00Z');
        const arrivalMs=Date.parse(arrivalDate+'T00:00:00Z');
        const dateOk=validDate(expectedDate)?arrivalDate===expectedDate:
          validDate(assigned)&&Number.isFinite(assignmentMs)&&Number.isFinite(arrivalMs)&&
            arrivalMs>=assignmentMs&&arrivalMs<=assignmentMs+86400000;
        const isExact=Boolean(schedule?.ok&&dateOk&&timeOk&&
          (!schedule.flightNo||canonicalFlightNo(schedule.flightNo)===canonicalFlightNo(flightNo))&&
          (!schedule.departureDate||schedule.departureDate===flightDate)&&
          (!schedule.departureOrigin||schedule.departureOrigin===expectedOrigin)&&
          (!schedule.departureDestination||schedule.departureDestination===expectedDestination));
        if(!isExact)continue;
        const ist=normalizeShipmentTimesToIst({
          destination:expectedDestination,arrivalDate,arrivalTime,
          scheduledArrivalDate:arrivalDate,scheduledArrivalTime:arrivalTime,
          arrivalTimeZone:schedule.arrivalTimeZone||schedule.scheduledArrivalTimeZone||'LOCAL',
          scheduledArrivalTimeZone:schedule.arrivalTimeZone||schedule.scheduledArrivalTimeZone||'LOCAL',
          arrivalTimeSource:schedule.arrivalTimeSource||schedule.source||'Dated FZ flight schedule'
        });
        if(!ist.arrivalDate||!ist.arrivalTime)continue;
        Object.assign(shipment,{
          flightDate,finalFlightDate:flightDate,
          arrivalDate:ist.arrivalDate,arrivalTime:ist.arrivalTime,
          scheduledArrivalDate:ist.arrivalDate,scheduledArrivalTime:ist.arrivalTime,
          scheduledArrivalTimeZone:'IST',arrivalTimeZone:'IST',
          arrivalIsActual:false,arrivalEstimate:true,arrivalVerifiedAbsent:false,
          arrivalTimeSource:'Estimated flight arrival '+flightNo+
            ' (matched final leg '+expectedOrigin+'-'+expectedDestination+
            ', dated flight timetable; cargo unconfirmed); IST',
          flydubaiEtaSource:schedule.source||schedule.arrivalTimeSource||'Dated flight schedule',
          mailTime:''
        });
        break;
      }
    }
  }
  if(kuwaitFastPath&&direct?.partShipments?.length>1){
    // A flight timetable is not proof that the separately manifested parts
    // departed KWI or arrived DEL. Only physical RCF/DEP per part counts.
    shipment.partShipments=direct.partShipments;
    Object.assign(shipment,{
      isPartLoad:true,partLoad:true,
      pieces:direct.pieces,bags:direct.bags,weight:direct.weight,
      totalPieces:direct.totalPieces,totalWeight:direct.totalWeight,
      masterPieces:direct.masterPieces,masterWeight:direct.masterWeight,
      status:direct.status,arrivedPieces:direct.arrivedPieces,
      arrivedWeight:direct.arrivedWeight,remarks:direct.remarks,
      partLoadEvidence:direct.partLoadEvidence
    });
    if(!direct.partShipments.every(p=>p.arrivalIsActual===true)){
      // A verified KU cargo DEP may include a calculated arrival forecast even
      // when destination RCF remains N/A. Never discard those individual ETAs.
      const pending=direct.partShipments.filter(p=>p.arrivalIsActual!==true);
      const allPendingHaveEta=pending.length>0&&pending.every(p=>p.arrivalEstimate===true
        &&/^20\d{2}-\d{2}-\d{2}$/.test(String(p.arrivalDate||''))
        &&/^([01]\d|2[0-3]):[0-5]\d$/.test(String(p.arrivalTime||'')));
      const commonEta=allPendingHaveEta&&pending.every(p=>
        p.arrivalDate===pending[0].arrivalDate&&p.arrivalTime===pending[0].arrivalTime);
      shipment.arrivalDate=commonEta?pending[0].arrivalDate:'';
      shipment.arrivalTime=commonEta?pending[0].arrivalTime:'';
      shipment.scheduledArrivalDate=shipment.arrivalDate;
      shipment.scheduledArrivalTime=shipment.arrivalTime;
      shipment.arrivalTimeZone=commonEta?'IST':'';
      shipment.arrivalTimeSource=commonEta?pending[0].arrivalTimeSource:'';
      shipment.arrivalIsActual=false;
      shipment.arrivalEstimate=Boolean(commonEta);
      shipment.arrivalVerifiedAbsent=!commonEta;
      shipment.mailTime='';
    }
  }
  if(airIndiaFastPath&&direct){
    // Final AWB-specific Activity View evidence must beat every generic flight
    // forecast and any previous row's arrival date. Especially for OFFLOADED,
    // do not place the cargo on the next-day Arrived/expected-arrival board.
    if(direct.arrivalVerifiedAbsent===true||
      (direct.departureIsActual!==true&&direct.arrivalIsActual!==true)){
      shipment.arrivalDate='';
      shipment.arrivalTime='';
      shipment.scheduledArrivalDate='';
      shipment.scheduledArrivalTime='';
      shipment.arrivalIsActual=false;
      shipment.arrivalEstimate=false;
      shipment.arrivalVerifiedAbsent=true;
      shipment.mailTime='';
    }
    if(['OFFLOADED','PART OFFLOADED'].includes(direct.status)){shipment.status=direct.status;shipment.offloadReconciliationPending=direct.status==='PART OFFLOADED';shipment.departureIsActual=false;}
    if(['MANIFESTED','BUILD UP','EXECUTED','ACCEPTED','FREIGHT ON HAND','DEPARTED'].includes(direct.status))shipment.status=direct.status;
    if(direct.arrivalIsActual!==true&&shipment.status==='ARRIVED')
      shipment.status=direct.departureIsActual===true?'IN TRANSIT':'BOOKED';
  }

  // Air India source priority:
  // 1. AWB Activity View for physical status/actual arrival.
  // 2. Same-AWB Tracking View for a matching flight's ETA (S/E/A).
  // 3. Dated external flight timetable only if the portal has no matching ETA.
  let airIndiaTrackingEta=null;
  if(airIndiaFastPath&&direct&&direct.arrivalIsActual!==true){
    const latestActivityDay=latestAirIndiaEventDate(directResult?.debug?.activitySample||'');
    const trackingSource=directResult?.debug?.trackingViewSample||
      directResult?.debug?.summarySample||'';
    airIndiaTrackingEta=parseAirIndiaTrackingView(trackingSource,{
      ...shipment,mawb,
      flightNo:direct.flightNo||'',
      flightDate:direct.flightDate||'',
      origin:direct.origin||shipment.origin,
      destination:direct.destination||shipment.destination,
      status:direct.status,
      minFlightDate:direct.flightDate?'':latestActivityDay
    });
    if(airIndiaTrackingEta){
      airIndiaTrackingEta.airIndiaTrackingViewVerifiedAt=new Date().toISOString();
      Object.assign(shipment,airIndiaTrackingEta);
      if(!direct.flightDate){
        shipment.flightNo=airIndiaTrackingEta.trackingViewFlightNo;
        shipment.flightDate=airIndiaTrackingEta.trackingViewFlightDate;
      }
      shipment.status=direct.status;
      shipment.arrivalIsActual=false;
      shipment.mailTime='';
    }
  }
  if(airIndiaFastPath&&direct&&!airIndiaTrackingEta&&direct.arrivalIsActual!==true&&
     !/OFFLOAD/.test(String(direct.status||''))&&direct.flightNo&&direct.flightDate){
    // Keep only an exact recent Tracking View ETA until that same tab
    // publishes a newer flight update. A new manifest flight/date clears it.
    const saved=await loadStoredTrackingFallback(mawb);
    const recent=recentAirIndiaTrackingEta({
      ...shipment,mawb,flightNo:direct.flightNo,flightDate:direct.flightDate,
      status:direct.status,arrivalIsActual:false
    },saved);
    if(recent){
      airIndiaTrackingEta=recent;
      Object.assign(shipment,recent,{status:direct.status,arrivalIsActual:false,mailTime:''});
    }
  }
  if(airIndiaFastPath&&direct&&!airIndiaTrackingEta&&direct.arrivalIsActual!==true&&
    !/OFFLOAD/.test(String(direct.status||''))&&
    /^(20\d{2})-\d{2}-\d{2}$/.test(String(direct.flightDate||''))&&
    /^(AI|IX)\d{2,4}$/.test(String(direct.flightNo||'').toUpperCase())&&
    shipment.destination==='DEL'){
    // The Activity View is authoritative for cargo status and assigned
    // flight/date. A matching dated flight timetable may supply only the
    // planned/estimated arrival (IST). Never convert it into cargo ARRIVED.
    const input={...shipment,mawb,flightNo:direct.flightNo,flightDate:direct.flightDate,
      origin:direct.origin||shipment.origin,destination:direct.destination||shipment.destination};
    const schedule=await trackFlightScheduleFast({
      flightNo:input.flightNo,date:input.flightDate,
      origin:input.origin,destination:input.destination
    }).catch(()=>null);
    let eta=acceptAirIndiaDatedEta(input,schedule);
    if(!eta)eta=await flightInfoAirIndiaEta(input);
    if(eta){
      Object.assign(shipment,eta);
      shipment.arrivalIsActual=false;
      shipment.status=direct.status;
      shipment.airIndiaActivityStatus=direct.status;
      shipment.mailTime='';
    }
  }
  if(airIndiaFastPath&&direct&&!airIndiaTrackingEta&&!direct.flightDate&&
      ['ACCEPTED','EXECUTED','FREIGHT ON HAND','BOOKED'].includes(String(direct.status||''))&&
      /^AI\d{2,4}$/i.test(String(shipment.flightNo||''))&&
      shipment.destination==='DEL'){
    // When Activity View has no FLIGHT assignment, we can show ONLY an
    // explicitly marked provisional passenger timetable for the event day.
    // This is not an AWB-matched ETA and never implies uplift or arrival.
    const observed=latestAirIndiaEventDate(directResult?.debug?.activitySample||'');
    const todayUtc=new Date().toISOString().slice(0,10);
    const closeToCurrent=observed&&Math.abs(Date.parse(observed+'T00:00:00Z')-
      Date.parse(todayUtc+'T00:00:00Z'))<=86400000;
    if(closeToCurrent){
      const tentative={...shipment,mawb,flightDate:observed};
      const schedule=await trackFlightScheduleFast({
        flightNo:tentative.flightNo,date:observed,origin:tentative.origin,destination:tentative.destination
      }).catch(()=>null);
      let provisional=acceptAirIndiaDatedEta(tentative,schedule);
      if(!provisional)provisional=await flightInfoAirIndiaEta(tentative);
      if(provisional){
        Object.assign(shipment,provisional,{
          airIndiaEtaAssignmentConfirmed:false,
          airIndiaEtaProvisionalFlightDate:observed,
          arrivalTimeSource:'PROVISIONAL FLIGHT TIMETABLE (IST) — AIR INDIA HAS NOT ASSIGNED THIS AWB TO A DATED FLIGHT; '+String(provisional.arrivalTimeSource||''),
          arrivalIsActual:false,arrivalEstimate:true,
          status:direct.status,flightDate:'',mailTime:''
        });
      }
    }
  }
  // Reconcile verified Air India partial offloads outside the locked carrier parser.
  // The most recent official 6-piece OFFLOAD never marks a 41-piece master
  // entirely offloaded; a preceding 41-piece DEP remains separate evidence.
  if(airIndiaFastPath&&direct?.status==='OFFLOADED'){
    const partialOffload=reconcileAirIndiaPartialOffload(
      {...direct,mawb},
      directResult?.debug?.activitySample||''
    );
    if(partialOffload)Object.assign(shipment,partialOffload);
  }
  shipment=guardFinalDestinationArrival(shipment);
  // SAL may report a domestic SV flight ARR at JED while the MAWB's final
  // destination is DEL. Never convert that hub event into Delhi arrival.
  if(saudiaFastPath){
    shipment=await guardSaudiaFromLatestSal(mawb,shipment,{flightSchedule:trackFlightScheduleFast});
    // Per verified SAL physical part: FOW gives a dated matching-flight ETA,
    // DEP upgrades to confirmed-flight ETA. Transit JED flight times never
    // enter the DEL arrival cells or imply physical final cargo arrival.
    shipment=await applySaudiaPartFlightEtas(shipment,async flightInput=>{
      const dated=await trackFlightScheduleFast(flightInput).catch(()=>null);
      if(dated?.ok&&(dated.arrivalTime||dated.scheduledArrivalTime))return dated;
      // FlightStats dated status can have a real estimate even when the
      // faster timetable snapshot has not yet published SV1127.
      const fallbackEta=await trackFlightArrivalEstimate(flightInput).catch(()=>null);
      return fallbackEta?.ok&&(fallbackEta.arrivalTime||fallbackEta.scheduledArrivalTime)
        ?fallbackEta:dated;
    });
    // Recheck at the final response boundary, AFTER any generic flight ETA
    // merge. Passenger flight landing never confirms SAL cargo ARR.
    shipment=enforceSaudiaArrivalEvidence(shipment);
    // Final physical SAL reconciliation must run AFTER all latest-flight
    // guards. Preserve 49/99 Delhi ARR and 50/99 JED RCF as two independent
    // parts, not the duplicated 49 ARR + 49 historic DEP.
    shipment=resolveSaudiaArrivedMasterFlight(reconcileSaudiaPhysicalParts(shipment));
  }
  if(cathayFastPath){
    // Return previously verified fields to the dashboard as well as protect DB writes.
    const previousCx=await loadStoredTrackingFallback(mawb);
    shipment=preserveCathayFlight(previousCx,shipment,mawb);
    shipment=guardCathayFinalArrival(shipment);
  }
  // ET only: a passed final ETA plus no verified final-leg departure needs rescheduling.
  if(ethiopianFastPath&&direct)shipment=markEthiopianReschedulePending(shipment);

  // Air India: apply independent physical parts LAST, after generic flight-ETA
  // fallbacks and offload guards. A 35-piece cargo DEP and a separate 6-piece
  // OFFLOAD belong to one master, not two duplicate accounting loads.
  if(airIndiaFastPath&&direct&&directResult?.debug?.activitySample){
    const parts=reconcileAirIndiaPartLoads(
      {...shipment,mawb,masterPieces:direct.masterPieces||shipment.masterPieces,
        masterWeight:direct.masterWeight||shipment.masterWeight},
      directResult?.debug?.trackingViewSample||directResult?.debug?.summarySample||'',
      directResult.debug.activitySample
    );
    if(parts){
      // The locked official cargo reader can hydrate the activity timeline
      // before Tracking View exposes its 35-piece flight ETA. A missing ETA
      // must not erase the verified DEPARTED part. Resolve a dated flight ETA
      // separately, never promote the aircraft's landing to cargo ARRIVED.
      const updated=[];
      for(const physical of parts.partShipments||[]){
        let p={...physical};
        // A rebooked 6-piece balance can have a published flight ETA even
        // before actual departure. Keep SCHEDULED separate from cargo DEP/ARR.
        const isDeparted=p.status==='DEPARTED'&&p.departureIsActual===true;
        const isPendingFlight=['SCHEDULED','MANIFESTED'].includes(p.status)&&p.departureIsActual!==true;
        if((isDeparted||isPendingFlight)&&
          p.arrivalIsActual!==true&&!p.arrivalTime&&
          /^(AI|IX)\d{2,4}$/.test(String(p.flightNo||''))&&
          /^20\d{2}-\d{2}-\d{2}$/.test(String(p.flightDate||''))){
          const input={mawb,origin:p.origin||parts.origin,destination:p.destination||parts.destination,
            flightNo:p.flightNo,flightDate:p.flightDate,status:p.status,arrivalIsActual:false};
          const published=await trackFlightScheduleFast({
            flightNo:p.flightNo,date:p.flightDate,origin:input.origin,destination:input.destination
          }).catch(()=>null);
          let eta=acceptAirIndiaDatedEta(input,published);
          if(!eta)eta=await flightInfoAirIndiaEta(input);
          if(!eta){
            const other=await trackFlightArrivalEstimate({
              flightNo:p.flightNo,date:p.flightDate,destination:input.destination
            }).catch(()=>null);
            eta=acceptAirIndiaDatedEta(input,other);
          }
          if(eta){
            p={...p,arrivalDate:eta.arrivalDate,arrivalTime:eta.arrivalTime,
              arrivalEstimate:true,arrivalIsActual:false,arrivalTimeZone:'IST',
              arrivalTimeSource:eta.arrivalTimeSource,scheduledArrivalDate:eta.arrivalDate,
              scheduledArrivalTime:eta.arrivalTime};
          }
        }
        updated.push(p);
      }
      parts.partShipments=updated;
      const scheduled=updated.filter(p=>p.arrivalIsActual!==true&&p.arrivalEstimate===true&&p.arrivalDate&&p.arrivalTime);
      const preferred=scheduled.filter(p=>['SCHEDULED','MANIFESTED'].includes(p.status))
        .sort((a,b)=>String(a.arrivalDate+' '+a.arrivalTime).localeCompare(String(b.arrivalDate+' '+b.arrivalTime))).at(-1)
        ||scheduled.sort((a,b)=>String(a.arrivalDate+' '+a.arrivalTime).localeCompare(String(b.arrivalDate+' '+b.arrivalTime))).at(-1);
      if(preferred&&parts.arrivalIsActual!==true){
        const one=preferred;
        Object.assign(parts,{arrivalDate:one.arrivalDate,arrivalTime:one.arrivalTime,
          scheduledArrivalDate:one.arrivalDate,scheduledArrivalTime:one.arrivalTime,
          arrivalIsActual:false,arrivalEstimate:true,arrivalVerifiedAbsent:false,
          arrivalTimeZone:'IST',arrivalTimeSource:one.arrivalTimeSource});
      }
      // The 6-piece OFFLOAD is a separate part, not a reason to remove the
      // other 35-piece flight ETA or to set offload verification pending.
      parts.offloadReconciliationPending=false;
      shipment=guardFinalDestinationArrival(parts);
    }
  }

  const verifiedStatus=shipment.status&&shipment.status!=='TRACKING';
  const directScreenshot=Boolean(directResult?.screenshotCaptured);
  const directOcr=Boolean(directResult?.screenshotOcrUsed);
  const screenshotCaptured=Boolean(browserResult?.screenshotBase64)||directScreenshot;
  const screenshotVerified=Boolean(browserResult?.screenshotBase64)||Boolean(directResult?.screenshotVerified);
  const screenshotOcrUsed=Boolean(ocrResult?.ok)||directOcr;
  // Never return or persist a fabricated/cached KLM tracking success.
  const hasUseful=ethiopianFastPath
    ?Boolean(direct&&direct.ethiopianLiveVerifiedAt&&concrete(direct))
    :flydubaiFastPath
    ?Boolean(direct&&direct.flydubaiLiveVerifiedAt&&concrete(direct))
    :klmFastPath
    ? Boolean(direct&&direct.klmLiveVerifiedAt&&concrete(direct)&&(!mawb.startsWith('057-')||direct.mawb===mawb))
    : turkishFastPath
      ? concrete(shipment)
      : (concrete(shipment)||(verifiedStatus&&(ocr?.statusEvidence==='strong'||statusRank(shipment.status)>=5||directOcr||directScreenshot||Boolean(browser)||Boolean(direct))));
  if(hasUseful){
    let serverSaved=false;
    if(mawb.startsWith('176-')){
      try{
        const save=await persistEmiratesLiveResult(mawb,shipment,
          directResult?.ok===true&&directResult?.debug?.awbMatched===true);
        serverSaved=save.saved===true;
        if(!serverSaved)console.warn('emirates_live_save_skipped',mawb,save.reason||'UNKNOWN');
      }catch(e){console.error('emirates_live_save_error',mawb,e?.message||String(e));}
    }else if(saudiaFastPath&&String(shipment.source||'').includes('SAL complete shipment chronology')&&Array.isArray(shipment.partShipments)&&shipment.partShipments.length>=2&&Number(shipment.totalPieces||0)>0&&shipment.partShipments.reduce((n,p)=>n+Number(p.pieces||0),0)===Number(shipment.totalPieces||0)&&Math.abs(shipment.partShipments.reduce((n,p)=>n+Number(p.weight||0),0)-Number(shipment.totalWeight||0))<1){
      // The verified SAL Parts/Events chronology is authoritative. Save it
      // immediately to the shared record; do not depend on a browser login or
      // manual refresh that can leave two stale 8-piece flight-history rows.
      try{serverSaved=(await persistAirIndiaVirginResult(mawb,shipment)).saved===true;}
      catch(e){console.warn('saudia_verified_split_db_save_failed',mawb,e?.message||String(e));}
    }else if((saudiaFastPath&&String(shipment.source||'').includes('SAL complete shipment chronology'))||airIndiaFastPath||qatarFastPath||cathayFastPath||malaysiaFastPath||turkishFastPath||indigoFastPath||klmFastPath||ethiopianFastPath||virginFastPath||vietnamFastPath||kuwaitFastPath||mawb.startsWith('607-')||gulfAirFastPath||flydubaiFastPath||mawb.startsWith('910-')){
      try{serverSaved=(await persistAirIndiaVirginResult(mawb,shipment)).saved===true;}
      catch(e){console.log('mobile_tracking_save_error',mawb,e?.message||String(e));}
    }
    console.log('mawb_tracking_result',mawb,'OK','SCREENSHOT_VERIFIED',shipment.status,'shot',screenshotCaptured,'ocr',screenshotOcrUsed,'bookingDate',shipment.bookingDate||'','arrival',shipment.arrivalDate||'',shipment.arrivalTime||'','parts',Array.isArray(shipment.partShipments)?shipment.partShipments.length:0,'serverSaved',serverSaved);
    const provider=mawb.startsWith('072-')?(shipment.source||'Gulf Air AWB tracking'):mawb.startsWith('141-')?'flydubai Cargo official Accelya Tracking Details':mawb.startsWith('071-')?'Ethiopian Cargo official Track Your Shipment':mawb.startsWith('057-')?'Air France Cargo AFKLM official Track & Trace':mawb.startsWith('074-')?'KLM Cargo AFKLM official Track & Trace':mawb.startsWith('065-')?'Saudia Cargo deep direct track-shipment':mawb.startsWith('098-')?'Air India Cargo Portal':mawb.startsWith('125-')?'British Airways / IAG Cargo official Track & Trace':mawb.startsWith('157-')?'Qatar Cargo dedicated official browser':mawb.startsWith('160-')?'Cathay Cargo Terminal official tracking':mawb.startsWith('176-')?'Emirates eSkyCargo live page':mawb.startsWith('217-')?'THAI Cargo CHORUS public tracking':mawb.startsWith('229-')?'Kuwait Airways Cargo official tracking':mawb.startsWith('232-')?'Malaysia Airlines MASkargo official tracking':mawb.startsWith('235-')?'Turkish Cargo official tracking':mawb.startsWith('312-')?'IndiGo CarGo SmartKargo official form':mawb.startsWith('514-')?'Air Arabia Cargo details-screen screenshot':mawb.startsWith('910-')?'Oman Air Cargo dedicated official tracker':mawb.startsWith('738-')?'Vietnam Airlines CHAMP Track & Trace':mawb.startsWith('932-')?'Virgin Atlantic Cargo Track Cargo':etihadFastPath?'Etihad Cargo official shipment history':'Official page + screenshot verified';
    return Response.json({ok:true,version:VERSION,provider,shipment,serverSaved,screenshotCaptured,screenshotVerified,screenshotOcrUsed,verification:{officialPage:browserResult?.officialTracker||direct?.officialTracker||airline.url||'',browserStage:browserResult?.debug?.stage||directResult?.debug?.stage||'',browserClicked:browserResult?.debug?.attempts?.[0]?.clicked||browserResult?.debug?.setup?.mode||browserResult?.debug?.clicked||directResult?.debug?.nextClicked||'',ocrStatusEvidence:ocr?.statusEvidence||'',ocrSnippet:ocr?.screenshotSnippet||'',bookingDateSource:shipment.bookingDateSource||'',emiratesShipmentId:mawb.startsWith('176-')?(directResult?.debug?.shipmentId||''):'',cathayFlightScreenshot:false,airArabiaNextClicked:mawb.startsWith('514-')?(directResult?.debug?.nextClicked||''):''},debug:{api:apiResult?.debug||null,direct:directResult?.debug||null,browser:browserResult?.debug||null,ocr:ocrResult?.debug||null}});
  }

  const apiConfigured=Boolean(process.env.TRACKINGMORE_API_KEY);
  const klmCargoApiConfigured=Boolean(process.env.AFKLM_CARGO_API_TOKEN||process.env.AFKLM_CARGO_API_KEY||
    (process.env.AFKLM_CARGO_CLIENT_ID&&process.env.AFKLM_CARGO_CLIENT_SECRET));
  const trackingError=directResult?.reason||browserResult?.reason||ocrResult?.reason||apiResult?.reason||'NO VERIFIED SHIPMENT DATA';
  console.log('mawb_tracking_result',mawb,'FAIL',trackingError);
  return Response.json({ok:false,version:VERSION,mawb,airline,trackingError,apiError:apiResult?.reason||'',directAdapterError:directResult?.reason||'',browserError:browserResult?.reason||'',screenshotOcrError:ocrResult?.reason||'',apiConfigured,requiredSecret:gulfAirFastPath?null:klmFastPath?(klmCargoApiConfigured?null:'Approved AFKLM Cargo Tracking API credentials'):apiConfigured?null:'TRACKINGMORE_API_KEY',officialTracker:directResult?.officialTracker||browserResult?.officialTracker||airline.url||null,manualHint:directResult?.manualHint||(gulfAirFastPath?'Gulf Air ParcelsApp / CHAMP did not return verified cargo details. Open tracking manually; previous saved fields are unchanged.':null),screenshotCaptured,screenshotVerified,debug:{direct:directResult?.debug||null,browser:browserResult?.debug||null,ocr:ocrResult?.debug||null}},{status:503});
}

export async function POST(request){
  let body={};try{body=await request.json()}catch{return Response.json({ok:false,error:'Invalid request body.'},{status:400})}
  const mawb=normalizeMawb(body?.mawb);if(!mawb)return Response.json({ok:false,error:'Enter a valid 11-digit MAWB.'},{status:400});
  if(await privateTrackingBlocked(request,mawb))return Response.json({ok:false,error:'Admin authorization required for this private master.'},{status:403});
  // CX scheduled refresh can skip the blocked web browser while retaining
  // the existing AWB-matched terminal + flight-status pipeline.
  return handle(mawb,{...(body?.currentShipment||{}),
    cxFastRefresh:mawb.startsWith('160-')&&body?.cxFastRefresh===true});
}

export async function GET(request){
  const q=new URL(request.url).searchParams.get('mawb');
  if(!q)return Response.json({ok:true,version:VERSION,mode:'Every MAWB → official airline page → automatic extraction → shared tracker save',apiProvider:'TrackingMore Air Cargo',apiConfigured:Boolean(process.env.TRACKINGMORE_API_KEY),dedicatedAdapters:['141 flydubai Mercator SkyChain','020 Lufthansa','074 KLM AFKLM Track & Trace','057 Air France AFKLM Track & Trace','065 Saudia deep direct track-shipment','098 Air India Cargo Portal','125 British Airways / IAG Cargo','157 Qatar dedicated official browser','160 Cathay fast terminal','176 Emirates eSkyCargo live page','217 THAI Cargo CHORUS public tracking','229 Kuwait Airways Cargo details table','072 Gulf Air CHAMP AWB tracking','232 Malaysia Airlines MASkargo','235 Turkish Cargo official tracking','312 IndiGo SmartKargo form','807 AirAsia Cargo SmartKargo','900 Thai AirAsia Cargo SmartKargo','514 Air Arabia Cargo details-screen screenshot','738 Vietnam Airlines CHAMP Track & Trace','910 Oman Air Cargo dedicated official tracker','932 Virgin Atlantic Track Cargo'],automaticBrowserCapture:true,automaticScreenshotVerification:true,screenshotOcrFallback:true,bookingDateOcr:true,bookingDateEventBackfill:true,carrierCount:CONFIGURED_PREFIXES.length,configuredPrefixes:CONFIGURED_PREFIXES});
  const mawb=normalizeMawb(q);if(!mawb)return Response.json({ok:false,error:'Enter a valid 11-digit MAWB.'},{status:400});
  if(await privateTrackingBlocked(request,mawb))return Response.json({ok:false,error:'Admin authorization required for this private master.'},{status:403});
  return handle(mawb,{cxFastRefresh:mawb.startsWith('160-')&&
    new URL(request.url).searchParams.get('cxFast')==='true'});
}
