// Display only. This module never creates a signal, position or order.
const positive = value => Number.isFinite(value) && value > 0;
const tick = price => Math.round(price * 20) / 20;

export function optionCardPlan(data, side, clock, usable, ready = false) {
  const atm = data?.atmQuote;
  const leg = atm?.[side];
  const code = side.toUpperCase();
  const age = clock - leg?.quoteTime;
  const snapshotAge = clock - Date.parse(data?.asOf);
  const ist = new Date(clock + 19800000);
  const minute = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  if (!usable || !data?.inHours || !data.candleFresh || !data.dataCheck?.indexAligned ||
      !leg?.key || !positive(atm.strike) || !data.expiry || !Number.isFinite(leg.quoteTime) ||
      !(age >= -10000 && age < 120000 && snapshotAge >= -10000 && snapshotAge <= 90000) ||
      minute < 555 || minute >= 910 || data.expiry < ist.toISOString().slice(0,10)) return null;

  const signal = data.signal;
  const confirmed = ready && signal?.side === code && signal.key === leg.key && signal.strike === atm.strike;
  const ask = positive(leg.bid) && leg.ask >= leg.bid && (leg.ask-leg.bid)/leg.ask <= 0.02;
  const reference = ask ? leg.ask : leg.quoteLtp;
  const conditional = data.conditionalPlan;
  const watch = conditional?.side === code && conditional.strike === atm.strike &&
    conditional.expiry === data.expiry ? conditional : null;
  const technical = watch?.expectedPlan;
  let entry = confirmed ? signal.entry : reference;
  if (!positive(entry)) return null;
  let target1 = null, target2 = null, stop = null;
  let basis = ask ? 'Ask' : 'Last trade';
  if (confirmed) {
    ({target1, target: target2, stop} = signal);
    basis = 'Confirmed paper setup';
  } else if (ask && watch?.referencePrice === entry && positive(watch.target1)) {
    ({target1, target2, stop} = watch);
    basis = 'Conditional levels';
  } else if (ask && technical?.entry === entry && positive(technical.target1)) {
    ({target1, target2, stop} = technical);
    basis = technical.source === 'PREMIUM_RESISTANCE' ? 'Resistance' : 'ATR estimate';
  } else {
    // First-order change in option premium for a one / two ATR index move.
    const delta = Math.abs(leg.delta);
    const atr = data.metrics?.atr;
    if (positive(atr) && delta > 0 && delta <= 1 && atr * delta >= 0.10) {
      const step = atr * delta;
      target1 = tick(entry + step);
      target2 = tick(entry + 2 * step);
      stop = tick(entry - step);
      basis += ' · ATR × |delta|';
    }
  }
  if (!positive(target1) || target1 <= entry) target1 = null;
  if (!target1 || !positive(target2) || target2 <= target1) target2 = null;
  if (!positive(stop) || stop >= entry) stop = null;
  const lot = Number.isSafeInteger(leg.lotSize) && leg.lotSize > 0 ? leg.lotSize : null;
  const gross = price => price && lot ? Math.round((price-entry)*lot*100)/100 : null;
  const early = data.earlyWatch;
  const scores = data.weighted?.scores;
  const score = scores?.[side];
  const opposite = scores?.[side === 'ce' ? 'pe' : 'ce'];
  // A lower score can flag a forming setup only with a clear directional lead.
  const forming = score < 75;
  const leading = Number.isFinite(score) && Number.isFinite(opposite) &&
    score >= 50 && (forming ? score - opposite >= 10 : score > opposite);
  const favorable = !confirmed && signal?.side === 'WAIT' && ask && target1 && stop &&
    leading &&
    data.expiry > ist.toISOString().slice(0,10) && early?.side === code && early.strike === atm.strike &&
    positive(early.breakout) && positive(early.invalidation) && positive(data.spot) &&
    (side==='ce' ? early.invalidation < data.spot && data.spot < early.breakout
                 : early.breakout < data.spot && data.spot < early.invalidation);
  return {entry, target1, target2, stop, basis, lot, gross1:gross(target1), gross2:gross(target2),
    confirmed, early:favorable ? {...early, forming, score, lead:score-opposite} : null};
}
