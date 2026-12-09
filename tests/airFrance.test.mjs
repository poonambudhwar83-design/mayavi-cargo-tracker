import test from 'node:test';
import assert from 'node:assert/strict';
import { parseKlmLiveJson } from '../lib/klmLive.js';
import { parseKlmShipmentPageText } from '../lib/klmShipmentPage.js';
import { airFranceDelayStatus, preserveAirFranceFlightDate } from '../lib/airFranceFlightDate.js';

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
