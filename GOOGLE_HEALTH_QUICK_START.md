# Google Health — Quick Start

Google Health/Fit sync is already built into the app. Setup is entirely
in-browser — no `.env` file, no code changes, no restart required for this
part.

## 5-Minute Setup

1. **Google Cloud Console** ([console.cloud.google.com](https://console.cloud.google.com/)):
   - Create project `Personal Dashboard`
   - Enable the **Fitness API**
   - Configure OAuth consent screen (External, fill in name + email)
   - Create OAuth 2.0 Client ID (Web application)
   - Redirect URI: `http://localhost:3000/auth/google/callback`
   - Copy the **Client ID** and **Client Secret**

2. **In the dashboard:**
   - Health section → **Connect Google Health**
   - Paste Client ID + Secret → **Save & Connect**
   - Sign in to Google, grant access
   - Done — recent workouts import automatically

## What Gets Synced

Last 30 days of Google Fit sessions (from Fitbit, Wear OS, Strava, or any
connected app), mapped into strength / cardio / HIIT / yoga / core. Re-sync
anytime with **Sync Now** — duplicates are automatically skipped.

## Full Details

See **[GOOGLE_HEALTH_SETUP.md](GOOGLE_HEALTH_SETUP.md)** for screenshots-level
detail, troubleshooting, and how tokens/credentials are stored.
