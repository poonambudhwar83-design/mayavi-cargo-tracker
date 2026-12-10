import { applyKlmProgressDetails } from '../lib/klmProgress.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseKlmLiveJson } from '../lib/klmLive.js';
import { parseKlmShipmentPageText } from '../lib/klmShipmentPage.js';
import { airFranceDelayStatus, prepareAirFranceTracking, preserveAirFranceFlightDate } from '../lib/airFranceFlightDate.js';

import { parseAirFranceGuest, trackAirFranceGuest } from '../lib/airFranceTrackingOne.js';
import { safeAirlineMovementPatch } from '../lib/activeAirlineCron.js';

// Synthetic fixtures only: never stored or returned by the runtime adapter.
const af='057-12345675', kl='074-12345675';
const fixture=awb=>({awbNumber:awb,origin:'CDG',destination:'DEL',grossWeight:100,weightUnit:'KG',totalPieces:10,events:[{eventCode:'DEP',station:'CDG',eventDateTime:'2026-11-28T10:00:00Z'}]});
test('057 parses only matching AWB and keeps AF carrier identity',()=>{
  const s=parseKlmLiveJson(fixture(af),af);
  assert.equal(s.carrierCode,'AF');assert.equal(s.mawb,af);
  assert.equal(s.weight,'100');assert.equal(s.pieces,'10');
  assert.equal(s.arrivalIsActual,false);
  assert.equal(parseKlmLiveJson(fixture(kl),af),null);
});
test('074 remains KLM',()=>assert.equal(parseKlmLiveJson(fixture(kl),kl).carrierCode,'KL'));
test('057 rejects mismatched detail page',()=>{
  const page='07412345675 CDG → DEL Shipment details 10 pieces, 100 kg Flight schedule';
  assert.equal(parseKlmShipmentPageText(page,af),null);
});
test('057 public detail page maps carrier',()=>{
  const page='05712345675 CDG → DEL Shipment details 10 pieces, 100 kg Flight schedule';
  assert.equal(parseKlmShipmentPageText(page,af).carrierCode,'AF');
});

const confirmed={
  mawb:af,destination:'DEL',via:'CDG',flightNo:'AF226',flightDate:'2026-12-07',
  finalDepartureIsActual:true,finalDepartureDate:'2026-12-07',
  airFranceLiveVerifiedAt:'2026-12-07T20:00:00Z',status:'DEPARTED',
  scheduledArrivalDate:'2026-12-08',scheduledArrivalTime:'06:30',
  arrivalDate:'2026-12-08',arrivalTime:'06:30',arrivalEstimate:true
};
const tomorrow={
  ...confirmed,flightDate:'2026-12-08',finalDepartureIsActual:false,finalDepartureDate:'',
  airFranceLiveVerifiedAt:'2026-12-08T20:00:00Z',status:'IN TRANSIT',
  scheduledArrivalDate:'2026-12-09',arrivalDate:'2026-12-09'
};

test('a later daily schedule cannot move a confirmed final leg or its ETA',()=>{
  const result=preserveAirFranceFlightDate(confirmed,tomorrow);
  assert.equal(result.flightDate,'2026-12-07');
  assert.equal(result.scheduledArrivalDate,'2026-12-08');
  assert.equal(result.arrivalDate,'2026-12-08');
  assert.equal(result.status,'DEPARTED');
  assert.equal(result.airFranceLiveVerifiedAt,tomorrow.airFranceLiveVerifiedAt);
});

test('keeps a new confirmed arrival while retaining the dated final leg',()=>{
  const result=preserveAirFranceFlightDate(confirmed,{
    ...tomorrow,arrivalIsActual:true,arrivalDate:'2026-12-08',arrivalTime:'06:42',status:'ARRIVED'
  });
  assert.equal(result.flightDate,'2026-12-07');
  assert.equal(result.arrivalIsActual,true);
  assert.equal(result.arrivalTime,'06:42');
  assert.equal(result.status,'ARRIVED');
});

