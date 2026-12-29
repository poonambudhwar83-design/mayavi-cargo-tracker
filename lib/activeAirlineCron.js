import { atlasMovement } from './atlasMovement.js';
import { refreshScope } from './autoRefreshScope.js';
import { preserveAirFranceFlightDate } from './airFranceFlightDate.js';

// The shared dashboard already reads the database each minute. This helper
// selects carrier checks for the independent SERVER job, not the UI poll.
export const BATCH_SIZE=6;
export const MIN_CHECK_GAP_MS=20*60*1000;
const digits=value=>String(value||'').replace(/\D/g,'');
const dateMs=value=>{const t=Date.parse(value||'');return Number.isFinite(t)?t:0;};
const changedAt=row=>Math.max(
  dateMs(row.data?.backendCronAttemptAt),
  dateMs(row.data?.lastChecked),
  dateMs(row.tracking_checked_at)
);

export function activeAirlineCandidates(rows=[],now=new Date(),limit=BATCH_SIZE){
  const time=now instanceof Date?now.getTime():Number(now);
  if(!Number.isFinite(time))return[];
  // Backfill at most one archived FZ master per batch. Once a complete
  // destination ARR has been verified, leave the historical record alone.
  const backfill=rows.filter(row=>{
    const d=row.data||{};
    return /^141\d{8}$/.test(digits(row.awb||d.mawb))&&refreshScope(d,new Date(time))==='SKIP'
      &&!(d.flydubaiEvidence?.structuredArr&&d.arrivalIsActual&&d.arrivalTime&&d.arrivalDate&&Number(d.weight)>0)
      &&time-changedAt(row)>=24*60*60*1000;
  }).sort((a,b)=>changedAt(a)-changedAt(b))[0];
  return rows.filter(row=>{
    if(row===backfill)return true;
    const awb=digits(row.awb||row.data?.mawb);
    // Gulf Air is paused; CX has its own dedicated carrier scheduler.
    // Never trigger a second browser lookup from the generic airline cron.
    if(!/^\d{11}$/.test(awb)||awb.startsWith('072')||awb.startsWith('160'))return false;
    const scope=refreshScope(row.data||{},new Date(time));
    // Recently cleared EK masters may still receive final cargo events.
    if(scope!=='ACTIVE'&&!(scope==='CLEARED_RECENT'&&(awb.startsWith('176')||awb.startsWith('141')||String(row.data?.shipmentType||'').toUpperCase()==='EXPORT')))return false;
    return time-changedAt(row)>=MIN_CHECK_GAP_MS;
  }).sort((a,b)=>changedAt(a)-changedAt(b)
    ||String(a.awb).localeCompare(String(b.awb)))
    .slice(0,Math.max(0,Math.min(BATCH_SIZE,Number(limit)||0)));
}

