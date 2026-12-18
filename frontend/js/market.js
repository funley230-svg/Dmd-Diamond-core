/* MDIMER Market Lab: educational candle, indicator and paper-trading analysis.
   Rules this file follows:
   - No live data. It analyses candles the user pastes, or a clearly labelled SYNTHETIC sample. It never shows a made-up price as a market price.
   - No orders, no accounts, no leverage, no futures. Paper trading only, on past candles.
   - Everything is a readable rule, not a prediction. Confidence measures the quality of the evidence, not the chance of profit. */
(function (root) {
  'use strict';
  var DMD = root.DMD = root.DMD || {};
  var MAX_ROWS = 3000;

  /* ---------------- input ---------------- */
  function parseCandles(text) {
    var rows = String(text || '').split(/\r?\n/), out = [], errors = [], i, line, p, o, h, l, c, v;
    for (i = 0; i < rows.length; i++) {
      line = rows[i].trim();
      if (!line) continue;
      p = line.split(/[,;\t]/).map(function (x) { return x.trim(); });
      if (i === 0 && isNaN(Number(p[1]))) continue; /* header row */
      if (p.length < 5) { errors.push('Line ' + (i + 1) + ': need time,open,high,low,close[,volume].'); continue; }
      o = Number(p[1]); h = Number(p[2]); l = Number(p[3]); c = Number(p[4]); v = p.length > 5 && p[5] !== '' ? Number(p[5]) : null;
      if (![o, h, l, c].every(isFinite) || o <= 0 || h <= 0 || l <= 0 || c <= 0 || (v !== null && (!isFinite(v) || v < 0))) { errors.push('Line ' + (i + 1) + ': numbers must be positive.'); continue; }
      if (h < Math.max(o, c) || l > Math.min(o, c) || h < l) { errors.push('Line ' + (i + 1) + ': high and low must contain open and close.'); continue; }
      out.push({ t: p[0], o: o, h: h, l: l, c: c, v: v });
    }
    if (out.length > MAX_ROWS) errors.push('Only the last ' + MAX_ROWS + ' candles are used.'), out = out.slice(-MAX_ROWS);
    return { candles: out, errors: errors.slice(0, 5) };
  }

  /* Deterministic random walk. It is SYNTHETIC: it has no relation to any real market. */
  function syntheticCandles(n, seed) {
    var s = (seed || 7) >>> 0, price = 100, out = [], i, o, c, h, l, v, r;
    function rnd() { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }
    for (i = 0; i < n; i++) {
      r = (rnd() - 0.5) * 2 + Math.sin(i / 40) * 0.25;
      o = price; c = Math.max(1, o * (1 + r / 100));
      h = Math.max(o, c) * (1 + rnd() * 0.004); l = Math.min(o, c) * (1 - rnd() * 0.004);
      v = Math.round(1000 + rnd() * 900 + Math.abs(r) * 600);
      out.push({ t: 'S' + (i + 1), o: round(o), h: round(h), l: round(l), c: round(c), v: v }); price = c;
    }
    return out;
  }
  function round(x) { return Math.round(x * 10000) / 10000; }

  /* ---------------- indicators ---------------- */
  function ema(values, period) {
    var k = 2 / (period + 1), out = [], prev = null, i, sum = 0;
    for (i = 0; i < values.length; i++) {
      if (i < period - 1) { sum += values[i]; out.push(null); continue; }
      if (i === period - 1) { sum += values[i]; prev = sum / period; out.push(prev); continue; }
      prev = values[i] * k + prev * (1 - k); out.push(prev);
    }
    return out;
  }
  function rsi(closes, period) {
    period = period || 14; var out = [], g = 0, ls = 0, i, d, ag, al;
    for (i = 0; i < closes.length; i++) {
      if (i === 0) { out.push(null); continue; }
      d = closes[i] - closes[i - 1];
      if (i <= period) { g += Math.max(d, 0); ls += Math.max(-d, 0); if (i < period) { out.push(null); continue; } ag = g / period; al = ls / period; }
      else { ag = (ag * (period - 1) + Math.max(d, 0)) / period; al = (al * (period - 1) + Math.max(-d, 0)) / period; }
      out.push(al === 0 ? 100 : 100 - 100 / (1 + ag / al));
    }
    return out;
  }
  function macd(closes) {
    var e12 = ema(closes, 12), e26 = ema(closes, 26), line = [], i, valid = [], sig;
    for (i = 0; i < closes.length; i++) line.push(e12[i] !== null && e26[i] !== null ? e12[i] - e26[i] : null);
    for (i = 0; i < line.length; i++) if (line[i] !== null) valid.push(line[i]);
    sig = ema(valid, 9);
    var signal = [], hist = [], j = 0;
    for (i = 0; i < line.length; i++) {
      if (line[i] === null) { signal.push(null); hist.push(null); continue; }
      signal.push(sig[j]); hist.push(sig[j] === null ? null : line[i] - sig[j]); j++;
    }
    return { line: line, signal: signal, hist: hist };
  }
  function atr(candles, period) {
    period = period || 14; var tr = [], out = [], i, prev, a = 0;
    for (i = 0; i < candles.length; i++) {
      tr.push(i === 0 ? candles[i].h - candles[i].l : Math.max(candles[i].h - candles[i].l, Math.abs(candles[i].h - candles[i - 1].c), Math.abs(candles[i].l - candles[i - 1].c)));
      if (i < period - 1) out.push(null);
      else if (i === period - 1) { for (var k = 0; k < period; k++) a += tr[k]; prev = a / period; out.push(prev); }
      else { prev = (prev * (period - 1) + tr[i]) / period; out.push(prev); }
    }
    return out;
  }
  function vwap(candles) {
    var pv = 0, vv = 0, i, tp;
    for (i = 0; i < candles.length; i++) { if (candles[i].v === null) return null; tp = (candles[i].h + candles[i].l + candles[i].c) / 3; pv += tp * candles[i].v; vv += candles[i].v; }
    return vv > 0 ? pv / vv : null;
  }
  function last(a) { for (var i = a.length - 1; i >= 0; i--) if (a[i] !== null) return a[i]; return null; }

  /* ---------------- candles ---------------- */
  function patterns(candles, lookback) {
    var found = [], start = Math.max(2, candles.length - (lookback || 30)), i, c, p, q, body, range, up, lo, pb, bullish, bearish;
    for (i = start; i < candles.length; i++) {
      c = candles[i]; p = candles[i - 1]; q = candles[i - 2];
      range = c.h - c.l; if (range <= 0) continue;
      body = Math.abs(c.c - c.o); up = c.h - Math.max(c.o, c.c); lo = Math.min(c.o, c.c) - c.l;
      bullish = c.c > c.o; bearish = c.c < c.o;
      if (body / range < 0.1) found.push({ i: i, name: 'Doji', note: 'Open and close almost equal: buyers and sellers balanced for now. It signals indecision, not a direction.' });
      if (lo >= 2 * body && up <= body * 0.6 && body > 0 && (Math.min(c.o, c.c) - c.l) / range > 0.6) found.push({ i: i, name: 'Hammer', note: 'Long lower wick: price was pushed down and bought back. After a fall it may hint at buyers stepping in. Needs confirmation.' });
      if (up >= 2 * body && lo <= body * 0.6 && body > 0 && (c.h - Math.max(c.o, c.c)) / range > 0.6) found.push({ i: i, name: 'Shooting star', note: 'Long upper wick: price was pushed up and sold back. After a rise it may hint at sellers. Needs confirmation.' });
      if ((up / range >= 0.66 || lo / range >= 0.66) && body / range < 0.25 && body / range >= 0.1) found.push({ i: i, name: 'Pin bar', note: 'One very long wick shows a price level that was rejected. A single candle proves little.' });
      if (bullish && p.c < p.o && c.o <= p.c && c.c >= p.o && body > Math.abs(p.c - p.o)) found.push({ i: i, name: 'Bullish engulfing', note: 'A green candle covers the previous red body. Buyers overpowered sellers for one candle.' });
      if (bearish && p.c > p.o && c.o >= p.c && c.c <= p.o && body > Math.abs(p.c - p.o)) found.push({ i: i, name: 'Bearish engulfing', note: 'A red candle covers the previous green body. Sellers overpowered buyers for one candle.' });
      pb = Math.abs(p.c - p.o);
      if (q.c < q.o && Math.abs(q.c - q.o) > 0 && pb < Math.abs(q.c - q.o) * 0.35 && bullish && c.c > (q.o + q.c) / 2) found.push({ i: i, name: 'Morning star', note: 'Fall, pause, then a strong green candle. A classic idea of a possible low, with no guarantee.' });
      if (q.c > q.o && Math.abs(q.c - q.o) > 0 && pb < Math.abs(q.c - q.o) * 0.35 && bearish && c.c < (q.o + q.c) / 2) found.push({ i: i, name: 'Evening star', note: 'Rise, pause, then a strong red candle. A classic idea of a possible high, with no guarantee.' });
    }
    return found;
  }

  /* ---------------- structure, support and resistance ---------------- */
  function pivots(candles, k) {
    k = k || 3; var hi = [], lo = [], i, j, isH, isL;
    for (i = k; i < candles.length - k; i++) {
      isH = true; isL = true;
      for (j = 1; j <= k; j++) {
        if (candles[i].h <= candles[i - j].h || candles[i].h <= candles[i + j].h) isH = false;
        if (candles[i].l >= candles[i - j].l || candles[i].l >= candles[i + j].l) isL = false;
      }
      if (isH) hi.push({ i: i, p: candles[i].h });
      if (isL) lo.push({ i: i, p: candles[i].l });
    }
    return { highs: hi, lows: lo };
  }
  function structure(candles) {
    var pv = pivots(candles, 3), H = pv.highs.slice(-3), L = pv.lows.slice(-3), labels = [], trend = 'range', events = [];
    function lab(arr, hi) { var r = []; for (var i = 1; i < arr.length; i++) r.push(hi ? (arr[i].p > arr[i - 1].p ? 'HH' : 'LH') : (arr[i].p > arr[i - 1].p ? 'HL' : 'LL')); return r; }
    var hl = lab(H, true), ll = lab(L, false); labels = hl.concat(ll);
    var upN = hl.concat(ll).filter(function (x) { return x === 'HH' || x === 'HL'; }).length, dnN = labels.length - upN;
    if (labels.length >= 3) trend = upN >= labels.length - 0 && dnN === 0 ? 'uptrend' : dnN === labels.length ? 'downtrend' : 'range';
    var lastClose = candles[candles.length - 1].c, lh = H[H.length - 1], ll1 = L[L.length - 1];
    if (trend === 'uptrend' && lh && lastClose > lh.p) events.push('BOS: close above the last swing high (' + lh.p.toFixed(2) + ') continues the uptrend.');
    if (trend === 'uptrend' && ll1 && lastClose < ll1.p) events.push('CHOCH: close below the last swing low (' + ll1.p.toFixed(2) + ') warns the uptrend may be changing.');
    if (trend === 'downtrend' && ll1 && lastClose < ll1.p) events.push('BOS: close below the last swing low (' + ll1.p.toFixed(2) + ') continues the downtrend.');
    if (trend === 'downtrend' && lh && lastClose > lh.p) events.push('CHOCH: close above the last swing high (' + lh.p.toFixed(2) + ') warns the downtrend may be changing.');
    return { trend: trend, labels: labels, events: events, pivots: pv };
  }
  function zones(candles, atrNow) {
    var pv = pivots(candles, 3), tol = (atrNow || candles[candles.length - 1].c * 0.005) * 0.5, price = candles[candles.length - 1].c;
    function cluster(list) {
      var sorted = list.slice().sort(function (a, b) { return a.p - b.p; }), out = [], cur = null;
      sorted.forEach(function (x) { if (cur && x.p - cur.max <= tol) { cur.max = x.p; cur.sum += x.p; cur.n++; } else { cur = { min: x.p, max: x.p, sum: x.p, n: 1 }; out.push(cur); } });
      return out.map(function (z) { return { level: z.sum / z.n, touches: z.n, confirmed: z.n >= 3 }; });
    }
    var all = cluster(pv.highs.concat(pv.lows));
    return {
      all: all,
      support: all.filter(function (z) { return z.level < price; }).sort(function (a, b) { return b.level - a.level; }).slice(0, 3),
      resistance: all.filter(function (z) { return z.level > price; }).sort(function (a, b) { return a.level - b.level; }).slice(0, 3)
    };
  }

  /* ---------------- breakouts, fakeouts, volatility ---------------- */
  function breakouts(candles, levels, lookback) {
    var n = candles.length, start = Math.max(1, n - (lookback || 12)), out = [], i, j, L, lv, up, dn, back, after;
    for (L = 0; L < levels.length; L++) {
      lv = levels[L].level;
      for (i = start; i < n; i++) {
        up = candles[i - 1].c < lv && candles[i].c >= lv; dn = candles[i - 1].c > lv && candles[i].c <= lv;
        if (!up && !dn) continue;
        after = candles.slice(i + 1, i + 4); back = after.some(function (c) { return up ? c.c < lv : c.c > lv; });
        if (back) out.push({ i: i, level: lv, kind: 'Fakeout (' + (up ? 'up' : 'down') + ')', note: 'Price closed ' + (up ? 'above' : 'below') + ' ' + lv.toFixed(2) + ' then closed back on the other side within 3 candles. The break did not hold.' });
        else if (after.length >= 3) out.push({ i: i, level: lv, kind: 'Breakout (' + (up ? 'up' : 'down') + ') that held', note: 'Price closed ' + (up ? 'above' : 'below') + ' ' + lv.toFixed(2) + ' and stayed there for 3 candles. Holding so far does not mean it will keep holding.' });
        else out.push({ i: i, level: lv, kind: 'Possible breakout (' + (up ? 'up' : 'down') + ')', note: 'Price just closed ' + (up ? 'above' : 'below') + ' ' + lv.toFixed(2) + '. It is too recent to know whether it will hold or fail.' });
      }
    }
    return out.sort(function (a, b) { return a.i - b.i; }).slice(-6);
  }
  function volatility(candles) {
    var a = atr(candles, 14), vals = a.filter(function (x) { return x !== null; }), now = last(a), price = candles[candles.length - 1].c;
    if (!vals.length) return null;
    var sorted = vals.slice().sort(function (x, y) { return x - y; }), med = sorted[Math.floor(sorted.length / 2)], ratio = now / med;
    return { atr: now, atrPercent: now / price * 100, ratio: ratio, level: ratio > 1.3 ? 'higher than usual' : ratio < 0.7 ? 'lower than usual' : 'about normal' };
  }

  /* ---------------- multi-timeframe ---------------- */
  var FRAMES = [[5, '5-minute'], [15, '15-minute'], [60, '1-hour'], [240, '4-hour'], [1440, 'Daily']];
  function resample(candles, factor) {
    var out = [], i, j, g;
    for (i = 0; i + factor <= candles.length; i += factor) {
      g = candles.slice(i, i + factor);
      out.push({ t: g[0].t, o: g[0].o, h: Math.max.apply(null, g.map(function (x) { return x.h; })), l: Math.min.apply(null, g.map(function (x) { return x.l; })), c: g[g.length - 1].c, v: g.some(function (x) { return x.v === null; }) ? null : g.reduce(function (s, x) { return s + x.v; }, 0) });
    }
    return out;
  }
  function frameTrend(cs) {
    var closes = cs.map(function (x) { return x.c; }), e20 = last(ema(closes, 20)), e50 = last(ema(closes, 50)), st = structure(cs);
    if (e20 === null || e50 === null) return 'insufficient';
    var emaDir = e20 > e50 ? 'up' : 'down';
    if (st.trend === 'uptrend' && emaDir === 'up') return 'up'; if (st.trend === 'downtrend' && emaDir === 'down') return 'down';
    return 'mixed';
  }
  function multiTimeframe(candles, baseMinutes) {
    return FRAMES.map(function (f) {
      var factor = f[0] / baseMinutes;
      if (!Number.isInteger(factor) || factor < 1) return { name: f[1], status: 'unavailable', note: 'Your data is ' + baseMinutes + '-minute candles, which cannot be turned into ' + f[1] + ' candles.' };
      var cs = factor === 1 ? candles : resample(candles, factor);
      if (cs.length < 60) return { name: f[1], status: 'insufficient', note: 'Only ' + cs.length + ' candles at this timeframe; at least 60 are needed.' };
      return { name: f[1], status: frameTrend(cs), candles: cs.length, note: '' };
    });
  }

  /* ---------------- paper trading and risk ---------------- */
  function maxDrawdown(closes) { var peak = closes[0], dd = 0, i; for (i = 0; i < closes.length; i++) { if (closes[i] > peak) peak = closes[i]; dd = Math.max(dd, (peak - closes[i]) / peak); } return dd; }
  /* Walk forward over PAST candles after the entry candle. If stop and target both fit in one candle, the stop is assumed first (the cautious choice). Spot only: no leverage. */
  function paperTrade(candles, opt) {
    var side = opt.side === 'short' ? 'short' : 'long', idx = opt.entryIndex, qty = Number(opt.qty), fee = (opt.feePct === undefined ? 0.1 : Number(opt.feePct)) / 100;
    if (!(idx >= 0 && idx < candles.length - 1)) return { error: 'Pick an entry candle that has later candles after it.' };
    if (!(qty > 0) || !isFinite(qty)) return { error: 'Quantity must be a positive number.' };
    var a = atr(candles, 14)[idx]; if (a === null) return { error: 'Pick a later entry candle: at least 14 candles are needed before it for the ATR.' };
    var entry = candles[idx].c, sm = Number(opt.stopAtr || 1.5), tm = Number(opt.targetAtr || 3);
    var stop = side === 'long' ? entry - sm * a : entry + sm * a, target = side === 'long' ? entry + tm * a : entry - tm * a;
    if (stop <= 0) return { error: 'The stop would be below zero. Use a smaller ATR multiple.' };
    var exit = candles[candles.length - 1].c, outcome = 'Still open at the last candle', i, c, hitStop, hitTarget, exitIndex = candles.length - 1;
    for (i = idx + 1; i < candles.length; i++) {
      c = candles[i];
      hitStop = side === 'long' ? c.l <= stop : c.h >= stop; hitTarget = side === 'long' ? c.h >= target : c.l <= target;
      if (hitStop) { exit = stop; outcome = 'Stop loss hit'; exitIndex = i; break; }
      if (hitTarget) { exit = target; outcome = 'Take profit hit'; exitIndex = i; break; }
    }
    var gross = (side === 'long' ? exit - entry : entry - exit) * qty, fees = (entry + exit) * qty * fee, risk = Math.abs(entry - stop) * qty;
    return { side: side, entry: entry, exit: exit, stop: stop, target: target, qty: qty, outcome: outcome, entryIndex: idx, exitIndex: exitIndex, gross: gross, fees: fees, pnl: gross - fees,
      positionValue: entry * qty, maxLossAtStop: risk + (entry + stop) * qty * fee, rewardToRisk: tm / sm, rMultiple: risk > 0 ? (gross - fees) / risk : null, atr: a };
  }

  /* ---------------- report ---------------- */
  function trendWord(t) { return t === 'up' ? 'up' : t === 'down' ? 'down' : t; }
  function report(candles, meta) {
    meta = meta || {};
    var n = candles.length;
    if (n < 30) return { error: 'At least 30 candles are needed for a useful analysis. You gave ' + n + '.' };
    var closes = candles.map(function (c) { return c.c; }), price = closes[n - 1];
    var r = last(rsi(closes, 14)), m = macd(closes), mh = last(m.hist), ml = last(m.line), ms = last(m.signal);
    var e20 = last(ema(closes, 20)), e50 = last(ema(closes, 50)), e200 = last(ema(closes, 200)), a = last(atr(candles, 14)), vw = vwap(candles);
    var st = structure(candles), zn = zones(candles, a), pat = patterns(candles, 30), brk = breakouts(candles, zn.all), vol = volatility(candles), mtf = multiTimeframe(candles, meta.baseMinutes || 5);
    var hasVol = candles[0].v !== null, volNow = null, volAvg = null;
    if (hasVol) { var vs = candles.map(function (c) { return c.v; }); volNow = vs[n - 1]; volAvg = vs.slice(-21, -1).reduce(function (s, x) { return s + x; }, 0) / Math.min(20, n - 1); }
    var bull = 0, bear = 0, signals = [];
    if (e20 !== null && e50 !== null) { if (e20 > e50) { bull++; signals.push('EMA 20 is above EMA 50 (bullish lean).'); } else { bear++; signals.push('EMA 20 is below EMA 50 (bearish lean).'); } }
    if (e200 !== null) { if (price > e200) { bull++; signals.push('Price is above EMA 200 (long-term bullish lean).'); } else { bear++; signals.push('Price is below EMA 200 (long-term bearish lean).'); } } else signals.push('EMA 200 needs 200 candles; you gave ' + n + ', so it is not shown.');
    if (mh !== null) { if (mh > 0) { bull++; signals.push('MACD histogram is positive (momentum up).'); } else { bear++; signals.push('MACD histogram is negative (momentum down).'); } }
    if (r !== null) { if (r > 70) { bear++; signals.push('RSI ' + r.toFixed(1) + ' is above 70 (stretched upward; can stay high in strong trends).'); } else if (r < 30) { bull++; signals.push('RSI ' + r.toFixed(1) + ' is below 30 (stretched downward; can stay low in strong trends).'); } else signals.push('RSI ' + r.toFixed(1) + ' is in the middle range (no extreme).'); }
    if (st.trend === 'uptrend') bull++; else if (st.trend === 'downtrend') bear++;
    var conflict = bull > 0 && bear > 0;
    var usable = mtf.filter(function (x) { return x.status === 'up' || x.status === 'down' || x.status === 'mixed'; }), dirs = usable.map(function (x) { return x.status; }).filter(function (s) { return s !== 'mixed'; });
    var mtfConflict = dirs.indexOf('up') !== -1 && dirs.indexOf('down') !== -1;
    /* confidence: quality of evidence only */
    var score = 0, why = [];
    if (n >= 200) score += 2; else if (n >= 100) score += 1; else why.push('Fewer than 100 candles.');
    if (hasVol) score += 1; else why.push('No volume data.');
    if (!conflict) score += 1; else why.push('Indicators disagree.');
    if (usable.length >= 2 && !mtfConflict) score += 1; else if (mtfConflict) why.push('Timeframes disagree.'); else why.push('Few timeframes could be checked.');
    if (meta.source === 'synthetic') { score = 0; why.unshift('The data is synthetic, so it says nothing about any real market.'); }
    if (meta.source === 'pasted') why.push('The data was pasted by you and is not verified by this app.');
    var level = n < 50 ? 'Insufficient data' : score >= 5 ? 'Strong evidence' : score >= 3 ? 'Moderate evidence' : score >= 1 ? 'Weak evidence' : 'Insufficient data';
    var near = function (z) { return z.length ? z[0].level.toFixed(2) : 'none found'; };
    var scen = {
      bullish: { evidence: signals.filter(function (s) { return /bullish|up\)|above/.test(s); }), invalid: 'A close below ' + near(zn.support) + ' (nearest support) or a CHOCH to the downside would weaken this view.', zones: 'Watch resistance near ' + near(zn.resistance) + '.' },
      bearish: { evidence: signals.filter(function (s) { return /bearish|down\)|below/.test(s); }), invalid: 'A close above ' + near(zn.resistance) + ' (nearest resistance) or a CHOCH to the upside would weaken this view.', zones: 'Watch support near ' + near(zn.support) + '.' },
      neutral: { evidence: [conflict ? 'Indicators disagree with each other.' : 'Signals are mild.', st.trend === 'range' ? 'Structure is ranging.' : 'Structure shows a ' + st.trend + '.'], invalid: 'A strong close outside both nearest zones (' + near(zn.support) + ' and ' + near(zn.resistance) + ') ends the range idea.', zones: 'Range between ' + near(zn.support) + ' and ' + near(zn.resistance) + '.' }
    };
    var trade = n > 80 ? paperTrade(candles, { side: 'long', entryIndex: Math.max(20, n - 60), qty: 1 }) : null;
    return {
      pair: meta.pair || 'UNSPECIFIED', source: meta.source, candles: n, price: price, lastTime: candles[n - 1].t,
      verified: false, dataStatus: meta.source === 'synthetic' ? 'DATA UNAVAILABLE: no verified market data source is connected. This analysis uses a synthetic sample. The price shown is not a market price.' : 'Data supplied by you. This app has not verified it against any exchange. The price below is the last close in your data, not a live price.',
      structure: st, patterns: pat, zones: zn, indicators: { rsi: r, macd: ml, macdSignal: ms, macdHist: mh, ema20: e20, ema50: e50, ema200: e200, atr: a, vwap: vw, volume: hasVol ? { latest: volNow, average20: volAvg } : null },
      signals: signals, conflict: conflict, breakouts: brk, volatility: vol, mtf: mtf, scenarios: scen, drawdown: maxDrawdown(closes), exercise: trade,
      confidence: { level: level, score: score, notes: why, meaning: 'This rates how good the evidence is. It is not the chance of making a profit.' },
      risks: ['Any pattern can fail; markets can move against every signal.', 'Real trading has fees, slippage and sudden gaps that this analysis does not model.', 'Leverage and liquidation: with borrowed money (leverage), a small move against a position can close it automatically and the whole deposit is lost. As a rough rule, at 10x a move of about 10% against you is enough, at 100x about 1%, and fees make it sooner. This tool does not model or recommend leveraged trades or futures.', 'Past candles do not predict the next candle.']
    };
  }

  DMD.market = { parseCandles: parseCandles, syntheticCandles: syntheticCandles, ema: ema, rsi: rsi, macd: macd, atr: atr, vwap: vwap, patterns: patterns, structure: structure, zones: zones, resample: resample, multiTimeframe: multiTimeframe, paperTrade: paperTrade, maxDrawdown: maxDrawdown, breakouts: breakouts, volatility: volatility, report: report };
  if (typeof module !== 'undefined' && module.exports) module.exports = DMD.market;
})(typeof window !== 'undefined' ? window : globalThis);
