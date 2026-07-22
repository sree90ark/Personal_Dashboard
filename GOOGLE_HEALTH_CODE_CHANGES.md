# Code Changes for Google Health Integration

This document shows all the code changes needed to integrate Google Health Connect into the Personal Dashboard.

## 1. Update package.json

Add the `express-session` dependency:

```diff
  "dependencies": {
    "express": "^4.19.2",
+   "express-session": "^1.17.3",
    "node-cron": "^3.0.3",
    "rss-parser": "^3.13.0"
  }
```

**Action:** Run `npm install express-session`

---

## 2. Create .env File

Create `.env` in the project root:

```env
# Google OAuth2 Credentials (from Google Cloud Console)
GOOGLE_CLIENT_ID=your-client-id-here.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=your-client-secret-here
GOOGLE_REDIRECT_URI=http://localhost:3000/auth/google/callback

# Session encryption
SESSION_SECRET=change-this-to-a-random-secret-string-at-least-32-chars

# Optional: Node environment
NODE_ENV=development
```

**Note:** This file is already in `.gitignore` — never commit it.

---

## 3. Update server.js

### 3.1 Add imports at the top

```javascript
const session = require('express-session');
const https = require('https');
```

### 3.2 Load environment variables (after const declarations)

```javascript
// Load environment variables (requires Node v20+; for earlier versions use dotenv package)
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || '';
const GOOGLE_CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET || '';
const GOOGLE_REDIRECT_URI = process.env.GOOGLE_REDIRECT_URI || 'http://localhost:3000/auth/google/callback';
const SESSION_SECRET = process.env.SESSION_SECRET || 'dev-secret-change-in-production';
```

### 3.3 Add session middleware (after express.static, before other middleware)

```javascript
app.use(session({
  secret: SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: {
    secure: false, // set to true if using HTTPS
    httpOnly: true,
    maxAge: 24 * 60 * 60 * 1000 // 24 hours
  }
}));
```

### 3.4 Add Google Health sync helper functions (before route definitions)

```javascript
// ---------------------------------------------------------------------------
// Google Health Integration
// ---------------------------------------------------------------------------

/**
 * Fetch access token from Google using authorization code.
 * Called during OAuth callback.
 */
async function exchangeAuthCodeForToken(authCode) {
  const body = JSON.stringify({
    code: authCode,
    client_id: GOOGLE_CLIENT_ID,
    client_secret: GOOGLE_CLIENT_SECRET,
    redirect_uri: GOOGLE_REDIRECT_URI,
    grant_type: 'authorization_code'
  });

  try {
    const response = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.error_description || 'Token exchange failed');
    }
    return {
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      expiresIn: data.expires_in,
      tokenType: data.token_type
    };
  } catch (err) {
    console.error('[google-auth] Token exchange failed:', err.message);
    throw err;
  }
}

/**
 * Refresh access token using refresh token (if expired).
 */
async function refreshAccessToken(refreshToken) {
  const body = JSON.stringify({
    client_id: GOOGLE_CLIENT_ID,
    client_secret: GOOGLE_CLIENT_SECRET,
    refresh_token: refreshToken,
    grant_type: 'refresh_token'
  });

  try {
    const response = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.error_description || 'Refresh failed');
    }
    return {
      accessToken: data.access_token,
      expiresIn: data.expires_in
    };
  } catch (err) {
    console.error('[google-auth] Token refresh failed:', err.message);
    throw err;
  }
}

/**
 * Fetch fitness data from Google Fit API.
 * Returns workouts from the last 30 days.
 */
async function fetchGoogleFitData(accessToken) {
  const now = Date.now();
  const thirtyDaysAgo = now - (30 * 24 * 60 * 60 * 1000);

  const requestBody = {
    aggregateBy: [{
      dataTypeName: 'com.google.step_count.delta',
      dataSourceId: 'derived:com.google.step_count.delta:com.google.android.gms:estimated_steps'
    }],
    bucketByTime: { durationMillis: 86400000 }, // 1 day
    startTimeMillis: Math.floor(thirtyDaysAgo),
    endTimeMillis: Math.floor(now)
  };

  try {
    const response = await fetch('https://www.googleapis.com/fitness/v1/users/me/dataset:aggregate', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(requestBody)
    });

    if (!response.ok) {
      throw new Error(`Google Fit API error: ${response.status}`);
    }

    const data = await response.json();
    return data.bucket || [];
  } catch (err) {
    console.error('[google-fit] Data fetch failed:', err.message);
    throw err;
  }
}

/**
 * Fetch session data (activities with duration, calories, etc.) from Google Fit.
 */
async function fetchGoogleFitSessions(accessToken) {
  const now = Date.now();
  const thirtyDaysAgo = now - (30 * 24 * 60 * 60 * 1000);

  try {
    const response = await fetch(
      `https://www.googleapis.com/fitness/v1/users/me/sessions?startTime=${new Date(thirtyDaysAgo).toISOString()}&endTime=${new Date(now).toISOString()}`,
      {
        headers: { 'Authorization': `Bearer ${accessToken}` }
      }
    );

    if (!response.ok) {
      throw new Error(`Google Fit API error: ${response.status}`);
    }

    const data = await response.json();
    return data.session || [];
  } catch (err) {
    console.error('[google-fit] Sessions fetch failed:', err.message);
    return [];
  }
}

