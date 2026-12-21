// SRK Stock Analyst — AI decision report (Google Gemini) + market review + message formatting
import { fetchCandles, fetchNews, INDICES, displaySymbol } from './data.js';
import { computeIndicators, ruleBasedReport } from './indicators.js';

export const DEFAULT_MODEL = 'gemini-2.5-flash';
export const DISCLAIMER = 'For learning and research only — not investment advice. Do your own analysis before trading.';

async function gemini(http, { apiKey, model }, prompt) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model || DEFAULT_MODEL}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const res = await http({
    url, method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.3, responseMimeType: 'application/json' },
    }),
  });
  if (res.status !== 200) throw new Error(`Gemini error ${res.status}: ${res.text.slice(0, 200)}`);
  const text = JSON.parse(res.text)?.candidates?.[0]?.content?.parts?.map(p => p.text).join('') || '';
  return JSON.parse(text.replace(/^```json\s*|```$/g, ''));
}

function stockPrompt(stock, ind, news, rules) {
  return `You are an experienced Indian equity analyst (NSE/BSE). Write a concise daily decision report for ${stock.name} (${displaySymbol(stock.symbol)}).
Prices are in INR. Use only the data below; if news is missing, say so. Follow these trading rules:
- Do not recommend chasing a stock that is more than 5% above its 20-day average; suggest waiting for a pullback.
- Prefer stocks whose MA5 > MA10 > MA20.
- Always give a stop loss; risk/reward should be at least 1:2.

TECHNICALS (as of ${ind.date}):
${JSON.stringify(ind, null, 1)}

RECENT NEWS:
${news.length ? news.map(n => `- [${n.date}] ${n.title} (${n.publisher})`).join('\n') : '- none found'}

RULE-BASED SCORE FOR REFERENCE: ${rules.score}/100 (${rules.signal})

Reply ONLY with JSON in this shape:
{"score": 0-100, "signal": "Buy|Accumulate|Hold|Reduce|Sell", "trend": "short phrase",
 "conclusion": "one-line core conclusion", "summary": "2-3 sentence plain-English analysis",
 "entry": number, "stop_loss": number, "target1": number, "target2": number, "support": number, "resistance": number,
 "risks": ["..."], "catalysts": ["..."], "news_view": "one line on what the news means",
 "checklist": [{"item": "...", "ok": true}]}`;
}

export async function analyseStock(http, symbol, settings = {}) {
  const stock = await fetchCandles(http, symbol);
  if (stock.candles.length < 30) throw new Error(`Not enough price history for ${symbol}`);
  const ind = computeIndicators(stock.candles);
  const news = await fetchNews(http, symbol);
  const rules = ruleBasedReport(ind);
  let report = rules;
  if (settings.apiKey) {
    try {
      const ai = await gemini(http, settings, stockPrompt(stock, ind, news, rules));
      report = { ...rules, ...ai, source: `AI (${settings.model || DEFAULT_MODEL})` };
      report.score = Math.max(0, Math.min(100, Math.round(Number(report.score) || rules.score)));
    } catch (e) {
      report = { ...rules, ai_error: String(e.message || e) };
    }
  }
  return {
    symbol, name: stock.name, date: ind.date, generated_at: new Date().toISOString(),
    indicators: ind, news, report,
    chart: stock.candles.slice(-120).map(c => [c.date, c.close]),
  };
}

export async function marketReview(http, settings = {}) {
  const idx = [];
  for (const i of INDICES) {
    try {
      const d = await fetchCandles(http, i.symbol, '6mo');
      const ind = computeIndicators(d.candles);
      idx.push({ name: i.name, price: ind.price, change_pct: ind.change_pct, trend: ind.ma_alignment, rsi14: ind.rsi14, date: ind.date });
    } catch { /* skip index */ }
  }
  let view = idx.length ? idx.map(i => `${i.name} ${i.change_pct >= 0 ? '+' : ''}${i.change_pct}% (${i.trend.split(' ')[0]})`).join(' · ') : 'Market data unavailable';
  if (settings.apiKey && idx.length) {
    try {
      const ai = await gemini(http, settings, `You are an Indian market strategist. In JSON {"view": "..."} give a 3-sentence end-of-day view of the Indian market and what to watch tomorrow, using only: ${JSON.stringify(idx)}`);
      view = ai.view || view;
    } catch { /* keep rule view */ }
  }
  return { indices: idx, view, date: idx[0]?.date || new Date().toISOString().slice(0, 10) };
}

export async function runBatch(http, symbols, settings = {}, onProgress = () => {}) {
  const results = []; const errors = [];
  onProgress({ step: 'market', done: 0, total: symbols.length });
  const market = await marketReview(http, settings);
  for (let i = 0; i < symbols.length; i++) {
    onProgress({ step: symbols[i], done: i, total: symbols.length });
    try { results.push(await analyseStock(http, symbols[i], settings)); }
    catch (e) { errors.push({ symbol: symbols[i], error: String(e.message || e) }); }
    if (settings.apiKey && i < symbols.length - 1) await new Promise(r => setTimeout(r, settings.delayMs ?? 4000)); // free-tier rate limit
  }
  results.sort((a, b) => b.report.score - a.report.score);
  onProgress({ step: 'done', done: symbols.length, total: symbols.length });
  return { app: 'SRK Stock Analyst', date: market.date, generated_at: new Date().toISOString(), market, results, errors };
}

const EMOJI = { Buy: '🟢', Accumulate: '🟢', Hold: '🟡', Reduce: '🟠', Sell: '🔴' };

// Plain text for Telegram / email
export function formatMessage(batch) {
  const lines = [`📊 SRK Stock Analyst — ${batch.date}`, '', `🇮🇳 Market: ${batch.market.view}`, ''];
  for (const r of batch.results) {
    const p = r.report;
    lines.push(`${EMOJI[p.signal] || '⚪'} ${r.name} (${displaySymbol(r.symbol)}) — ${p.signal} ${p.score}/100`);
    lines.push(`₹${r.indicators.price} (${r.indicators.change_pct >= 0 ? '+' : ''}${r.indicators.change_pct}%) · ${p.conclusion}`);
    lines.push(`Entry ₹${p.entry} · SL ₹${p.stop_loss} · T1 ₹${p.target1} · T2 ₹${p.target2}`);
    if (p.risks?.length) lines.push(`⚠️ ${p.risks.slice(0, 2).join('; ')}`);
    lines.push('');
  }
  for (const e of batch.errors) lines.push(`❌ ${e.symbol}: ${e.error}`);
  lines.push(`ℹ️ ${DISCLAIMER}`);
  return lines.join('\n');
}

export async function sendTelegram(http, token, chatId, text) {
  const chunks = [];
  for (let s = text; s.length; s = s.slice(4000)) chunks.push(s.slice(0, 4000));
  for (const chunk of chunks) {
    const res = await http({
      url: `https://api.telegram.org/bot${token}/sendMessage`, method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text: chunk, disable_web_page_preview: true }),
    });
    if (res.status !== 200) throw new Error(`Telegram error ${res.status}: ${res.text.slice(0, 200)}`);
  }
}
