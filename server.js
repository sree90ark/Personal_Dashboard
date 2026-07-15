'use strict';

/**
 * server.js
 * Express server for the personal dashboard. Serves the static frontend
 * from /public and exposes a REST API backed by JSON files in /data.
 */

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
