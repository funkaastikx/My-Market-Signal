// ============================================================
// MarketPulse AI — Telegram Bot
// APIs: Telegram Bot API · CoinGecko · NewsAPI · Claude AI
// ============================================================

import TelegramBot from 'node-telegram-bot-api';
import Anthropic from '@anthropic-ai/sdk';
import fetch from 'node-fetch';
import cron from 'node-cron';
import dotenv from 'dotenv';
dotenv.config();

// ── Clients ────────────────────────────────────────────────
const bot = new TelegramBot(process.env.TELEGRAM_BOT_TOKEN, { polling: true });
const claude = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

// ── Subscriber store (swap for Redis/DB in production) ──────
const subscribers = new Set();
const userFilters = {}; // chatId → ['crypto','stock','forex','macro']

// ══════════════════════════════════════════════════════════
// 1. PRICE FETCHING — CoinGecko (free, no key needed)
// ══════════════════════════════════════════════════════════
const CG_IDS = 'bitcoin,ethereum,solana,binancecoin,ripple,cardano,avalanche-2';
const CG_SYMBOLS = {
  bitcoin: 'BTC', ethereum: 'ETH', solana: 'SOL',
  binancecoin: 'BNB', ripple: 'XRP', cardano: 'ADA', 'avalanche-2': 'AVAX'
};

async function getLivePrices() {
  const url = `https://api.coingecko.com/api/v3/simple/price?ids=${CG_IDS}&vs_currencies=usd&include_24hr_change=true&include_market_cap=true`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`CoinGecko error: ${res.status}`);
  return await res.json();
}

function formatPriceContext(prices) {
  return Object.entries(prices)
    .map(([id, v]) => {
      const chg = v.usd_24h_change?.toFixed(2);
      return `${CG_SYMBOLS[id]}: $${v.usd.toLocaleString()} (${chg > 0 ? '+' : ''}${chg}% 24h)`;
    })
    .join(' | ');
}

// ══════════════════════════════════════════════════════════
// 2. NEWS FETCHING — NewsAPI
// ══════════════════════════════════════════════════════════
const NEWS_QUERIES = [
  'bitcoin cryptocurrency market',
  'Federal Reserve interest rates inflation',
  'stock market earnings economy',
  'forex currency EUR USD GBP',
];

async function fetchMarketNews() {
  const results = [];
  for (const q of NEWS_QUERIES) {
    const url = `https://newsapi.org/v2/everything?q=${encodeURIComponent(q)}&sortBy=publishedAt&pageSize=3&language=en&apiKey=${process.env.NEWS_API_KEY}`;
    const res = await fetch(url);
    const data = await res.json();
    if (data.articles) results.push(...data.articles);
  }
  // Deduplicate and take top 6 most recent
  const seen = new Set();
  return results
    .filter(a => {
      if (seen.has(a.title)) return false;
      seen.add(a.title);
      return a.title && a.description;
    })
    .sort((a, b) => new Date(b.publishedAt) - new Date(a.publishedAt))
    .slice(0, 6);
}

// ══════════════════════════════════════════════════════════
// 3. AI ANALYSIS — Claude
// ══════════════════════════════════════════════════════════
async function analyzeNewsWithClaude(articles, priceContext) {
  const articlesText = articles
    .map((a, i) => `[${i + 1}] ${a.title}\n${a.description}`)
    .join('\n\n');

  const msg = await claude.messages.create({
    model: 'claude-opus-4-5',
    max_tokens: 2000,
    messages: [{
      role: 'user',
      content: `You are a professional trading analyst bot for Telegram. 

LIVE CRYPTO PRICES RIGHT NOW:
${priceContext}

LATEST MARKET NEWS:
${articlesText}

For each news item, produce a concise Telegram-formatted signal. Return a JSON array:
[{
  "id": number,
  "type": "crypto"|"stock"|"forex"|"macro",
  "assets": ["TICKER1","TICKER2"],
  "headline": "short punchy title max 70 chars",
  "signal": "BUY"|"SELL"|"HOLD"|"WATCH",
  "impact": 40-95,
  "summary": "one sentence why this matters",
  "rec": "2 sentences: what to do and why, referencing current price if relevant",
  "entry": "specific entry level or zone",
  "target": "price target",
  "stop": "stop loss level",
  "timeframe": "short-term (hrs)"|"medium (days)"|"long-term (wks)"
}]

Be specific with numbers. Reference current prices. Return ONLY valid JSON.`
    }]
  });

  const raw = msg.content[0].text.replace(/```json|```/g, '').trim();
  return JSON.parse(raw);
}

