'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const M = require(path.join(__dirname, '..', '..', 'frontend', 'js', 'market.js'));
const C = (o, h, l, c, v = 100) => ({ t: 'x', o, h, l, c, v });

test('csv parsing accepts a header and rejects impossible candles', () => {
  const r = M.parseCandles('time,open,high,low,close,volume\n1,10,12,9,11,500\n2,11,10,9,10,5\n3,abc,1,1,1\n4,5,6,4,5');
  assert.equal(r.candles.length, 2);
  assert.equal(r.errors.length, 2);
  assert.equal(r.candles[1].v, null);
});

test('ema of a constant series is that constant; rsi of a rising series is 100', () => {
  assert.equal(M.ema(Array(30).fill(5), 20)[29], 5);
  assert.equal(M.ema(Array(30).fill(5), 20)[18], null);
  const up = Array.from({ length: 30 }, (_, i) => 100 + i);
  assert.equal(M.rsi(up, 14)[29], 100);
  const down = Array.from({ length: 30 }, (_, i) => 100 - i);
  assert.equal(M.rsi(down, 14)[29], 0);
});

test('atr of identical ranges equals the range', () => {
  const cs = Array.from({ length: 20 }, () => C(10, 11, 9, 10));
  assert.ok(Math.abs(M.atr(cs, 14)[19] - 2) < 1e-9);
});

test('vwap uses volume and is null without volume', () => {
  assert.ok(Math.abs(M.vwap([C(10, 12, 8, 10, 1), C(20, 22, 18, 20, 3)]) - 17.5) < 1e-9);
  assert.equal(M.vwap([C(1, 2, 1, 1, null)]), null);
});

test('candle patterns are recognised', () => {
  const base = [C(10, 10.5, 9.5, 10), C(10, 10.5, 9.5, 10)];
  const doji = M.patterns(base.concat([C(10, 11, 9, 10.05)]), 5).map((p) => p.name);
  assert.ok(doji.includes('Doji'));
  const hammer = M.patterns(base.concat([C(10, 10.1, 8, 10.2)]), 5).map((p) => p.name);
  assert.ok(hammer.includes('Hammer'));
  const star = M.patterns(base.concat([C(10, 12, 9.9, 10.2)]), 5).map((p) => p.name);
  assert.ok(star.includes('Shooting star'));
  const eng = M.patterns([C(10, 10, 10, 10), C(11, 11.2, 10, 10.2), C(10, 12, 9.9, 11.8)], 5).map((p) => p.name);
  assert.ok(eng.includes('Bullish engulfing'));
});

test('structure sees an uptrend as HH and HL', () => {
  const cs = []; const wave = [0, 2, 4, 2, 1, 3, 6, 4, 2.5, 5, 8, 6, 4.2, 7, 10, 8, 6.5, 9, 12, 10, 8.7, 11, 14, 12];
  wave.forEach((w) => cs.push(C(100 + w, 101 + w, 99 + w, 100 + w)));
  const s = M.structure(cs);
  assert.equal(s.trend, 'uptrend');
  assert.ok(s.labels.every((l) => l === 'HH' || l === 'HL'));
});

test('resample combines candles correctly and multi-timeframe is honest about limits', () => {
  const r = M.resample([C(1, 5, 1, 2, 10), C(2, 6, 2, 3, 20), C(3, 4, 0.5, 4, 30)], 3)[0];
  assert.deepEqual([r.o, r.h, r.l, r.c, r.v], [1, 6, 0.5, 4, 60]);
  const mtf = M.multiTimeframe(M.syntheticCandles(120, 3), 60);
  assert.equal(mtf[0].status, 'unavailable');
  assert.equal(mtf[4].status, 'insufficient');
});

test('paper trading: target, stop, both-in-one-candle and open outcomes', () => {
  const flat = Array.from({ length: 30 }, () => C(100, 101, 99, 100));
  const run = (tail) => M.paperTrade(flat.concat(tail), { side: 'long', entryIndex: 29, qty: 2, stopAtr: 1, targetAtr: 2, feePct: 0 });
  const win = run([C(100, 110, 100, 108)]);
  assert.equal(win.outcome, 'Take profit hit'); assert.ok(win.pnl > 0);
  const loss = run([C(100, 100, 90, 92)]);
  assert.equal(loss.outcome, 'Stop loss hit'); assert.ok(loss.pnl < 0);
  const both = run([C(100, 120, 80, 100)]);
  assert.equal(both.outcome, 'Stop loss hit');
  const open = run([C(100, 100.5, 99.5, 100)]);
  assert.match(open.outcome, /open/);
  assert.ok(Math.abs(win.rewardToRisk - 2) < 1e-9);
  assert.ok(M.paperTrade(flat, { entryIndex: 29, qty: 1 }).error);
  assert.ok(M.paperTrade(flat.concat([C(1, 2, 1, 1)]), { entryIndex: 29, qty: -1 }).error);
});

