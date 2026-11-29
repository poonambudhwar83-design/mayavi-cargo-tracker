'use client';
import {useEffect,useState} from 'react';
const fmt=v=>v==null||!Number.isFinite(Number(v))?'—':Number(v).toLocaleString('en-IN',{maximumFractionDigits:2});
const today=()=>new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'});
const card={background:'#fff',border:'1px solid #cbd5e1',borderRadius:10,padding:14,margin:'12px 0'};
const color=v=>v>0?'#15803d':v<0?'#b91c1c':'#475569';
const isBooks=r=>r.cohort==='CONFIRMED'&&r.plan_meta?.precisionResearch?.version==='BOOK_RESEARCH_V1'&&r.plan_meta.precisionResearch.decision==='RESEARCH PASS';
const basePnl=r=>!r.coverage_gap&&r.cohort==='CONFIRMED'&&['T2','STOP','TIME_EXIT','TRAIL_EXIT','TECH_EXIT'].includes(r.status)&&r.exit_price!=null&&Number(r.lot_size)>0?(Number(r.exit_price)-Number(r.entry))*Number(r.lot_size):null;
const sunilPnl=r=>r.status==='CLOSED'&&!r.coverageGap?r.metrics?.find(m=>m.method==='FIXED_T1')?.profitPerLot??null:null;
function summary(rows,pnl,isSunil=false){
 const verified=rows.filter(r=>isSunil?r.status==='CLOSED'&&!r.coverageGap:!r.coverage_gap&&['T2','STOP','TIME_EXIT','TRAIL_EXIT','TECH_EXIT'].includes(r.status)&&r.exit_price!=null);
 const t1Eligible=verified.filter(r=>Number(isSunil?r.plan?.target1:r.target1)>0);
 const t2Eligible=verified.filter(r=>Number(isSunil?r.plan?.target2:r.target2)>Number(isSunil?r.plan?.target1:r.target1));
 const t1=t1Eligible.filter(r=>isSunil?r.metrics?.find(m=>m.method==='FIXED_T1')?.fills?.some(f=>f.reason==='T1'&&Number(f.price)>=Number(r.plan.target1)):Boolean(r.target1_at)).length;
 const t2=t2Eligible.filter(r=>isSunil?r.metrics?.find(m=>m.method==='FULL_CTC')?.fills?.some(f=>f.reason==='TARGET'&&Number(f.price)>=Number(r.plan.target2)):Boolean(r.target2_at)).length;
 const values=verified.map(pnl).filter(v=>v!=null&&Number.isFinite(Number(v))).map(Number);
 const wins=values.filter(v=>v>0).length;
 return {entries:rows.length,verified:verified.length,pending:rows.length-verified.length,closed:values.length,wins,losses:values.filter(v=>v<0).length,rate:values.length?wins*100/values.length:null,net:values.length?values.reduce((a,v)=>a+v,0):null,t1,t2,n1:t1Eligible.length,n2:t2Eligible.length};
}
const hitRate=(hit,n)=>n?hit+' / '+n+' ('+fmt(hit*100/n)+'%)':'—';
export default function BooksStrategy({data,symbol,fresh,error,busy}){
 const [base,setBase]=useState(null),[sunil,setSunil]=useState(null),[reportError,setReportError]=useState(''),[day,setDay]=useState(today),[period,setPeriod]=useState('TRIAL'),[scope,setScope]=useState('BANKNIFTY'),[clock,setClock]=useState(Date.now);
 useEffect(()=>{const t=setInterval(()=>setClock(Date.now()),5000);return()=>clearInterval(t);},[]);
 useEffect(()=>{let active=true,running=false;async function load(){if(running||document.visibilityState==='hidden')return;running=true;try{const results=await Promise.allSettled(['paperReport','sunilReport'].map(async k=>{const r=await fetch('/api/stocks?'+k+'=1',{cache:'no-store'}),d=await r.json();if(!r.ok||!d.ok||!Array.isArray(d.rows))throw Error(d.error||'Report unavailable');return d.rows;}));if(!active)return;if(results[0].status==='fulfilled')setBase(results[0].value);if(results[1].status==='fulfilled')setSunil(results[1].value);setReportError(results.some(x=>x.status==='rejected')?'Report refresh incomplete; last available records shown.':'');}finally{running=false;}}load();const t=setInterval(load,60000);return()=>{active=false;clearInterval(t);};},[]);
 const p=data?.precision,s=data?.signal,quoteAge=clock-Date.parse(s?.quoteTime||''),age=clock-Date.parse(data?.asOf||'');
 const valid=Boolean(fresh&&!error&&data?.symbol===symbol&&age>=-10000&&age<90000&&quoteAge>=-10000&&quoteAge<120000&&p?.decision==='RESEARCH PASS'&&['CE','PE'].includes(s?.side)&&p?.side===s.side&&[s.entry,s.stop,s.target1,s.target].every(v=>v!=null&&Number.isFinite(Number(v)))&&Number(s.stop)<Number(s.entry)&&Number(s.target1)>Number(s.entry)&&Number(s.target)>Number(s.target1));
 const filter=r=>period==='DAY'?r.trade_day===day:period==='TRIAL'?r.trade_day>='2026-11-27'&&r.trade_day<=today():true;
 const original=base?.filter(r=>filter(r)&&r.cohort==='CONFIRMED'&&(scope==='ALL'||r.symbol===scope))??[],books=original.filter(isBooks),sun=sunil?.filter(filter)??[];
 const comparisons=[['Mayavi Original',base===null?null:summary(original,basePnl),'Confirmed entries only'],['Sunil',sunil===null?null:summary(sun,sunilPnl,true),'Fixed T1 method; Bank Nifty'],['Books Precision',base===null?null:summary(books,basePnl),'Subset of Original; same entries and targets']];
 const comparisonMetrics=[
 ['Total trades',x=>fmt(x.entries)],
 ['Completed / verified',x=>fmt(x.verified)],
 ['T1 achieved',x=>x.n1?x.t1+' / '+x.n1:'—'],
 ['T1 success %',x=>x.n1?fmt(x.t1*100/x.n1)+'%':'—'],
 ['T2 achieved',x=>x.n2?x.t2+' / '+x.n2:'—'],
 ['T2 success %',x=>x.n2?fmt(x.t2*100/x.n2)+'%':'—'],
 ['Priced exits',x=>fmt(x.closed)],
 ['Profit trades',x=>fmt(x.wins)],
 ['Loss trades',x=>fmt(x.losses)],
 ['Break-even trades',x=>fmt(x.closed-x.wins-x.losses)],
 ['Profit win %',x=>x.rate==null?'—':fmt(x.rate)+'%'],
 ['Pending / excluded',x=>fmt(x.pending)],
 ['Gross P/L ₹ (1 lot)',x=>fmt(x.net)]
 ];
 return <section>
 <div style={card}><h2>Strategy comparison — target success and one-lot P&amp;L</h2><div style={{display:'flex',gap:12,flexWrap:'wrap'}}><label>Period <select value={period} onChange={e=>setPeriod(e.target.value)}><option value="TRIAL">Trial from 27 Nov 2026</option><option value="DAY">Selected day</option><option value="ALL">Available last 30 days</option></select></label>{period==='DAY'&&<label>Trade date <input type="date" value={day} max={today()} onChange={e=>setDay(e.target.value)}/></label>}<label>Market <select value={scope} onChange={e=>setScope(e.target.value)}><option value="BANKNIFTY">Bank Nifty — common market</option><option value="ALL">All available markets</option></select></label></div>{reportError&&<p role="alert">{reportError}</p>}
 <div style={{overflowX:'auto'}}><table aria-label="Three strategy numerical comparison" style={{width:'100%',minWidth:1250,borderCollapse:'separate',borderSpacing:0,fontSize:13,textAlign:'center',color:'#0f172a'}}><thead><tr style={{background:'#e2e8f0'}}><th scope="col" style={{position:'sticky',left:0,zIndex:2,background:'#e2e8f0',padding:'9px 12px',textAlign:'left',whiteSpace:'nowrap',borderRight:'1px solid #cbd5e1'}}>Strategy</th>{comparisonMetrics.map(([label])=><th scope="col" key={label} style={{padding:'9px 10px',minWidth:78}}>{label}</th>)}</tr></thead><tbody>{comparisons.map(([name,x],i)=><tr key={name} style={{background:i%2?'#f8fafc':'#fff'}}><th scope="row" style={{position:'sticky',left:0,zIndex:1,background:i%2?'#f8fafc':'#fff',textAlign:'left',padding:'10px 12px',fontWeight:600,whiteSpace:'nowrap',borderTop:'1px solid #cbd5e1',borderRight:'1px solid #cbd5e1'}}>{name}</th>{comparisonMetrics.map(([label,value])=><td key={label} style={{padding:'10px',whiteSpace:'nowrap',borderTop:'1px solid #cbd5e1',fontVariantNumeric:'tabular-nums',fontWeight:label.includes('%')||label.includes('P/L')?700:400,color:label.includes('P/L')&&x?color(x.net):label==='Profit trades'?'#15803d':label==='Loss trades'?'#b91c1c':'#0f172a'}}>{x?value(x):'—'}</td>)}</tr>)}</tbody></table></div>
 <small>— means no eligible result or data unavailable. Counts and percentages update from saved paper-trade reports.</small>
 <p>Target success = observed target hits divided by verified completed trades eligible for that target. Open, missing and gap outcomes are excluded and counted separately. T2 is not applicable to single-target setups; Sunil T1 uses FIXED_T1 and T2 uses FULL_CTC observed target fills. Profit win rate uses priced verified exits, not target hits. Gross P/L excludes costs and historical closing marks. Books is a subset of Original; never sum their profits. Bank Nifty is the common market, but exit methods and scan coverage differ. Small samples do not establish superiority. Reports cover at most the available last 30 days.</p></div>
 <div style={card}><h2>BOOK_RESEARCH_V1 · {symbol}</h2><p>Paper research only. Wilder ADX/DI/ATR and stricter score and liquidity confirmation. Books is a filtered subset of confirmed Mayavi setups, not an independent entry or exit engine. No broker orders.</p>
 <h2 style={{color:valid?'#15803d':'#a16207'}}>{valid?(s.side==='CE'?'CALL / CE':'PUT / PE'):'WAIT / NO TRADE'}</h2>
 {error&&<p role="alert">{error}</p>}{busy&&!data&&<p>Loading market data…</p>}
 <p>Snapshot: {data?.asOf?new Date(data.asOf).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'}):'—'} IST. Stale or unavailable quotes cannot create a signal.</p>
 <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(115px,1fr))',gap:8}}>{[['Strike',valid?s.strike:null],['Entry ₹',valid?s.entry:null],['Target 1 ₹',valid?s.target1:null],['Target 2 ₹',valid?s.target:null],['Stop loss ₹',valid?s.stop:null],['Base score',data?.weighted?.score],['ADX 14',p?.metrics?.adx],['+DI',p?.metrics?.plusDI],['−DI',p?.metrics?.minusDI],['ATR 14',p?.metrics?.atr14],['ATR ratio',p?.metrics?.atrRatio],['Score lead',p?.scoreMargin],['Spread %',p?.spreadPct]].map(([k,v])=><div key={k} style={card}><small>{k}</small><div style={{fontSize:20,fontWeight:800}}>{fmt(v)}</div></div>)}</div>
 <p>Expiry: {valid?data.expiry:'—'} · {p?.gates?.filter(g=>g.ok).length??0} / {p?.gates?.length??7} checks passed. Target levels and initial stop are inherited from the confirmed technical plan and remain fixed in the paper ledger.</p>
 {p?.gates?.map(g=><p key={g.label} style={{color:g.ok?'#15803d':'#a16207',margin:'5px 0'}}>{g.ok?'PASS':'WAIT'} — {g.label}</p>)}
 <small>Thresholds are experimental; no proven accuracy. Baseline trailing stop after T1 and time exit are unchanged.</small></div>
 <div style={card}><h2>Books paper trade log</h2><p>Automatically filtered from existing saved confirmed paper entries with a PASS at entry. Intraday tracking relies on authenticated Stocks scans; no extra background entry engine has been added.</p><div style={{overflowX:'auto'}}><table style={{width:'100%',borderCollapse:'collapse',textAlign:'left',whiteSpace:'nowrap'}}><thead><tr>{['Instrument','Expiry','Entry','T1','T2','Original SL','Active SL','T1 hit','T2 hit','Exit','P/L ₹/lot','Status'].map(k=><th key={k} style={{padding:8}}>{k}</th>)}</tr></thead><tbody>{books.map(r=><tr key={r.id} style={{borderTop:'1px solid #e2e8f0'}}>{[r.symbol+' '+r.strike+' '+r.side,r.expiry,fmt(r.entry),fmt(r.target1),fmt(r.target2),fmt(r.stop),fmt(r.active_stop??r.stop),r.target1_at?'Yes':'—',r.target2_at?'Yes':'—',fmt(r.exit_price),fmt(basePnl(r)),r.status+(r.coverage_gap?' / GAP':'')].map((v,i)=><td key={i} style={{padding:8,color:i===10?color(basePnl(r)):undefined}}>{v}</td>)}</tr>)}</tbody></table></div>{base===null?<p>Loading records…</p>:!books.length?<p>No recorded Books PASS trades for this selection.</p>:null}</div>
 </section>;
}