import test from 'node:test';
import assert from 'node:assert/strict';
import {parseIndigoTracking} from '../lib/indigo.js';
import {enrichIndigo,matchFlight} from '../lib/indigoMovement.js';
const input={flightNo:'6E9286',date:'2026-12-20',origin:'SHJ',destination:'DEL'};
const flight={identification:{number:{default:'6E9286'}},airport:{origin:{code:{iata:'SHJ'},timezone:{offset:14400}},destination:{code:{iata:'DEL'}}},time:{scheduled:{departure:1797712800,arrival:1797726000}}};
function event(station,status,date,count=20){
 return '<tr><td>'+[station,status,count,'1080 Kgs','6E9286','20/12/2026','SHJ','DEL',date].join('</td><td>')+'</td></tr>';
}
const manifest=event('SHJ','Manifested','19/12/2026 11:02:04');
const dep=event('SHJ','Departed','19/12/2026 23:57:00');
const parse=rows=>parseIndigoTracking('AWB : 312-12345678 (SHJ - DEL) 20 P / 1080 Kgs '+manifest+rows,'312-12345678');
test('operating date, event date and mail rollover',async()=>{
 const s=await enrichIndigo(parse(''),async i=>matchFlight([flight],i));
 assert.deepEqual([s.status,s.manifestDate,s.manifestTime,s.flightDate,s.departureTime,s.arrivalTime,s.mailTime],['MANIFESTED','2026-12-19','12:32','2026-12-20','','05:50','2026-12-19 23:50']);
});
test('strict movement identity',()=>{
 for(const wrong of [{origin:'DXB'},{destination:'BOM'},{date:'2026-12-19'},{flightNo:'6E15'}])assert.equal(matchFlight([flight],{...input,...wrong}),undefined);
});
test('landing never confirms uplift or cargo receipt',async()=>{
 for(const rows of ['',dep]){
 const s=await enrichIndigo(parse(rows),async()=>({arrivalIsActual:true,arrivalDate:'2026-12-20',arrivalTime:'06:15'}));
 assert.equal(s.status,rows?'DEPARTED':'MANIFESTED');
 assert.equal(s.arrivalIsActual,false);assert.equal(s.indigoFlightArrivalTime,'06:15');
 if(rows)assert.deepEqual([s.departureDate,s.departureTime],['2026-12-20','01:27']);
 }
});
test('only full destination receipt completes master',()=>{
 for(const e of [event('SHJ','Arrived','20/12/2026 08:00'),event('DEL','Arrived','20/12/2026 08:00',5)])assert.equal(parse(dep+e).arrivalIsActual,false);
 assert.equal(parse(dep+event('DEL','RCF','20/12/2026 08:00')).status,'ARRIVED');
 assert.equal(parse(event('SHJ','Not departed','19/12/2026 15:00')).status,'MANIFESTED');
});
import {flightStats} from '../lib/indigoMovement.js';
test('FlightStats revised ETA overrides scheduled clock without indicating departure',()=>{
 const html='Flight Status 6E 9286 IndiGo SHJ Sharjah DEL Delhi Scheduled Delayed Flight Departure Times 20-Dec-2026 Scheduled 00:40 Estimated 03:40 Flight Arrival Times 20-Dec-2026 Scheduled 05:50 IST Estimated 08:30 IST';
 assert.equal(flightStats(html,input).arrivalTime,'08:30');
 assert.equal(flightStats(html,input).arrivalIsActual,false);
 assert.equal(flightStats(html,{...input,origin:'DXB'}),undefined);
 assert.equal(flightStats(html,{...input,date:'2026-12-21'}),undefined);
});
