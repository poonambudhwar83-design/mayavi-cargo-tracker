'use client';
import {useEffect,useMemo,useState} from 'react';
import {monthLabel} from '../lib/importCustomerMonth.js';
import {importMonthlyCustomerLedger} from '../lib/importCustomerLedger.js';

const MASTER_FIELDS=['flightDate','flightNo','eiaWeight','origin','duty','ut','freight','eici'];
const COSTS=['duty','ut','freight','eici'];
const NUMBERS=['eiaWeight','duty','ut','freight','eici','customerBags','customerWeight','rate'];
const number=v=>{const s=String(v??'').replace(/[,₹$£\s]/g,'').trim();if(!s)return null;const n=Number(s);return Number.isFinite(n)?n:null;};
const money=v=>v==null||!Number.isFinite(v)?'—':Number(v).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
const styleInput={width:'100%',minWidth:90,boxSizing:'border-box',padding:'7px 8px',border:'1px solid #cbd5e1',borderRadius:6,fontSize:12,background:'#fff',color:'#15233a'};
const buttonStyle={border:'1px solid #cbd5e1',borderRadius:8,padding:'9px 14px',background:'white',color:'#16427a',fontWeight:750,cursor:'pointer'};
function allocations(rows){
  const masters=new Map();
  const warnings=[];
  rows.forEach(r=>{
    const no=String(r.masterNo||'').trim();
    if(!no)return;
    const masterKey=String(r._batchId||'')+'|'+no;
    if(!masters.has(masterKey))masters.set(masterKey,{no,rows:[],values:{}});
    const m=masters.get(masterKey);m.rows.push(r);
    for(const k of MASTER_FIELDS){
      const v=String(r[k]??'').trim();if(v==='')continue;
      if(m.values[k]===undefined)m.values[k]=v;
      else if(NUMBERS.includes(k)&&number(m.values[k])!==number(v))m.conflict=true;
    }
  });
  const calculated=new Map();let revenue=0,expense=0,profit=0,invalid=0;
  for(const m of masters.values()){
    const totalWeight=number(m.values.eiaWeight);
    const sumCustomer=m.rows.reduce((s,r)=>s+(number(r.customerWeight)||0),0);
    if(m.conflict)warnings.push('Master '+m.no+': repeated master expenses/weight differ; please check.');
    if(!totalWeight||totalWeight<=0)warnings.push('Master '+m.no+': EIA weight missing/zero, allocation cannot be calculated.');
    else if(sumCustomer>totalWeight+0.01)warnings.push('Master '+m.no+': total customer weight ('+sumCustomer+' kg) exceeds EIA weight ('+totalWeight+' kg).');
    else if(Math.abs(sumCustomer-totalWeight)>0.01)warnings.push('Master '+m.no+': '+(totalWeight-sumCustomer).toFixed(2)+' kg is not assigned to a customer.');
    for(const r of m.rows){
      const cw=number(r.customerWeight),rate=number(r.rate);
      const valid=totalWeight>0&&cw!==null&&cw>=0&&rate!==null;
      const sales=valid?cw*rate:null;
      const shares={};
      for(const k of COSTS)shares[k]=valid?(number(m.values[k])||0)*cw/totalWeight:null;
      const costs=valid?COSTS.reduce((s,k)=>s+shares[k],0):null;
      const pl=valid?sales-costs:null;
      calculated.set(r.id,{sales,shares,costs,pl,weight:totalWeight,perKg:totalWeight>0?(number(m.values.duty)||0)/totalWeight:null});
      if(valid){revenue+=sales;expense+=costs;profit+=pl;}else invalid++;
    }
  }
  return {masters,warnings,calculated,revenue,expense,profit,invalid};
}
const encodeCsv=v=>{const s=String(v??'');return '"'+(/^[=+@]/.test(s)?"'"+s:s).replace(/"/g,'""')+'"';};
export default function ImportCustomerAllocation(){
  const [status,setStatus]=useState(""),[filter,setFilter]=useState("");
  const [months,setMonths]=useState([]),[month,setMonth]=useState('');
  const [monthlyRows,setMonthlyRows]=useState([]),[monthlyBusy,setMonthlyBusy]=useState(false),[limited,setLimited]=useState(false);
  const visibleRows=monthlyRows;
  const calc=useMemo(()=>allocations(visibleRows),[visibleRows]);
  const customerLedger=useMemo(()=>{
    const all=importMonthlyCustomerLedger(visibleRows,calc.calculated);
    const term=filter.trim().toLowerCase();
    return term?all.filter(g=>[g.customerName,g.originText,g.descriptionText,...g.entries.flatMap(r=>[r.masterNo,r.flightDate])].some(x=>String(x||'').toLowerCase().includes(term))):all;
  },[visibleRows,calc,filter]);
  async function loadMonthly(requested=''){
    setMonthlyBusy(true);
    try{
      const url='/api/import-customer-allocation?view=monthly'+(requested?'&month='+encodeURIComponent(requested):'');
      const response=await fetch(url,{credentials:'include',cache:'no-store'});
      const data=await response.json();
      if(!response.ok||!data.ok)throw Error(data.error||'Monthly records could not be loaded.');
      setMonths(data.months||[]);
      setMonth(data.month||'');
      setMonthlyRows(data.rows||[]);
      setLimited(Boolean(data.limitedToMostRecentBatches));
    }finally{setMonthlyBusy(false);}
  }
  useEffect(()=>{let active=true;(async()=>{
    const results=await Promise.allSettled([loadMonthly()]);
    const failed=results.find(x=>x.status==='rejected');
    if(active&&failed)setStatus(failed.reason?.message||'Import data could not be loaded.');
  })();return()=>{active=false}},[]);
  function download(){
    const lines=[];
      lines.push(['Customer Name','Origin','Description','Total Weight (kg)','Total Profit / Loss'].map(encodeCsv).join(','));
      for(const g of customerLedger)lines.push([g.customerName,g.originText,g.descriptionText,g.totalWeight,g.pendingProfitRows?'Pending / partial: '+g.totalProfit:g.totalProfit].map(encodeCsv).join(','));
    const blob=new Blob(['\uFEFF'+lines.join('\r\n')],{type:'text/csv;charset=utf-8'});
    const url=URL.createObjectURL(blob),anchor=document.createElement('a');
    anchor.href=url;
    anchor.download='mayavi-customer-summary-'+month+'.csv';
    anchor.click();URL.revokeObjectURL(url);
  }
  
  return <main style={{padding:'18px clamp(12px,2.6vw,30px)',color:'#172b46',maxWidth:'100%',boxSizing:'border-box'}}>
    <h1>Import · Monthly Customer Summary</h1>
    {<section style={{display:'flex',gap:14,flexWrap:'wrap',alignItems:'center',padding:15,background:'#eaf3ff',border:'1px solid #cbdff7',borderRadius:12}}>
      <label style={{fontSize:13,fontWeight:850}}>Select Month
        <select aria-label="Import customer reporting month" value={month} disabled={monthlyBusy} onChange={e=>{setFilter('');void loadMonthly(e.target.value).catch(err=>setStatus(err.message))}} style={{...styleInput,minWidth:210,display:'block',marginTop:6}}>
          {!months.length&&<option value="">No saved months</option>}
          {months.map(m=><option key={m.key} value={m.key}>{m.label} · {m.customers} customers</option>)}
        </select>
      </label>
      <div style={{fontSize:13,color:'#2d4d75',flex:1,minWidth:220}}><strong>{monthLabel(month)}</strong><div>Read-only summary of saved customer records.</div></div>
      <button type="button" disabled={monthlyBusy} style={buttonStyle} onClick={()=>void loadMonthly(month).catch(err=>setStatus(err.message))}>{monthlyBusy?'Loading…':'Refresh Month'}</button>
      <button type="button" disabled={monthlyBusy||!monthlyRows.length} style={buttonStyle} onClick={download}>Download Month CSV</button>
    </section>}
    {limited&&<p style={{fontSize:12,color:'#975111'}}>Monthly history includes the 250 most recently updated Excel uploads. Older records are retained in the database.</p>}
    {status&&<p role="status" style={{padding:'10px 12px',borderRadius:8,background:'#fff9e6',border:'1px solid #ead4a6',fontSize:13}}>{status}</p>}
    <h2>{monthLabel(month)} · {customerLedger.length} customers</h2>
    {calc.invalid>0&&<p style={{color:'#a13519',fontSize:13,fontWeight:750}}>Profit/Loss not calculated for {calc.invalid} row(s): verify EIA Weight, Customer Weight and Rate.</p>}
    {calc.warnings.length>0&&<details style={{background:'#fff8e9',border:'1px solid #eed8a9',borderRadius:9,padding:12,marginBottom:12}}><summary style={{fontWeight:800,fontSize:13}}>{calc.warnings.length} master weight / amount warnings</summary><ul style={{fontSize:12}}>{calc.warnings.slice(0,60).map((w,i)=><li key={i}>{w}</li>)}</ul></details>}
    {visibleRows.length>0&&<label style={{display:'block',marginBottom:10,fontSize:13,fontWeight:750}}>Search Customer / Master / Origin / Description <input type="search" value={filter} onChange={e=>setFilter(e.target.value)} placeholder="Master, customer, flight..." style={{...styleInput,width:280,marginLeft:10}}/></label>}
    {<div style={{overflowX:'auto',maxWidth:'100%',border:'1px solid #d4e0ed',borderRadius:10,background:'#fff'}}>
      <table style={{borderCollapse:'collapse',width:'100%',fontSize:13}}>
        <thead><tr style={{background:'#daeafa',color:'#173c64'}}>
          {['Customer Name','Origin','Description','Total Weight (kg)','Total Profit / Loss'].map((h,i)=><th key={h} style={{borderBottom:'2px solid #adc8e2',padding:'11px 10px',textAlign:i>=3?'right':'left',minWidth:i===0?160:i===2?210:115}}>{h}</th>)}
        </tr></thead>
        <tbody>{customerLedger.map((g,i)=><tr key={g.id} style={{background:i%2?'#f8fbff':'#fff'}}>
          <td style={{padding:'9px 10px',borderBottom:'1px solid #e2eaf4',fontWeight:750}}>{g.customerName}</td>
          <td style={{padding:'9px 10px',borderBottom:'1px solid #e2eaf4',maxWidth:210}}>{g.originText}</td>
          <td style={{padding:'9px 10px',borderBottom:'1px solid #e2eaf4',maxWidth:320}}>{g.descriptionText}</td>
          <td style={{padding:'9px 10px',borderBottom:'1px solid #e2eaf4',textAlign:'right',whiteSpace:'nowrap'}}>{money(g.totalWeight)}</td>
          <td style={{padding:'9px 10px',borderBottom:'1px solid #e2eaf4',textAlign:'right',whiteSpace:'nowrap',fontWeight:800,color:g.totalProfit<0?'#b42318':'#087a4c'}}>{g.validProfitRows?money(g.totalProfit):'Pending'}{g.pendingProfitRows>0&&<span style={{display:'block',fontSize:11,color:'#a15c18'}}>{g.pendingProfitRows} rows pending</span>}</td>
        </tr>)}</tbody>
      </table>
      {!customerLedger.length&&<p style={{padding:16,color:'#526780'}}>No saved customer data for {monthLabel(month)}.</p>}
    </div>}
  </main>;
}
