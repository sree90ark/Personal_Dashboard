# Google Health Integration - Quick Start

**Goal:** Sync your workouts from any wearable/app to Personal Dashboard via Google Health Connect.

---

## 🚀 5-Minute Setup (if you already have Google credentials)

### 1. Get Your Credentials

Go to [Google Cloud Console](https://console.cloud.google.com/):
- Create project named `Personal Dashboard`
- Enable "Health Connect API" (or "Fitness REST API")
- Create "OAuth 2.0 Client ID (Web application)"
  - JavaScript origin: `http://localhost:3000`
  - Redirect URI: `http://localhost:3000/auth/google/callback`
- Copy your Client ID and Secret

### 2. Configure the App

Create `.env` file in your project root:
```env
GOOGLE_CLIENT_ID=your-id-here.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=your-secret-here
GOOGLE_REDIRECT_URI=http://localhost:3000/auth/google/callback
SESSION_SECRET=any-random-string-at-least-32-chars
```

### 3. Install & Run

```bash
npm install express-session
npm start
```

### 4. Connect

1. Go to Health section → Click "Connect Google Health"
2. Sign in with your Google account
3. Grant permission
4. Done! Your recent workouts will sync

---

## 📋 Full Setup Guide

For detailed instructions with screenshots and troubleshooting, see **[GOOGLE_HEALTH_SETUP.md](GOOGLE_HEALTH_SETUP.md)**.

---

## 💾 What Gets Synced?

**From Google Health (last 30 days):**
- Activity type (running, cycling, yoga, weight training, etc.)
- Duration (in minutes)
- Calories burned (if available)
- Date and time

**Mapped to Your Dashboard:**
- Cardio: Walking, Running, Cycling, Swimming, Rowing
- Strength: Weight training, Bench press, Squats, Deadlifts
- HIIT: Interval training, Circuit training
- Yoga: Yoga, Pilates, Stretching
- Core: Calisthenics, Core training, Abs

---

## 🔄 How Syncing Works

**Automatic:**
- Syncs happen during OAuth callback
- Can also manually click "Sync Now" in Health section

**Storage:**
- Synced workouts saved to `data/health.json`
- Timestamps preserved from original source
- Duplicates avoided (won't re-sync same-day workouts)

**Privacy:**
- Only reads fitness data (no write access)
- Token stored in encrypted session
- Refresh tokens auto-renew if expired

---

## ❓ FAQ

**Q: Which wearables are supported?**
A: Any device connected to Google Health Connect — Fitbit, Oura, Apple Watch, Garmin, Strava, MyFitnessPal, Peloton, etc.

**Q: Will it sync historical data?**
A: Yes, it fetches the last 30 days on first sync. Can modify the code to go further back.

**Q: What if I don't want to use Google Health?**
A: Manual logging still works 100% — go to Health → log workouts directly. Google sync is optional.

**Q: Is my password stored?**
A: No, only an access token (read-only). Your password never touches this app.

**Q: Can I disconnect?**
A: Yes, just revoke access in Google account settings (Security → Manage third-party access).

**Q: How often does it sync?**
A: On demand (click "Sync Now") or you can add auto-sync every 6 hours (see GOOGLE_HEALTH_SETUP.md).

---

## ⚠️ Troubleshooting

**"Invalid Client ID" error**
- Double-check your `.env` file has correct credentials
- Make sure you created OAuth2 credentials, not a different type

**"Redirect URI mismatch" error**
- Verify `.env` has exactly: `http://localhost:3000/auth/google/callback`
- Check Google Cloud Console matches this

**"No workouts synced"**
- Ensure you have a connected wearable/app in Google Health (https://health.google.com)
- Log a manual workout in Google Fit app to test connection
- Check browser console for error messages

**Token expired**
- Just click "Connect Google Health" again to re-authenticate
- Token auto-refreshes behind the scenes if it was granted offline access

For more, see **[GOOGLE_HEALTH_SETUP.md](GOOGLE_HEALTH_SETUP.md)** Troubleshooting section.

---

## 📚 More Info

- **Code changes:** [GOOGLE_HEALTH_CODE_CHANGES.md](GOOGLE_HEALTH_CODE_CHANGES.md)
- **Full setup:** [GOOGLE_HEALTH_SETUP.md](GOOGLE_HEALTH_SETUP.md)
- **API reference:** [API.md](API.md)
- **Architecture:** [ARCHITECTURE.md](ARCHITECTURE.md)

---

## ✅ You're Done!

After completing the 5 steps above, your Personal Dashboard will sync workouts from Google Health. 💪

Any questions? Check [GOOGLE_HEALTH_SETUP.md](GOOGLE_HEALTH_SETUP.md) for detailed guidance.
