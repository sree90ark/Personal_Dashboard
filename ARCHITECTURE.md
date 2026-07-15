# Personal Dashboard - Architecture & Design

## System Overview

Personal Dashboard is a local, privacy-first personal information management system that aggregates AI news, stock market data, personal finance tracking, wellness motivation, and health metrics. All data is stored locally as JSON files with no external dependencies or API keys required (except free public APIs).

## Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                     CLIENT BROWSER (Localhost:3000)              │
├─────────────────────────────────────────────────────────────────┤
│                                                                   │
│  ┌────────────────────────────────────────────────────────────┐ │
│  │              Single Page Application (SPA)                  │ │
│  ├────────────────────────────────────────────────────────────┤ │
│  │ • Vanilla JS (no framework)                                 │ │
│  │ • 6 Sections: Overview, AI, Finance, Stocks, Motivation, Health
│  │ • Chart.js for visualizations                              │ │
│  │ • Responsive dark theme                                    │ │
│  └────────────────────────────────────────────────────────────┘ │
│                           ↕ (HTTP REST)                          │
└─────────────────────────────────────────────────────────────────┘
                              ↓
┌─────────────────────────────────────────────────────────────────┐
│                    EXPRESS.JS SERVER (Node.js)                  │
├─────────────────────────────────────────────────────────────────┤
│                                                                   │
│  ┌──────────────────────────────────────────────────────────┐  │
│  │              Core Services                               │  │
│  ├──────────────────────────────────────────────────────────┤  │
│  │ 1. Static File Server (/public) → Frontend assets        │  │
│  │ 2. REST API Routes:                                      │  │
│  │    • GET /api/section/:name → Research-backed data      │  │
│  │    • GET /api/status → Researcher status                │  │
│  │    • POST /api/refresh → Trigger researcher             │  │
│  │    • Finance API → CRUD operations on assets/txns       │  │
│  │    • Watchlist API → Stock symbol management            │  │
│  │    • Health API → Workout logging                       │  │
│  │    • Market API → Index data (S&P 500, Nasdaq, etc.)   │  │
│  │ 3. Researcher Orchestration (node-cron + child process) │  │
│  │ 4. Networth Tracking (daily snapshots)                  │  │
│  └──────────────────────────────────────────────────────────┘  │
│                                                                   │
│  ┌──────────────────────────────────────────────────────────┐  │
│  │         Data Persistence (JSON Files in /data)           │  │
│  ├──────────────────────────────────────────────────────────┤  │
│  │ • ai.json (news, briefing)                               │  │
│  │ • stocks.json (market news, suggestions)                │  │
│  │ • motivation.json (quotes)                               │  │
│  │ • health-suggestions.json (workouts, tips)              │  │
│  │ • finance.json (assets, transactions)                   │  │
│  │ • watchlist.json (tracked symbols)                      │  │
│  │ • health.json (logged workouts)                         │  │
│  │ • networth-history.json (snapshots)                     │  │
│  │ • last-run.json (researcher status)                     │  │
│  │ • quotes-library.json, workout-library.json             │  │
│  └──────────────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────────────┘
                              ↓ (Free Public APIs)
┌─────────────────────────────────────────────────────────────────┐
│                  DATA AGGREGATION LAYER                         │
│                    (Standalone Researcher)                      │
├─────────────────────────────────────────────────────────────────┤
│                                                                   │
│  ┌──────────────────────────┐  ┌──────────────────────────┐    │
│  │   News Aggregators       │  │  Market Data Providers   │    │
│  ├──────────────────────────┤  ├──────────────────────────┤    │
│  │ • Hacker News (Algolia)  │  │ • Yahoo Finance API      │    │
│  │ • Google News RSS        │  │ • Market Indices (S&P500)│    │
│  │ • MIT Tech Review RSS    │  │ • Historical closes      │    │
│  │ • The Verge RSS          │  │                          │    │
│  └──────────────────────────┘  └──────────────────────────┘    │
│                                                                   │
│  ┌──────────────────────────┐  ┌──────────────────────────┐    │
│  │  Motivation & Wellness   │  │  Local AI Enhancement    │    │
│  ├──────────────────────────┤  ├──────────────────────────┤    │
│  │ • ZenQuotes API          │  │ • Ollama (llama3.2:3b)   │    │
│  │ • Bundled quote library  │  │ • Generates briefings    │    │
│  │ • Bundled workout DB     │  │ • Summarizes headlines   │    │
│  │                          │  │ • No external costs      │    │
│  └──────────────────────────┘  └──────────────────────────┘    │
│                                                                   │
└─────────────────────────────────────────────────────────────────┘
```

## Data Flow

### 1. Researcher Pipeline (runs daily at 04:30 or on-demand)

```
Researcher Start
    ↓