/**
 * Map Google activity types to dashboard categories.
 */
function mapActivityType(googleActivityType) {
  const typeMap = {
    'walking': 'cardio',
    'running': 'cardio',
    'cycling': 'cardio',
    'biking': 'cardio',
    'swimming': 'cardio',
    'rowing': 'cardio',
    'elliptical': 'cardio',
    'stair_climbing': 'cardio',
    'aerobics': 'cardio',
    'weight_training': 'strength',
    'strength_training': 'strength',
    'bench_press': 'strength',
    'deadlifts': 'strength',
    'squats': 'strength',
    'yoga': 'yoga',
    'pilates': 'yoga',
    'stretching': 'yoga',
    'hiit': 'hiit',
    'interval_training': 'hiit',
    'circuit_training': 'hiit',
    'calisthenics': 'core',
    'core_training': 'core',
    'abs': 'core'
  };
  return typeMap[googleActivityType?.toLowerCase()] || 'cardio';
}

/**
 * Sync Google Fit workouts into health.json.
 */
async function syncGoogleHealthWorkouts(accessToken) {
  try {
    const sessions = await fetchGoogleFitSessions(accessToken);
    const health = readHealth();
    const today = localDateIso();

    let imported = 0;
    const existingDates = new Set(health.workouts.map(w => w.date));

    for (const session of sessions) {
      const sessionDate = new Date(session.startTimeMillis).toISOString().split('T')[0];

      // Skip if workout already logged today (avoid duplicates)
      if (sessionDate === today && existingDates.has(today)) {
        continue;
      }

      const workout = {
        id: makeId(),
        date: sessionDate,
        type: mapActivityType(session.activityType),
        duration_min: Math.round((session.endTimeMillis - session.startTimeMillis) / 60000),
        calories: session.calories || null,
        notes: `Synced from ${session.name || 'Google Fit'}`
      };

      health.workouts.push(workout);
      imported++;
    }

    if (imported > 0) {
      writeJSON('health', health);
    }

    return { imported, message: `Synced ${imported} workouts from Google Fit` };
  } catch (err) {
    console.error('[google-sync] Sync failed:', err.message);
    throw err;
  }
}
```

### 3.5 Add OAuth routes (before app.listen)

```javascript
// ---------------------------------------------------------------------------
// Google OAuth Routes
// ---------------------------------------------------------------------------

app.get('/auth/google', (req, res) => {
  if (!GOOGLE_CLIENT_ID) {
    return res.status(400).json({
      error: 'Google OAuth not configured. Set GOOGLE_CLIENT_ID in .env'
    });
  }

  const scopes = [
    'https://www.googleapis.com/auth/fitness.activity.read',
    'profile',
    'email'
  ];

  const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  authUrl.searchParams.set('client_id', GOOGLE_CLIENT_ID);
  authUrl.searchParams.set('redirect_uri', GOOGLE_REDIRECT_URI);
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('scope', scopes.join(' '));
  authUrl.searchParams.set('access_type', 'offline');
  authUrl.searchParams.set('prompt', 'consent');

  res.redirect(authUrl.toString());
});

