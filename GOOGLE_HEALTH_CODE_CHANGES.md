# Google Health Integration — What Changed

This documents the actual implementation (not a to-do list — this is already
applied to the codebase). Useful if you're extending or debugging the
integration.

## Files Changed

| File | Change |
|---|---|
| `server.js` | Added the full Google Fit OAuth2 + sync flow (see below) |
| `lib/store.js` | Added `google-health` default shape to `DEFAULTS` |
| `public/index.html` | Replaced the Fitbit modal/button with a Google Health modal/button |
| `public/app.js` | Replaced the Fitbit modal wiring with Google Health wiring |
| `public/style.css` | Added `.google-health-row` (button + status label layout) |
| `data/google-credentials.example.json` | New — sample shape for the (gitignored) real credentials file |

No new npm dependencies were added — the OAuth flow uses Node's built-in
`fetch` and `URL`/`URLSearchParams`, matching the rest of the codebase.

## server.js additions

**Credential loading** (`loadGoogleCredentials`): checks
`GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` env vars first, then falls back to
`data/google-credentials.json` (written by the UI's Save & Connect button).

**Token exchange & refresh** (`exchangeGoogleCode`, `refreshGoogleToken`,
`ensureValidGoogleAccessToken`): standard OAuth2 authorization-code flow
against `https://oauth2.googleapis.com/token`, using
`application/x-www-form-urlencoded` bodies (Google's token endpoint doesn't
accept JSON). Access tokens are refreshed transparently ~60s before expiry.

**Activity mapping** (`GOOGLE_ACTIVITY_TYPE_MAP`, `mapGoogleActivityType`):
maps Google Fit's numeric activity type codes to this app's five workout
categories, defaulting unknown codes to `cardio`.

**Sync** (`syncGoogleFitWorkouts`): fetches
`GET /fitness/v1/users/me/sessions` for the last 30 days, dedupes against
existing `health.json` entries by a `sourceId: "google:<sessionId>"` tag, and
appends new ones. Calories are left `null` (the sessions endpoint doesn't
reliably return them) rather than fabricating a number.

**Routes added:**

| Method | Path | Purpose |
|---|---|---|
| POST | `/api/google-health/credentials` | Save Client ID/Secret to `data/google-credentials.json` |
| GET | `/api/google-health/status` | `{ configured, connected, connectedAt, lastSyncAt, lastSyncCount }` |
| POST | `/api/google-health/sync` | Trigger a manual re-sync |
| POST | `/api/google-health/disconnect` | Clear stored tokens |
| GET | `/auth/google` | Redirects to Google's consent screen |
| GET | `/auth/google/callback` | Exchanges the auth code, stores tokens, triggers first sync |

`resultPage()` renders a small self-contained HTML confirmation/error page
for the two `/auth/google*` browser redirects (auto-redirects home after 2.5s
on success; stays put on error so the message is readable). User-controlled
query params (e.g. Google's `error`) are HTML-escaped via `escapeHtmlServer`
before being embedded.

## public/index.html

The old `#fitbit-modal` (static instructions only, no working connection) is
replaced by `#google-health-modal`, which has two states toggled by JS:

- **Setup state** (`#google-health-setup`): Client ID/Secret inputs + Save & Connect
- **Connected state** (`#google-health-connected`): last-sync info, Sync Now, Disconnect

The Health section's old **Connect Fitbit** button is now **Connect Google
Health**, with a small status label (`#google-health-status`) next to it.

## public/app.js

- `refreshGoogleHealthModal()` — calls `GET /api/google-health/status` and
  toggles the modal between setup/connected state; also called after
  `loadHealthSection()` so the status label is accurate on page load
- `initModals()` — wired up: opening the modal, saving credentials (then
  redirecting to `/auth/google`), Sync Now, Disconnect

## Data files (gitignored, created at runtime)

```json
// data/google-credentials.json
{ "clientId": "...", "clientSecret": "...", "redirectUri": "http://localhost:3000/auth/google/callback" }

// data/google-health.json
{
  "connected": true,
  "accessToken": "...",
  "refreshToken": "...",
  "expiresAt": 1735689600000,
  "connectedAt": "2026-07-14T10:00:00.000Z",
  "lastSyncAt": "2026-07-14T10:00:05.000Z",
  "lastSyncCount": 4
}
```

Synced workouts in `data/health.json` look like normal manual entries plus a
`sourceId` field:

```json
{
  "id": "abc123",
  "date": "2026-07-13",
  "type": "cardio",
  "duration_min": 42,
  "calories": null,
  "notes": "Synced from Google Fit: Morning Run",
  "sourceId": "google:1234567890"
}
```

## Setup instructions

See **[GOOGLE_HEALTH_SETUP.md](GOOGLE_HEALTH_SETUP.md)** — the code is done;
that guide walks through the Google Cloud Console side.
