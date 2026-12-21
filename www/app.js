// SRK Stock Analyst — app UI (Android / Windows / web dashboard)
import { normaliseSymbol, displaySymbol, searchSymbols } from './core/data.js';
import { runBatch, formatMessage, sendTelegram, DISCLAIMER } from './core/analyst.js';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---------- platform ----------
const isElectron = !!window.srkNative;
const isCapacitor = !!window.Capacitor?.isNativePlatform?.();
const isNative = isElectron || isCapacitor; // web dashboard can't call Yahoo directly (CORS), so it shows cloud reports

async function http(req) {
  if (isElectron) return window.srkNative.http(req);
  // On Android, Capacitor's native HTTP replaces fetch, so there is no CORS limit
  const r = await fetch(req.url, { method: req.method || 'GET', headers: req.headers, body: req.body });
  return { status: r.status, text: await r.text() };
}

// ---------- storage ----------
const store = {
  get: (k, d) => { try { return JSON.parse(localStorage.getItem('srk_sa_' + k)) ?? d; } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem('srk_sa_' + k, JSON.stringify(v)); } catch {} },
};
let watchlist = store.get('watchlist', ['RELIANCE.NS', 'TCS.NS', 'HDFCBANK.NS', 'INFY.NS', 'ICICIBANK.NS']);
let settings = store.get('settings', { apiKey: '', model: 'gemini-2.5-flash', delay: 4, tgToken: '', tgChat: '', tgAuto: false, cloudUrl: '' });
let history = store.get('history', []); // [{date, generated_at, source, batch}]
let current = null;

function toast(msg, ms = 3000) { const t = $('#toast'); t.textContent = msg; t.classList.remove('hidden'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.add('hidden'), ms); }

// ---------- tabs ----------
document.querySelectorAll('nav button').forEach(b => b.onclick = () => {
  document.querySelectorAll('nav button').forEach(x => x.classList.toggle('active', x === b));
  document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.id === b.dataset.tab));
  if (b.dataset.tab === 'hist') renderHistory();
});

// ---------- watchlist ----------
function saveWatch() { store.set('watchlist', watchlist); renderWatch(); }
function addSymbols(list) {
  let n = 0;
  for (const raw of list) { const s = normaliseSymbol(raw); if (s && !watchlist.includes(s)) { watchlist.push(s); n++; } }
  saveWatch(); toast(n ? `Added ${n} stock${n > 1 ? 's' : ''}` : 'Already in your watchlist');
}
function renderWatch() {
  $('#watchList').innerHTML = watchlist.length ? watchlist.map((s, i) =>
    `<li><span><b>${esc(displaySymbol(s))}</b> <small class="hint" style="display:inline">${esc(s)}</small></span><button data-i="${i}">Remove</button></li>`).join('')
    : '<div class="empty">Your watchlist is empty.</div>';
  $('#watchList').querySelectorAll('button').forEach(b => b.onclick = () => { watchlist.splice(+b.dataset.i, 1); saveWatch(); });
}
$('#addBtn').onclick = () => { addSymbols([$('#symInput').value]); $('#symInput').value = ''; $('#suggest').innerHTML = ''; };
$('#bulkBtn').onclick = () => { addSymbols($('#bulkInput').value.split(/[\s,;]+/).filter(Boolean)); $('#bulkInput').value = ''; };
let sugTimer;
$('#symInput').oninput = () => {
  clearTimeout(sugTimer);
  const q = $('#symInput').value.trim();
  if (!isNative || q.length < 2) { $('#suggest').innerHTML = ''; return; }
  sugTimer = setTimeout(async () => {
    try {
      const list = await searchSymbols(http, q);
      $('#suggest').innerHTML = list.map(x => `<div data-s="${esc(x.symbol)}"><b>${esc(displaySymbol(x.symbol))}</b> <small>${esc(x.name)}</small></div>`).join('');
      $('#suggest').querySelectorAll('div').forEach(d => d.onclick = () => { addSymbols([d.dataset.s]); $('#symInput').value = ''; $('#suggest').innerHTML = ''; });
    } catch { /* offline */ }
  }, 350);
};
$('#symInput').onkeydown = e => { if (e.key === 'Enter') $('#addBtn').click(); };

