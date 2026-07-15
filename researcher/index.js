'use strict';

/**
 * researcher/index.js
 * Standalone script (run via `node researcher/index.js` or `npm run research`)
 * that pulls AI news, stock/market news, motivational quotes, and health
 * suggestions from free sources with no API keys, and writes results into
 * /data/*.json. Every external source is wrapped in try/catch so a single
 * failure never kills the whole run.
 */

const path = require('path');
const Parser = require('rss-parser');
const { readJSON, writeJSON } = require('../lib/store');
const {
  HN_QUERIES,
  AI_RSS_FEEDS,
  AI_RESOURCES,
  STOCK_RSS_FEEDS,
  ZENQUOTES_URL,
  MOTIVATION_RESOURCES,
  HEALTH_TIPS
} = require('./sources');

const rssParser = new Parser({
  headers: { 'User-Agent': 'Mozilla/5.0 (personal-dashboard researcher)' },
  timeout: 10000
});

const sourceStatus = {};

function markOk(name) {
  sourceStatus[name] = 'ok';
}
function markError(name, err) {
  sourceStatus[name] = 'error';
  console.error(`  [!] ${name} failed: ${err && err.message ? err.message : err}`);
}

async function fetchWithTimeout(url, opts = {}, timeoutMs = 10000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...opts, signal: controller.signal });
    return res;
  } finally {
    clearTimeout(timer);
  }
}

// ---------------------------------------------------------------------------
// Deterministic "random" helpers seeded by date, so daily picks are stable
// across multiple runs on the same day but change day to day.
// ---------------------------------------------------------------------------

function dateSeed(date = new Date()) {
  const y = date.getUTCFullYear();
  const m = date.getUTCMonth() + 1;
  const d = date.getUTCDate();
  return y * 10000 + m * 100 + d;
}

