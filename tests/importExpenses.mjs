import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import {physicalImportProfitRows} from '../lib/importProfitPhysicalRows.js';
import {readExpenses,planExpenses} from '../lib/importExpenses.mjs';

const book=new ExcelJS.Workbook();
const sheet=book.addWorksheet('Airport expenses');
sheet.addRow(['Airport expenses']);
sheet.addRow(['MAWB / Date','Driver','Total expense ₹','Other / Misc','Total Weight (kg)','15% (record only)']);
sheet.addRow(['514-1234 5678',999,'₹25,000.00',11,500,80]);
sheet.addRow(['51412345678',555,25000,22,500]);
sheet.addRow([9812345678,25,{formula:'500+100',result:600},0,30]);
sheet.addRow(['176-12345678',0,1,0,3]);
sheet.addRow(['31212345678',0,50,0,100]);
sheet.addRow(['07212345678',0,100,0,0]);
sheet.addRow(['22912345678',0,75,0,1]);
sheet.addRow(['06512345678',0,32,0,5]);
const copy=new ExcelJS.Workbook();
await copy.xlsx.load(await book.xlsx.writeBuffer());
const input=readExpenses(copy.worksheets);
const shipment=(awb,weight,weights=[])=>({awb,version:5,data:{weight,partLoad:weights.length>0,
  partShipments:weights.map((weight,i)=>({partKey:'P'+i,weight,pieces:1}))}});
const rows=[shipment('51412345678',500),shipment('09812345678',30),
  shipment('17612345678',3,[1,1,1]),shipment('31212345678',99),
  shipment('07212345678',20),shipment('06512345678',null)];
const before=JSON.stringify(rows);
const result=planExpenses(input,rows,physicalImportProfitRows);
assert.deepEqual(result,planExpenses(input,rows,physicalImportProfitRows));
assert.equal(JSON.stringify(rows),before);
const {updates,summary:s}=result;
assert.deepEqual([s.masters,s.matched,s.full,s.parts,s.duplicates],[7,6,2,3,1]);
assert.deepEqual(s.unmatched,['22912345678']);
assert.equal(s.mismatches.length,1);
assert.equal(s.errors.length,2);
assert.equal(s.allocated,2560100);
assert.equal(s.unallocated,25700);
assert.deepEqual(Object.values(updates[2].amounts),[34,33,33]);
assert.equal(updates.length,3);
assert.equal(updates[1].amounts['09812345678'],60000);
const split=shipment('51412345678',500,['200/500','150/500',150]);
const splitInput=readExpenses([sheet]);
splitInput.entries.set(split.awb,{awb:split.awb,paise:2500000,units:5000000});
assert.deepEqual(Object.values(planExpenses(splitInput,[split],physicalImportProfitRows).updates[0].amounts),
  [1000000,750000,750000]);
const kuwait={...split,awb:'22912345678'};
splitInput.entries.set(kuwait.awb,{awb:kuwait.awb,paise:2500000,units:5000000});
assert.deepEqual(Object.values(planExpenses(splitInput,[kuwait],physicalImportProfitRows).updates[0].amounts),
  [1000000,750000,750000]);
assert.equal(physicalImportProfitRows(kuwait.data,kuwait.awb).length,1);
split.data.partShipments[0].weight=0;
assert.equal(planExpenses(splitInput,[split],physicalImportProfitRows).updates.length,0);
sheet.addRow(['51412345678',0,1,0,500]);
assert.throws(()=>readExpenses([sheet]),/conflicting duplicates/);
const ledger=new ExcelJS.Workbook();
const airport=ledger.addWorksheet('Airport expenses');
airport.addRow(['MAWB / Date','Flight / Load','Courier','Shift UT','Loader','C Loader','15% (record only)','Driver','Other / Misc','Total expense ₹']);
airport.addRow(['07212345678\n29-Dec-2026','GF-130 · BAH\n31 bags · 718.00 kg','X',100,200,300,500,600,700,'₹54,100.00']);
airport.addRow(['22912345678\n29-Dec-2026','KU-381 · KWI\n60 bags · 1,850.00 kg','X',1,2,3,4,5,6,3600]);
airport.addRow(['09812345678','AI 188 · YYZ\n47 bags','X',1,2,3,4,5,6,650]);
airport.addRow(['17612345678','20 kg / 60 kg','X',1,2,3,4,5,6,500]);
const decoded=new ExcelJS.Workbook();
await decoded.xlsx.load(await ledger.xlsx.writeBuffer());
const parsed=readExpenses(decoded.worksheets);
assert.equal(parsed.entries.get('07212345678').units,7180000);
assert.equal(parsed.entries.get('07212345678').paise,5410000);
assert.equal(parsed.entries.get('22912345678').units,18500000);
assert.equal(parsed.entries.get('09812345678').units,null);
assert.equal(parsed.entries.get('17612345678').units,null);
assert.throws(()=>readExpenses([]),/Expected Master/);
const exported=new ExcelJS.Workbook();
const ledgerSheet=exported.addWorksheet('Ledger');
ledgerSheet.addRow(['MAWB','Date','Flight','EIA origin','Courier','Bags','Kg','Shift UT','Loader','C Loader','15%','Driver','Other','Total expense ₹','Remarks']);
ledgerSheet.addRow(['07212345678','29-Dec-2026','GF-130','BAH','Example',31,718]);
ledgerSheet.addRow(['09812345678','27-Dec-2026','AI 916','DXB','Example',10,500,9000,600,500,0,1500,42500,54100,'Ignored']);
const original=new ExcelJS.Workbook();
await original.xlsx.load(await exported.xlsx.writeBuffer());
const ledgerData=readExpenses(original.worksheets);
assert.equal(ledgerData.entries.size,1);
assert.equal(ledgerData.entries.get('09812345678').paise,5410000);
assert.equal(ledgerData.entries.get('09812345678').units,5000000);
console.log('Import expense workbook and allocation tests passed');

const days=shipment('06512345678',2450,[1271,1179]);
days.data.partShipments.forEach((part,i)=>Object.assign(part,{
  arrivalIsActual:true,status:'ARRIVED',arrivalDate:i?'2026-12-23':'2026-12-21'
}));
function allocateDays(...lines){
  const page=new ExcelJS.Workbook().addWorksheet('Ledger');
  page.addRow(['MAWB','kg','Total expense ₹']);
  for(const line of lines)page.addRow([days.awb,...line]);
  return planExpenses(readExpenses([page]),[days],physicalImportProfitRows);
}
const oneDay=allocateDays([1179,1234.56],[1179,1234.56]);
assert.equal(oneDay.summary.parts,1);
assert.equal(oneDay.summary.duplicates,1);
assert.equal(oneDay.summary.mismatches.length,0);
assert.equal(oneDay.updates[0].partial,true);
assert.deepEqual(oneDay.updates[0].amounts,{'06512345678::P1':123456});
const twoDays=allocateDays([1271,3500],[1179,2400]);
assert.equal(twoDays.summary.masters,1);
assert.equal(twoDays.summary.allocated,590000);
assert.deepEqual(twoDays.updates[0].amounts,{'06512345678::P0':350000,'06512345678::P1':240000});
assert.equal(allocateDays([2450,24500],[1179,2400]).updates.length,0);
assert.equal(allocateDays([1178,1000]).summary.unallocated,100000);
assert.equal(allocateDays([2450,24500]).summary.parts,2);
days.data.partShipments[0].weight=1179;
assert.equal(allocateDays([1179,2400]).updates.length,0);
console.log('Different-day expense tests passed');
