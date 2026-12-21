// SRK Stock Analyst — technical indicators and a rule-based score (works with no AI key)

const last = a => a[a.length - 1];
const round = (x, d = 2) => (x == null || !isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d);

export function sma(arr, n) {
  return arr.map((_, i) => (i < n - 1 ? null : arr.slice(i - n + 1, i + 1).reduce((a, b) => a + b, 0) / n));
}
export function ema(arr, n) {
  const k = 2 / (n + 1); const out = []; let prev = null;
  arr.forEach((v, i) => { prev = i === 0 ? v : v * k + prev * (1 - k); out.push(prev); });
  return out;
}
export function rsi(closes, n = 14) {
  if (closes.length <= n) return null;
  let gain = 0, loss = 0;
  for (let i = 1; i <= n; i++) { const d = closes[i] - closes[i - 1]; d > 0 ? (gain += d) : (loss -= d); }
  gain /= n; loss /= n;
  for (let i = n + 1; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    gain = (gain * (n - 1) + Math.max(d, 0)) / n;
    loss = (loss * (n - 1) + Math.max(-d, 0)) / n;
  }
  return loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
}
export function atr(c, n = 14) {
  const tr = c.map((x, i) => (i === 0 ? x.high - x.low :
    Math.max(x.high - x.low, Math.abs(x.high - c[i - 1].close), Math.abs(x.low - c[i - 1].close))));
  return last(sma(tr, n));
}

export function computeIndicators(candles) {
  const closes = candles.map(c => c.close);
  const vols = candles.map(c => c.volume);
  const price = last(closes);
  const prev = closes[closes.length - 2] ?? price;
  const ma = {};
  for (const n of [5, 10, 20, 50, 200]) ma[n] = closes.length >= n ? last(sma(closes, n)) : null;
  const e12 = ema(closes, 12), e26 = ema(closes, 26);
  const macdLine = e12.map((v, i) => v - e26[i]);
  const signal = ema(macdLine, 9);
  const sd20 = closes.length >= 20 ? Math.sqrt(closes.slice(-20).reduce((s, v) => s + (v - ma[20]) ** 2, 0) / 20) : null;
  const yr = candles.slice(-250);
  const ret = d => (closes.length > d ? (price / closes[closes.length - 1 - d] - 1) * 100 : null);
  const avgVol20 = vols.length >= 21 ? vols.slice(-21, -1).reduce((a, b) => a + b, 0) / 20 : null;
  const recent = candles.slice(-20);

  const ind = {
    date: last(candles).date,
    price: round(price), change_pct: round((price / prev - 1) * 100),
    ma5: round(ma[5]), ma10: round(ma[10]), ma20: round(ma[20]), ma50: round(ma[50]), ma200: round(ma[200]),
    bias_ma20_pct: ma[20] ? round((price / ma[20] - 1) * 100) : null, // distance from MA20 (don't chase if > 5%)
    rsi14: round(rsi(closes), 1),
    macd: round(last(macdLine)), macd_signal: round(last(signal)), macd_hist: round(last(macdLine) - last(signal)),
    boll_upper: sd20 ? round(ma[20] + 2 * sd20) : null, boll_lower: sd20 ? round(ma[20] - 2 * sd20) : null,
    atr14: round(atr(candles)),
    volume_ratio: avgVol20 ? round(last(vols) / avgVol20) : null,
    high_52w: round(Math.max(...yr.map(c => c.high))), low_52w: round(Math.min(...yr.map(c => c.low))),
    support_20d: round(Math.min(...recent.map(c => c.low))), resistance_20d: round(Math.max(...recent.map(c => c.high))),
    ret_1w: round(ret(5)), ret_1m: round(ret(21)), ret_3m: round(ret(63)), ret_1y: round(ret(248)),
  };
  ind.ma_alignment =
    ma[5] && ma[10] && ma[20] && ma[5] > ma[10] && ma[10] > ma[20] ? 'Bullish (MA5 > MA10 > MA20)' :
    ma[5] && ma[10] && ma[20] && ma[5] < ma[10] && ma[10] < ma[20] ? 'Bearish (MA5 < MA10 < MA20)' : 'Mixed';
  return ind;
}

