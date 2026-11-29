import test from 'node:test';
import assert from 'node:assert/strict';
import {exportDepartureInput,parseExportDeparturePage,exportDepartureDisplay,plannedHandover} from '../lib/exportDeparturePlan.js';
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
