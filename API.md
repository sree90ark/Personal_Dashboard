# Personal Dashboard - API Reference

All endpoints run on `http://localhost:3000` and return JSON responses.

## Status & Research

### GET /api/status

Returns current researcher status and schedule.

**Response:**
```json
{
  "lastResearchRun": "2026-07-07T05:35:31.241Z",
  "nextScheduledRun": "2026-07-07T09:30:00.000Z",
  "ollamaAvailable": true,
  "running": false
}
```

**Fields:**
- `lastResearchRun` — ISO timestamp of most recent completed run, or null
- `nextScheduledRun` — ISO timestamp of next scheduled 04:30 run
- `ollamaAvailable` — Whether Ollama is running and has a model
- `running` — True if researcher is currently executing

---

### POST /api/refresh

Trigger an immediate researcher run.

**Request Body:** (empty)

**Response:**
```json
{
  "started": true,
  "alreadyRunning": false
}
```

**Fields:**
- `started` — True if run was started; false if one was already running
- `alreadyRunning` — True if a run is already in progress

---

## Research-Backed Sections

### GET /api/section/:name

Fetch aggregated content from the researcher. Sections are auto-created on first run.

**Parameters:**
- `:name` — One of: `ai`, `stocks`, `motivation`, `health-suggestions`

**Response (ai section):**
```json
{
  "updatedAt": "2026-07-07T05:35:31.241Z",
  "items": [
    {
      "title": "Samsung profits jump 1,800% as AI boom drives chip sales",
      "url": "https://...",
      "source": "Google News (AI)",
      "points": null,
      "publishedAt": "2026-07-05T10:30:00Z"
    }
  ],
  "resources": [
    {
      "title": "Anthropic Docs",
      "url": "https://docs.anthropic.com",
      "description": "Official Claude API and prompt engineering guides"
    }
  ],
  "briefing": "Here's your daily briefing: ...",
  "model": "llama3.2:3b"
}
```

**Response (stocks section):**
```json
{
  "updatedAt": "2026-07-07T05:35:31.241Z",
  "items": [
    {
      "title": "Market volatility spikes as Fed signals rate hold",
      "url": "https://...",
      "source": "CNBC Markets",
      "points": null,
      "publishedAt": "2026-07-07T14:20:00Z"
    }
  ],
  "trendingTickers": ["AAPL", "MSFT", "NVDA"],
  "suggestions": [
    {
      "idea": "AAPL has appeared in 5 headlines — consider researching recent news",
      "basedOn": "Ticker mentions",
      "disclaimer": "This is not financial advice..."
    }
  ],
  "briefing": "The stock market saw fluctuations...",
  "model": "llama3.2:3b"
}
```

**Response (motivation section):**
```json
{
  "updatedAt": "2026-07-07T05:35:31.241Z",
  "quotes": [
    {
      "text": "Do not wait to strike till the iron is hot, but make it hot by striking.",
      "author": "William Butler Yeats",
      "source": "library"
    }
  ],
  "resources": [
    {
      "title": "Atomic Habits",
      "url": "https://jamesclear.com",
      "description": "Build good habits and break bad ones"
    }
  ]
}
```

**Response (health-suggestions section):**
```json
{
  "updatedAt": "2026-07-07T05:35:31.241Z",
  "workoutOfTheDay": {
    "name": "Morning Mobility Flow",
    "category": "yoga",
    "duration_min": 15,
    "difficulty": "beginner",
    "description": "Gentle joint-mobility sequence...",
    "exercises": ["Cat-cow x10", "World's greatest stretch x5/side", ...]
  },
  "alternates": [
    {
      "name": "Deep Stretch and Recovery",
      "category": "yoga",
      "duration_min": 25,
      "difficulty": "beginner",
      "description": "..."
    }
  ],
  "tip": "Batch your meal prep on Sundays to make healthy eating easier..."
}
```

---

## Finance

### GET /api/finance

Fetch all assets and transactions.

**Response:**
```json
{
  "assets": [
    {
      "id": "abc123def456",
      "name": "Checking Account",
      "type": "Bank",
      "value": 5000.50,
      "date": "2026-07-01T10:30:00Z"
    }
  ],
  "transactions": [
    {
      "id": "txn789xyz",
      "date": "2026-07-05",
      "description": "Groceries",
      "category": "Food",
      "amount": -82.50
    }
  ]
}
```

**Note:** Spending is negative; income is positive.

---

### POST /api/finance/assets

Create a new asset.

**Request Body:**
```json
{
  "name": "Roth IRA",
  "type": "Investment",
  "value": 25000
}
```

**Response:**
```json
{
  "id": "xyz789abc",
  "name": "Roth IRA",
  "type": "Investment",
  "value": 25000,
  "date": "2026-07-07T15:20:00Z"
}
```

**Asset Types:** Cash, Bank, Investment, Property, Crypto, Other

---

### PUT /api/finance/assets/:id

Update an existing asset.

**Request Body:** (any of the below)
```json
{
  "name": "Updated Name",
  "type": "Investment",
  "value": 26000
}
```

**Response:** Updated asset object

---

### DELETE /api/finance/assets/:id

Delete an asset by ID.

**Response:**
```json
{
  "deleted": true
}
```

---

