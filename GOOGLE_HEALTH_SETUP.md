# Google Health Connect Integration Guide

This guide explains how to connect your Personal Dashboard to Google Health Connect (or Google Fit API) to automatically sync workout data.

## What is Google Health Connect?

**Google Health Connect** is a platform that allows apps to securely access health data from various wearables and fitness apps:
- Wearables: Fitbit, Oura Ring, Apple Watch (via Health app), Wear OS devices
- Apps: Strava, MyFitnessPal, Peloton, Garmin Connect, Apple Health
- Direct logging: Google Fit mobile app

This integration syncs your workouts from any connected source into Personal Dashboard.

---

## Step 1: Set Up Google Cloud Project

### 1.1 Create a Google Cloud Project

1. Go to [Google Cloud Console](https://console.cloud.google.com/)
2. Click the project dropdown at the top
3. Click **NEW PROJECT**
4. Enter name: `Personal Dashboard`
5. Click **CREATE**
6. Wait for the project to be created, then select it

### 1.2 Enable the Health Connect API

1. In the left sidebar, go to **APIs & Services** → **Library**
2. Search for `"Health Connect API"` (or `"Fitness API"` for Google Fit)
3. Click the result
4. Click **ENABLE**
5. Wait for it to be enabled (notification in top-right)

> **Note:** If using Google Fit (older API), search for `"Fitness REST API"` instead and enable it.

### 1.3 Create OAuth2 Credentials

1. Go to **APIs & Services** → **Credentials**
2. Click **+ CREATE CREDENTIALS** → **OAuth 2.0 Client ID**
3. If prompted, click **CONFIGURE CONSENT SCREEN** first:
   - Choose **External** user type
   - Click **CREATE**
   - Fill in:
     - App name: `Personal Dashboard`
     - User support email: (your email)
     - Developer contact: (your email)
   - Click **SAVE & CONTINUE**
   - Skip optional scopes, click **SAVE & CONTINUE**
   - Review summary, click **BACK TO DASHBOARD**

4. Now create the credential:
   - Go back to **Credentials**
   - Click **+ CREATE CREDENTIALS** → **OAuth 2.0 Client ID**
   - Application type: **Web application**
   - Name: `Personal Dashboard Web Client`
   - Authorized JavaScript origins: `http://localhost:3000`
   - Authorized redirect URIs: `http://localhost:3000/auth/google/callback`
   - Click **CREATE**
   - A dialog shows your Client ID and Secret
   - Copy both values (you'll need them next)

5. Click the credential name to view details anytime

---

## Step 2: Update Personal Dashboard Configuration

### 2.1 Set Environment Variables

Create a `.env` file in the project root (D:\Claude_Workspace\Learning\personal-dashboard\.env):

```env
GOOGLE_CLIENT_ID=<paste your Client ID>
GOOGLE_CLIENT_SECRET=<paste your Client Secret>
GOOGLE_REDIRECT_URI=http://localhost:3000/auth/google/callback
SESSION_SECRET=your-secret-key-for-session-encryption
```

> **⚠️ IMPORTANT:** Never commit `.env` to git. It's already in `.gitignore`.

### 2.2 Install Additional Dependency

The code uses `express-session` for OAuth flow:

```bash
cd D:\Claude_Workspace\Learning\personal-dashboard
npm install express-session
```

---

## Step 3: Update the Code

### 3.1 Update server.js

Replace the Fitbit modal reference with Google Health, and add OAuth endpoints. See the diff in **GOOGLE_HEALTH_CODE_CHANGES.md** (provided separately).

Key changes:
- Add session middleware setup
- Add `/auth/google` endpoint (redirects to Google)
- Add `/auth/google/callback` endpoint (handles OAuth token)
- Add `GET /api/google-health/sync` endpoint (fetches recent workouts)
- Add helpers to fetch from Google Health API

### 3.2 Update public/index.html

Replace the Fitbit "Connect" modal with Google Health:

**OLD (Fitbit):**
```html
<div id="connect-fitbit-modal" class="modal hidden">
  <div class="modal-content">
    <h2>Connect Fitbit</h2>
    <p>Fitbit's API requires OAuth2 and a personal app registered at 
       <a href="https://dev.fitbit.com/apps/new" target="_blank">dev.fitbit.com</a>...</p>
  </div>
</div>
```

**NEW (Google Health):**
```html
<div id="connect-google-modal" class="modal hidden">
  <div class="modal-content">
    <h2>Connect Google Health</h2>
    <p>Sync workouts from Google Health Connect (Fitbit, Oura, Strava, Peloton, etc.).</p>
    <ol>
      <li>Ensure your wearable/app is connected to <a href="https://health.google.com" target="_blank">Google Health</a></li>
      <li>Click the button below to authorize</li>
      <li>We'll sync your recent workouts automatically</li>
    </ol>
    <button id="google-auth-btn" class="btn btn-primary">Connect to Google Health</button>
    <p id="google-sync-status" class="hint-text" style="margin-top: 10px;"></p>
    <button class="btn btn-secondary" onclick="closeModal('connect-google-modal')">Close</button>
  </div>
</div>
```

### 3.3 Update public/app.js

Add Google Health sync logic. Key functions:
- `handleGoogleAuth()` — Starts OAuth flow
- `syncGoogleHealth()` — Fetches recent workouts from Google Health
- `handleSyncStatus()` — Shows sync success/errors

---

## Step 4: Test the Integration

### 4.1 Start the Server

```bash
npm start
```

### 4.2 Click "Connect Google Health"

1. Navigate to Health section
2. Click **Connect Google Health** button
3. You'll be redirected to Google Sign-In
4. Log in with your Google account
5. Grant permission to read fitness data
6. You'll be redirected back with a success message

### 4.3 Sync Workouts

1. After authorizing, click **Sync Now** (or wait for auto-sync)
2. Recent workouts from connected sources appear in the Health log
3. Workouts are saved to `data/health.json`

---

## How It Works

### OAuth2 Flow

```
User clicks "Connect Google Health"
    ↓
App redirects to Google Sign-In
    ↓
User grants permission
    ↓
Google redirects to /auth/google/callback with auth code
    ↓
App exchanges code for access token
    ↓
Token stored in session (encrypted)
    ↓
API can now fetch fitness data
```

### Data Sync

```
/api/google-health/sync called
    ↓
Fetch from Google Fit API (last 30 days)
    ↓
Map activity types (walking → cardio, cycling → cardio, etc.)
    ↓
Create workout entries
    ↓
Merge with existing health.json
    ↓
Return sync summary (X workouts imported)
```

### Supported Activity Types

Google Health supports 100+ activity types. They're mapped to your dashboard types:

| Google Activity | Dashboard Type | Duration | Calories |
|---|---|---|---|
| Walking, Running | cardio | ✓ | ✓ |
| Cycling, Biking | cardio | ✓ | ✓ |
| Swimming | cardio | ✓ | ✓ |
| Weight training, Strength | strength | ✓ | ✓ |
| Yoga | yoga | ✓ | ✓ |
| HIIT, Interval training | hiit | ✓ | ✓ |
| Calisthenics, Core training | core | ✓ | ✓ |

---

## Step 5: Automate Sync (Optional)

Add auto-sync every 6 hours by modifying `server.js`:

```javascript
// Auto-sync Google Health every 6 hours (if user has authorized)
cron.schedule('0 */6 * * *', async () => {
  try {
    await syncGoogleHealthDaily();
    console.log('[google-health] Auto-sync complete');
  } catch (err) {
    console.error('[google-health] Auto-sync failed:', err.message);
  }
});
```

---

## Troubleshooting

### "Invalid Client ID" Error

- Double-check your Client ID in `.env`
- Ensure it matches the one from Google Cloud Console
- Make sure the credential type is "OAuth 2.0 Client ID (Web application)"

### "Redirect URI mismatch" Error

- Verify `GOOGLE_REDIRECT_URI` in `.env` matches exactly: `http://localhost:3000/auth/google/callback`
- Check Google Cloud Console → Credentials → your credential → Authorized redirect URIs

### "No workouts synced"

- Ensure your Google Health is set up at https://health.google.com
- Confirm you have a connected wearable/app (Fitbit, Oura, Strava, etc.)
- Manually log a workout in Google Fit app to test
- Check browser console for API errors

### "Access denied" on Google Sign-In

- The account used must have Google Health/Fit history
- Make sure you're signing in with the same Google account that has your fitness data

### Token Expired

- Tokens last ~1 hour; refresh tokens allow auto-renewal
- The code handles this automatically via middleware
- If manual intervention needed, re-authenticate via "Connect Google Health" button

---

## Security Notes

- **Session Secret:** Change `SESSION_SECRET` in `.env` to a strong random string
- **HTTPS in Production:** OAuth requires HTTPS; use a reverse proxy (nginx) for production
- **Token Storage:** Tokens stored in encrypted session (not localStorage)
- **Scope:** Only request `https://www.googleapis.com/auth/fitness.activity.read` (read-only)
- **Never commit .env:** Credentials should never be in git

---

## References

- [Google Health Connect](https://health.google.com)
- [Google Fit REST API Docs](https://developers.google.com/fit/rest/v1/overview)
- [OAuth2 for Desktop/Web Apps](https://developers.google.com/identity/protocols/oauth2/web-server-flow)
- [Activity Type Reference](https://developers.google.com/fit/rest/v1/activity-types)

---

## Next Steps

1. Follow Steps 1-2 above to set up Google Cloud Project
2. Update your `.env` file with credentials
3. Review code changes in **GOOGLE_HEALTH_CODE_CHANGES.md**
4. Run `npm install express-session`
5. Restart server: `npm start`
6. Test the integration in your browser

Happy syncing! 💪
