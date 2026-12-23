import test from 'node:test';
import assert from 'node:assert/strict';
import {parseAirArabiaActivity,preserveAirArabiaArrival} from '../lib/airArabiaActivity.js';
import {normalizeShipmentTimesToIst} from '../lib/exportIst.js';

const mawb='514-12345675';
const summary={awb:mawb,origin:'SHJ',destination:'DEL',stated_pieces:6,stated_weight:150};
const parse=(...shipment_history)=>parseAirArabiaActivity({shipment_summary:summary,shipment_history},mawb);
const arr={event_type:'ARR',airport_code:'DEL',pieces:6,weight:150,transaction_date:'2026-12-22T22:04:00Z',
  flight_details:{flight_number:'G90463',segment_destination:'DEL'},event_details:{uld_number:'BULK'}};
const text='Arrived 6 pcs 150 kg in BULK on G9-0463, 23 Dec 2026 03:34 at DEL';

test('Only exact destination ARR can confirm the cargo',()=>{
  const noise=['DEP','MAN','BKD','EXPECTED ARRIVAL'].map(event_type=>({...arr,event_type}));
  noise.push({...arr,airport_code:'SHJ'});
  assert.equal(parse(...noise),null);
  assert.equal(parseAirArabiaActivity({shipment_summary:summary,shipment_history:[arr]},'514-00000000'),null);
  for(const e of [arr,text,text.replace('G9-','G9'),{...arr,transaction_date:'2026-12-23T03:34:00+05:30'}]){
    const row=normalizeShipmentTimesToIst(parse(e,...noise));
    assert.deepEqual([row.status,row.flightNo,row.destination,row.arrivalDate,row.arrivalTime,row.arrivalTimeZone,row.bags,row.weight],
      ['ARRIVED','G90463','DEL','2026-12-23','03:34','IST','6','150']);
  }
});
test('Count each physical part once across repeated messages and refreshes',()=>{
  const a={...arr,pieces:2,weight:47.6};
  const b={...arr,pieces:4,weight:102.4,flight_details:{flight_number:'G9-0465'},transaction_date:'2026-12-23T12:34:00+05:30'};
  const part=parse(a,a);
  assert.equal(part.status,'PART ARRIVED');
  assert.equal(part.remainingPieces,'4');
  const full=parse(b,a,b,a);
  assert.deepEqual([full.status,full.pieces,full.weight,full.arrivalTime],['ARRIVED','6','150','12:34']);
  assert.equal(preserveAirArabiaArrival(full,part).pieces,'6');
  assert.equal(parse(arr,b),null);
});
test('Blank or estimated refresh preserves confirmed movement and recalculates import mail only',()=>{
  for(const arrivalTime of ['','15:30']){
    const row=preserveAirArabiaArrival(parse(arr),{arrivalTime,arrivalIsActual:false,arrivalEstimate:true,status:'DEPARTED',bags:''});
    assert.deepEqual([row.status,row.arrivalTime,row.bags,row.mailTime],['ARRIVED','03:34','6','2026-12-22 21:34']);
  }
  assert.equal(preserveAirArabiaArrival({shipmentType:'EXPORT'},parse(arr)).mailTime,undefined);
});
