import { normalizeMawb } from './airlines.js';
import { trackKlm } from './klm.js';

// AF and KL share the carrier's official Track & Trace service, but AWB
// prefix (not operating flight code) identifies the issuing airline.
export async function trackAirFrance(input) {
  const mawb=normalizeMawb(input);
  if(!mawb||!mawb.startsWith('057-')) return {ok:false,reason:'INVALID AIR FRANCE 057 MAWB'};
  const result=await trackKlm(mawb);
  if(!result?.ok) return {...result,reason:String(result?.reason||'Official AFKLM cargo details unavailable').replace(/\bKLM\b/g,'Air France/KLM')};
  if(result.shipment?.mawb!==mawb||!result.shipment?.klmLiveVerifiedAt)
    return {ok:false,reason:'AIR FRANCE AWB NOT LIVE VERIFIED',officialTracker:result.officialTracker};
  const shipment={...result.shipment,carrierCode:'AF',airlineName:'Air France Cargo',
    airFranceLiveVerifiedAt:result.shipment.klmLiveVerifiedAt};
  for(const key of ['source','weightSource','arrivalTimeSource','departureTimeSource','bookingDateSource']){
    if(typeof shipment[key]==='string') shipment[key]=shipment[key].replace(/\bKLM\b/g,'AFKLM');
  }
  return {...result,shipment,adapter:'Air France Cargo official AFKLM Track & Trace'};
}