function mulberry32(seed) {
  let a = seed;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function seededShuffle(array, seed) {
  const rng = mulberry32(seed);
  const copy = array.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function seededPick(array, count, seed) {
  if (array.length === 0) return [];
  return seededShuffle(array, seed).slice(0, Math.min(count, array.length));
}

// ---------------------------------------------------------------------------
// Dedup helper: lowercase, first 60 chars of title
// ---------------------------------------------------------------------------

function titleKey(title) {
  return (title || '').toLowerCase().trim().slice(0, 60);
}

function dedupeByTitle(items) {
  const seen = new Set();
  const out = [];
  for (const item of items) {
    const key = titleKey(item.title);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

function sortByPublishedDesc(items) {
  return items.slice().sort((a, b) => {
    const ta = a.publishedAt ? new Date(a.publishedAt).getTime() : 0;
    const tb = b.publishedAt ? new Date(b.publishedAt).getTime() : 0;
    return tb - ta;
  });
}

// ---------------------------------------------------------------------------
// Ollama (optional, graceful)
// ---------------------------------------------------------------------------

async function checkOllama() {
  try {
    const res = await fetchWithTimeout('http://localhost:11434/api/tags', {}, 2000);
    if (!res.ok) return { available: false, model: null };
    const data = await res.json();
    const models = Array.isArray(data.models) ? data.models : [];
    if (models.length === 0) return { available: false, model: null };
    return { available: true, model: models[0].name };
  } catch (err) {
    return { available: false, model: null };
  }
}

async function ollamaGenerate(model, prompt) {
  try {
    const res = await fetchWithTimeout(
      'http://localhost:11434/api/generate',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // keep_alive holds the model in memory between the two briefing calls;
        // the generous timeout covers cold model load on CPU.
        body: JSON.stringify({ model, prompt, stream: false, keep_alive: '10m' })
      },
      180000
    );
    if (!res.ok) return null;
    const data = await res.json();
    return (data && data.response) ? data.response.trim() : null;
  } catch (err) {
    console.error('  [!] Ollama generate failed:', err.message);
    return null;
  }
}

// ---------------------------------------------------------------------------
// AI news
// ---------------------------------------------------------------------------

async function fetchHackerNews() {
  const results = [];
  for (const q of HN_QUERIES) {
    try {
      const res = await fetchWithTimeout(q.url, {}, 10000);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const hits = Array.isArray(data.hits) ? data.hits : [];
      for (const hit of hits) {
        const url = hit.url || `https://news.ycombinator.com/item?id=${hit.objectID}`;
        results.push({
          title: hit.title || hit.story_title || '(untitled)',
          url,
          source: 'Hacker News',
          points: hit.points || 0,
          publishedAt: hit.created_at || null
        });
      }
      markOk(`Hacker News (${q.label})`);
      console.log(`  [ok] Hacker News (${q.label}): ${hits.length} hits`);
    } catch (err) {
      markError(`Hacker News (${q.label})`, err);
    }
  }
  return results;
}

async function fetchRssFeed(name, url, take) {
  const items = [];
  try {
    const feed = await rssParser.parseURL(url);
    const entries = (feed.items || []).slice(0, take);
    for (const entry of entries) {
      items.push({
        title: entry.title || '(untitled)',
        url: entry.link || entry.guid || '',
        source: name,
        points: null,
        publishedAt: entry.isoDate || entry.pubDate || null
      });
    }
    markOk(name);
    console.log(`  [ok] ${name}: ${entries.length} items`);
  } catch (err) {
    markError(name, err);
  }
  return items;
}

async function buildAiNews() {
  console.log('Fetching AI news...');
  const hn = await fetchHackerNews();

  let rssItems = [];
  for (const feed of AI_RSS_FEEDS) {
    const items = await fetchRssFeed(feed.name, feed.url, feed.take);
    rssItems = rssItems.concat(items);
  }

  const combined = dedupeByTitle(sortByPublishedDesc(hn.concat(rssItems))).slice(0, 30);
  return combined;
}

// ---------------------------------------------------------------------------
// Stock / market news
// ---------------------------------------------------------------------------

const TICKER_REGEX = /\$([A-Z]{1,5})\b|\((?:NASDAQ|NYSE):\s*([A-Z]{1,5})\)/g;

function extractTickers(text) {
  const found = new Set();
  let match;
  TICKER_REGEX.lastIndex = 0;
  while ((match = TICKER_REGEX.exec(text)) !== null) {
    const sym = match[1] || match[2];
    if (sym) found.add(sym.toUpperCase());
  }
  return Array.from(found);
}

async function buildStockNews() {
  console.log('Fetching stock/market news...');
  let items = [];
  for (const feed of STOCK_RSS_FEEDS) {
    const feedItems = await fetchRssFeed(feed.name, feed.url, feed.take);
    items = items.concat(feedItems);
  }

  const combined = dedupeByTitle(sortByPublishedDesc(items)).slice(0, 25);

  const tickerCounts = {};
  for (const item of combined) {
    const tickers = extractTickers(item.title);
    for (const t of tickers) {
      tickerCounts[t] = (tickerCounts[t] || 0) + 1;
    }
  }
  const trendingTickers = Object.keys(tickerCounts).sort(
    (a, b) => tickerCounts[b] - tickerCounts[a]
  );

  const suggestions = buildSuggestions(trendingTickers, combined);

  return { items: combined, trendingTickers, suggestions };
}

function buildSuggestions(trendingTickers, headlines) {
  const disclaimer =
    'This is not financial advice. It is an automatically generated research prompt based on public news mentions. Always do your own research before making any investment decision.';
  const suggestions = [];

  if (trendingTickers.length > 0) {
    for (const ticker of trendingTickers.slice(0, 3)) {
      suggestions.push({
        idea: `${ticker} has appeared frequently in today's market headlines — consider researching recent news, earnings, and analyst sentiment.`,
        basedOn: `Ticker mentions in ${headlines.filter((h) => extractTickers(h.title).includes(ticker)).length} headline(s)`,
        disclaimer
      });
    }
  }

  suggestions.push({
    idea: 'Review sector-wide news themes today (e.g., rate decisions, earnings season, macro data) and consider how they might affect your existing holdings.',
    basedOn: 'General market news volume and themes from today\'s aggregated headlines',
    disclaimer
  });

  suggestions.push({
    idea: 'Check your watchlist against today\'s biggest movers to see whether any position needs a closer look.',
    basedOn: 'Watchlist and quote data available in the Stocks section',
    disclaimer
  });

  if (suggestions.length < 3) {
    suggestions.push({
      idea: 'Consider diversifying research beyond headline-driven names — look into index funds or ETFs as a baseline comparison.',
      basedOn: 'General best-practice heuristic, not derived from today\'s headlines',
      disclaimer
    });
  }

  return suggestions.slice(0, 5);
}

// ---------------------------------------------------------------------------
// Motivation
// ---------------------------------------------------------------------------

async function fetchZenQuotes() {
  try {
    const res = await fetchWithTimeout(ZENQUOTES_URL, {}, 20000);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (!Array.isArray(data)) throw new Error('Unexpected ZenQuotes response shape');
    const mapped = data.slice(0, 5).map((q) => ({
      text: q.q || '',
      author: q.a || 'Unknown'
    })).filter((q) => q.text);
    markOk('ZenQuotes');
    console.log(`  [ok] ZenQuotes: ${mapped.length} quotes`);
    return mapped;
  } catch (err) {
    markError('ZenQuotes', err);
    return [];
  }
}

async function buildMotivation(seed) {
  console.log('Building motivation section...');
  const library = readJSON('quotes-library');
  const libraryQuotes = library.quotes || [];
  const dailyPicks = seededPick(libraryQuotes, 5, seed).map((q) => ({
    text: q.text,
    author: q.author,
    source: 'library'
  }));

  const zenQuotes = (await fetchZenQuotes()).map((q) => ({
    text: q.text,
    author: q.author,
    source: 'ZenQuotes'
  }));

  return dailyPicks.concat(zenQuotes);
}

// ---------------------------------------------------------------------------
// Health suggestions
// ---------------------------------------------------------------------------

function buildHealthSuggestions(seed) {
  console.log('Building health suggestions...');
  const library = readJSON('workout-library');
  const workouts = library.workouts || [];

  if (workouts.length === 0) {
    return { workoutOfTheDay: null, alternates: [], tip: null };
  }

  const shuffled = seededShuffle(workouts, seed);
  const workoutOfTheDay = shuffled[0];
  const alternates = shuffled.slice(1, 4);

  const tipIndex = seed % HEALTH_TIPS.length;
  const tip = HEALTH_TIPS[tipIndex];

  markOk('Workout library');
  return { workoutOfTheDay, alternates, tip };
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function run() {
  const startedAt = new Date();
  console.log(`\n=== Researcher run starting at ${startedAt.toISOString()} ===`);

  const seed = dateSeed(startedAt);

  const ollamaInfo = await checkOllama();
  if (ollamaInfo.available) {
    console.log(`  [ok] Ollama available with model "${ollamaInfo.model}"`);
    markOk('Ollama');
  } else {
    console.log('  [--] Ollama not available, skipping AI-generated briefings');
  }

  // AI section
  let aiItems = [];
  try {
    aiItems = await buildAiNews();
  } catch (err) {
    markError('AI news aggregation', err);
  }

  let aiBriefing = null;
  if (ollamaInfo.available && aiItems.length > 0) {
    const top10 = aiItems.slice(0, 10).map((i) => `- ${i.title}`).join('\n');
    const prompt = `Summarize the following AI news headlines in exactly 3 sentences, written as a friendly daily briefing:\n\n${top10}`;
    aiBriefing = await ollamaGenerate(ollamaInfo.model, prompt);
  }

  writeJSON('ai', {
    updatedAt: new Date().toISOString(),
    items: aiItems,
    resources: AI_RESOURCES,
    briefing: aiBriefing,
    briefingModel: aiBriefing ? ollamaInfo.model : null
  });
  console.log(`Wrote data/ai.json (${aiItems.length} items)`);

  // Stocks section
  let stockData = { items: [], trendingTickers: [], suggestions: [] };
  try {
    stockData = await buildStockNews();
  } catch (err) {
    markError('Stock news aggregation', err);
  }

  let stockBriefing = null;
  if (ollamaInfo.available && stockData.items.length > 0) {
    const top10 = stockData.items.slice(0, 10).map((i) => `- ${i.title}`).join('\n');
    const prompt = `Summarize the following stock market headlines in exactly 3 sentences, as a neutral market summary. Do not give investment advice:\n\n${top10}`;
    stockBriefing = await ollamaGenerate(ollamaInfo.model, prompt);
  }

  writeJSON('stocks', {
    updatedAt: new Date().toISOString(),
    items: stockData.items,
    trendingTickers: stockData.trendingTickers,
    suggestions: stockData.suggestions,
    briefing: stockBriefing,
    briefingModel: stockBriefing ? ollamaInfo.model : null
  });
  console.log(`Wrote data/stocks.json (${stockData.items.length} items, ${stockData.trendingTickers.length} tickers)`);

  // Motivation section
  let motivationQuotes = [];
  try {
    motivationQuotes = await buildMotivation(seed);
  } catch (err) {
    markError('Motivation aggregation', err);
  }

  writeJSON('motivation', {
    updatedAt: new Date().toISOString(),
    quotes: motivationQuotes,
    resources: MOTIVATION_RESOURCES
  });
  console.log(`Wrote data/motivation.json (${motivationQuotes.length} quotes)`);

  // Health suggestions section
  let healthData = { workoutOfTheDay: null, alternates: [], tip: null };
  try {
    healthData = buildHealthSuggestions(seed);
  } catch (err) {
    markError('Health suggestions aggregation', err);
  }

  writeJSON('health-suggestions', {
    updatedAt: new Date().toISOString(),
    workoutOfTheDay: healthData.workoutOfTheDay,
    alternates: healthData.alternates,
    tip: healthData.tip
  });
  console.log('Wrote data/health-suggestions.json');

  const finishedAt = new Date();
  writeJSON('last-run', {
    finishedAt: finishedAt.toISOString(),
    sources: sourceStatus
  });

  console.log(`=== Researcher run finished at ${finishedAt.toISOString()} (${(finishedAt - startedAt) / 1000}s) ===\n`);
}

if (require.main === module) {
  run().catch((err) => {
    console.error('Fatal error in researcher run:', err);
    process.exitCode = 1;
  });
}

module.exports = { run };
