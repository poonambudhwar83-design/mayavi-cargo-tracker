'use client';
import {useEffect,useState} from 'react';
import OldEquityExcel from './OldEquityExcel.js';
import OldReportFileUpload from './OldReportFileUpload.js';
import {categories,totals,validateRow,duplicateStatus} from '../lib/oldGrowwStatement.mjs';
const endpoint='/api/stocks-old-statement';
const money=v=>v==null?'Pending':(Number(v)/100).toLocaleString('en-IN',{style:'currency',currency:'INR'});
const input={padding:7,border:'1px solid #94a3b8',borderRadius:5,background:'#fff',color:'#172554'};
const button={...input,fontWeight:700,cursor:'pointer'};
const blank=()=>({date:'',description:'',category:'review',debit:'',credit:'',balance:'',selected:true});
const currentYear=new Date().getFullYear();
function daily(rows){
 const map=new Map();for(const r of rows){const a=map.get(r.date)||[];a.push(r);map.set(r.date,a);}
 return [...map.entries()].sort((a,b)=>b[0].localeCompare(a[0])).map(([date,rs])=>{
 const t=totals(rs),net=rs.reduce((n,r)=>n+Number(r.credit)-Number(r.debit),0);
 // Only show daily cash opening/closing if a single consistent running-balance path exists.
 let opening=null,closing=null;
 if(rs.every(r=>r.balance!=null)){
 const edges=rs.map(r=>({end:Number(r.balance),start:Number(r.balance)-Number(r.credit)+Number(r.debit)}));
 const possible=edges.filter((e,i)=>!edges.some((x,j)=>i!==j&&x.end===e.start));
 if(possible.length===1){let cur=possible[0].start;const remaining=[...edges];let valid=true;while(remaining.length){const matches=remaining.map((e,i)=>({e,i})).filter(x=>x.e.start===cur);if(matches.length!==1){valid=false;break;}const match=matches[0];cur=match.e.end;remaining.splice(match.i,1);}if(valid){opening=possible[0].start;closing=cur;}}
 }
 return {date,...t,opening,closing,net};
 });
}
export default function OldGrowwStatement(){
 const [rows,setRows]=useState([]),[draft,setDraft]=useState([]),[source,setSource]=useState(''),[files,setFiles]=useState([]),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[confirmed,setConfirmed]=useState(false),[year,setYear]=useState('old');
 useEffect(()=>{fetch(endpoint,{cache:'no-store'}).then(r=>r.json()).then(d=>{if(!d.ok)throw Error(d.error);setRows(d.rows);}).catch(e=>setError(e.message));},[]);
 const draftStatus=(r,others)=>{try{return duplicateStatus(validateRow(r),others);}catch{return '';}};
 const validDraft=r=>{try{return validateRow(r);}catch{return null;}};
 const loadDraft=d=>{setDraft(prev=>{const next=[...prev];for(const r of d.rows||[]){const sameImage=d.imageHash&&next.some(x=>x.imageHash===d.imageHash&&x.sourceLine===r.sourceLine&&x.date===r.date);if(sameImage)continue;const candidates=[...rows,...next.map(validDraft).filter(Boolean)],status=draftStatus(r,candidates);if(status==='exact')continue;next.push({...r,imageHash:d.imageHash||'',selected:r.selected!==false&&status!=='possible',confirmDistinct:false});}return next;});setConfirmed(false);};
 async function scan(){setBusy(true);setError('');setNotice('');try{let count=0,duplicates=0,failures=[];for(const file of files){try{const body=new FormData();body.append('photo',file);const d=await fetch(endpoint,{method:'POST',body}).then(r=>r.json());if(!d.ok)throw Error(d.error);loadDraft(d);if(d.duplicateImage)duplicates++;else setSource(v=>[v,d.text].filter(Boolean).join('\n'));count+=(d.rows||[]).length;}catch(e){failures.push(file.name+': '+e.message);}}setNotice(count+' candidate entries read; '+duplicates+' repeat screenshot(s) recognized. Exact duplicates skipped; review possible overlaps before saving.');if(failures.length)setError(failures.join(' · '));}finally{setBusy(false);}}
 async function parse(){setBusy(true);setError('');try{const d=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'parse',text:source})}).then(r=>r.json());if(!d.ok)throw Error(d.error);loadDraft(d);setNotice(d.rows.length+' candidate rows added. Check for overlaps.');}catch(e){setError(e.message);}finally{setBusy(false);}}
 async function save(){setBusy(true);setError('');try{const d=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'save',reviewed:confirmed,rows:draft.filter(r=>r.selected)})}).then(r=>r.json());if(!d.ok)throw Error(d.error);setRows(d.rows);setDraft(draft.filter(r=>!r.selected));setConfirmed(false);setNotice(d.inserted+' saved; '+d.skipped+' identical rows skipped.');}catch(e){setError(e.message);}finally{setBusy(false);}}
 const update=(i,k,v)=>{setDraft(a=>a.map((r,j)=>i===j?{...r,...(k==='confirmDistinct'||k==='selected'?{}:{confirmDistinct:false}),[k]:v}:r));setConfirmed(false);};
 const selected=rows.filter(r=>year==='all'||(year==='old'?Number(r.date.slice(0,4))<currentYear:r.date.startsWith(year)));
 const years=[...new Set(rows.map(r=>r.date.slice(0,4)))].sort().reverse(),t=totals(selected);
 const th={padding:8,textAlign:'left',background:'#e2e8f0'},td={padding:8,borderBottom:'1px solid #cbd5e1'};
 return <main style={{padding:16,color:'#172554',background:'#f8fafc'}}>
 <h2>Old P&amp;L — Groww Statement Import</h2>
 <p>Upload each Groww report in its own section. Stocks/F&O profit reports and cash ledger transactions remain separate, so cash settlements are not counted as profit twice.</p>
 <OldEquityExcel/><OldEquityExcel segment="fno"/>
 <OldReportFileUpload kind="balance" title="Groww Balance Statement / Client Fund Ledger" onDraft={loadDraft}/>
 <OldReportFileUpload kind="orders" title="Stocks — Order History"/>
 <OldReportFileUpload kind="holdings" title="Stocks — Holdings Statement"/>
 <OldReportFileUpload kind="dividend" title="Dividend Report (optional)"/>
 <details><summary>Manual entry / paste statement text (optional)</summary><textarea rows={8} value={source} onChange={e=>setSource(e.target.value)} style={{...input,width:'100%',boxSizing:'border-box'}}/><button style={button} disabled={busy||!source.trim()} onClick={parse}>Parse text into draft</button></details>
 <h3>Review before saving ({draft.length})</h3><button style={button} onClick={()=>{setDraft(a=>[...a,blank()]);setConfirmed(false);}}>Add missing row</button>
 {draft.length>0&&<><div style={{overflowX:'auto',margin:'10px 0'}}><table style={{borderCollapse:'collapse',whiteSpace:'nowrap',background:'#fff'}}><thead><tr>{['Save','Date','Description','Category','Debit ₹','Credit ₹','Running cash balance ₹','Source text','Duplicate check','Remove draft'].map(x=><th key={x} style={th}>{x}</th>)}</tr></thead><tbody>{draft.map((r,i)=>{const status=draftStatus(r,[...rows,...draft.slice(0,i).map(validDraft).filter(Boolean)]);return <tr key={i}><td style={td}><input type="checkbox" checked={r.selected} onChange={e=>update(i,'selected',e.target.checked)}/></td>{['date','description'].map(k=><td key={k} style={td}><input style={input} type={k==='date'?'date':'text'} value={r[k]} onChange={e=>update(i,k,e.target.value)}/></td>)}<td style={td}><select style={input} value={r.category} onChange={e=>update(i,'category',e.target.value)}>{Object.entries(categories).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></td>{['debit','credit','balance'].map(k=><td key={k} style={td}><input style={{...input,width:100}} inputMode="decimal" value={r[k]} onChange={e=>update(i,k,e.target.value)}/></td>)}<td style={{...td,maxWidth:250,whiteSpace:'normal',fontSize:12}}>{r.sourceLine}</td><td style={{...td,color:status?'#92400e':'#15803d',whiteSpace:'normal',minWidth:140}}>{status==='exact'?'Identical entry — skipped on save':status==='possible'?<><strong>Possible duplicate</strong><label style={{display:'block'}}><input type="checkbox" checked={!!r.confirmDistinct} onChange={e=>update(i,'confirmDistinct',e.target.checked)}/> Verified separate transaction</label></>: 'No matching saved entry'}</td><td style={td}><button style={button} onClick={()=>{setDraft(a=>a.filter((_,j)=>i!==j));setConfirmed(false);}}>Remove</button></td></tr>;})}</tbody></table></div><label><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> I checked all selected rows against the statement, including signs, dates and categories.</label> <button style={button} disabled={busy||!confirmed||!draft.some(r=>r.selected)} onClick={save}>Save reviewed entries</button></>}
 {error&&<p role="alert" style={{color:'#b91c1c'}}>{error}</p>}{notice&&<p role="status">{notice}</p>}
 <h3>Historical statement totals</h3><label>Period <select style={input} value={year} onChange={e=>setYear(e.target.value)}><option value="old">Before {currentYear}</option><option value="all">All years</option>{years.map(y=><option key={y}>{y}</option>)}</select></label>
 <div style={{display:'flex',flexWrap:'wrap',gap:8,margin:'12px 0'}}>{[['Bank deposits',t.deposit],['Bank withdrawals',t.withdrawal],['Equity purchases',t.equity_buy],['Equity sales',t.equity_sell],['F&O cash settlement',t.fno_settlement],['Explicit F&O realized P&L',t.fno_pl_count?t.fno_pl:null],['Explicit equity realized P&L',t.equity_pl_count?t.equity_pl:null],['Recorded charges',t.charges],['Dividends',t.dividend]].map(([k,v])=><div key={k} style={{padding:10,minWidth:145,background:'#fff',border:'1px solid #cbd5e1',borderRadius:8}}><small>{k}</small><div style={{fontWeight:800,color:v<0?'#b91c1c':'#172554'}}>{money(v)}</div></div>)}</div>
 <p>Cash settlement is not automatically realized P&amp;L. Equity sales minus purchases is not profit if holdings remain open or purchase cost is missing. For exact historical equity / F&amp;O realized loss, provide the Groww segment-wise P&amp;L report or complete matched trade data. Do not add explicit P&amp;L and cash settlements together.</p>
 <h3>Daily statement summary</h3><div style={{overflowX:'auto'}}><table style={{borderCollapse:'collapse',whiteSpace:'nowrap',width:'100%',background:'#fff'}}><thead><tr>{['Date','Opening cash','Deposit','Withdrawal','Equity buy','Equity sell','F&O settlement','Explicit F&O P&L','Explicit equity P&L','Charges','Dividend','Other cash','Net cash change','Closing cash'].map(x=><th key={x} style={th}>{x}</th>)}</tr></thead><tbody>{daily(selected).map(r=><tr key={r.date}>{[r.date,money(r.opening),money(r.deposit),money(r.withdrawal),money(r.equity_buy),money(r.equity_sell),money(r.fno_settlement),money(r.fno_pl_count?r.fno_pl:null),money(r.equity_pl_count?r.equity_pl:null),money(r.charges),money(r.dividend),money(r.other),money(r.net),money(r.closing)].map((x,i)=><td key={i} style={td}>{x}</td>)}</tr>)}</tbody></table></div>
 <h3>Saved transactions ({selected.length})</h3><div style={{overflowX:'auto'}}><table style={{borderCollapse:'collapse',whiteSpace:'nowrap',width:'100%',background:'#fff'}}><thead><tr>{['Date','Description','Category','Debit','Credit','Running cash balance'].map(x=><th key={x} style={th}>{x}</th>)}</tr></thead><tbody>{selected.map(r=><tr key={r.row_key}>{[r.date,r.description,categories[r.category],money(r.debit),money(r.credit),money(r.balance)].map((x,i)=><td key={i} style={td}>{x}</td>)}</tr>)}</tbody></table></div></main>;
}
