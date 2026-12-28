import fs from 'node:fs';
import path from 'node:path';

const CONFIG = {
  apiKey: process.env.CT_API_KEY,
  raceCommit: process.env.RACE_COMMIT8 || 'deadbeef',
  symbols: (process.env.TRADE_SYMBOLS || 'SPY,AAPL,NVDA').split(',').map(s => s.trim()),
  pollIntervalSec: parseInt(process.env.POLL_INTERVAL_SEC || '60', 10),
  maxPositionFrac: parseFloat(process.env.MAX_POSITION_FRAC || '0.12'),
  priceFeedUrl: process.env.PRICE_FEED_URL || 'https://query1.finance.yahoo.com/v8/finance/chart/',
  apiBase: 'https://api.predicted.gg'
};

const STATE_FILE = path.join('bot', 'state.json');

function loadState() {
  try {
    if (fs.existsSync(STATE_FILE)) {
      return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    }
  } catch (err) {
    console.error('Failed to load state, starting fresh:', err.message);
  }
  return { counter: 1, equity: 100000 };
}

function saveState(state) {
  try {
    fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
    const tempFile = STATE_FILE + '.tmp';
    fs.writeFileSync(tempFile, JSON.stringify(state, null, 2), 'utf8');
    fs.renameSync(tempFile, STATE_FILE);
  } catch (err) {
    console.error('Failed to save state:', err.message);
  }
}

async function fetchWithBacklog(url, options = {}, retries = 4, delay = 1000) {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, options);
      if (!res.ok) {
        throw new Error(`HTTP error! status: ${res.status} ${res.statusText}`);
      }
      return await res.json();
    } catch (err) {
      if (attempt === retries) throw err;
      const jitter = Math.random() * 1000;
      await new Promise(r => setTimeout(r, delay * Math.pow(2, attempt - 1) + jitter));
    }
  }
}

async function fetchYahooBars(symbol) {
  const url = `${CONFIG.priceFeedUrl}${encodeURIComponent(symbol)}?interval=1m&range=1d`;
  try {
    const data = await fetchWithBacklog(url);
    const result = data?.chart?.result?.[0];
    if (!result) throw new Error('Invalid chart result structure');
    const closes = result.indicators?.quote?.[0]?.close || [];
    const validCloses = closes.filter(c => typeof c === 'number' && !isNaN(c));
    const currentPrice = result.meta?.regularMarketPrice || validCloses[validCloses.length - 1];
    return { closes: validCloses, currentPrice };
  } catch (err) {
    console.warn(`Price feed error for ${symbol}: ${err.message}. Skipping tick.`);
    return null;
  }
}

async function fetchAccountEquity() {
  if (!CONFIG.apiKey) return null;
  try {
    const data = await fetchWithBacklog(`${CONFIG.apiBase}/v1/account`, {
      headers: { 'Authorization': `Bearer ${CONFIG.apiKey}` }
    });
    return parseFloat(data?.equity) || null;
  } catch (err) {
    console.warn('Account equity fetch failed:', err.message);
    return null;
  }
}

function computeSignal(closes, currentPrice) {
  if (!closes || closes.length < 20 || !currentPrice) return 0;
  const sma20 = closes.slice(-20).reduce((a, b) => a + b, 0) / 20;
  const deviation = (currentPrice - sma20) / sma20;
  
  let meanReversionSignal = 0;
  if (deviation < -0.0025) meanReversionSignal = 1;      // Buy when price < SMA20 by > 0.25%
  else if (deviation > 0.0025) meanReversionSignal = -1; // Sell when above SMA20 by 0.25%

  let momentumSignal = 0;
  if (closes.length >= 10) {
    const p10 = closes[closes.length - 10];
    const pLast = closes[closes.length - 1];
    const return10 = (pLast - p10) / p10;
    if (return10 > 0.003) momentumSignal = 1;
  }

  // Hybrid combination: if both agree or mean reversion triggers
  if (meanReversionSignal === 1 || (meanReversionSignal === 0 && momentumSignal === 1)) {
    return 1;
  } else if (meanReversionSignal === -1) {
    return -1;
  }
  return 0;
}

