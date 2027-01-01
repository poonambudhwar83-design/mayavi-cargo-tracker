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
  return {count:rows.length,priced:settled.length,t1:rows.filter(r=>r.result==='T1').length,
    sl:rows.filter(r=>r.result==='SL').length,profit:profit/100,loss:loss/100,
    net:settled.length?(profit+loss)/100:null};
}
