const FIVE_MINUTES = 300_000;
export const momentumStrategies = ['EARLY', 'PREDICTIVE'];
const mean = values => values.reduce((total, value) => total + value, 0) / values.length;
const clamp = value => Math.max(-3, Math.min(3, value));
const sigmoid = value => 1 / (1 + Math.exp(-value));

function features(rows, windowSize = 12) {
  if (rows.length !== windowSize || rows.some((row, i) =>
    i && Date.parse(row[0]) - Date.parse(rows[i - 1][0]) !== FIVE_MINUTES)) return null;

  const scale = mean(rows.slice(1).map((row, i) => Math.max(
    row[2] - row[3], Math.abs(row[2] - rows[i][4]), Math.abs(row[3] - rows[i][4])
  )));
  if (!(scale > 0)) return null;
  const last = rows.at(-1);
  const range = rows.slice(-7, -1);
  const high = Math.max(...range.map(row => row[2]));
  const low = Math.min(...range.map(row => row[3]));
  return {
    high, low, scale, last,
    compression: mean(range.slice(-3).map(row => row[2] - row[3])) / scale,
    vector: [
      (last[4] - rows.at(-4)[4]) / scale,
      (last[4] - mean(rows.map(row => row[4]))) / scale,
      (last[4] - last[1]) / scale,
      (last[4] - (high + low) / 2) / scale,
    ].map(clamp)
  };
}

function earlyMomentum(current, spot) {
  const { high, low, scale, compression, vector, last } = current;
  const near = 0.45 * scale;
  if (compression > 0.85) return { reason: 'Awaiting a tighter range' };
  if (spot < high && spot >= high - near && vector[0] > 0.35 && vector[2] > 0) {
    if (last[2] > high) return { reason: 'Recent high crossed and spot returned inside the range' };
    if (spot < last[3]) return { reason: 'Spot fell below the bullish setup candle low' };
    return { side: 'CE', breakout: high, invalidation: last[3], reason: 'Bullish pressure just below the recent high' };
  }
  if (spot > low && spot <= low + near && vector[0] < -0.35 && vector[2] < 0) {
    if (last[3] < low) return { reason: 'Recent low crossed and spot returned inside the range' };
    if (spot > last[2]) return { reason: 'Spot rose above the bearish setup candle high' };
    return { side: 'PE', breakout: low, invalidation: last[2], reason: 'Bearish pressure just above the recent low' };
  }
  return { reason: 'Awaiting directional pressure inside the range' };
}

