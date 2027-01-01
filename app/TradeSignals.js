'use client';
import {useEffect,useState} from 'react';
import {decision} from '../lib/tradeSignals.mjs';

const time=t=>t?new Date(t).toLocaleTimeString('en-GB',{timeZone:'Asia/Kolkata'}):'—';
const money=n=>Number.isFinite(n)?'₹'+n.toFixed(2):'—';
const tones={EXIT:'#ae251c',ENTRY:'#00694b',HOLD:'#184a9d',WAIT:'#824606',CLOSED:'#475569'};
const panel={background:'#f8fafc',border:'1px solid #d8e2ed',borderRadius:12,padding:14,marginTop:16};
const line={display:'flex',flexWrap:'wrap',gap:10,alignItems:'center',justifyContent:'space-between'};

export default function TradeSignals({day,symbol}){
  const [snapshot,setSnapshot]=useState(null);
  const [elapsed,setElapsed]=useState(0);
  useEffect(()=>{
    const controller=new AbortController();
    let busy=false,requested=performance.now();
    async function read(){
      if(busy||document.hidden)return;
      busy=true;
      const start=performance.now();
      try{
        const response=await fetch('/api/admin-paper?view=signals&day='+day,{cache:'no-store',signal:controller.signal});
        const data=await response.json();
        if(!response.ok||!Array.isArray(data.signals)||!Number.isFinite(data.asOf))throw Error();
        if(!controller.signal.aborted){
          requested=start;
          setSnapshot(data);
          setElapsed(performance.now()-start);
        }
      }catch{
        if(!controller.signal.aborted)setSnapshot({error:true});
      }finally{busy=false}
    }
    read();
    const poll=setInterval(read,30000);
    const tick=setInterval(()=>setElapsed(performance.now()-requested),1000);
    const reset=()=>{setSnapshot(null);read()};
    document.addEventListener('visibilitychange',reset);
    return ()=>{controller.abort();clearInterval(poll);clearInterval(tick);document.removeEventListener('visibilitychange',reset)};
  },[day]);
  const now=snapshot?.asOf+elapsed;
  const unavailable=snapshot?.error||elapsed>60000;
  const items=unavailable?[]:(snapshot?.signals||[]).filter(r=>!symbol||r.symbol===symbol)
    .map(r=>({...r,...decision(r,now)}))
    .sort((a,b)=>Object.keys(tones).indexOf(a.action)-Object.keys(tones).indexOf(b.action)||(b.at||b.opened)-(a.at||a.opened));
  const active=items.filter(x=>x.action!=='CLOSED');
  const closed=items.filter(x=>x.action==='CLOSED');
  return <section style={panel} aria-label="Paper trade signals">
    <div style={line}><h3 style={{margin:0}}>Today’s paper entries & exits</h3>
      <small>Scanner records · 30s refresh · {time(snapshot?.asOf)} IST</small></div>
    <p role="status">{!snapshot?'Checking scanner…':unavailable?'WAIT · Unable to verify current signals.':!active.length?'WAIT · No active setup in the paper ledger.':
      ['EXIT','ENTRY','HOLD','WAIT'].map(k=>k+' '+active.filter(x=>x.action===k).length).join('  ·  ')}</p>
    <div style={{display:'grid',gap:10,gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,315px),1fr))'}}>
      {active.map(r=><article key={r.id} style={{background:'white',borderRadius:8,padding:12,borderLeft:'4px solid '+tones[r.action]}}>
        <div style={line}><strong style={{color:tones[r.action]}}>{r.action}</strong><b>{r.symbol} {r.strike} {r.side}</b></div>
        <p style={{margin:'8px 0'}}>{r.reason}{r.at?' · '+time(r.at):''}</p>
        <div style={line}><span>Entry {money(r.entry)}</span><span>SL {money(r.stop)}</span><span>T1 {money(r.t1)}</span></div>
        <p style={{fontSize:13}}>Expiry {r.expiry} · {r.setup} · Opened {time(r.opened)}<br/>
          {r.bid?'Last bid '+money(r.bid)+' at '+time(r.lastAt):'Entry quote at '+time(r.quoteAt)} · {r.model.n} prior matches
          {r.model.n>0?' · '+r.model.rate.toFixed(1)+'% wins':''}{r.gap?' · Quote gap':''}</p>
      </article>)}
    </div>
    {closed.length>0&&<details><summary>Earlier paper exits ({closed.length})</summary>
      {closed.map(r=><p key={r.id}>{time(r.at)} · {r.symbol} {r.strike} {r.side} · {r.expiry} · {r.reason} · {money(r.price)}{r.gap?' · Quote gap':''}</p>)}
    </details>}
    <details><summary>Entry and exit rules</summary>
      <p>Only the four index paper ledgers are monitored. ENTRY uses a new single buy and quote under 90 seconds old before 15:10 IST. The nearest 20 prior matches within 60 days must include at least 10 trades, 60% wins and positive average points before costs. An entry is a paper limit, never a guaranteed fill.</p>
      <p>HOLD applies only to existing scanner positions. WAIT blocks new entries and does not cancel stops. Exit on the first T1, SL or 15:25 IST time limit. Recorded exits move to history after 90 seconds. This view follows scanner updates, not a real-time broker feed. No orders are sent.</p>
    </details>
  </section>;
}
