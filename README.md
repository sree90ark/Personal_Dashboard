# Personal Dashboard

A local, single-user personal dashboard: AI news, stock/market news, a personal
finance tracker, daily motivation, and a health/fitness log — all running on
your own machine with no external database and no API keys required.

## Tech stack

- **Backend:** Node.js + Express (CommonJS), `node-cron` for scheduling, `rss-parser` for RSS feeds, and Node's built-in `fetch` for HTTP calls.
- **Frontend:** Plain HTML/CSS/JS single-page app in `/public` (no build step, no framework). Charts via Chart.js (CDN).
- **Storage:** JSON files under `/data`, created automatically at runtime if missing.

## Setup

```
npm install
npm start
```

Then open **http://localhost:3000** in your browser.

On first run, if `data/ai.json` doesn't exist yet, the server automatically
kicks off a researcher run in the background so the dashboard has real data to
show. This can take anywhere from a few seconds to about a minute depending on
your network and which sources respond.

## How the nightly researcher works

While `npm start` is running, `node-cron` schedules a researcher run every day
at **04:30 local time**. It fetches AI news, stock/market news, motivational
quotes, and health/workout suggestions from free sources (Hacker News Algolia
API, RSS feeds, ZenQuotes, plus the bundled quote/workout libraries), and
writes the results to `data/ai.json`, `data/stocks.json`, `data/motivation.json`,
and `data/health-suggestions.json`.

You can also trigger a run manually at any time:

- From the UI: click **Refresh Now** in the header. This calls `POST /api/refresh`,
  which spawns the researcher as a child process (guarded so two runs can't
  overlap), and the UI polls `/api/status` until the run finishes, then reloads.
- From the command line:

  ```
  npm run research
  ```

  This runs `researcher/index.js` standalone — useful for testing or for
  scheduling outside of the Node process (see below).

Every external source is wrapped in try/catch, so if one feed or API is down,
the rest of the run still completes. Results are logged to the console, and
`data/last-run.json` records which sources succeeded or failed on the last run.

### Automation already set up on this machine

Two pieces of Windows automation are installed so the dashboard stays fresh
without keeping a terminal open:

1. **Auto-start at login** — `scripts\start-server-hidden.vbs` was copied into
   your Startup folder as `PersonalDashboard-Server.vbs`, so the server starts
   (with no visible console window) every time you log in. The dashboard is
   then always available at http://localhost:3000.
2. **Nightly researcher at 04:30** — a Windows Scheduled Task named
   `PersonalDashboard Researcher` runs `scripts\run-researcher-hidden.vbs`
   daily at 04:30, refreshing all content even if the server process isn't
   running at that time. (The in-process `node-cron` job at 04:30 is a second
   safety net when the server is up; concurrent runs are harmless since the
   researcher is idempotent for a given day.)

To remove either piece of automation:

```
schtasks /delete /tn "PersonalDashboard Researcher" /f
del "%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\PersonalDashboard-Server.vbs"
```

Note: the scheduled task runs in "interactive only" mode, meaning it fires when
you're logged in at 04:30 (laptop awake). If the machine was asleep, the next
manual **Refresh Now** click or server start with stale data brings everything
current.

## Optional: Ollama enhancement

If you have [Ollama](https://ollama.com) installed and running locally with at
least one model pulled, the researcher will automatically detect it (checking
`http://localhost:11434/api/tags` with a short timeout) and use it to generate
a short "Daily AI Briefing" and a market summary, stored in the `briefing`
field of `data/ai.json` and `data/stocks.json`. If Ollama isn't running, this
is skipped silently — the rest of the dashboard works exactly the same.

To try it:

```
ollama pull llama3.2:3b
ollama serve
```

Then run `npm run research` or click **Refresh Now** in the UI.

## Extending: bank sync (Plaid / SaltEdge / Tink)

The Finance section stores everything locally and does not have a live bank
connection built in. Automatic bank sync requires a data aggregator service.
Clicking **Connect Bank Account** in the app shows honest, step-by-step
instructions for wiring up Plaid's free sandbox if you want to extend this
project yourself. Until then, the working path is:

- Manual entry via the Assets/Transactions forms, or
- A monthly CSV export from your bank, imported via the CSV import box
  (expects a header row: `date,description,category,amount`).

## Extending: Google Health sync

The Health section now integrates with **Google Health Connect** to sync workouts
from Fitbit, Oura Ring, Strava, Peloton, Garmin, Apple Health, and more. 

Setup requires:
1. A Google Cloud Project with OAuth2 credentials (free)
2. Connecting your wearable/app to [Google Health](https://health.google.com)
3. Authorizing Personal Dashboard for read access

**See [GOOGLE_HEALTH_SETUP.md](GOOGLE_HEALTH_SETUP.md) for complete setup instructions.**

Until you set it up, manual workout logging works fully with streaks, charts, and history.

## Project layout

```
personal-dashboard/
  package.json
  server.js               Express server, REST API, cron schedule
  researcher/
    index.js              Standalone researcher script (npm run research)
    sources.js             Source URLs and static curated content
  lib/
    store.js               JSON read/write helper for /data
  public/
    index.html             Single-page app markup
    app.js                  Frontend logic (vanilla JS)
    style.css               Dark theme styling
  data/                    Created/populated at runtime
    quotes-library.json     Bundled motivational quotes (source data)
    workout-library.json    Bundled workouts (source data)
    ai.json, stocks.json, motivation.json, health-suggestions.json
    finance.json, watchlist.json, health.json, last-run.json
```