// Cross-session windows use only the previous trading session and today's completed candles.
const sessionDay = row => new Date(Date.parse(row[0])+19800000).toISOString().slice(0,10);
function predictiveFeatures(rows) {
  if(rows.length!==12)return null;
  let boundaries=0;
  const adjusted=rows.map(row=>[...row]);
  let offset=0;
  for(let i=1;i<rows.length;i++){
    const delta=Date.parse(rows[i][0])-Date.parse(rows[i-1][0]);
    if(delta!==FIVE_MINUTES){
      if(delta<=FIVE_MINUTES||sessionDay(rows[i])===sessionDay(rows[i-1])||++boundaries>1)return null;
      offset=adjusted[i-1][4]-rows[i][1];
    }
    for(let j=1;j<=4;j++)adjusted[i][j]=rows[i][j]+offset;
    adjusted[i][0]=new Date(Date.parse(adjusted[i-1][0])+FIVE_MINUTES).toISOString();
  }
  return features(adjusted);
}
function predict(history, current) {
  const examples = [];
  for (let i = 11; i + 3 < history.length; i++) {
    const window = predictiveFeatures(history.slice(i - 11, i + 1));
    const end = history[i + 3];
    if (!window || Date.parse(end[0]) - Date.parse(history[i][0]) !== 3 * FIVE_MINUTES) continue;
    const move = (end[4] - history[i][4]) / window.scale;
    if (!Number.isFinite(move)) continue;
    examples.push({ x: [1, ...window.vector], y: move > 0 ? 1 : 0 });
  }

  const up = examples.filter(example => example.y).length;
  if (examples.length < 100 || up < 20 || examples.length - up < 20) {
    return { trainingSamples: examples.length, reason: 'Insufficient historical examples for training' };
  }

  // L2-regularized logistic regression, fitted only on earlier sessions.
  const weights = [0, 0, 0, 0, 0];
  const probability = x => sigmoid(weights.reduce((sum, weight, i) => sum + weight * x[i], 0));
  for (let epoch = 0; epoch < 70; epoch++) {
    const gradient = weights.map(() => 0);
    for (const { x, y } of examples) {
      const error = probability(x) - y;
      x.forEach((value, i) => { gradient[i] += error * value; });
    }
    weights.forEach((weight, i) => {
      weights[i] -= 0.25 * (gradient[i] / examples.length + (i ? 0.04 * weight : 0));
    });
  }
  const score = probability([1, ...current.vector]);
  const signal = { trainingSamples: examples.length, upScore: Math.round(score * 100) };
  if (score >= 0.62) return { ...signal, side: 'CE', reason: '15-minute upward model score ' + signal.upScore + '%' };
  if (score <= 0.38) return { ...signal, side: 'PE', reason: '15-minute downward model score ' + (100 - signal.upScore) + '%' };
  return { ...signal, reason: 'Model score is inside the no-entry band' };
}

export function earlyEntryWatch({ session, spot, eligible }) {
  if (!eligible || !Number.isFinite(spot)) return { reason: 'Awaiting fresh Groww candles and aligned spot' };
  // Use an opening window until the full intraday range is available.
  const windowSize = Math.min(12, Math.max(5, session.length));
  const current = features(session.slice(-windowSize), windowSize);
  return current
    ? earlyMomentum(current, spot)
    : { reason: 'Need at least five consecutive completed five-minute candles' };
}

export function momentumSignals({ history, session, spot, eligible }) {
  const early = earlyEntryWatch({ session, spot, eligible });
  if (!eligible) return { EARLY: early, PREDICTIVE: { reason: early.reason } };
  if(session.length<2)return {EARLY:early,PREDICTIVE:{reason:'Need two completed current-session candles',modelVersion:'PREDICTIVE_V2'}};
  const sessionStart=Date.parse(session[0][0]);
  const prior=history.filter(row=>Date.parse(row[0])<sessionStart).sort((a,b)=>Date.parse(a[0])-Date.parse(b[0]));
  const previousDay=prior.length?sessionDay(prior.at(-1)):null;
  const window=[...prior.filter(row=>sessionDay(row)===previousDay),...session].slice(-12);
  const input=predictiveFeatures(window);
  const prediction=input?predict(prior,input):{reason:'Need complete previous/current session candle window'};
  return {EARLY:early,PREDICTIVE:{...prediction,modelVersion:'PREDICTIVE_V2'}};
}

export function validMomentumQuote(leg, now) {
  return Boolean(leg?.key && leg.bid > 0 && leg.ask >= leg.bid && leg.quoteLtp > 0 &&
    Number.isFinite(leg.quoteTime) && now - leg.quoteTime >= -10_000 && now - leg.quoteTime < 120_000);
}

export function momentumOrder(leg, now) {
  if (!validMomentumQuote(leg, now) || (leg.ask - leg.bid) / leg.ask > 0.04) return null;
  const risk = Math.max(0.10, Math.ceil(leg.ask * 0.12 * 20) / 20);
  const stop = Math.round((leg.ask - risk) * 20) / 20;
  const target = Math.ceil((leg.ask + 1.5 * risk - 1e-8) * 20) / 20;
  if (!(stop > 0 && leg.bid > stop && target > leg.ask)) return null;
  return { entry: leg.ask, stop, target };
}
