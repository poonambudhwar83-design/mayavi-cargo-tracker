'use client';
import {useEffect,useState} from 'react';
import {gapRow} from '../lib/niftyArchive.mjs';
import {indices,analyze,summary,market} from '../lib/niftyAnalysis.mjs';

const fmt=n=>n.toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
const colors={Bullish:'#bbf7d0',Bearish:'#fecaca',Sideways:'#fef08a'};
const panel={background:'#fff',border:'1px solid #dbe4ee',borderRadius:12,padding:14,minWidth:0};
const grid={display:'grid',gap:10,gridTemplateColumns:'repeat(auto-fit,minmax(min(100%, 205px),1fr))'};
const cell={padding:'11px 10px',textAlign:'right',borderBottom:'1px solid #e2e8f0'};
const columns=['Date','Open','High','Low','Close','Positive Points','Negative Points','Net Points','Volatility','Change %','Trend','Status'];

function DailyTable({rows,live=false}) {
  const nifty=rows[0] && 'gap' in rows[0];
  const headers=nifty?['Date','Previous close','Gap (pts)',...columns.slice(1)]:columns;
  return <div style={{overflowX:'auto',background:'white'}} tabIndex={0}>
    <table aria-label={live?'Live session':'Completed sessions'} style={{width:'100%',borderCollapse:'collapse',whiteSpace:'nowrap',fontSize:13}}>
      <thead><tr>{headers.map(k=><th key={k} style={{...cell,background:'#e7eff9'}}>{k}</th>)}</tr></thead>
      <tbody>{rows.map(r=><tr key={r.date}>
        <th scope="row" style={{...cell,position:'sticky',left:0,background:'#f8fafc'}}>{r.date}</th>
        {nifty&&<>
          <td style={cell}>{r.previousClose==null?'—':fmt(r.previousClose)}</td>
          <td style={{...cell,color:r.gap>0?'#047857':r.gap<0?'#b91c1c':'inherit'}}>
            {r.gap==null?'Pending':r.gap>0?'Up +'+fmt(r.gap):r.gap<0?'Down '+fmt(r.gap):'Flat 0.00'}
          </td>
        </>}
        {[r.open,r.high,r.low,r.close,r.positive,r.negative,r.net,r.volatility,r.change].map((v,i)=>
          <td key={i} style={{...cell,color:i<4||i===7||!v?'inherit':v>0?'#047857':'#b91c1c'}}>{fmt(v)}{i===8?'%':''}</td>)}
        <td style={cell}><strong style={{background:colors[r.trend],borderRadius:5,padding:5}}>{r.trend}</strong></td>
        <td style={cell}>{live?'Live':'Final'}</td>
      </tr>)}</tbody>
    </table>
  </div>;
}

function Chart({title,rows,series,lines=false}) {
  const data=[...rows].reverse();
  const values=data.flatMap(r=>series.map(([key])=>r[key]));
  const min=lines?Math.floor(Math.min(...values)):Math.min(...values,0);
  const max=Math.max(min+1,...values);
  const y=v=>144-125*(v-min)/(max-min);
  const x=i=>69+i*279/(data.length-1);
  return <div style={panel}>
    <strong>{title}</strong>
    <div style={{fontSize:13,marginTop:6}}>{series.map(([key,color])=>
      <span key={key} style={{color,marginRight:14,textTransform:'capitalize'}}>● {key}</span>)}</div>
    <svg role="img" aria-label={title} viewBox="0 0 370 179" style={{width:'100%',display:'block'}}>
      {[max,(max+min)/2,min].map(v=><g key={v}>
        <text x="48" y={y(v)+4} fontSize="12" textAnchor="end">{Math.round(v).toLocaleString('en-IN')}</text>
        <path d={'M54 '+y(v)+' H364'} stroke="#dbe4ee"/>
      </g>)}
      {!lines&&<path d={'M54 '+y(0)+' H364'} stroke="#64748b"/>}
      {series.map(([key,color])=><g key={key} fill={color}>
        {lines&&<polyline points={data.map((r,i)=>x(i)+','+y(r[key])).join(' ')} fill="none" stroke={color} strokeWidth="2"/>}
        {data.map((r,i)=><g key={r.date}><title>{r.date+' · '+key+' '+fmt(r[key])}</title>
          {lines?<circle cx={x(i)} cy={y(r[key])} r="3"/>:
            <rect x={x(i)-9} width="18" y={Math.min(y(0),y(r[key]))} height={Math.abs(y(0)-y(r[key]))}/>}
        </g>)}
      </g>)}
      {data.map((r,i)=>(data.length-1-i)%Math.ceil(data.length/5)===0&&<text key={r.date} x={x(i)} y="166" fontSize="12" textAnchor="middle">{r.date.slice(5).split('-').reverse().join('/')}</text>)}
    </svg>
  </div>;
}