┌─ Check Ollama Availability
│
├─ Fetch AI News:
│  ├─ Hacker News (Algolia) → 30 items
│  ├─ 3 RSS feeds → 20-30 items
│  └─ Deduplicate & sort → data/ai.json
│
├─ Fetch Market News:
│  ├─ Yahoo Finance RSS
│  ├─ CNBC Markets RSS
│  ├─ MarketWatch RSS
│  └─ Extract tickers → data/stocks.json
│
├─ Fetch Motivation:
│  ├─ ZenQuotes API
│  ├─ Seeded pick from bundled library
│  └─ Store → data/motivation.json
│
├─ Fetch Health:
│  ├─ Seeded pick from workout library
│  ├─ Daily health tip
│  └─ Store → data/health-suggestions.json
│
├─ (Optional) Generate Briefings via Ollama:
│  ├─ Summarize top 10 AI headlines
│  ├─ Summarize top 10 market headlines
│  └─ Store in briefing field
│
└─ Write data/last-run.json with status
```

### 2. Finance Workflow

```
User Action (Manual Entry / CSV Import / Asset Change)
    ↓
POST /api/finance/assets | transactions | import-csv
    ↓
Update finance.json
    ↓
Call recordNetWorthSnapshot()
    ↓
Compute total assets
    ↓
Upsert today's entry in networth-history.json
    ↓
Return response to client
    ↓
Frontend refreshes (charts, KPIs)
```

### 3. Frontend Lazy Load

```
User clicks section
    ↓
Check cache
    ↓
(if empty) Fetch from API
    ↓
Store in memory cache
    ↓
Render charts & data
    ↓
Attach event handlers (forms, delete buttons)
```

## Key Components

### Backend (server.js)

**Core responsibilities:**
- Express middleware setup (static files, JSON parsing)
- REST API routing and validation
- Researcher orchestration (fork, guard concurrent runs)
- Data persistence helpers (read/write JSON)
- Cron scheduling (04:30 nightly run)
- Stock quote fetching (Yahoo Finance)
- Market index tracking (S&P 500, Nasdaq, Dow)
- Networth history management

**API Endpoints:**

| Method | Endpoint | Purpose |
|--------|----------|---------|
| GET | `/api/section/:name` | Fetch AI/stocks/motivation/health sections |
| GET | `/api/status` | Researcher status, next scheduled run |
| POST | `/api/refresh` | Trigger immediate researcher run |
| GET | `/api/finance` | All assets and transactions |
| POST | `/api/finance/assets` | Create asset |
| PUT | `/api/finance/assets/:id` | Update asset |
| DELETE | `/api/finance/assets/:id` | Delete asset |
| POST | `/api/finance/transactions` | Create transaction |
| DELETE | `/api/finance/transactions/:id` | Delete transaction |
| POST | `/api/finance/import-csv` | Bulk import transactions |
| GET | `/api/watchlist` | Stock watchlist |
| POST | `/api/watchlist` | Add symbol |
| DELETE | `/api/watchlist/:symbol` | Remove symbol |
| GET | `/api/stock-quotes` | Live prices for watchlist |
| GET | `/api/market-overview` | S&P 500, Nasdaq, Dow data |
| GET | `/api/networth-history` | Historical snapshots |
| GET | `/api/health` | All logged workouts |
| POST | `/api/health/workouts` | Log workout |
| DELETE | `/api/health/workouts/:id` | Delete workout |

### Researcher (researcher/index.js)

**Standalone script that:**
1. Fetches from free sources (no API keys)
2. Deduplicates and normalizes data
3. Uses seeded random (stable daily picks)
4. Optionally calls Ollama for summaries
5. Writes results atomically to JSON
6. Records source status in last-run.json
7. Resilient: every source wrapped in try/catch

**Sources (researcher/sources.js):**
- HN Algolia queries (AI, LLM)
- RSS feed URLs (Google News, MIT Tech, The Verge, Yahoo Finance, CNBC, MarketWatch)
- ZenQuotes API
- Bundled quote and workout libraries
- Static curated resource links

### Frontend (public/)

**Components:**
- `index.html` — Markup (6 sections, forms, chart containers, modals)
- `app.js` — Logic (routing, fetch/cache, form handlers, Chart.js binding, relative time formatting)
- `style.css` — Dark theme (design system variables, responsive layout, sidebar, KPI tiles)

**Key features:**
- Section navigation (sidebar)
- Data caching (per-section)
- Real-time updates (Refresh Now polling)
- Chart rendering (Chart.js, inline SVG sparklines)
- Form validation (client-side)
- HTML escaping (security)
- Relative timestamps ("2 hours ago")
- Responsive design (cards wrap on mobile)

### Data Store (lib/store.js)

Helper functions for:
- `readJSON(filename)` — Read from data/, return default if missing
- `writeJSON(filename, data)` — Write atomically to data/
- `exists(filename)` — Check if file exists
- `makeId()` — Generate short unique IDs

## Design System

All UI follows a strict dark theme with validated color palette:

**Surfaces:**
- Page: `#0d0d0d`
- Surface: `#1a1a19`
- Surface hover: `#222220`

