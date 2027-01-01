import {normalize,estimate} from './adminPaper.mjs';
import {indices} from './t1Analysis.mjs';

export function prepareSignals(records,today){
  const rows=records.filter(r=>indices.includes(r.symbol)).map(r=>{
    const row=normalize(r,today,false);
    const exit=row.hit?row.t1:row.status==='SL'?row.stop:row.exit;
    const points=exit!=null&&!row.gap&&row.status!=='UNVERIFIED'?exit-row.entry:null;
    return {...row,id:String(r.id),points,hitAt:Number(r.hit)||null,
      quoteAt:Number(r.plan.quote)||null,lastAt:Number(r.last_ms),bid:Number(r.bid)||null,
      fills:r.plan.fills?.length||1};
  });
  const prior=rows.filter(r=>r.day<today);
  return rows.filter(r=>r.day===today).map(r=>({...r,model:estimate(r,prior)}));
}

export function decision(r,now){
  const clock=new Date(now+19800000).toISOString();
  const hm=clock.slice(11,16);
  const fresh=t=>Number.isFinite(t)&&t<=now+10000&&now-t<90000;
  const wait=reason=>({action:'WAIT',reason});
  if(r.day!==clock.slice(0,10))return wait('Outside today’s session');
  const exit=(reason,at,price)=>({action:fresh(at)?'EXIT':'CLOSED',reason,at,price});
  if(r.hit)return exit('T1 reached',r.hitAt,r.t1);
  if(r.status==='SL')return exit('Stop hit',r.lastAt,r.stop);
  if(r.status==='EOD')return exit('Time exit',r.lastAt,r.exit);
  if(r.status!=='OPEN')return wait('Unverified outcome');
  if(hm<'09:15'||hm>='15:30')return wait('Market closed · check pending exit');
  if(hm>='15:25')return {action:'EXIT',reason:'15:25 time limit · fill pending'};
  const observed=r.bid>0&&r.lastAt>r.opened;
  const stamp=observed?r.lastAt:r.quoteAt;
  if(r.gap||!fresh(stamp))return wait(r.gap?'Quote gap · verify position':'Quote stale · verify position');
  if(!(r.stop>0&&r.stop<r.entry&&r.entry<r.t1))return wait('Invalid levels');
  if(!fresh(r.opened)||r.fills>1||hm>='15:10')
    return {action:'HOLD',reason:'Existing paper position only · no new entry'};
  if(!fresh(r.quoteAt))return wait('Entry quote expired');
  if(r.model?.signal!=='Paper watch')
    return wait(r.model?.n>=10?'Prior results below threshold':'Fewer than 10 prior matches');
  return {action:'ENTRY',reason:'Fresh setup · limit at recorded entry'};
}