// ---------- analysis ----------
$('#runBtn').onclick = async () => {
  if (!isNative) { toast('Analysis runs in the Android / Windows app. The web dashboard shows the daily cloud report.', 5000); return; }
  if (!watchlist.length) { toast('Add stocks to your watchlist first'); return; }
  const btn = $('#runBtn'); btn.disabled = true; $('#progress').classList.remove('hidden');
  try {
    const batch = await runBatch(http, watchlist, { apiKey: settings.apiKey, model: settings.model, delayMs: (settings.delay ?? 4) * 1000 }, p => {
      $('#barFill').style.width = `${Math.round(p.done / p.total * 100)}%`;
      $('#progressText').textContent = p.step === 'market' ? 'Reading Nifty, Sensex, Bank Nifty…' : p.step === 'done' ? 'Done' : `Analysing ${displaySymbol(p.step)} (${p.done + 1}/${p.total})…`;
    });
    current = batch;
    history.unshift({ date: batch.date, generated_at: batch.generated_at, source: 'This device', batch });
    history = history.slice(0, 30); store.set('history', history);
    renderDash();
    if (settings.tgAuto && settings.tgToken && settings.tgChat) {
      try { await sendTelegram(http, settings.tgToken, settings.tgChat, formatMessage(batch)); toast('Report sent to Telegram'); }
      catch (e) { toast('Telegram: ' + e.message, 5000); }
    }
  } catch (e) { toast('Error: ' + e.message, 6000); }
  btn.disabled = false; $('#progress').classList.add('hidden');
};

// ---------- cloud reports (made daily by GitHub Actions) ----------
function cloudBase() {
  if (!isNative) return './reports/';
  const u = (settings.cloudUrl || '').trim(); if (!u) return null;
  return u.replace(/\/?$/, '/') + 'reports/';
}
async function loadCloud(file = 'latest.json') {
  const base = cloudBase(); if (!base) return null;
  try { const r = await http({ url: base + file + '?t=' + Date.now() }); return r.status === 200 ? JSON.parse(r.text) : null; } catch { return null; }
}

// ---------- rendering ----------
const chg = v => `<span class="${v >= 0 ? 'up' : 'down'}">${v >= 0 ? '+' : ''}${v}%</span>`;
function renderDash() {
  const b = current;
  if (!b) { $('#dashBody').innerHTML = `<div class="empty">No report yet. ${isNative ? 'Add stocks to your watchlist and tap <b>Analyse now</b>.' : 'The daily report appears here after the GitHub Actions job runs (weekdays, 4 pm IST).'}</div>`; return; }
  const m = b.market;
  let html = `<div class="card market"><h3>🇮🇳 Market — ${esc(b.date)}</h3><div class="idx">${m.indices.map(i =>
    `<div><small>${esc(i.name)}</small><b>${i.price.toLocaleString('en-IN')}</b>${chg(i.change_pct)}</div>`).join('')}</div><p>${esc(m.view)}</p></div>`;
  html += `<div class="hint" style="margin:0 4px 8px">Ranked by score · tap a stock for the full report · made ${new Date(b.generated_at).toLocaleString('en-IN')}</div>`;
  html += '<ul class="list">' + b.results.map((r, i) => {
    const p = r.report;
    return `<li data-i="${i}"><div class="stock"><div class="score sig-${esc(p.signal)}">${p.score}</div><div class="info"><b>${esc(r.name)}</b>
      <small>${esc(displaySymbol(r.symbol))} · ₹${r.indicators.price} ${chg(r.indicators.change_pct)}</small><small>${esc(p.conclusion)}</small></div></div>
      <span class="pill sig-${esc(p.signal)}">${esc(p.signal)}</span></li>`;
  }).join('') + '</ul>';
  if (b.errors?.length) html += `<div class="card">${b.errors.map(e => `❌ ${esc(e.symbol)}: ${esc(e.error)}`).join('<br>')}</div>`;
  html += `<div class="row">${isNative && settings.tgToken ? '<button id="sendTg">✈️ Send to Telegram</button>' : ''}<button id="copyTxt">📋 Copy report</button></div>`;
  html += `<p class="disclaimer">${DISCLAIMER}</p>`;
  $('#dashBody').innerHTML = html;
  $('#dashBody').querySelectorAll('li[data-i]').forEach(li => li.onclick = () => openReport(b.results[+li.dataset.i]));
  $('#copyTxt').onclick = async () => { try { await navigator.clipboard.writeText(formatMessage(b)); toast('Copied'); } catch { toast('Copy failed'); } };
  const tg = $('#sendTg'); if (tg) tg.onclick = async () => {
    try { await sendTelegram(http, settings.tgToken, settings.tgChat, formatMessage(b)); toast('Sent to Telegram'); } catch (e) { toast(e.message, 5000); }
  };
}