export default function NiftyAnalysis({bank=false,sensex=false}) {
  const {title,spot,sessions}=sensex?indices.SENSEX:bank?indices.BANKNIFTY:indices.NIFTY;
  const endpoint=sensex?'/api/stocks-nifty?index=SENSEX':bank?'/api/stocks-nifty?index=BANKNIFTY':'/api/stocks-nifty';
  const [data,setData]=useState(null);
  const [limit,setLimit]=useState('50');
  const [attempt,setAttempt]=useState(0);
  useEffect(()=>{
    const controller=new AbortController();
    let pending=false,wasLive=false;
    async function refresh(force=false) {
      const clock=market();
      if (pending || (!force && !clock.live && !wasLive && !(clock.closed && clock.time<'17:30:00'))) return;
      pending=true;
      wasLive=clock.live;
      try {
        const res=await fetch(endpoint,{cache:'no-store',signal:controller.signal});
        const body=await res.json();
        if (!res.ok) setData(old=>({...old,live:null,notice:body.error||'Refresh unavailable.'}));
        else setData(body);
      } catch {
        if (!controller.signal.aborted) setData(old=>({...old,live:null,notice:'Connection lost. Displaying only previously loaded history.'}));
      } finally { pending=false; }
    }
    refresh(true);
    const timer=setInterval(()=>refresh(),60000);
    const visible=()=>{if(!document.hidden)refresh(true);};
    document.addEventListener('visibilitychange',visible);
    return ()=>{controller.abort();clearInterval(timer);document.removeEventListener('visibilitychange',visible);};
  },[attempt,endpoint]);
  const valid=limit!=='' && Number.isFinite(+limit) && +limit>=0;
  const threshold=valid?+limit:50;
  const calculate=r=>analyze(bank?r:gapRow(r),threshold);
  const history=(data?.history||[]).map(calculate);
  const rows=history.slice(0,sessions);
  const cards=summary(rows,sessions);
  return <section style={{padding:12,color:'#172554',background:'#f4f7fb',minWidth:0,fontVariantNumeric:'tabular-nums'}}>
    <div style={{display:'flex',alignItems:'center',gap:14,flexWrap:'wrap'}}>
      <div style={{marginRight:'auto'}}><h2 style={{margin:0}}>{title} Analysis</h2>{sensex?'Groww · BSE':bank?'Groww · NSE':'NSE daily reports · Groww live · NSE'} {spot} spot · IST</div>
      <label>Trend threshold ± <input type="number" min="0" step="any" value={limit} onChange={e=>setLimit(e.target.value)}
        style={{padding:8,width:82}}/> points</label>
      <button style={{...panel,cursor:'pointer'}} onClick={()=>setAttempt(n=>n+1)}>Refresh</button>
    </div>
    {!valid&&<p role="alert">Enter zero or a positive number. Using 50 points for now.</p>}
    <p role="status">{!data?'Loading sessions…':data.refreshed?'Last checked · '+new Date(data.refreshed).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})+' IST':'No successful refresh available.'}</p>
    {data?.notice&&<p role="alert" style={{...panel,background:'#fef3c7'}}>{data.notice}</p>}
    {data?.live&&<><h3>Today · Live</h3><p>Close shows the latest minute candle. This row is excluded from totals.</p>
      <DailyTable live rows={[calculate(data.live)]}/></>}
    {cards?<><h3>Last {sessions} completed sessions</h3>
      <div style={grid}>{Object.entries(cards).map(([label,n])=><div style={panel} key={label}>
        <small>{label}</small><div style={{fontSize:23,fontWeight:700,marginTop:5}}>{label.endsWith('Days')?n:fmt(n)}</div>
      </div>)}</div>
      <h3>Daily levels and movement{!bank&&' · Since 14 Dec 2026'}</h3>
      {!bank&&<p>{history.length} sessions · {history.filter(r=>r.gap>0).length} gap up · {history.filter(r=>r.gap<0).length} gap down · {history.filter(r=>r.gap===0).length} flat.
        {' '}Gap compares open with the previous close. Net compares close with open.</p>}
      <DailyTable rows={history}/>
      {!bank&&<h3>Last {sessions} sessions</h3>}
      <div style={{...grid,marginTop:16,gridTemplateColumns:'repeat(auto-fit,minmax(min(100%, 330px),1fr))'}}>
        <Chart title="Points from open" rows={rows} series={[['positive','#047857'],['negative','#b91c1c']]}/>
        <Chart title="Daily range" rows={rows} series={[['volatility','#6d28d9']]}/>
        <Chart title="Index levels" rows={rows} lines series={[['open','#0369a1'],['close','#c2410c']]}/>
      </div>
    </>:data&&<><p>Waiting for {sessions} verified daily candles.</p>{history.length>0&&<DailyTable rows={history}/>}</>}
  </section>;
}
