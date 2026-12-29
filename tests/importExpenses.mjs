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
console.log('Import expense workbook and allocation tests passed');
