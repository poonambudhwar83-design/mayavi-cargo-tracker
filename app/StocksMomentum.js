'use client';

import { useEffect, useState } from 'react';
import StockTradeResults from './StockTradeResults.js';

const strategies = [
  ['EARLY', 'Early Momentum Detection'],
  ['PREDICTIVE', 'AI Predictive Strategy'],
];
const rate = (count, total) => total ? `${(100 * count / total).toFixed(1)}%` : '—';

export default function StocksMomentum({ symbol, snapshot, fresh, strategyFilter }) {
  const [report, setReport] = useState(null);
  const [historyStrategy,setHistoryStrategy]=useState(strategyFilter||'ALL');
  const [historyPeriod,setHistoryPeriod]=useState('MONTH');
  const [historySymbol,setHistorySymbol]=useState('ALL');
  useEffect(() => {
    const controller = new AbortController();
    let running = false;
    async function load() {
      if (running || document.visibilityState === 'hidden') return;
      running = true;
      try {
        const response = await fetch('/api/stocks?momentumReport=1&symbol=' + encodeURIComponent(symbol), {
          cache: 'no-store',
          signal: controller.signal,
        });
        const body = await response.json();
        if (!response.ok || !Array.isArray(body.comparison)) throw new Error('Report unavailable');
        if (!controller.signal.aborted) setReport({ symbol, rows: body.comparison, history: Array.isArray(body.history)?body.history:null, loadedAt:Date.now() });
      } catch {
        if (!controller.signal.aborted) setReport({ symbol, error: 'Comparison temporarily unavailable.' });
      } finally {
        running = false;
      }
    }
    load();
    const interval = setInterval(load, 15_000);
    document.addEventListener('visibilitychange', load);
    return () => {
      controller.abort();
      clearInterval(interval);
      document.removeEventListener('visibilitychange', load);
    };
  }, [symbol]);

  const current = fresh && snapshot?.symbol === symbol ? snapshot.momentum : null;
  const historical = snapshot?.symbol === symbol && snapshot.marketMode === 'HISTORICAL' ? snapshot : null;
  const activeReport = report?.symbol === symbol ? report : null;
  const day=(offset=0)=>new Date(Date.now()+19800000-offset*86400000).toISOString().slice(0,10);
  const history=activeReport?.history?.filter(r=>(historyStrategy==='ALL'||r.strategy===historyStrategy)&&(historySymbol==='ALL'||r.symbol===historySymbol)&&(historyPeriod==='TODAY'?r.trade_day===day():historyPeriod==='YESTERDAY'?r.trade_day===day(1):r.trade_day>=day(historyPeriod==='WEEK'?6:29)));
  const clock=v=>v?new Date(v).toLocaleTimeString('en-IN',{timeZone:'Asia/Kolkata',hour12:false,hour:'2-digit',minute:'2-digit',second:'2-digit'}):'—';
  const price=v=>v==null?'—':Number(v).toFixed(2);
  return (
    <section style={{ background: '#fff', border: '1px solid #cbd5e1', borderRadius: 12, padding: 14, margin: '12px 0' }}>
      <h2 style={{ marginTop: 0 }}>Momentum paper strategies · {symbol}</h2>
      {strategies.filter(([id])=>!strategyFilter||id===strategyFilter).map(([id, label]) => {
        const review = id === 'PREDICTIVE' ? historical?.predictiveReview : null;
        const signal = current?.signals?.[id] ?? review?.signal;
        const trade = current?.trades?.find(row => row.strategy === id);
        const position = trade?.position;
        return (
          <div key={id}>
            <h3>{label}</h3>
            {review && <p><strong>Historical model review</strong> · {historical.sessionDate} · candle close {clock(review.candleClosedAt)} IST</p>}
            <p>{signal?.side
              ? `${signal.side === 'CE' ? 'Call' : 'Put'} watch${signal.breakout ? ' · breakout level ' + signal.breakout : ''}`
              : signal?.reason ?? historical?.signal?.reason ?? 'Awaiting live Groww data'}</p>
            {id === 'PREDICTIVE' && signal?.upScore != null && (
              <p>15-minute upward model score {signal.upScore}% · {signal.trainingSamples} historical training examples</p>
            )}
            {review && <p>Calculated from completed candles. Paper trade history requires recorded live entries.</p>}
            {!review && signal?.trainingSamples != null && signal.upScore == null && <p>{signal.trainingSamples} historical training examples</p>}
            {position && <p>Paper {position.status} · {position.strike} {position.side} · {position.expiry} · Entry ₹{position.entry} · Stop ₹{position.stop} · Target ₹{position.target}</p>}
            {!position && signal?.side && !review && (trade?.entryBlocked || current?.entryBlocked) &&
              <p>Paper entry blocked · {trade?.entryBlocked || current.entryBlocked}</p>}
          </div>
        );
      })}
      {current?.error && <p role="status">{current.error}</p>}
      <h3>Momentum &amp; AI Predictive — Live paper trade history</h3><p>Refreshes every 15 seconds while visible. Last report: {clock(activeReport?.loadedAt)} IST. Quote times reflect server observations, not the report refresh.</p>
      <div style={{display:'flex',gap:10,flexWrap:'wrap',marginBottom:12}}>
        {!strategyFilter&&<select aria-label="Strategy" value={historyStrategy} onChange={e=>setHistoryStrategy(e.target.value)}><option value="ALL">All strategies</option>{strategies.map(([id,label])=><option key={id} value={id}>{label}</option>)}</select>}
        <select aria-label="Instrument" value={historySymbol} onChange={e=>setHistorySymbol(e.target.value)}>{['ALL','NIFTY','BANKNIFTY','SENSEX','ITC'].map(v=><option key={v}>{v}</option>)}</select>
        <select aria-label="Period" value={historyPeriod} onChange={e=>setHistoryPeriod(e.target.value)}><option value="TODAY">Today</option><option value="YESTERDAY">Yesterday</option><option value="WEEK">Last 7 days</option><option value="MONTH">Last 30 days</option></select>
      </div>
      {history ? <StockTradeResults rows={history} momentum/> : <p role="status">{activeReport?.error ?? 'Loading paper trades…'}</p>}
      <details><summary>Detailed trade log and accuracy</summary>
      <h3>Paper accuracy · Last 30 calendar days</h3>
      <p>Target hit and profitable exit rates use trades with recorded exits. Open and unobserved trades are counted separately. Premiums are sampled during scans.</p>
      {activeReport?.rows ? (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ borderSpacing: '12px 6px', textAlign: 'left' }}>
            <thead><tr><th>Strategy</th><th>Trades</th><th>Closed</th><th>Target hits</th><th>Profitable exits</th><th>Open</th><th>Unobserved</th></tr></thead>
            <tbody>{strategies.filter(([id])=>!strategyFilter||id===strategyFilter).map(([id, label]) => {
              const stats = activeReport.rows.find(row => row.strategy === id);
              return stats && <tr key={id}><th scope="row">{label}</th><td>{stats.trades}</td><td>{stats.scored}</td>
                <td>{stats.targets} / {stats.scored} ({rate(stats.targets, stats.scored)})</td>
                <td>{stats.wins} / {stats.scored} ({rate(stats.wins, stats.scored)})</td>
                <td>{stats.open}</td><td>{stats.unobserved}</td></tr>;
            })}</tbody>
          </table>
        </div>
      ) : <p role="status">{activeReport?.error ?? 'Loading paper results…'}</p>}
      <div style={{overflowX:'auto'}}><table style={{borderSpacing:'12px 6px',textAlign:'left',whiteSpace:'nowrap'}}><thead><tr>{['Date','Strategy','Index','Strike','Expiry','Entry IST','CALL /100','PUT /100','Entry','SL','Target','Latest bid','Quote IST','Quote status','Running P/L points','Exit IST','Exit','P/L points','Exit reason','Lot P/L','High / Low','Post-exit high','Entry reason'].map(v=><th key={v}>{v}</th>)}</tr></thead><tbody>{history?.map(r=><tr key={r.symbol+r.trade_day+r.strategy}><td>{r.trade_day}</td><td>{strategies.find(x=>x[0]===r.strategy)?.[1]||r.strategy}</td><td>{r.symbol}</td><td>{r.strike} {r.side}</td><td>{r.expiry}</td><td>{clock(r.opened_at)}</td><td>{r.call_score==null?'—':r.call_score+'/100'}</td><td>{r.put_score==null?'—':r.put_score+'/100'}</td><td>{price(r.entry)}</td><td>{price(r.stop)}</td><td>{price(r.target)}</td><td>{price(r.last_bid)}</td><td>{clock(r.last_quote_at)}</td><td>{r.status!=='OPEN'?'CLOSED':r.last_quote_at&&Date.now()-Date.parse(r.last_quote_at)<120000?'RECENT SAMPLE':'STALE / MISSING'}</td><td>{r.status==='OPEN'&&r.last_bid!=null&&r.last_quote_at&&Date.now()-Date.parse(r.last_quote_at)<120000?price(Number(r.last_bid)-Number(r.entry)):'—'}</td><td>{clock(r.closed_at)}</td><td>{price(r.exit_price)}</td><td style={{color:r.exit_price==null?'inherit':Number(r.exit_price)>=Number(r.entry)?'#16703a':'#b91c1c'}}>{r.exit_price==null?'—':price(Number(r.exit_price)-Number(r.entry))}</td><td>{r.status}</td><td>{r.lot_size>0&&r.exit_price!=null?price((Number(r.exit_price)-Number(r.entry))*Number(r.lot_size)):'Not recorded'}</td><td>{price(r.observed_high)} / {price(r.observed_low)}</td><td>{price(r.post_exit_high)}</td><td>{r.entry_reason||'Not recorded'}</td></tr>)}</tbody></table></div>

      <p>New trades record both directional scores and sampled premium extrema when available. Historical gaps and missing lot sizes are not treated as zero.</p>
      </details>
    </section>
  );
}
