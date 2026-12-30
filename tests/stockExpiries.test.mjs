import test from 'node:test';
import assert from 'node:assert/strict';
import {upcomingExpiries,expiryLabel} from '../lib/stockExpiries.mjs';
const today='2026-12-30';
test('NIFTY can roll into January, skipping past and invalid contracts',async()=>{
  const dates=await upcomingExpiries(async(path,p)=>{
    assert.equal(path,'/v1/historical/expiries');
    assert.equal(p.underlying_symbol,'NIFTY');
    return {expiries:p.year===2026?['2026-12-29']:['2027-01-12','2027-01-05',null,'2027-02-30','2027-01-05']};
  },'NSE','NIFTY',today);
  assert.deepEqual(dates,['2027-01-05','2027-01-12']);
  assert.equal(expiryLabel(dates[0]),'05 Jan 2027');
});
test('same-day and December contracts remain ahead of January',async()=>{
  const dates=await upcomingExpiries(async(_,p)=>({expiries:p.year===2026?[today,'2026-12-31']:['2027-01-07']}),'BSE','SENSEX',today);
  assert.deepEqual(dates,[today,'2026-12-31','2027-01-07']);
});
test('missing January data cannot fabricate an expiry or suppress December',async()=>{
  const fetcher=async(_,p)=>{if(p.year===2027)throw Error('unavailable');return {expiries:['2026-12-31']}};
  assert.deepEqual(await upcomingExpiries(fetcher,'BSE','SENSEX',today),['2026-12-31']);
  await assert.rejects(upcomingExpiries(fetcher,'BSE','SENSEX',today,'2027-01-07'));
  assert.equal(expiryLabel(null),'Awaiting Groww data');
});
