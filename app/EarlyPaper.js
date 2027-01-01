'use client';
import {useEffect,useState} from 'react';
import {sessionDay,summarize} from '../lib/earlyBuy.mjs';

const money=n=>n==null?'—':'₹'+Number(n).toFixed(2);
const time=n=>n?new Date(Number(n)).toLocaleTimeString('en-GB',{timeZone:'Asia/Kolkata'}):'—';
const panel={minWidth:0,padding:16,border:'1px solid #cbd5e1',borderRadius:12,background:'#fff',color:'#172554'};
const row={display:'flex',gap:12,flexWrap:'wrap',alignItems:'center'};
const grid={display:'grid',gap:10,gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,145px),1fr))'};
const control={padding:9,border:'1px solid #94a3b8',borderRadius:8,background:'white',color:'#172554',fontSize:15};

function Trade({r}){
 const p=r.plan,unknown=r.status==='UNVERIFIED';
 const late=r.status==='OPEN'&&Date.now()-Number(r.last_ms)>180000;
 const status={T2:'Both targets hit',SL:r.hit_ms?'T1 then SL':'SL before T1',
   EOD:r.hit_ms?'T1 then time exit':'Time exit · no target',OPEN:r.hit_ms?'T1 hit · tracking T2':'Tracking T1',UNVERIFIED:'Unverified close'}[r.status];
 return <article style={panel}>
   <div style={{...row,justifyContent:'space-between'}}>
     <strong>BUY {r.symbol} {p.strike} {p.side}</strong>
     <b style={{color:unknown?'#854d0e':r.hit_ms?'#166534':r.status==='SL'?'#b91c1c':'#1e40af'}}>{status}</b>
   </div>
   <p style={{fontSize:13}}>Expiry {p.expiry} · {p.trigger||'Early Entry'} · Score {p.score==null?'—':p.score+'/100'} · {p.source}</p>
   {p.fills&&<p>{p.fills.length} equal paper lots · {p.fills.map(f=>money(f.price)+' at '+time(f.at)).join(' + ')}</p>}
   <div style={grid}>
    {[[ p.fills?'Avg entry':'Entry ask',p.entry,p.fills?null:p.opened],['Stop',p.stop,r.status==='SL'&&r.last_ms],
      ['T1',p.t1,r.hit_ms],['T2',p.t2,r.status==='T2'&&r.last_ms],
      ['Last bid',r.bid,r.bid!=null&&r.last_ms]].map(([label,price,stamp])=>
      <div key={label} style={{padding:9,borderRadius:7,background:stamp&&label.startsWith('T')?'#dcfce7':'#f1f5f9'}}>
       {label}<br/><strong>{money(price)}</strong>{stamp&&<div>{time(stamp)}</div>}
      </div>)}
   </div>
   {(r.gap||late)&&<p style={{color:'#92400e'}}>Quote gap · some movements may be missing.</p>}
 </article>;
}

