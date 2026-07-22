'use strict';

/**
 * lib/store.js
 * Small helper for reading/writing JSON files under the /data directory.
 * Creates /data and files with sensible defaults if missing.
 */

const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, '..', 'data');

// Default shapes for known data files. Used when a file doesn't exist yet.
const DEFAULTS = {
  ai: { updatedAt: null, items: [], resources: [], briefing: null },
  stocks: { updatedAt: null, items: [], trendingTickers: [], suggestions: [], briefing: null },
  motivation: { updatedAt: null, quotes: [], resources: [] },
  'health-suggestions': { updatedAt: null, workoutOfTheDay: null, alternates: [], tip: null },
  finance: { assets: [], transactions: [] },
  watchlist: { symbols: [] },
  health: { workouts: [] },
  'last-run': { finishedAt: null, sources: {} },
  'networth-history': { snapshots: [] },
  'google-health': {
    connected: false,
    accessToken: null,
    refreshToken: null,
    expiresAt: null,
    connectedAt: null,
    lastSyncAt: null,
    lastSyncCount: null
  },
  'quotes-library': { quotes: [] },
  'workout-library': { workouts: [] }
};

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function filePathFor(name) {
  return path.join(DATA_DIR, `${name}.json`);
}

/**
 * Read a JSON data file by logical name (no extension).
 * Returns a deep-cloned default if the file is missing or invalid.
 */
function readJSON(name) {
  ensureDataDir();
  const filePath = filePathFor(name);
  const fallback = DEFAULTS[name] !== undefined ? DEFAULTS[name] : {};

  if (!fs.existsSync(filePath)) {
    return JSON.parse(JSON.stringify(fallback));
  }

  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    if (!raw || !raw.trim()) {
      return JSON.parse(JSON.stringify(fallback));
    }
    return JSON.parse(raw);
  } catch (err) {
    console.error(`[store] Failed to read/parse ${filePath}:`, err.message);
    return JSON.parse(JSON.stringify(fallback));
  }
}

/**
 * Write a JSON data file by logical name (no extension).
 */
function writeJSON(name, data) {
  ensureDataDir();
  const filePath = filePathFor(name);
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
  return data;
}

/**
 * Returns true if the given logical data file exists on disk.
 */
function exists(name) {
  ensureDataDir();
  return fs.existsSync(filePathFor(name));
}

/**
 * Generates a reasonably unique id for list items (assets, transactions, workouts).
 */
function makeId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
}

module.exports = {
  DATA_DIR,
  DEFAULTS,
  ensureDataDir,
  readJSON,
  writeJSON,
  exists,
  makeId
};