app.get('/auth/google/callback', async (req, res) => {
  const { code, error } = req.query;

  if (error) {
    return res.send(`
      <html>
        <body style="font-family: sans-serif; padding: 20px;">
          <h2>Authorization Failed</h2>
          <p>Error: ${error}</p>
          <a href="http://localhost:3000">Back to Dashboard</a>
        </body>
      </html>
    `);
  }

  if (!code) {
    return res.status(400).send('No authorization code received');
  }

  try {
    const tokens = await exchangeAuthCodeForToken(code);
    req.session.googleTokens = {
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      expiresAt: Date.now() + (tokens.expiresIn * 1000)
    };

    // Immediately sync workouts
    await syncGoogleHealthWorkouts(tokens.accessToken);

    res.send(`
      <html>
        <body style="font-family: sans-serif; padding: 20px;">
          <h2>✓ Connected to Google Health</h2>
          <p>Your recent workouts have been synced.</p>
          <p><a href="http://localhost:3000">Return to Dashboard</a></p>
          <script>
            setTimeout(() => window.location.href = 'http://localhost:3000', 3000);
          </script>
        </body>
      </html>
    `);
  } catch (err) {
    console.error('[google-callback] Error:', err.message);
    res.status(500).send(`
      <html>
        <body style="font-family: sans-serif; padding: 20px;">
          <h2>Error</h2>
          <p>${err.message}</p>
          <a href="http://localhost:3000">Back to Dashboard</a>
        </body>
      </html>
    `);
  }
});

