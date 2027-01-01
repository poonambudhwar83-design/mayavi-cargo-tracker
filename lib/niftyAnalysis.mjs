export const indices={
  SENSEX:{sessions:10,title:'SENSEX',spot:'SENSEX'},
  NIFTY:{id:1,symbol:'NSE-NIFTY',sessions:10,title:'NIFTY',spot:'NIFTY 50'},
  BANKNIFTY:{id:2,symbol:'NSE-BANKNIFTY',sessions:15,title:'Bank Nifty',spot:'NIFTY BANK'}
};
const ist = new Intl.DateTimeFormat('sv-SE', {
  timeZone:'Asia/Kolkata', dateStyle:'short', timeStyle:'medium'
});
export function market(now = new Date()) {
  const [date,time] = ist.format(now).split(' ');
  const weekday = isWeekday(date);
  return {date,time,live:weekday && time >= '09:15:00' && time < '15:30:00',
    closed:weekday && time >= '15:30:00'};
}

function isWeekday(date) {
  const day = new Date(date).getUTCDay();
  return day > 0 && day < 6;
}

function candleDate(value) {
  if (typeof value === 'number') value = new Date(value < 1e12 ? value*1000 : value);
  else if (typeof value === 'string' && /^\d{4}-\d\d-\d\d/.test(value)) {
    if (value.length === 10) return value;
    value = new Date(value.replace(' ','T') + (/(Z|[+-]\d\d:?\d\d)$/.test(value)?'':'+05:30'));
  } else return null;
  return Number.isFinite(+value) ? market(value).date : null;
}

export function candles(raw, clock, intraday=false) {
  const days = new Map();
  for (const row of raw) {
    if (!Array.isArray(row)) throw Error('Invalid candle');
    const [stamp,open,high,low,close] = row;
    const date = candleDate(stamp);
    if (!date || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0,10)!==date)
      throw Error('Invalid date');
    if (!isWeekday(date) || date>clock.date) continue;
    if (intraday ? date!==clock.date || !clock.live : date===clock.date && !clock.closed) continue;
    if (![open,high,low,close].every(v=>Number.isFinite(v) && v>0) ||
        high<Math.max(open,close) || low>Math.min(open,close) || days.has(date))
      throw Error('Invalid OHLC');
    days.set(date,{date,open,high,low,close});
  }
  return [...days.values()].sort((a,b)=>b.date.localeCompare(a.date));
}

const round = n=>Math.round(n*100)/100;
export function analyze(row, threshold=50) {
  const {open,high,low,close}=row;
  const net=round(close-open);
  return {...row,positive:round(high-open),negative:round(low-open),net,
    volatility:round(high-low),change:(close-open)/open*100,
    trend:net>threshold?'Bullish':net< -threshold?'Bearish':'Sideways'};
}

export function summary(rows,sessions=10) {
  if (rows.length!==sessions) return null;
  const count=t=>rows.filter(r=>r.trend===t).length;
  const sum=k=>round(rows.reduce((s,r)=>s+r[k],0));
  return {
    'Total Bullish Days':count('Bullish'),'Total Bearish Days':count('Bearish'),
    'Total Sideways Days':count('Sideways'),'Total Positive Points':sum('positive'),
    'Total Negative Points':sum('negative'),'Average Daily Volatility':Math.round(sum('volatility')*100)/(100*rows.length),
    'Maximum Daily Volatility':Math.max(...rows.map(r=>r.volatility)),'Total Net Points':sum('net')
  };
}

// Only aggregate a continuous series starting at the opening bell.
export function liveCandle(raw, clock, now) {
  const bars = raw.map(row=>{
    const stamp=row[0];
    const ms=typeof stamp==='number' ? (stamp<1e12?stamp*1000:stamp)
      : Date.parse(stamp.replace(' ','T')+(/(Z|[+-]\d\d:?\d\d)$/.test(stamp)?'':'+05:30'));
    return {ms,bar:candles([row],clock,true)[0]};
  }).filter(r=>r.bar).sort((a,b)=>a.ms-b.ms);
  const start=Date.parse(clock.date+'T09:15:00+05:30');
  if (!bars.length || bars.some(({ms},i)=>ms!==start+i*60000) ||
      now-bars.at(-1).ms>150000 || bars.at(-1).ms>now) return null;
  return {date:clock.date,open:bars[0].bar.open,close:bars.at(-1).bar.close,
    high:Math.max(...bars.map(r=>r.bar.high)),low:Math.min(...bars.map(r=>r.bar.low))};
}