test('unconfirmed rollover cannot move a booking before departure',()=>{
  const saved={...confirmed,finalDepartureIsActual:false,status:'BOOKED'};
  const result=preserveAirFranceFlightDate(saved,tomorrow);
  assert.equal(result.flightDate,saved.flightDate);
  assert.equal(result.arrivalDate,saved.arrivalDate);
});

test('official same-flight rebooking updates both expected dates',()=>{
  const live={...tomorrow,airFranceOfficialSchedule:true,flightSchedule:[
    {flightNo:'AF226',destination:'DEL',departureDate:tomorrow.flightDate,flightStatus:'REBOOKED'}
  ]};
  const result=preserveAirFranceFlightDate({...confirmed,finalDepartureIsActual:false},live);
  assert.equal(result.flightDate,live.flightDate);
  assert.equal(result.arrivalDate,live.arrivalDate);
});

test('reported actual dates stay fixed across later actual timestamps',()=>{
  const saved={...confirmed,finalDepartureTime:'21:30',arrivalIsActual:true,status:'ARRIVED'};
  const live={...tomorrow,finalDepartureIsActual:true,finalDepartureDate:'2026-12-08',
    finalDepartureTime:'22:00',arrivalIsActual:true,status:'DELIVERED'};
  const result=preserveAirFranceFlightDate(saved,live);
  assert.equal(result.finalDepartureDate,saved.finalDepartureDate);
  assert.equal(result.finalDepartureTime,saved.finalDepartureTime);
  assert.equal(result.arrivalDate,saved.arrivalDate);
  assert.equal(result.arrivalTime,saved.arrivalTime);
  assert.equal(result.status,'DELIVERED');
});

test('origin departure is transit until confirmed CDG departure, and expiry uses final arrival',()=>{
  const saved={...confirmed,origin:'JFK',departureIsActual:true,departureOrigin:'JFK',
    finalDepartureIsActual:false,status:'IN TRANSIT'};
  assert.equal(airFranceDelayStatus(saved,new Date('2026-12-08T00:30:00Z')),'DELAYED');
  assert.equal(airFranceDelayStatus(confirmed,new Date('2026-12-08T00:30:00Z')),'');
  assert.equal(airFranceDelayStatus(confirmed,new Date('2026-12-08T01:01:00Z')),'DELAYED');
  assert.equal(airFranceDelayStatus({...confirmed,mawb:kl},new Date('2026-12-09T00:00:00Z')),'');
  assert.equal(airFranceDelayStatus({...confirmed,arrivalIsActual:true},new Date('2026-12-09T00:00:00Z')),'');
});

test('AF API keeps the actual departure station and ignores estimated DEP events',()=>{
  const payload={awbNumber:'05712345675',origin:'JFK',destination:'DEL',
    events:[
      {eventCode:'DEP',station:'JFK',eventTime:'2026-12-07T18:00:00'},
      {eventCode:'DEP',station:'CDG',eventTime:'2026-12-08T20:00:00',estimated:true}
    ]};
  const result=parseKlmLiveJson(payload,af);
  assert.equal(result.departureOrigin,'JFK');
  assert.equal(result.departureDate,'2026-12-07');
});


const leg = (from, to, flight, date, pieces = 10, status = 'CONFIRMED') => ({
  origin:from,destination:to,flightNumber:flight,scheduledDeparture:date,
  scheduledArrival:'2026-12-08T01:00:00Z',pieces,status
});
const event = (eventCode, station, eventDateTime, fields = {}) =>
  ({eventCode,station,eventDateTime,...fields});
const shipment = (events, flights) => prepareAirFranceTracking(parseKlmLiveJson({
  awbNumber:af,origin:'JFK',destination:'DEL',totalPieces:10,
  flights:flights || [
    leg('JFK','CDG','AF007','2026-12-07T08:00:00Z'),
    leg('CDG','DEL','AF226','2026-12-07T20:00:00Z')
  ],events
},af));