function chartSvg(points, p) {
  if (!points?.length) return '';
  const vals = points.map(x => x[1]).concat([p.stop_loss, p.target1].filter(Number.isFinite));
  const min = Math.min(...vals), max = Math.max(...vals), W = 600, H = 220;
  const y = v => H - 10 - (v - min) / (max - min || 1) * (H - 32);
  const path = points.map((pt, i) => `${i ? 'L' : 'M'}${(i / (points.length - 1) * W).toFixed(1)},${y(pt[1]).toFixed(1)}`).join('');
  const line = (v, c, t) => Number.isFinite(v) ? `<line x1="0" x2="${W}" y1="${y(v)}" y2="${y(v)}" stroke="${c}" stroke-dasharray="5 4"/><text x="4" y="${y(v) - 3}" fill="${c}" font-size="12">${t} ₹${v}</text>` : '';
  return `<svg class="chart" viewBox="0 0 ${W} ${H}"><path d="${path}" fill="none" stroke="#f5a524" stroke-width="2"/>
    ${line(p.stop_loss, '#ef4444', 'SL')}${line(p.target1, '#22c55e', 'T1')}${line(p.entry, '#9aa8c0', 'Entry')}</svg>`;
}

function openReport(r) {
  const p = r.report, d = r.indicators;
  const li = a => (a?.length ? '<ul>' + a.map(x => `<li>${esc(x)}</li>`).join('') + '</ul>' : '<p class="hint">None</p>');
  const rows = [['Price', `₹${d.price} (${d.change_pct}%)`], ['MA5 / MA10 / MA20', `${d.ma5} / ${d.ma10} / ${d.ma20}`], ['MA50 / MA200', `${d.ma50 ?? '–'} / ${d.ma200 ?? '–'}`],
    ['Distance from MA20', `${d.bias_ma20_pct}%`], ['RSI 14', d.rsi14], ['MACD (hist)', `${d.macd} (${d.macd_hist})`], ['Bollinger', `${d.boll_lower} – ${d.boll_upper}`],
    ['ATR 14', d.atr14], ['Volume vs 20-day avg', `${d.volume_ratio}×`], ['52-week range', `${d.low_52w} – ${d.high_52w}`],
    ['Returns 1W / 1M / 3M / 1Y', `${d.ret_1w}% / ${d.ret_1m}% / ${d.ret_3m ?? '–'}% / ${d.ret_1y ?? '–'}%`]];
  $('#modalBody').innerHTML = `
    <h2>${esc(r.name)}</h2><div class="hint">${esc(displaySymbol(r.symbol))} · ${esc(r.date)} · ${esc(p.source)}</div>
    <div class="card stock" style="margin-top:10px"><div class="score sig-${esc(p.signal)}">${p.score}</div><div class="info"><b>${esc(p.signal)} — ${esc(p.conclusion)}</b><small>${esc(p.trend)}</small></div></div>
    ${p.ai_error ? `<p class="hint">AI unavailable, showing rule-based report: ${esc(p.ai_error)}</p>` : ''}
    <div class="card">${chartSvg(r.chart, p)}<p>${esc(p.summary)}</p></div>
    <div class="levels">${[['Entry', p.entry], ['Stop loss', p.stop_loss], ['Target 1', p.target1], ['Target 2', p.target2], ['Support', p.support], ['Resistance', p.resistance]]
      .map(([k, v]) => `<div><small>${k}</small><b>₹${esc(v)}</b></div>`).join('')}</div>
    <div class="card" style="margin-top:12px"><h3>✅ Checklist</h3>${(p.checklist || []).map(c => `<div>${c.ok ? '✅' : '❌'} ${esc(c.item)}</div>`).join('')}</div>
    <div class="card"><h3>⚠️ Risks</h3>${li(p.risks)}<h3>🚀 Catalysts</h3>${li(p.catalysts)}</div>
    <div class="card"><h3>📰 News</h3>${p.news_view ? `<p>${esc(p.news_view)}</p>` : ''}${r.news?.length ? '<ul>' + r.news.map(n =>
      `<li><a href="${esc(n.link)}" target="_blank">${esc(n.title)}</a> <small class="hint" style="display:inline">${esc(n.publisher)} ${esc(n.date)}</small></li>`).join('') + '</ul>' : '<p class="hint">No recent news found</p>'}</div>
    <div class="card"><h3>📐 Technicals</h3><table class="ind">${rows.map(([k, v]) => `<tr><td>${k}</td><td>${esc(v)}</td></tr>`).join('')}</table></div>
    <p class="disclaimer">${DISCLAIMER}</p>`;
  $('#modal').classList.remove('hidden');
}
$('#closeModal').onclick = () => $('#modal').classList.add('hidden');
$('#modal').onclick = e => { if (e.target.id === 'modal') $('#modal').classList.add('hidden'); };