// Only airline-owned movement fields are allowed into a fallback DB patch.
// Operator fields (client, Mail, Customs, remarks, rates, received amounts,
// branch data, profit etc.) must never be overwritten by a cron read.
const MOVEMENT_FIELDS=[
  'airlineName','carrierCode','origin','destination','via','transitAirport',
  'currentLocation','airport','flightNo','flightDate','departureFlightNo',
  'departureOrigin','departureDestination','departureDate','departureTime',
  'departureIsActual','departureTimeZone','departureTimeSource',
  'scheduledDeparture','scheduledDepartureDate','scheduledDepartureTime',
  'arrivalDate','arrivalTime','arrivalIsActual','arrivalEstimate',
  'arrivalTimeZone','arrivalTimeSource','arrivalVerifiedAbsent',
  'scheduledArrivalDate','scheduledArrivalTime','scheduledArrivalTimeZone',
  'scheduledArrivalTimeSource','status','sourceStatus','statusSource',
  'pieces','bags','weight','masterPieces','masterWeight','totalPieces',
  'totalWeight','arrivedPieces','arrivedWeight','remainingPieces',
  'remainingWeight','departedPieces','departedWeight','offloadedPieces',
  'offloadedWeight','nextFlightNo','nextFlightDate','nextPieces','nextWeight',
  'flightSchedule','historyEvents','bookingDate','bookingTime',
  'bookingDateSource','bookingTimeSource','officialTracker',
  'trackingViewFlightNo','trackingViewFlightDate','airIndiaActivityStatus',
  'airIndiaTrackingViewVerifiedAt','flightTrackingSource',
  'flightTrackingCheckedAt','statusUpdatedAt','isPartLoad','partLoad',
  'airIndiaPartReconciled','partShipments'
];
export function safeAirlineMovementPatch(stored={},live={}){
  const raw=String(live.status||'').trim().toUpperCase();
  const patch={};
  if(digits(live.mawb).startsWith('369')){
    const key=digits(stored.mawb||stored.awb);
    if(!raw||key.length!==11||key!==digits(live.mawb))return null;
    const movement=raw==='TRACKING'?{}:atlasMovement(stored,live);
    // Use verified master fields, never individual flight legs or event totals.
    const empty=field=>!String(stored[field]??'').trim();
    for(const field of ['origin','destination']){
      const airport=String(live[field]??'').trim().toUpperCase();
      if(empty(field)&&/^[A-Z]{3}$/.test(airport))movement[field]=airport;
    }
    const count=String(live.pieces??live.bags??'').trim();
    if(/^[1-9]\d*$/.test(count)&&Number.isSafeInteger(Number(count))&&
      ['bags','pieces','masterPieces','totalPieces'].every(k=>empty(k)||Number(stored[k])===Number(count))){
      if(empty('bags'))movement.bags=count;
      if(empty('pieces'))movement.pieces=count;
    }
    const kg=String(live.weight??'').trim();
    if(empty('weight')&&/^\d+(?:\.\d+)?$/.test(kg)&&Number.isFinite(Number(kg))&&Number(kg)>0&&
      ['masterWeight','totalWeight'].every(k=>empty(k)||Number(stored[k])===Number(kg)))movement.weight=kg;
    return Object.keys(movement).length?movement:null;
  }
  const isAirFrance=digits(stored.mawb||stored.awb||live.mawb||live.awb).startsWith('057');
  // Permit an official AF read that only fills missing cargo totals.
  if(!raw||(raw==='TRACKING'&&!(isAirFrance&&(Number(live.pieces)>0||Number(live.weight)>0))))return null;
  if(isAirFrance){
    const checked=Date.parse(live.airFranceLiveVerifiedAt||'');
    if(!Number.isFinite(checked)||checked<Date.parse(stored.airFranceLiveVerifiedAt||''))return null;
    live=preserveAirFranceFlightDate(stored,live);
  }
  const fields=isAirFrance&&live.airFranceLiveVerifiedAt?[...MOVEMENT_FIELDS,
    'source','airFranceLiveVerifiedAt','klmLiveVerifiedAt','airFranceOfficialSchedule','airFranceFinalLegVerified',
    'finalFlightNo','finalFlightDate','finalDepartureOrigin','finalDepartureDestination',
    'finalDepartureIsActual','finalDepartureDate','finalDepartureTime','finalDepartureTimeZone',
    'originDepartureDate','originDepartureTime','originDepartureTimeZone',
    'airFranceScheduledDepartureDate','airFranceScheduledDepartureTime','airFranceScheduledDepartureTimeZone',
    'actualArrival','actualArrivalDate','actualArrivalTime','actualArrivalTimeZone','eta']:MOVEMENT_FIELDS;
  for(const key of fields){
    if(!Object.hasOwn(live,key))continue;
    if(isAirFrance){
      if(key==='partShipments')continue;
      if(['pieces','bags','masterPieces','totalPieces','weight','masterWeight','totalWeight'].includes(key)){
        const group=/pieces|bags/i.test(key)?['pieces','bags','masterPieces']:['weight','masterWeight'];
        if(group.some(field=>String(stored[field]??'').trim()))continue;
      }
    }
    const value=live[key];
    if(value!==null&&value!==undefined&&value!=='')patch[key]=value;
  }
  // Old carrier responses may lag an already-confirmed cargo arrival. An
  // estimate cannot remove a physically verified arrived movement.
  if(stored.arrivalIsActual===true&&live.arrivalIsActual!==true){
    for(const key of ['status','arrivalDate','arrivalTime','arrivalIsActual',
      'arrivalEstimate','arrivalVerifiedAbsent','arrivalTimeSource',
      'arrivedPieces','arrivedWeight','remainingPieces','remainingWeight',
      'partShipments'])delete patch[key];
  }else if(live.arrivalVerifiedAbsent===true&&stored.arrivalIsActual!==true){
    patch.arrivalDate='';patch.arrivalTime='';
    patch.arrivalIsActual=false;patch.arrivalEstimate=false;
    patch.scheduledArrivalDate='';patch.scheduledArrivalTime='';
  }
  return patch;
}
