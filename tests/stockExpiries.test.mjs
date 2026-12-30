import test from 'node:test';
import assert from 'node:assert/strict';
import {upcomingExpiries as lookup,expiryLabel,listedOptions} from '../lib/stockExpiries.mjs';
const upcomingExpiries=(provider,exchange,symbol,date,wanted)=>lookup(provider,exchange,symbol,date,wanted,async()=>new Map());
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
test('listed January options work without a future-year historical API request',async()=>{
  const csv=['name,underlying_symbol,exchange,expiry_date,instrument_type,segment',
    ...['CE','PE'].flatMap(side=>['2026-12-29','2027-01-12','2027-01-05'].map(d=>'"Index, test",NIFTY,NSE,'+d+','+side+',FNO')),
    ',NIFTY,NSE,2026-12-31,CE,FNO',',NIFTY,BSE,2026-12-31,PE,FNO',
    ',BANKNIFTY,NSE,2026-12-31,PE,FNO',',NIFTY,NSE,2026-12-31,FUT,FNO'].join('\n');
  const dates=await lookup(async()=>{throw Error('HTTP 400')},'NSE','NIFTY',today,'',async()=>listedOptions(csv));
  assert.deepEqual(dates,['2027-01-05','2027-01-12']);
});
