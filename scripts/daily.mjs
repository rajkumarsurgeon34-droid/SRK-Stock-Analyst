// SRK Stock Analyst — daily job (run by GitHub Actions on weekdays at 4 pm IST)
// Analyses STOCK_LIST, saves reports/<date>.json + latest.json, sends Telegram and email.
// Usage: node scripts/daily.mjs [--dry-run] [--force]
import fs from 'node:fs';
import path from 'node:path';
import { runBatch, formatMessage, sendTelegram } from '../www/core/analyst.js';
import { normaliseSymbol, fetchCandles } from '../www/core/data.js';

const env = process.env;
const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const force = args.includes('--force') || env.FORCE_RUN === 'true';
const reportsDir = path.resolve(env.REPORTS_DIR || 'reports');

export async function nodeHttp(req) {
  const r = await fetch(req.url, { method: req.method || 'GET', headers: req.headers, body: req.body });
  return { status: r.status, text: await r.text() };
}

const todayIST = () => new Date(Date.now() + 19800000).toISOString().slice(0, 10);

async function main() {
  const symbols = (env.STOCK_LIST || 'RELIANCE,TCS,HDFCBANK,INFY,ICICIBANK').split(/[\s,;]+/).filter(Boolean).map(normaliseSymbol);

  // Skip NSE holidays: if Nifty has no candle for today, the market was closed
  if (!force) {
    const nifty = await fetchCandles(nodeHttp, '^NSEI', '5d');
    const lastDate = nifty.candles.at(-1)?.date;
    if (lastDate !== todayIST()) { console.log(`Market closed today (last Nifty candle ${lastDate}). Skipping. Use --force to run anyway.`); return; }
  }

  console.log(`Analysing ${symbols.length} stocks: ${symbols.join(', ')}`);
  const batch = await runBatch(nodeHttp, symbols, {
    apiKey: env.GEMINI_API_KEY, model: env.GEMINI_MODEL || undefined, delayMs: Number(env.AI_DELAY_MS ?? 4000),
  }, p => p.step !== 'done' && console.log(`  … ${p.step}`));
  const text = formatMessage(batch);
  console.log('\n' + text);
  if (dryRun) return;

  fs.mkdirSync(reportsDir, { recursive: true });
  fs.writeFileSync(path.join(reportsDir, `${batch.date}.json`), JSON.stringify(batch));
  fs.writeFileSync(path.join(reportsDir, 'latest.json'), JSON.stringify(batch));
  const reports = fs.readdirSync(reportsDir).filter(f => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort().reverse();
  for (const old of reports.slice(90)) fs.unlinkSync(path.join(reportsDir, old)); // keep ~90 trading days
  fs.writeFileSync(path.join(reportsDir, 'index.json'), JSON.stringify({ reports: reports.slice(0, 90) }));

  if (env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID) {
    try { await sendTelegram(nodeHttp, env.TELEGRAM_BOT_TOKEN, env.TELEGRAM_CHAT_ID, text); console.log('Telegram: sent'); }
    catch (e) { console.error('Telegram failed:', e.message); }
  }
  if (env.SMTP_USER && env.SMTP_PASS && env.EMAIL_TO) {
    try {
      const nodemailer = (await import('nodemailer')).default;
      const t = nodemailer.createTransport({
        host: env.SMTP_HOST || 'smtp.gmail.com', port: Number(env.SMTP_PORT || 465), secure: (env.SMTP_PORT || '465') === '465',
        auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
      });
      const link = env.DASHBOARD_URL ? `\n\nFull report: ${env.DASHBOARD_URL}` : '';
      await t.sendMail({ from: `SRK Stock Analyst <${env.SMTP_USER}>`, to: env.EMAIL_TO, subject: `📊 SRK Stock Analyst — ${batch.date}`, text: text + link });
      console.log('Email: sent');
    } catch (e) { console.error('Email failed:', e.message); }
  }
}

main().catch(e => { console.error(e); process.exit(1); });