function isMarketOpen(now = new Date()) {
  const day = now.getUTCDay(); // 0 = Sun, 6 = Sat
  if (day === 0 || day === 6) return false;
  
  const hours = now.getUTCHours();
  const minutes = now.getUTCMinutes();
  const timeNum = hours * 60 + minutes;
  
  const month = now.getUTCMonth(); // 11 = Dec
  const date = now.getUTCDate();
  
  // Dec 24 early close 17:55 UTC last order time (open 14:30 - 18:00 UTC)
  if (month === 11 && date === 24) {
    return timeNum >= (14 * 60 + 30) && timeNum <= (17 * 60 + 55);
  }
  
  // Standard Dec EST schedule: open 14:30 UTC, last order 19:55 UTC (close 21:00 UTC)
  return timeNum >= (14 * 60 + 30) && timeNum <= (19 * 60 + 55);
}

async function placeOrder(symbol, side, qty, limitPrice, state) {
  if (!CONFIG.apiKey) {
    console.log(`[DRY-RUN] Would place order: ${side.toUpperCase()} ${qty} ${symbol} @ ${limitPrice.toFixed(2)}`);
    return true;
  }

  const clientOrderId = `mf1.${CONFIG.raceCommit}.${state.counter++}`;
  saveState(state);

  const payload = {
    symbol,
    asset_class: 'stock',
    side,
    type: 'limit',
    qty: qty.toString(),
    limit_price: limitPrice.toString(),
    time_in_force: 'day',
    client_order_id: clientOrderId
  };

  try {
    const res = await fetchWithBacklog(`${CONFIG.apiBase}/v1/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${CONFIG.apiKey}`
      },
      body: JSON.stringify(payload)
    });
    console.log(`Order placed successfully:`, res?.id || clientOrderId);
    return true;
  } catch (err) {
    console.error(`Failed to place order for ${symbol}:`, err.message);
    return false;
  }
}

async function evaluateCycle() {
  const now = new Date();
  const marketOpen = isMarketOpen(now);
  console.log(`[${now.toISOString()}] Tick. Market open check: ${marketOpen}`);

  if (!marketOpen) {
    console.log('Market is closed or outside trading hours. Skipping orders.');
    return;
  }

  const state = loadState();
  let equity = await fetchAccountEquity() || state.equity;
  state.equity = equity;
  saveState(state);

  for (const symbol of CONFIG.symbols) {
    const feed = await fetchYahooBars(symbol);
    if (!feed) continue;
    const { closes, currentPrice } = feed;
    if (!currentPrice) continue;

    const signal = computeSignal(closes, currentPrice);
    console.log(`Symbol: ${symbol} | Price: ${currentPrice.toFixed(2)} | Signal: ${signal}`);

    if (signal === 0) continue;

    const side = signal > 1 || signal === 1 ? 'buy' : 'sell';
    const targetAllocation = equity * CONFIG.MAX_POSITION_FRAC;
    const qty = Math.max(1, Math.floor(targetAllocation / currentPrice));
    const buffer = currentPrice * 0.0005;
    const limitPrice = side === 'buy' ? currentPrice - buffer : currentPrice + buffer;

    await placeOrder(symbol, side, qty, limitPrice, state);
  }
}

async function main() {
  const args = process.argv.slice(2);
  const isOnce = args.includes('--once');

  console.log(`Starting Bot. Symbols: ${CONFIG.symbols.join(', ')} | Mode: ${isOnce ? 'Once' : 'Loop'}`);

  if (isOnce) {
    await evaluateCycle();
    return;
  }

  while (true) {
    try {
      await evaluateCycle();
    } catch (err) {
      console.error('Error in evaluation cycle:', err.message);
    }
    const jitter = Math.random() * 5000;
    const sleepMs = (CONFIG.pollIntervalSec * 1000) + jitter;
    await new Promise(r => setTimeout(r, sleepMs));
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch(err => {
    console.error('Fatal error:', err);
    process.exit(1);
  });
}
