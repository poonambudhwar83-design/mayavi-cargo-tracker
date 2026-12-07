'use client';
import {useState,useEffect} from 'react';
const sizes={NIFTY:65,BANKNIFTY:30,SENSEX:20};
const today=()=>new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'});
const fresh=(date=today())=>({date,market:'NIFTY',expiry:'',strike:'',option_type:'CE',side:'BUY',lots:'1',entry:'',reported_pl:'',exit:'',close_premium:'',remarks:''});
const val=x=>x==null||x===''?null:Math.round(Number(x)*100);
const fmt=(x,money=false)=>x==null?'—':(x/100).toLocaleString('en-IN',money?{style:'currency',currency:'INR'}:{minimumFractionDigits:2,maximumFractionDigits:2});
const contractKey=(market,expiry,strike,type)=>[market,expiry,Number(strike),type].join('|');
const clock=(t,seconds=false)=>new Date(t).toLocaleTimeString('en-IN',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit',...(seconds?{second:'2-digit'}:{}),hour12:true});
function entryTime(r){
 if(r.avg_entry_time){const t=Date.parse(r.avg_entry_time);if(Number.isFinite(t))return {t,verified:true};}
 if(r.source!=='groww')return null;
 const m=String(r.remarks||'').match(/^Groww verified fills;\s*(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)/i);
 if(!m)return null;
 const h=Number(m[1]),min=Number(m[2]),sec=Number(m[3]||0);if(h<1||h>12||min>59||sec>59)return null;
 const t=Date.parse(r.date+'T00:00:00+05:30')+((h%12+(m[4].toLowerCase()==='pm'?12:0))*3600+min*60+sec)*1000;
 return Number.isFinite(t)?{t,verified:false}:null;
}
function averageEntry(rows){
 const values=rows.map(r=>({time:entryTime(r),qty:Number(r.lots)*Number(r.lot_size||sizes[r.market])}));
 if(!values.length||values.some(v=>!v.time||!(v.qty>0)))return 'Entry time pending';
 const start=Math.min(...values.map(v=>v.time.t)),qty=values.reduce((a,v)=>a+v.qty,0),mean=start+values.reduce((a,v)=>a+(v.time.t-start)*v.qty,0)/qty;
 const exact=values.every(v=>v.time.verified);
 return (exact?'Avg entry: ':rows.length===1?'First entry: ':'Avg first-entry (approx): ')+clock(mean,true);
}
function exitTime(r){
 if(r.avg_exit_time){const t=Date.parse(r.avg_exit_time);if(Number.isFinite(t))return {t,verified:true};}
 if(r.source!=='groww')return null;
 const m=String(r.remarks||'').match(/^Groww verified fills;\s*\d{1,2}:\d{2}(?::\d{2})?\s*(?:am|pm)\s*[–—-]\s*(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)/i);
 if(!m)return null;
 const h=Number(m[1]),min=Number(m[2]),sec=Number(m[3]||0);if(h<1||h>12||min>59||sec>59)return null;
 const t=Date.parse(r.date+'T00:00:00+05:30')+((h%12+(m[4].toLowerCase()==='pm'?12:0))*3600+min*60+sec)*1000;
 return Number.isFinite(t)?{t,verified:false}:null;
}
function exitDetails(rows){
 const values=rows.map(r=>({a:entryTime(r),b:exitTime(r),qty:Number(r.lots)*Number(r.lot_size||sizes[r.market])}));
 if(!values.length||values.some(v=>!v.b||!(v.qty>0)))return <>Exit time pending<div>Holding duration pending</div></>;
 const qty=values.reduce((a,v)=>a+v.qty,0),start=Math.min(...values.map(v=>v.b.t)),mean=start+values.reduce((a,v)=>a+(v.b.t-start)*v.qty,0)/qty;
 const exact=values.every(v=>v.b.verified),label=exact?'Avg exit: ':rows.length===1?'Last exit: ':'Avg last exit (approx): ';
 const durationValid=values.every(v=>v.a&&v.b.t>=v.a.t&&v.a.verified===v.b.verified);
 const verified=values.every(v=>v.a?.verified&&v.b.verified);
 const secs=durationValid?Math.round(values.reduce((a,v)=>a+(v.b.t-v.a.t)*v.qty,0)/qty/1000):null;
 const duration=secs==null?'Pending':(secs>=3600?Math.floor(secs/3600)+'h ':'')+Math.floor(secs%3600/60)+'m '+secs%60+'s';
 return <>{label}{clock(mean,true)}<div style={{color:'#334155',fontWeight:700,marginTop:2}}>{verified?'Avg held: ':rows.length===1?'First-to-last: ':'Avg first-to-last: '}{duration}</div></>;
}
const timedCell=(price,time)=><div><div>{price}</div><div style={{fontSize:11,color:'#64748b',marginTop:3}}>{time}</div></div>;
const missedHighlight=value=>value!=null&&value>0?{background:'#fef3c7',color:'#92400e',fontWeight:800}:{};
const tone=x=>x>0?'#15803d':x<0?'#b91c1c':'#475569';
const calc=r=>{const qty=Number(r.lots)*Number(r.lot_size||sizes[r.market]),a=val(r.entry),b=r.exact_exit!=null&&r.exact_exit!==''?Number(r.exact_exit)*100:val(r.exit),c=val(r.close_premium),sign=r.side==='SELL'?-1:1;const reported=val(r.reported_pl),pl=b==null?null:reported!=null?reported:a==null?null:sign*(b-a)*qty,points=pl==null||qty<=0?null:pl/qty,entry=b!=null&&reported!=null&&qty>0?b-sign*reported/qty:a,delta=r.source==='groww_summary'||b==null||c==null?null:sign*(c-b);return {qty,points,entry,pl,delta,missed:delta==null?null:Math.max(0,delta),missedMoney:delta==null?null:Math.max(0,delta)*qty,avoided:delta==null?null:Math.max(0,-delta)*qty};};
function strikeSummary(rows){
 const groups=new Map();
 for(const r of rows){
 const k=[r.date,r.market,r.expiry,Number(r.strike),r.option_type].join('|');
 const g=groups.get(k)||{key:k,market:r.market,expiry:r.expiry,strike:r.strike,type:r.option_type,rows:[],buyQty:0,sellQty:0,buyValue:0,sellValue:0,lots:0,pl:0,plComplete:true,closeValues:new Set(),closeMissing:false,comparisonComplete:true,missed:0,saved:0};
 const m=calc(r),exit=r.exact_exit!=null?Number(r.exact_exit)*100:val(r.exit),entry=m.entry;
 g.rows.push(r);g.lots+=Number(r.lots);
 if(m.pl==null)g.plComplete=false;else g.pl+=m.pl;
 if(entry==null||exit==null){g.comparisonComplete=false;}else{g.buyQty+=m.qty;g.sellQty+=m.qty;g.buyValue+=(r.side==='SELL'?exit:entry)*m.qty;g.sellValue+=(r.side==='SELL'?entry:exit)*m.qty;}
 const c=val(r.close_premium);if(c==null)g.closeMissing=true;else g.closeValues.add(c);
 if(m.missedMoney==null||m.avoided==null)g.comparisonComplete=false;else{g.missed+=m.missedMoney;g.saved+=m.avoided;}
 groups.set(k,g);
 }
 return [...groups.values()].map(g=>({...g,avgBuy:g.buyQty&&!g.rows.some(r=>calc(r).pl==null)?g.buyValue/g.buyQty:null,avgSell:g.sellQty&&!g.rows.some(r=>calc(r).pl==null)?g.sellValue/g.sellQty:null,close:g.closeValues.size===1&&!g.closeMissing?[...g.closeValues][0]:null,points:g.plComplete&&g.sellQty?g.pl/g.sellQty:null})).sort((a,b)=>a.market.localeCompare(b.market)||Number(a.strike)-Number(b.strike)||a.type.localeCompare(b.type));
}
const input={display:'block',width:'100%',boxSizing:'border-box',padding:9,border:'1px solid #94a3b8',borderRadius:6,color:'#172554',background:'#fff'};
const btn={padding:'9px 13px',border:'1px solid #94a3b8',borderRadius:8,background:'#fff',color:'#172554',fontWeight:700,cursor:'pointer'};
function TradeAnalysis({rows,date,marketFilter,optionFilter}){
 const [period,setPeriod]=useState('daily');
 const filtered=rows.filter(r=>(marketFilter==='ALL'||r.market===marketFilter)&&(optionFilter==='ALL'||r.option_type===optionFilter));
 const groups=filtered.map(r=>{const m=calc(r);return {key:r.id,rows:[r],market:r.market,expiry:r.expiry,strike:r.strike,type:r.option_type,pl:m.pl,points:r.source==='groww_summary'||!(m.qty>0)?null:m.points};});
 const days=[...new Set(filtered.map(r=>r.date))].sort().reverse();
 const bucket=d=>{if(period==='monthly')return d.slice(0,7);if(period==='weekly'){const t=new Date(d+'T00:00:00Z');t.setUTCDate(t.getUTCDate()-(t.getUTCDay()+6)%7);return t.toISOString().slice(0,10);}return d;};
 const summary=new Map();
 for(const d of days)summary.set(bucket(d),{total:0,loss:0,low:0,good:0,pending:0,sum:0});
 const details=[];
 for(const g of groups){const d=g.rows[0].date,s=summary.get(bucket(d));const p=g.points;if(!Number.isFinite(p)){s.pending++;continue;}s.total++;s.sum+=p;const category=p<0?'loss':p<1000?'low':'good';s[category]++;details.push({g,d,p,category});}
 const pct=(n,t)=>t?(100*n/t).toFixed(1)+'%':'—';
 const selected=summary.get(bucket(date))||{total:0,loss:0,low:0,good:0,pending:0,sum:0};
 return <section aria-label="Trade Analysis" style={{background:'#fff',padding:14,border:'1px solid #cbd5e1',borderRadius:10}}>
 <h3>Trade Analysis — actual trades</h3><p>Each saved completed individual trade is counted separately, including repeated trades in the same strike. Gross captured points before charges; open, incomplete and broker-only contract summaries are excluded from percentages and shown as pending / excluded. Zero points counts in under 10, not loss.</p>
 <label>Period <select value={period} onChange={e=>setPeriod(e.target.value)}><option value="daily">Daily</option><option value="weekly">Weekly (Monday start)</option><option value="monthly">Monthly</option></select></label>
 <h4>{bucket(date)} — selected period</h4><div style={{display:'flex',flexWrap:'wrap',gap:12}}>{[['Closed individual trades',selected.total],['Loss',pct(selected.loss,selected.total)],['0 to under 10 points',pct(selected.low,selected.total)],['10+ points',pct(selected.good,selected.total)],['Loss + under 10',pct(selected.loss+selected.low,selected.total)]].map(([k,v])=><div key={k} style={{flex:'1 1 140px',padding:12,border:'1px solid #cbd5e1',borderRadius:8}}><small>{k}</small><div style={{fontWeight:800,fontSize:20}}>{v}</div></div>)}</div>
 <h4>Historical percentages</h4><div style={{overflowX:'auto'}}><table style={{width:'100%',whiteSpace:'nowrap',textAlign:'left'}}><thead><tr>{['Period','Closed','Loss count / %','Under 10 count / %','10+ count / %','Combined %','Avg points','Pending / excluded'].map(k=><th key={k} style={{padding:8}}>{k}</th>)}</tr></thead><tbody>{[...summary].map(([d,s])=><tr key={d}>{[d,s.total,s.loss+' / '+pct(s.loss,s.total),s.low+' / '+pct(s.low,s.total),s.good+' / '+pct(s.good,s.total),pct(s.loss+s.low,s.total),s.total?fmt(s.sum/s.total):'—',s.pending].map((v,i)=><td key={i} style={{padding:8,borderTop:'1px solid #cbd5e1'}}>{v}</td>)}</tr>)}</tbody></table></div>
 <h4>Loss and under 10 points — selected period</h4><div style={{overflowX:'auto'}}><table style={{width:'100%',whiteSpace:'nowrap',textAlign:'left'}}><thead><tr>{['Date','Index','Expiry','Strike','CE/PE','Points','Gross P&L','Category'].map(k=><th key={k} style={{padding:8}}>{k}</th>)}</tr></thead><tbody>{details.filter(x=>bucket(x.d)===bucket(date)&&x.category!=='good').map(({g,d,p,category})=><tr key={g.key}>{[d,g.market,g.expiry,g.strike,g.type,fmt(p),fmt(g.pl,true),category==='loss'?'Loss':'Under 10'].map((v,i)=><td key={i} style={{padding:8,color:i>=5?tone(p):'#172554'}}>{v}</td>)}</tr>)}</tbody></table></div>
 {!filtered.length&&<p>No saved trades match the filters.</p>}</section>;
}
export default function MyTradeJournal(){
 const [journalTab,setJournalTab]=useState('history');
 const [rows,setRows]=useState([]),[form,setForm]=useState(fresh),[date,setDate]=useState(today),[busy,setBusy]=useState(true),[error,setError]=useState(''),[notice,setNotice]=useState(''),[pendingDelete,setPendingDelete]=useState(null),[sync,setSync]=useState(null),[syncBusy,setSyncBusy]=useState(false),[syncError,setSyncError]=useState('');
 useEffect(()=>{let active=true;fetch('/api/stocks-trade-journal',{cache:'no-store'}).then(r=>r.json()).then(d=>{if(!d.ok)throw Error(d.error);if(active)setRows(d.rows);}).catch(e=>{if(active)setError(e.message);}).finally(()=>{if(active)setBusy(false);});return()=>{active=false;};},[]);
 const change=(k,v)=>setForm(f=>({...f,[k]:v,...(k==='market'?{lot_size:sizes[v]}:{})}));
 async function save(e){e.preventDefault();setBusy(true);setError('');setNotice('');try{const r=await fetch('/api/stocks-trade-journal',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(form)});const d=await r.json();if(!d.ok)throw Error(d.error);setRows(d.rows);setDate(form.date);setForm(fresh(form.date));setNotice('Trade saved');}catch(e){setError(e.message);}finally{setBusy(false);}}
 async function remove(){if(!pendingDelete||busy)return;const id=pendingDelete.id;setBusy(true);setError('');setNotice('');try{const r=await fetch('/api/stocks-trade-journal',{method:'DELETE',headers:{'Content-Type':'application/json'},body:JSON.stringify({id})});const d=await r.json();if(!d.ok)throw Error(d.error);setRows(d.rows);if(form.id===id)setForm(fresh(date));setPendingDelete(null);setNotice('Trade deleted');}catch(e){setError(e.message);}finally{setBusy(false);}}
 async function syncGroww(){setSyncBusy(true);setSyncError('');setSync(null);try{const r=await fetch('/api/stocks-groww-sync',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}',cache:'no-store'});const d=await r.json();if(!d.ok)throw Error(d.error);setSync(d);const rr=await fetch('/api/stocks-trade-journal',{cache:'no-store'});const j=await rr.json();if(!j.ok)throw Error(j.error);setRows(j.rows);setDate(d.date);}catch(e){setSyncError(e.message);}finally{setSyncBusy(false);}}
 const sameTrade=(r,p)=>r.date===p.date&&r.market===p.market&&r.expiry===p.expiry&&Number(r.strike)===Number(p.strike)&&r.option_type===p.option_type&&r.side===p.side&&Number(r.lots)===Number(p.lots)&&Number(r.exit)===Number(p.exit)&&Math.abs((calc(r).pl??Infinity)/100-Number(p.reported_pl))<0.011;
 const loadPair=p=>{if(rows.some(r=>r.id===p.id||sameTrade(r,p))){setSyncError('A matching trade is already saved. Check history before importing again.');return;}setForm({...fresh(p.date),...p,strike:String(p.strike)});setDate(p.date);setNotice('Groww trade loaded. Verify it closes a same-day position, then Save trade.');setSyncError('');};
 const [showExtras,setShowExtras]=useState(false);
 const [brokerage,setBrokerage]=useState({}),[brokerageBusy,setBrokerageBusy]=useState(false),[brokerageWarning,setBrokerageWarning]=useState('');
 useEffect(()=>{let active=true;const controller=new AbortController();setBrokerage({});setBrokerageWarning('');if(!rows.some(r=>r.date===date)){setBrokerageBusy(false);return ()=>controller.abort();}setBrokerageBusy(true);fetch('/api/stocks-trade-brokerage?date='+encodeURIComponent(date),{cache:'no-store',signal:controller.signal}).then(r=>r.json()).then(d=>{if(!d.ok)throw Error(d.error);if(active){setBrokerage(d.charges||{});setBrokerageWarning(d.warning||'');}}).catch(e=>{if(active&&e.name!=='AbortError')setBrokerageWarning('Groww brokerage data unavailable.');}).finally(()=>{if(active)setBrokerageBusy(false);});return()=>{active=false;controller.abort();};},[date,rows]);
 const [dayHighs,setDayHighs]=useState({}),[highBusy,setHighBusy]=useState(false),[highError,setHighError]=useState('');
 useEffect(()=>{let active=true;const controller=new AbortController();setDayHighs({});setHighError('');if(!rows.some(r=>r.date===date)){setHighBusy(false);return ()=>controller.abort();}setHighBusy(true);fetch('/api/stocks-trade-highs?date='+encodeURIComponent(date),{cache:'no-store',signal:controller.signal}).then(r=>r.json()).then(d=>{if(!d.ok)throw Error(d.error||'Day high unavailable');if(active){setDayHighs(d.highs||{});setHighError(d.warning||'');}}).catch(e=>{if(active&&e.name!=='AbortError')setHighError('Day high unavailable. Check Groww approval and refresh.');}).finally(()=>{if(active)setHighBusy(false);});return()=>{active=false;controller.abort();};},[date,rows]);
 const highText=(market,expiry,strike,type)=>{const v=dayHighs[contractKey(market,expiry,strike,type)];if(v?.high==null)return highBusy?'Loading…':'Pending';const t=Date.parse(v.high_time);return timedCell(Number(v.high).toFixed(2)+(v.complete?'':' (observed)'),Number.isFinite(t)?clock(t)+' – '+clock(t+(v.high_interval_minutes||5)*60000)+(v.high_ties>1?' (first)':''):'High time pending');};
 const [marketFilter,setMarketFilter]=useState('ALL'),[optionFilter,setOptionFilter]=useState('ALL');
 const allDay=rows.filter(r=>r.date===date);
 const day=allDay.filter(r=>(marketFilter==='ALL'||r.market===marketFilter)&&(optionFilter==='ALL'||r.option_type===optionFilter)),metrics=day.map(calc),total=k=>metrics.some(x=>x[k]!=null)?metrics.reduce((a,x)=>a+(x[k]??0),0):null,preview=calc(form);
 const postExitHigh=(rows)=>{
 if(!rows.length)return 'Pending';
 // Use final execution, not quantity-weighted exit time. Saved verified remarks include the last fill.
 const exits=rows.map(r=>{
 if(r.source!=='groww'||r.exit==null)return null;
 const m=String(r.remarks||'').match(/^Groww verified fills;\s*\d{1,2}:\d{2}(?::\d{2})?\s*(?:am|pm)\s*[–—-]\s*(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)/i);
 if(!m)return null;
 const h=Number(m[1]),min=Number(m[2]),sec=Number(m[3]||0);
 if(h<1||h>12||min>59||sec>59)return null;
 const t=Date.parse(r.date+'T00:00:00+05:30')+((h%12+(m[4].toLowerCase()==='pm'?12:0))*3600+min*60+sec)*1000;
 const avg=r.avg_exit_time?Date.parse(r.avg_exit_time):null;
 return Number.isFinite(t)&&(avg==null||!Number.isFinite(avg)||avg<=t+1000)?t:null;
 });
 if(exits.some(t=>t==null))return 'Final exit time pending';
 const last=Math.max(...exits),r=rows[0],v=dayHighs[contractKey(r.market,r.expiry,r.strike,r.option_type)];
 if(!Array.isArray(v?.candles))return highBusy?'Loading…':'Pending';
 const interval=(v.high_interval_minutes||5)*60000,end=Date.parse(r.date+'T15:30:00+05:30'),start=Math.ceil(last/interval)*interval;
 // Exclude the candle containing the exit, since its high could precede the fill.
 const eligible=v.candles.filter(([t,h])=>Number.isFinite(t)&&Number.isFinite(h)&&t>=start&&t<end&&t>last);
 if(!eligible.length)return v.session_closed&&start>=end?'No full candle after exit':'No later candle available';
 const max=Math.max(...eligible.map(c=>c[1])),peaks=eligible.filter(c=>c[1]===max).sort((a,b)=>a[0]-b[0]),t=peaks[0][0];
 const expected=Math.max(0,Math.floor((end-start)/interval)-(start===last?1:0));
 const complete=v.session_closed&&eligible.length===expected;
 const actualExit=rows.length===1?Number(r.exact_exit??r.exit):null;
 const more=actualExit!=null&&r.side==='BUY'&&max>actualExit;
 return <div style={more?{...missedHighlight(1),padding:3,borderRadius:4}:undefined}>{timedCell(max.toFixed(2)+(complete?'':' (observed)'),clock(t)+' – '+clock(t+interval)+(peaks.length>1?' (first)':''))}</div>;
 };
 const grouped=strikeSummary(day);
 const totalsRows=[['Call (CE)','CE'],['Put (PE)','PE'],['Grand total','ALL']].map(([label,type])=>{
 const selected=day.map((r,i)=>({r,m:metrics[i]})).filter(({r})=>type==='ALL'||r.option_type===type);
 const known=selected.filter(({m})=>m.pl!=null);
 const contracts=[...new Set(selected.map(({r})=>contractKey(r.market,r.expiry,r.strike,r.option_type)))];
 const complete=contracts.every(k=>brokerage[k]?.brokerage!=null);
 const fees=complete?contracts.reduce((sum,k)=>sum+Math.round(brokerage[k].brokerage*100),0):null;
 const orderCount=complete?contracts.reduce((sum,k)=>sum+Number(brokerage[k].orders),0):null;
 const pl=selected.length===0?0:known.length?known.reduce((sum,{m})=>sum+m.pl,0):null;
 return {label,count:selected.length,lots:selected.reduce((sum,{r})=>sum+Number(r.lots),0),pl,fees,orderCount,net:fees!=null&&pl!=null&&known.length===selected.length?pl-fees:null,pending:selected.length-known.length,excluded:type!=='ALL'&&optionFilter!=='ALL'&&type!==optionFilter};
 });
 const profitTotals=()=> <div style={{margin:'8px 0 16px',padding:10,border:'1px solid #cbd5e1',borderRadius:8,background:'#fff',overflowX:'auto'}}><b>Call / Put profit &amp; loss totals</b><table style={{borderCollapse:'collapse',width:'100%',whiteSpace:'nowrap',fontSize:13,marginTop:6}}><thead><tr>{['Option','Saved entries','Total lots','Gross P&L','Executed orders','Brokerage ₹','Net after brokerage'].map(k=><th key={k} style={{padding:7,textAlign:'left',background:'#e2e8f0'}}>{k}</th>)}</tr></thead><tbody>{totalsRows.map(t=><tr key={t.label} style={{background:t.label==='Grand total'?'#e2e8f0':'#fff',fontWeight:t.label==='Grand total'?800:500}}><td style={{padding:7}}>{t.label}</td><td style={{padding:7}}>{t.excluded?'—':t.count}</td><td style={{padding:7}}>{t.excluded?'—':t.lots}</td><td style={{padding:7,color:tone(t.pl),fontWeight:800}}>{t.excluded?'Filtered out':fmt(t.pl,true)}{!t.excluded&&t.pending>0?' (partial / pending)':''}</td><td style={{padding:7}}>{t.excluded?'—':t.orderCount??'Pending'}</td><td style={{padding:7,color:'#b91c1c'}}>{t.excluded?'—':t.fees==null?(brokerageBusy?'Loading…':'Pending'):fmt(t.fees,true)}</td><td style={{padding:7,color:tone(t.net),fontWeight:800}}>{t.excluded?'—':t.net==null?'Pending':fmt(t.net,true)}</td></tr>)}</tbody></table><small>Selected date, index and option filters · brokerage ₹20 per executed Groww F&amp;O order, matched to journal contract quantities. Net after brokerage excludes GST, STT and other charges; not the contract-note net. Missing or unmatched order history remains pending. Both tables use the same entries (do not add totals together).</small>{brokerageWarning&&<p role="status" style={{fontSize:12,color:'#92400e'}}>{brokerageWarning}</p>}</div>;

 const field=(k,label,type='number',required=true)=><label key={k}>{label}<input style={input} type={type} required={required} value={form[k]??''} min={type==='number'?(k==='reported_pl'?undefined:k==='lots'||k==='strike'?1:0):undefined} max={k==='date'?today():k==='lots'?10000:undefined} step={type==='number'?(k==='lots'?'1':'0.01'):undefined} onChange={e=>change(k,e.target.value)}/></label>;
 const select=(k,label,options)=><label>{label}<select style={input} value={form[k]} onChange={e=>change(k,e.target.value)}>{options.map(([v,t])=><option key={v} value={v}>{t}</option>)}</select></label>;
 return <main style={{padding:16,color:'#172554',background:'#f8fafc'}}>
 <h2>My Trades — Personal Trade Journal</h2><nav style={{display:'flex',gap:8,marginBottom:12}}>{[['history','My Trades'],['analysis','Trade Analysis']].map(([k,v])=><button key={k} type="button" aria-pressed={journalTab===k} style={{...btn,background:journalTab===k?'#dbeafe':'#fff'}} onClick={()=>setJournalTab(k)}>{v}</button>)}</nav>
 <h3>Daily history</h3><label>Trade date <input type="date" max={today()} value={date} onChange={e=>{setDate(e.target.value);setForm(fresh(e.target.value));}}/></label>
 <div style={{display:'flex',flexWrap:'wrap',alignItems:'end',gap:12,margin:'12px 0'}}><label style={{flex:'1 1 140px'}}>Index filter<select style={input} value={marketFilter} onChange={e=>setMarketFilter(e.target.value)}><option value="ALL">All indices</option><option value="NIFTY">Nifty</option><option value="BANKNIFTY">Bank Nifty</option><option value="SENSEX">Sensex</option></select></label><label style={{flex:'1 1 140px'}}>Option filter<select style={input} value={optionFilter} onChange={e=>setOptionFilter(e.target.value)}><option value="ALL">All options</option><option value="CE">Call (CE)</option><option value="PE">Put (PE)</option></select></label><button type="button" style={btn} onClick={()=>{setMarketFilter('ALL');setOptionFilter('ALL');}}>Clear filters</button></div>
 <div style={{display:'flex',alignItems:'center',gap:10,flexWrap:'wrap',margin:'12px 0'}}><button type="button" style={{...btn,background:'#1d4ed8',color:'#fff'}} disabled={syncBusy||busy} onClick={syncGroww}>{syncBusy?'Reading Groww…':'Sync & auto-fill from Groww — today'}</button>{sync&& !syncBusy&&<span role="status" style={{fontSize:13}}>Imported {sync.imported??0} · Already saved / skipped {sync.skipped??0}</span>}</div>
 {syncError&&<p role="alert" style={{color:'#b91c1c'}}>{syncError}</p>}
 <p role="status" style={{fontSize:13}}>Showing {day.length} of {allDay.length} saved entries. </p>
 {notice&&<p role="status" style={{color:'#15803d'}}>{notice}</p>}{error&&<p role="alert" style={{color:'#b91c1c'}}>{error}</p>}
 {busy&&<p role="status">Loading trades…</p>}
 {journalTab==='analysis'?<TradeAnalysis rows={rows} date={date} marketFilter={marketFilter} optionFilter={optionFilter}/>:<>
 <h4 style={{margin:'12px 0'}}>Saved trades ({day.length})</h4>
 <p style={{fontSize:12}}><span style={{...missedHighlight(1),padding:'2px 6px',borderRadius:4}}>Highlighted missed points / profit</span> = hypothetical additional gain versus the closing premium, not actual loss.</p>
 {highError&&<p role="status" style={{fontSize:13,color:'#92400e'}}>{highError}</p>}
 <p style={{fontSize:12}}>Day high is the option premium high from Groww historical candles for the selected trade date, not the index high. Observed = incomplete session data; pending = unavailable. Day high may occur before entry or after exit. High time is the 5-minute candle interval (IST), not exact tick time. Post-exit high uses only complete subsequent candle windows after the last execution; the candle containing the exit is excluded, so an immediate post-exit spike may be missed. Combined rows use the last exit across all their trades. Entry and exit times are quantity-weighted from verified fills; holding duration averages per trade, not the gap between separate trades. Legacy rows show first-to-last duration until re-synced.</p>
 <div style={{overflowX:'auto',background:'#fff'}}><table style={{borderCollapse:'collapse',whiteSpace:'nowrap',width:'100%',fontSize:13}}><thead><tr>{['Sr. No.','Index','Expiry','Strike','CE/PE','Side','Lots','Lot size','Qty','Entry','Exit','Option close','Day high ₹','High after exit ₹','Actual points','Gross P&L','Missed points','Missed profit','Loss avoided','Remarks','Edit','Delete'].map(k=><th key={k} style={{padding:9,textAlign:'left',background:'#e2e8f0'}}>{k}</th>)}</tr></thead><tbody>{day.map((r,i)=>{const m=metrics[i];return <tr key={r.id} style={{borderBottom:'1px solid #cbd5e1'}}>{[i+1,r.market,r.expiry,r.strike,r.option_type,r.source==='groww_summary'?'Buy/sell summary':r.side,r.lots,r.lot_size,m.qty,timedCell(fmt(m.entry),averageEntry([r])),timedCell(r.exact_exit!=null?Number(r.exact_exit).toFixed(2):r.exit??'Open',exitDetails([r])),r.close_premium??'Pending',highText(r.market,r.expiry,r.strike,r.option_type),postExitHigh([r]),fmt(m.points),fmt(m.pl,true),fmt(m.missed),fmt(m.missedMoney,true),fmt(m.avoided,true),r.remarks].map((v,j)=><td key={j} style={{padding:9,color:j===14||j===15?tone(j===14?m.points:m.pl):'#172554',fontWeight:j===15?700:400,...(j===16?missedHighlight(m.missed):j===17?missedHighlight(m.missedMoney):{})}}>{v}</td>)}<td><button style={btn} disabled={r.source==='groww_summary'} onClick={()=>{setShowExtras(true);setForm({...r,reported_pl:r.reported_pl??(m.pl==null?'':(m.pl/100).toFixed(2)),exit:r.exit??'',close_premium:r.close_premium??''});setNotice('');}}>Edit</button></td><td><button type="button" disabled={busy} style={{...btn,color:'#b91c1c',borderColor:'#fca5a5'}} onClick={()=>{setPendingDelete(r);setError('');setNotice('');}}>Delete</button></td></tr>;})}</tbody></table>{!day.length&&<p style={{padding:12}}>{allDay.length?'No trades match the selected filters.':'No trades recorded for this date.'}</p>}</div>
 {profitTotals()}
 <h3>Strike-wise combined summary</h3><p style={{fontSize:13}}>One row per date, index, expiry, strike and CE/PE. Prices are quantity-weighted across saved closed trades; total lots are turnover, not simultaneous exposure. Individual trades below remain unchanged. Missing or conflicting closes and unverified exit sequences remain pending.</p>
 <div style={{overflowX:'auto',background:'#fff'}}><table style={{borderCollapse:'collapse',whiteSpace:'nowrap',width:'100%',fontSize:13}}><thead><tr>{['Sr. No.','Index','Expiry','Strike','CE/PE','Total lots','Quantity','Avg buy ₹','Avg sell ₹','Closing premium ₹','Day high ₹','High after final exit ₹','Net points / unit','Gross P&L','Missed profit (sum)','Exit benefit (sum)'].map(k=><th key={k} style={{padding:9,textAlign:'left',background:'#e2e8f0'}}>{k}</th>)}</tr></thead><tbody>{grouped.map((g,i)=><tr key={g.key}>{[i+1,g.market,g.expiry,g.strike,g.type,g.lots,g.sellQty,timedCell(fmt(g.avgBuy),g.rows.every(r=>r.side==='BUY')?averageEntry(g.rows):'Buy time not applicable to mixed/short entries'),timedCell(fmt(g.avgSell),g.rows.every(r=>r.side==='BUY')?exitDetails(g.rows):'Sell time not applicable to mixed/short entries'),fmt(g.close),highText(g.market,g.expiry,g.strike,g.type),postExitHigh(g.rows),fmt(g.points),fmt(g.plComplete?g.pl:null,true),fmt(g.comparisonComplete?g.missed:null,true),fmt(g.comparisonComplete?g.saved:null,true)].map((v,j)=><td key={j} style={{padding:9,borderBottom:'1px solid #cbd5e1',color:j===13?tone(g.pl):'#172554',...(j===14&&g.comparisonComplete?missedHighlight(g.missed):{})}}>{v}</td>)}</tr>)}</tbody></table></div>
 {profitTotals()}
 <div style={{marginTop:12}}><button type="button" style={btn} aria-expanded={showExtras} aria-controls="personal-trade-extras" onClick={()=>setShowExtras(v=>!v)}>{showExtras?'Hide additional details':'Show additional details'}</button></div>
 <div id="personal-trade-extras" hidden={!showExtras}>
 <p>Actual trades only, separate from automated paper trading and account balance P&amp;L. Enter the signed gross profit/loss for this particular closed trade from Groww, before fees and taxes. Average entry premium is calculated from exit premium and quantity; it may be rounded for display. Record the closing premium of the same option contract manually; do not enter the index closing level. Closing comparison is hypothetical, not a realized loss.</p>
 <section style={{background:'#fff',padding:14,border:'1px solid #cbd5e1',borderRadius:10,marginBottom:12}}>
 <p style={{fontSize:13}}>Read-only F&amp;O order history. Filled orders are not round-trip trade counts. Preview uses broker average execution prices, not limit prices. No order placement or cancellation.</p>
 {sync&&<><h3>{sync.date} — {sync.orders.length} executed/part-filled orders · {sync.pairs.length} reconciled completed trades · {sync.aggregates?.length||0} verified contract summaries · {sync.imported} imported · {sync.skipped} skipped</h3>{sync.warnings.length>0&&<details><summary>Verification warnings ({sync.warnings.length})</summary>{sync.warnings.map((w,i)=><p key={i} style={{color:'#b91c1c'}}>{w}</p>)}</details>}
 <h4>Contract-wise Groww details</h4><p style={{fontSize:13}}>Broker order totals and reported position P&amp;L; individual entry/exit cycles are shown separately after verification.</p>
 <div style={{overflowX:'auto'}}><table style={{width:'100%',whiteSpace:'nowrap',fontSize:13}}><thead><tr>{['Contract','Buy orders','Buy qty','Buy lots','Avg buy ₹','Sell orders','Sell qty','Sell lots','Avg sell ₹','Closing premium ₹','Groww realised P&L ₹','Net qty','Verified cycles','Status'].map(k=><th key={k} style={{padding:6,textAlign:'left'}}>{k}</th>)}</tr></thead><tbody>{(sync.summaries||[]).map((s,i)=><tr key={i}>{[s.symbol,s.buy.orders,s.buy.qty,s.lotSize?s.buy.qty/s.lotSize:'—',s.buy.avg?.toFixed(2)??'—',s.sell.orders,s.sell.qty,s.lotSize?s.sell.qty/s.lotSize:'—',s.sell.avg?.toFixed(2)??'—',s.closePremium?.toFixed(2)??'Pending',s.brokerPnl?.toFixed(2)??'—',s.net??'—',s.cycles,s.state].map((v,j)=><td key={j} style={{padding:6,borderBottom:'1px solid #cbd5e1',color:j===10?tone(s.brokerPnl):'#172554'}}>{v}</td>)}</tr>)}</tbody></table></div>
 <p>Same-day flat-to-flat cycles are automatically imported only after quantities and total gross P&L match Groww positions. If execution sequencing cannot be verified, a separate broker-reconciled contract total is saved when order averages, position quantities and broker P&L agree. These summaries are not individual trades; missed-profit comparisons are disabled. Multiple fills, averaging, partial exits and repeated entries are grouped by position cycle. Open/overnight positions and uncertain data require manual reconciliation. Closing premium uses the final historical 5-minute candle when verified; otherwise remains pending. Existing manual entries and deleted imports are not overwritten.</p>
 {sync.pairs.map(p=>{const exists=rows.some(r=>r.id===p.id||sameTrade(r,p));return <div key={p.id} style={{borderBottom:'1px solid #cbd5e1',padding:'8px 0'}}><b>{p.market} {p.strike} {p.option_type}</b> · {p.lots} lot(s) · Entry ₹{p.entry} · Exit ₹{p.exit} · Gross P&amp;L ₹{p.reported_pl} <button type="button" style={btn} disabled={true}>{exists?'Already saved / matching':'Review required if not imported'}</button></div>;})}
 <details open><summary>All filled orders ({sync.orders.length})</summary><div style={{overflowX:'auto'}}><table style={{width:'100%',whiteSpace:'nowrap',fontSize:13}}><thead><tr>{['Contract','Side','Filled qty','Average fill','Time (IST)','Status'].map(k=><th key={k}>{k}</th>)}</tr></thead><tbody>{sync.orders.map(o=><tr key={o.id}><td>{o.symbol}</td><td>{o.side}</td><td>{o.quantity}</td><td>{o.price??'—'}</td><td>{o.time?new Date(o.time).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'}):'—'}</td><td>{o.status}</td></tr>)}</tbody></table></div></details>
 </>}
 </section>
 <form onSubmit={save} style={{background:'#fff',padding:14,border:'1px solid #cbd5e1',borderRadius:10}}>
 <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(140px,1fr))',gap:12}}>
 {field('date','Trade date','date')}{select('market','Index',[['NIFTY','Nifty'],['BANKNIFTY','Bank Nifty'],['SENSEX','Sensex']])}{field('expiry','Expiry','date')}{field('strike','Strike price')}{select('option_type','Option',[['CE','CALL (CE)'],['PE','PUT (PE)']])}{select('side','Position',[['BUY','Buy'],['SELL','Sell']])}{field('lots','Number of lots')}<label>Lot size<input readOnly style={input} value={form.lot_size||sizes[form.market]}/></label><label>Total quantity<input readOnly style={input} value={preview.qty}/></label>{field('exit','Exit premium (₹)')}{field('reported_pl','Groww gross profit / loss (₹, negative for loss)')}<label>Calculated average entry premium (₹)<input readOnly style={input} value={val(form.exit)!=null&&val(form.reported_pl)!=null&&preview.entry!=null?fmt(preview.entry):''}/></label>{field('close_premium','Closing option premium (₹)','number',false)}<label>Remarks<input style={input} maxLength={1000} value={form.remarks} onChange={e=>change('remarks',e.target.value)}/></label>
 </div><p>Actual points: <b style={{color:tone(preview.points)}}>{fmt(preview.points)}</b> · Actual gross P&amp;L: <b style={{color:tone(preview.pl)}}>{fmt(preview.pl,true)}</b> · Missed points vs close: <b>{fmt(preview.missed)}</b> · Missed profit: <b>{fmt(preview.missedMoney,true)}</b> · Loss avoided vs close: <b>{fmt(preview.avoided,true)}</b></p>
 <button style={btn} type="submit" disabled={busy}>{busy?'Working…':form.id?'Update trade':'Save trade'}</button> <button style={btn} type="button" onClick={()=>{setForm(fresh(date));setNotice('');}}>New trade</button> 
 </form>
 <div style={{display:'flex',flexWrap:'wrap',gap:12,margin:'12px 0'}}>{[['Individual trades',day.filter(r=>r.source!=='groww_summary').length],['Closed individual trades',day.filter((r,i)=>r.source!=='groww_summary'&&metrics[i].pl!=null).length],['Reconciled contract summaries',day.filter(r=>r.source==='groww_summary').length],['Actual gross P&L',fmt(total('pl'),true)],['Missed profit vs close',fmt(total('missedMoney'),true)],['Loss avoided vs close',fmt(total('avoided'),true)],['Closing premiums pending',day.filter(r=>r.close_premium==null).length]].map(([k,v])=><div key={k} style={{flex:'1 1 130px',padding:12,border:'1px solid #cbd5e1',borderRadius:8,background:'#fff'}}><small>{k}</small><div style={{fontWeight:800,fontSize:19,color:k==='Actual gross P&L'?tone(total('pl')):'#172554'}}>{v}</div></div>)}</div>
 <p style={{fontSize:13}}>Gross P&amp;L excludes brokerage and taxes. Original entered profit/loss is retained exactly; displayed average entry and points are rounded. Use one row per contract and exit quantity. For multiple partial exits, record each executed quantity as a separate row. Missing exit or closing premium remains pending, never zero. Totals include only rows with known inputs.</p>
 </div>
 {pendingDelete&&<div role="dialog" aria-modal="true" aria-labelledby="delete-trade-title" style={{position:'fixed',inset:0,zIndex:10000,background:'rgba(15,23,42,.55)',display:'flex',alignItems:'center',justifyContent:'center',padding:16}}><div style={{background:'#fff',padding:20,borderRadius:12,width:'100%',maxWidth:420,color:'#172554'}}><h3 id="delete-trade-title">Delete this trade?</h3><p>{pendingDelete.date} · {pendingDelete.market} {pendingDelete.strike} {pendingDelete.option_type} · {pendingDelete.lots} lot(s)</p><p>This removes only this journal entry from your visible history and prevents automatic re-import and recalculates the daily totals. It does not change your Groww account or paper trades.</p>{error&&<p role="alert" style={{color:'#b91c1c'}}>{error}</p>}<div style={{display:'flex',gap:8,justifyContent:'flex-end'}}><button type="button" autoFocus disabled={busy} style={btn} onClick={()=>{setPendingDelete(null);setError('');}}>Cancel</button><button type="button" disabled={busy} style={{...btn,background:'#b91c1c',color:'#fff',borderColor:'#b91c1c'}} onClick={remove}>{busy?'Deleting…':'Confirm delete'}</button></div></div></div>}
 </>}
 </main>;
}
