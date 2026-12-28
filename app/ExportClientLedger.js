'use client';
import {gst,validEiciAmount} from '../lib/exportClientLedger.js';
import {useCallback,useEffect,useRef,useState} from 'react';
const API='/api/export-client-ledger';
const money=new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:2});
const number=new Intl.NumberFormat('en-IN',{maximumFractionDigits:3});
const currency=value=>value===null||value===undefined?'—':money.format(Number(value)||0);
const kg=value=>value===null||value===undefined?'—':number.format(value);
const istToday=()=>new Date(Date.now()+330*60000).toISOString().slice(0,10);
const newId=()=>typeof crypto!=='undefined'&&crypto.randomUUID?crypto.randomUUID():'';
const panel={background:'#fff',border:'1px solid #d8e4ef',borderRadius:12,padding:15};
const field={border:'1px solid #aec4df',borderRadius:8,padding:'8px 10px',minHeight:38,background:'#fff',color:'#183352'};
const button={border:0,borderRadius:8,padding:'10px 14px',fontWeight:800,cursor:'pointer',background:'#2257a1',color:'white'};
const head={padding:'9px 12px',background:'#e6effc',color:'#1f3b62',whiteSpace:'nowrap',textAlign:'left',fontSize:12,position:'sticky',top:0};
const cell={padding:'8px 12px',borderBottom:'1px solid #e3eaf2',whiteSpace:'nowrap',fontSize:12};

const line={display:'flex',alignItems:'center',gap:10,flexWrap:'wrap'};
const charges=['Handover / Date','MAWB','kg','MAWB amount','Account incl. EICI & GST','Cash','Net account freight','EICI','GST 18%','Account gross','Commission (−)','Status'];
const headers=charges.concat('Received','Account balance','Cash balance','Running balance');
const status=e=>!e.awb?'Payment':e.weight===null?'Weight pending':e.fee===null?'EICI pending':'Complete';
const awb=value=>value?value.slice(0,3)+'-'+value.slice(3):'';
function values(e){
  return [e.date||'Pending',e.id?[e.mode,awb(e.legacyAwb),e.remarks].filter(Boolean).join(' · '):awb(e.awb),
    e.weight,e.mawbAmount,e.accountCharge,e.cashCharge,e.gross==null?null:(e.gross-e.commission).toFixed(2),e.fee,e.tax,e.gross,e.commission,status(e),e.paid,e.accountDue,e.cashDue,e.balance];
}
function download(c,masters){
  const columns=masters?charges:headers;
  const rows=masters?masters.map(e=>values(e).slice(0,charges.length)):
    [['','Opening',...Array(headers.length-5).fill(''),c.account,c.cash,(c.account+c.cash).toFixed(2)],...c.entries.map(values)];
  const csv=[['Client',c.name],columns,...rows]
    .map(row=>row.map(x=>'"'+String(x??'').replace(/^[=+@]/,"'").replaceAll('"','""')+'"').join(',')).join('\r\n');
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob(['\uFEFF'+csv],{type:'text/csv;charset=utf-8'}));
  a.download=c.name+(masters?' MAWB amounts.csv':' Export Ledger.csv');a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}
