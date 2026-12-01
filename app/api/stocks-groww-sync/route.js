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
function stableId(key){const h=createHash('sha256').update(key).digest('hex').slice(0,32);return h.slice(0,8)+'-'+h.slice(8,12)+'-'+h.slice(12,16)+'-'+h.slice(16,20)+'-'+h.slice(20);}
function cycles(fills,lot){
 const sorted=[...fills].sort((a,b)=>a.time-b.time||a.id.localeCompare(b.id));
 if(sorted.some((f,i)=>i>0&&f.time===sorted[i-1].time&&f.side!==sorted[i-1].side))throw Error('Ambiguous execution order');
 let net=0,opened=0,closed=0,inValue=0,outValue=0,entryTimeValue=0,exitTimeValue=0,ids=[],out=[],start=null;
 for(const f of sorted){
 let left=f.quantity;
 const sign=f.side==='BUY'?1:-1;
 while(left>0){
 if(net===0){start=f.time;opened=closed=inValue=outValue=entryTimeValue=exitTimeValue=0;ids=[];}
 if(net===0||Math.sign(net)===sign){net+=sign*left;opened+=left;inValue+=left*f.price;entryTimeValue+=left*(f.time-start);ids.push(f.id+':open:'+left);left=0;}
 else{const q=Math.min(Math.abs(net),left),side=net>0?'BUY':'SELL';net+=sign*q;left-=q;closed+=q;outValue+=q*f.price;exitTimeValue+=q*(f.time-start);ids.push(f.id+':close:'+q);
 if(net===0){if(opened!==closed||opened%lot!==0)throw Error('Quantity does not match exchange lot size');
 out.push({side,lots:String(opened/lot),entry:inValue/opened,exit:outValue/closed,pl:(outValue-inValue)*(side==='BUY'?1:-1),ids:[...ids],start,avgEntryTime:Math.round(start+entryTimeValue/opened),avgExitTime:Math.round(start+exitTimeValue/closed),end:f.time});}}
 }
 }return {out,net};
}
async function fillsFor(o,date){
 const all=new Map();let done=false;
 for(let page=0;page<10;page++){const p=await get('/v1/order/trades/'+encodeURIComponent(o.id),{segment:'FNO',page,page_size:50});if(!Array.isArray(p?.trade_list))throw Error('Fill list missing');
 for(const x of p.trade_list){
 const id=String(x.groww_trade_id||x.exchange_trade_id||''),time=timestamp(x.trade_date_time),quantity=Number(x.quantity),price=x.price==null?NaN:Number(x.price);
 const norm=v=>String(v??'').trim().toUpperCase();
 const failures=[];
 if(!id)failures.push('missing execution ID');
 for(const [key,expected] of [['groww_order_id',o.id],['trading_symbol',o.symbol],['exchange',o.exchange],['product',o.product],['transaction_type',o.side]])if(norm(x[key])&&norm(x[key])!==norm(expected))failures.push(key+' mismatch');
 const status=norm(x.trade_status);
 if(status&&!['COMPLETED','EXECUTED'].includes(status))failures.push('unexpected execution status '+status.replace(/[^A-Z0-9 _-]/g,'').slice(0,30));
 if(!time)failures.push('missing or invalid execution time');else if(new Date(time).toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'})!==date)failures.push('execution date mismatch');
 if(!Number.isInteger(quantity)||quantity<=0)failures.push('invalid execution quantity');
 if(!Number.isFinite(price)||price<0)failures.push('invalid execution price');
 if(failures.length)throw Error('Execution verification: '+failures.join(', '));
 const fill={id,time,quantity,price,side:o.side};
 if(all.has(fill.id)&&JSON.stringify(all.get(fill.id))!==JSON.stringify(fill))throw Error('Conflicting duplicate fill');
 all.set(fill.id,fill);}
 if(p.trade_list.length<50){done=true;break;}}
 const rows=[...all.values()];if(!done||rows.reduce((s,f)=>s+f.quantity,0)!==o.quantity)throw Error('Fill quantity mismatch');if(o.price==null||!Number.isFinite(o.price)||Math.abs(rows.reduce((s,f)=>s+f.quantity*f.price,0)/o.quantity-o.price)>0.00501)throw Error('Execution average does not match order average');return rows;
}
async function closing(meta,date,exchange){
 if(new Date().toLocaleTimeString('en-GB',{timeZone:'Asia/Kolkata',hour12:false})<'15:35:00'||!meta.groww_symbol)return '';
 try{const p=await get('/v1/historical/candles',{exchange,segment:'FNO',groww_symbol:meta.groww_symbol,start_time:date+' 15:25:00',end_time:date+' 15:30:00',candle_interval:'5minute'});
 const target=Date.parse(date+'T15:25:00+05:30');
 const row=p?.candles?.find(c=>Array.isArray(c)&&(typeof c[0]==='number'?(c[0]<1e12?c[0]*1000:c[0]):timestamp(c[0]))===target);
 const price=row?.[4];return price!=null&&Number.isFinite(Number(price))&&Number(price)>=0?Number(price).toFixed(2):'';
 }catch{return '';}
}
function verifiedAggregate(buy,sell,p,lot){
 const finite=v=>v!==null&&v!==undefined&&v!==''&&Number.isFinite(Number(v));
 if(!p||!['quantity','net_carry_forward_quantity','carry_forward_credit_quantity','carry_forward_debit_quantity','credit_quantity','debit_quantity','realised_pnl'].every(k=>finite(p[k])))return null;
 if(Number(p.quantity)!==0||Number(p.net_carry_forward_quantity)!==0||Number(p.carry_forward_credit_quantity)!==0||Number(p.carry_forward_debit_quantity)!==0)return null;
 if(!Number.isInteger(buy.qty)||buy.qty<=0||buy.qty!==sell.qty||buy.qty%lot!==0||buy.qty!==Number(p.credit_quantity)||sell.qty!==Number(p.debit_quantity)||buy.avg==null||sell.avg==null)return null;
 const implied=(sell.avg-buy.avg)*buy.qty,pl=Number(p.realised_pnl);
 // Allow only two-decimal rounding of broker order-average prices and reported P&L.
 if(Math.abs(implied-pl)>0.010001*buy.qty+0.01)return null;
 const impliedBuy=sell.avg-pl/buy.qty;
 if(impliedBuy<0||Math.abs(impliedBuy-buy.avg)>0.010001+0.01/buy.qty)return null;
 return {lots:String(buy.qty/lot),entry:impliedBuy,exit:sell.avg,pl};
}
async function run(request,write){
 const session=readSession(request);if(session?.role!=='admin')return json({ok:false,error:'Admin access required'},403);
 try{
 const all=new Map();let complete=false;
 for(let page=0;page<10;page++){const p=await get('/v1/order/list',{segment:'FNO',page,page_size:100});if(!Array.isArray(p?.order_list))throw Error('Order list missing');for(const o of p.order_list){if(o.groww_order_id)all.set(String(o.groww_order_id),o);}if(p.order_list.length<100){complete=true;break;}}
 const date=today(),orders=[...all.values()].filter(o=>Number(o.filled_quantity)>0).map(o=>({id:String(o.groww_order_id),symbol:String(o.trading_symbol||''),exchange:String(o.exchange||''),product:String(o.product||''),side:String(o.transaction_type||''),quantity:Number(o.filled_quantity),price:o.average_fill_price==null?null:Number(o.average_fill_price),status:String(o.order_status||''),time:timestamp(o.exchange_time||o.created_at),trade_date:String(o.trade_date||'').slice(0,10)}));
 const warnings=[];if(!complete)warnings.push('Order list page limit reached; preview is incomplete and import is disabled.');
 let master=new Map();try{if(orders.length)master=await instruments(new Set(orders.map(o=>o.exchange+'|'+o.symbol)));}catch{warnings.push('Instrument master unavailable; orders are visible but automatic pairing is unavailable.');}
 const groups=new Map();for(const o of orders){const k=o.exchange+'|'+o.symbol+'|'+o.product;const a=groups.get(k)||[];a.push(o);groups.set(k,a);}
 const pairs=[],unmatched=[],summaries=[],aggregates=[];
 let positions=[];try{const p=await get('/v1/positions/user',{segment:'FNO'});if(!Array.isArray(p?.positions))throw Error('Missing positions');positions=p.positions;}catch{warnings.push('Positions reconciliation unavailable; automatic import blocked.');}
 if(complete)for(const group of groups.values()){
 const a=group[0],meta=master.get(a.exchange+'|'+a.symbol);
 const agg=side=>{const list=group.filter(o=>o.side===side),qty=list.reduce((s,o)=>s+o.quantity,0);const avg=qty>0&&list.every(o=>o.price!=null&&Number.isFinite(o.price)&&o.price>=0)?list.reduce((s,o)=>s+o.quantity*o.price,0)/qty:null;return {qty,avg,orders:list.length};};
 const buy=agg('BUY'),sell=agg('SELL'),matchedPosition=positions.filter(p=>p.trading_symbol===a.symbol&&p.exchange===a.exchange&&p.product===a.product);
 const broker=matchedPosition.length===1?matchedPosition[0]:null;
 const summary={expiry:meta?.expiry??null,strike:meta?.strike??null,optionType:meta?.option_type??null,closePremium:null,symbol:a.symbol,exchange:a.exchange,product:a.product,market:meta?.market??null,lotSize:meta?.lot_size??null,buy,sell,brokerPnl:broker?.realised_pnl!=null&&Number.isFinite(Number(broker.realised_pnl))?Number(broker.realised_pnl):null,net:broker?.quantity!=null&&Number.isFinite(Number(broker.quantity))?Number(broker.quantity):null,state:'Pending verification',cycles:0};
 summaries.push(summary);
 const contractClose=meta?await closing(meta,date,a.exchange):'';summary.closePremium=contractClose===''?null:Number(contractClose);
 try{
 if(!meta||!a.product||group.some(o=>!['BUY','SELL'].includes(o.side)||!Number.isInteger(o.quantity)))throw Error('Unsupported or unresolved contract');
 const matched=positions.filter(p=>p.trading_symbol===a.symbol&&p.exchange===a.exchange&&p.product===a.product);
 if(matched.length!==1)throw Error('Broker position missing or ambiguous');
 const p=matched[0];if(p.net_carry_forward_quantity==null||Number(p.net_carry_forward_quantity)!==0||p.carry_forward_credit_quantity==null||p.carry_forward_debit_quantity==null||Number(p.carry_forward_credit_quantity)!==0||Number(p.carry_forward_debit_quantity)!==0)throw Error('Carry-forward position: manual review');
 if(group.length>60)throw Error('Too many orders for one request');
 const fills=[];for(let i=0;i<group.length;i+=4){const batch=await Promise.all(group.slice(i,i+4).map(o=>fillsFor(o,date)));fills.push(...batch.flat());}
 if(new Set(fills.map(f=>f.id)).size!==fills.length)throw Error('Duplicate execution IDs');
 const result=cycles(fills,meta.lot_size);
 // Import only completely flat same-day contracts with broker P&L corroboration.
 if(result.net!==0||p.quantity==null||Number(p.quantity)!==0)throw Error('Open quantity: review after closing');
 const sum=result.out.reduce((s,c)=>s+c.pl,0);
 if(p.realised_pnl==null||!Number.isFinite(Number(p.realised_pnl))||Math.abs(sum-Number(p.realised_pnl))>0.05)throw Error('Calculated P&L differs from broker');
 summary.state='Reconciled';summary.cycles=result.out.length;
 const close=contractClose;
 for(const c of result.out){const id=stableId('groww-fills|'+date+'|'+a.exchange+'|'+a.symbol+'|'+a.product+'|'+c.ids.join('|'));
 pairs.push({...meta,id,date,side:c.side,lots:c.lots,entry:c.entry,exit:c.exit.toFixed(6),reported_pl:c.pl.toFixed(2),avg_entry_time:new Date(c.avgEntryTime).toISOString(),avg_exit_time:new Date(c.avgExitTime).toISOString(),close_premium:close,remarks:'Groww verified fills; '+new Date(c.start).toLocaleTimeString('en-IN',{timeZone:'Asia/Kolkata'})+'–'+new Date(c.end).toLocaleTimeString('en-IN',{timeZone:'Asia/Kolkata'})+(close?'; final 5-min candle close':' ; close pending')});}
 }catch(e){summary.state=e.message;unmatched.push(...group.map(o=>o.id));warnings.push(a.symbol+': '+e.message);const agg=meta&&group.every(o=>['BUY','SELL'].includes(o.side)&&Number.isInteger(o.quantity)&&o.quantity>0)?verifiedAggregate(buy,sell,broker,meta.lot_size):null;if(agg){summary.state='Broker contract total reconciled; execution sequence pending';const close=contractClose;aggregates.push({...meta,id:stableId('groww-summary|'+date+'|'+a.exchange+'|'+a.symbol+'|'+a.product),date,side:'BUY',lots:agg.lots,entry:agg.entry,exit:agg.exit.toFixed(6),reported_pl:agg.pl.toFixed(2),close_premium:close,source:'groww_summary',remarks:'Broker reconciled contract total — average buy/sell, not an individual trade or confirmed entry/exit sequence. Missed-profit comparison disabled.'});}}
 }
 let imported=0,skipped=0;
 if(write&&(pairs.length||aggregates.length)){
 const url=process.env.DATABASE_URL||process.env.POSTGRES_URL||process.env.NEON_DATABASE_URL||process.env.DATABASE_URL_UNPOOLED;
 if(!url)throw Error('Database unavailable');const sql=neon(url),owner=session.username;
 await sql`CREATE TABLE IF NOT EXISTS mayavi_personal_trade_journal (owner text NOT NULL,id uuid NOT NULL,trade_date date NOT NULL,market text NOT NULL,expiry date NOT NULL,strike numeric(12,2) NOT NULL,option_type text NOT NULL,side text NOT NULL,lots integer NOT NULL,lot_size integer NOT NULL,entry numeric(12,2) NOT NULL,exit numeric(12,2),close_premium numeric(12,2),remarks text NOT NULL DEFAULT '',PRIMARY KEY(owner,id))`;
 await sql`ALTER TABLE mayavi_personal_trade_journal ADD COLUMN IF NOT EXISTS reported_pl numeric(16,2), ADD COLUMN IF NOT EXISTS deleted boolean NOT NULL DEFAULT false, ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'manual', ADD COLUMN IF NOT EXISTS exact_exit numeric(16,6), ADD COLUMN IF NOT EXISTS avg_entry_time timestamptz, ADD COLUMN IF NOT EXISTS avg_exit_time timestamptz`;
 for(const p of [...pairs,...aggregates]){
 if(p.avg_entry_time){await sql`UPDATE mayavi_personal_trade_journal SET avg_entry_time=${p.avg_entry_time}::timestamptz,avg_exit_time=${p.avg_exit_time||null}::timestamptz WHERE owner=${owner} AND id=${p.id}::uuid AND NOT deleted AND source='groww' AND trade_date=${p.date}::date AND market=${p.market} AND expiry=${p.expiry}::date AND strike=${p.strike} AND option_type=${p.option_type} AND side=${p.side} AND lots=${p.lots}::integer AND reported_pl=${p.reported_pl}::numeric`;}
 const inserted=await sql`INSERT INTO mayavi_personal_trade_journal(owner,id,trade_date,market,expiry,strike,option_type,side,lots,lot_size,entry,exit,close_premium,remarks,reported_pl,source,exact_exit,avg_entry_time,avg_exit_time)
 SELECT ${owner},${p.id}::uuid,${p.date}::date,${p.market},${p.expiry}::date,${p.strike},${p.option_type},${p.side},${p.lots}::integer,${p.lot_size},${p.entry.toFixed(2)},${Number(p.exit).toFixed(2)},${p.close_premium||null},${p.remarks},${p.reported_pl},${p.source||'groww'},${p.exit},${p.avg_entry_time||null}::timestamptz,${p.avg_exit_time||null}::timestamptz
 WHERE NOT EXISTS(SELECT 1 FROM mayavi_personal_trade_journal WHERE owner=${owner} AND trade_date=${p.date}::date AND market=${p.market} AND expiry=${p.expiry}::date AND strike=${p.strike} AND option_type=${p.option_type} AND ((source='manual' AND NOT deleted) OR source='groww_summary' OR (${p.source==='groww_summary'} AND source='groww')))
 ON CONFLICT(owner,id) DO NOTHING RETURNING id`;
 if(inserted.length)imported++;else skipped++;
 }
 }
 return json({ok:true,date,orders,pairs,unmatched,complete,warnings,imported,skipped,summaries,aggregates});
 }catch(e){return json({ok:false,error:String(e.message||'Groww sync failed')},502);}
}

export async function GET(request){return run(request,false);}
export async function POST(request){if(!request.headers.get('content-type')?.includes('application/json'))return json({ok:false,error:'JSON required'},415);return run(request,true);}
