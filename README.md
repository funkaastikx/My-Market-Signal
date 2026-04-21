# ⚡ MarketPulse AI — Telegram Trading Signal Bot

Real-time market news aggregator with Claude AI analysis, delivered to Telegram.

## APIs Used

| API | Purpose | Cost |
|-----|---------|------|
| Telegram Bot API | Message delivery | Free |
| CoinGecko | Live crypto prices | Free (no key) |
| NewsAPI | Market news feed | Free (100 req/day) |
| Anthropic Claude | AI signal analysis | Pay per use |

---

## Setup (5 minutes)

### Step 1 — Create Telegram Bot
1. Open Telegram, search `@BotFather`
2. Send `/newbot` and follow prompts
3. Copy the token it gives you

### Step 2 — Get API Keys
- **NewsAPI**: https://newsapi.org/register (free)
- **Anthropic**: https://console.anthropic.com (pay-as-you-go)
- **CoinGecko**: No key needed for free tier

### Step 3 — Install & Run
```bash
git clone <your-repo>
cd marketpulse-bot
npm install
cp .env.example .env
# Edit .env with your keys
npm start
```

### Step 4 — Test It
Open Telegram → find your bot → send `/start`

---

## Bot Commands

| Command | Description |
|---------|-------------|
| `/start` | Subscribe to signals |
| `/stop` | Unsubscribe |
| `/prices` | Live crypto prices now |
| `/signals` | Fetch AI signals on demand |
| `/setfilter crypto stock` | Filter by asset class |
| `/help` | Show all commands |

---

## Broadcast Schedule
Signals are broadcast automatically at:
`06:00 · 10:00 · 14:00 · 18:00 · 22:00 UTC`

---

## Deploy to Production (Railway — free tier)

```bash
npm install -g @railway/cli
railway login
railway init
railway up
```
Set env vars in Railway dashboard → Variables.

## Deploy to Render (free tier)
1. Push to GitHub
2. New Web Service → connect repo
3. Build: `npm install` | Start: `npm start`
4. Add env vars in dashboard

---

## Sample Signal Output

```
🟢 BUY ₿ CRYPTO

📰 Ethereum ETF inflows hit record $940M weekly

Institutional demand for spot ETH ETFs hit a record high.

💹 Live Prices
  ETH: $1,847 (+1.8%)
  SOL: $142.30 (-0.9%)

🎯 Signal: BUY
📊 Impact: ████████░░ 82/100
⏱ Timeframe: medium (days)

🤖 AI Recommendation
ETH at $1,847 looks undervalued relative to ETF
inflow momentum. Consider accumulating on dips to $1,750.

📐 Levels
  Entry: $1,820–1,850
  Target: $2,200
  Stop Loss: $1,680
```

---

## Cost Estimate
- NewsAPI free tier: 100 requests/day (plenty for 5 broadcasts)
- Claude API: ~$0.01–0.03 per broadcast cycle
- Monthly cost for active bot: ~$5–15 USD