// Rule-based report, used when there is no Gemini key or the AI call fails
export function ruleBasedReport(ind) {
  let score = 50; const risks = []; const catalysts = [];
  if (ind.ma_alignment.startsWith('Bullish')) { score += 15; catalysts.push('Short-term moving averages are in bullish order'); }
  if (ind.ma_alignment.startsWith('Bearish')) { score -= 15; risks.push('Short-term moving averages are in bearish order'); }
  if (ind.ma200 && ind.price > ind.ma200) { score += 8; catalysts.push('Price above the 200-day average (long-term uptrend)'); }
  if (ind.ma200 && ind.price < ind.ma200) { score -= 8; risks.push('Price below the 200-day average (long-term downtrend)'); }
  if (ind.macd_hist > 0) score += 6; else score -= 6;
  if (ind.rsi14 > 70) { score -= 8; risks.push(`RSI ${ind.rsi14} — overbought`); }
  if (ind.rsi14 < 30) { score += 4; catalysts.push(`RSI ${ind.rsi14} — oversold, bounce possible`); }
  if (ind.bias_ma20_pct > 5) { score -= 7; risks.push(`${ind.bias_ma20_pct}% above MA20 — avoid chasing, wait for a pullback`); }
  if (ind.volume_ratio > 1.5 && ind.change_pct > 0) { score += 5; catalysts.push(`Volume ${ind.volume_ratio}× average on an up day`); }
  if (ind.volume_ratio > 1.5 && ind.change_pct < 0) { score -= 5; risks.push(`Volume ${ind.volume_ratio}× average on a down day`); }
  score = Math.max(0, Math.min(100, Math.round(score)));
  const signal = score >= 75 ? 'Buy' : score >= 60 ? 'Accumulate' : score >= 45 ? 'Hold' : score >= 30 ? 'Reduce' : 'Sell';
  const atr = ind.atr14 || ind.price * 0.02;
  const entry = round(Math.max(ind.ma10 || ind.price, ind.support_20d) <= ind.price ? Math.max(ind.ma10 || ind.price, ind.support_20d) : ind.price);
  return {
    source: 'rules',
    score, signal,
    trend: ind.ma_alignment,
    conclusion: ind.bias_ma20_pct > 5 && score >= 45 ? `Uptrend but stretched — wait for a pullback towards ₹${entry}`
      : ind.ma_alignment.startsWith('Bullish') ? `Trend is up — consider entries near ₹${entry} with a stop loss`
      : ind.ma_alignment.startsWith('Bearish') ? 'Trend is down — avoid fresh buying until the averages turn up'
      : 'No clear trend — wait for a breakout above resistance or a test of support',
    summary: `Price ₹${ind.price}, RSI ${ind.rsi14}, ${ind.ma_alignment.toLowerCase()} trend, ${ind.bias_ma20_pct}% from MA20.`,
    entry, stop_loss: round(entry - 1.5 * atr), target1: round(ind.price + 2 * atr), target2: round(ind.price + 4 * atr),
    support: ind.support_20d, resistance: ind.resistance_20d,
    risks, catalysts,
    checklist: [
      { item: 'Trend up (MA5 > MA10 > MA20)', ok: ind.ma_alignment.startsWith('Bullish') },
      { item: 'Not stretched (< 5% above MA20)', ok: ind.bias_ma20_pct != null && ind.bias_ma20_pct <= 5 },
      { item: 'MACD histogram positive', ok: ind.macd_hist > 0 },
      { item: 'RSI between 40 and 70', ok: ind.rsi14 >= 40 && ind.rsi14 <= 70 },
      { item: 'Above 200-day average', ok: ind.ma200 ? ind.price > ind.ma200 : false },
    ],
  };
}
