// CX only: continue checking active shipments after their first successful
// ARRIVED status. New bookings and incomplete movement details retry on every
// scheduled 5-minute cycle. Resolved arrivals use a gentler cadence.
const ms=v=>{const n=Date.parse(v||'');return Number.isFinite(n)?n:0;};
export const CX_OPEN_RETRY_MS=4*60*1000;
export const CX_ACTIVE_ARRIVED_RETRY_MS=5*60*1000;
// A fast terminal retry remains cheap; full booking lookup is throttled separately by the cron.
export const CX_FAILED_RETRY_MS=4*60*1000;
export const CX_BOOKING_PROBE_MS=30*60*1000;
export function cathayBookingProbeDue(data={},now=Date.now()){
  return (!data.flightNo||!data.arrivalDate||!data.arrivalTime)&&now-ms(data.cxBookingProbeAt)>=CX_BOOKING_PROBE_MS;
}
export const CX_RECENT_CLEARED_RETRY_MS=4*60*60*1000;
export function cathayRefreshDecision(data={},scope='SKIP',now=Date.now(),savedCheckedAt=''){
  const lastChecked=Math.max(ms(data.lastChecked),ms(savedCheckedAt),
    ms(data.cxAutoAttemptAt),ms(data.backendCronAttemptAt),ms(data.enteredAt));
  const missing=!data.flightNo||!data.arrivalDate||!data.arrivalTime;
  // A newly entered AWB with no flight/ETA should not be considered already
  // tracked merely because data.lastChecked was initialised on row creation.
  const noMovementYet=missing&&!data.flightNo&&!data.arrivalDate&&!data.arrivalTime;
  const status=String(data.status||'').toUpperCase();
  const unresolved=missing||data.arrivalIsActual!==true||
    !['ARRIVED','DELIVERED'].includes(status);
  const failed=unresolved&&Boolean(
    String(data.cxAutoLastError||data.backendCronError||data.trackingError||'').trim());
  const gap=failed?CX_FAILED_RETRY_MS:unresolved?CX_OPEN_RETRY_MS:
    scope==='ACTIVE'?CX_ACTIVE_ARRIVED_RETRY_MS:CX_RECENT_CLEARED_RETRY_MS;
  // First-ever booking lookup remains immediate; after a real failure respect
  // the per-master cooldown. A healthy CX shipment retains its usual cadence.
  return{missing,unresolved,failed,checkedAt:lastChecked,
    due:scope!=='SKIP'&&((noMovementYet&&!failed)||now-lastChecked>=gap),gap};
}