test('CDG arrival and estimated departure leave cargo in transit',()=>{
  const s=shipment([
    event('DEP','JFK','2026-12-07T08:00:00Z'),
    event('RCF','CDG','2026-12-07T16:00:00Z'),
    event('DEP','CDG','2026-12-07T20:00:00Z',{estimated:true})
  ]);
  assert.equal(s.status,'IN TRANSIT');
  assert.equal(s.currentLocation,'CDG');
  assert.equal(s.finalDepartureIsActual,false);
  assert.equal(s.airFranceScheduledDepartureTime,'01:30');
});

test('CDG departure needs evidence that the flight goes to the final destination',()=>{
  const wrong=event('DEP','CDG','2026-12-07T20:00:00Z',
    {destination:'BOM',flightNumber:'AF226'});
  assert.equal(shipment([wrong]).status,'IN TRANSIT');
  const correct={...wrong,destination:'DEL'};
  const s=shipment([correct]);
  assert.equal(s.status,'DEPARTED');
  assert.equal(s.finalDepartureDate,'2026-12-08');
  assert.equal(s.finalDepartureTime,'01:30');
  assert.equal(s.finalDepartureDestination,'DEL');
});

test('partial cargo arrivals keep the ETA and distinct physical flights complete at the last piece',()=>{
  const first={pieces:4,flightNumber:'AF226',flightDate:'2026-12-07'};
  const firstEvents=[
    event('ARR','DEL','2026-12-08T01:00:00Z',first),
    event('RCF','DEL','2026-12-08T01:10:00Z',first)
  ];
  const partial=shipment(firstEvents);
  assert.equal(partial.status,'PART ARRIVED');
  assert.equal(partial.arrivalIsActual,false);
  assert.equal(partial.arrivedPieces,'4');
  assert.equal(partial.remainingPieces,'6');
  assert.equal(partial.arrivalTime,'06:30');
  const complete=shipment([...firstEvents,event('ARR','DEL','2026-12-09T01:15:00Z',
    {pieces:6,flightNumber:'AF226',flightDate:'2026-12-08'})]);
  assert.equal(complete.status,'ARRIVED');
  assert.equal(complete.arrivedPieces,'10');
  assert.equal(complete.remainingPieces,'0');
  assert.equal(complete.actualArrivalDate,'2026-12-09');
  assert.equal(complete.actualArrivalTime,'06:45');
  assert.equal(complete.actualArrivalTimeZone,'IST');
});

test('an alternative confirmed leg does not establish a rebooking on its own',()=>{
  const live={...tomorrow,flightNo:'AF225',airFranceOfficialSchedule:true,flightSchedule:[
    {flightNo:'AF225',destination:'DEL',departureDate:tomorrow.flightDate,flightStatus:'CONFIRMED'}
  ]};
  const saved={...confirmed,finalDepartureIsActual:false};
  assert.equal(preserveAirFranceFlightDate(saved,live).flightDate,saved.flightDate);
  live.flightSchedule.push({flightNo:'AF226',destination:'DEL',
    departureDate:saved.flightDate,flightStatus:'CANCELLED'});
  assert.equal(preserveAirFranceFlightDate(saved,live).flightDate,live.flightDate);
});

test('cron rejects unverified or older AF data and preserves arrival and master totals',()=>{
  assert.equal(safeAirlineMovementPatch(confirmed,{mawb:af,status:'BOOKED'}),null);
  assert.equal(safeAirlineMovementPatch(confirmed,{...tomorrow,
    airFranceLiveVerifiedAt:'2026-12-06T20:00:00Z'}),null);
  const stored={...confirmed,pieces:'10',weight:'42',arrivalIsActual:true,
    status:'ARRIVED',actualArrivalTime:'06:33',finalDepartureTime:'01:30'};
  const patch=safeAirlineMovementPatch(stored,{...tomorrow,pieces:'4',weight:'13',
    arrivalVerifiedAbsent:true});
  assert.equal(patch.pieces,undefined);
  assert.equal(patch.weight,undefined);
  assert.equal(patch.flightDate,stored.flightDate);
  assert.equal(patch.finalDepartureTime,'01:30');
  assert.equal(patch.actualArrivalTime,'06:33');
  assert.equal(patch.airFranceLiveVerifiedAt,tomorrow.airFranceLiveVerifiedAt);
  assert.equal(patch.arrivalIsActual,true);
  assert.equal(patch.arrivalVerifiedAbsent,false);
  const missing=safeAirlineMovementPatch({mawb:af},{...tomorrow,pieces:'10',weight:'42'});
  assert.equal(missing.pieces,'10');
  assert.equal(missing.weight,'42');
});