// ══════════════════════════════════════════════════════════
// 4. TELEGRAM MESSAGE FORMATTING
// ══════════════════════════════════════════════════════════
const SIGNAL_EMOJI = { BUY: '🟢', SELL: '🔴', HOLD: '🟡', WATCH: '🔵' };
const TYPE_EMOJI   = { crypto: '₿', stock: '📈', forex: '💱', macro: '🌐' };

function formatSignalMessage(item, prices) {
  const sig = SIGNAL_EMOJI[item.signal] || '⚪';
  const typ = TYPE_EMOJI[item.type] || '📊';
  const impactBar = '█'.repeat(Math.round(item.impact / 10)) + '░'.repeat(10 - Math.round(item.impact / 10));

  // Live price line for crypto assets
  const priceLines = item.assets
    .filter(a => Object.values(CG_SYMBOLS).includes(a))
    .map(sym => {
      const id = Object.keys(CG_SYMBOLS).find(k => CG_SYMBOLS[k] === sym);
      if (!id || !prices[id]) return null;
      const p = prices[id];
      const chg = p.usd_24h_change?.toFixed(2);
      return `  ${sym}: $${p.usd.toLocaleString()} (${chg > 0 ? '+' : ''}${chg}%)`;
    })
    .filter(Boolean)
    .join('\n');

  return `${sig} *${item.signal}* ${typ} \`${item.type.toUpperCase()}\`

📰 *${item.headline}*

${item.summary}

${priceLines ? `💹 *Live Prices*\n${priceLines}\n` : ''}
🎯 *Signal:* ${item.signal}
📊 *Impact:* ${impactBar} ${item.impact}/100
⏱ *Timeframe:* ${item.timeframe}

🤖 *AI Recommendation*
${item.rec}

📐 *Levels*
  Entry: \`${item.entry || '—'}\`
  Target: \`${item.target || '—'}\`
  Stop Loss: \`${item.stop || '—'}\`

*Assets:* ${item.assets.map(a => `\`${a}\``).join(' · ')}
─────────────────────`;
}

function formatPriceSummary(prices) {
  const lines = Object.entries(prices).map(([id, v]) => {
    const sym = CG_SYMBOLS[id];
    const chg = v.usd_24h_change?.toFixed(2);
    const arrow = chg > 0 ? '▲' : chg < 0 ? '▼' : '–';
    const emoji = chg > 2 ? '🚀' : chg > 0 ? '📈' : chg < -2 ? '🔥' : '📉';
    return `${emoji} \`${sym}\` $${v.usd.toLocaleString()} ${arrow} ${chg > 0 ? '+' : ''}${chg}%`;
  });

  return `⚡ *MarketPulse Live Prices*\n_Updated: ${new Date().toUTCString()}_\n\n${lines.join('\n')}`;
}

// ══════════════════════════════════════════════════════════
// 5. BROADCAST ENGINE
// ══════════════════════════════════════════════════════════
async function runBroadcast() {
  if (subscribers.size === 0) return;
  console.log(`[Broadcast] Running for ${subscribers.size} subscribers`);

  let prices, articles, signals;

  try { prices = await getLivePrices(); }
  catch (e) { console.error('[Prices]', e.message); return; }

  try { articles = await fetchMarketNews(); }
  catch (e) { console.error('[News]', e.message); return; }

  try { signals = await analyzeNewsWithClaude(articles, formatPriceContext(prices)); }
  catch (e) { console.error('[Claude]', e.message); return; }

  for (const chatId of subscribers) {
    const filters = userFilters[chatId];
    const filtered = filters?.length
      ? signals.filter(s => filters.includes(s.type))
      : signals;

    for (const item of filtered.slice(0, 4)) {
      const msg = formatSignalMessage(item, prices);
      await bot.sendMessage(chatId, msg, { parse_mode: 'Markdown' }).catch(console.error);
      await new Promise(r => setTimeout(r, 300)); // rate limit guard
    }
  }
}