async function request(path=API,method='GET',body){
  const response=await fetch(path,{method,cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  const data=await response.json();
  if(!response.ok||!data.ok)throw Error(data.error||'Request failed.');
  return data;
}
export default function ExportClientLedger(){
  const [clients,setClients]=useState(null),[key,choose]=useState(''),[message,report]=useState(''),[busy,setBusy]=useState(false);
  const [month,setMonth]=useState(''),[search,setSearch]=useState('');
  const [ledger,setLedger]=useState(false);
  const columns=ledger?headers:charges;
  const version=useRef(0),paymentId=useRef('');
  const refresh=useCallback(async()=>{
    const id=++version.current;
    try{const data=await request();if(id===version.current)setClients(data.clients);}
    catch(err){if(id===version.current)report('Refresh failed. '+err.message);}
  },[]);
  useEffect(()=>{refresh();const timer=setInterval(refresh,30000);return()=>clearInterval(timer)},[refresh]);
  const c=clients?.find(x=>x.key===key);
  const entries=c?.entries.filter(e=>ledger||e.awb)||[];
  const months=[...new Set(entries.map(e=>e.date?.slice(0,7)||'Pending'))];
  const visible=entries.filter(e=>(!month||(e.date?.slice(0,7)||'Pending')===month)&&
    (!search||values(e).slice(0,2).join(' ').replaceAll('-','').toLowerCase().includes(search.replaceAll('-','').toLowerCase())));
  const subtotal=visible.reduce((sum,e)=>sum+Math.round((e.mawbAmount||0)*100),0)/100;
  const pending=visible.filter(e=>e.awb&&status(e)!=='Complete').length;
  function selectClient(value){
    if(value===key)return;
    setLedger(false);
    choose(value);setMonth('');setSearch('');report('');paymentId.current='';
  }
  async function save(body,method='PATCH',path=API,done){
    if(busy)return;
    setBusy(true);report('Saving…');
    try{
      const result=await request(path,method,body);
      done?.();report(body?.action==='BILL'?'Saved '+result.saved+' of '+body.rows.length+' EICI amounts. Existing or unmatched MAWBs skipped.':'Saved');await refresh();
    }catch(err){report(err.message);}
    finally{setBusy(false);}
  }
  function submit(event,action){
    event.preventDefault();
    const form=event.currentTarget;
    const body={action,clientKey:key,...Object.fromEntries(new FormData(form))};
    if(action==='PAYMENT'){
      if(!paymentId.current)paymentId.current=newId();
      save({...body,clientRequestId:paymentId.current},'POST',API,()=>{form.reset();paymentId.current='';});
    }else save(body);
  }
  return <main style={{background:'#f1f5fb',padding:18,color:'#183352',display:'grid',gap:14,gridTemplateColumns:'minmax(0,1fr)'}}>
    <section style={panel}>
      <div style={{...line,justifyContent:'space-between'}}>
        <h2 style={{margin:0}}>Export Client Ledger</h2>
        <button style={button} onClick={()=>{report('');refresh()}}>Refresh</button>
        {c&&<button style={button} onClick={()=>download(c)}>Full ledger CSV</button>}
      </div>
      {clients?.length>0&&<nav aria-label="Export client tabs" style={{...line,marginTop:14,gap:6}}>
        {[{key:'',name:'All clients'},...clients].map(x=><button key={x.key} type="button" disabled={busy}
          aria-pressed={key===x.key} onClick={()=>selectClient(x.key)}
          style={{...button,background:key===x.key?'#086861':'#edf4fc',color:key===x.key?'white':'#214674',border:'1px solid #cbdcec'}}>
          {x.name} {x.entries&&<span style={{fontWeight:500}}>({x.entries.filter(e=>e.awb).length})</span>}
        </button>)}
      </nav>}
      <p>₹6/kg · Account ₹2 + Cash ₹4 &nbsp; | &nbsp; DHL ₹19 − ₹8 commission = ₹11/kg account only</p>
      EICI + 18% GST goes to account. Negative balances are advances. All Export masters included, pending handovers shown last.
      <strong role="status" style={{display:'block',marginTop:8}}>{message||(!clients?'Loading…':!clients.length?'No Export clients yet.':'')}</strong>
    </section>
    {clients&&<BillUpload clients={clients} busy={busy} save={save}/>}
    {!c&&clients?.length>0&&<section style={{...panel,overflowX:'auto'}}>
      <table style={{width:'100%'}}><thead><tr>{['Client','Masters','Account','Cash','Total balance','Pending details'].map(h=><th key={h} style={head}>{h}</th>)}</tr></thead>
        <tbody>{clients.map(x=>{
          const rows=x.entries.filter(e=>e.awb);
          return <tr key={x.key}><td style={cell}><button style={button} onClick={()=>{selectClient(x.key)}}>{x.name}</button></td>
            {[rows.length,currency(x.accountDue),currency(x.cashDue),currency(x.balance),rows.filter(e=>e.fee===null||e.weight===null).length].map((v,i)=><td key={i} style={cell}>{v}</td>)}</tr>
        })}</tbody></table></section>}
    {c&&<section key={key} style={panel}>
      <div style={{...line,justifyContent:'space-between',color:'#095f60'}}>
        <h2>{c.name}</h2><b>Account {currency(c.accountDue)}</b><b>Cash {currency(c.cashDue)}</b><h2>Balance {currency(c.balance)}</h2>
      </div>
      <div style={{...line,marginBottom:14}}>
        {[false,true].map(mode=><button key={String(mode)} aria-pressed={ledger===mode}
          style={{...button,background:ledger===mode?'#2257a1':'#eef3fb',color:ledger===mode?'white':'#214674'}}
          onClick={()=>{if(mode!==ledger){setLedger(mode);setSearch('');setMonth('')}}}>
          {mode?'Payments & running ledger':'MAWB amounts'}
        </button>)}
        {!ledger&&<button disabled={!visible.length} style={{...button,background:'#086861'}} onClick={()=>download(c,visible)}>MAWB CSV</button>}
      </div>
      <div hidden={!ledger}>
      <form key={c.account+'-'+c.cash} style={line} onSubmit={e=>submit(e,'OPENING')}>
        <b>Opening</b>
        {['account','cash'].map(k=><label key={k}>{k==='cash'?'Cash':'Account'} ₹ <input style={{...field,width:125}} name={k} required type="number" step=".01" defaultValue={c[k]}/></label>)}
        <button disabled={busy} style={button}>Save opening</button>
      </form>
      <form style={{...line,margin:'16px 0'}} onSubmit={e=>submit(e,'PAYMENT')} onChange={()=>{paymentId.current=''}}>
        <b>Received</b><input style={field} name="date" aria-label="Receipt date" type="date" required defaultValue={istToday()}/>
        <select style={field} name="mode" aria-label="Payment mode"><option value="ACCOUNT">Account</option><option value="CASH">Cash</option></select>
        <input name="amount" required type="number" min=".01" step=".01" style={{...field,width:125}} placeholder="Amount ₹"/>
        <input name="remarks" style={field} placeholder="Remarks" maxLength={500}/>
        <button style={button} disabled={busy}>Record payment</button>
      </form>
      </div>
      {c.entries.some(e=>e.awb&&(e.weight===null||e.fee===null))&&<p style={{color:'#934613'}}>Provisional balance. Missing freight or EICI is excluded until entered. Enter 0 if EICI does not apply.</p>}
      <div style={{...line,marginBottom:12}}>
        <select style={field} aria-label="Ledger month" value={month} onChange={e=>setMonth(e.target.value)}>
          <option value="">All months</option>
          {months.map(m=><option key={m}>{m}</option>)}
        </select>
        <input style={field} type="search" placeholder={ledger?'MAWB or payment':'Search MAWB'} value={search} onChange={e=>setSearch(e.target.value)}/>
        {ledger?<small>{visible.length} entries · Balances include all earlier entries</small>:
          <b>{visible.length} MAWBs · {currency(subtotal)} before payments {pending>0&&(' · '+pending+' pending')}</b>}
      </div>
      <div style={{overflow:'auto',maxHeight:'65vh'}}>
        <table style={{width:'100%',borderSpacing:0}}>
          <thead><tr>{columns.map(h=><th style={head} key={h}>{h}</th>)}</tr></thead>
          <tbody>{!visible.length&&<tr><td colSpan={columns.length} style={cell}>No matching entries</td></tr>}{visible.map(e=><tr key={e.awb||e.id}>
            {values(e).slice(0,columns.length).map((v,i)=><td key={i} style={{...cell,fontWeight:[1,3,15].includes(i)?800:500,background:i===3&&e.awb?"#e4f7f2":undefined}}>
              {i===7&&e.awb?<form style={line} key={String(v)} onSubmit={ev=>submit(ev,'EICI')}>
                <input type="hidden" name="awb" value={e.awb}/>
                <input aria-label={'EICI '+e.awb} style={{...field,width:105}} name="amount" type="number" min="0" step=".01" required defaultValue={v??''} placeholder="EICI ₹"/>
                <button disabled={busy} style={{...button,padding:6}}>Save</button>
              </form>:i===11||i<2?v:i===3&&e.awb?<>{currency(v)}{status(e)!=='Complete'&&<small style={{display:'block',color:'#92400e'}}>{status(e)}</small>}</>:i===2?e.awb?kg(v):'—':currency(v)}
              {i===1&&e.id&&<button disabled={busy} style={{marginLeft:8}} onClick={()=>{
                if(window.confirm('Reverse '+currency(e.paid)+' for '+c.name+'?'))save(undefined,'DELETE',API+'?id='+e.id+'&legacy='+(e.legacyAwb?1:0));
              }}>Reverse</button>}
            </td>)}
          </tr>)}</tbody>
        </table>
      </div>
    </section>}
  </main>;
}

function BillUpload({clients,busy,save}){
  const [rows,setRows]=useState([]),[note,setNote]=useState(''),[reading,setReading]=useState(false);
  const masters=new Map(clients.flatMap(c=>c.entries.filter(e=>e.awb).map(e=>[e.awb,{name:c.name,fee:e.fee}])));
  async function upload(event){
    const input=event.target,file=input.files[0];
    if(!file)return;
    input.value='';setRows([]);setNote('');setReading(true);
    try{
      if(file.size>4000000)throw Error('Maximum file size is 4 MB.');
      const body=new FormData();body.append('bill',file);
      const res=await fetch('/api/eici-bill',{method:'POST',body});
      const data=await res.json();
      if(!res.ok)throw Error(data.error||'Cannot read PDF.');
      const counts=new Map();
      for(const r of data.rows)counts.set(r.awb,(counts.get(r.awb)||0)+1);
      setRows(data.rows.map(r=>({...r,duplicate:counts.get(r.awb)>1})));
      setNote(file.name+' · '+(data.summary||'')+' '+data.rows.length+' matches in PDF. '+(data.reviewPages.length?'Check pages with no readable MAWB: '+data.reviewPages.join(', ')+'. ':'')+'Scanned pages require manual review.');
    }catch(err){setNote(err.message);}
    finally{setReading(false);}
  }
  function reason(r){
    const m=masters.get(r.awb);
    if(!m)return 'No Export match';
    if(m.fee!==null)return 'Already saved '+currency(m.fee);
    if(r.duplicate)return 'Repeated MAWB · review manually';
    return '';
  }
  const selected=rows.filter(r=>r.checked&&!reason(r)&&validEiciAmount(r.amount)!==null);
  const edit=(index,patch)=>setRows(prev=>prev.map((r,i)=>i===index?{...r,...patch}:r));
  return <section style={panel}>
    <label><b>Upload EICI bill PDF</b> <input type="file" accept=".pdf,application/pdf" disabled={busy||reading} onChange={upload}/></label>
    <p role="status">{reading?'Reading PDF…':note}</p>
    {rows.length>0&&<>
      <p>Review all clients against the bill. Tick only verified pre-tax EICI amounts. GST is added separately. Resolve repeated MAWBs in the client ledger.</p>
      <div style={{maxHeight:360,overflow:'auto'}}><table style={{width:'100%'}}>
        <thead><tr>{['Apply','Client / MAWB','PDF line','EICI before GST','GST 18%'].map(h=><th key={h} style={head}>{h}</th>)}</tr></thead>
        <tbody>{rows.map((r,i)=>{
          const blocked=reason(r),amount=validEiciAmount(r.amount);
          return <tr key={i}>
            <td style={cell}><input type="checkbox" aria-label={'Apply '+r.awb} disabled={busy||!!blocked||amount===null} checked={!blocked&&!!r.checked} onChange={e=>edit(i,{checked:e.target.checked})}/></td>
            <td style={cell}>{masters.get(r.awb)?.name}<br/>{awb(r.awb)}</td>
            <td style={{...cell,whiteSpace:'normal',minWidth:240}}>p. {r.page} · {r.source}</td>
            <td style={cell}>{blocked||<input aria-label={'Base EICI '+r.awb} disabled={busy} style={{...field,width:120}} value={r.amount} placeholder="Check bill" onChange={e=>edit(i,{amount:e.target.value,checked:false})}/>}</td>
            <td style={cell}>{!blocked&&amount!==null?currency(gst(amount)):'—'}</td>
          </tr>
        })}</tbody>
      </table></div>
      <button style={button} disabled={busy||!selected.length} onClick={()=>save({action:'BILL',rows:selected.map(({awb,amount})=>({awb,amount}))},'PATCH',API,()=>setRows(prev=>prev.map(r=>({...r,checked:false}))))}>Save {selected.length} verified amounts</button>
      <button disabled={busy} style={{...button,marginLeft:10}} onClick={()=>{setRows([]);setNote('')}}>Close preview</button>
    </>}
  </section>;
}
