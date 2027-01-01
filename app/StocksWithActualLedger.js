'use client';
import AdminPaper from './AdminPaper.js';
import EarlyPaper from './EarlyPaper.js';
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
export default function StocksWithActualLedger({restricted=false,mainAdmin=false}={}){const [tab,setTab]=useState('stocks');
if(restricted)return <>
  <nav aria-label="Stocks tabs" style={{display:'flex',gap:8,padding:12}}>
    <button style={button} aria-pressed={tab==='stocks'} onClick={()=>setTab('stocks')}>Strategies / Paper Trading</button>
    <button style={button} aria-pressed={tab==='books'} onClick={()=>setTab('books')}>Books Strategy</button>
  </nav>
  <StocksDashboard booksOnly={tab==='books'}/>
</>;
return <><nav aria-label="Stocks tabs" style={{display:'flex',gap:8,padding:12,flexWrap:'wrap'}}>{[['stocks','Strategies / Paper Trading'],...(mainAdmin?[['daily','Analysis'],['abacus','Abacus']]:[]),['compare','Buying vs Hedged Selling'],['books','Books Strategy'],['actual','Daily Actual P&L'],['nifty','NIFTY Analysis'],['nifty-paper','NIFTY Paper Trading'],['banknifty','Bank Nifty Analysis'],['banknifty-paper','Bank Nifty Paper Trading'],['sensex','SENSEX Analysis'],['sensex-paper','SENSEX Paper Trading'],['midcpnifty-paper','MIDCAP NIFTY Paper Trading'],['old-statement','Old P&L Statement Upload'],['journal','My Trades']].map(([id,label])=><button key={id} onClick={()=>setTab(id)} aria-pressed={tab===id} style={{...button,background:tab===id?'#dbeafe':'#fff'}}>{label}</button>)}</nav><section aria-label="Groww API approval" style={{margin:'0 12px 12px',padding:12,border:'1px solid #94a3b8',borderRadius:10,background:'#eff6ff',color:'#172554',display:'flex',flexWrap:'wrap',alignItems:'center',gap:10}}><a href="https://groww.in/trade-api/api-keys" target="_blank" rel="noopener noreferrer" style={{...button,background:'#1d4ed8',color:'#fff',textDecoration:'none',display:'inline-block'}}>Approve Groww API</a><span style={{fontSize:13}}>Opens Groww in a new tab. Approve your existing API key if listed, then return to Stocks and refresh. Approval does not itself verify live data.</span></section>{mainAdmin&&tab==='abacus'?<AdminPaper key="abacus" abacus/>:mainAdmin&&tab==='daily'?<AdminPaper/>:tab.endsWith('-paper')?<EarlyPaper key={tab} symbol={tab.split('-')[0].toUpperCase()}><ManualPaper symbol={tab.split('-')[0].toUpperCase()}/></EarlyPaper>:tab==='compare'?<OptionComparison/>:(tab==='nifty'||tab==='banknifty'||tab==='sensex')?<NiftyAnalysis sensex={tab==='sensex'} key={tab} bank={tab==='banknifty'}/>:tab==='journal'?<MyTradeJournal/>:tab==='actual'?<ActualLedger/>:tab==='old-statement'?<OldGrowwStatement/>:<StocksDashboard showJournal booksOnly={tab==='books'}/>}</>;}


