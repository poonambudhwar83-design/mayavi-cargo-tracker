import test from 'node:test';
import assert from 'node:assert/strict';
import {exportDepartureInput,parseExportDeparturePage,exportDepartureDisplay,plannedHandover,parseAwbOriginDeparture} from '../lib/exportDeparturePlan.js';
const r={shipmentType:'EXPORT',flightNo:'AI0187',departureDate:'2026-11-30',origin:'DEL',destination:'YYZ'};
test('dated matching flight schedule and previous-day handover',()=>{
 const input=exportDepartureInput(r);
 const plan=parseExportDeparturePage('30 Nov 2026 02:00 Delhi (DEL) Toronto (YYZ)',input);
 assert.equal(plan.time,'02:00');assert.equal(plannedHandover(plan),'2026-11-29 21:00');
 assert.equal(exportDepartureDisplay({...r,exportDeparturePlan:plan}).time,'02:00');
 assert.equal(exportDepartureDisplay({...r,flightNo:'AI0185',exportDeparturePlan:plan}).time,'');
 assert.equal(exportDepartureDisplay({...r,departureTime:'03:00',departureIsActual:true,exportDeparturePlan:plan}).time,'03:00');
 assert.equal(parseExportDeparturePage('29 Nov 2026 02:00 Delhi (DEL) Toronto (YYZ)',input),null);
 assert.equal(parseExportDeparturePage('30 Nov 2026 02:00 Mumbai (BOM) Toronto (YYZ)',input),null);
});
test('connecting export requires origin leg flight',()=>{assert.equal(exportDepartureInput({...r,via:'LHR'}),null);assert.equal(exportDepartureInput({...r,via:'LHR',departureFlightNo:'AI0161'}).destination,'LHR')});

test('AWB fallback selects origin leg even if final flight differs and preserves schedule versus actual',()=>{
 const awb='73807922003';
 const payload={success:true,shipment:{number:'738-07922003',departure:{location:'DEL'},arrival:{location:'LHR'},routeSegments:[
 {departure:{location:'DEL',estimated:'2026-11-30T23:35:00'},arrival:{location:'HAN'},transport:{mode:'AIR',number:'VN980'}},
 {departure:{location:'HAN',actual:'2026-12-01T13:00:00'},arrival:{location:'LHR'},transport:{mode:'AIR',number:'VN55'}}
 ]}};
 const row={origin:'DEL',destination:'LHR',flightNo:'VN55'};
 const e=parseAwbOriginDeparture(payload,awb,row);
 assert.equal(e.actual,false);assert.equal(e.flightNo,'VN980');assert.equal(e.plan.time,'23:35');
 assert.equal(parseAwbOriginDeparture(payload,'73800000000',row),null);
 assert.equal(parseAwbOriginDeparture(payload,awb,{...row,partLoad:true}),null);
 payload.shipment.routeSegments[0].departure.actual='2026-11-30T18:10:00Z';
 const a=parseAwbOriginDeparture(payload,awb,row);assert.equal(a.actual,true);assert.equal(a.plan.time,'23:40');
 payload.shipment.routeSegments.push(payload.shipment.routeSegments[0]);
 assert.equal(parseAwbOriginDeparture(payload,awb,row),null);
});
