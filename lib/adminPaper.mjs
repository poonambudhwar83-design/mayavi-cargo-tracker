import {owner} from './personalAccounts.mjs';

export function permitted(session,user){
  return owner(session) && user?.is_active===true && user.role==='admin' &&
    !user.branch_scope && Number(user.session_version)===Number(session.sessionVersion??0);
}
export function validDay(day,today){
  return /^\d{4}-\d\d-\d\d$/.test(day) && day>='2000-01-01' && day<=today &&
    Number.isFinite(Date.parse(day)) && new Date(day).toISOString().startsWith(day);
}
export function normalize(r,today,closed){
  const p=r.plan;
  const status=r.status==='OPEN' && (r.day<today||closed)?'UNVERIFIED':r.status;
  const entry=Number(p?p.entry:r.entry);
  const exit=p?r.bid:r.exit_price;
  const decided=['T2','EOD','SL','STOP','TECH_EXIT','TIME_EXIT','TRAIL_EXIT'].includes(status);
  const points=decided && !r.gap && entry>0 && exit!=null && Number(exit)>=0
    ? Math.round((Number(exit)-entry)*100)/100 : null;
  return {day:r.day,symbol:r.symbol,side:p?p.side:r.side,strike:p?p.strike:r.strike,
    expiry:p?p.expiry:r.expiry,setup:p?'Early · '+(p.trigger||'Early Entry'):r.cohort+' · '+(r.strategy_version||'Original'),
    opened:p?Number(p.opened):Date.parse(r.opened_at),entry,stop:Number(p?p.stop:r.stop),
    t1:Number(p?p.t1:r.target1),t2:Number(p?p.t2:r.target2),
    hit:Boolean(r.hit)||status==='T2',status,gap:r.gap,exit:decided&&exit!=null?Number(exit):null,points};
}
export function summary(rows){
  const verified=rows.filter(r=>r.points!=null);
  const wins=verified.filter(r=>r.points>0).length;
  const total=verified.reduce((a,r)=>a+r.points,0);
  return {count:rows.length,open:rows.filter(r=>r.status==='OPEN').length,
    hits:rows.filter(r=>r.hit).length,t2:rows.filter(r=>r.status==='T2').length,
    n:verified.length,wins,rate:verified.length?wins*100/verified.length:null,
    mean:verified.length?total/verified.length:null,total:verified.length?total:null};
}

// Nearest neighbours by initial risk and reward relative to entry.
// Match only earlier sessions, never the candidate's exit or current market price.
export function estimate(row,history){
  const features=r=>[(r.entry-r.stop)/r.entry,(r.t1-r.entry)/r.entry,(r.t2-r.entry)/r.entry];
  const x=features(row);
  const matches=history.filter(r=>r.day<row.day && r.points!=null && !r.gap &&
    r.symbol===row.symbol && r.setup===row.setup && r.side===row.side)
    .map(r=>({r,d:Math.hypot(...features(r).map((v,i)=>v-x[i]))}))
    .filter(m=>Number.isFinite(m.d)).sort((a,b)=>a.d-b.d).slice(0,20).map(m=>m.r);
  const {n,rate,mean}=summary(matches);
  return {n,rate,mean,signal:n<10?'Insufficient history':mean>0&&rate>=60?'Paper watch':'Wait'};
}
