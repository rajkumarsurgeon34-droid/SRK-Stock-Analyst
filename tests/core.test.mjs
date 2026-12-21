// Offline test: fake Yahoo + Gemini + Telegram responses, run the whole pipeline
import assert from 'node:assert';
import { normaliseSymbol } from '../www/core/data.js';
import { runBatch, formatMessage } from '../www/core/analyst.js';

assert.equal(normaliseSymbol('reliance'), 'RELIANCE.NS');
assert.equal(normaliseSymbol('BSE:500325'), '500325.BO');
assert.equal(normaliseSymbol('500325'), '500325.BO');
assert.equal(normaliseSymbol('TCS.BO'), 'TCS.BO');
assert.equal(normaliseSymbol('^NSEI'), '^NSEI');

function fakeChart(seed) {
  const ts = [], o = [], h = [], l = [], c = [], v = [];
  let p = 1000 + seed * 100;
  for (let i = 0; i < 250; i++) {
    p *= 1 + Math.sin(i / 9 + seed) * 0.01 + 0.0008;
    ts.push(1700000000 + i * 86400); o.push(p * 0.995); h.push(p * 1.01); l.push(p * 0.99); c.push(p); v.push(1e6 + (i % 7) * 1e5);
  }
  return { chart: { result: [{ meta: { longName: 'Test Co ' + seed, currency: 'INR' }, timestamp: ts, indicators: { quote: [{ open: o, high: h, low: l, close: c, volume: v }] } }] } };
}
let aiCalls = 0;
async function fakeHttp(req) {
  if (req.url.includes('/chart/')) return { status: 200, text: JSON.stringify(fakeChart(req.url.length % 5)) };
  if (req.url.includes('/search')) return { status: 200, text: JSON.stringify({ news: [{ title: 'Company wins big order', publisher: 'ET', link: 'https://x', providerPublishTime: 1700000000 }] }) };
  if (req.url.includes('generativelanguage')) {
    aiCalls++;
    const body = req.url.includes('BAD') ? '' : JSON.stringify({ score: 72, signal: 'Accumulate', trend: 'Uptrend', conclusion: 'Buy on dips near MA10', summary: 'Test.', entry: 1000, stop_loss: 950, target1: 1100, target2: 1200, support: 960, resistance: 1080, risks: ['r'], catalysts: ['c'], checklist: [{ item: 'x', ok: true }] });
    return { status: 200, text: JSON.stringify({ candidates: [{ content: { parts: [{ text: req.body.includes('market strategist') ? '{"view":"Market steady."}' : body }] } }] }) };
  }
  return { status: 404, text: '' };
}

// rules only
const b1 = await runBatch(fakeHttp, ['RELIANCE.NS', 'TCS.NS'], {});
assert.equal(b1.results.length, 2);
assert.equal(b1.results[0].report.source, 'rules');
assert.ok(b1.results[0].report.score >= 0 && b1.results[0].report.score <= 100);
assert.ok(b1.market.indices.length === 3);

// with AI
const b2 = await runBatch(fakeHttp, ['INFY.NS'], { apiKey: 'k', delayMs: 0 });
assert.equal(b2.results[0].report.signal, 'Accumulate');
assert.equal(b2.market.view, 'Market steady.');
assert.ok(aiCalls >= 2);

const msg = formatMessage(b2);
assert.ok(msg.includes('SRK Stock Analyst') && msg.includes('INFY'));
console.log(formatMessage(b1));
console.log('\nAll tests passed ✔');