// ══════════════════════════════════════════════════════════
// 6. BOT COMMANDS
// ══════════════════════════════════════════════════════════
bot.onText(/\/start/, async (msg) => {
  const chatId = msg.chat.id;
  subscribers.add(chatId);
  await bot.sendMessage(chatId,
    `⚡ *Welcome to MarketPulse AI*\n\nYour real-time trading signal bot powered by Claude AI.\n\n` +
    `📡 *What you get:*\n• Live crypto prices from CoinGecko\n• AI-analyzed market news\n• BUY/SELL/HOLD signals with entry & stop levels\n• Broadcast every 4 hours\n\n` +
    `*Commands:*\n/prices — Live crypto prices\n/signals — Fetch signals now\n/filter — Set asset filters\n/stop — Unsubscribe\n/help — Show all commands`,
    { parse_mode: 'Markdown' }
  );
});

bot.onText(/\/stop/, async (msg) => {
  subscribers.delete(msg.chat.id);
  await bot.sendMessage(msg.chat.id, '👋 Unsubscribed. Use /start to resubscribe anytime.');
});

bot.onText(/\/prices/, async (msg) => {
  const chatId = msg.chat.id;
  await bot.sendMessage(chatId, '⏳ Fetching live prices...');
  try {
    const prices = await getLivePrices();
    await bot.sendMessage(chatId, formatPriceSummary(prices), { parse_mode: 'Markdown' });
  } catch (e) {
    await bot.sendMessage(chatId, '❌ Could not fetch prices. Try again shortly.');
  }
});

bot.onText(/\/signals/, async (msg) => {
  const chatId = msg.chat.id;
  subscribers.add(chatId);
  await bot.sendMessage(chatId, '🔍 Fetching news & running AI analysis... (15-20 seconds)');
  try {
    const [prices, articles] = await Promise.all([getLivePrices(), fetchMarketNews()]);
    const signals = await analyzeNewsWithClaude(articles, formatPriceContext(prices));
    const filters = userFilters[chatId];
    const filtered = filters?.length ? signals.filter(s => filters.includes(s.type)) : signals;
    for (const item of filtered.slice(0, 3)) {
      await bot.sendMessage(chatId, formatSignalMessage(item, prices), { parse_mode: 'Markdown' });
      await new Promise(r => setTimeout(r, 400));
    }
  } catch (e) {
    console.error(e);
    await bot.sendMessage(chatId, '❌ Analysis failed. Please try again.');
  }
});

bot.onText(/\/filter/, async (msg) => {
  const chatId = msg.chat.id;
  await bot.sendMessage(chatId,
    '🔧 *Set your filters*\n\nReply with any combination:\n`/setfilter crypto stock forex macro`\n\nOr `/setfilter all` to receive everything.',
    { parse_mode: 'Markdown' }
  );
});

bot.onText(/\/setfilter (.+)/, async (msg, match) => {
  const chatId = msg.chat.id;
  const input = match[1].toLowerCase().trim();
  if (input === 'all') {
    delete userFilters[chatId];
    await bot.sendMessage(chatId, '✅ Receiving all asset classes.');
  } else {
    const valid = ['crypto', 'stock', 'forex', 'macro'];
    const chosen = input.split(/\s+/).filter(f => valid.includes(f));
    if (!chosen.length) {
      await bot.sendMessage(chatId, '❌ Invalid filter. Use: crypto, stock, forex, macro');
    } else {
      userFilters[chatId] = chosen;
      await bot.sendMessage(chatId, `✅ Filter set to: ${chosen.join(', ')}`);
    }
  }
});

bot.onText(/\/help/, async (msg) => {
  await bot.sendMessage(msg.chat.id,
    `*MarketPulse AI Commands*\n\n` +
    `/start — Subscribe to signals\n/stop — Unsubscribe\n` +
    `/prices — Live crypto prices now\n/signals — Get AI signals on demand\n` +
    `/filter — View filter settings\n/setfilter [types] — Filter by crypto/stock/forex/macro\n/help — This menu`,
    { parse_mode: 'Markdown' }
  );
});

// ══════════════════════════════════════════════════════════
// 7. SCHEDULED BROADCASTS
// Every 4 hours: 06:00, 10:00, 14:00, 18:00, 22:00 UTC
// ══════════════════════════════════════════════════════════
cron.schedule('0 6,10,14,18,22 * * *', () => {
  console.log('[Cron] Scheduled broadcast triggered');
  runBroadcast();
});

// ══════════════════════════════════════════════════════════
// 8. STARTUP
// ══════════════════════════════════════════════════════════
console.log('⚡ MarketPulse AI Bot started');
console.log('Telegram: ✓ | Claude: ✓ | CoinGecko: ✓ | NewsAPI: ✓');