**Text:**
- Primary: `#ffffff`
- Secondary: `#c3c2b7`
- Muted: `#898781`

**Charts (categorical, 8 slots fixed order):**
1. Blue: `#3987e5`
2. Aqua: `#199e70`
3. Yellow: `#c98500`
4. Green: `#008300`
5. Violet: `#9085e9`
6. Red: `#e66767`
7. Magenta: `#d55181`
8. Orange: `#d95926`

**Status (reserved, never used for series):**
- Good: `#0ca30c`
- Bad: `#d03b3b`

All colors validated for CVD safety and 3:1+ contrast.

## Automation

### Windows Setup (Already Installed)

1. **Startup** — `scripts\start-server-hidden.vbs` copied to Startup folder
   - Runs on login
   - Server always available at http://localhost:3000
   
2. **Scheduled Task** — "PersonalDashboard Researcher"
   - Runs daily at 04:30
   - Refreshes all content
   - Independent of server process

### Fallbacks

- In-process node-cron at 04:30 (if server is running)
- Startup catch-up (if data >20 hours old)
- Manual "Refresh Now" button in UI

## Security & Privacy

- **No external databases** — All data in local JSON
- **No API keys** — Uses public/free APIs only
- **No tracking** — No analytics, telemetry, or third-party services
- **Local computation** — Ollama runs locally, not in cloud
- **HTML escaping** — All fetched content sanitized before rendering
- **Read-only sources** — Only fetches, never writes back

## Performance

- **Researcher** — ~40 seconds per run (rate-limited by network I/O)
- **First load** — <1s (cached after fetch)
- **Charts** — Real-time rendering, Chart.js optimized
- **API responses** — <100ms (JSON file reads)
- **Concurrent users** — Single-user only (local machine)

## Extensibility

### Adding a new section

1. Add `data/<name>.json` read/write in server
2. Add GET `/api/<section>` endpoint
3. Add form/chart HTML in index.html
4. Add render function in app.js
5. Add navigation button to sidebar

### Wiring Plaid (Finance)

Replace the "Connect Bank" modal with Plaid SDK:
1. Sign up at plaid.com
2. Load Plaid Link JS
3. On success, exchange token for access token
4. Call server endpoint to fetch accounts/transactions
5. Import into finance.json

### Wiring Fitbit (Health)

Implement OAuth2 redirect:
1. Register app at dev.fitbit.com
2. Implement `/auth/fitbit` callback endpoint
3. Exchange code for access token
4. Call Fitbit API for activity history
5. Sync into health.json

## Testing

- **Unit tests** — Node syntax validation (`node --check`)
- **Integration tests** — Manual browser testing
- **Researcher resilience** — Individual source failures don't break run
- **Empty states** — All sections handle missing data gracefully

## Deployment

For personal use:
1. Clone repository
2. `npm install`
3. `npm start`
4. Navigate to http://localhost:3000

For Windows automation (see README.md):
1. Copy VBS scripts to Startup folder / register scheduled task
2. Server auto-starts at login
3. Researcher runs daily at 04:30

For cloud deployment:
- Remove Windows VBS scripts
- Run `npm start` in background process manager (PM2, systemd, etc.)
- Serve behind reverse proxy (nginx, etc.)
- Consider replacing JSON storage with a real database

## Tech Stack Summary

| Layer | Tech | Rationale |
|-------|------|-----------|
| Backend | Node.js + Express | Lightweight, no build step, great for JSON/REST |
| Frontend | Vanilla JS + Chart.js | No framework overhead, direct DOM control, responsive charts |
| Storage | JSON files | Local, human-readable, easy backup |
| Scheduler | node-cron | In-process, no external dependencies |
| Aggregation | Free APIs (HN, RSS, Yahoo) | No costs, no authentication |
| Enhancement | Ollama (optional) | Local inference, privacy-first summaries |
| Charts | Chart.js | Mature, lightweight, accessible |
| Styling | CSS custom properties | Theme switching, maintainable design system |

## Future Enhancements

- [ ] SQLite for larger datasets
- [ ] Dark/light theme toggle
- [ ] Mobile app (React Native)
- [ ] Plaid / Fitbit / Connected accounts integration
- [ ] Multi-user support
- [ ] Cloud sync (encrypted)
- [ ] Email digest (daily summary)
- [ ] Slack bot integration
- [ ] More news sources (Reddit, Product Hunt)
- [ ] Portfolio backtesting
