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
 const lines=(await r.text()).split(/\r?\n/),h=split(lines.shift()||'').map(x=>x.replace(/^\uFEFF/,'')),keys=['exchange','trading_symbol','underlying_symbol','expiry_date','instrument_type','strike_price','lot_size','segment'];
 if(keys.some(k=>!h.includes(k)))throw Error('Instrument master columns unavailable');
 const map=new Map();
 for(const line of lines){if(!line.includes('NIFTY')&&!line.includes('SENSEX'))continue;const a=split(line),v=k=>a[h.indexOf(k)],key=v('exchange')+'|'+v('trading_symbol');if(!wanted.has(key)||v('segment')!=='FNO')continue;
 const market=v('underlying_symbol'),expiry=v('expiry_date'),option_type=v('instrument_type'),strike=Number(v('strike_price')),lot_size=Number(v('lot_size'));
 if(Object.hasOwn(sizes,market)&&['CE','PE'].includes(option_type)&&/^\d{4}-\d{2}-\d{2}$/.test(expiry)&&strike>0&&lot_size===sizes[market])map.set(key,{market,expiry,option_type,strike,lot_size});
 }return map;
}
function timestamp(v){if(typeof v!=='string'||!v)return null;const s=v.replace(' ','T');const t=Date.parse(/(?:Z|[+-]\d\d:\d\d)$/.test(s)?s:s+'+05:30');return Number.isFinite(t)?t:null;}
function stableId(key){const h=createHash('sha256').update(key).digest('hex').slice(0,32);return h.slice(0,8)+'-'+h.slice(8,12)+'-'+h.slice(12,16)+'-'+h.slice(16,20)+'-'+h.slice(20);}
export async function GET(request){
 const session=readSession(request);if(session?.role!=='admin')return json({ok:false,error:'Admin access required'},403);
 try{
 const all=new Map();let complete=false;
 for(let page=0;page<10;page++){const p=await get('/v1/order/list',{segment:'FNO',page,page_size:100});if(!Array.isArray(p?.order_list))throw Error('Order list missing');for(const o of p.order_list){if(o.groww_order_id)all.set(String(o.groww_order_id),o);}if(p.order_list.length<100){complete=true;break;}}
 const date=today(),orders=[...all.values()].filter(o=>Number(o.filled_quantity)>0).map(o=>({id:String(o.groww_order_id),symbol:String(o.trading_symbol||''),exchange:String(o.exchange||''),product:String(o.product||''),side:String(o.transaction_type||''),quantity:Number(o.filled_quantity),price:o.average_fill_price==null?null:Number(o.average_fill_price),status:String(o.order_status||''),time:timestamp(o.exchange_time||o.created_at),trade_date:String(o.trade_date||'').slice(0,10)}));
 const warnings=[];if(!complete)warnings.push('Order list page limit reached; preview is incomplete and import is disabled.');
 let master=new Map();try{if(orders.length)master=await instruments(new Set(orders.map(o=>o.exchange+'|'+o.symbol)));}catch{warnings.push('Instrument master unavailable; orders are visible but automatic pairing is unavailable.');}
 const groups=new Map();for(const o of orders){const k=o.exchange+'|'+o.symbol+'|'+o.product;const a=groups.get(k)||[];a.push(o);groups.set(k,a);}
 const pairs=[],unmatched=[];
 if(complete)for(const group of groups.values()){
 group.sort((a,b)=>(a.time??0)-(b.time??0));
 const a=group[0],b=group[1],meta=master.get(a.exchange+'|'+a.symbol);
 // Conservative: only unambiguous two-order groups, equal executed quantity; user confirms no overnight position.
 if(group.length!==2||!meta||!a.product||!a.time||!b.time||a.time>=b.time||a.trade_date!==date||b.trade_date!==date||!['BUY','SELL'].includes(a.side)||!['BUY','SELL'].includes(b.side)||a.side===b.side||a.quantity!==b.quantity||!Number.isInteger(a.quantity)||a.quantity%meta.lot_size!==0||a.price==null||b.price==null||!Number.isFinite(a.price)||!Number.isFinite(b.price)||a.price<0||b.price<0){unmatched.push(...group.map(x=>x.id));continue;}
 const pl=(b.price-a.price)*a.quantity*(a.side==='BUY'?1:-1);
 pairs.push({...meta,id:stableId('groww|'+date+'|'+a.id+'|'+b.id),date,side:a.side,lots:String(a.quantity/meta.lot_size),entry:a.price,exit:b.price.toFixed(2),reported_pl:pl.toFixed(2),close_premium:'',remarks:'Groww order averages; '+a.id+' / '+b.id,orderIds:[a.id,b.id]});
 }
 return json({ok:true,date,orders,pairs,unmatched,complete,warnings});
 }catch(e){return json({ok:false,error:String(e.message||'Groww sync failed')},502);}
}