const guestRecord={
  number:af,status:'IN_TRANSIT',cargo:{pieces:10,weightKg:120.5},
  routeSegments:[
    {sequence:1,transport:{number:'AF007'},departure:{location:'JFK',actual:'2026-12-07T08:00:00Z'},
      arrival:{location:'CDG',actual:'2026-12-07T16:00:00Z'}},
    {sequence:2,transport:{number:'AF226'},departure:{location:'CDG',scheduled:'2026-12-07T22:00:00+01:00'},
      arrival:{location:'DEL',estimated:'2026-12-08T10:30:00+05:30'}}
  ]
};

test('Tracking One rejects a conflicting shipment identifier and keeps CDG cargo in transit',()=>{
  assert.equal(parseAirFranceGuest({number:af,shipment:{...guestRecord,number:'05712345686'}},af),null);
  const s=prepareAirFranceTracking(parseAirFranceGuest({shipment:guestRecord},af));
  assert.equal(s.status,'IN TRANSIT');
  assert.equal(s.flightDate,'2026-12-07');
  assert.equal(s.airFranceScheduledDepartureDate,'2026-12-08');
  assert.equal(s.scheduledArrivalTime,'10:30');
  assert.equal(s.pieces,'10');
  assert.equal(s.weight,'120.5');
});

test('Tracking One cargo counts distinguish partial arrival from actual complete arrival',()=>{
  const final={...guestRecord.routeSegments[1],departure:{...guestRecord.routeSegments[1].departure,
    actual:'2026-12-07T22:15:00+01:00'},arrival:{...guestRecord.routeSegments[1].arrival,
    actual:'2026-12-08T10:50:00+05:30'}};
  const reported=arrivedPieces=>prepareAirFranceTracking(parseAirFranceGuest({shipment:{
    ...guestRecord,status:'ARRIVED',cargo:{...guestRecord.cargo,arrivedPieces},
    routeSegments:[guestRecord.routeSegments[0],final]
  }},af));
  assert.equal(reported(4).status,'PART ARRIVED');
  assert.equal(reported(4).arrivalIsActual,false);
  assert.equal(reported(4).remainingPieces,'6');
  assert.equal(reported(10).status,'ARRIVED');
  assert.equal(reported(10).actualArrivalTime,'10:50');
  assert.equal(reported(10).actualArrivalTimeZone,'IST');
});

test('Tracking One authenticated API uses the documented endpoint and reads cargo milestones',async t=>{
  const before=process.env.TRACKING_ONE_API_KEY;
  process.env.TRACKING_ONE_API_KEY='fixture-token';
  t.after(()=>{
    if(before===undefined)delete process.env.TRACKING_ONE_API_KEY;
    else process.env.TRACKING_ONE_API_KEY=before;
  });
  const mock=t.mock.method(globalThis,'fetch',async ()=>Response.json({success:true,statusCode:'OK',shipment:{
    ...guestRecord,carrier:{code:'AF'},status:'ARRIVED',locations:[{id:'destination-1',iata:'DEL'}],
    events:[
      {code:'DEP',location:'CDG',dateTime:{actual:'2026-12-07T22:15:00+01:00'},
        arrival:{location:'destination-1'},transport:{number:'AF226'}},
      {code:'RCF',location:'destination-1',dateTime:{actual:'2026-12-08T10:50:00+05:30'},
        transport:{number:'AF226'},cargo:{pieces:4}}
    ]
  }}));
  const result=await trackAirFranceGuest(af);
  const [url,options]=mock.mock.calls[0].arguments;
  assert.equal(url,'https://api.tracking.one/v1/shipments/air?number='+af);
  assert.equal(options.headers.authorization,'Bearer fixture-token');
  assert.equal(result.debug.access,'authenticated');
  const prepared=prepareAirFranceTracking(result.shipment);
  assert.equal(prepared.status,'PART ARRIVED');
  assert.equal(prepared.finalDepartureIsActual,true);
  assert.equal(prepared.arrivedPieces,'4');
  assert.equal(prepared.remainingPieces,'6');
});

