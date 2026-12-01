import {neon} from '@neondatabase/serverless';
import {createHash} from 'node:crypto';
import {accessToken,invalidateToken} from '../../../lib/personalGrowwAuth.js';
import {readSession} from '../../../lib/mayaviAuth.js';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export const maxDuration=60;
const json=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store'}});
async function get(path,params){const url=new URL('https://api.groww.in'+path);for(const [k,v] of Object.entries(params))url.searchParams.set(k,v);
 const auth=await accessToken();const r=await fetch(url,{headers:{Authorization:'Bearer '+auth,Accept:'application/json','X-API-VERSION':'1.0'},cache:'no-store',signal:AbortSignal.timeout(10000)});
 if(r.status===401)await invalidateToken(auth);if(!r.ok)throw Error('Groww historical HTTP '+r.status);
 const b=await r.json();if(b.status!=='SUCCESS')throw Error('Groww historical request not successful');return b.payload;
}

function timestamp(v){if(typeof v==='number'||(typeof v==='string'&&/^\d{10,13}$/.test(v))){const n=Number(v);return Number.isFinite(n)&&n>=1e9?n<1e12?n*1000:n:null;}if(typeof v!=='string'||!v)return null;const s=v.replace(' ','T');const t=Date.parse(/(?:Z|[+-]\d\d:\d\d)$/.test(s)?s:s+'+05:30');return Number.isFinite(t)?t:null;}

