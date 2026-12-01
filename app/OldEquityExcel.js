'use client';
import {useEffect,useState} from 'react';
import {reportTotals} from '../lib/growwEquityExcel.mjs';

async function readResponse(response){
 const raw=await response.text();let d;
 try{d=JSON.parse(raw);}catch{
 if(response.status===504||/timed?\s*out|timeout|FUNCTION_INVOCATION_TIMEOUT/i.test(raw))throw Error('Excel processing timed out. Existing reports are safe. Retry with the same file or a smaller period.');
 if(response.status===413)throw Error('Excel file exceeds upload size limit. Export a smaller period.');
 throw Error('Server could not complete the request (HTTP '+response.status+'). Your saved reports are safe; retry.');
 }
 if(!response.ok||!d.ok)throw Error(d.error||'Unable to process report');return d;
}
const money=v=>v==null?'Pending':(Number(v)/100).toLocaleString('en-IN',{style:'currency',currency:'INR'});
const input={padding:8,border:'1px solid #94a3b8',borderRadius:6,color:'#172554',background:'#fff'};
const btn={...input,fontWeight:700,cursor:'pointer'};
const th={padding:8,textAlign:'left',background:'#e2e8f0'},td={padding:8,borderBottom:'1px solid #cbd5e1'};
const color=v=>v==null?'#64748b':v<0?'#b91c1c':v>0?'#15803d':'#172554';
export default function OldEquityExcel({segment='equity'}){
 const fno=segment==='fno',title=fno?'F&O P&L':'Stocks P&L',endpoint=fno?'/api/stocks-old-fno-excel':'/api/stocks-old-equity-excel';
 const [files,setFiles]=useState([null,null,null]),[activeSlot,setActiveSlot]=useState(null),[draft,setDraft]=useState(null),[sheets,setSheets]=useState([]),[start,setStart]=useState(''),[end,setEnd]=useState(''),[charges,setCharges]=useState(''),[reviewed,setReviewed]=useState(false),[reports,setReports]=useState([]),[pending,setPending]=useState([]),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[period,setPeriod]=useState('all');
 useEffect(()=>{
 let active=true,inflight=false;
 async function refreshReports(){if(inflight)return;inflight=true;try{const d=await fetch(endpoint,{cache:'no-store'}).then(readResponse);if(!active)return;setReports(d.reports);setPending(d.drafts||[]);setDraft(current=>current&&d.reports.some(r=>r.file_hash===current.hash)?null:current);}catch(e){if(active)setError(e.message);}finally{inflight=false;}}
 refreshReports();
 const onFocus=()=>{if(document.visibilityState==='visible')refreshReports();};
 window.addEventListener('focus',onFocus);document.addEventListener('visibilitychange',onFocus);
 const timer=setInterval(onFocus,30000);
 return()=>{active=false;clearInterval(timer);window.removeEventListener('focus',onFocus);document.removeEventListener('visibilitychange',onFocus);};
 },[endpoint]);
 function openDraft(d){
 setDraft(d);setReviewed(false);setCharges('');
 const clean=d.sheets.filter(s=>!s.issues.length&&s.rows.length);
 const prefer=clean.find(s=>fno?/contract\s*level/i.test(s.name):/trade\s*level/i.test(s.name));
 setSheets(prefer?[prefer.name]:clean.length===1?[clean[0].name]:[]);
 const iso=d.filename.match(/(\d{4}-\d{2}-\d{2})_(\d{4}-\d{2}-\d{2})/);
 const eu=d.filename.match(/(\d{2})-(\d{2})-(\d{4})_(\d{2})-(\d{2})-(\d{4})/);
 setStart(iso?iso[1]:eu?eu[3]+'-'+eu[2]+'-'+eu[1]:'');setEnd(iso?iso[2]:eu?eu[6]+'-'+eu[5]+'-'+eu[4]:'');
 setNotice('Workbook read. Confirm the date range and select one non-duplicated detail sheet.');
 }
 async function resume(hash){setBusy(true);setError('');try{const d=await fetch(endpoint+'?draft='+encodeURIComponent(hash),{cache:'no-store'}).then(readResponse);setActiveSlot(null);openDraft(d);}catch(e){setError(e.message);}finally{setBusy(false);}}
 async function upload(slot){const file=files[slot];if(!file||draft)return;setActiveSlot(slot);setBusy(true);setError('');setNotice('');setDraft(null);setReviewed(false);setCharges('');try{const body=new FormData();body.append('file',file);const d=await fetch(endpoint,{method:'POST',body}).then(readResponse);if(!d.ok)throw Error(d.error);if(d.duplicate){setNotice(d.message);return;}openDraft(d);setPending(a=>a.some(x=>x.file_hash===d.hash)?a:[...a,{file_hash:d.hash,filename:d.filename}]);}catch(e){setError(e.message);}finally{setBusy(false);}}
 async function save(){setBusy(true);setError('');try{const d=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'save',hash:draft.hash,start,end,sheets,reportCharges:charges,reviewed})}).then(readResponse);if(!d.ok)throw Error(d.error);setReports(d.reports);setPending(a=>a.filter(x=>x.file_hash!==draft.hash));setDraft(null);setReviewed(false);setPeriod('all');setNotice(d.duplicate?'Already saved; no duplicate created.':title+' report saved.');}catch(e){setError(e.message);}finally{setBusy(false);}}
 const detail=draft?.sheets.filter(s=>sheets.includes(s.name)).flatMap(s=>s.rows)||[],preview=reportTotals(detail,charges.trim()&&Number.isFinite(Number(charges))?Math.round(Number(charges)*100):null);
 const shown=reports.filter(r=>period==='all'||r.file_hash===period);
 const sums=k=>shown.length&&shown.every(r=>r.totals[k]!=null)?shown.reduce((n,r)=>n+Number(r.totals[k]),0):null;
 const table=(rows,previewMode=false)=><div style={{overflowX:'auto',background:'#fff'}}><table style={{borderCollapse:'collapse',whiteSpace:'nowrap',width:'100%',fontSize:13}}><thead><tr>{[fno?'Contract':'Stock',fno?'Expiry':'ISIN','Quantity','Buy date','Buy price','Buy value','Sell date','Sell price','Sell value','Realized P&L','Charges','Net P&L','Type / remark','Source row'].map(h=><th key={h} style={th}>{h}</th>)}</tr></thead><tbody>{rows.map((r,i)=><tr key={i}>{[r.stock,fno?(r.expiry??'—'):r.isin,r.quantity??'—',r.buyDate??'—',r.buyPrice??'—',money(r.buyValue),r.sellDate??'—',r.sellPrice??'—',money(r.sellValue),money(r.gross),money(r.charges),money(r.net),r.remark,(r.sheet||'')+' '+r.sourceRow].map((v,j)=><td key={j} style={{...td,color:j===9?color(r.gross):j===11?color(r.net):'#172554'}}>{v}</td>)}</tr>)}</tbody></table>{!rows.length&&<p style={{padding:8}}>No detail rows.</p>}</div>;
 return <section style={{margin:'16px 0',padding:12,border:'1px solid #94a3b8',borderRadius:9,background:'#fff'}}>
 <h2>{title} — Excel Import</h2><p>Upload Groww's original {title} .xlsx. Report P&amp;L is stored separately from bank cash movements and is not added to fund ledger settlements.</p>
 <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(260px,1fr))',gap:10}}>{Array.from({length:fno?3:1},(_,slot)=><div key={slot} style={{padding:10,border:'1px solid #cbd5e1',borderRadius:8}}><label style={{display:'block',fontWeight:700}}>{fno?'F&O P&L — Report '+(slot+1):'Stocks P&L Excel'}<input style={{display:'block',marginTop:8,maxWidth:'100%'}} type="file" accept=".xlsx" disabled={busy||!!draft} onChange={e=>{const chosen=e.target.files?.[0]||null;setFiles(prev=>prev.map((old,i)=>i===slot?chosen:old));}}/></label><button style={{...btn,marginTop:8}} disabled={busy||!!draft||!files[slot]} onClick={()=>upload(slot)}>{busy&&activeSlot===slot?'Reading Excel…':'Read Excel'}</button></div>)}</div>
 {fno&&<p style={{fontSize:12}}>Choose each of the three reports separately, then read and save them in turn. All three use the same F&O ledger; the combined total appears under All imported periods. Duplicate files and overlapping periods are blocked.</p>}
 {pending.length>0&&!draft&&<div><h3>Previously uploaded — pending review</h3>{pending.map(p=><div key={p.file_hash}>{p.filename} <button style={btn} disabled={busy} onClick={()=>resume(p.file_hash)}>Resume review</button></div>)}</div>}
 {draft&&<div style={{marginTop:12}}><h3>Review{fno&&activeSlot!=null?' Report '+(activeSlot+1):''}: {draft.filename}</h3><div style={{display:'flex',gap:10,flexWrap:'wrap'}}><label>Report from <input style={input} type="date" value={start} onChange={e=>{setStart(e.target.value);setReviewed(false);}}/></label><label>Report to <input style={input} type="date" value={end} onChange={e=>{setEnd(e.target.value);setReviewed(false);}}/></label><label>Total report charges ₹ (if stated separately)<input style={input} type="number" min="0" step="0.01" value={charges} onChange={e=>{setCharges(e.target.value);setReviewed(false);}}/></label></div><p style={{fontSize:12}}>Select the actual date range of the downloaded report, not just the first and last sale dates. If individual trade charges are already supplied, the total is not deducted twice.</p>
 {draft.sheets.map(s=><div key={s.name}><label><input type="radio" name={segment+"-detail-sheet"} checked={sheets.includes(s.name)} disabled={!!s.issues.length||!s.rows.length} onChange={()=>{setSheets([s.name]);setReviewed(false);}}/> {s.name} — {s.rows.length} detail rows</label>{s.issues.length>0&&<details style={{color:'#92400e'}}><summary>Excluded from import — {s.issues.length} unclear rows</summary><p>{s.issues.join('; ')}</p></details>}</div>)}
 {draft.warnings?.map((w,i)=><p key={i} style={{color:'#92400e'}}>{w}</p>)}<p>Preview totals: Gross {money(preview.gross)} · Charges {money(preview.charges)} · Net {money(preview.net)}</p><p style={{fontSize:12}}>Only one detail sheet is used. Summary and trade-level views can represent the same transactions.</p>{table(detail.slice(0,200),true)}{detail.length>200&&<small>Showing first 200 of {detail.length} records; totals and saved data include all selected records.</small>}
 <label style={{display:'block',margin:'10px 0'}}><input type="checkbox" checked={reviewed} onChange={e=>setReviewed(e.target.checked)}/> Verified the report period, selected detail sheet and charges. Only one sheet is included to prevent double counting.</label>
 <button style={btn} disabled={busy||!reviewed||!start||!end||!detail.length} onClick={save}>Save verified report</button> <button style={btn} disabled={busy} onClick={()=>{setDraft(null);setReviewed(false);setActiveSlot(null);setNotice('Draft closed without saving.');}}>Cancel review</button></div>}
 {notice&&<p role="status">{notice}</p>}{error&&<p role="alert" style={{color:'#b91c1c'}}>{error}</p>}
 <h3>Saved {title} reports ({reports.length})</h3><label>Period <select style={input} value={period} onChange={e=>setPeriod(e.target.value)}><option value="all">{fno?'Combined F&O P&L — all reports':'All imported periods'}</option>{reports.map(r=><option key={r.file_hash} value={r.file_hash}>{r.period_start} – {r.period_end}</option>)}</select></label>
 <div style={{display:'flex',flexWrap:'wrap',gap:10,margin:'12px 0'}}>{[['Realized gross P&L','gross'],['Brokerage / charges','charges'],['Net P&L','net']].map(([label,k])=><div key={k} style={{border:'1px solid #cbd5e1',padding:10,borderRadius:8,minWidth:140}}><small>{label}</small><div style={{fontWeight:800,color:color(sums(k))}}>{money(sums(k))}</div></div>)}</div>
 <div style={{overflowX:'auto'}}><table style={{borderCollapse:'collapse',whiteSpace:'nowrap',width:'100%'}}><thead><tr>{['Period start','Period end','Rows','Realized gross','Charges','Net P&L','Report'].map(h=><th key={h} style={th}>{h}</th>)}</tr></thead><tbody>{shown.map(r=><tr key={r.file_hash}>{[r.period_start,r.period_end,r.details.length,money(r.totals.gross),money(r.totals.charges),money(r.totals.net),r.filename].map((v,i)=><td key={i} style={td}>{v}</td>)}</tr>)}</tbody></table></div>
 <details><summary>{fno?'Contract-wise':'Stock-wise'} saved detail</summary>{table(shown.flatMap(r=>r.details))}</details><p style={{fontSize:12}}>Missing charges stay pending. Do not subtract charges again when the broker's net figure already includes them. Overlapping report periods are blocked.</p>
 </section>;
}
