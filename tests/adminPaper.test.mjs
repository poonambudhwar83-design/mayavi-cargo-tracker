import assert from 'node:assert/strict';
import {permitted,validDay,summary,normalize,estimate} from '../lib/adminPaper.mjs';

const admin={role:'admin',username:'admin',sessionVersion:3};
const user={role:'admin',session_version:3,is_active:true};
assert.equal(permitted(admin,user),true);
for(const other of [null,{...admin,role:'employee'},{...admin,username:'other'},{...admin,branchScope:'STOCKS'}])
  assert.equal(permitted(other,user),false);
for(const patch of [{role:'employee'},{is_active:false},{session_version:4},{branch_scope:'STOCKS'}])
  assert.equal(permitted(admin,{...user,...patch}),false);
const today='2026-03-01';
assert.equal(validDay(today,today),true);
for(const d of ['2026-02-29','2026-03-02','wrong',null])assert.equal(validDay(d,today),false);
const trade={day:today,symbol:'NIFTY',side:'CE',entry:'100',stop:95,target1:105,target2:110,status:'T2',exit_price:'110'};
const win=normalize(trade,today,false);
const open=normalize({...trade,status:'OPEN',hit:true},today,false);
const gap=normalize({...trade,gap:true},today,false);
const loss=normalize({day:today,plan:{entry:100},status:'SL',bid:95},today,false);
const report=summary([win,loss,gap,open]);
assert.equal(report.total,5);
assert.equal(report.hits,3);
assert.equal(report.rate,50);
assert.equal(summary([open]).rate,null);
assert.equal(normalize({...trade,status:'OPEN'},today,true).status,'UNVERIFIED');
const prior=Array.from({length:10},()=>({...win,day:'2026-02-26'}));
assert.equal(estimate(open,[...prior.slice(1),win,{...prior[0],side:'PE'}]).signal,'Insufficient history');
assert.equal(estimate(open,prior).signal,'Paper watch');
assert.equal(estimate(open,prior.map(r=>({...r,points:-1}))).signal,'Wait');
assert.equal(estimate(open,[...prior,...prior,...prior]).n,20);

import {settlement,totals,indices} from '../lib/t1Analysis.mjs';
const sample={entry:100,t1:110,stop:95,lots:1,lot:25,status:'SL',exit:94};
const first=settlement({...sample,hit:true});
const stopped=settlement(sample);
assert.equal(first.pnl,250);
assert.equal(first.result,'T1');
assert.equal(stopped.pnl,-125);
assert.equal(settlement({...sample,status:'T2',hit:true,exit:130}).pnl,250);
assert.equal(settlement({...sample,entry:301/3,lots:3,hit:true}).pnl,725);
assert.equal(settlement({...sample,lot:null}).pnl,null);
assert.equal(settlement({...sample,lot:null},30).pnl,-150);
const pending=settlement({...sample,status:'OPEN',exit:null});
assert.equal(pending.pnl,null);
assert.equal(settlement({...sample,status:'OPEN',exit:null,hit:true}).pnl,250);
assert.equal(totals([first,stopped,pending]).net,125);
assert.equal(totals([first,stopped,pending]).priced,2);
assert.equal(totals([pending]).net,null);
assert.equal(indices.join(','),'NIFTY,BANKNIFTY,MIDCPNIFTY,SENSEX');

import {capital} from '../lib/t1Analysis.mjs';
const buy={entry:100,opened:10,exit:95,lastAt:20,lots:1,qty:10};
assert.equal(capital([buy,{...buy,opened:30,lastAt:40}]).required,1050);
assert.equal(capital([buy,{...buy,opened:15,lastAt:40}]).required,2000);
assert.equal(capital([buy,{...buy,opened:20,lastAt:40}]).required,2000);
assert.equal(capital([{...buy,exit:110,hitAt:12},{...buy,opened:15}]).required,1000);
assert.equal(capital([{...buy,qty:null}]).required,null);
assert.equal(capital([{...buy,exit:null},{...buy,opened:30}]).required,2000);
const multi={...buy,lots:2,qty:20,fills:[{price:100,at:10},{price:90,at:19}]};
assert.equal(capital([multi]).required,1900);
assert.equal(capital([multi]).gross,1900);
assert.equal(capital([multi]).peak,1900);

import {modelCards} from '../lib/t1Analysis.mjs';
assert.equal(modelCards(false,[sample,first,stopped]).length,0);
assert.equal(modelCards(true,[{model:{signal:'Wait'}}])[2][1],1);
import {statement,dailyBook} from '../lib/t1Analysis.mjs';
const session=Array.from({length:53},(_,i)=>({day:today,pnl:i===0?55043:i===1?-50082.25:0}));
assert.equal(statement(session).fees,1590);
assert.equal(statement(session).after,3370.75);
assert.equal(statement([pending]).after,null);
assert.equal(statement([pending,first]).result,'Partial');
assert.equal(statement([{pnl:29}]).result,'Loss');
assert.equal(statement([{pnl:30}]).result,'Flat');
assert.equal(statement([{pnl:250,lots:3}]).after,220);
const book=dailyBook([...session,{day:'2026-02-27',pnl:-10}]);
assert.equal(book.length,2);
assert.equal(book[0].day,today);
assert.equal(book[1].after,-40);
import {resolveUnits} from '../lib/paperUnits.mjs';
const contracts=['cached','fresh','fresh','missing'].map(key=>({key,expiry:'2026-02-28'}));
let savedUnits=[];
await resolveUnits(async (q,...args)=>{
 if(q[0].includes('SELECT contract'))return [{contract:'cached',expiry:'2026-02-28',units:15}];
 if(q[0].includes('INSERT INTO'))savedUnits=JSON.parse(args[1]);
},'admin',contracts,async (s,e,k)=>k==='fresh'?25:null);
assert.deepEqual(contracts.map(r=>r.lot),[15,25,25,null]);
assert.equal(savedUnits.length,1);

