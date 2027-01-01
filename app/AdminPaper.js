'use client';
import TradeSignals from './TradeSignals.js';
import MonteCarlo from './MonteCarlo.js';
import {useEffect,useState} from 'react';
import {indices,settlement,statement,dailyBook,brokerage,capital,modelCards} from '../lib/t1Analysis.mjs';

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
  const [signals,setSignals]=useState(false);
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
  const all=(current?.rows||[]).filter(r=>!algo||r.model);
  const rows=all.filter(r=>!symbol||r.symbol===symbol);
  const cards=modelCards(algo,rows);
  const research=algo&&!signals;
  return <section style={{background:'white',color:'#172554',margin:12,padding:16,borderRadius:12,minWidth:0}}>
    <h2>{algo?'Algorithm AI Trading':'Analysis · Daily Paper Trading'}</h2>
    <p>Paper only · Main Admin · {algo?'Regular and early entries':'All four Paper Trading tabs'} · No orders are sent.</p>
    <div style={flex}>
      <label>Session (IST) <input style={control} type="date" min="2000-01-01" max={today()} value={day} onChange={e=>{setDay(e.target.value);setSymbol('')}}/></label>
      {algo&&<button style={control} onClick={()=>setSignals(v=>!v)}>{signals?'Monte Carlo dashboard':'AI signals by entry'}</button>}
      {algo&&<label>Index <select style={control} value={symbol} onChange={e=>setSymbol(e.target.value)}>
        <option value="">All indices</option>{[...new Set([...(current?.history||[]),...all].map(r=>r.symbol))].map(k=><option key={k}>{k}</option>)}
      </select></label>}
      <button style={{...control,background:'#1d4ed8',color:'white'}} onClick={()=>{setResult(null);setSymbol('');reload(v=>v+1)}}>Refresh</button>
    </div>
    {algo&&day===today()&&<TradeSignals key={day+':'+version} day={day} symbol={symbol}/>}
    {algo&&day!==today()&&<p>Historical review only. Select today for paper entries and exits.</p>}
    {research&&current?.history&&<MonteCarlo key={day+symbol} day={day} symbol={symbol} history={current.history}/>}
    {algo&&signals&&<p>For each entry, the model finds up to 20 similar trades from the previous 60 calendar days with the same index, setup and side. It compares stop and target distances as a percentage of entry. Paper watch requires at least 10 verified exits, a 60% win rate and positive average points. Historical results do not predict future returns.</p>}
    <p role="status">{!day?'Choose a session.':!current?'Loading paper trades…':current.error||(!research&&!rows.length?'No paper trades recorded for this selection.':'')}</p>
    {!algo&&current?.register?.length>0&&<Daily day={day} onDay={setDay} refresh={()=>reload(v=>v+1)} register={current.register}/>}
    {algo&&signals&&rows.length>0&&<>
      <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(130px,1fr))',gap:10}}>
        {cards.map(([k,v])=><div key={k} style={{padding:14,background:'#eff6ff',borderRadius:10}}>{k}<strong style={{display:'block',fontSize:22}}>{v}</strong></div>)}
      </div>
      <p>Gross points are exit minus entry per unit before costs. Wins require positive points. Only verified exits without coverage gaps count toward performance. T1 hits include open trades.</p>

      <h3>Model assessment by entry</h3>
      <Grid headers={['IST','Contract','Setup',...(algo?['Assessment','Matches','Prior wins %','Prior avg pts']:[]),'Entry','Stop','T1','T2','Outcome','Exit','Points']}
        lines={rows.map(r=>[new Date(r.opened).toLocaleTimeString('en-GB',{timeZone:'Asia/Kolkata'}),[r.symbol,r.strike,r.side,r.expiry].join(' '),r.setup,
          ...(algo?[<strong>{r.model.signal}</strong>,r.model.n,pct(r.model.rate),fmt(r.model.mean)]:[]),
          fmt(r.entry),fmt(r.stop),fmt(r.t1)+(r.hit?' ✓':''),fmt(r.t2),r.status+(r.gap?' · gap':''),fmt(r.exit),fmt(r.points)])}/>
    </>}
  </section>;
}

