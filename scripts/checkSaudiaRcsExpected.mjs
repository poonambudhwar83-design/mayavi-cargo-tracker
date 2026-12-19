import assert from 'node:assert/strict';
import { enforceSaudiaArrivalEvidence } from '../lib/saudiaTransitGuard.js';
import { normalizeSalFlightDate } from '../lib/saudiaFlightDate.js';
import { trackSaudiaDirect } from '../lib/saudiaDirect.js';
import { trackSaudiaViaSal } from '../lib/saudiaSalPublic.js';
import { saudiaRcsProvisionalMailTime } from '../lib/saudiaProvisionalMail.js';
import { lastVerifiedSaudiaSchedule } from '../lib/saudiaPublishedSchedule.js';

const isoAfterDays=days=>new Date(Date.now()+330*60000+days*86400000).toISOString().slice(0,10);
const future=isoAfterDays(1);
const base={mawb:'065-18432864',origin:'JED',destination:'DEL',
  sourceStatus:'RCS',flightNo:'SV756',flightDate:future,flightDestination:'DEL',
  totalPieces:39,totalWeight:830,status:'BOOKED',
  arrivalDate:'',arrivalTime:'',arrivalIsActual:false};
const [year,month,day]=future.split('-');
const salMonth=['','Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][Number(month)];
const salRaw=Number(month)+'/'+Number(day)+'/'+year+' 12:00:00 AM';
assert.equal(normalizeSalFlightDate(salRaw),future);
assert.equal(normalizeSalFlightDate('02NOV26'),'2026-11-02');
assert.equal(normalizeSalFlightDate('2026-11-02'),'2026-11-02');
assert.equal(normalizeSalFlightDate('02/30/2026 12:00:00 AM'),'');
assert.equal(lastVerifiedSaudiaSchedule({flightNo:'SV756',flightDate:'2026-11-02',origin:'JED',destination:'DEL'}).arrivalTime,'09:45');
assert.equal(lastVerifiedSaudiaSchedule({flightNo:'SV756',flightDate:'2026-11-03',origin:'JED',destination:'DEL'}),null);
const salEvent={Status:'RCS',Airport:'JED',Flight_Dest:'DEL',Flight_Number:'756',
  Flight_Date:salRaw,DateTime_LT:'11/1/2026 4:46:00 PM',Pieces:39,Weight:830};
let flightStatsCard='DEL flight arrival times Scheduled 09:45 IST';
let flighteraAvailable=true;
const originalFetch=globalThis.fetch;
try{
  globalThis.fetch=async url=>{
    if(String(url).startsWith('https://sal.sa/TrackShipment/TrackingApi'))
      return new Response(JSON.stringify({success:true,message:JSON.stringify({
        Awb:base.mawb,Origin:'JED',Destination:'DEL',TotalPieces:39,TotalWeight:830,
        Parts:[{Events:[salEvent]}]})}),{status:200});
    if(String(url).startsWith('https://www.flightstats.com/v2/flight-tracker/SV/756'))
      return new Response(flightStatsCard,{status:200});
    if(String(url).startsWith('https://useast.flightera.net/en/flight_details/Saudi%2BArabian%2BAirlines/SV756/OEJN/'))
      return new Response(flighteraAvailable?`Saudi Arabian Airlines SV756 JED DEL ${day}. ${salMonth} ${year} DEPARTURE ${day} ${salMonth} 02:15 UTC+03 ARRIVAL ${day} ${salMonth} 09:45 IST 04:15 UTC`:'Unavailable',{status:flighteraAvailable?200:503});
    return new Response('unavailable',{status:404});
  };
  const publicLive=await trackSaudiaViaSal(base.mawb);
  assert.equal(publicLive.shipment?.arrivalTime,'09:45','Existing Saudia flight source schedule');
  const live=await trackSaudiaDirect(base.mawb);

  assert.equal(live.ok,true);
  assert.equal(live.shipment.flightNo,'SV756');
  assert.equal(live.shipment.flightDate,future,'SAL full chronology must normalize Flight_Date');
  assert.equal(live.shipment.saudiaRcsScheduledTime,'09:45','Published dated flight schedule retained separately');
  assert.equal(live.shipment.saudiaRcsScheduledDate,future);
  const projected=enforceSaudiaArrivalEvidence(live.shipment);
  assert.equal(projected.arrivalDate,future,'SAL raw Flight_Date must appear as expected');
  assert.equal(projected.arrivalTime,'');
  assert.equal(projected.saudiaRcsScheduledTime,'09:45');
  assert.equal(projected.mailTime,''); // Real cargo mail deadline is still unconfirmed.
  assert.equal(saudiaRcsProvisionalMailTime(projected),
    new Date(Date.parse(future+'T09:45:00Z')-6*3600000).toISOString().slice(0,16).replace('T',' '));
  assert.equal(saudiaRcsProvisionalMailTime({...projected,flightDate:isoAfterDays(2)}),'');
  assert.equal(saudiaRcsProvisionalMailTime({...projected,sourceStatus:'DEP'}),'');
  assert.equal(saudiaRcsProvisionalMailTime({...projected,flightDestination:'RUH'}),'');
  assert.equal(saudiaRcsProvisionalMailTime({...projected,_saudiaPendingVirtual:true}),'');
  assert.equal(saudiaRcsProvisionalMailTime({...projected,disAfterFow:true}),'');
  assert.equal(saudiaRcsProvisionalMailTime({...projected,saudiaRcsTimeSource:'manual'}),'');
  assert.equal(projected.arrivalIsActual,false);
  assert.equal(projected.status,'EXPECTED');
  flightStatsCard='DEL flight arrival times Estimated 10:10 Scheduled 09:45 IST';
  const revised=await trackSaudiaDirect(base.mawb);
  assert.equal(revised.shipment.saudiaRcsScheduledTime,'10:10',
    'FlightStats dated flight estimate must supersede old scheduled clock');
  assert.equal(revised.shipment.saudiaRcsTimeSource,'FlightStats estimated arrival');
  const revision=enforceSaudiaArrivalEvidence(revised.shipment);
  assert.equal(revision.saudiaRcsScheduledTime,'10:10');
  assert.equal(saudiaRcsProvisionalMailTime(revision),
    new Date(Date.parse(future+'T10:10:00Z')-6*3600000).toISOString().slice(0,16).replace('T',' '));
  assert.equal(revision.arrivalTime,'');
  assert.equal(revision.arrivalIsActual,false);
  flightStatsCard='FLIGHT INFO UNAVAILABLE';
  const backup=await trackSaudiaDirect(base.mawb);
  assert.equal(backup.shipment.saudiaRcsScheduledTime,'09:45',
    'Second dated flight timetable must recover RCS clock when FlightStats is blank');
  assert.equal(backup.shipment.saudiaRcsTimeSource,'Flightera scheduled arrival');
  const backupRcs=enforceSaudiaArrivalEvidence(backup.shipment);
  assert.equal(saudiaRcsProvisionalMailTime(backupRcs),
    new Date(Date.parse(future+'T09:45:00Z')-6*3600000).toISOString().slice(0,16).replace('T',' '));
  assert.equal(backupRcs.arrivalTime,'');
  assert.equal(backupRcs.arrivalIsActual,false);
  flighteraAvailable=false;
  const saved=await trackSaudiaDirect(base.mawb);
  if(future==='2026-11-02'){
    assert.equal(saved.shipment.saudiaRcsScheduledTime,'09:45');
    assert.equal(saved.shipment.saudiaRcsTimeSource,'Last-verified FlightStats published schedule');
    assert.equal(saudiaRcsProvisionalMailTime(enforceSaudiaArrivalEvidence(saved.shipment)),'2026-11-02 03:45');
  }else{
    assert.equal(saved.shipment.saudiaRcsScheduledTime,'',
      'Old flight schedule snapshot cannot be used on another date');
  }
  // SAL's optional SIM information event must not suppress the flight schedule
  // already assigned under the RCS chronology.
  salEvent.Status='SIM';
  const sim=await trackSaudiaViaSal(base.mawb);
  if(future==='2026-11-02'){
    assert.equal(sim.shipment.arrivalTime,'09:45',
      'SIM header must still permit a dated published scheduled flight clock');
  }
  salEvent.Status='RCS';
}finally{globalThis.fetch=originalFetch;}
const testScheduled=saudiaRcsProvisionalMailTime({...base,flightDate:'2026-11-02',arrivalDate:'2026-11-02',
  saudiaArrivalStage:'PLANNED',saudiaRcsScheduledDate:'2026-11-02',
  saudiaRcsScheduledTime:'09:45',saudiaRcsTimeSource:'FlightStats scheduled arrival'});
assert.equal(testScheduled,'2026-11-02 03:45','SV756 scheduled Mail Time (-6h) must show 03:45 IST');
const rcs=enforceSaudiaArrivalEvidence({...base,flightDate:salRaw});
assert.equal(rcs.status,'EXPECTED');
assert.equal(rcs.arrivalDate,future);
assert.equal(rcs.flightDate,future);
assert.equal(rcs.scheduledArrivalDate,future);
assert.equal(rcs.arrivalTime,'');
assert.equal(rcs.arrivalEstimate,true);
assert.equal(rcs.arrivalIsActual,false);
assert.equal(rcs.saudiaArrivalStage,'PLANNED');
assert.equal(rcs.finalArrivalPending,true);
assert.equal(rcs.mailTime,'');
assert.equal(enforceSaudiaArrivalEvidence({...base,flightDate:isoAfterDays(-2)}).arrivalDate,'');
assert.equal(enforceSaudiaArrivalEvidence({...base,flightNo:''}).arrivalDate,'');
assert.equal(enforceSaudiaArrivalEvidence({...base,flightDestination:'RUH'}).arrivalDate,'');
assert.equal(enforceSaudiaArrivalEvidence({...base,disAfterFow:true}).arrivalDate,'');
assert.equal(enforceSaudiaArrivalEvidence({...base,
  saudiaRcsScheduledTime:'09:45',saudiaRcsScheduledDate:isoAfterDays(-2)}).saudiaRcsScheduledTime,'');
assert.equal(enforceSaudiaArrivalEvidence({...base,sourceStatus:'DEP',
  saudiaRcsScheduledTime:'09:45',saudiaRcsScheduledDate:future}).saudiaRcsScheduledTime,'');
const moving=enforceSaudiaArrivalEvidence({...base,sourceStatus:'FOW',status:'IN TRANSIT',
  arrivalDate:future,arrivalTime:'15:30'});
assert.equal(moving.status,'IN TRANSIT');
assert.equal(moving.arrivalTime,'15:30');
assert.equal(moving.saudiaArrivalStage,'ESTIMATED');
const arrived=enforceSaudiaArrivalEvidence({...base,sourceStatus:'ARR',
  airport:'DEL',status:'ARRIVED',arrivalDate:future,arrivalTime:'16:00',
  arrivalIsActual:true});
assert.equal(arrived.arrivalIsActual,true);
assert.equal(arrived.status,'ARRIVED');
console.log('Saudia RCS assigned future flight date shown EXPECTED without cargo ARR or fake ETA');
