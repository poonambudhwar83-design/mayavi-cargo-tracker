// Research only. Use the same timed observations and quantity on both sides.
export function price(raw,date,time,column=1){
  const target=Date.parse(date+'T'+time+':00+05:30');
  const matches=raw.filter(([value])=>{
    if(/^\d{10,13}$/.test(String(value))) return (value<1e12?value*1000:Number(value))===target;
    const stamp=String(value).replace(' ','T');
    return Date.parse(stamp+(/Z$|[+-]\d\d:?\d\d$/.test(stamp)?'':'+05:30'))===target;
  });
  const n=matches[0]?.[column];
  if(matches.length!==1||!Number.isFinite(n)||n<=0)throw Error('Missing or invalid price at '+time);
  return n;
}

export function setup(raw,date){
  const start=price(raw,date,'09:15'),signal=price(raw,date,'09:25',4);
  if(start===signal)return null;
  const up=signal>start,atm=Math.round(signal/50)*50,side=up?'PE':'CE';
  return {date,start,signal,trend:up?'Bullish':'Bearish',legs:[
    {strike:atm,side:up?'CE':'PE'}, {strike:atm,side},
    {strike:atm+(up?-100:100),side}
  ]};
}

export function contracts(csv,plan){
  const split=line=>line.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map(v=>v.trim().replace(/^"|"$/g,''));
  const lines=csv.split(/\r?\n/),header=split(lines.shift().replace(/^\uFEFF/,''));
  const dates=new Map();
  for(const line of lines){
    if(!line.includes('NIFTY'))continue;
    const fields=split(line),get=k=>fields[header.indexOf(k)];
    if(get('exchange')!=='NSE'||get('segment')!=='FNO'||get('underlying_symbol')!=='NIFTY')continue;
    const expiry=get('expiry_date'),side=get('instrument_type'),strike=Number(get('strike_price'));
    if(!/^\d{4}-\d\d-\d\d$/.test(expiry)||expiry<plan.date||!['CE','PE'].includes(side))continue;
    if(!dates.has(expiry))dates.set(expiry,[]);
    const i=plan.legs.findIndex(l=>l.strike===strike&&l.side===side);
    if(i>=0)dates.get(expiry)[i]={side,strike,key:get('groww_symbol'),qty:Number(get('lot_size'))};
  }
  const expiry=[...dates.keys()].sort()[0],legs=dates.get(expiry),qty=legs?.[0]?.qty;
  if(!Number.isInteger(qty)||qty<=0||![0,1,2].every(i=>legs[i]?.key&&legs[i].qty===qty))
    throw Error('Waiting for three matching Nifty contracts');
  return {...plan,expiry,qty,legs};
}

const round=n=>Math.round(n*100)/100;
export function settle(plan,bars){
  const legs=plan.legs.map((leg,i)=>({...leg,entry:price(bars[i],plan.date,'09:35'),exit:price(bars[i],plan.date,'15:15')}));
  const [buy,short,hedge]=legs,credit=round(short.entry-hedge.entry),width=Math.abs(short.strike-hedge.strike);
  if(credit<=0||credit>=width)throw Error('Invalid spread premium');
  return {...plan,legs,buy:round((buy.exit-buy.entry)*plan.qty),
    sell:round((credit-short.exit+hedge.exit)*plan.qty),
    buyRisk:round(buy.entry*plan.qty),sellRisk:round((width-credit)*plan.qty)};
}

export function stats(rows,key){
  if(!rows.length)return null;
  const values=rows.map(r=>r[key]),wins=values.filter(v=>v>0).length;
  return {wins,rate:round(100*wins/rows.length),losses:values.filter(v=>v<0).length,
    total:round(values.reduce((a,b)=>a+b,0)),worst:Math.min(0,...values),
    risk:Math.max(...rows.map(r=>r[key+'Risk']))};
}
