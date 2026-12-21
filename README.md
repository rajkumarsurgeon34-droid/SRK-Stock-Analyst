# SRK Stock Analyst

AI daily decision reports for **NSE / BSE** stocks — by Dr. M. Rajkumar (SRK).
Android app · Windows 11 app · Web dashboard · Telegram · Email.

Based on [ZhuLinsen/daily_stock_analysis](https://github.com/ZhuLinsen/daily_stock_analysis) (MIT), rebuilt for the Indian market.

## What it does
- For every stock on your watchlist: **score (0–100)**, signal (Buy / Accumulate / Hold / Reduce / Sell), trend, **entry, stop loss, target 1 & 2, support, resistance**, risks, catalysts, news view and a ✅/❌ checklist.
- **Market review**: Nifty 50, Sensex, Bank Nifty + AI view for tomorrow.
- Built-in rules from the original project: don't chase a stock more than 5% above MA20; prefer MA5 > MA10 > MA20; always a stop loss.
- Works **without an AI key** (technical rules). Add a free **Google Gemini** key for full AI reports.
- **Daily automatic report** on weekdays at **4:00 pm IST** via GitHub Actions (NSE holidays skipped) → Telegram + email + web dashboard.
- Data: Yahoo Finance (free, no key) — prices, 1-year daily candles, news.

## Setup (all from your phone, no laptop needed)

### 1. Create the repo
Create a new GitHub repo **SRK-Stock-Analyst** and upload all these files (keep the `.github` folder).

### 2. Get the Android & Windows apps
Actions tab → **Build SRK Stock Analyst apps** → *Run workflow*. When it finishes (~10 min), open **Releases**:
- `android-latest` → **SRK-Stock-Analyst.apk** → install on your phone (allow "install unknown apps").
- `windows-latest` → **SRK Stock Analyst Setup 1.0.0.exe** (installer) or the portable .exe.

### 3. Turn on the daily report
Settings → **Secrets and variables → Actions**:

| Name | Type | What |
|---|---|---|
| `STOCK_LIST` | Variable | `RELIANCE,TCS,HDFCBANK,INFY,BSE:500325` |
| `GEMINI_API_KEY` | Secret | free key from aistudio.google.com/apikey (optional) |
| `TELEGRAM_BOT_TOKEN` | Secret | from @BotFather |
| `TELEGRAM_CHAT_ID` | Secret | your chat ID (message @userinfobot) |
| `SMTP_USER` | Secret | your Gmail address |
| `SMTP_PASS` | Secret | Gmail **App password** (Google Account → Security → App passwords) |
| `EMAIL_TO` | Secret | where to send the report |
| `GEMINI_MODEL` | Variable | optional, default `gemini-2.5-flash` |

Settings → **Pages** → Source: **GitHub Actions**.
Actions → **Daily SRK Stock Report** → *Run workflow* to test now.

### 4. Web dashboard
`https://YOUR-USERNAME.github.io/SRK-Stock-Analyst/` — shows today's report and history.
Paste this URL into the app's **Settings → Daily cloud reports** so the phone/PC app shows the daily report too.

## Using the app
- **Watchlist**: type a name (autocomplete) or paste a list. Plain names = NSE; `BSE:` or 6-digit code = BSE.
- **Analyse now**: runs on your phone/PC immediately.
- **Settings**: Gemini key, Telegram bot (with *Send test message*), auto-send to Telegram.
- Tap any stock for the full report with chart, levels, checklist, news and technicals.

## Developer
```
npm install
npm test            # offline test of the analysis pipeline
npm start           # Windows/desktop app
npm run daily:test  # daily job, print only
```

> ⚠️ For learning and research only — not investment advice. Do your own analysis before trading.