async function renderHistory() {
  let items = history.map((h, i) => ({ label: `${h.date} · ${h.source}`, sub: `${h.batch.results.length} stocks`, open: () => h.batch, key: 'l' + i }));
  const idx = await loadCloud('index.json');
  if (idx?.reports) items = items.concat(idx.reports.map(f => ({ label: `${f.replace('.json', '')} · Daily cloud report`, sub: 'GitHub Actions', open: () => loadCloud(f), key: f })));
  $('#histList').innerHTML = items.length ? items.map((x, i) => `<li data-i="${i}"><span><b>${esc(x.label)}</b><br><small class="hint" style="display:inline">${esc(x.sub)}</small></span>›</li>`).join('')
    : '<div class="empty">No past reports yet.</div>';
  $('#histList').querySelectorAll('li').forEach(li => li.onclick = async () => {
    const b = await items[+li.dataset.i].open(); if (!b) return toast('Could not load that report');
    current = b; renderDash(); document.querySelector('nav button[data-tab="dash"]').click();
  });
}

// ---------- settings ----------
const fields = { apiKey: '#apiKey', model: '#model', delay: '#delay', tgToken: '#tgToken', tgChat: '#tgChat', cloudUrl: '#cloudUrl' };
for (const [k, sel] of Object.entries(fields)) $(sel).value = settings[k] ?? '';
$('#tgAuto').checked = !!settings.tgAuto;
$('#saveBtn').onclick = () => {
  for (const [k, sel] of Object.entries(fields)) settings[k] = $(sel).value.trim();
  settings.delay = Number(settings.delay) || 0; settings.tgAuto = $('#tgAuto').checked;
  store.set('settings', settings); toast('Settings saved');
};
$('#tgTest').onclick = async () => {
  $('#saveBtn').click();
  try { await sendTelegram(http, settings.tgToken, settings.tgChat, '✅ SRK Stock Analyst is connected to Telegram.'); toast('Test message sent'); }
  catch (e) { toast(e.message, 5000); }
};

// ---------- start ----------
if (!isNative) {
  $('#modeLabel').textContent = 'Web dashboard · daily cloud reports';
  document.querySelector('nav button[data-tab="watch"]').classList.add('hidden');
  document.querySelector('nav button[data-tab="set"]').classList.add('hidden');
  $('#runBtn').classList.add('hidden');
}
renderWatch();
current = history[0]?.batch || null;
renderDash();
loadCloud().then(b => { if (b && (!current || b.generated_at > current.generated_at)) { current = b; renderDash(); } });
