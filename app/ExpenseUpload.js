'use client';
import {useEffect,useState,useRef} from 'react';

const url='/api/import-expenses';
export const expenseMoney=paise=>paise==null?'—':(paise/100).toLocaleString('en-IN',
  {style:'currency',currency:'INR',minimumFractionDigits:2});

export function useImportExpenses(enabled){
  const [amounts,setAmounts]=useState({});
  const [revision,setRevision]=useState(0);
  const [error,setError]=useState('');
  useEffect(()=>{
    if(!enabled)return;
    let active=true;
    async function refresh(){
      try{
        const response=await fetch(url,{cache:'no-store'});
        const data=await response.json();
        if(!response.ok)throw Error();
        if(active){
          // Only a consolidated row has a bare MAWB key. Part rows always look up their own key.
          const values=data.amounts;
          for(const [key,amount] of Object.entries(values)){
            if(!key.includes('::'))continue;
            const awb=key.split('::')[0];
            values[awb]=(values[awb]??0)+amount;
          }
          setAmounts(values);setError('');
        }
      }catch{if(active)setError('Unable to refresh expenses. Values may be out of date.')}
    }
    refresh();
    const timer=setInterval(refresh,60000);
    return ()=>{active=false;clearInterval(timer)};
  },[revision,enabled]);
  return {amounts,error,reload:()=>setRevision(n=>n+1)};
}

export default function ExpenseUpload({expenses}){
  const input=useRef(null);
  const [busy,setBusy]=useState(false);
  const [summary,setSummary]=useState(null);
  const [error,setError]=useState('');
  async function upload(event){
    const file=event.target.files?.[0];
    event.target.value='';
    if(!file||busy)return;
    setBusy(true);setSummary(null);setError('');
    try{
      if(!/\.xlsx$/i.test(file.name)||file.size>4000000)throw Error('Choose an .xlsx file up to 4 MB.');
      const response=await fetch(url,{method:'POST',headers:{'X-Mayavi-Upload':'expense'},body:file});
      const data=await response.json();
      if(!response.ok)throw Error(data.error||'Upload failed.');
      setSummary(data.summary);
      expenses.reload();
    }catch(e){setError(e.message||'Upload failed. Refresh and check before retrying.')}
    finally{setBusy(false)}
  }
  const s=summary;
  return <section style={{margin:'10px 0',color:'#183556',fontSize:14}}>
    <input ref={input} type="file" accept=".xlsx" onChange={upload} hidden/>
    <button type="button" disabled={busy} onClick={()=>input.current.click()}
      style={{background:'#126450',color:'white',padding:'11px 15px',border:0,borderRadius:9,fontWeight:800,cursor:'pointer'}}>
      {busy?'Uploading…':'Upload Expense Excel'}</button>
    <small style={{marginLeft:10}}>All months · .xlsx up to 4 MB · Reporting only</small>
    {(error||expenses.error)&&<p role="alert">{error||expenses.error}</p>}
    {s&&<div role="status" style={{padding:14,marginTop:10,background:'#f1f7fa',border:'1px solid #cadce8',borderRadius:10}}>
      <button type="button" style={{float:'right'}} onClick={()=>setSummary(null)}>Dismiss</button>
      <strong>Expense upload summary</strong>
      <dl style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(170px,1fr))',gap:12}}>
        {Object.entries({'Total Masters in Excel':s.masters,'Successfully matched Masters':s.matched,
          'Full shipments updated':s.full,'Part shipments updated':s.parts,'Unmatched Masters':s.unmatched.length,
          'Weight mismatches':s.mismatches.length,'Total expense uploaded':expenseMoney(s.uploaded),
          'Total expense allocated':expenseMoney(s.allocated),'Unallocated expense':expenseMoney(s.unallocated)
        }).map(([name,value])=><div key={name}><dt>{name}</dt><dd style={{margin:0,fontWeight:800}}>{value}</dd></div>)}
      </dl>
      <div style={{maxHeight:230,overflow:'auto',color:'#903700'}}>
        {s.blankExpenses>0&&<p>Blank expenses ignored · {s.blankExpenses}</p>}
        {s.duplicates>0&&<p>Identical duplicate rows ignored · {s.duplicates}</p>}
        {s.unmatched.length>0&&<p><b>Unmatched Masters</b> {s.unmatched.join(', ')}</p>}
        {s.mismatches.length>0&&<div><b>Weight mismatches</b>{s.mismatches.map(m=><div key={m}>{m}</div>)}</div>}
        {s.errors.length>0&&<div><b>Skipped rows</b>{s.errors.map(m=><div key={m}>{m}</div>)}</div>}
      </div>
      <small>{s.sources.join(' / ')}. Totals count unique valid masters and amounts. Skipped masters keep previous expenses.</small>
    </div>}
  </section>;
}
