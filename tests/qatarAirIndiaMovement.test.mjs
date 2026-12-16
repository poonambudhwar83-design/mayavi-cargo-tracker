import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseShipment} from '../lib/qatar.js';
import {normalizeAirIndiaTimes} from '../lib/airIndia.js';
import {parseAirIndiaTrackingView} from '../lib/airIndiaTrackingView.js';
import {validMovement,withMovementTimes} from '../lib/qatarAirIndiaMovement.js';

const serial=String(10**7+1);
const qr='157-'+serial;
const ai='098-'+serial;
const header=qr+' (YYZ - DEL) In Transit ';
test('Qatar receipt wins over transit, including before details hydrate',()=>{
  const receipt=parseShipment(header+'Received at Destination Arrived ( DEL) 02-Jan-2027 01:05',qr);
  assert.equal(receipt.status,'ARRIVED');
  assert.equal(receipt.arrivalStation,'DEL');
  assert.equal(receipt.arrivalTime,'01:05');
  assert.equal(withMovementTimes(receipt,receipt).mailTime,'2027-01-01 19:05');
  const event=parseShipment(header+'Tracking Details Received in DEL 5 Pcs Sat, 02 Jan 2027 01:12',qr);
  assert.equal(event.status,'ARRIVED');
  assert.equal(event.arrivalIsActual,true);
  const transit=parseShipment(header+'Estimated Arrival (DEL) 02-Jan-2027 01:00 Tracking Details Received in DOH Fri, 01 Jan 2027 17:00',qr);
  assert.equal(transit.arrivalIsActual,false);
  assert.equal(transit.status,'IN TRANSIT');
  assert.deepEqual(parseShipment(header+'Received at Destination',qr+'0'),{});
});

test('Air India converts once, preserving local service date across DST and midnight',()=>{
  for(const [month,expected] of [['01','01:30'],['07','00:30']]){
    const date='2027-'+month+'-02';
    const row=normalizeAirIndiaTimes({origin:'FRA',destination:'DEL',flightDate:date,
      departureDate:date,departureTime:'21:00',bookingStation:'DEL',bookingDate:date,bookingTime:'13:40'});
    assert.equal(row.departureDate,'2027-'+month+'-03');
    assert.equal(row.departureTime,expected);
    assert.equal(row.flightDate,date);
    assert.equal(row.bookingTime,'13:40');
    assert.deepEqual(normalizeAirIndiaTimes(row),row);
  }
});
test('Tracking View repeated service date rolls over, with no false cargo arrival',()=>{
  const row={mawb:ai,origin:'FRA',destination:'DEL',flightNo:'AI123',flightDate:'2026-12-31',pieces:'5',status:'DEPARTED'};
  const card=ai+' AI-123 Departure:31 Dec 2026 21:00(A) FRA – DEL Arrival:31 Dec 2026 09:37(E) 5 pcs';
  const eta=parseAirIndiaTrackingView(card,row);
  assert.equal(eta.arrivalDate,'2027-01-01');
  assert.equal(eta.scheduledArrivalDate,eta.arrivalDate);
  assert.equal(eta.arrivalIsActual,false);
  assert.equal(withMovementTimes(eta,eta).mailTime,'2027-01-01 03:37');
  assert.equal(parseAirIndiaTrackingView(card.replace('Arrival:31 Dec 2026','Arrival:01 Jan 2027'),row).arrivalDate,eta.arrivalDate);
  assert.equal(parseAirIndiaTrackingView(card.replace('Arrival:31','Arrival:30'),row),null);
});
test('incomplete movement cannot regress verified cargo or reverse chronology',()=>{
  const dep={status:'DEPARTED',departureIsActual:true,departureDate:'2027-01-02',departureTime:'01:30'};
  const arrived={status:'ARRIVED',arrivalIsActual:true,arrivalDate:'2027-01-02',arrivalTime:'09:20'};
  assert.equal(validMovement(dep,arrived),false);
  assert.equal(validMovement(arrived,{status:'DELIVERED'}),false);
  assert.equal(validMovement({status:'MANIFESTED'},dep),false);
  assert.equal(validMovement({...arrived,arrivalDate:'2027-01-01'},dep),false);
  assert.equal(validMovement(arrived,dep),true);
  assert.equal(withMovementTimes({},{arrivalVerifiedAbsent:true}).mailTime,'');
});