export default function EarlyPaper({symbol,children}){
 const [day,setDay]=useState(''),[data,setData]=useState(null),[error,setError]=useState(''),[refresh,setRefresh]=useState(0);
 useEffect(()=>{
   let active=true,timer,controller;
   async function load(){
     controller=new AbortController();
     const timeout=setTimeout(()=>controller.abort(),18000);
     try{
       const res=await fetch('/api/stocks?earlyReport=1&symbol='+symbol+(day?'&date='+day:''),{cache:'no-store',signal:controller.signal});
       const body=await res.json();
       if(!res.ok||!body.ok)throw Error();
       if(active){setData(body);setError('');}
     }catch{if(active)setError('Report unavailable. Check your session and refresh.');}
     finally{clearTimeout(timeout);if(active)timer=setTimeout(load,30000);}
   }
   load();
   return()=>{active=false;controller?.abort();clearTimeout(timer);};
 },[day,refresh,symbol]);
 const rows=data?.rows.filter(r=>r.symbol===symbol)||[],summary=summarize(rows);
 const scan=data?.scans.find(s=>s.symbol===symbol);
 const today=sessionDay(Date.now());
 const stale=data?.date===today&&Date.now()-Number(scan?.stamp)>240000;
 return <div style={{margin:12,display:'grid',gap:12,minWidth:0}}>
  <section style={panel}>
   <div style={{...row,justifyContent:'space-between'}}>
     <h2 style={{margin:0}}>{symbol} Paper Trading</h2>
     <div style={row}>
       <input aria-label="Trading date IST" type="date" max={today} value={day||data?.date||today}
         onChange={e=>{setDay(e.target.value);setData(null);}} style={control}/>
       <button style={control} onClick={()=>{setDay('');setData(null);setRefresh(x=>x+1);}}>Today</button>
       <button style={control} onClick={()=>setRefresh(x=>x+1)}>Refresh</button>
     </div>
   </div>
   <p><strong>Automatic · Early Entry & Momentum · BUY CE / PE</strong> · Paper only · IST</p>
   {error&&<p role="alert" style={{color:'#b91c1c'}}>{error} {data&&'Showing last saved report.'}</p>}
   {!data&&!error&&<p>Loading session…</p>}
   {data&&<>
     <p style={{color:scan?.verified&&!stale?'#166534':'#92400e'}}>
       {scan?'Last scan '+time(scan.stamp)+(scan.verified?' · verified snapshot':' · waiting for verified quotes')+(stale?' · no recent scan':''):'No scan recorded for this session.'}
     </p>
     <div style={grid} aria-live="polite">
      {[['Trades',summary.total],['Closed',summary.closed],['T1 hits · all trades',summary.total?summary.wins+'/'+summary.total+' · '+summary.t1AllRate:'—'],
        ['T1 success · decided',summary.decided?summary.wins+'/'+summary.decided+' · '+summary.t1Rate:'—'],
        ['T1 pending',summary.pending],
        ['T2 · closed',summary.closed?summary.t2+'/'+summary.closed+' · '+summary.t2Rate:'—'],['Missed T1',summary.miss],['Still open',summary.open],
        ['Stop exits',summary.stopped],['Time exits',summary.timed],['Unverified',summary.unknown]].map(([label,value])=>
       <div key={label} style={{background:'#eff6ff',padding:12,borderRadius:9}}>{label}
        <strong style={{display:'block',fontSize:20}}>{value}</strong></div>)}
     </div>
     <p>T1 counts as soon as a hit is recorded, even while T2 is open. Decided = T1 hits plus verified exits without T1. A later stop or T2 hit never removes or doubles a T1 hit. T2 uses verified closed trades.</p>
     <details><summary>How Mayavi records results</summary>
       <p>When technical levels and ATR × delta cannot supply valid targets, a labelled paper fallback uses approximately +10% / +20% and −10% SL, rounded to ₹0.05. The first buy locks the expiry, strike, SL and targets. Up to three distinct valid entry prices are averaged with one equal lot each before T1 or exit. One position counts once. Pending levels are skipped. Repeated prices are skipped. A fresh setup requires the previous signal to clear.</p>
       <p>We follow sampled bids until T2, SL or the first verified bid from 15:25 to 15:30. Without a closing quote an open trade becomes unverified. The background scanner normally checks each index every two minutes. Moves between checks can be missed. These are observed target rates, not fill or profit guarantees.</p>
     </details>
   </>}
  </section>
  {rows.length>0&&<section style={panel}>
    <h3 style={{marginTop:0}}>Opening signal · {symbol}</h3>
    <p>One open trade per contract. Both means the two signals appeared together at entry. Later entries keep the original label and targets.</p>
    {['Early Entry','Early Momentum','Both'].map(label=>{
      const s=summarize(rows.filter(r=>(r.plan.trigger||'Early Entry')===label));
      return <p key={label}><strong>{label}</strong> · {s.total} trades · T1 {s.wins} hits · {s.decided} decided ({s.t1Rate}) · {s.pending} pending · T2 {s.t2} hits · {s.closed} closed ({s.t2Rate})</p>;
    })}
    <h3>Target method · {symbol}</h3>
    {[...new Set(rows.map(r=>r.plan.source))].map(source=>{
      const s=summarize(rows.filter(r=>r.plan.source===source));
      return <p key={source}><strong>{source}</strong><br/>T1 {s.wins} hits · {s.decided} decided ({s.t1Rate}) · {s.pending} pending · T2 {s.t2} hits · {s.closed} closed ({s.t2Rate})</p>;
    })}
  </section>}
  {data&&!rows.length&&<div style={panel}>No Early Entry or Early Momentum trade recorded for {symbol} on this date.</div>}
  {rows.map(r=><Trade key={r.plan.key+'-'+r.plan.opened} r={r}/>)}
  <details style={panel}><summary>Manual calculator · excluded from success rates</summary>{children}</details>
 </div>;
}
