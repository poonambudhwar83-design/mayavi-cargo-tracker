import test from 'node:test';
import assert from 'node:assert/strict';
import {parseBritishShipment} from '../lib/britishEntry.js';
test('BA first leg remains origin and final departure is distinct',()=>{
 const prefix='Shipment details 125-12345678 Delhi (DEL) to New York (JFK) 24 Package/s 726.00 kg Total ';
 const first='17/11/2026 22:51 DEPARTED Delhi DEL to London LHR 17/11/2026 22:51 Flight BA0142 ';
 const final='18/11/2026 10:00 DEPARTED London LHR to New York JFK 18/11/2026 10:00 Flight BA0183 ';
 const transit=parseBritishShipment(prefix+first,'125-12345678');
 assert.equal(transit.origin,'DEL');assert.equal(transit.via,'LHR');assert.equal(transit.status,'IN TRANSIT');assert.equal(transit.weight,'726.00');
 const departed=parseBritishShipment(prefix+final+first,'125-12345678');
 assert.equal(departed.origin,'DEL');assert.equal(departed.via,'LHR');assert.equal(departed.status,'DEPARTED');assert.equal(departed.departureFlightNo,'BA0142');assert.equal(departed.finalFlightNo,'BA0183');
});
test('unknown destination never claims final arrival',()=>{
 const result=parseBritishShipment('125-12345678 24 Package/s 0.00 kg ARRIVED London LHR 18/11/2026 08:00','125-12345678');
 assert.equal(result.arrivalIsActual,false);assert.equal(result.weight,'');
});