const paperFields=[
 ['strike','Strike',1,1000000],['lots','Lots',1,10000],['size','Units per lot',1,1000],
 ['buy','Buy premium (₹)',0.01,1000000],['exit','Exit premium (₹)',0,1000000],
 ['fees','Total costs (₹)',0,1000000]
];
function ManualPaper({symbol}){
 const paperKey='mayavi.stocks.'+symbol.toLowerCase()+'.paper.v1';
 const [draft,setDraft]=useState({option:'PE',strike:symbol==='SENSEX'?'82300':'',lots:'1',size:symbol==='SENSEX'?'20':'',buy:'401.60',exit:'391.60',fees:'0',expiry:''});
 const [rows,setRows]=useState([]);
 const [ready,setReady]=useState(false);
 const [error,setError]=useState('');
 useEffect(()=>{
   try{
     const saved=JSON.parse(localStorage.getItem(paperKey)||'[]');
     if(!Array.isArray(saved)||!saved.every(r=>r&&Number.isSafeInteger(r.net)))throw Error();
     setRows(saved);
     setReady(true);
   }catch{setError('Browser storage unavailable or damaged. Calculator only.');}
 },[paperKey]);
 function save(next){
   try{
     localStorage.setItem(paperKey,JSON.stringify(next));
     setRows(next);
     setError('');
   }catch{setError('Could not save changes. Check browser storage.');}
 }
 function download(){
   const data=rows.map(r=>[r.date,r.option,r.strike,r.expiry,r.lots,r.size,r.qty,r.buy,r.exit,r.fees,(r.net/100).toFixed(2)]
     .map(v=>String(v).replace(/[^a-zA-Z0-9.:-]/g,'')).join(','));
   const link=document.createElement('a');
   link.href=URL.createObjectURL(new Blob([['Date IST,Option,Strike,Expiry,Lots,Units per lot,Quantity,Buy INR,Exit INR,Costs INR,Net INR',...data].join('\r\n')],{type:'text/csv'}));
   link.download=symbol+'-paper.csv';
   link.click();
   setTimeout(()=>URL.revokeObjectURL(link.href),1000);
 }
 const field=k=>({value:draft[k],onChange:e=>setDraft({...draft,[k]:e.target.value}),
   style:{width:'100%',minWidth:0,boxSizing:'border-box',padding:10,display:'block',border:'1px solid #94a3b8',borderRadius:6,background:'white',color:'#172554',fontSize:16}});
 const valid=paperFields.every(([k,,min,max])=>draft[k]!==''&&+draft[k]>=min&&+draft[k]<=max&&
   (min===1?Number.isInteger(+draft[k]):Math.abs(+draft[k]*100-paisa(draft[k]))<0.000001));
 const qty=draft.lots*draft.size;
 const paid=paisa(draft.buy)*qty;
 const risk=paid+paisa(draft.fees);
 const net=paisa(draft.exit)*qty-risk;
 const grid={display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,160px),1fr))',gap:12};
 const total=rows.reduce((sum,r)=>sum+r.net,0);
 return <section aria-label={symbol+" paper simulator"} style={{margin:12,padding:16,background:'white',border:'1px solid #cbd5e1',borderRadius:12,color:'#172554'}}>
   <h2 style={{margin:0}}>{symbol} manual practice</h2>
   <p>Buy options · Manual simulation only. Sample prices and lot size are editable. Check the contract size for your expiry. No broker orders or live quotes.</p>
   <form onSubmit={e=>{e.preventDefault();if(valid&&ready)save([{...draft,date:today(),qty,net},...rows]);}}>
     <div style={grid}>
       <label>Option<select {...field('option')}><option>PE</option><option>CE</option></select></label>
       <label>Expiry (optional)<input type="date" {...field('expiry')}/></label>
       {paperFields.map(([k,label,min,max])=><label key={k}>{label}<input required type="number" min={min} max={max} step={min===1?1:0.01} {...field(k)}/></label>)}
     </div>
     <div aria-live="polite" style={{...grid,margin:'16px 0'}}>
       {[['Quantity',qty],['Premium paid',rupees(paid)],['Max loss incl. costs',rupees(risk)],['Net paper P&L',rupees(net)]].map(([name,value])=>
         <div key={name} style={{background:'#eff6ff',padding:12,borderRadius:8,overflowWrap:'anywhere'}}>{name}
           <strong style={{display:'block',fontSize:18,color:name==='Net paper P&L'?tone(net):'#172554'}}>{valid?value:'—'}</strong>
         </div>)}
     </div>
     <button type="submit" style={{...button,background:'#1d4ed8',color:'white'}} disabled={!valid||!ready}>Save paper result</button>
   </form>
   <p>Net P&L = (exit premium − buy premium) × quantity − costs. Try a ₹10 change in premium to compare both outcomes.</p>
   <h3 aria-live="polite">Paper journal ({rows.length}) · <span style={{color:tone(total)}}>{rupees(total)}</span></h3>
   <p>Saved in this browser only. Separate from Daily Actual P&L and My Trades.</p>
   {error&&<p role="alert">{error}</p>}
   <button type="button" style={button} disabled={!rows.length} onClick={download}>Download CSV</button>
   {rows.map((r,i)=><div key={i} style={{display:'flex',alignItems:'center',gap:12,flexWrap:'wrap',borderBottom:'1px solid #cbd5e1',padding:'12px 0'}}>
     <div style={{marginRight:'auto'}}><strong>{r.date} · {r.strike} {r.option} {r.expiry&&' · Expiry '+r.expiry}</strong>
       <div>{r.lots} × {r.size} = {r.qty} units · ₹{r.buy} → ₹{r.exit} · Costs ₹{r.fees}</div></div>
     <strong style={{color:tone(r.net)}}>{rupees(r.net)}</strong>
     <button type="button" style={button} onClick={()=>{if(window.confirm('Remove this paper result?'))save(rows.filter((_,j)=>j!==i));}}>Remove</button>
   </div>)}
 </section>;
}
