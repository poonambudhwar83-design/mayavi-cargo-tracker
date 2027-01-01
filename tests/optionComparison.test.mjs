import test from 'node:test';
import assert from 'node:assert/strict';
import {price,setup,contracts,settle,stats} from '../lib/optionComparison.mjs';
import {sensexHistory} from '../lib/sensexHistory.mjs';
import {gapRow} from '../lib/niftyArchive.mjs';

const date='2027-01-01';
const signal=n=>setup([[date+' 09:15:00',25000],[date+' 09:25:00',0,0,0,n]],date);
const bars=(a,b)=>[[date+' 09:35:00',a],[date+' 15:15:00',b]];
const csv='exchange,segment,underlying_symbol,expiry_date,instrument_type,strike_price,groww_symbol,lot_size\n'+
  ['CE,25050,A','PE,25050,B','PE,24950,C'].map(s=>'NSE,FNO,NIFTY,2027-01-05,'+s+',65').join('\n');
test('long call and bull put spread with same expiry and quantity',()=>{
 const plan=contracts(csv,signal(25051));
 assert.equal(plan.qty,65);
 const r=settle(plan,[bars(80,110),bars(100,50),bars(60,20)]);
 assert.deepEqual([r.buy,r.sell,r.buyRisk,r.sellRisk],[1950,650,5200,3900]);
 assert.throws(()=>contracts(csv.replace('C,65','C,50'),signal(25051)));
 assert.throws(()=>settle(plan,[bars(80,110),bars(100,50),bars(100,20)]));
});
test('bear call spread, flat signal, missed candle and win rate',()=>{
 const plan=signal(24957);
 assert.deepEqual(plan.legs.map(l=>l.strike+l.side),['24950PE','24950CE','25050CE']);
 assert.equal(signal(25000),null);
 assert.throws(()=>price(bars(1,2),date,'09:30'));
 const loss=settle({...plan,qty:65},[bars(60,20),bars(70,140),bars(40,70)]);
 assert.equal(loss.sell,-2600);
 assert.deepEqual(stats([loss,{sell:500,sellRisk:500}], 'sell'),{total:-2100,rate:50,wins:1,losses:1,worst:-2600,risk:4550});
 assert.equal(stats([],'buy'),null);
});
test('SENSEX requires all 75 bars and uses first open and previous close',()=>{
 const raw=Array.from({length:75},(_,i)=>[Date.parse('2026-12-14T09:15:00+05:30')+300000*i,80050,80100,80010,80020]);
 const read=x=>sensexHistory(x,[{date:'2026-12-14',close:80040},{date:'2026-12-11',close:80000}],{date,closed:false});
 assert.equal(gapRow(read(raw)[0]).gap,50);
 assert.equal(read(raw.slice(1)).length,0);
});
