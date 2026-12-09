import assert from 'node:assert/strict';
import test from 'node:test';
import { parseTrackingMoreGulf, trackTrackingMoreGulf } from '../lib/gulfAirTrackingMore.js';

const missing = '072-74374392';
const split = '072-95019411';
const arrived = '072-74374322';
const dep = '2026-12-06 12:00';
const ata = '2026-12-06 17:00';
const event = (status, flight_number, station, piece, weight, actual_date = dep) =>
  ({ status, flight_number, station, piece, weight, actual_date });
const leg = (flight_number, piece, weight) => ({
  flight_number, piece, weight, depart_station: 'BAH', arrival_station: 'DEL', depart_time: dep, arrival_time: ata
});

test('split AWB deduplicates movement and retains master quantities and airline info', () => {
  const first = leg('GF130', '24', '550');
  const second = leg('GF134', '31', '710');
  const splitDeparture = event('DEP','GF130','BAH','24','550');
  const s = parseTrackingMoreGulf({
    awb_number:split, awb_status:'Transit', origin:'BAH', destination:'DEL', piece:'55', weight:'1,260 kg',
    airline_info:{name:'Gulf Air',track_url:'https://www.gulfair.com'},
    flight_info_new:[first,first,second],
    track_info:[splitDeparture,splitDeparture,event('MAN','GF134','BAH','31','710'),event('DEP','GF134','BAH','31','710')]
  },split);
  assert.equal(s.isPartLoad,true);
  assert.equal(s.parts,undefined);
  assert.equal(s.partShipments.reduce((sum,p)=>sum+p.pieces,0),55);
  assert.equal(s.partShipments.reduce((sum,p)=>sum+p.weight,0),1260);
  assert.equal(s.trackingHistory.length,3);
  assert.equal(s.flightLegs.length,2);
  assert.equal(s.airlineInfo.name,'Gulf Air');
  assert.equal(s.aircraftArrivalTime,'17:00');
  assert.equal(s.arrivalIsActual,false);
});

test('cargo ARR is distinct from aircraft landing and intermediate milestones', () => {
  const data = {
    awb_number:arrived, awb_status:'Arrived', origin:'BAH', destination:'DEL', piece:'33', weight:'775',
    flight_info_new:[leg('GF130','33','775')],
    track_info:[event('ARR','GF130','BAH','33','775',ata),event('RCF','GF130','DEL','33','775','2026-12-06 18:30')]
  };
  const s = parseTrackingMoreGulf(data,arrived);
  assert.equal(s.status,'ARRIVED');
  assert.equal(s.pieces,'33');
  assert.equal(s.weight,'775');
  assert.equal(s.departureTime,'12:00');
  assert.equal(s.aircraftArrivalTime,'17:00');
  assert.equal(s.arrivalTime,'18:30');
  assert.equal(parseTrackingMoreGulf({...data,track_info:data.track_info.slice(0,1)},arrived).arrivalIsActual,false);
  assert.equal(parseTrackingMoreGulf(data,missing),null);
});

test('a registered NotFound AWB is queried again without a registration or delete', async t => {
  const fetch = t.mock.method(globalThis,'fetch',async () => Response.json({
    meta:{code:200},data:{success:[{awb_number:missing,awb_status:'NotFound'}]}
  }));
  for (let attempt=0;attempt<2;attempt++) {
    const result = await trackTrackingMoreGulf(missing,{},'test');
    assert.equal(result.ok,false);
    assert.match(result.reason,/NotFound/);
  }
  assert.equal(fetch.mock.callCount(),2);
  for (const call of fetch.mock.calls) assert.equal(call.arguments[1].method,'GET');
});

test('only a confirmed unregistered AWB is created, once for concurrent callers', async t => {
  const fetch = t.mock.method(globalThis,'fetch',async (url,options) => {
    if (options.method==='GET') {
      assert.equal(new URL(url).searchParams.get('awb_numbers'),split);
      return Response.json({meta:{code:200},data:{error:[{awb_number:split,errorcode:4165}]}});
    }
    assert.deepEqual(JSON.parse(options.body),{awb_number:split});
    return Response.json({meta:{code:200},data:{awb_number:split,awb_status:'Booked',piece:'55',weight:'1260'}});
  });
  const outcomes = await Promise.all([
    trackTrackingMoreGulf(split.replace('-',''),{},'test'),trackTrackingMoreGulf(split,{},'test')
  ]);
  assert.ok(outcomes.every(r=>r.ok&&r.shipment.mawb===split));
  assert.equal(fetch.mock.callCount(),2);
});

test('provider authentication or quota failure never registers an AWB', async t => {
  const fetch = t.mock.method(globalThis,'fetch',async () => Response.json({meta:{code:4190},data:null}));
  const result = await trackTrackingMoreGulf(missing,{},'test');
  assert.equal(result.ok,false);
  assert.equal(result.debug.code,4190);
  assert.equal(fetch.mock.callCount(),1);
});