test('fees reduce paper profit', () => {
  const flat = Array.from({ length: 30 }, () => C(100, 101, 99, 100)).concat([C(100, 110, 100, 108)]);
  const a = M.paperTrade(flat, { entryIndex: 29, qty: 1, stopAtr: 1, targetAtr: 2, feePct: 0 });
  const b = M.paperTrade(flat, { entryIndex: 29, qty: 1, stopAtr: 1, targetAtr: 2, feePct: 0.1 });
  assert.ok(b.pnl < a.pnl && b.fees > 0);
});

test('report never claims verified data and rates synthetic data as insufficient', () => {
  const r = M.report(M.syntheticCandles(300, 11), { pair: 'TEST/USD', source: 'synthetic', baseMinutes: 5 });
  assert.equal(r.verified, false);
  assert.match(r.dataStatus, /DATA UNAVAILABLE/);
  assert.equal(r.confidence.level, 'Insufficient data');
  assert.match(r.confidence.meaning, /not the chance/);
  assert.equal(M.report(M.syntheticCandles(10, 1), {}).error.includes('30'), true);
  assert.ok(r.scenarios.bullish.invalid && r.scenarios.bearish.invalid && r.scenarios.neutral.invalid);
  assert.ok(r.indicators.ema200 !== null);
});

test('report on pasted data is at most moderate-or-strong evidence and still unverified', () => {
  const r = M.report(M.syntheticCandles(300, 5), { source: 'pasted', baseMinutes: 5 });
  assert.equal(r.verified, false);
  assert.ok(['Strong evidence', 'Moderate evidence', 'Weak evidence', 'Insufficient data'].includes(r.confidence.level));
});

test('synthetic data is deterministic', () => {
  assert.deepEqual(M.syntheticCandles(50, 9), M.syntheticCandles(50, 9));
});

test('the module never mentions order placement or leverage APIs', () => {
  const src = require('node:fs').readFileSync(path.join(__dirname, '..', '..', 'frontend', 'js', 'market.js'), 'utf8');
  assert.ok(!/fetch\(|XMLHttpRequest|WebSocket|apiKey|secret/i.test(src));
});

test('breakout held, fakeout and too-recent breakout are told apart', () => {
  const flat = (n) => Array.from({ length: n }, () => C(99, 99.5, 98.5, 99));
  const lv = [{ level: 100 }];
  const held = M.breakouts(flat(5).concat([C(99, 101, 99, 101), C(101, 102, 100.5, 101.5), C(101.5, 102, 101, 101.8), C(101.8, 102.5, 101.2, 102)]), lv, 6);
  assert.ok(held.some((x) => /held/.test(x.kind)));
  const fake = M.breakouts(flat(5).concat([C(99, 101, 99, 101), C(101, 101.2, 98, 98.5), C(98.5, 99, 98, 98.8), C(98.8, 99, 98, 98.6)]), lv, 6);
  assert.ok(fake.some((x) => /Fakeout \(up\)/.test(x.kind)));
  const fresh = M.breakouts(flat(5).concat([C(99, 101, 99, 101)]), lv, 6);
  assert.ok(fresh.some((x) => /Possible breakout/.test(x.kind)));
  const down = M.breakouts(flat(5).concat([C(99, 99, 97, 97.5), C(97.5, 98, 97, 97.2), C(97.2, 97.8, 96.5, 97), C(97, 97.5, 96, 96.5)]).map((c) => c), [{ level: 98 }], 6);
  assert.ok(down.some((x) => /down/.test(x.kind)));
});

test('volatility compares the latest ATR with the typical level', () => {
  const calm = Array.from({ length: 40 }, () => C(100, 100.5, 99.5, 100));
  const wild = calm.concat(Array.from({ length: 12 }, () => C(100, 104, 96, 100)));
  assert.equal(M.volatility(calm).level, 'about normal');
  assert.equal(M.volatility(wild).level, 'higher than usual');
});

test('report includes breakouts, volatility and an honest liquidation explanation', () => {
  const r = M.report(M.syntheticCandles(300, 4), { source: 'synthetic', baseMinutes: 5 });
  assert.ok(Array.isArray(r.breakouts));
  assert.ok(r.volatility && r.volatility.atrPercent > 0);
  assert.ok(r.risks.some((x) => /liquidat/i.test(x) && /does not model/.test(x)));
});
