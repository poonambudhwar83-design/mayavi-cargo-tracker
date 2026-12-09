import test from 'node:test';
import assert from 'node:assert/strict';
import {parseGulfAirChampHistory,preserveGulfChampArrival} from '../lib/gulfAirChampHistory.js';

const now=new Date('2026-12-09T12:00:00Z');
const row=(...cells)=>'<tr>'+cells.map(v=>'<td>'+v+'</td>').join('')+'</tr>';
const page=(awb,flight,date,entries)=>'<table>'+row(awb,1,'Departed on flight',flight,date,'DEL')+
  row('Status History - Part 1 of Shipment '+awb,'Date')+entries.map(entry=>row(entry,date)).join('')+'</table>';

test('published CHAMP split layout keeps 55 physical pieces and deduplicates departure rows',()=>{
  const awb='072-95019411';
  const departure='24 pieces at 550.0 kilos departed on flight GF130 on 05NOV from Bahrain, Bahrain to Delhi, India';
  const html=page(awb,'GF130','05NOV',[
    departure,departure,
    '31 pieces at 710.0 kilos departed on flight GF134 on 05NOV from Bahrain, Bahrain to Delhi, India',
    '55 pieces at 1260.0 kilos freight and documents received from shipper at 1106 hrs on 05NOV at Bahrain, Bahrain'
  ]);
  const result=parseGulfAirChampHistory(html,awb,now);
  assert.equal(result.pieces,'55');
  assert.equal(Number(result.weight),1260);
  assert.equal(result.shipmentEvents.length,3);
  const stored={destination:'DEL',pieces:55,weight:1260,status:'ARRIVED',arrivalDate:'2026-11-05',arrivalIsActual:true};
  const refreshed=preserveGulfChampArrival(stored,result);
  assert.equal(refreshed.arrivalIsActual,true);
  assert.equal(refreshed.arrivalDate,'2026-11-05');
  assert.equal(refreshed.partShipments.length,2);
  assert.equal(preserveGulfChampArrival({...stored,pieces:99},result).arrivalIsActual,false);
  assert.deepEqual(result.partShipments.map(p=>[p.flightNo,p.pieces,p.weight]),[['GF130',24,550],['GF134',31,710]]);
});

test('transit RCF and final aircraft movement alone do not imply receipt of cargo at destination',()=>{
  const awb='072-74374322';
  const events=[
    '33 pieces at 775.0 kilos departed on flight GF130 on 04DEC from Bahrain, Bahrain to Delhi, India',
    '33 pieces at 775.0 kilos received on flight GF525 at 1558 on 04DEC at Bahrain, Bahrain',
    '33 pieces at 775.0 kilos departed on flight GF525 on 04DEC from Doha, Qatar to Bahrain, Bahrain'
  ];
  const html=page(awb,'GF130','04DEC',events);
  const result=parseGulfAirChampHistory(html,awb,now);
  assert.equal(result.origin,'DOH');
  assert.equal(result.via,'BAH');
  assert.equal(result.destination,'DEL');
  assert.equal(result.status,'IN TRANSIT');
  assert.equal(result.arrivalIsActual,false);
  assert.equal(parseGulfAirChampHistory(html,'072-74374392',now),null);
  const arrived=page(awb,'GF130','04DEC',[
    ...events,'33 pieces at 775.0 kilos received on flight GF130 at 2340 on 04DEC at Delhi, India'
  ]);
  assert.equal(parseGulfAirChampHistory(arrived,awb,now).arrivalIsActual,true);
});
