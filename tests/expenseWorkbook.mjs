import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import {readExpenses} from '../lib/importExpenses.mjs';
import {loadExpenseWorkbook} from '../lib/expenseWorkbook.mjs';

const book=new ExcelJS.Workbook();
const sheet=book.addWorksheet('Ledger');
sheet.addRow(['MAWB','Date','Flight','EIA origin','Bags','kg','Courier','Shift UT','Loader','C Loader','15%','Driver','Other','Total expense ₹','Remarks']);
sheet.addRow(['07212345678','29-Dec-2026','GF-130','BAH',31,718,'X','','','','','','','','']);
sheet.addRow(['09812345678','27-Dec-2026','AI 916','DXB',28,1417,'X',9000,600,500,0,1500,42500,54100,'Ignored']);
sheet.addRow(['51412345678','','','',7,186,'','','','','',200,300,500,'']);
const original=await book.xlsx.writeBuffer();
const path='xl/worksheets/sheet1.xml';
async function fixture(transform){
  const zip=await JSZip.loadAsync(original);
  zip.file(path,transform(await zip.file(path).async('string')));
  return zip.generateAsync({type:'nodebuffer'});
}
const missingRows=await fixture(xml=>xml.replace(/<row r="\d+"/g,'<row'));
await assert.rejects(new ExcelJS.Workbook().xlsx.load(missingRows),/Invalid row number in model/);
console.log('Original ExcelJS failure reproduced');
const missingBoth=await fixture(xml=>xml.replace(/ r="[A-Z]*\d+"/g,''));
const sparse=await fixture(xml=>xml.replace(/<row r="\d+"/g,'<row').replace(/<row\b[^>]*>[\s\S]*?<\/row>/g,row=>row.includes('r="A2"')?'':row));
for(const bytes of [original,missingRows,missingBoth,sparse]){
  const workbook=await loadExpenseWorkbook(bytes,await JSZip.loadAsync(bytes));
  const {entries}=readExpenses(workbook.worksheets);
  assert.equal(entries.size,2);
  assert.deepEqual(entries.get('09812345678'),{awb:'09812345678',units:14170000,paise:5410000});
  assert.equal(entries.get('51412345678').paise,50000);
}
console.log('TaskFig Ledger A/F/N with blank expenses, sparse rows and optional row/cell references passed');
