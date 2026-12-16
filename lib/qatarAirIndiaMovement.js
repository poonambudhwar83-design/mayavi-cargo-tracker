import { importIstMoment, importMailSixHoursBefore } from './importEtaTimeline.js';

const final = row => row.status==='DELIVERED'||row.status==='ARRIVED'||
  (row.arrivalIsActual===true&&row.status!=='PART ARRIVED');
const moving = row => row.departureIsActual===true||
  ['DEPARTED','IN TRANSIT','PART DEPARTED','PART ARRIVED'].includes(row.status);

// Check both the response and the latest database snapshot. Do not turn
// an incomplete refresh into a successful lookup of a cached shipment.
export function validMovement(live,stored={}){
  if(stored.status==='DELIVERED'&&live.status!=='DELIVERED')return false;
  if(final(stored)&&!final(live))return false;
  if(stored.status==='PART ARRIVED'&&!final(live)&&live.status!=='PART ARRIVED')return false;
  if(moving(stored)&&!moving(live)&&!final(live)&&!live.offloadEvidence)return false;
  if(final(live)&&live.arrivalIsActual!==true)return false;
  // Master fields on a split can describe different legs.
  if(live.partShipments?.length>1)return live.partShipments.every(part=>validMovement(part));
  const source=stored.departureIsActual&&!live.departureIsActual?stored:live;
  const dep=importIstMoment(source.departureDate,source.departureTime)??
    (stored.departureIsActual?importIstMoment(stored.departureDate,stored.departureTime):null);
  const arr=importIstMoment(live.arrivalDate,live.arrivalTime);
  return dep===null||arr===null||arr>dep;
}

// movementPatch drops empty strings. Explicitly clear obsolete clocks when
// the carrier confirms absence or publishes a receipt without a timestamp.
export function withMovementTimes(patch,live,stored={}){
  const out={...patch};
  if(!live.departureIsActual&&stored.departureIsActual&&!live.offloadEvidence){
    for(const key of ['departureDate','departureTime','departureTimeZone','departureTimeSource','departureIsActual','departureEvidence','departureFlightNo','departureOrigin','handoverTime']){
      if(stored[key]!=null)out[key]=stored[key];
    }
  }
  if(live.arrivalIsActual&&!live.arrivalTime&&stored.arrivalIsActual&&stored.arrivalTime){
    for(const key of ['arrivalDate','arrivalTime','arrivalTimeZone','arrivalTimeSource','arrivalEvidence'])out[key]=stored[key];
  }else if(live.arrivalVerifiedAbsent||live.arrivalIsActual&&!live.arrivalTime){
    Object.assign(out,{arrivalDate:'',arrivalTime:'',scheduledArrivalDate:'',scheduledArrivalTime:'',arrivalEstimate:false});
  }
  if(!String(stored.shipmentType||live.shipmentType||'').includes('EXPORT')){
    out.mailTime=importMailSixHoursBefore(out.arrivalDate,out.arrivalTime);
  }
  return out;
}
