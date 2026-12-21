// SRK Stock Analyst — market data for NSE / BSE (Yahoo Finance, no API key needed)
// `http` is injected so the same code runs on Android (Capacitor), Windows (Electron) and Node (daily job).

export const INDICES = [
  { symbol: '^NSEI', name: 'Nifty 50' },
  { symbol: '^BSESN', name: 'Sensex' },
  { symbol: '^NSEBANK', name: 'Bank Nifty' },
];

const UA = { 'User-Agent': 'Mozilla/5.0 (SRK Stock Analyst)' };

// "RELIANCE" -> RELIANCE.NS, "BSE:500325" / "500325" -> 500325.BO, "TCS.BO" kept as is
export function normaliseSymbol(raw) {
  let s = String(raw || '').trim().toUpperCase().replace(/\s+/g, '');
  if (!s) return '';
  if (s.startsWith('^') || s.endsWith('.NS') || s.endsWith('.BO')) return s;
  if (s.startsWith('NSE:')) return s.slice(4) + '.NS';
  if (s.startsWith('BSE:')) return s.slice(4) + '.BO';
  if (/^\d{6}$/.test(s)) return s + '.BO'; // BSE scrip code
  return s + '.NS';
}

export function displaySymbol(sym) {
  return sym.replace(/\.NS$/, '').replace(/\.BO$/, ' (BSE)');
}

export async function fetchCandles(http, symbol, range = '1y') {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=${range}&interval=1d&includePrePost=false`;
  const res = await http({ url, headers: UA });
  if (res.status !== 200) throw new Error(`No data for ${symbol} (HTTP ${res.status})`);
  const json = JSON.parse(res.text);
  const r = json?.chart?.result?.[0];
  if (!r || !r.timestamp) throw new Error(`No data for ${symbol} — check the symbol`);
  const q = r.indicators.quote[0];
  const candles = [];
  for (let i = 0; i < r.timestamp.length; i++) {
    if (q.close[i] == null) continue;
    candles.push({
      date: new Date((r.timestamp[i] + 19800) * 1000).toISOString().slice(0, 10), // IST date
      open: q.open[i], high: q.high[i], low: q.low[i], close: q.close[i], volume: q.volume[i] || 0,
    });
  }
  return {
    symbol,
    name: r.meta.longName || r.meta.shortName || displaySymbol(symbol),
    currency: r.meta.currency || 'INR',
    exchange: r.meta.exchangeName,
    candles,
  };
}

export async function fetchNews(http, symbol, count = 8) {
  try {
    const q = encodeURIComponent(symbol.replace(/\.(NS|BO)$/, '') + ' share');
    const url = `https://query1.finance.yahoo.com/v1/finance/search?q=${q}&quotesCount=0&newsCount=${count}`;
    const res = await http({ url, headers: UA });
    if (res.status !== 200) return [];
    const json = JSON.parse(res.text);
    return (json.news || []).map(n => ({
      title: n.title,
      publisher: n.publisher,
      link: n.link,
      date: n.providerPublishTime ? new Date(n.providerPublishTime * 1000).toISOString().slice(0, 10) : '',
    }));
  } catch { return []; }
}

// Symbol search for autocomplete (NSE/BSE only)
export async function searchSymbols(http, text) {
  const url = `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(text)}&quotesCount=10&newsCount=0`;
  const res = await http({ url, headers: UA });
  if (res.status !== 200) return [];
  const json = JSON.parse(res.text);
  return (json.quotes || [])
    .filter(x => /\.(NS|BO)$/.test(x.symbol || ''))
    .map(x => ({ symbol: x.symbol, name: x.longname || x.shortname || x.symbol }));
}
