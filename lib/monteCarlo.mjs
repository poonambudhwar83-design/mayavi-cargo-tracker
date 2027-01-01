const minutes=r=>Math.floor((r.opened+19800000)/60000)%1440;
export const setups=[
  ['All entries',()=>true],
  ['Early Entry',r=>r.setup==='Early · Early Entry'],
  ['Early Momentum',r=>r.setup==='Early · Early Momentum'],
  ['Confirmed',r=>r.setup.startsWith('CONFIRMED')],
  ['Conditional ask',r=>r.setup.startsWith('CONDITIONAL_ASK')],
  ['CE only',r=>r.side==='CE'],['PE only',r=>r.side==='PE'],
  ['Before 11 AM',r=>minutes(r)<660],
  ['11 AM – 1 PM',r=>minutes(r)>=660&&minutes(r)<780],
  ['From 1 PM',r=>minutes(r)>=780],
  ['T1 reward ≥ risk',r=>r.t1-r.entry>=r.entry-r.stop],
  ['T1 reward ≥ 1.5× risk',r=>r.t1-r.entry>=1.5*(r.entry-r.stop)]
];

export function sample(history,day,symbol,days,mode){
  const start=Date.parse(day)-(days-1)*86400000;
  const pool=history.filter(r=>(!symbol||r.symbol===symbol)&&r.day<=day&&Date.parse(r.day)>=start);
  const rows=[];
  for(const r of pool){
    if(r.gap||r.status==='UNVERIFIED'||!(r.entry>r.stop&&r.stop>0&&r.t1>r.entry))continue;
    const exit=mode==='recorded'?r.exit:r.hit?r.t1:['SL','STOP'].includes(r.status)?r.stop:r.exit;
    if(!Number.isFinite(exit)||exit<0)continue;
    rows.push({...r,change:(exit-r.entry)/r.entry,risk:(r.entry-r.stop)/r.entry});
  }
  return {rows:rows.sort((a,b)=>a.opened-b.opened),excluded:pool.length-rows.length};
}

// Resample historical option returns with replacement, capped at available equity.
// Repeatable draws let users compare sizing changes under the same scenarios.
export function simulate(rows,{cash,risk,steps,runs,cost,seed=42},chart=false){
  if(rows.length<5)return null;
  let state=seed>>>0;
  const pick=()=>Math.floor(((state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296)*rows.length);
  const returns=rows.map(r=>Math.min(1,risk/100/r.risk)*r.change);
  const end=[],drawdowns=[],paths=chart?Array.from({length:steps+1},()=>[]):null;
  let losses=0;
  for(let i=0;i<runs;i++){
    let equity=cash,high=cash,dd=0;
    if(chart)paths[0].push(equity);
    for(let t=1;t<=steps;t++){
      const ret=returns[pick()];
      equity=Math.max(0,equity*(1+ret)-cost);
      high=Math.max(high,equity);
      dd=Math.max(dd,1-equity/high);
      if(chart)paths[t].push(equity);
    }
    if(equity<cash)losses++;
    end.push(equity-cash);
    drawdowns.push(dd);
  }
  function band(a){
    a.sort((x,y)=>x-y);
    return [.05,.5,.95].map(p=>a[Math.floor((a.length-1)*p)]);
  }
  return {range:band(end),loss:losses/runs,dd:band(drawdowns)[2],curve:paths?.map(band)};
}

// Keep all trades of a session on the same side of the chronological split.
export function validation(rows){
  const days=[...new Set(rows.map(r=>r.day))].sort();
  const cutoff=days[Math.floor(days.length*.7)];
  function stats(items){
    const n=items.length;
    if(!n)return null;
    return {n,rate:items.filter(r=>r.change>0).length/n,
      mean:items.reduce((v,r)=>v+r.change/r.risk,0)/n};
  }
  const filters=[...setups,...['NIFTY','BANKNIFTY','MIDCPNIFTY','SENSEX'].map(k=>[k,r=>r.symbol===k])];
  return {cutoff,days:days.length,groups:filters.map(([name,test])=>{
    const group=rows.filter(test);
    return {name,full:stats(group),early:stats(group.filter(r=>r.day<cutoff)),late:stats(group.filter(r=>r.day>=cutoff))};
  }).filter(g=>g.full)};
}
