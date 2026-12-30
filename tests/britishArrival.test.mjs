import test from 'node:test';
import assert from 'node:assert/strict';
import {parseIagPage} from '../lib/britishEntry.js';
import {parseDatedFlight,britishArrival} from '../lib/britishArrival.js';
import {normalizeShipmentTimesToIst} from '../lib/exportIst.js';

const mawb='125-12345675';
const leg={flightNo:'BA0143',origin:'LHR',destination:'DEL',date:'2026-12-30'};
const flight={resultHeader:{carrier:{fs:'BA'},flightNumber:'143',departureAirportFS:'LHR',arrivalAirportFS:'DEL'},
  schedule:{scheduledDeparture:'2026-12-30T11:10:00',estimatedActualArrival:'2026-12-31T00:46:00',scheduledArrival:'2026-12-31T01:15:00'}};
const html=f=>'__NEXT_DATA__ = '+JSON.stringify({props:{initialState:{flightTracker:{flight:f}}}})+';';
const find=l=>parseDatedFlight(html(flight),l);
const row={mawb,destination:'DEL',baLeg:leg,status:'DEPARTED'};
test('match service number, route and local day, with scheduled fallback',()=>{
  for(const mismatch of [{flightNo:'BA142'},{origin:'MAN'},{destination:'BOM'},{date:'2026-12-31'}])
    assert.equal(find({...leg,...mismatch}),null);
  assert.equal(parseDatedFlight(html({...flight,schedule:{...flight.schedule,estimatedActualArrival:null}}),leg).arrivalTime,'01:15');
});
test('overnight estimate, outage, then confirmed cargo arrival',async()=>{
  const eta=await britishArrival(row,row,{},find);
  assert.deepEqual([eta.arrivalDate,eta.arrivalTime,eta.arrivalTimeZone,eta.mailTime,eta.arrivalIsActual],
    ['2026-12-31','00:46','IST','2026-12-30 18:46',false]);
  assert.equal((await britishArrival(row,row,eta,()=>null)).arrivalTime,'00:46');
  const actual=await britishArrival(eta,{...row,status:'ARRIVED',arrivalIsActual:true,arrivalDate:'2026-12-31',arrivalTime:'01:03'},eta,find);
  assert.equal(actual.arrivalEstimate,false);
  assert.equal(actual.mailTime,'2026-12-30 19:03');
});
test('destination-local overseas clocks survive dashboard normalization',async()=>{
  const r={mawb,destination:'JFK',arrivalDate:'2026-12-31',arrivalTime:'09:10',arrivalIsActual:true};
  assert.equal(normalizeShipmentTimesToIst(await britishArrival(r,r)).arrivalTime,'09:10');
});
test('departed parts get independent estimates and retain actual arrivals',async()=>{
  const event=(kind,route,no,pcs)=>'<div class="timelineright"><h3>'+kind+'</h3>'+
    [route,'30/12/2026 11:10','Flight BA'+no,pcs+' Package/s'].map(x=>'<span class="timelineinfo">'+x+'</span>').join(' ');
  const page='Shipment details '+mawb+' London (LHR) to Delhi (DEL) 13 Package/s 0.00 Total '+
    event('Departed','London LHR to Delhi DEL',143,8)+event('Departed','London LHR to Delhi DEL',257,5);
  const s=parseIagPage(page+event('Arrived','Delhi DEL',257,5),mawb).shipment;
  const result=await britishArrival(s,s,{},find);
  assert.deepEqual(result.partShipments.map(p=>[p.pieces,p.arrivalIsActual,p.arrivalTime]),[['5',true,'11:10'],['8',false,'00:46']]);
});
