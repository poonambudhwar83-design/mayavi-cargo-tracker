'use client';
import OptionComparison from './OptionComparison.js';
import NiftyAnalysis from './NiftyAnalysis.js';
import {useEffect,useState} from 'react';
import StocksDashboard from './StocksDashboard.js';
import MyTradeJournal from './MyTradeJournal.js';
import OldGrowwStatement from './OldGrowwStatement.js';
const today=()=>new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'});
const initial=(date=today(),opening='')=>({date,opening,deposit:'0',withdrawal:'0',closing:'',remarks:''});
const paisa=v=>Math.round(Number(v)*100);
const rupees=v=>v===null?'—':(v/100).toLocaleString('en-IN',{style:'currency',currency:'INR'});
const tone=v=>v>0?'#15803d':v<0?'#b91c1c':'#475569';
const button={padding:'10px 14px',border:'1px solid #94a3b8',borderRadius:8,background:'#fff',color:'#172554',cursor:'pointer',fontWeight:700};
function ActualLedger(){
 const endpoint='/api/stocks-actual-ledger';
 const [rows,setRows]=useState([]),[form,setForm]=useState(initial),[busy,setBusy]=useState(true),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const forDate=(date,data)=>{const existing=data.find(r=>r.date===date);if(existing)return {...existing,closing:existing.closing??''};const prev=data.filter(r=>r.date<date).at(-1);return initial(date,prev?.closing??'');};
 useEffect(()=>{let active=true;fetch(endpoint,{cache:'no-store'}).then(r=>r.json()).then(d=>{if(!active)return;if(!d.ok)throw Error(d.error);setRows(d.rows);setForm(forDate(today(),d.rows));}).catch(e=>{if(active)setError(e.message);}).finally(()=>{if(active)setBusy(false);});return()=>{active=false;};},[endpoint]);
 const change=(k,v)=>setForm(f=>({...f,[k]:v}));
 async function save(e){e.preventDefault();setBusy(true);setError('');setNotice('');try{const res=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...form,deposit:form.deposit||'0',withdrawal:form.withdrawal||'0'})});const d=await res.json();if(!d.ok)throw Error(d.error);setRows(d.rows);setForm(forDate(form.date,d.rows));setNotice('Entry saved');}catch(e){setError(e.message);}finally{setBusy(false);}}
 let total=0;
 const computed=rows.map((r,i)=>{const next=rows[i+1],end=r.closing??next?.opening??null,estimated=r.closing===null&&end!==null;const pl=end===null?null:paisa(end)-paisa(r.opening)-paisa(r.deposit)+paisa(r.withdrawal);if(pl!==null)total+=pl;const gap=r.closing!==null&&next&&paisa(next.opening)!==paisa(r.closing);return {...r,end,estimated,pl,cumulative:pl===null?null:total,gap};});
 const last=rows.at(-1);
 const deposits=rows.reduce((s,r)=>s+paisa(r.deposit),0),withdrawals=rows.reduce((s,r)=>s+paisa(r.withdrawal),0);
 return <main style={{padding:16,color:'#172554',background:'#f8fafc'}}>
 <h2>Daily Actual P&amp;L — Groww</h2><p>Private admin ledger. Enter total settled F&amp;O account equity, not free margin. If other investments share this balance, the result is account-level P&amp;L, not F&amp;O alone. Use a consistent valuation basis and reconcile charges and unsettled positions with your broker statement.</p>
 <div style={{display:'flex',flexWrap:'wrap',gap:12}}>{[['Total recorded P&L',total],['Bank to Groww',deposits],['Groww to Bank',withdrawals],['Latest closing balance',last?.closing==null?null:paisa(last.closing)]].map(([label,value])=><div key={label} style={{flex:'1 1 160px',padding:12,background:'#fff',border:'1px solid #cbd5e1',borderRadius:10}}><small>{label}</small><div style={{fontSize:21,fontWeight:800,color:label==='Total recorded P&L'?tone(value):'#172554'}}>{rupees(value)}</div></div>)}</div>
 <form onSubmit={save} style={{marginTop:16,padding:14,background:'#fff',border:'1px solid #cbd5e1',borderRadius:10}}>
 <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(150px,1fr))',gap:12}}>
 <label>Date<input type="date" required max={today()} value={form.date} onChange={e=>{setForm(forDate(e.target.value,rows));setNotice('');}} style={{display:'block',width:'100%'}}/></label>
 {[['opening','Opening balance (₹)'],['deposit','Bank → Groww (₹)'],['withdrawal','Groww → Bank (₹)'],['closing','Closing balance (₹, optional)']].map(([k,label])=><label key={k}>{label}<input type="number" inputMode="decimal" min="0" max="99999999999.99" step="0.01" required={k==='opening'} value={form[k]} onChange={e=>change(k,e.target.value)} style={{display:'block',width:'100%',boxSizing:'border-box',padding:8}}/></label>)}
 <label>Remarks<input value={form.remarks} maxLength={1000} onChange={e=>change('remarks',e.target.value)} style={{display:'block',width:'100%',boxSizing:'border-box',padding:8}}/></label>
 </div><p style={{fontSize:13}}>Closing balance − opening balance − deposits + withdrawals. If closing is blank, the next recorded opening is used as an estimated ending balance for this interval. Record transfers occurring in that interval only once. Enter an explicit closing balance for a precise daily calculation; reconcile overnight differences separately.</p>
 <button disabled={busy} style={button} type="submit">{busy?'Working…':'Save / update daily entry'}</button> {notice&&<span role="status" style={{color:'#15803d'}}>{notice}</span>}{error&&<p role="alert" style={{color:'#b91c1c'}}>{error}</p>}
 </form>
 <h3>Daily balance history</h3><div style={{overflowX:'auto',background:'#fff'}}><table style={{borderCollapse:'collapse',whiteSpace:'nowrap',width:'100%',fontSize:13}}><thead><tr>{['Date','Opening','Bank → Groww','Groww → Bank','Closing / next opening','P&L','Cumulative','Remarks','Edit'].map(x=><th key={x} style={{textAlign:'left',padding:9,background:'#e2e8f0'}}>{x}</th>)}</tr></thead><tbody>{[...computed].reverse().map(r=><tr key={r.date} style={{borderBottom:'1px solid #cbd5e1'}}>{[r.date,rupees(paisa(r.opening)),rupees(paisa(r.deposit)),rupees(paisa(r.withdrawal)),r.end===null?'Pending':rupees(paisa(r.end))+(r.estimated?' (est.)':''),rupees(r.pl),rupees(r.cumulative),r.remarks+(r.gap?' · Next opening differs — reconcile overnight balance':'')].map((v,i)=><td key={i} style={{padding:9,color:i===5?tone(r.pl):i===6?tone(r.cumulative):'#172554',fontWeight:i===5||i===6?700:400}}>{v}</td>)}<td><button style={button} onClick={()=>{setForm(forDate(r.date,rows));setNotice('');}}>Edit</button></td></tr>)}</tbody></table>{!rows.length&&<p style={{padding:12}}>No saved entries yet.</p>}</div>
 </main>;
}
export default function StocksWithActualLedger({restricted=false}={}){const [tab,setTab]=useState('stocks');
if(restricted)return <>
  <nav aria-label="Stocks tabs" style={{display:'flex',gap:8,padding:12}}>
    <button style={button} aria-pressed={tab==='stocks'} onClick={()=>setTab('stocks')}>Strategies / Paper Trading</button>
    <button style={button} aria-pressed={tab==='books'} onClick={()=>setTab('books')}>Books Strategy</button>
  </nav>
  <StocksDashboard booksOnly={tab==='books'}/>
</>;
return <><nav aria-label="Stocks tabs" style={{display:'flex',gap:8,padding:12,flexWrap:'wrap'}}>{[['stocks','Strategies / Paper Trading'],['compare','Buying vs Hedged Selling'],['books','Books Strategy'],['actual','Daily Actual P&L'],['nifty','NIFTY Analysis'],['banknifty','Bank Nifty Analysis'],['sensex','SENSEX Analysis'],['old-statement','Old P&L Statement Upload'],['journal','My Trades']].map(([id,label])=><button key={id} onClick={()=>setTab(id)} aria-pressed={tab===id} style={{...button,background:tab===id?'#dbeafe':'#fff'}}>{label}</button>)}</nav><section aria-label="Groww API approval" style={{margin:'0 12px 12px',padding:12,border:'1px solid #94a3b8',borderRadius:10,background:'#eff6ff',color:'#172554',display:'flex',flexWrap:'wrap',alignItems:'center',gap:10}}><a href="https://groww.in/trade-api/api-keys" target="_blank" rel="noopener noreferrer" style={{...button,background:'#1d4ed8',color:'#fff',textDecoration:'none',display:'inline-block'}}>Approve Groww API</a><span style={{fontSize:13}}>Opens Groww in a new tab. Approve your existing API key if listed, then return to Stocks and refresh. Approval does not itself verify live data.</span></section>{tab==='compare'?<OptionComparison/>:(tab==='nifty'||tab==='banknifty'||tab==='sensex')?<NiftyAnalysis sensex={tab==='sensex'} key={tab} bank={tab==='banknifty'}/>:tab==='journal'?<MyTradeJournal/>:tab==='actual'?<ActualLedger/>:tab==='old-statement'?<OldGrowwStatement/>:<StocksDashboard booksOnly={tab==='books'}/>}</>;}