test('Tracking One honors Retry-After when the guest service rate limits the request',async t=>{
  const mock=t.mock.method(globalThis,'fetch',async ()=>new Response(null,{
    status:429,headers:{'retry-after':'30'}
  }));
  const failed=await trackAirFranceGuest(af);
  assert.equal(failed.debug.http,429);
  const deferred=await trackAirFranceGuest(af);
  assert.match(deferred.reason,/cooldown/);
  assert.equal(mock.mock.calls.length,1);
});


test('myCargo station view keeps estimates separate from cargo milestones and reads master totals',()=>{
  const page=`JFK ✈ DEL
EN ROUTE  OK ON SCHEDULE  ${af}
Shipment details
Express courier
27 pcs, 928 kg, 4.76 m³
Flight schedule
JFK - CDG ✈ AF0007 09 DEC 21:30 - 10 DEC 10:50 27 pieces CONFIRMED
CDG - DEL ✈ AF0226 12 DEC 10:35 - 12 DEC 23:30 27 pieces CONFIRMED
Progress details
Station view
List view
JFK ACCEPTED 27 pcs 09 DEC 19:15
DEPARTED 27 pcs Estimated: 09 DEC 21:30 (AF0007)
CDG ARRIVAL 27 pcs Estimated: 10 DEC 10:50 (AF0007)
DEPARTED 27 pcs Estimated: 12 DEC 10:35 (AF0226)
DEL ARRIVAL 27 pcs Estimated: 12 DEC 23:30 (AF226)
NOTIFIED 27 pcs Expected`;
  const details=parseKlmShipmentPageText(page,af);
  assert.equal(details.pieces,'27');
  assert.equal(details.weight,'928');
  assert.equal(details.flightSchedule.length,2);
  assert.equal(details.flightSchedule[1].departureDate.slice(5),'12-12');
  const station=prepareAirFranceTracking(applyKlmProgressDetails(details,'',page));
  const list=prepareAirFranceTracking(applyKlmProgressDetails(details,
    'Progress details 09 DEC 19:15 JFK RCS',page));
  for(const tracked of [station,list]){
    assert.equal(tracked.status,'IN TRANSIT');
    assert.equal(tracked.currentLocation,'JFK');
    assert.equal(Boolean(tracked.finalDepartureIsActual),false);
    assert.equal(Boolean(tracked.departureIsActual),false);
    assert.equal(tracked.arrivalIsActual,false);
    assert.equal(tracked.scheduledArrivalDate.slice(5),'12-12');
    assert.equal(tracked.scheduledArrivalTime,'23:30');
    assert.equal(tracked.scheduledArrivalTimeZone,'IST');
  }
  const actual=page.replace('Estimated: 12 DEC 10:35 (AF0226)','Actual: 12 DEC 10:39 (AF226)');
  const departed=prepareAirFranceTracking(applyKlmProgressDetails(details,'',actual));
  assert.equal(departed.status,'DEPARTED');
  assert.equal(departed.finalDepartureIsActual,true);
  const unrelatedEta=page.replace('12 DEC 23:30 (AF226)','14 DEC 23:30 (AF999)');
  const unchanged=applyKlmProgressDetails(details,'',unrelatedEta);
  assert.equal(unchanged.scheduledArrivalDate,details.scheduledArrivalDate);
  assert.equal(parseKlmShipmentPageText(page.replace(af,kl)+'\n'+af,af),null);
});

