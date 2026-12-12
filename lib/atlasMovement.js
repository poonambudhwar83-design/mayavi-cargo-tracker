// Updates to an existing master are restricted to Atlas movement evidence.
// New master creation still uses the complete airline response.
const stages = ['TRACKING', 'BOOKED', 'ACCEPTED', 'MANIFESTED', 'IN TRANSIT', 'ARRIVED', 'DELIVERED'];

export function atlasMovement(stored, live) {
  const key = String(stored.mawb || stored.awb || '').replace(/\D/g, '');
  if (key && key !== String(live.mawb || '').replace(/\D/g, '')) return {};
  const patch = {};
  const previous = stages.indexOf(stored.status);
  const next = stages.indexOf(live.status);
  const confirmed = stored.arrivalIsActual === true || Boolean(stored.actualArrivalDate);
  if (next > 0 && next >= previous && (!confirmed || next >= stages.indexOf('ARRIVED'))) {
    patch.status = live.status;
    if (live.sourceStatus) patch.sourceStatus = live.sourceStatus;
  }
  if (confirmed && !live.actualArrivalDate) return patch;
  if (live.flightNo && (!stored.flightNo || next >= previous || live.actualArrivalDate)) {
    patch.flightNo = live.flightNo;
    if (live.flightDate) patch.flightDate = live.flightDate;
    else if (stored.flightNo && stored.flightNo !== live.flightNo) patch.flightDate = '';
  }
  if (live.scheduledArrivalDate && live.scheduledArrivalTime && !confirmed && next >= previous) {
    patch.scheduledArrivalDate = live.scheduledArrivalDate;
    patch.scheduledArrivalTime = live.scheduledArrivalTime;
    patch.scheduledArrivalTimeZone = 'IST';
  }
  if (live.actualArrivalDate || patch.scheduledArrivalDate) {
    for (const key of ['arrivalDate','arrivalTime','arrivalTimeZone','arrivalTimeSource','arrivalIsActual',
      'arrivalEstimate','actualArrivalDate','actualArrivalTime','actualArrivalTimeZone']) {
      if (Object.hasOwn(live, key)) patch[key] = live[key];
    }
  }
  return patch;
}
