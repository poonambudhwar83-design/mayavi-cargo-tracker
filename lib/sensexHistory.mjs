import {market,candles} from './niftyAnalysis.mjs';

export const firstDay='2026-12-14';
export function sensexHistory(raw,daily,clock){
  const bars=new Map();
  for(const row of raw){
    const stamp=row[0];
    const ms=typeof stamp==='number'?(stamp<1e12?stamp*1000:stamp):
      Date.parse(stamp.replace(' ','T')+(/Z$|[+-]\d\d:?\d\d$/.test(stamp)?'':'+05:30'));
    if(!Number.isFinite(ms))continue;
    const date=market(new Date(ms)).date;
    if(date<firstDay||date>clock.date)continue;
    if(bars.has(ms))throw Error('Duplicate BSE interval');
    bars.set(ms,row);
  }
  const result=[];
  for(let i=0;i<daily.length-1;i++){
    const {date,close}=daily[i];
    if(date<firstDay)continue;
    const start=Date.parse(date+'T09:15:00+05:30');
    const session=Array.from({length:75},(_,j)=>bars.get(start+j*300000));
    if(session.some(r=>!r))continue;
    const valid=session.map(row=>candles([row],clock)[0]);
    if(valid.some(r=>!r))continue;
    const open=valid[0].open,high=Math.max(...valid.map(r=>r.high)),low=Math.min(...valid.map(r=>r.low));
    if(close>high||close<low)continue;
    result.push({date,open,high,low,close,previousClose:daily[i+1].close});
  }
  return result;
}