test('ParcelsApp AF fallback requires an exact AWB and uses actual cargo events',async()=>{
  const {parseAirFranceParcels}=await import('../lib/airFranceParcels.js');
  const payload={results:[{tracking_number:af,shipment:{
    fromAirport:'JFK',toAirport:'DEL',pieces:27,grossWeight:928,
    flight_legs:[{origin:'CDG',destination:'DEL',flight_number:'AF0226',
      scheduled_departure:'2026-12-12T10:35:00',scheduled_arrival:'2026-12-12T23:30:00'}],
    states:[
      {state:'Received from shipper (RCS)',airport:'JFK',date:'2026-12-09T19:15:00'},
      {state:'Estimated departure (DEP)',airport:'CDG',date:'2026-12-12T10:35:00',flight_number:'AF0226'}
    ]
  }}]};
  assert.equal(parseAirFranceParcels(payload,'057-12345678'),null);
  const shipment=prepareAirFranceTracking(parseAirFranceParcels(payload,af));
  assert.equal(shipment.pieces,'27');
  assert.equal(shipment.weight,'928');
  assert.equal(shipment.arrivalTime,'23:30');
  assert.equal(Boolean(shipment.finalDepartureIsActual),false);
  payload.results[0].shipment.states.push({
    state:'Departed (DEP)',airport:'CDG',date:'2026-12-12T10:40:00',
    flight_number:'AF0226',destination:'DEL'
  });
  const departed=prepareAirFranceTracking(parseAirFranceParcels(payload,af));
  assert.equal(departed.status,'DEPARTED');
  assert.equal(departed.finalDepartureTime,'15:10');
});

test('AFKLM Cargo Service uses its documented OAuth and v2 shipment endpoints', async t => {
  const {trackAirFranceCargoService,parseAfklmCargoService}=await import('../lib/airFranceCargoService.js');
  const payload={Shipments:[{Shipment:{AirWaybillNumber:af,ShipmentStage:{Phase:'EN_ROUTE'},
    OriginDestination:{DepartureLocation:'JFK',ArrivalLocation:'DEL'}},Milestones:{Events:[
    {EventCode:'FWB',TotalPieceCount:27,TotalGrossWeight:{Value:928,Unit:'KG'}},
    {EventCode:'DEP',EventLocation:'CDG',ArrivalLocation:'DEL',TransportIdentifier:'AF0226',
      TotalPieceCount:27,EventActualTime:'2026-12-12T10:39:00+01:00'},
    {EventCode:'ARR',EventLocation:'DEL',TotalPieceCount:8}
  ]}}]};
  assert.equal(parseAfklmCargoService(payload,'057-12345678'),null);
  const mock=t.mock.method(globalThis,'fetch',async url => String(url).includes('/oauth/token')
    ?Response.json({access_token:'test-access-token'}):Response.json(payload));
  const result=await trackAirFranceCargoService(af,{
    AFKLM_CARGO_CLIENT_ID:'test-user',AFKLM_CARGO_CLIENT_SECRET:'test-secret'
  });
  assert.equal(result.ok,true);
  const [[oauth,tokenRequest],[endpoint,shipmentRequest]]=mock.mock.calls.map(call=>call.arguments);
  assert.equal(oauth,'https://api.airfranceklm.com/authempl/oauth/token');
  assert.equal(tokenRequest.body,'grant_type=client_credentials');
  assert.equal(new URL(endpoint).pathname,'/cargo/tracking/v2/shipments/'+af);
  assert.equal(new URL(endpoint).searchParams.get('expand'),'shipment-characteristics,flight-plans,milestones');
  assert.equal(shipmentRequest.headers.authorization,'Bearer test-access-token');
  const tracked=prepareAirFranceTracking(result.shipment);
  assert.equal(tracked.status,'DEPARTED');
  assert.equal(tracked.pieces,'27');
  assert.equal(tracked.weight,'928');
  assert.equal(tracked.finalDepartureTime,'15:09');
  assert.equal(tracked.arrivalIsActual,false);
});
