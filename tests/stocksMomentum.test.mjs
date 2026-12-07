import test from 'node:test';
import assert from 'node:assert/strict';
import { momentumOrder, momentumSignals } from '../lib/stocksMomentum.mjs';
import { momentumReport, trackMomentum } from '../lib/stocksMomentumLedger.mjs';

const step = 300_000;
const sessionTime = Date.parse('2026-12-04T09:15:00+05:30');
function candles(time, closes, spread = 0.5) {
  return closes.map((close, i) => [
    new Date(time + i * step).toISOString(), close - 0.1, close + spread, close - spread, close
  ]);
}

test('early alert applies before the breakout and waits for consecutive fresh candles', () => {
  const session = candles(sessionTime, [96, 97, 98, 99, 100, 101, 101, 101.4, 101.5, 101.7, 101.8, 102], 0.15);
  session[6][2] = 102.2;
  session[2][3] = 96;
  const scan = (spot, eligible = true, bars = session) =>
    momentumSignals({ history: [], session: bars, spot, eligible }).EARLY;
  assert.equal(scan(101.91).side, 'CE');
  assert.equal(scan(102.2).side, undefined);
  assert.equal(scan(101.91, false).side, undefined);
  assert.equal(scan(101.91, true, session.filter((_, i) => i !== 7)).side, undefined);
});

test('opening momentum can identify either side after five completed candles', () => {
  const session = candles(sessionTime, [99, 100, 100.15, 100.25, 100.24], 0.15);
  session[4][1] = 100.1;
  session[4][2] = 100.38;
  const scan = (bars, spot, eligible = true) =>
    momentumSignals({ history: [], session: bars, spot, eligible }).EARLY;
  assert.equal(scan(session, 100.39).side, 'CE');
  assert.equal(scan(session, 100.39).invalidation, session[4][3]);
  const rejected = [...session.slice(0, 4), [...session[4]]];
  rejected[4][2] = 100.41;
  assert.match(scan(rejected, 100.39).reason, /returned inside/);
  assert.equal(scan(session, 100.40).side, undefined);
  assert.equal(scan(session.slice(0, 4), 100.39).side, undefined);
  assert.equal(scan(session, 100.39, false).side, undefined);
  const bearish = session.map(([time, open, high, low, close]) =>
    [time, 200 - open, 200 - low, 200 - high, 200 - close]);
  assert.equal(scan(bearish, 99.61).side, 'PE');
  assert.equal(scan(bearish, 99.61).invalidation, bearish[4][2]);
  bearish[4][3] = 99.59;
  assert.match(scan(bearish, 99.61).reason, /returned inside/);
  const interrupted = [...session.slice(0, 4), [...session[4]]];
  interrupted[4][0] = new Date(sessionTime + 5 * step).toISOString();
  assert.equal(scan(interrupted, 100.39).side, undefined);
});

test('predictive model trains on prior sessions and refuses insufficient training data', () => {
  const history = Array.from({ length: 6 }, (_, day) => candles(
    sessionTime - (6 - day) * 86_400_000,
    Array.from({ length: 60 }, (_, i) => 100 + (day % 2 ? 1 : -1) * i)
  )).flat();
  const session = candles(sessionTime, Array.from({ length: 12 }, (_, i) => 100 + i));
  const scan = bars => momentumSignals({ history: bars, session, spot: 111, eligible: true }).PREDICTIVE;
  assert.equal(scan(history).side, 'CE');
  const opening = momentumSignals({ history, session: session.slice(0, 2), spot: 101, eligible: true });
  assert.equal(opening.PREDICTIVE.modelVersion, 'PREDICTIVE_V2');
  assert.ok(opening.PREDICTIVE.trainingSamples >= 100);
  assert.equal(opening.EARLY.side, undefined);
  assert.equal(scan(history).trainingSamples, 331);
  assert.deepEqual(scan([...history, ...session]), scan(history));
  assert.equal(scan([]).side, undefined);
});

const quote = now => ({ key: 'NIFTY-CE', bid: 99, ask: 100, quoteLtp: 100, quoteTime: now });

test('paper entry uses the ask and rejects stale or wide quotes', () => {
  const now = Date.now();
  assert.deepEqual(momentumOrder(quote(now), now), { entry: 100, stop: 88, target: 118 });
  assert.equal(momentumOrder(quote(now - 120_000), now), null);
  assert.equal(momentumOrder({ ...quote(now), bid: 95 }, now), null);
});

test('paper exits use the bid and an unobserved trade stays outside scored results', async () => {
  const statuses = [];
  const existing = ['EARLY', 'PREDICTIVE'].map((strategy, i) => ({
    strategy, status: 'OPEN', contract_key: 'NIFTY-CE', stop: 88, target: 118,
    opened_at: new Date(Date.now() - (i ? 21 : 2) * 60_000).toISOString(),
  }));
  const sql = async (parts, ...args) => {
    const query = parts.join('?');
    if (query.startsWith('SELECT strategy, contract_key')) return existing;
    if (query.startsWith('UPDATE') && query.includes('RETURNING status')) {
      statuses.push(args.slice(0, 2));
      return [{ status: args[0] }];
    }
    if (query.startsWith('UPDATE') && query.includes('SET observed_high=')) return [];
    if (query.startsWith('SELECT strategy, count')) return [{ strategy: 'EARLY', trades: 1, scored: 1, targets: 1 }];
    assert.fail('Unexpected paper query');
  };
  const closed = await trackMomentum(sql, {
    username: 'test', symbol: 'NIFTY', today: '2026-12-04',
    signals: { EARLY: {}, PREDICTIVE: {} }, canEnter: false,
    getQuote: async () => ({ ...quote(Date.now()), bid: 119, ask: 120 }),
  });
  assert.deepEqual(statuses, [['TARGET', 119], ['UNOBSERVED', null]]);
  assert.deepEqual(closed.map(row => row.position.status), ['TARGET', 'UNOBSERVED']);
  assert.equal((await momentumReport(sql, 'test', 'NIFTY', '2026-12-04'))[1].scored, 0);
});
