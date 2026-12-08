const FLIGHT_FIELDS=[
  'flightNo','flightDate','finalFlightNo','finalFlightDate','flightSchedule',
  'finalDepartureOrigin','finalDepartureDestination','finalDepartureIsActual',
  'finalDepartureDate','finalDepartureTime','finalDepartureTimeZone','airFranceFinalLegVerified',
  'departureDate','departureTime','departureOrigin','departureDestination',
  'departureFlightNo','departureIsActual','departureTimeZone','departureTimeSource',
  'scheduledArrivalDate','scheduledArrivalTime','scheduledArrivalTimeZone','scheduledArrivalTimeSource'
];
const ARRIVAL_FIELDS=[
  'arrivalDate','arrivalTime','arrivalTimeZone','arrivalTimeSource','arrivalIsActual',
  'arrivalEstimate','arrivalVerifiedAbsent','actualArrival','eta'
];
const flightDate=shipment=>shipment.finalFlightDate||shipment.flightDate||'';
const confirmedFinalDeparture=shipment=>shipment.finalDepartureIsActual===true||
  (shipment.departureIsActual===true&&Boolean(shipment.departureOrigin)&&
    shipment.departureOrigin===(shipment.finalDepartureOrigin||
      String(shipment.via||'').split(/\s*\/\s*/).filter(Boolean).at(-1)||shipment.origin));

export function preserveAirFranceFlightDate(saved,live){
  if(!saved.airFranceLiveVerifiedAt||!live.airFranceLiveVerifiedAt||
    !saved.destination||(live.destination&&saved.destination!==live.destination))return live;

  const savedDate=flightDate(saved);
  const liveDate=flightDate(live);
  const savedConfirmed=saved.arrivalIsActual===true||confirmedFinalDeparture(saved);
  const finalDepartureDate=live.finalDepartureDate||live.departureDate||'';
  const newFinalDeparture=confirmedFinalDeparture(live)&&finalDepartureDate>=liveDate;
  const rolledForward=savedConfirmed&&savedDate&&liveDate>savedDate&&!newFinalDeparture;
  const lostActualArrival=saved.arrivalIsActual===true&&live.arrivalIsActual!==true;
  if(!rolledForward&&!lostActualArrival)return live;

  const result={...live};
  if(rolledForward){
    for(const key of FLIGHT_FIELDS){
      if(Object.hasOwn(saved,key))result[key]=saved[key];
      else delete result[key];
    }
  }
  if(lostActualArrival||(rolledForward&&live.arrivalIsActual!==true)){
    for(const key of ARRIVAL_FIELDS){
      if(Object.hasOwn(saved,key))result[key]=saved[key];
      else delete result[key];
    }
    if(saved.status)result.status=saved.status;
  }
  return result;
}