import {prepareSignals,decision} from '../lib/tradeSignals.mjs';
const now=Date.parse('2026-03-02T10:00:00+05:30');
const record={id:1,day:'2026-03-02',symbol:'NIFTY',plan:{side:'CE',entry:100,stop:95,t1:105,t2:110,opened:now-20000,quote:now-21000},status:'OPEN',last_ms:now-20000};
const past=Array.from({length:10},(_,i)=>({...record,id:i+2,day:'2026-02-27',status:'SL',hit:now-86400000,bid:95}));
const [signal]=prepareSignals([...past,record],record.day);
assert.equal(decision(signal,now).action,'ENTRY');
assert.equal(decision(prepareSignals([record],record.day)[0],now).action,'WAIT');
assert.equal(decision({...signal,gap:true},now).action,'WAIT');
assert.equal(decision(signal,now+100000).action,'WAIT');
assert.equal(decision({...signal,bid:101,lastAt:now+99000},now+100000).action,'HOLD');
assert.equal(decision({...signal,hit:true,hitAt:now,status:'SL'},now).reason,'T1 reached');
assert.equal(decision({...signal,status:'SL'},now).action,'EXIT');
assert.equal(decision({...signal,status:'SL'},now+100000).action,'CLOSED');
assert.equal(decision(signal,now+325*60000).action,'EXIT');
assert.equal(decision(signal,now+330*60000).action,'WAIT');

import {postStopQuote,stopReviews} from '../lib/afterStop.mjs';
const stoppedRow={...record,status:'SL',contract:'abc',contract_key:'abc',last_ms:now-10000};
const later={key:'abc',quoteTime:now,bid:105,ask:106};
assert.equal(postStopQuote(stoppedRow,later,now).hit,now);
assert.equal(postStopQuote(stoppedRow,{...later,bid:104},now).hit,null);
for(const patch of [{quoteTime:now-10000},{quoteTime:now+86400000},{key:'other'},{ask:90}]){
  assert.equal(postStopQuote(stoppedRow,{...later,...patch},now),null);
}
assert.equal(postStopQuote({...stoppedRow,hit_ms:now-30000},later,now),null);
const laterRow={...stoppedRow,id:2,last_ms:now,status:'T2',bid:106};
const reviews=await stopReviews(async()=>[],[stoppedRow,laterRow]);
assert.equal(reviews.get('1').at,now);
const after=statement([stopped,{...stopped,afterStop:reviews.get('1')},first]);
assert.equal(after.recovered,1);
assert.equal(after.sl,2);
assert.equal(after.unknown,1);
assert.equal(after.after,-90);

import {instrument,reviewCandles,backfillStops} from '../lib/stopHistory.mjs';
const end=Date.parse('2026-03-02T15:30:00+05:30');
const stopCase={...stoppedRow,last_ms:end-155000,plan:{...record.plan,expiry:'2026-03-05',strike:25250}};
const candles=[3,2,1].map(i=>[new Date(end-i*60000).toISOString(),95,100,90,96]);
assert.equal(instrument(stopCase).groww_symbol,'NSE-NIFTY-05Mar26-25250-CE');
assert.equal(instrument({...stopCase,symbol:'SENSEX'}).exchange,'BSE');
assert.equal(reviewCandles(stopCase,candles).state,'miss');
assert.equal(reviewCandles(stopCase,[]).state,'empty');
assert.equal(reviewCandles(stopCase,candles.slice(1)).state,'gaps');
candles[0][2]=110;
assert.equal(reviewCandles(stopCase,candles).state,'ambiguous');
candles[1][2]=105;
assert.equal(reviewCandles(stopCase,candles).at,end-120000);
const savedHistory=[];
const historyResult=await backfillStops(async(q,...args)=>{
 if(q[0].includes('SELECT b.id'))return [stopCase,{...stopCase,id:5}];
 if(q[0].includes('INSERT INTO'))savedHistory.push(...JSON.parse(args[0]));
},stopCase.day,async params=>{assert.equal(params.candle_interval,'1minute');return candles});
if(Date.now()>end+60000){
 assert.equal(historyResult.hits,2);
 assert.equal(savedHistory.length,2);
}
const earlierStop={...stopCase,last_ms:end-420000};
const wideBars=[[new Date(end-600000).toISOString(),90,95,80,92],[new Date(end-300000).toISOString(),92,105,91,100]];
assert.equal(reviewCandles(earlierStop,[],wideBars).interval,5);
assert.equal(reviewCandles(stopCase,[],wideBars).state,'empty');
wideBars[1][2]=100;
assert.equal(reviewCandles(earlierStop,[],wideBars).state,'miss');
