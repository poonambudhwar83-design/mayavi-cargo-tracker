import test from 'node:test';
import assert from 'node:assert/strict';
import {parseIagPage,requestIag} from '../lib/britishEntry.js';
import {airlineLookupMessage} from '../lib/airlineLookupMessage.js';

const awb='125-12345675';
const header='Shipment details '+awb+' Delhi (DEL) to New York (JFK) 25 Package/s 0.00 Total ';
function event(kind,...fields){
  return `<div class="col-xs-3 timelineright"><span class="timelinedate hidden-xs">29/12/2026</span>
    <span class="timelinehour">22:25</span></div><h3>${kind}</h3>
    ${fields.map(x=>'<span class="timelineinfo">'+x+'</span>').join(' ')}`;
}
test('IAG form retries timeout, keeps event date and rejects echoed or wrong AWBs',async()=>{
  let attempts=0;
  const r=await requestIag(awb,async(url,opts)=>{
    assert.ok(url.endsWith('/601/main/search'));
    assert.equal(opts.body.get('awb.cod'),'12345675');
    if(!attempts++)throw new DOMException('timeout','TimeoutError');
    return new Response(header+event('Departed','DELHI DEL to LONDON LHR','30/12/2026','Flight BA142','25 Package/s -'));
  });
  assert.equal(attempts,2);
  assert.deepEqual([r.shipment.departureDate,r.shipment.departureTime,r.shipment.via,r.shipment.weight,r.shipment.finalFlightNo],
    ['2026-12-29','22:25','LHR','','']);
  assert.equal(parseIagPage(header+' 125-87654321','125-87654321'),null);
  assert.equal(parseIagPage('Search '+awb,awb),null);
});
test('no record and rate limits do not trigger immediate retries',async()=>{
  let calls=0;
  const result=await requestIag(awb,async()=>{calls++;return new Response('Shipment not found '+awb)});
  assert.equal(result.notFound,true);
  assert.match(airlineLookupMessage({mawb:awb,trackingError:result.reason}),/no match/);
  assert.match(airlineLookupMessage({mawb:'176-12345678',trackingError:'EMIRATES NO MATCHING RECORD'}),/Emirates SkyCargo returned no match/);
  assert.equal(airlineLookupMessage({mawb:'098-12345678',trackingError:'timeout'}),'');
  assert.equal((await requestIag(awb,async()=>{calls++;return new Response('',{status:429})})).ok,false);
  assert.equal(calls,2);
});
test('manifest, booking and ETA remain distinct from actual movement',()=>{
  const s=parseIagPage(header+event('Expected arrival','NEW YORK JFK','31/12/2026 10:50')+
    event('Manifested','DELHI DEL','Flight BA142')+event('Booked','DELHI DEL'),awb).shipment;
  assert.deepEqual([s.status,s.bookingDate,s.scheduledArrivalDate,s.arrivalIsActual,s.flightNo],['MANIFESTED','2026-12-29','2026-12-31',false,'BA142']);
});
test('repeated scans and connections do not complete a part shipment',()=>{
  const scan=(flight,pcs,station='NEW YORK JFK')=>event('Arrived',station,'30/12/2026 15:26','Flight '+flight,pcs+' Package/s -');
  const partial=header+scan('BA177',10)+scan('BA0177',10)+scan('BA142',25,'LONDON LHR');
  const s=parseIagPage(partial,awb).shipment;
  assert.deepEqual(s.partShipments.map(p=>p.pieces),['10','15']);
  assert.equal(s.arrivalIsActual,false);
  assert.equal(s.arrivalDate,'');
  assert.equal(parseIagPage(partial+scan('BA113',15),awb).shipment.arrivalIsActual,true);
  assert.equal(parseIagPage(partial+scan('BA113',16),awb).ok,false);
});
