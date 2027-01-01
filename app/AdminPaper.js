'use client';
import {useEffect,useState} from 'react';
import {summary} from '../lib/adminPaper.mjs';

const today=()=>new Date(Date.now()+19800000).toISOString().slice(0,10);
const fmt=n=>n==null?'—':n.toFixed(2);
const pct=n=>n==null?'—':n.toFixed(1)+'%';
const control={padding:9,border:'1px solid #94a3b8',borderRadius:8,color:'#172554',background:'#fff'};
const flex={display:'flex',gap:10,alignItems:'center',flexWrap:'wrap'};
const cell={padding:10,textAlign:'left',whiteSpace:'nowrap',borderBottom:'1px solid #dbeafe'};
function Grid({headers,lines}){
  return <div style={{overflowX:'auto'}}><table style={{width:'100%',borderCollapse:'collapse',fontSize:14}}>
    <thead style={{background:'#eff6ff'}}><tr>{headers.map(h=><th key={h} style={cell}>{h}</th>)}</tr></thead>
    <tbody>{lines.map((line,i)=><tr key={i}>{line.map((v,j)=><td key={j} style={cell}>{v}</td>)}</tr>)}</tbody>
  </table></div>;
}

export default function AdminPaper({algo=false}){
  const [day,setDay]=useState(today),[symbol,setSymbol]=useState(''),[version,reload]=useState(0);
  const [result,setResult]=useState(null);
  const url='/api/admin-paper?view='+(algo?'algo':'daily')+'&day='+day;
  useEffect(()=>{
    const controller=new AbortController();
    async function refresh(){
      try{
        const response=await fetch(url,{cache:'no-store',signal:controller.signal});
        const data=await response.json();
        if(!controller.signal.aborted)setResult({url,...data});
      }catch{
        if(!controller.signal.aborted)setResult({url,error:'Could not load paper trades. Try refreshing.'});
      }
    }
    if(day)refresh();
    return ()=>controller.abort();
  },[url,version,day]);
  const current=result?.url===url?result:null;
  const all=current?.rows||[];
  const rows=all.filter(r=>!symbol||r.symbol===symbol);
  const s=summary(rows);
  const groups=[...new Set(rows.map(r=>r.setup))];
  const cards=algo?[['Setups',s.count],...['Paper watch','Wait','Insufficient history'].map(k=>[k,rows.filter(r=>r.model.signal===k).length])]
    :[['Trades',s.count],['Open',s.open],['T1 hits',s.hits],['T2 hits',s.t2],['Verified exits',s.n],['Win rate',pct(s.rate)],['Gross points',fmt(s.total)]];
  return <section style={{background:'white',color:'#172554',margin:12,padding:16,borderRadius:12,minWidth:0}}>
    <h2>{algo?'Algorithm AI Trading':'Daily Paper Trading Analysis'}</h2>
    <p>Paper only · Main Admin · Regular and early entries · No orders are sent.</p>
    <div style={flex}>
      <label>Session (IST) <input style={control} type="date" min="2000-01-01" max={today()} value={day} onChange={e=>{setDay(e.target.value);setSymbol('')}}/></label>
      <label>Index <select style={control} value={symbol} onChange={e=>setSymbol(e.target.value)}>
        <option value="">All indices</option>{[...new Set(all.map(r=>r.symbol))].map(k=><option key={k}>{k}</option>)}
      </select></label>
      <button style={{...control,background:'#1d4ed8',color:'white'}} onClick={()=>{setResult(null);setSymbol('');reload(v=>v+1)}}>Refresh</button>
    </div>
    {algo&&<p>For each entry, the model finds up to 20 similar trades from the previous 60 calendar days with the same index, setup and side. It compares stop and target distances as a percentage of entry. Paper watch requires at least 10 verified exits, a 60% win rate and positive average points. Historical results do not predict future returns.</p>}
    <p role="status">{!day?'Choose a session.':!current?'Loading paper trades…':current.error||(!rows.length?'No paper trades recorded for this selection.':'')}</p>
    {rows.length>0&&<>
      <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(130px,1fr))',gap:10}}>
        {cards.map(([k,v])=><div key={k} style={{padding:14,background:'#eff6ff',borderRadius:10}}>{k}<strong style={{display:'block',fontSize:22}}>{v}</strong></div>)}
      </div>
      <p>Gross points are exit minus entry per unit before costs. Wins require positive points. Only verified exits without coverage gaps count toward performance. T1 hits include open trades.</p>
      {!algo&&<><h3>By strategy</h3><Grid headers={['Setup','Trades','T1','T2','Verified','Wins','Win rate','Avg points','Gross points']}
        lines={groups.map(k=>{const g=summary(rows.filter(r=>r.setup===k));return [k,g.count,g.hits,g.t2,g.n,g.wins,pct(g.rate),fmt(g.mean),fmt(g.total)]})}/></>}
      <h3>{algo?'Model assessment by entry':'Session trades'}</h3>
      <Grid headers={['IST','Contract','Setup',...(algo?['Assessment','Matches','Prior wins %','Prior avg pts']:[]),'Entry','Stop','T1','T2','Outcome','Exit','Points']}
        lines={rows.map(r=>[new Date(r.opened).toLocaleTimeString('en-GB',{timeZone:'Asia/Kolkata'}),[r.symbol,r.strike,r.side,r.expiry].join(' '),r.setup,
          ...(algo?[<strong>{r.model.signal}</strong>,r.model.n,pct(r.model.rate),fmt(r.model.mean)]:[]),
          fmt(r.entry),fmt(r.stop),fmt(r.t1)+(r.hit?' ✓':''),fmt(r.t2),r.status+(r.gap?' · gap':''),fmt(r.exit),fmt(r.points)])}/>
    </>}
  </section>;
}
