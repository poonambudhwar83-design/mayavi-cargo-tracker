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
