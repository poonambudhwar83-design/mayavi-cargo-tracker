'use client';

import { useEffect, useState } from 'react';

const strategies = [
  ['EARLY', 'Early Momentum Detection'],
  ['PREDICTIVE', 'AI Predictive Strategy'],
];
const rate = (count, total) => total ? `${(100 * count / total).toFixed(1)}%` : '—';

export default function StocksMomentum({ symbol, snapshot, fresh }) {
  const [report, setReport] = useState(null);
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
        if (!controller.signal.aborted) setReport({ symbol, rows: body.comparison });
      } catch {
        if (!controller.signal.aborted) setReport({ symbol, error: 'Comparison temporarily unavailable.' });
      } finally {
        running = false;
      }
    }
    load();
    const interval = setInterval(load, 60_000);
    document.addEventListener('visibilitychange', load);
    return () => {
      controller.abort();
      clearInterval(interval);
      document.removeEventListener('visibilitychange', load);
    };
  }, [symbol]);

  const current = fresh && snapshot?.symbol === symbol ? snapshot.momentum : null;
  const activeReport = report?.symbol === symbol ? report : null;
  return (
    <section style={{ background: '#fff', border: '1px solid #cbd5e1', borderRadius: 12, padding: 14, margin: '12px 0' }}>
      <h2 style={{ marginTop: 0 }}>Momentum paper strategies · {symbol}</h2>
      {strategies.map(([id, label]) => {
        const signal = current?.signals?.[id];
        const trade = current?.trades?.find(row => row.strategy === id);
        const position = trade?.position;
        return (
          <div key={id}>
            <h3>{label}</h3>
            <p>{signal?.side
              ? `${signal.side === 'CE' ? 'Call' : 'Put'} watch${signal.breakout ? ' · breakout level ' + signal.breakout : ''}`
              : signal?.reason ?? 'Awaiting live Groww data'}</p>
            {id === 'PREDICTIVE' && signal?.upScore != null && (
              <p>15-minute upward model score {signal.upScore}% · {signal.trainingSamples} historical training examples</p>
            )}
            {position && <p>Paper {position.status} · {position.strike} {position.side} · {position.expiry} · Entry ₹{position.entry} · Stop ₹{position.stop} · Target ₹{position.target}</p>}
            {trade?.entryBlocked && <p>{trade.entryBlocked}</p>}
          </div>
        );
      })}
      {current?.error && <p role="status">{current.error}</p>}
      <h3>Paper accuracy · Last 30 calendar days</h3>
      <p>Target hit and profitable exit rates use trades with recorded exits. Open and unobserved trades are counted separately. Premiums are sampled during scans.</p>
      {activeReport?.rows ? (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ borderSpacing: '12px 6px', textAlign: 'left' }}>
            <thead><tr><th>Strategy</th><th>Trades</th><th>Closed</th><th>Target hits</th><th>Profitable exits</th><th>Open</th><th>Unobserved</th></tr></thead>
            <tbody>{strategies.map(([id, label]) => {
              const stats = activeReport.rows.find(row => row.strategy === id);
              return stats && <tr key={id}><th scope="row">{label}</th><td>{stats.trades}</td><td>{stats.scored}</td>
                <td>{stats.targets} / {stats.scored} ({rate(stats.targets, stats.scored)})</td>
                <td>{stats.wins} / {stats.scored} ({rate(stats.wins, stats.scored)})</td>
                <td>{stats.open}</td><td>{stats.unobserved}</td></tr>;
            })}</tbody>
          </table>
        </div>
      ) : <p role="status">{activeReport?.error ?? 'Loading paper results…'}</p>}
    </section>
  );
}
