'use client';
import {useMemo,useState} from 'react';
import {setups,sample,simulate,validation} from '../lib/monteCarlo.mjs';
import css from './MonteCarlo.module.css';

const rupees=n=>n.toLocaleString('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:0});
const pct=n=>(100*n).toFixed(1)+'%';
const initial={source:"early",cash:100000,risk:1,cost:30,steps:30,runs:1000,days:60,mode:'t1',seed:42};

function Fan({curve,cash}){
  const low=Math.min(...curve.map(c=>c[0]),cash*.99);
  const high=Math.max(...curve.map(c=>c[2]),cash*1.01);
  const x=i=>90+595*i/(curve.length-1);
  const y=v=>18+168*(high-v)/(high-low);
  const points=j=>curve.map((c,i)=>x(i)+','+y(c[j]));
  return <div className={css.plot}>
    <svg viewBox="0 0 710 222" role="img" aria-label="Simulated account value after each trade, median and 5th to 95th percentiles">
      {[0,.5,1].map(t=>{
        const v=low+(high-low)*t;
        return <g key={t}><path d={'M90 '+y(v)+'H685'} stroke="#dbe4ee"/><text x="83" y={y(v)+4} textAnchor="end">{rupees(v)}</text></g>;
      })}
      <polygon points={[...points(0),...points(2).reverse()].join(' ')} fill="#c6e1fe" opacity=".85"/>
      <path d={'M90 '+y(cash)+'H685'} stroke="#53667c" strokeDasharray="4 4"/>
      <polyline points={points(1).join(' ')} stroke="#1455be" strokeWidth="3" fill="none"/>
      {[0,.25,.5,.75,1].map(t=>{const i=Math.round(t*(curve.length-1));return <text key={t} x={x(i)} y="209" textAnchor="middle">{i}</text>})}
    </svg>
    <small>Trades simulated · Blue line = median · Shaded area = 5th–95th percentiles · Dashed line = starting capital</small>
  </div>;
}

export default function MonteCarlo({history,day,symbol}){
  const [config,setConfig]=useState(initial);
  const [selected,select]=useState('All entries');
  const [error,setError]=useState('');
  const {rows,excluded}=useMemo(()=>sample(history.filter(r=>config.source==="all"||r.setup.startsWith("Early · ")),day,symbol,config.days,config.mode),[history,day,symbol,config]);
  const check=useMemo(()=>validation(rows),[rows]);
  const comparison=useMemo(()=>setups.map(([name,test])=>{
    const group=rows.filter(test);
    return {name,count:group.length,sessions:new Set(group.map(r=>r.day)).size,
      wins:group.length?group.filter(r=>r.change>0).length/group.length:0,
      result:simulate(group,config,name===selected)};
  }),[rows,config,selected]);
  const active=comparison.find(r=>r.name===selected);
  const m=active.result;
  function submit(e){
    e.preventDefault();
    const values=new FormData(e.currentTarget);
    const settings={...config,source:values.get("source"),mode:values.get('mode')};
    for(const k of ['cash','risk','cost','days','steps','runs'])settings[k]=Number(values.get(k));
    if(settings.cost>=settings.cash){setError('Costs must be below starting capital.');return;}
    setError('');
    setConfig(settings);
  }
  return <div className={css.lab}>
    <header><div><small>STOCKS 2 / PAPER RESEARCH</small><h2>Monte Carlo dashboard</h2></div>
      <span>{symbol||'All indices'} · through {day} IST</span></header>
    <form onSubmit={submit}>
      <label>Trade source<select name="source"><option value="early">Analysis tabs</option><option value="all">All index records</option></select></label>
      <label>Starting capital ₹<input name="cash" type="number" required min="1" max="1000000000" defaultValue={initial.cash}/></label>
      <label>Risk per trade %<input name="risk" type="number" required min="0.1" step="0.1" max="5" defaultValue={initial.risk}/></label>
      <label>Cost per trade ₹<input name="cost" type="number" required min="0" step="0.01" max="100000" defaultValue={initial.cost}/></label>
      {[['days','History (days)',[1,7,30,60]],['steps','Trades per path',[10,30,50,100]],['runs','Simulations',[500,1000,5000]]].map(([k,title,options])=>
        <label key={k}>{title}<select name={k} defaultValue={initial[k]}>{options.map(v=><option key={v}>{v}</option>)}</select></label>)}
      <label>Exit rule<select name="mode"><option value="t1">T1 / SL</option><option value="recorded">Recorded exit</option></select></label>
      <button type="submit">Run simulation</button>
    </form>
    {error&&<p role="alert">{error}</p>}
    <div className={css.line}>
      <h3>{selected}</h3>
      <span>{active.count} trades · {active.sessions} sessions · {excluded} excluded before setup filters</span>
    </div>
    <p>{config.source==='early'?'Analysis tabs':'All index records'} · {config.runs.toLocaleString('en-IN')} paths × {config.steps} trades · {rupees(config.cash)} start · {config.risk}% risk · ₹{config.cost} cost · {config.days} days · {config.mode==='t1'?'T1 / SL':'Recorded exit'}</p>
    {!m?<p className={css.alert}>At least 5 eligible trades are needed for this setup. Try a wider date range or another setup below.</p>:<>
      {(active.sessions<5||active.count<30)&&<p className={css.alert}>Limited history. These scenarios reuse a small sample and may understate risk.</p>}
      <div className={css.stats}>
        {[[ 'Median P&L',rupees(m.range[1])],['Chance of loss',pct(m.loss)],['Downside P&L · P5',rupees(m.range[0])],['Upside P&L · P95',rupees(m.range[2])],['Max drawdown · P95',pct(m.dd)]].map(([label,v])=><div key={label}>{label}<strong>{v}</strong></div>)}
      </div>
      <div className={css.line}><h3>Simulated account value</h3>
        <button onClick={()=>setConfig({...config,seed:config.seed+1})}>Resample paths</button></div>
      <Fan curve={m.curve} cash={config.cash}/>
    </>}
    <h3>Compare setups</h3>
    <p>Select a row to see its simulation. Filters overlap. Win rate uses historical exits before costs.</p>
    <div className={css.scroll}><table><thead><tr>{['Setup','Trades','Sessions','Win rate','Median P&L','Loss chance','P5 P&L','P95 drawdown'].map(k=><th key={k}>{k}</th>)}</tr></thead>
      <tbody>{comparison.map(({name,count,sessions,wins,result:r})=><tr key={name} aria-selected={name===selected} onClick={()=>select(name)}>
        <td><button aria-pressed={name===selected}>{name}</button></td><td>{count}</td><td>{sessions}</td><td>{count?pct(wins):'—'}</td>
        {r?<><td>{rupees(r.range[1])}</td><td>{pct(r.loss)}</td><td>{rupees(r.range[0])}</td><td>{pct(r.dd)}</td></>:<td colSpan={4}>Needs 5 trades</td>}
      </tr>)}</tbody></table></div>
    {rows.length>0&&<>
      <h3>Win rate and reward per unit of risk</h3>
      <p>1R is the entry premium minus the stop. Compare average R as well as wins. A higher win rate can still earn less. Results exclude costs and quote gaps.</p>
      <p>{check.days<10?'Collect at least 10 sessions for a chronological comparison.':'Earlier 70% of sessions vs later 30% from '+check.cutoff+'. Small groups are exploratory. Test any chosen rule again on new sessions.'}</p>
      <div className={css.scroll}><table><thead><tr><th>Filter</th><th>Trades</th><th>Win rate</th><th>Avg R</th>{check.days>=10&&<><th>Earlier wins / avg R</th><th>Later wins / avg R</th><th>Later trades</th></>}</tr></thead>
        <tbody>{check.groups.map(g=><tr key={g.name}><td>{g.name}</td><td>{g.full.n}</td><td>{pct(g.full.rate)}</td><td>{g.full.mean.toFixed(2)}</td>
          {check.days>=10&&<>{[g.early,g.late].map((x,i)=><td key={i}>{x?pct(x.rate)+' / '+x.mean.toFixed(2):'—'}</td>)}<td>{g.late?.n||0}</td></>}
        </tr>)}</tbody></table></div>
    </>}
    <details><summary>How the simulation works</summary>
      <p>Each path independently draws trades with replacement from the selected paper history. T1 takes precedence over later stops. Other closes use the recorded exit. Open trades without a T1 exit, unverified closes, invalid levels and quote gaps are excluded. Recorded exit mode requires a close.</p>
      <p>Each step sizes a fractional position from current equity and stop distance, capped at available cash, then deducts the chosen cost. This assumes sequential trades, no lot rounding, and no additional slippage. Overlaps, market regimes and correlated losses are not modelled. This is scenario analysis, not a forecast.</p>
      <p>Loss chance is the fraction ending below starting capital. P95 drawdown is the 95th percentile of each path’s largest peak-to-trough decline. Identical inputs repeat the same draws until you resample.</p>
    </details>
  </div>;
}