const money=n=>n==null?'—':n.toLocaleString('en-IN',{style:'currency',currency:'INR'});
const amount=n=><strong style={{color:n>0?'#047857':n<0?'#b91c1c':'#475569'}}>{money(n)}</strong>;
const bucket=r=>r.symbol+' '+r.expiry;
const sessionTime=r=>new Date(r.opened).toLocaleTimeString('en-GB',{timeZone:'Asia/Kolkata'});
const recovery=t=>t.sl?t.recovered+' / '+t.sl+' ('+(100*t.recovered/t.sl).toFixed(1)+'%)':'—';
function laterResult(r){
  if(r.result!=='SL')return '—';
  const m=r.afterStop;
  if(m?.at)return m.source?'T1 reached · Groww 1m high':'T1 reached · bid';
  return ({miss:'T1 not reached · Groww 1m',ambiguous:'SL minute · order unclear',
    gaps:'Incomplete candles',empty:'No candles returned',invalid:'Check contract details'})[m?.state]||
    (m?.last?'Sampled bids only':'Awaiting price history');
}
function Daily({day,onDay,register,refresh}){
  const [attempt,retry]=useState(0);
  const [notice,setNotice]=useState('');
  const hasStops=register.some(r=>r.day===day&&r.status==='SL'&&!r.hit&&!r.afterStop?.at);
  useEffect(()=>{
    setNotice('');
    if(!hasStops)return;
    const cancel=new AbortController();
    async function check(){
      try{
        if(Date.now()<Date.parse(day+'T15:31:00+05:30')){
          setNotice('Historical check available after 15:31 IST. Live bid tracking continues until market close.');
          return;
        }
        let report;
        do{
          setNotice('Checking Groww one-minute candles…');
          const res=await fetch('/api/stocks?stopHistory=1&date='+day,{method:'POST',
            headers:{'x-paper-review':'1'},cache:'no-store',signal:cancel.signal});
          report=await res.json();
          if(!res.ok||!report.ok)throw Error();
          if(cancel.signal.aborted)return;
        }while(report.state==='checking');
        setNotice(report.state==='provider'?'Groww history unavailable. Check API approval and retry.':
          report.state==='pending'?'Waiting for market close.':'Historical check complete. Candle times show the minute, not the exact second.');
        refresh();
      }catch{if(!cancel.signal.aborted)setNotice('Price history could not be checked. Retry below.');}
    }
    check();
    return ()=>cancel.abort();
  },[day,attempt,hasStops]);
  const [sizes,setSizes]=useState({});
  const [error,setError]=useState('');
  const missing=[...new Set(register.filter(r=>!r.lot).map(bucket))];
  const history=register.map(r=>settlement(r,sizes[bucket(r)]));
  const trades=history.filter(r=>r.day===day).sort((a,b)=>b.opened-a.opened);
  const dailyHeaders=['Date IST','Trades','T1','SL','Included','Gross ₹','Brokerage ₹','Net ₹','Result','Data','T1 after SL','Unresolved'];
  const dailyLines=dailyBook(history).map(t=>[t.day,t.count,t.t1,t.sl,t.priced,t.net,t.fees,t.after,t.result,t.gap?'Quote gap':'',recovery(t),t.unknown]);
  const period=statement(history);
  const total=statement(trades);
  const partial=total.priced<total.count;
  const funds=capital(trades);
  const capitalLines=[
    ['Starting capital ₹',funds.required],
    ['Peak open premiums ₹',funds.unknown?null:funds.peak],
    ['Total buys ₹',funds.unknown?null:funds.gross],
    ['Capital needed at (IST)',!funds.unknown&&funds.peakAt?sessionTime({opened:funds.peakAt}):'—']
  ];
  const metrics=['Index','Trades','T1','SL','Included','Profit ₹','Loss ₹','Gross ₹','Brokerage ₹','Net ₹','T1 after SL','Unresolved'];
  const groups=[...indices,'Day total'].map(k=>{
    const t=k==='Day total'?total:statement(trades.filter(r=>r.symbol===k));
    return [k,t.count,t.t1,t.sl,t.priced,t.profit,t.loss,t.net,t.fees,t.after,recovery(t),t.unknown];
  });
  const headers=['#','Time IST','Index','Strike','Side','Result','Net ₹','Avg buy','SL','T1','Exit','Points','Lots','Units/lot','Qty','Expiry','Strategy','Data','Buys (IST)','Exit time IST','Original status','Gross ₹','Brokerage ₹','T1 after SL','Observed T1 time IST','Last check IST'];
  const lines=trades.map((r,i)=>[i+1,sessionTime(r),r.symbol,Number(r.strike),r.side,r.result,r.pnl==null?null:(Math.round(r.pnl*100)-brokerage*100)/100,
    r.entry,r.stop,r.t1,r.exit,r.points,r.lots,r.qty?r.qty/r.lots:null,r.qty,r.expiry,r.setup,
    [r.gap?'Quote gap':'',!r.lot?(r.qty?'Manual size':'Size missing'):''].filter(Boolean).join(' · ')||'Recorded',
    (r.fills||[{at:r.opened,price:r.entry}]).map(b=>fmt(Number(b.price))+' @ '+sessionTime({opened:b.at})).join(' + '),
    r.exit==null?'—':sessionTime({opened:r.hitAt||r.lastAt}),
    r.status==='T2'?'Both targets hit':r.status==='SL'?(r.hit?'T1 then SL':'SL before T1'):r.status,r.pnl,r.pnl==null?null:brokerage,
    laterResult(r),
    r.afterStop?.at?(r.afterStop.source?sessionTime({opened:r.afterStop.at}).slice(0,5):sessionTime({opened:r.afterStop.at})):'—',
    r.afterStop?.last?sessionTime({opened:r.afterStop.last}):'—']);
  async function download(){
    try{
      const x=await import('@e965/xlsx');
      const book=x.utils.book_new();
      for(const [title,values] of [['Day summary',[[day,partial?'Partial':'Complete'],metrics,...groups,...capitalLines,
        ['Paper only. One lot per fill. First T1 or SL at level, otherwise recorded exit. Net includes ₹30 per priced position.'],
        ['Blank P&L excluded. Quote gaps can affect accuracy.'],
        ['T1 after SL includes later bids and Groww 1m highs. A candle touch is not a confirmed fill. Original losses remain.']]],['Trades',[headers,...lines]],['Daily register',[dailyHeaders,...dailyLines]]]){
        const sheet=x.utils.aoa_to_sheet(values);
        sheet['!cols']=(values[1]||values[0]).map((_,i)=>({wch:i===18?65:i===16?36:18}));
        if(title!=='Day summary')sheet['!autofilter']={ref:sheet['!ref']};
        x.utils.book_append_sheet(book,sheet,title);
      }
      x.writeFile(book,'Analysis-'+day+'.xlsx');
      setError('');
    }catch{setError('Excel download failed. Please retry.')}
  }
  return <>
    <div style={flex}>
      {[[partial?'Net · partial':'Day net P&L',amount(total.after)],['Gross P&L',amount(total.net)],['Brokerage',money(total.fees)],['Profit',amount(total.profit)],['Loss',amount(total.loss)],['Included',total.priced+' / '+total.count]].map(([title,value])=>
        <div key={title} style={{flex:'1 1 150px',background:'#eff6ff',padding:14,borderRadius:10}}>{title}<div style={{fontSize:21,fontWeight:700}}>{value}</div></div>)}
      <button style={control} onClick={download}>Download Excel</button>
    </div>
    <p>Estimated brokerage ₹{brokerage} per priced position, once across all its buys. Net excludes taxes and slippage.</p>
    {total.sl>0&&<section style={{...control,background:'#f0f9ff',marginTop:12}}>
      <strong style={{fontSize:18}}>T1 after SL · {recovery(total)}</strong>
      <p>{total.recovered} reached T1 later · {total.sl-total.unknown-total.recovered} did not reach T1 · {total.unknown} unresolved</p>
      <small>Later bids and Groww one-minute highs are labelled separately. A traded high does not guarantee a fill. Same-minute highs alone cannot show whether T1 came after SL. Original losses and brokerage stay unchanged.</small>
      {hasStops&&<p role="status">{notice} <button style={control} disabled={notice.startsWith('Checking')} onClick={()=>retry(n=>n+1)}>Check history</button></p>}
    </section>}
    <h3>Daily register · 30 calendar days through {day}</h3>
    <p>{dailyLines.length} trading days · {period.count} trades · {period.priced} included · Brokerage {money(period.fees)} · {period.priced<period.count?'Partial net':'Net'} {amount(period.after)}</p>
    <Grid headers={dailyHeaders} lines={dailyLines.map(line=>line.map((v,i)=>i===0?<button style={control} onClick={()=>onDay(v)}>{v}</button>:i===5||i===7?amount(v):i===6?money(v):v))}/>
    <>
      <h3>Capital for all four indices</h3>
      <div style={flex}>{capitalLines.map(([label,v],i)=><div key={label} style={{flex:'1 1 150px',padding:14,borderRadius:10,background:i?'#f1f5f9':'#172554',color:i?'#172554':'white'}}>
        {label}<strong style={{display:'block',fontSize:21}}>{i===3?v:money(v)}</strong>
      </div>)}</div>
      <p>Starting capital is the largest cash shortfall during the day. Buys use cash at their recorded times. T1, SL and other exits release proceeds for later buys. Buys at the same time as exits are funded first.</p>
      <p>Peak open premiums count simultaneous positions at cost. Total buys include reused money. Estimates assume instant reuse after exit and exclude fees, taxes and slippage.</p>
      {funds.unknown>0&&<p role="status">Capital pending for {funds.unknown} trades with missing quantity or buy details.</p>}
      {funds.unreleased>0&&<p>{funds.unreleased} positions have no confirmed exit time. Their capital stays reserved.</p>}
    </>
    {error&&<p role="alert">{error}</p>}
    <p>One lot per recorded buy. Each position exits at T1 if reached, even if it later stops out. Otherwise a stop exits at SL. Other closed positions use the recorded exit. Gross P&L excludes charges and slippage.</p>
    {missing.length>0&&<div style={flex}>Enter missing units per lot for the 30-day register
      {missing.map(k=><label key={k}>{k} <input style={{...control,width:90}} type="number" min="1" max="100000" step="1" value={sizes[k]||''} onChange={e=>setSizes({...sizes,[k]:e.target.value})}/></label>)}
    </div>}
    {partial&&<p role="status">Blank P&L is excluded until an exit and quantity are available.</p>}
    {trades.some(r=>r.gap)&&<p style={{color:'#92400e'}}>Quote gaps may hide earlier hits. Flagged results use recorded observations only.</p>}
    <h3>Day summary · {day}</h3>
    <Grid headers={metrics} lines={groups.map(line=>line.map((v,i)=>i>=5&&i<=9?amount(v):v))}/>
    {total.sl>0&&<>
      <h3>After the stop · {day}</h3>
      <Grid headers={['Contract','SL time IST','SL','T1','Later result','T1 seen IST','Last check IST']}
        lines={trades.flatMap((r,i)=>r.result==='SL'?[[[r.symbol,r.strike,r.side,r.expiry].join(' '),lines[i][19],money(r.stop),money(r.t1),...lines[i].slice(23)]]:[])}/>
    </>}
    <h3>All paper trades</h3>
    <Grid headers={headers} lines={lines.map(line=>line.map((v,i)=>i===6||i===21?amount(v):i>=7&&i<=11?fmt(v):v??'—'))}/>
  </>;
}
