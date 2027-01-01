import test from 'node:test';
import assert from 'node:assert/strict';
import {archiveRows,gapRow,parseReport,missingReports,reportUrl} from '../lib/niftyArchive.mjs';
import {analyze} from '../lib/niftyAnalysis.mjs';

test('December archive reconciles with prior NSE closes and keeps all sessions',()=>{
  const rows=archiveRows([]).reverse().map(gapRow);
  assert.equal(rows.length,13);
  let prior=25921.8;
  for(const row of rows) {
    assert.equal(row.previousClose,prior);
    prior=row.close;
  }
  assert.deepEqual(rows.map(r=>r.gap),[67.35,85.7,-109.45,-70.5,49.35,1.6,8.35,-55.6,-35.55,0.4,10.65,47.45,34.8]);
  const r=analyze(rows.at(-1));
  assert.deepEqual([r.positive,r.negative,r.net,r.volatility],[196.45,-68.35,196.45,264.8]);
  assert.equal(gapRow({open:123}).gap,null);
});
test('reports validate session and prices and recover missing days without truncation',()=>{
  const date='2027-01-01',csv='Nifty 50,01-01-2027,25310,25350,25200,25300,-9.9';
  assert.match(reportUrl(date),/01012027.csv$/);
  assert.throws(()=>parseReport(date,csv.replace('25350','25100')));
  assert.throws(()=>parseReport(date,csv.replace('01-01','02-01')));
  const row=parseReport(date,csv);
  assert.equal(archiveRows([row,row]).length,14);
  assert.deepEqual(missingReports({date:'2027-01-04',closed:false},[]),[date]);
  assert.deepEqual(missingReports({date:'2027-01-04',closed:true},[row]),['2027-01-04']);
});