### POST /api/finance/transactions

Create a new transaction.

**Request Body:**
```json
{
  "date": "2026-07-07",
  "description": "Coffee",
  "category": "Food",
  "amount": -4.50
}
```

**Response:**
```json
{
  "id": "txn123abc",
  "date": "2026-07-07",
  "description": "Coffee",
  "category": "Food",
  "amount": -4.50
}
```

**Convention:** Negative = spending; positive = income

---

### DELETE /api/finance/transactions/:id

Delete a transaction.

**Response:**
```json
{
  "deleted": true
}
```

---

### POST /api/finance/import-csv

Bulk import transactions from CSV.

**Request Body:**
```json
{
  "csv": "date,description,category,amount\n2026-07-01,Groceries,Food,-54.32\n2026-07-02,Salary,Income,2500.00"
}
```

**Response:**
```json
{
  "imported": 2,
  "errors": []
}
```

**CSV Format:** Must include header row with: `date`, `description`, `category`, `amount`
- Date format: YYYY-MM-DD
- Amount: negative for spending, positive for income
- Quoted fields supported (e.g., `"John's Lunch"`)

---

## Watchlist & Stock Quotes

### GET /api/watchlist

Fetch the stock watchlist.

**Response:**
```json
{
  "symbols": ["AAPL", "MSFT", "GOOGL"]
}
```

---

### POST /api/watchlist

Add a symbol to the watchlist.

**Request Body:**
```json
{
  "symbol": "NVDA"
}
```

**Response:**
```json
{
  "symbols": ["AAPL", "MSFT", "GOOGL", "NVDA"]
}
```

---

### DELETE /api/watchlist/:symbol

Remove a symbol from the watchlist.

**Parameters:**
- `:symbol` — Stock ticker (e.g., "AAPL")

**Response:**
```json
{
  "symbols": ["AAPL", "MSFT"]
}
```

---

### GET /api/stock-quotes

Get live prices for all watchlist symbols.

**Response:**
```json
{
  "quotes": [
    {
      "symbol": "AAPL",
      "price": 312.66,
      "previousClose": 308.63,
      "changePercent": 1.31,
      "currency": "USD",
      "closes": [308.5, 310.2, 312.0, 311.8, 312.66],
      "error": false
    },
    {
      "symbol": "UNKNOWN",
      "error": true,
      "message": "No price data"
    }
  ]
}
```

**Fields:**
- `price` — Current price (last close)
- `previousClose` — Yesterday's close (or most recent available)
- `changePercent` — Daily % change
- `closes` — Array of last 5 daily closes (for sparklines)
- `error` — If true, price fetch failed; message contains reason

---

### GET /api/market-overview

Get data for major market indices.

**Response:**
```json
{
  "updatedAt": "2026-07-07T15:20:00Z",
  "indices": [
    {
      "symbol": "^GSPC",
      "name": "S&P 500",
      "price": 5500.25,
      "changePercent": 2.15,
      "closes": [5400, 5420, ..., 5500.25]
    },
    {
      "symbol": "^IXIC",
      "name": "Nasdaq",
      "price": 18000.50,
      "changePercent": 1.80,
      "closes": [...]
    }
  ]
}
```

**Indices:** S&P 500 (^GSPC), Nasdaq (^IXIC), Dow Jones (^DJI)

---

## Net Worth

### GET /api/networth-history

Fetch historical net-worth snapshots (one per day).

**Response:**
```json
{
  "snapshots": [
    {
      "date": "2026-07-01",
      "total": 50000.00
    },
    {
      "date": "2026-07-02",
      "total": 51000.00
    }
  ]
}
```

---

## Health

### GET /api/health

Fetch all logged workouts.

**Response:**
```json
{
  "workouts": [
    {
      "id": "wkt123abc",
      "date": "2026-07-07",
      "type": "cardio",
      "duration_min": 30,
      "calories": 250,
      "notes": "Morning run"
    }
  ]
}
```

---

### POST /api/health/workouts

Log a new workout.

**Request Body:**
```json
{
  "date": "2026-07-07",
  "type": "strength",
  "duration_min": 45,
  "calories": 400,
  "notes": "Chest and triceps"
}
```

**Response:**
```json
{
  "id": "wkt456def",
  "date": "2026-07-07",
  "type": "strength",
  "duration_min": 45,
  "calories": 400,
  "notes": "Chest and triceps"
}
```

**Workout Types:** strength, cardio, hiit, yoga, core

---

### DELETE /api/health/workouts/:id

Delete a logged workout.

**Response:**
```json
{
  "deleted": true
}
```

---

## Error Handling

All errors return a JSON object:

```json
{
  "error": "Asset not found"
}
```

**HTTP Status Codes:**
- `200 OK` — Request succeeded
- `201 Created` — Resource created
- `400 Bad Request` — Invalid input (validation error)
- `404 Not Found` — Resource doesn't exist
- `500 Internal Server Error` — Server error (check logs)

---

## Notes

- **Authentication:** None (local machine only)
- **Rate limiting:** None (single-user)
- **CORS:** N/A (same-origin only)
- **Caching:** Consider browser cache; no server-side caching except market index (10 min)
- **Timestamps:** ISO 8601 format (UTC for researcher, local for date inputs)
