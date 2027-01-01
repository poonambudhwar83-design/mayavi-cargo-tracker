export const indices=['NIFTY','BANKNIFTY','MIDCPNIFTY','SENSEX'];

export function settlement(r,size){
  const lot=Number(r.lot||size);
  const qty=Number.isSafeInteger(lot)&&lot>0&&lot<=100000?lot*r.lots:null;
  const stop=['SL','STOP'].includes(r.status);
  const result=r.hit?'T1':stop?'SL':r.status;
  const exit=r.hit?r.t1:stop?r.stop:r.exit;
  const points=exit!=null&&exit>=0&&r.entry>0?exit-r.entry:null;
  // Averaged entries can have fractional paise. Round once after all fills.
  const pnl=points!=null&&qty?Math.round(points*qty*100)/100:null;
  return {...r,result,exit,qty,points,pnl};
}

export function totals(rows){
  const settled=rows.filter(r=>r.pnl!=null);
  const profit=settled.reduce((n,r)=>n+Math.max(0,Math.round(r.pnl*100)),0);
  const loss=settled.reduce((n,r)=>n+Math.min(0,Math.round(r.pnl*100)),0);
  const stops=rows.filter(r=>r.result==='SL');
  const recovered=stops.filter(r=>r.afterStop?.at).length;
  const unknown=stops.filter(r=>!r.afterStop?.at&&r.afterStop?.state!=='miss').length;
  return {recovered,unknown,count:rows.length,priced:settled.length,t1:rows.filter(r=>r.result==='T1').length,
    sl:rows.filter(r=>r.result==='SL').length,profit:profit/100,loss:loss/100,
    net:settled.length?(profit+loss)/100:null};
}

// Positive amounts consume cash, negative amounts release it.
// When timestamps tie, fund purchases first to avoid assuming instant reuse.
export function capital(trades){
  const events=[];
  let gross=0,held=0,peak=0,required=0,used=0,peakAt=null,unknown=0,unreleased=0;
  for(const r of trades){
    const fills=r.fills?.length?r.fills:[{price:r.entry,at:r.opened}];
    if(!r.qty||fills.length!==r.lots||fills.some(f=>!(Number(f.price)>0)||!(Number(f.at)>0))){
      unknown++;
      continue;
    }
    let cost=0;
    for(const f of fills){
      const amount=Math.round(f.price*100)*r.qty/r.lots;
      cost+=amount;
      events.push({at:Number(f.at),cash:amount,basis:amount});
    }
    gross+=cost;
    const at=Number(r.hitAt||r.lastAt);
    if(r.exit!=null&&at>=Math.max(...fills.map(f=>Number(f.at)))){
      events.push({at,cash:-Math.round(r.exit*r.qty*100),basis:-cost});
    }else unreleased++;
  }
  events.sort((a,b)=>a.at-b.at||b.basis-a.basis);
  for(const e of events){
    held+=e.basis;
    used+=e.cash;
    if(used>required){required=used;peakAt=e.at;}
    peak=Math.max(peak,held);
  }
  return {gross:gross/100,peak:peak/100,required:unknown?null:required/100,peakAt,unknown,unreleased};
}

export function modelCards(algo,rows){
  if(!algo)return [];
  return [['Setups',rows.length],...['Paper watch','Wait','Insufficient history'].map(k=>[k,rows.filter(r=>r.model?.signal===k).length])];
}

export const brokerage=30;
export function statement(trades){
  const t=totals(trades);
  const fees=t.priced*brokerage;
  const after=t.net==null?null:(Math.round(t.net*100)-fees*100)/100;
  const result=t.count===0?'No trades':t.priced<t.count?'Partial':after>0?'Profit':after<0?'Loss':'Flat';
  return {...t,fees,after,result};
}

export function dailyBook(rows){
  const byDate=new Map();
  for(const r of rows){
    if(!byDate.has(r.day))byDate.set(r.day,[]);
    byDate.get(r.day).push(r);
  }
  return [...byDate.keys()].sort().reverse().map(day=>({day,...statement(byDate.get(day)),gap:byDate.get(day).some(r=>r.gap)}));
}
