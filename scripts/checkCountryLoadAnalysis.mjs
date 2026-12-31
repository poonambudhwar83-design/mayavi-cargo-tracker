import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import { parseCountryWorkbook, summarizeCountryRows, bucketFor, parseShipmentDate, normalizeSector, buildCourierSectorPivot } from '../lib/countryLoadAnalysis.js';
const row=values=>({
  hasValues:values.some(x=>x!==''&&x!==null&&x!==undefined),
  cellCount:values.length,
  getCell(i){return {value:values[i-1]??''};}
});
const sheet=(name,data)=>({name,state:'visible',rowCount:data.length,getRow(i){return row(data[i-1]||[]);}});
const workbook={worksheets:[sheet('Import loads',[
  ['Courier Name','Weight kg','No of Bags','Country'],
  ['DHL','87 kg',3,'UK'],
  ['DHL',60,2,'UK'],
  ['DHL',70,2,'UK'],
  ['DHL',72,2,'USA'],
  ['FedEx',200,5,'USA'],
  ['Grand Total',489,14,''],
  ['Invalid',100,0,'']
])]};
const parsed=parseCountryWorkbook(workbook);
assert.equal(parsed.rows.length,5);
assert.equal(parsed.skipped,2);
const summary=summarizeCountryRows(parsed.rows),dhl=summary.find(x=>x.courierName==='DHL');
assert.equal(dhl.entries,4);
assert.equal(dhl.totalWeight,289);
assert.equal(dhl.totalBags,9);
assert.equal(dhl.under30,87);
assert.equal(dhl.from30To35,60);
assert.equal(dhl.from35To40,142);
assert.equal(dhl.over40,0);
assert.equal(bucketFor(29.9,1),'under30');
assert.equal(bucketFor(30,1),'from30To35');
assert.equal(bucketFor(35,1),'from35To40');
assert.equal(bucketFor(35.01,1),'from35To40');
assert.equal(bucketFor(40,1),'from35To40');
assert.equal(bucketFor(40.01,1),'over40');
assert.equal(summarizeCountryRows([{courierName:'Over 40',weightKg:123,bags:3}])[0].over40,123);
assert.equal(summary.find(x=>x.courierName==='FedEx').from35To40,200);
assert.equal(summary.find(x=>x.courierName==='FedEx').over40,0);
const mapped=parseCountryWorkbook({worksheets:[sheet('Other format',[
  ['Logistics Partner','Net Mass','Count','Market'],
  ['Atlas Cargo',120,4,'Canada']
])]}, {courier:'Logistics Partner',weight:'Net Mass',bags:'Count',country:'Market'});
assert.equal(mapped.rows[0].avgBagKg,30);
assert.equal(mapped.rows[0].country,'Canada');
// Actual user-uploaded airline Excel headings observed in production runtime logs.
const actualExcel={worksheets:[sheet('Sheet1',[
  ['Sr','FLT NO','FLT DATE','IGM','MAWBNO','CourierCoName','Bags','Weight','Origin'],
  [1,'AI101','2026-11-04','IGM1','098-12345678','Courier A',10,360,'DXB'],
  [2,'AI101','2026-11-04','IGM1','098-12345679','Courier B',8,280,'JFK'],
  [3,'AI101','2026-11-04','IGM1','098-12345680','Courier A',5,200,'DXB'],
  [4,'AI101','2026-11-04','IGM1','098-12345681','Courier C',2,50,'DEL'],
  [5,'AI101','2026-11-04','IGM1','098-12345682','Courier B',1,20,'JFK']
])]};
const actual=parseCountryWorkbook(actualExcel);
assert.equal(actual.rows.length,5,'Parse actual CourierCoName/Bags/Weight Excel format.');
assert.equal(actual.rows[0].courierName,'Courier A');
assert.equal(actual.rows[0].country,'DXB');
const sorted=summarizeCountryRows(actual.rows);
assert.deepEqual(sorted.map(r=>r.courierName),['Courier A','Courier B','Courier C'],
  'Couriers must sort by total imported kg from highest to lowest.');
assert.deepEqual(sorted.map(r=>r.totalWeight),[560,300,50]);
assert.equal(sorted[0].totalBags,15);
assert.equal(sorted[0].avgBagKg,560/15);
assert.equal(sorted[0].from30To35,0);
assert.equal(sorted[0].from35To40,560);
assert.equal(sorted[0].over40,0);
assert.equal(sorted[1].from35To40,280);
assert.equal(sorted[1].under30,20);
assert.equal(parseShipmentDate('2026-11-04'),'2026-11-04');
assert.equal(parseShipmentDate('04/11/2026'),'2026-11-04');
assert.equal(parseShipmentDate('4 Nov 2026'),'2026-11-04');
assert.equal(parseShipmentDate(new Date(Date.UTC(2026,10,4))),'2026-11-04');
assert.equal(parseShipmentDate((Date.UTC(2026,10,4)-Date.UTC(1899,11,30))/86400000),'2026-11-04');
assert.equal(parseShipmentDate('31/02/2026'),null);
assert.equal(actual.rows[0].shipmentMonth,'2026-11','Use Excel FLT DATE instead of upload month.');
const crossMonth=parseCountryWorkbook({worksheets:[sheet('Mixed months',[
  ['CourierCoName','Bags','Weight','Origin','FLT DATE'],
  ['DHL',4,152,'HKG','2026-10-31'],
  ['DHL',3,120,'DOH','2026-11-01'],
  ['DHL',2,70,'JFK','2026-11-02']
]) ]});
assert.deepEqual(crossMonth.rows.map(r=>r.shipmentMonth),['2026-10','2026-11','2026-11'],
  'November rows in an October upload must be classified under November.');
