# Google Health Setup Guide

The Health section can sync workouts from **Google Fit** — the cloud API that
wearables and apps connected to Google Health/Fit sync into (Fitbit, Wear OS,
Strava, and others). This is now fully implemented in the app; this guide
walks through the one-time Google Cloud setup needed to turn it on.

> **Why "Google Fit" and not "Health Connect"?** Android's on-device Health
> Connect store has no server-callable API — it's designed for apps running
> on the phone itself. The Google Fitness REST API (`fitness.googleapis.com`)
> is the cloud counterpart that a Node server *can* call, and it's the same
> backend most Health Connect-compatible apps sync into. That's what this
> integration uses.

---

## Step 1: Create a Google Cloud Project

1. Go to [Google Cloud Console](https://console.cloud.google.com/)
2. Click the project dropdown → **NEW PROJECT**
3. Name it `Personal Dashboard` → **CREATE**

## Step 2: Enable the Fitness API

1. **APIs & Services** → **Library**
2. Search for **"Fitness API"**
3. Click it → **ENABLE**

## Step 3: Configure the OAuth Consent Screen

1. **APIs & Services** → **OAuth consent screen**
2. User type: **External** → **CREATE**
3. App name: `Personal Dashboard`; fill in your email for support/developer contact
4. **SAVE & CONTINUE** through scopes and test users (no changes needed)

## Step 4: Create OAuth2 Credentials

1. **APIs & Services** → **Credentials** → **+ CREATE CREDENTIALS** → **OAuth 2.0 Client ID**
2. Application type: **Web application**
3. Name: `Personal Dashboard Web Client`
4. Authorized redirect URIs: `http://localhost:3000/auth/google/callback`
5. **CREATE** — copy the **Client ID** and **Client Secret** shown

## Step 5: Connect from the Dashboard

No `.env` file or restart needed for this part — credentials are entered
directly in the app:

1. Open the dashboard → **Health** section
2. Click **Connect Google Health**
3. Paste your **Client ID** and **Client Secret** into the modal
4. Click **Save & Connect** — this saves them to `data/google-credentials.json`
   (already gitignored, never committed) and redirects you to Google's
   consent screen
5. Sign in and grant read access to your fitness activity
6. You're redirected back with a confirmation, and your last 30 days of
   Google Fit sessions are imported automatically

---

## How Syncing Works

- **On connect:** immediately imports sessions from the last 30 days
- **Manual re-sync:** click **Sync Now** in the Connect Google Health modal any time
- **Deduping:** each imported workout is tagged with the Google session ID, so
  re-syncing never creates duplicates
- **Activity mapping:** Google Fit's ~100 activity types are mapped to this
  app's five categories (strength, cardio, HIIT, yoga, core) — anything
  unrecognized falls back to cardio
- **Calories:** Google Fit sessions don't reliably expose calories at this
  endpoint, so synced workouts leave calories blank rather than guessing —
  edit them manually afterward if you want that field filled in
- **Token refresh:** access tokens are refreshed automatically using the
  stored refresh token; you only authorize once

## Where things are stored

| File | Contents |
|---|---|
| `data/google-credentials.json` | Your OAuth Client ID/Secret (gitignored) |
| `data/google-health.json` | Connection state + access/refresh tokens (gitignored) |
| `data/health.json` | Your workouts — Google-synced entries carry a `sourceId` field |

Alternatively, credentials can be supplied via environment variables instead
of the UI (useful if you don't want secrets touching disk in plain JSON):

```
GOOGLE_CLIENT_ID=...
GOOGLE_CLIENT_SECRET=...
GOOGLE_REDIRECT_URI=http://localhost:3000/auth/google/callback
```

Env vars take precedence over `data/google-credentials.json` if both are present.

---

## Troubleshooting

**"Google Health is not configured yet"**
Save your Client ID/Secret in the modal first (or set the env vars), then click Connect again.

**"redirect_uri_mismatch"**
The redirect URI in Google Cloud Console must exactly match
`http://localhost:3000/auth/google/callback` (including the port).

**"No workouts synced" / imported: 0**
- Confirm you have activity in [Google Fit](https://www.google.com/fit) or a
  connected app/wearable within the last 30 days
- Log a manual session in the Google Fit mobile app to test, then click **Sync Now**

**Access token errors after a while**
Tokens auto-refresh using the stored refresh token. If refresh itself fails
(e.g., you revoked access from your Google Account), click **Connect Google
Health** again to re-authorize.

**I want to disconnect**
Click **Disconnect** in the modal (clears local tokens), and/or revoke access
under [Google Account → Security → Third-party access](https://myaccount.google.com/permissions).

---

## Security Notes

- Only the read-only scope `fitness.activity.read` is requested — this app
  never writes back to your Google Fit data
- Tokens are stored locally in `data/google-health.json`, never sent anywhere
  besides Google's API
- `data/google-credentials.json` and `data/google-health.json` are both
  gitignored by default
- This flow is designed for `localhost` only; for a network-exposed
  deployment you'd need HTTPS and a public redirect URI registered in Google
  Cloud Console

---

## Manual logging still works

Google Health sync is optional. The workout log, streaks, weekly charts, and
history all work fully with manual entries — Google sync is just a faster
way to fill it in from a wearable you already use.
