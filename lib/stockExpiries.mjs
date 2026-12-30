import { activeStockMarkets } from './stocksMarkets.mjs';

const masterURL='https://growwapi-assets.groww.in/instruments/instrument.csv';
let cached,loading;

export function listedOptions(csv){
  const rows=csv.split(/\r?\n/);
  const header=rows.shift().replace(/^\uFEFF/,'').split(',').map(x=>x.replaceAll('"','').trim());
  const columns=['exchange','segment','underlying_symbol','instrument_type','expiry_date'].map(k=>header.indexOf(k));
  if(columns.includes(-1))throw Error('Missing Groww instrument columns');
  const dates=new Map();
  for(const row of rows){
    if(!row.includes('NIFTY')&&!row.includes('SENSEX'))continue;
    const fields=row.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/);
    const [exchange,segment,symbol,side,date]=columns.map(i=>fields[i]?.replaceAll('"','').trim());
    if(segment!=='FNO'||!activeStockMarkets.includes(symbol)||!['CE','PE'].includes(side)||!validDate(date))continue;
    const key=exchange+':'+symbol;
    if(!dates.has(key))dates.set(key,new Map());
    const byDate=dates.get(key);
    byDate.set(date,(byDate.get(date)||0)|(side==='CE'?1:2));
  }
  return new Map([...dates].map(([key,byDate])=>[key,[...byDate].filter(([,sides])=>sides===3).map(([date])=>date).sort()]));
}

async function growwMaster(){
  if(cached&&Date.now()-cached.at<3600000)return cached.data;
  if(!loading)loading=(async()=>{
    const response=await fetch(masterURL,{cache:'no-store',signal:AbortSignal.timeout(12000)});
    if(!response.ok)throw Error('Groww instruments HTTP '+response.status);
    const data=listedOptions(await response.text());
    if(!data.size)throw Error('No Groww index options');
    cached={data,at:Date.now()};
    return data;
  })().finally(()=>{loading=null});
  return loading;
}

// Use the provider's exchange calendar, including holiday-adjusted expiries.
export async function upcomingExpiries(provider,exchange,symbol,today,wanted='',master=growwMaster){
  const year=Number(today.slice(0,4));
  // Historical expiries may reject a future calendar year even when
  // January contracts are already trading. Only use listed CE/PE pairs.
  if(activeStockMarkets.includes(symbol)){
    try{
      const listed=(await master()).get(exchange+':'+symbol)||[];
      const active=listed.filter(d=>d>=today&&Number(d.slice(0,4))<=year+1);
      if(active.length&&(!wanted||active.includes(wanted)))return active;
    }catch{
      console.warn('groww_index_calendar_unavailable',exchange,symbol);
    }
  }
  const load=async y=>{
    const result=await provider('/v1/historical/expiries',{exchange,underlying_symbol:symbol,year:y});
    return (result?.expiries||[]).filter(d=>validDate(d)&&d>=today);
  };
  const dates=await load(year);
  // Include January in the December selector even when December contracts remain.
  if(today.slice(5,7)==='12'||!dates.some(d=>d>today)||wanted?.startsWith(String(year+1)+'-')){
    try{dates.push(...await load(year+1));}
    catch(error){
      // A failed optional request must not hide a usable current-year contract.
      if(!dates.length||wanted?.startsWith(String(year+1)+'-')||/429/.test(error.message))throw error;
    }
  }
  return [...new Set(dates)].sort();
}

function validDate(value){
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
  const stamp=Date.parse(value);
  return Number.isFinite(stamp)&&new Date(stamp).toISOString().slice(0,10)===value;
}

export function expiryLabel(value){
  return validDate(value)?new Date(value).toLocaleDateString('en-GB',{
    day:'2-digit',month:'short',year:'numeric',timeZone:'UTC'
  }):'Awaiting Groww data';
}