app.get('/api/google-health/sync', async (req, res) => {
  if (!req.session.googleTokens) {
    return res.status(401).json({ error: 'Not authorized with Google Health' });
  }

  try {
    // Check if token needs refresh
    if (req.session.googleTokens.expiresAt < Date.now()) {
      const refreshed = await refreshAccessToken(req.session.googleTokens.refreshToken);
      req.session.googleTokens.accessToken = refreshed.accessToken;
      req.session.googleTokens.expiresAt = Date.now() + (refreshed.expiresIn * 1000);
    }

    const result = await syncGoogleHealthWorkouts(req.session.googleTokens.accessToken);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/google-health/status', (req, res) => {
  const isConnected = !!req.session.googleTokens;
  const expiresAt = req.session.googleTokens?.expiresAt || null;
  res.json({
    connected: isConnected,
    expiresAt: expiresAt ? new Date(expiresAt).toISOString() : null
  });
});
```

---

## 4. Update public/index.html

### 4.1 Replace Fitbit modal with Google Health modal

**Find and replace this section:**

```html
<!-- OLD: FITBIT MODAL -->
<div id="connect-fitbit-modal" class="modal hidden">
  <div class="modal-content">
    <h2>Connect Fitbit</h2>
    <p>Similarly, the Health section's <strong>Connect Fitbit</strong> button explains that
    Fitbit's API requires OAuth2 and a personal app registered at
    <a href="https://dev.fitbit.com/apps/new" target="_blank">dev.fitbit.com</a>. No fake connection is
    simulated — manual workout logging is the fully working path today, complete
    with streaks, weekly charts, and history.</p>
    <button class="btn btn-secondary" onclick="closeModal('connect-fitbit-modal')">Close</button>
  </div>
</div>
```

**With this:**

```html
<!-- GOOGLE HEALTH MODAL -->
<div id="connect-google-modal" class="modal hidden">
  <div class="modal-content">
    <h2>Connect Google Health</h2>
    <p>Sync your workouts from Google Health Connect, which connects to:</p>
    <ul style="font-size: 14px; line-height: 1.8; margin: 15px 0;">
      <li>Wearables: Fitbit, Oura Ring, Apple Watch, Wear OS</li>
      <li>Apps: Strava, MyFitnessPal, Peloton, Garmin Connect, Apple Health</li>
      <li>Direct logging: Google Fit app</li>
    </ul>
    <ol style="font-size: 14px; line-height: 1.8;">
      <li>Ensure your wearable/app is connected to <a href="https://health.google.com" target="_blank">Google Health</a></li>
      <li>Click below to authorize Personal Dashboard</li>
      <li>Your recent workouts will sync automatically</li>
    </ol>
    <button id="google-auth-btn" class="btn btn-primary" style="margin-top: 15px;">Connect to Google Health</button>
    <p id="google-sync-status" class="hint-text" style="margin-top: 10px; min-height: 20px;"></p>
    <button class="btn btn-secondary" onclick="closeModal('connect-google-modal')" style="margin-top: 15px;">Close</button>
  </div>
</div>
```

### 4.2 Replace the button in Health section

**Find:**
```html
<button id="connect-fitbit-btn" class="btn btn-secondary">Connect Fitbit</button>
```

**Replace with:**
```html
<button id="connect-google-btn" class="btn btn-secondary">Connect Google Health</button>
```

---

## 5. Update public/app.js

### 5.1 Replace Fitbit button handler

**Find:**
```javascript
document.getElementById('connect-fitbit-btn')?.addEventListener('click', () => {
  openModal('connect-fitbit-modal');
});
```

**Replace with:**
```javascript
document.getElementById('connect-google-btn')?.addEventListener('click', () => {
  openModal('connect-google-modal');
});

document.getElementById('google-auth-btn')?.addEventListener('click', () => {
  // Redirect to OAuth flow
  window.location.href = '/auth/google';
});
```

### 5.2 Add Google Health sync function

Add this function in the appropriate section (after other health functions):

```javascript
async function syncGoogleHealthNow() {
  const statusEl = document.getElementById('google-sync-status');
  statusEl.textContent = 'Syncing...';
  statusEl.style.color = 'var(--ink-2)';

  try {
    const response = await apiFetch('/api/google-health/sync');
    statusEl.textContent = `✓ ${response.message}`;
    statusEl.style.color = 'var(--good)';

    // Reload health section
    setTimeout(() => loadHealthSection(), 1000);
  } catch (err) {
    statusEl.textContent = `✗ Sync failed: ${err.message}`;
    statusEl.style.color = 'var(--bad)';
  }
}

// Auto-check Google Health status on page load
async function checkGoogleHealthStatus() {
  try {
    const status = await apiFetch('/api/google-health/status');
    if (status.connected) {
      const statusEl = document.getElementById('google-sync-status');
      statusEl.textContent = `✓ Connected to Google Health (expires ${new Date(status.expiresAt).toLocaleDateString()})`;
      statusEl.style.color = 'var(--good)';
    }
  } catch (err) {
    // Silent fail if not connected
  }
}

// Call on page load (in the init function)
checkGoogleHealthStatus();
```

### 5.3 Add "Sync Now" button in health section render

In the `renderHealthSection()` function, after the "Connect Google Health" button, add:

```javascript
const syncBtn = document.createElement('button');
syncBtn.className = 'btn btn-secondary';
syncBtn.textContent = 'Sync from Google Health Now';
syncBtn.onclick = syncGoogleHealthNow;
// Add to panel where you want it displayed
```

---

## Summary of Changes

| File | Changes |
|------|---------|
| `.env` | NEW — Add Google OAuth credentials and session secret |
| `package.json` | Add `express-session` dependency |
| `server.js` | Add 200+ lines: session middleware, OAuth routes, Google Fit helpers |
| `public/index.html` | Replace Fitbit modal with Google Health modal |
| `public/app.js` | Replace Fitbit button handler with Google auth flow |

## Installation Steps

1. **Create `.env` file** with your Google credentials (see Step 2 in GOOGLE_HEALTH_SETUP.md)
2. **Run `npm install express-session`**
3. **Apply the code changes above** to each file
4. **Restart the server**: `npm start`
5. **Test**: Go to Health section → Click "Connect Google Health" → Authorize

## Testing Checklist

- [ ] OAuth redirect works (get Google Sign-In)
- [ ] Authorization grants permission successfully
- [ ] Callback returns to dashboard with success message
- [ ] Recent workouts appear in health log
- [ ] Sync Now button works (fetches latest workouts)
- [ ] Token refresh works (if sync attempted after 1 hour)
- [ ] Error handling shows user-friendly messages

Done! Your Personal Dashboard is now connected to Google Health. 💪
