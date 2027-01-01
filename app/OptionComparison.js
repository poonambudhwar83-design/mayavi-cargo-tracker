'use client';
import {useEffect,useState} from 'react';
import {stats} from '../lib/optionComparison.mjs';

const money=n=>n==null?'—':n.toLocaleString('en-IN',{style:'currency',currency:'INR'});
const colour=n=>n>0?'#047857':n<0?'#b91c1c':'#334155';
const panel={background:'white',border:'1px solid #dbe3ef',borderRadius:14,padding:16};
const grid={display:'grid',gap:12,gridTemplateColumns:'repeat(auto-fit,minmax(min(300px,100%),1fr))'};
const cell={padding:12,borderBottom:'1px solid #e2e8f0',textAlign:'left',whiteSpace:'nowrap'};
const line=(label,value)=><div style={{display:'flex',justifyContent:'space-between',gap:8,marginTop:8}}><span>{label}</span><strong>{value}</strong></div>;
function Card({rows,side,margin}){
  const s=stats(rows,side),buy=side==='buy';
  return <article style={{...panel,borderTop:'4px solid '+(buy?'#2563eb':'#0f766e')}}>
    <strong>{buy?'Option Buying':'Hedged Selling'}</strong>
    <div style={{fontSize:26,fontWeight:700,color:colour(s?.total)}}>{money(s?.total)}</div>
    <small>Gross P&amp;L · {rows.length} paired days</small>
    {s&&<>
      {line('Win rate',s.rate+'%')}
      {line('Wins / losses / flat',[s.wins,s.losses,rows.length-s.wins-s.losses].join(' / '))}
      {line('Largest daily loss',money(s.worst))}
      {line('Peak theoretical loss per trade',money(s.risk))}
      {line(buy?'Peak premium paid':'Broker margin assumption',buy?money(s.risk):margin?money(margin):'Enter below')}
    </>}
  </article>;
}

export default function OptionComparison(){
  const [data,setData]=useState(null),[period,setPeriod]=useState(20),[margin,setMargin]=useState('');
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  async function refresh(){
    setBusy(true);setError('');
    try{
      const response=await fetch('/api/option-comparison',{cache:'no-store'});
      const body=await response.json();
      if(!response.ok)throw Error(body.error);
      setData(body);
    }catch(e){setError('Refresh failed. '+e.message);}
    finally{setBusy(false);}
  }
  useEffect(()=>{refresh();},[]);
  const all=data?.rows||[],rows=all.filter(r=>!r.skip&&!r.missing).slice(0,period||undefined);
  return <section style={{background:'#f1f5f9',color:'#142944',padding:16,fontVariantNumeric:'tabular-nums'}}>
    <small>NIFTY 50 · PAPER ONLY · NO BROKER ORDERS</small>
    <h2>Option Buying vs Hedged Selling</h2>
    <div style={{display:'flex',alignItems:'center',gap:12,flexWrap:'wrap'}}>
      <select aria-label="Comparison window" value={period} onChange={e=>setPeriod(+e.target.value)}>
        <option value="20">Last 20 paired days</option><option value="15">Last 15 paired days</option><option value="0">All paired days</option>
      </select>
      <button disabled={busy} onClick={refresh}>{busy?'Checking…':'Refresh'}</button>
      <span role="status">{data?.notice}</span>
    </div>
    {error&&<p role="alert">{error}</p>}
    <p>Groww 5-minute candles · One lot · Nearest listed expiry · Entry 09:35 and exit 15:15 IST. Simulated at candle opens, before charges and slippage.</p>
    <div style={grid}><Card rows={rows} side="buy"/><Card rows={rows} side="sell" margin={+margin>0?+margin:null}/></div>
    <p><label>Spread margin per lot (₹) <input type="number" min="0" placeholder="Broker estimate" value={margin} onChange={e=>setMargin(e.target.value)}/></label></p>
    <p>Use the broker’s basket estimate for both legs. Margin varies by day. This optional figure is for this view only. Maximum loss assumes both legs stay intact through expiry.</p>
    <details style={panel}><summary>How the pair is selected</summary>
      <p>We compare the 09:15 opening with the close of the 09:25 candle. Up means buy an ATM call versus sell an ATM put with a put 100 points lower. Down means buy an ATM put versus sell an ATM call with a call 100 points higher. ATM is rounded to 50 points at signal time.</p>
      <p>Win rate counts positive days divided by paired days. Flat signals and incomplete quotes are excluded. Equal lots can carry different risks.</p>
    </details>
    <h3>Daily P&amp;L · All sessions</h3>
    {!all.length&&<p>No saved comparisons yet. Results are calculated after 15:20 IST on trading days.</p>}
    {!!all.length&&<div style={{...panel,overflowX:'auto',padding:0}}>
      <table style={{borderCollapse:'collapse',width:'100%',fontSize:14}}>
        <thead><tr>{['Date','Signal / expiry','Buy P&L','Spread P&L','Buy capital / risk','Spread max loss','Spread max profit','Entry → exit per unit'].map(h=><th key={h} style={cell}>{h}</th>)}</tr></thead>
        <tbody>{all.map(r=><tr key={r.date}><th style={cell}>{r.date}</th>
          {r.skip||r.missing?<td colSpan={7} style={cell}>{r.skip?'Flat signal · skipped':'No complete quotes · excluded'}</td>:<>
            <td style={cell}>{r.trend} · {r.qty} units<br/>{r.expiry}</td>
            {[r.buy,r.sell,r.buyRisk,r.sellRisk].map((v,i)=><td key={i} style={{...cell,color:i<2?colour(v):'#334155'}}>{money(v)}</td>)}
            <td style={cell}>{money((r.legs[1].entry-r.legs[2].entry)*r.qty)}</td>
            <td style={cell}>{r.legs.map((l,i)=><div key={i}>{['Buy','Sell','Hedge buy'][i]} {l.strike} {l.side} · {money(l.entry)} → {money(l.exit)}</div>)}</td>
          </>}
        </tr>)}</tbody>
      </table>
    </div>}
  </section>;
}
