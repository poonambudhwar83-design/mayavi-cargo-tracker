import { momentumOrder, momentumStrategies, validMomentumQuote } from './stocksMomentum.mjs';

export async function initMomentum(sql) {
  await sql`CREATE TABLE IF NOT EXISTS mayavi_stocks_momentum_paper (
    username text NOT NULL,
    symbol text NOT NULL,
    trade_day date NOT NULL,
    strategy text NOT NULL,
    contract_key text NOT NULL,
    expiry date NOT NULL,
    strike numeric NOT NULL,
    side text NOT NULL,
    entry numeric NOT NULL,
    stop numeric NOT NULL,
    target numeric NOT NULL,
    opened_at timestamptz NOT NULL,
    status text NOT NULL DEFAULT 'OPEN',
    exit_price numeric,
    closed_at timestamptz,
    PRIMARY KEY (username, symbol, trade_day, strategy)
  )`;
  await sql`ALTER TABLE mayavi_stocks_momentum_paper ADD COLUMN IF NOT EXISTS call_score numeric, ADD COLUMN IF NOT EXISTS put_score numeric, ADD COLUMN IF NOT EXISTS entry_reason text, ADD COLUMN IF NOT EXISTS observed_high numeric, ADD COLUMN IF NOT EXISTS observed_low numeric, ADD COLUMN IF NOT EXISTS post_exit_high numeric, ADD COLUMN IF NOT EXISTS lot_size numeric, ADD COLUMN IF NOT EXISTS last_bid numeric, ADD COLUMN IF NOT EXISTS last_quote_at timestamptz`;
}

export async function momentumReport(sql, username, symbol, today) {
  const rows = await sql`SELECT strategy, count(*)::int AS trades,
    count(*) FILTER (WHERE status IN ('TARGET', 'STOP', 'TIME'))::int AS scored,
    count(*) FILTER (WHERE status = 'TARGET')::int AS targets,
    count(*) FILTER (WHERE exit_price > entry)::int AS wins,
    count(*) FILTER (WHERE status = 'OPEN' AND trade_day = ${today}::date)::int AS open,
    count(*) FILTER (WHERE status = 'UNOBSERVED' OR (status = 'OPEN' AND trade_day < ${today}::date))::int AS unobserved
    FROM mayavi_stocks_momentum_paper
    WHERE username = ${username} AND symbol = ${symbol}
      AND trade_day BETWEEN ${today}::date - 29 AND ${today}::date
    GROUP BY strategy`;
  return momentumStrategies.map(strategy => rows.find(row => row.strategy === strategy) ??
    { strategy, trades: 0, scored: 0, targets: 0, wins: 0, open: 0, unobserved: 0 });
}

export async function trackMomentum(sql, { username, symbol, today, expiry, atm, signals, canEnter, getQuote, scores, lotSize }) {
  const positions = await sql`SELECT strategy, contract_key, entry, stop, target, status,
    expiry::text, strike, side, opened_at FROM mayavi_stocks_momentum_paper
    WHERE username = ${username} AND symbol = ${symbol} AND trade_day = ${today}::date`;
  return Promise.all(momentumStrategies.map(async strategy => {
    const position = positions.find(row => row.strategy === strategy);
    const signal = signals[strategy];
    if (position && position.status !== 'OPEN') {
      const leg=await getQuote(position.contract_key);
      if(validMomentumQuote(leg,Date.now())) await sql`UPDATE mayavi_stocks_momentum_paper SET post_exit_high=GREATEST(post_exit_high,${leg.bid}) WHERE username=${username} AND symbol=${symbol} AND trade_day=${today}::date AND strategy=${strategy} AND closed_at IS NOT NULL AND closed_at <= to_timestamp(${leg.quoteTime}/1000.0)`;
    }
    if (position?.status === 'OPEN') {
      const leg = await getQuote(position.contract_key);
      const now = Date.now();
      const age = now - Date.parse(position.opened_at);
      const valid = validMomentumQuote(leg, now) && leg.quoteTime >= Date.parse(position.opened_at) - 10_000;
      const exit = valid && age <= 20 * 60_000 ? leg.bid : null;
      if(valid) await sql`UPDATE mayavi_stocks_momentum_paper SET observed_high=GREATEST(observed_high,${leg.bid}), observed_low=LEAST(observed_low,${leg.bid}), last_bid=${leg.bid}, last_quote_at=to_timestamp(${leg.quoteTime}/1000.0) WHERE username=${username} AND symbol=${symbol} AND trade_day=${today}::date AND strategy=${strategy} AND status='OPEN' AND (last_quote_at IS NULL OR last_quote_at <= to_timestamp(${leg.quoteTime}/1000.0))`;
      const outcome = age > 20 * 60_000 ? 'UNOBSERVED'
        : exit === null ? 'OPEN'
        : exit <= Number(position.stop) ? 'STOP'
        : exit >= Number(position.target) ? 'TARGET'
        : age >= 15 * 60_000 ? 'TIME' : 'OPEN';
      if (outcome !== 'OPEN') {
        const [closed] = await sql`UPDATE mayavi_stocks_momentum_paper
          SET status = ${outcome}, exit_price = ${exit}, closed_at = ${new Date(now).toISOString()}
          WHERE username = ${username} AND symbol = ${symbol} AND trade_day = ${today}::date
            AND strategy = ${strategy} AND status = 'OPEN' RETURNING status`;
        if (closed) Object.assign(position, closed);
      }
    }
    if (position) return { strategy, signal, position };
    if (!canEnter || !signal.side) return { strategy, signal };
    const leg = atm[signal.side.toLowerCase()];
    const now = Date.now();
    const order = momentumOrder(leg, now);
    if (!order) return { strategy, signal, entryBlocked: 'Awaiting a fresh two-sided Groww quote within the spread limit' };
    const stamp = new Date(now).toISOString();
    const [opened] = await sql`INSERT INTO mayavi_stocks_momentum_paper
      (username, symbol, trade_day, strategy, contract_key, expiry, strike, side, entry, stop, target, opened_at, call_score, put_score, entry_reason, lot_size)
      VALUES (${username}, ${symbol}, ${today}, ${strategy}, ${leg.key}, ${expiry}, ${atm.strike}, ${signal.side},
        ${order.entry}, ${order.stop}, ${order.target}, ${stamp}, ${scores?.ce??null}, ${scores?.pe??null}, ${signal.reason||null}, ${lotSize??null})
      ON CONFLICT DO NOTHING
      RETURNING status, contract_key, expiry::text, strike, side, entry, stop, target, opened_at`;
    return { strategy, signal, position: opened };
  }));
}
