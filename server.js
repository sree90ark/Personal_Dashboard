'use strict';

/**
 * server.js
 * Express server for the personal dashboard. Serves the static frontend
 * from /public and exposes a REST API backed by JSON files in /data.
 */

const fs = require('fs');
const path = require('path');
const { fork } = require('child_process');
const express = require('express');
const cron = require('node-cron');
const { readJSON, writeJSON, exists, makeId } = require('./lib/store');

const PORT = process.env.PORT || 3000;
const RESEARCHER_PATH = path.join(__dirname, 'researcher', 'index.js');
const SECTION_NAMES = ['ai', 'stocks', 'motivation', 'health-suggestions'];

const app = express();
app.use(express.json({ limit: '5mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// ---------------------------------------------------------------------------
// Researcher orchestration (child process, guarded against concurrent runs)
// ---------------------------------------------------------------------------

let researcherRunning = false;
let lastResearchRun = null; // ISO string, set when a run finishes
let nextScheduledRun = null; // ISO string, computed from cron schedule

function computeNextScheduledRun() {
  const now = new Date();
  const next = new Date(now);
  next.setHours(4, 30, 0, 0);
  if (next.getTime() <= now.getTime()) {
    next.setDate(next.getDate() + 1);
  }
  return next.toISOString();
}

function runResearcher(reason) {
  if (researcherRunning) {
    console.log(`[researcher] Skipping run (${reason}) - already running`);
    return false;
  }
  researcherRunning = true;
  console.log(`[researcher] Starting run (${reason})...`);

  const child = fork(RESEARCHER_PATH, [], {
    stdio: 'inherit'
  });

  child.on('exit', (code) => {
    researcherRunning = false;
    lastResearchRun = new Date().toISOString();
    nextScheduledRun = computeNextScheduledRun();
    console.log(`[researcher] Run (${reason}) finished with exit code ${code}`);
  });

  child.on('error', (err) => {
    researcherRunning = false;
    console.error(`[researcher] Run (${reason}) failed to start:`, err.message);
  });

  return true;
}

// ---------------------------------------------------------------------------
// Ollama availability check (for /api/status)
// ---------------------------------------------------------------------------

async function checkOllamaAvailable() {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1500);
    const res = await fetch('http://localhost:11434/api/tags', { signal: controller.signal });
    clearTimeout(timer);
    return res.ok;
  } catch (err) {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Research-backed sections
// ---------------------------------------------------------------------------

app.get('/api/section/:name', (req, res) => {
  const { name } = req.params;
  if (!SECTION_NAMES.includes(name)) {
    return res.status(404).json({ error: `Unknown section "${name}"` });
  }
  if (!exists(name)) {
    return res.json({ updatedAt: null, items: [] });
  }
  const data = readJSON(name);
  res.json(data);
});

app.get('/api/status', async (req, res) => {
  const ollamaAvailable = await checkOllamaAvailable();
  // Fall back to the researcher's own record so runs from before this server
  // process started (or manual `npm run research` runs) still show up.
  const lastRunFile = exists('last-run') ? readJSON('last-run') : {};
  res.json({
    lastResearchRun: lastResearchRun || lastRunFile.finishedAt || null,
    nextScheduledRun,
    ollamaAvailable,
    running: researcherRunning
  });
});

app.post('/api/refresh', (req, res) => {
  const started = runResearcher('manual refresh');
  res.json({ started, alreadyRunning: !started });
});

// ---------------------------------------------------------------------------
// Finance
// ---------------------------------------------------------------------------

function readFinance() {
  const data = readJSON('finance');
  if (!Array.isArray(data.assets)) data.assets = [];
  if (!Array.isArray(data.transactions)) data.transactions = [];
  return data;
}

/** Local-timezone YYYY-MM-DD (date inputs in the UI are local dates too). */
function localDateIso(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function monthKeyOf(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

/**
 * Computes total net worth from finance assets and upserts today's entry in
 * data/networth-history.json (same-date entries are replaced, so multiple
 * asset edits in one day keep a single snapshot).
 */
function recordNetWorthSnapshot() {
  try {
    const finance = readFinance();
    const total = finance.assets.reduce((sum, a) => sum + (Number(a.value) || 0), 0);
    const history = readJSON('networth-history');
    if (!Array.isArray(history.snapshots)) history.snapshots = [];
    const today = localDateIso();
    const existing = history.snapshots.find((s) => s.date === today);
    if (existing) {
      existing.total = total;
    } else {
      history.snapshots.push({ date: today, total });
    }
    history.snapshots.sort((a, b) => (a.date < b.date ? -1 : 1));
    writeJSON('networth-history', history);
  } catch (err) {
    console.error('[networth] Failed to record snapshot:', err.message);
  }
}

app.get('/api/networth-history', (req, res) => {
  const history = readJSON('networth-history');
  if (!Array.isArray(history.snapshots)) history.snapshots = [];
  res.json(history);
});

app.get('/api/finance', (req, res) => {
  res.json(readFinance());
});

app.post('/api/finance/assets', (req, res) => {
  const { name, type, value } = req.body || {};
  if (!name || typeof name !== 'string') {
    return res.status(400).json({ error: 'name is required' });
  }
  const numericValue = Number(value);
  if (Number.isNaN(numericValue)) {
    return res.status(400).json({ error: 'value must be a number' });
  }
  const finance = readFinance();
  const asset = {
    id: makeId(),
    name,
    type: type || 'Other',
    value: numericValue,
    date: new Date().toISOString()
  };
  finance.assets.push(asset);
  writeJSON('finance', finance);
  recordNetWorthSnapshot();
  res.status(201).json(asset);
});

app.put('/api/finance/assets/:id', (req, res) => {
  const { id } = req.params;
  const finance = readFinance();
  const asset = finance.assets.find((a) => a.id === id);
  if (!asset) {
    return res.status(404).json({ error: 'Asset not found' });
  }
  const { name, type, value } = req.body || {};
  if (name !== undefined) asset.name = name;
  if (type !== undefined) asset.type = type;
  if (value !== undefined) {
    const numericValue = Number(value);
    if (Number.isNaN(numericValue)) {
      return res.status(400).json({ error: 'value must be a number' });
    }
    asset.value = numericValue;
  }
  writeJSON('finance', finance);
  recordNetWorthSnapshot();
  res.json(asset);
});

app.delete('/api/finance/assets/:id', (req, res) => {
  const { id } = req.params;
  const finance = readFinance();
  const before = finance.assets.length;
  finance.assets = finance.assets.filter((a) => a.id !== id);
  if (finance.assets.length === before) {
    return res.status(404).json({ error: 'Asset not found' });
  }
  writeJSON('finance', finance);
  recordNetWorthSnapshot();
  res.json({ deleted: true });
});

app.post('/api/finance/transactions', (req, res) => {
  const { date, description, category, amount } = req.body || {};
  const numericAmount = Number(amount);
  if (Number.isNaN(numericAmount)) {
    return res.status(400).json({ error: 'amount must be a number' });
  }
  if (!description || typeof description !== 'string') {
    return res.status(400).json({ error: 'description is required' });
  }
  const finance = readFinance();
  const transaction = {
    id: makeId(),
    date: date || new Date().toISOString().slice(0, 10),
    description,
    category: category || 'Uncategorized',
    amount: numericAmount
  };
  finance.transactions.push(transaction);
  writeJSON('finance', finance);
  res.status(201).json(transaction);
});

app.delete('/api/finance/transactions/:id', (req, res) => {
  const { id } = req.params;
  const finance = readFinance();
  const before = finance.transactions.length;
  finance.transactions = finance.transactions.filter((t) => t.id !== id);
  if (finance.transactions.length === before) {
    return res.status(404).json({ error: 'Transaction not found' });
  }
  writeJSON('finance', finance);
  res.json({ deleted: true });
});

/**
 * Minimal CSV line parser that handles simple quoted fields (RFC4180-ish).
 * Not a full CSV parser, but handles the common case of quoted commas.
 */
function parseCsvLine(line) {
  const fields = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (inQuotes) {
      if (char === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        current += char;
      }
    } else if (char === '"') {
      inQuotes = true;
    } else if (char === ',') {
      fields.push(current);
      current = '';
    } else {
      current += char;
    }
  }
  fields.push(current);
  return fields.map((f) => f.trim());
}

function parseCsv(csvText) {
  const lines = csvText
    .split(/\r\n|\n|\r/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  if (lines.length === 0) return { header: [], rows: [] };

  const header = parseCsvLine(lines[0]).map((h) => h.toLowerCase());
  const rows = lines.slice(1).map((line) => parseCsvLine(line));
  return { header, rows };
}

app.post('/api/finance/import-csv', (req, res) => {
  const { csv } = req.body || {};
  if (!csv || typeof csv !== 'string') {
    return res.status(400).json({ error: 'csv (string) is required' });
  }

  const { header, rows } = parseCsv(csv);
  const required = ['date', 'description', 'category', 'amount'];
  const missing = required.filter((r) => !header.includes(r));
  if (missing.length > 0) {
    return res.status(400).json({ error: `CSV missing required column(s): ${missing.join(', ')}` });
  }

  const idx = {
    date: header.indexOf('date'),
    description: header.indexOf('description'),
    category: header.indexOf('category'),
    amount: header.indexOf('amount')
  };

  const finance = readFinance();
  let imported = 0;
  const errors = [];

  rows.forEach((row, i) => {
    const amountRaw = row[idx.amount];
    const amount = Number(amountRaw);
    if (row.length === 0 || row.every((f) => f === '')) return; // skip blank rows
    if (Number.isNaN(amount)) {
      errors.push(`Row ${i + 2}: invalid amount "${amountRaw}"`);
      return;
    }
    finance.transactions.push({
      id: makeId(),
      date: row[idx.date] || new Date().toISOString().slice(0, 10),
      description: row[idx.description] || '(no description)',
      category: row[idx.category] || 'Uncategorized',
      amount
    });
    imported++;
  });

  writeJSON('finance', finance);
  res.json({ imported, errors });
});

// ---------------------------------------------------------------------------
// Watchlist
// ---------------------------------------------------------------------------

function readWatchlist() {
  const data = readJSON('watchlist');
  if (!Array.isArray(data.symbols)) data.symbols = [];
  return data;
}

app.get('/api/watchlist', (req, res) => {
  res.json(readWatchlist());
});

app.post('/api/watchlist', (req, res) => {
  const { symbol } = req.body || {};
  if (!symbol || typeof symbol !== 'string') {
    return res.status(400).json({ error: 'symbol is required' });
  }
  const normalized = symbol.trim().toUpperCase();
  if (!normalized) {
    return res.status(400).json({ error: 'symbol is required' });
  }
  const watchlist = readWatchlist();
  if (!watchlist.symbols.includes(normalized)) {
    watchlist.symbols.push(normalized);
    writeJSON('watchlist', watchlist);
  }
  res.status(201).json(watchlist);
});

app.delete('/api/watchlist/:symbol', (req, res) => {
  const symbol = req.params.symbol.trim().toUpperCase();
  const watchlist = readWatchlist();
  const before = watchlist.symbols.length;
  watchlist.symbols = watchlist.symbols.filter((s) => s !== symbol);
  if (watchlist.symbols.length === before) {
    return res.status(404).json({ error: 'Symbol not found in watchlist' });
  }
  writeJSON('watchlist', watchlist);
  res.json(watchlist);
});

async function fetchYahooChart(symbol, range = '5d') {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=${range}`;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': 'Mozilla/5.0' }
    });
    clearTimeout(timer);

    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();

    const result = data && data.chart && data.chart.result && data.chart.result[0];
    if (!result) throw new Error('No result in response');

    const meta = result.meta || {};
    const rawCloses = (((result.indicators || {}).quote || [])[0] || {}).close || [];
    const closes = rawCloses.filter((c) => typeof c === 'number');

    const latestClose = typeof meta.regularMarketPrice === 'number'
      ? meta.regularMarketPrice
      : (closes.length ? closes[closes.length - 1] : null);

    // Yesterday's close = second-to-last close in the daily series. The meta
    // only carries chartPreviousClose (close before the whole range), which
    // would overstate the daily change.
    let previousClose = closes.length >= 2 ? closes[closes.length - 2] : null;
    if (previousClose === null) {
      previousClose = typeof meta.previousClose === 'number'
        ? meta.previousClose
        : (typeof meta.chartPreviousClose === 'number' ? meta.chartPreviousClose : null);
    }

    if (latestClose === null || previousClose === null || previousClose === 0) {
      throw new Error('Missing price data');
    }

    const changePercent = ((latestClose - previousClose) / previousClose) * 100;

    return {
      symbol,
      price: latestClose,
      previousClose,
      changePercent,
      closes,
      currency: meta.currency || 'USD',
      error: false
    };
  } catch (err) {
    return { symbol, error: true, message: err.message };
  }
}

function fetchYahooQuote(symbol) {
  return fetchYahooChart(symbol, '5d');
}

app.get('/api/stock-quotes', async (req, res) => {
  const watchlist = readWatchlist();
  if (watchlist.symbols.length === 0) {
    return res.json({ quotes: [] });
  }
  const quotes = await Promise.all(watchlist.symbols.map((s) => fetchYahooQuote(s)));
  res.json({ quotes });
});

// ---------------------------------------------------------------------------
// Market overview (major indices, cached in memory for 10 minutes)
// ---------------------------------------------------------------------------

const MARKET_INDICES = [
  { symbol: '^GSPC', name: 'S&P 500' },
  { symbol: '^IXIC', name: 'Nasdaq' },
  { symbol: '^DJI', name: 'Dow Jones' }
];
const MARKET_CACHE_MS = 10 * 60 * 1000;
let marketCache = { at: 0, payload: null };

app.get('/api/market-overview', async (req, res) => {
  if (marketCache.payload && Date.now() - marketCache.at < MARKET_CACHE_MS) {
    return res.json(marketCache.payload);
  }

  const indices = await Promise.all(MARKET_INDICES.map(async (idx) => {
    const chart = await fetchYahooChart(idx.symbol, '1mo');
    if (chart.error) {
      return { symbol: idx.symbol, name: idx.name, error: true };
    }
    return {
      symbol: idx.symbol,
      name: idx.name,
      price: chart.price,
      changePercent: chart.changePercent,
      closes: chart.closes
    };
  }));

  const payload = { updatedAt: new Date().toISOString(), indices };
  // Only cache when at least one index resolved, so a transient network
  // failure doesn't stick around for 10 minutes.
  if (indices.some((i) => !i.error)) {
    marketCache = { at: Date.now(), payload };
  }
  res.json(payload);
});

// ---------------------------------------------------------------------------
// Overview aggregate (single call powering the Overview landing page)
// ---------------------------------------------------------------------------

app.get('/api/overview', (req, res) => {
  const finance = readFinance();
  const health = readHealth();
  const watchlist = readWatchlist();

  // --- Net worth ---
  const total = finance.assets.reduce((sum, a) => sum + (Number(a.value) || 0), 0);
  const historyFile = readJSON('networth-history');
  const snapshots = (Array.isArray(historyFile.snapshots) ? historyFile.snapshots : [])
    .slice()
    .sort((a, b) => (a.date < b.date ? -1 : 1));
  const today = localDateIso();
  const baseline = snapshots.find((s) => s.date !== today);
  const deltaPct = baseline && Number(baseline.total)
    ? ((total - baseline.total) / Math.abs(baseline.total)) * 100
    : null;

  // --- Spending / income (spending stored as negative amounts) ---
  const now = new Date();
  const thisKey = monthKeyOf(now);
  const lastKey = monthKeyOf(new Date(now.getFullYear(), now.getMonth() - 1, 1));
  let spendThis = 0;
  let spendLast = 0;
  let incomeThis = 0;
  finance.transactions.forEach((t) => {
    const amt = Number(t.amount) || 0;
    const key = (t.date || '').slice(0, 7);
    if (key === thisKey && amt < 0) spendThis += Math.abs(amt);
    if (key === lastKey && amt < 0) spendLast += Math.abs(amt);
    if (key === thisKey && amt > 0) incomeThis += amt;
  });

  // --- Workouts ---
  const workouts = health.workouts || [];
  const daysWithWorkout = new Set(workouts.map((w) => w.date));
  let streak = 0;
  const cursor = new Date();
  // A missing workout today shouldn't break the streak yet - start counting
  // from yesterday in that case.
  if (!daysWithWorkout.has(localDateIso(cursor))) {
    cursor.setDate(cursor.getDate() - 1);
  }
  while (daysWithWorkout.has(localDateIso(cursor))) {
    streak++;
    cursor.setDate(cursor.getDate() - 1);
  }
  const startOfWeek = new Date(now);
  startOfWeek.setDate(now.getDate() - ((now.getDay() + 6) % 7)); // Monday
  startOfWeek.setHours(0, 0, 0, 0);
  const weekWorkouts = workouts.filter((w) => new Date(w.date) >= startOfWeek);

  const lastRunFile = exists('last-run') ? readJSON('last-run') : {};

  res.json({
    netWorth: { total, history: snapshots, deltaPct },
    spending: { thisMonth: spendThis, lastMonth: spendLast },
    income: { thisMonth: incomeThis },
    workouts: {
      streak,
      thisWeekCount: weekWorkouts.length,
      thisWeekMinutes: weekWorkouts.reduce((s, w) => s + (Number(w.duration_min) || 0), 0)
    },
    watchlistCount: watchlist.symbols.length,
    lastResearchRun: lastResearchRun || lastRunFile.finishedAt || null
  });
});

// ---------------------------------------------------------------------------
// Health
// ---------------------------------------------------------------------------

function readHealth() {
  const data = readJSON('health');
  if (!Array.isArray(data.workouts)) data.workouts = [];
  return data;
}

// ---------------------------------------------------------------------------
// Google Health (Google Fit REST API) integration
//
// Google's on-device "Health Connect" store has no server-callable API, so
// syncing to a Node backend goes through the Google Fitness REST API
// instead (fitness.googleapis.com) - the same cloud API that Health
// Connect-compatible apps sync into. Requires a Google Cloud OAuth2 client;
// credentials live in data/google-credentials.json (gitignored, saved via
// the Health section's "Connect Google Health" modal) or the
// GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET env vars, which take precedence.
// ---------------------------------------------------------------------------

const GOOGLE_CRED_PATH = path.join(__dirname, 'data', 'google-credentials.json');
const GOOGLE_FIT_SCOPE = 'https://www.googleapis.com/auth/fitness.activity.read';

function loadGoogleCredentials() {
  const envId = process.env.GOOGLE_CLIENT_ID;
  const envSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (envId && envSecret) {
    return {
      clientId: envId,
      clientSecret: envSecret,
      redirectUri: process.env.GOOGLE_REDIRECT_URI || `http://localhost:${PORT}/auth/google/callback`
    };
  }
  if (fs.existsSync(GOOGLE_CRED_PATH)) {
    try {
      const raw = JSON.parse(fs.readFileSync(GOOGLE_CRED_PATH, 'utf8'));
      if (raw.clientId && raw.clientSecret) {
        return {
          clientId: raw.clientId,
          clientSecret: raw.clientSecret,
          redirectUri: raw.redirectUri || `http://localhost:${PORT}/auth/google/callback`
        };
      }
    } catch (err) {
      console.error('[google-health] Failed to read data/google-credentials.json:', err.message);
    }
  }
  return null;
}

function escapeHtmlServer(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function resultPage(title, message, { success = true, autoRedirect = true } = {}) {
  const accent = success ? '#0ca30c' : '#e66767';
  const redirectScript = autoRedirect
    ? `<script>setTimeout(function(){ window.location.href = '/'; }, 2500);</script>`
    : '';
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escapeHtmlServer(title)}</title>
<style>
  body{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;background:#0d0d0d;color:#fff;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:20px;box-sizing:border-box}
  .card{background:#1a1a19;border:1px solid rgba(255,255,255,0.1);border-radius:12px;padding:32px 40px;max-width:460px;text-align:center}
  h1{font-size:19px;color:${accent};margin:0 0 12px}
  p{color:#c3c2b7;font-size:14px;line-height:1.6}
  a{color:#3987e5;text-decoration:none}
</style></head>
<body><div class="card"><h1>${escapeHtmlServer(title)}</h1><p>${escapeHtmlServer(message)}</p>
<p><a href="/">Return to dashboard</a></p></div>${redirectScript}</body></html>`;
}

async function exchangeGoogleCode(creds, code) {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: creds.clientId,
      client_secret: creds.clientSecret,
      redirect_uri: creds.redirectUri,
      grant_type: 'authorization_code'
    })
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error_description || data.error || 'Google token exchange failed');
  }
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token || null,
    expiresIn: data.expires_in
  };
}

async function refreshGoogleToken(creds, refreshToken) {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: creds.clientId,
      client_secret: creds.clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token'
    })
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error_description || data.error || 'Google token refresh failed');
  }
  return { accessToken: data.access_token, expiresIn: data.expires_in };
}

async function ensureValidGoogleAccessToken() {
  const creds = loadGoogleCredentials();
  if (!creds) throw new Error('Google Health credentials are not configured yet.');
  const store = readJSON('google-health');
  if (!store.connected || !store.refreshToken) {
    throw new Error('Not connected to Google Health yet.');
  }
  if (store.accessToken && store.expiresAt && store.expiresAt - Date.now() > 60000) {
    return store.accessToken;
  }
  const refreshed = await refreshGoogleToken(creds, store.refreshToken);
  store.accessToken = refreshed.accessToken;
  store.expiresAt = Date.now() + refreshed.expiresIn * 1000;
  writeJSON('google-health', store);
  return store.accessToken;
}

// Maps Google Fit numeric activity type codes to this app's workout
// categories (strength/cardio/hiit/yoga/core). Unmapped codes default to
// cardio, the broadest bucket. Reference: Google Fit activity type table.
const GOOGLE_ACTIVITY_TYPE_MAP = {
  1: 'cardio', 7: 'cardio', 8: 'cardio', 9: 'cardio', 15: 'cardio', 16: 'cardio',
  17: 'cardio', 18: 'cardio', 19: 'cardio', 25: 'cardio', 35: 'cardio', 40: 'cardio',
  53: 'cardio', 54: 'cardio', 56: 'cardio', 57: 'cardio', 58: 'cardio', 61: 'cardio',
  62: 'cardio', 64: 'cardio', 65: 'cardio', 67: 'cardio', 68: 'cardio', 77: 'cardio',
  78: 'cardio', 82: 'cardio', 83: 'cardio', 84: 'cardio', 88: 'cardio', 93: 'cardio',
  94: 'cardio', 95: 'cardio',
  20: 'strength', 41: 'strength', 47: 'strength', 80: 'strength', 97: 'strength',
  21: 'core', 39: 'core',
  22: 'hiit', 42: 'hiit', 46: 'hiit', 117: 'hiit',
  45: 'yoga', 49: 'yoga', 108: 'yoga', 109: 'yoga'
};

function mapGoogleActivityType(typeCode) {
  return GOOGLE_ACTIVITY_TYPE_MAP[typeCode] || 'cardio';
}

/**
 * Pulls Google Fit sessions from the last 30 days and merges any not
 * already imported (deduped by a `google:<sessionId>` sourceId tag on the
 * workout record) into data/health.json.
 */
async function syncGoogleFitWorkouts() {
  const accessToken = await ensureValidGoogleAccessToken();
  const now = Date.now();
  const startMillis = now - 30 * 24 * 60 * 60 * 1000;

  const url = new URL('https://www.googleapis.com/fitness/v1/users/me/sessions');
  url.searchParams.set('startTime', new Date(startMillis).toISOString());
  url.searchParams.set('endTime', new Date(now).toISOString());

  const res = await fetch(url.toString(), {
    headers: { Authorization: `Bearer ${accessToken}` }
  });
  if (!res.ok) {
    throw new Error(`Google Fit API error (HTTP ${res.status})`);
  }
  const data = await res.json();
  const sessions = Array.isArray(data.session) ? data.session : [];

  const health = readHealth();
  const existingSourceIds = new Set(
    health.workouts.filter((w) => w.sourceId).map((w) => w.sourceId)
  );

  let imported = 0;
  sessions.forEach((session) => {
    const sourceId = `google:${session.id}`;
    if (existingSourceIds.has(sourceId)) return;
    const startMs = Number(session.startTimeMillis);
    const endMs = Number(session.endTimeMillis);
    if (!startMs || !endMs || endMs <= startMs) return;

    health.workouts.push({
      id: makeId(),
      date: localDateIso(new Date(startMs)),
      type: mapGoogleActivityType(session.activityType),
      duration_min: Math.round((endMs - startMs) / 60000),
      calories: null,
      notes: session.name ? `Synced from Google Fit: ${session.name}` : 'Synced from Google Fit',
      sourceId
    });
    imported++;
  });

  if (imported > 0) {
    writeJSON('health', health);
  }

  const store = readJSON('google-health');
  store.lastSyncAt = new Date().toISOString();
  store.lastSyncCount = imported;
  writeJSON('google-health', store);

  return { imported, total: sessions.length };
}

app.post('/api/google-health/credentials', (req, res) => {
  const { clientId, clientSecret } = req.body || {};
  if (!clientId || !clientSecret || typeof clientId !== 'string' || typeof clientSecret !== 'string') {
    return res.status(400).json({ error: 'clientId and clientSecret are required' });
  }
  fs.mkdirSync(path.dirname(GOOGLE_CRED_PATH), { recursive: true });
  fs.writeFileSync(GOOGLE_CRED_PATH, JSON.stringify({
    clientId: clientId.trim(),
    clientSecret: clientSecret.trim(),
    redirectUri: `http://localhost:${PORT}/auth/google/callback`
  }, null, 2), 'utf8');
  res.json({ saved: true });
});

app.get('/api/google-health/status', (req, res) => {
  const creds = loadGoogleCredentials();
  const store = readJSON('google-health');
  res.json({
    configured: !!creds,
    connected: !!(store.connected && store.refreshToken),
    connectedAt: store.connectedAt || null,
    lastSyncAt: store.lastSyncAt || null,
    lastSyncCount: store.lastSyncCount
  });
});

app.post('/api/google-health/sync', async (req, res) => {
  const store = readJSON('google-health');
  if (!store.connected || !store.refreshToken) {
    return res.status(401).json({ error: 'Not connected to Google Health yet.' });
  }
  try {
    const result = await syncGoogleFitWorkouts();
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/google-health/disconnect', (req, res) => {
  writeJSON('google-health', {
    connected: false,
    accessToken: null,
    refreshToken: null,
    expiresAt: null,
    connectedAt: null,
    lastSyncAt: null,
    lastSyncCount: null
  });
  res.json({ disconnected: true });
});

app.get('/auth/google', (req, res) => {
  const creds = loadGoogleCredentials();
  if (!creds) {
    return res.status(400).send(resultPage(
      'Google Health is not configured yet',
      'Save your Google OAuth Client ID and Secret in the Connect Google Health modal first, then try again.',
      { success: false, autoRedirect: false }
    ));
  }
  const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  authUrl.searchParams.set('client_id', creds.clientId);
  authUrl.searchParams.set('redirect_uri', creds.redirectUri);
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('scope', GOOGLE_FIT_SCOPE);
  authUrl.searchParams.set('access_type', 'offline');
  authUrl.searchParams.set('prompt', 'consent');
  res.redirect(authUrl.toString());
});

app.get('/auth/google/callback', async (req, res) => {
  const { code, error } = req.query;
  if (error) {
    return res.send(resultPage('Authorization cancelled', `Google reported: ${error}`, { success: false }));
  }
  const creds = loadGoogleCredentials();
  if (!creds || !code) {
    return res.status(400).send(resultPage(
      'Connection failed',
      'Missing Google credentials or authorization code. Please try connecting again.',
      { success: false }
    ));
  }
  try {
    const tokens = await exchangeGoogleCode(creds, code);
    const previous = readJSON('google-health');
    writeJSON('google-health', {
      connected: true,
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken || previous.refreshToken || null,
      expiresAt: Date.now() + tokens.expiresIn * 1000,
      connectedAt: new Date().toISOString(),
      lastSyncAt: null,
      lastSyncCount: null
    });
    const syncResult = await syncGoogleFitWorkouts();
    res.send(resultPage(
      'Connected to Google Health',
      `Imported ${syncResult.imported} workout(s) from the last 30 days.`,
      { success: true }
    ));
  } catch (err) {
    console.error('[google-health] OAuth callback failed:', err.message);
    res.status(500).send(resultPage('Connection failed', err.message, { success: false }));
  }
});

app.get('/api/health', (req, res) => {
  res.json(readHealth());
});

app.post('/api/health/workouts', (req, res) => {
  const { date, type, duration_min, calories, notes } = req.body || {};
  const durationNum = Number(duration_min);
  if (!type || typeof type !== 'string') {
    return res.status(400).json({ error: 'type is required' });
  }
  if (Number.isNaN(durationNum) || durationNum <= 0) {
    return res.status(400).json({ error: 'duration_min must be a positive number' });
  }
  const health = readHealth();
  const workout = {
    id: makeId(),
    date: date || new Date().toISOString().slice(0, 10),
    type,
    duration_min: durationNum,
    calories: calories === undefined || calories === null || calories === '' ? null : Number(calories),
    notes: notes || ''
  };
  health.workouts.push(workout);
  writeJSON('health', health);
  res.status(201).json(workout);
});

app.delete('/api/health/workouts/:id', (req, res) => {
  const { id } = req.params;
  const health = readHealth();
  const before = health.workouts.length;
  health.workouts = health.workouts.filter((w) => w.id !== id);
  if (health.workouts.length === before) {
    return res.status(404).json({ error: 'Workout not found' });
  }
  writeJSON('health', health);
  res.json({ deleted: true });
});

// ---------------------------------------------------------------------------
// Startup
// ---------------------------------------------------------------------------

// Nightly researcher run at 04:30 local time.
cron.schedule('30 4 * * *', () => {
  runResearcher('scheduled 04:30');
});
nextScheduledRun = computeNextScheduledRun();

app.listen(PORT, () => {
  console.log(`Personal dashboard running at http://localhost:${PORT}`);
  console.log(`Nightly researcher scheduled for 04:30 local time (next run: ${nextScheduledRun})`);

  // Keep the net-worth trend building up day by day.
  recordNetWorthSnapshot();

  if (!exists('ai')) {
    console.log('No existing data/ai.json found - kicking off an initial researcher run...');
    runResearcher('initial startup (no data found)');
  } else {
    // Catch up if the machine was asleep at the scheduled 04:30 run.
    const lastRun = exists('last-run') ? readJSON('last-run') : {};
    const ageMs = lastRun.finishedAt ? Date.now() - new Date(lastRun.finishedAt).getTime() : Infinity;
    if (ageMs > 20 * 60 * 60 * 1000) {
      console.log('Data is more than 20 hours old - kicking off a catch-up researcher run...');
      runResearcher('startup catch-up (stale data)');
    }
  }
});
