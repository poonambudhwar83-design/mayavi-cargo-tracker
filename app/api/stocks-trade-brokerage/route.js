import {neon} from '@neondatabase/serverless';
import {createHash} from 'node:crypto';
import {readSession} from '../../../lib/mayaviAuth.js';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export const maxDuration=60;
const json=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store'}});
const sizes={NIFTY:65,BANKNIFTY:30,SENSEX:20};
const today=()=>new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'});
let token=null,until=0,job=null;
async function accessToken(){
 if(token&&Date.now()<until)return token;
 if(job)return job;
 job=(async()=>{const key=process.env.GROWW_API_KEY,secret=process.env.GROWW_API_SECRET;if(!key||!secret)throw Error('Groww API is not configured');
 const timestamp=String(Math.floor(Date.now()/1000)),checksum=createHash('sha256').update(secret+timestamp).digest('hex');
 const r=await fetch('https://api.groww.in/v1/token/api/access',{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({key_type:'approval',checksum,timestamp}),cache:'no-store',signal:AbortSignal.timeout(10000)});
 if(!r.ok)throw Error('Groww authentication HTTP '+r.status+' — check daily approval');
 const b=await r.json();if(!b.token||b.isActive===false)throw Error('Groww approval pending');
 token=b.token;const raw=String(b.expiry||'').replace(' ','T'),expiry=Date.parse(/(?:Z|[+-]\d\d:\d\d)$/.test(raw)?raw:raw+'+05:30');until=Number.isFinite(expiry)&&expiry>Date.now()+30000?Math.min(expiry-30000,Date.now()+21600000):Date.now()+300000;return token;
 })().finally(()=>{job=null});return job;
}
async function get(path,params){const url=new URL('https://api.groww.in'+path);for(const [k,v] of Object.entries(params))url.searchParams.set(k,v);
 const r=await fetch(url,{headers:{Authorization:'Bearer '+await accessToken(),Accept:'application/json','X-API-VERSION':'1.0'},cache:'no-store',signal:AbortSignal.timeout(10000)});
 if(r.status===401){token=null;until=0;}if(!r.ok)throw Error('Groww order history HTTP '+r.status);
 const b=await r.json();if(b.status!=='SUCCESS')throw Error('Groww did not return successful order history');return b.payload;
}
const split=s=>(s.match(/("(?:[^"]|"")*"|[^,]*)(,|$)/g)||[]).filter((v,i,a)=>v!==''||i<a.length-1).map(v=>v.replace(/,$/,'').replace(/^"|"$/g,'').replace(/""/g,'"').trim());
async function instruments(wanted){const r=await fetch('https://growwapi-assets.groww.in/instruments/instrument.csv',{cache:'no-store',signal:AbortSignal.timeout(12000)});if(!r.ok)throw Error('Instrument master unavailable');
 const lines=(await r.text()).split(/\r?\n/),h=split(lines.shift()||'').map(x=>x.replace(/^\uFEFF/,'')),keys=['exchange','trading_symbol','underlying_symbol','expiry_date','instrument_type','strike_price','lot_size','segment','groww_symbol'];
 if(keys.some(k=>!h.includes(k)))throw Error('Instrument master columns unavailable');
 const map=new Map();
 for(const line of lines){if(!line.includes('NIFTY')&&!line.includes('SENSEX'))continue;const a=split(line),v=k=>a[h.indexOf(k)],key=v('exchange')+'|'+v('trading_symbol');if(!wanted.has(key)||v('segment')!=='FNO')continue;
 const market=v('underlying_symbol'),expiry=v('expiry_date'),option_type=v('instrument_type'),strike=Number(v('strike_price')),lot_size=Number(v('lot_size'));
 if(Object.hasOwn(sizes,market)&&['CE','PE'].includes(option_type)&&/^\d{4}-\d{2}-\d{2}$/.test(expiry)&&strike>0&&lot_size===sizes[market])map.set(key,{market,expiry,option_type,strike,lot_size,groww_symbol:v('groww_symbol')});
 }return map;
}
function timestamp(v){if(typeof v==='number'||(typeof v==='string'&&/^\d{10,13}$/.test(v))){const n=Number(v);return Number.isFinite(n)&&n>=1e9?n<1e12?n*1000:n:null;}if(typeof v!=='string'||!v)return null;const s=v.replace(' ','T');const t=Date.parse(/(?:Z|[+-]\d\d:\d\d)$/.test(s)?s:s+'+05:30');return Number.isFinite(t)?t:null;}

const key=r=>[r.market,r.expiry,Number(r.strike),r.option_type].join('|');
export async function GET(request){
 const session=readSession(request);if(session?.role!=='admin')return json({ok:false,error:'Admin access required'},403);
 const date=new URL(request.url).searchParams.get('date')||'',parsed=new Date(date+'T00:00:00Z');
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(parsed.getTime())||parsed.toISOString().slice(0,10)!==date||date>today())return json({ok:false,error:'Invalid date'},400);
 const url=process.env.DATABASE_URL||process.env.POSTGRES_URL||process.env.NEON_DATABASE_URL||process.env.DATABASE_URL_UNPOOLED;if(!url)return json({ok:false,error:'Database unavailable'},503);
 try{
 const sql=neon(url),owner=session.username;
 await sql`CREATE TABLE IF NOT EXISTS mayavi_personal_brokerage_orders(owner text NOT NULL,trade_date date NOT NULL,market text NOT NULL,expiry date NOT NULL,strike numeric(12,2) NOT NULL,option_type text NOT NULL,buy_qty bigint NOT NULL,sell_qty bigint NOT NULL,order_count integer NOT NULL,PRIMARY KEY(owner,trade_date,market,expiry,strike,option_type))`;
 let warning='';
 if(date===today()){
 try{
 const orders=new Map();let complete=false;
 for(let page=0;page<10;page++){const p=await get('/v1/order/list',{segment:'FNO',page,page_size:100});if(!Array.isArray(p?.order_list))throw Error('Order list unavailable');
 for(const o of p.order_list){if(Number(o.filled_quantity)>0){if(!o.groww_order_id)throw Error('Missing order ID');const t=timestamp(o.exchange_time||o.created_at),d=String(o.trade_date||'').slice(0,10)||(t?new Date(t).toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'}):'');if(d!==date)throw Error('Order date not verified');const qty=Number(o.filled_quantity),side=String(o.transaction_type);if(!Number.isInteger(qty)||qty<=0||!['BUY','SELL'].includes(side))throw Error('Order quantity or side unavailable');orders.set(String(o.groww_order_id),{symbol:String(o.trading_symbol||''),exchange:String(o.exchange||''),qty,side});}}
 if(p.order_list.length<100){complete=true;break;}}
 if(!complete)throw Error('Incomplete order list');
 const master=orders.size?await instruments(new Set([...orders.values()].map(o=>o.exchange+'|'+o.symbol))):new Map();
 const groups=new Map();
 for(const o of orders.values()){const m=master.get(o.exchange+'|'+o.symbol);if(!m){if(/^(NIFTY|BANKNIFTY|SENSEX)/i.test(o.symbol))throw Error('Index contract not verified');continue;}const k=key(m),g=groups.get(k)||{...m,buy:0,sell:0,count:0};g.count++;g[o.side==='BUY'?'buy':'sell']+=o.qty;groups.set(k,g);}
 // Save only verified broker counts; one charge per distinct executed order, not per fill or lot.
 for(const g of groups.values())await sql`INSERT INTO mayavi_personal_brokerage_orders(owner,trade_date,market,expiry,strike,option_type,buy_qty,sell_qty,order_count) VALUES(${owner},${date}::date,${g.market},${g.expiry}::date,${g.strike},${g.option_type},${g.buy},${g.sell},${g.count}) ON CONFLICT(owner,trade_date,market,expiry,strike,option_type) DO UPDATE SET buy_qty=EXCLUDED.buy_qty,sell_qty=EXCLUDED.sell_qty,order_count=EXCLUDED.order_count`;
 }catch{warning='Latest Groww order count unavailable; previously saved counts, if matching, are used.';}
 }
 const saved=await sql`SELECT market,expiry::text,strike::text,option_type,buy_qty::text,sell_qty::text,order_count FROM mayavi_personal_brokerage_orders WHERE owner=${owner} AND trade_date=${date}::date`;
 const journal=await sql`SELECT market,expiry::text,strike::text,option_type,sum(lots::bigint*lot_size::bigint)::text AS qty FROM mayavi_personal_trade_journal WHERE owner=${owner} AND trade_date=${date}::date AND NOT deleted GROUP BY market,expiry,strike,option_type`;
 const charges={};for(const j of journal){const o=saved.find(s=>key(s)===key(j));if(o&&Number(o.buy_qty)===Number(j.qty)&&Number(o.sell_qty)===Number(j.qty))charges[key(j)]={orders:o.order_count,brokerage:o.order_count*20};}
 return json({ok:true,charges,warning});
 }catch{return json({ok:false,error:'Brokerage data unavailable'},502);}
}