const months=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const key=r=>[r.market,r.expiry,Number(r.strike),r.option_type].join('|');
const cache=new Map();
const split=s=>(s.match(/("(?:[^"]|"")*"|[^,]*)(,|$)/g)||[]).filter((v,i,a)=>v!==''||i<a.length-1).map(v=>v.replace(/,$/,'').replace(/^"|"$/g,'').replace(/""/g,'"').trim());
async function instrumentMaster(rows){
 const wanted=new Set(rows.map(key)),out=new Map();
 const r=await fetch('https://growwapi-assets.groww.in/instruments/instrument.csv',{cache:'no-store',signal:AbortSignal.timeout(10000)});
 if(!r.ok)throw Error('Instrument master HTTP '+r.status);
 const lines=(await r.text()).split(/\r?\n/),headers=split(lines.shift()||'').map(x=>x.replace(/^\uFEFF/,''));
 if(!['exchange','underlying_symbol','expiry_date','strike_price','instrument_type','trading_symbol','groww_symbol'].every(k=>headers.includes(k)))throw Error('Instrument master format unavailable');
 for(const line of lines){if(!/NIFTY|SENSEX/.test(line))continue;const a=split(line),v=k=>a[headers.indexOf(k)],market=v('underlying_symbol'),expiry=v('expiry_date'),strike=v('strike_price'),option_type=v('instrument_type'),k=key({market,expiry,strike,option_type});
 if(wanted.has(k)&&v('exchange')===(market==='SENSEX'?'BSE':'NSE')&&v('groww_symbol'))out.set(k,{groww_symbol:v('groww_symbol'),trading_symbol:v('trading_symbol')});}
 return out;
}
async function readCandles(exchange,groww_symbol,trading_symbol,date){
 const start=String(Date.parse(date+'T09:15:00+05:30')/1000),end=String(Date.parse(date+'T15:30:00+05:30')/1000);
 const variants=[
 ['/v1/historical/candles',{exchange,groww_symbol,segment:'FNO',start_time:date+' 09:15:00',end_time:date+' 15:30:00',candle_interval:'5minute'}],
 ['/v1/historical/candles',{exchange,groww_symbol,segment:'FNO',start_time:start,end_time:end,candle_interval:'5minute'}]
 ];
 if(trading_symbol)variants.push(['/v1/historical/candle/range',{exchange,trading_symbol,segment:'FNO',start_time:date+' 09:15:00',end_time:date+' 15:30:00',interval_in_minutes:'5'}]);
 let last='No candles returned';
 for(const [path,params] of variants){try{const p=await get(path,params);if(Array.isArray(p?.candles)&&p.candles.length)return p;last='Empty candle response';}catch(e){last=String(e.message||'Historical request failed');if(/HTTP (401|403)|approval|authentication|not configured/.test(last))throw e;if(/HTTP 429/.test(last))throw e;}}
 throw Error(last);
}
async function high(r,date,closed,master){
 if(!['NIFTY','BANKNIFTY','SENSEX'].includes(r.market)||!['CE','PE'].includes(r.option_type)||!/^\d{4}-\d{2}-\d{2}$/.test(r.expiry)||!(Number(r.strike)>0))return null;
 const [year,month,day]=r.expiry.split('-');if(!months[Number(month)-1])return null;
 const exchange=r.market==='SENSEX'?'BSE':'NSE',meta=master.get(key(r)),groww_symbol=meta?.groww_symbol||[exchange,r.market,day+months[Number(month)-1]+year.slice(2),Number(r.strike),r.option_type].join('-');
 const ck=date+'|'+groww_symbol;if(cache.has(ck))return cache.get(ck);
 const p=await readCandles(exchange,groww_symbol,meta?.trading_symbol,date);
 const start=Date.parse(date+'T09:15:00+05:30'),end=Date.parse(date+'T15:30:00+05:30'),candles=new Map();
 for(const c of Array.isArray(p?.candles)?p.candles:[]){
 if(!Array.isArray(c)||c[2]==null||c[2]===''||!Number.isFinite(Number(c[2]))||Number(c[2])<0)continue;
 const t=timestamp(c[0]);if(t==null||t<start||t>=end||(t-start)%300000!==0||t>Date.now())continue;
 candles.set(t,Math.max(Number(c[2]),candles.get(t)??0));
 }
 if(!candles.size)throw Error('No valid session candle timestamps');
 const max=Math.max(...candles.values()),times=[...candles.entries()].filter(([,h])=>h===max).map(([t])=>t).sort((a,b)=>a-b);
 const result={high:Number(max.toFixed(2)),high_time:new Date(times[0]).toISOString(),high_interval_minutes:5,high_ties:times.length,complete:closed&&candles.size===75,candles:[...candles.entries()].sort((a,b)=>a[0]-b[0]).map(([t,h])=>[t,h]),session_closed:closed};
 if(result.complete){if(cache.size>=1000)cache.clear();cache.set(ck,result);}
 return result;
}
export async function GET(request){
 const session=readSession(request);if(session?.role!=='admin')return json({ok:false,error:'Admin access required'},403);
 const date=new URL(request.url).searchParams.get('date')||'',parsed=new Date(date+'T00:00:00Z'),today=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'});
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(parsed.getTime())||parsed.toISOString().slice(0,10)!==date||date>today)return json({ok:false,error:'Invalid date'},400);
 const url=process.env.DATABASE_URL||process.env.POSTGRES_URL||process.env.NEON_DATABASE_URL||process.env.DATABASE_URL_UNPOOLED;if(!url)return json({ok:false,error:'Database unavailable'},503);
 try{
 const sql=neon(url),rows=await sql`SELECT DISTINCT market,expiry::text,strike::text,option_type FROM mayavi_personal_trade_journal WHERE owner=${session.username} AND trade_date=${date}::date AND NOT deleted ORDER BY market,expiry::text,strike::text,option_type`;
 const closed=date<today||new Date().toLocaleTimeString('en-GB',{timeZone:'Asia/Kolkata',hour12:false})>='15:35:00',highs={};let missing=0,partial=0;
 await sql`CREATE TABLE IF NOT EXISTS mayavi_option_session_highs (trade_date date NOT NULL,contract_key text NOT NULL,data jsonb NOT NULL,updated_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(trade_date,contract_key))`;
 const stored=await sql`SELECT contract_key,data FROM mayavi_option_session_highs WHERE trade_date=${date}::date AND contract_key=ANY(${rows.map(key)}::text[])`;
 const saved=new Map(stored.map(r=>[r.contract_key,r.data]));
 for(const r of rows){const h=saved.get(key(r));if(h&&Array.isArray(h.candles)&&h.candles.length&&Number.isFinite(h.high))highs[key(r)]={...h,session_closed:closed};}
 const pending=rows.filter(r=>!highs[key(r)]?.complete),selected=pending.slice(0,32),errors={};
 if(selected.length){
 try{await accessToken();}catch(e){const reason=String(e.message||'Groww authentication failed');console.warn('personal_high_auth',reason);return json({ok:true,highs,warning:pending.length+' contract(s) awaiting full historical data: '+reason});}
 let master=new Map();try{master=await instrumentMaster(selected);}catch(e){console.warn('personal_high_master',String(e.message).slice(0,120));}
 const deadline=Date.now()+42000;
 for(let i=0;i<selected.length;i+=3){if(Date.now()>deadline)break;
 await Promise.all(selected.slice(i,i+3).map(async r=>{const k=key(r);try{
 const h=await high(r,date,closed,master);if(!h){errors[k]='Contract not supported';return;}
 const old=highs[k];
 if(old&&!old.complete){
 const merged=new Map(old.candles);for(const [t,v] of h.candles)merged.set(t,Math.max(v,merged.get(t)??v));
 h.candles=[...merged.entries()].sort((a,b)=>a[0]-b[0]);
 const max=Math.max(...merged.values()),times=h.candles.filter(([,v])=>v===max).map(([t])=>t);
 h.high=Number(max.toFixed(2));h.high_time=new Date(times[0]).toISOString();h.high_ties=times.length;
 h.complete=closed&&merged.size===75;
 }
 highs[k]=h;
 await sql`INSERT INTO mayavi_option_session_highs(trade_date,contract_key,data) VALUES(${date}::date,${k},${JSON.stringify(h)}::jsonb) ON CONFLICT(trade_date,contract_key) DO UPDATE SET data=EXCLUDED.data,updated_at=now() WHERE NOT COALESCE((mayavi_option_session_highs.data->>'complete')::boolean,false) AND (COALESCE((EXCLUDED.data->>'complete')::boolean,false) OR jsonb_array_length(EXCLUDED.data->'candles')>=jsonb_array_length(mayavi_option_session_highs.data->'candles'))`;
 }catch(e){errors[k]=String(e.message||'Historical request failed').slice(0,120);}}));
 }
 }
 missing=rows.filter(r=>!highs[key(r)]).length;partial=rows.filter(r=>highs[key(r)]&&!highs[key(r)].complete).length;
 console.info('personal_option_highs',JSON.stringify({date,contracts:rows.length,received:Object.keys(highs).length,missing,partial,errors}));
 return json({ok:true,highs,warning:[missing?missing+' contract(s) high pending: '+([...new Set(Object.values(errors))].join('; ')||'request limit or history unavailable')+'.':'',partial?partial+' contract(s) have incomplete candle coverage; observed highs are marked.':''].filter(Boolean).join(' ')});
 }catch{return json({ok:false,error:'Historical premium unavailable'},502);}
}