assert.equal(crossMonth.rows[0].shipmentDate,'2026-10-31');
assert.equal(crossMonth.rows[1].shipmentDate,'2026-11-01');
console.log('Country analysis: real CourierCoName airline Excel format and descending Import totals passed.');
console.log('Country analysis: Import/Export parser, weighted average, bucket boundaries and custom mapping passed.');

// Sector-weight pivot must preserve every courier's original load and normalize Doha/HKG/JFK.
const sectorData=buildCourierSectorPivot([
  {courierName:'DHL',country:'HKG',weightKg:150},
  {courierName:'DHL',country:'Hong Kong',weightKg:50},
  {courierName:'DHL',country:'JFK',weightKg:120},
  {courierName:'FedEx',country:'Doha',weightKg:220},
  {courierName:'FedEx',country:'DOH',weightKg:30},
  {courierName:'FedEx',country:'HKG',weightKg:10}
]);
assert.equal(normalizeSector(' Doha '),'DOH');
assert.equal(normalizeSector('Hong Kong'),'HKG');
assert.equal(normalizeSector('JFK'),'JFK');
assert.equal(normalizeSector('USA'),'USA'); // Don't invent a flight sector from a country
assert.deepEqual(sectorData.sectors.map(s=>s.name),['DOH','HKG','JFK']);
assert.deepEqual(sectorData.sectors.map(s=>s.totalWeight),[250,210,120]);
assert.equal(sectorData.byCourier['dhl'].HKG,200);
assert.equal(sectorData.byCourier['dhl'].JFK,120);
assert.equal(sectorData.byCourier['fedex'].DOH,250);
assert.equal(sectorData.byCourier['fedex'].HKG,10);
assert.equal(sectorData.byCourier['dhl'].DOH??0,0);
console.log('Origin-wise courier load matrix: HKG, JFK, DOH aliases, totals and no country guessing passed.');

const analysisApi=readFileSync('app/api/country-analysis/route.js','utf8');
const analysisPage=readFileSync('app/CountryLoadAnalysisDashboard.js','utf8');
const menu=readFileSync('app/UnifiedDashboard.js','utf8');
const cron=readFileSync('app/api/cron/courier-month-backfill/route.js','utf8');
assert.ok(analysisApi.includes('from35To40:round(r.from35to40)'), 'SQL must aggregate 35-40 kg load for every courier.');
assert.ok(analysisApi.includes("r.weight_kg/r.bags >= 35 AND r.weight_kg/r.bags <= 40"), '35 and 40 kg boundaries inclusive.');
assert.ok(analysisApi.includes('backfillSavedShipmentDates(sql)'), 'Saved upload months must be backfilled by Excel flight dates.');
assert.ok(analysisApi.includes('shipment_month:row.shipmentMonth||month'), 'New Excel uploads must persist actual shipment month.');
assert.ok(analysisApi.includes('COALESCE(NULLIF(r.shipment_month'), 'Monthly reporting must filter by row date, not upload month.');
assert.ok(analysisPage.includes("result.totals?.from35To40"), 'Show 35-40 column and totals.');
assert.ok(readFileSync('app/MayaviSidebar.js','utf8').includes("page('other-couriers','Other Courier Summary','OTHER_COUNTRIES')"), 'Other Courier Summary must stay in the sidebar.');
assert.ok(cron.includes('CRON_SECRET'), 'Date backfill must be protected.');

const {compareCouriers}=await import('../lib/courierComparison.mjs');
const comparison=compareCouriers([
 ['EXPORT','2026-06','Krishna Couriers And Cargo',90],
 ['EXPORT','2026-06','K.C.C.',10],
 ['EXPORT','2026-06','A',125],
 ['EXPORT','2026-06','B',100],
 ['IMPORT','2026-06','PV Cargo Carrier INC',80],
 ['IMPORT','2026-06','B',80.001],
 ['IMPORT','2026-06','A',79],
 ['IMPORT','2026-05','A',50]
].map(([flow,month,courier,kg])=>({flow,month,courier,kg})));
assert.equal(comparison.length,3);
assert.equal(comparison[0].baseline.grams,100000);
assert.equal(comparison[0].ahead,1);
assert.equal(comparison[0].entries[0].percentage,25);
assert.equal(comparison[0].entries[2].rank,2);
assert.equal(comparison[1].entries[0].delta,1);
assert.equal(comparison[1].ahead,1);
assert.equal(comparison[2].ahead,null);
assert.equal(comparison[2].entries[0].delta,null);
console.log('KCC and PV monthly load comparisons passed.');
const {comparisonRows}=await import('../lib/courierComparison.mjs');
for(const flow of ['IMPORT','EXPORT']){
 const own=flow==='EXPORT'?'KCC':'PV';
 const [report]=compareCouriers([own,'A','B','C','D','E','F'].map((courier,i)=>({
   flow,courier,month:'2026-11',kg:[100,10,100,50,30,80,60][i]
 })));
 assert.equal(report.ahead,0);
 const top=comparisonRows(report,false);
 assert.deepEqual(top.map(e=>e.courier),['B','E','F','C','D']);
 assert.equal(top[0].delta,0);
 assert.equal(top[1].percentage,-20);
 assert.equal(comparisonRows(report,true).length,7);
}
assert.equal(comparisonRows(comparison[0],false).length,1);
assert.equal(comparisonRows(comparison[2],false).length,1);
console.log('Top five competing couriers, ties, deficits and show-all passed.');
