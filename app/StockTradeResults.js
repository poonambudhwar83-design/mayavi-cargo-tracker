const clock = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit'
});
const price = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
const exits = {
  T2: 'Target exit', TARGET: 'Target exit', STOP: 'Stop-loss', TRAIL_EXIT: 'Trailing stop',
  TECH_EXIT: 'Technical exit', TIME_EXIT: 'Time exit', TIME: 'Time exit',
  EOD_MARK: 'Closing mark', UNOBSERVED: 'Unverified exit', UNVERIFIED: 'Unverified exit',
  OPEN: 'Open'
};

function targetResult(trade, level, hit, hitAt) {
  if (level == null) return 'Unavailable';
  if (hit) return hitAt ? 'Hit at ' + clock.format(new Date(hitAt)) : 'Hit';
  if (trade.status === 'OPEN') return 'Pending';
  if (trade.coverage_gap || trade.exit_price == null || ['EOD_MARK', 'UNOBSERVED', 'UNVERIFIED'].includes(trade.status)) {
    return 'Unverified';
  }
  return 'Not hit';
}

export default function StockTradeResults({ rows, momentum = false, marketLabel = symbol => symbol }) {
  if (!rows.length) return <p>No recorded paper trades for this selection.</p>;

  const cell = { padding: '8px 6px', verticalAlign: 'top' };
  return (
    <table aria-label="Recorded strikes and target results" style={{ width: '100%', textAlign: 'left', borderCollapse: 'collapse' }}>
      <thead><tr>{['Strike taken', 'Entry', 'Target & result', 'Trade status'].map(label =>
        <th key={label} scope="col" style={cell}>{label}</th>
      )}</tr></thead>
      <tbody>{rows.map(trade => {
        const singleTarget = momentum || trade.strategy === 'PREDICTIVE' || trade.strategy === 'EARLY';
        const finalHit = singleTarget ? trade.status === 'TARGET' : Boolean(trade.target2_at) || trade.status === 'T2';
        const finalAt = singleTarget ? (finalHit ? trade.closed_at : null) : trade.target2_at;
        const targets = singleTarget
          ? [['Target', trade.target, finalHit, finalAt]]
          : [
            ['T1', trade.target1, Boolean(trade.target1_at) || finalHit, trade.target1_at],
            ['T2', trade.target2, finalHit, finalAt]
          ];
        return <tr key={[trade.strategy, trade.id ?? [trade.symbol, trade.trade_day].join('/')].join('/')} style={{ borderTop: '1px solid #e2e8f0' }}>
          <th scope="row" style={cell}>
            {marketLabel(trade.symbol)} {trade.strike} {trade.side}
            <div style={{ fontSize: 12, fontWeight: 400 }}>{trade.strategyLabel && trade.strategyLabel + ' · '}Expiry {trade.expiry}</div>
          </th>
          <td style={cell}>
            {trade.entry == null ? '—' : price.format(trade.entry)}
            <div style={{ fontSize: 12 }}>{trade.trade_day}{trade.opened_at && ' · ' + clock.format(new Date(trade.opened_at)) + ' IST'}</div>
          </td>
          <td style={cell}>{targets.map(([label, level, hit, hitAt]) =>
            <div key={label}><strong>{label} {level == null ? '—' : price.format(level)}</strong> · <span style={{ color: hit ? '#166534' : undefined }}>{targetResult(trade, level, hit, hitAt)}</span></div>
          )}</td>
          <td style={cell}>
            {exits[trade.status] ?? trade.status}
            {trade.exit_price != null && <div style={{ fontSize: 12 }}>{price.format(trade.exit_price)}</div>}
          </td>
        </tr>;
      })}</tbody>
    </table>
  );
}
