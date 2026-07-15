# Contributing to Personal Dashboard

## Development Setup

### Prerequisites

- Node.js v24+
- npm v11+
- (Optional) Ollama for local AI enhancement
- Git

### Local Development

```bash
# Clone the repository
git clone https://github.com/sree90ark/Personal_Dashboard.git
cd Personal_Dashboard

# Install dependencies
npm install

# Start the server
npm start

# Open http://localhost:3000 in your browser
```

### Running the Researcher

```bash
# Manual research run
npm run research

# This fetches fresh data and writes to data/*.json files
```

## Project Structure

```
personal-dashboard/
├── server.js                    # Express server, REST API, cron scheduling
├── researcher/
│   ├── index.js                 # Standalone researcher (npm run research)
│   └── sources.js               # Source URLs and curated content
├── lib/
│   └── store.js                 # JSON file I/O helpers
├── public/
│   ├── index.html               # HTML markup (6 sections)
│   ├── app.js                   # Frontend logic (vanilla JS)
│   └── style.css                # Dark theme styling
├── data/                        # Runtime JSON storage (auto-created)
│   ├── quotes-library.json      # Bundled quotes
│   ├── workout-library.json     # Bundled workouts
│   ├── ai.json                  # Researcher output: AI news & briefing
│   ├── stocks.json              # Researcher output: Market news
│   ├── motivation.json          # Researcher output: Quotes
│   ├── health-suggestions.json  # Researcher output: Workouts & tips
│   ├── finance.json             # User data: Assets & transactions
│   ├── watchlist.json           # User data: Stock symbols
│   ├── health.json              # User data: Logged workouts
│   ├── networth-history.json    # User data: Daily snapshots
│   └── last-run.json            # Researcher status & timing
├── scripts/
│   ├── start-server-hidden.vbs  # Windows: Start server at login
│   └── run-researcher-hidden.vbs # Windows: Run researcher at 04:30
├── package.json
├── README.md
├── ARCHITECTURE.md
└── CONTRIBUTING.md              # This file
```

## Code Style & Standards

### JavaScript (Node.js & Browser)

- **Formatting:** 2-space indents, no semicolon enforcement (but common)
- **Naming:** camelCase for variables/functions, UPPER_SNAKE for constants
- **ES5-compatible** — No transpiler; uses `const`/`let`, arrow functions, but no `??` or `?.`
- **Comments:** Only when "why" is non-obvious; skip obvious what/how
- **Security:** Always `escapeHtml()` before injecting fetched content into DOM

### HTML

- Semantic tags (nav, main, section, article)
- Class names: kebab-case (e.g., `kpi-tile`, `nav-item`)
- IDs only for form inputs and chart containers
- ARIA labels for accessibility where appropriate

### CSS

- CSS custom properties (variables) for theming
- No CSS-in-JS
- Mobile-first media queries
- Flexbox/Grid for layout (no floats)
- Consistent spacing scale (4px, 8px, 12px, 16px, 20px…)

### Server/API

- REST conventions (GET/POST/PUT/DELETE)
- JSON request/response bodies
- HTTP status codes:
  - 200/201: Success
  - 400: Bad request (validation)
  - 404: Not found
  - 500: Server error (log it)
- Error responses: `{ error: "message" }`

## Making Changes

### Adding a new data source (Researcher)

1. **Edit `researcher/sources.js`:**
   ```javascript
   // Add URL to appropriate feed array
   AI_RSS_FEEDS.push({
     name: 'Your Feed Name',
     url: 'https://example.com/rss',
     take: 10  // items to fetch
   });
   ```

2. **Test locally:**
   ```bash
   npm run research
   # Check data/ai.json for results
   ```

3. **Verify resilience:**
   - One source fails, run should complete anyway
   - Check data/last-run.json for status

### Adding a new section to the dashboard

1. **Add API endpoint in `server.js`:**
   ```javascript
   app.get('/api/my-section', (req, res) => {
     const data = readJSON('my-section');
     res.json(data);
   });
   ```

2. **Add HTML in `public/index.html`:**
   ```html
   <li><button class="nav-item" data-section="my-section">
     My Section
   </button></li>
   
   <section id="section-my-section" class="page">
     <!-- content -->
   </section>
   ```

3. **Add render function in `public/app.js`:**
   ```javascript
   async function loadMySection() {
     if (cache['my-section']) {
       renderMySection(cache['my-section']);
       return;
     }
     const data = await apiFetch('/api/my-section');
     cache['my-section'] = data;
     renderMySection(data);
   }
   
   function renderMySection(data) {
     // Render charts, tables, etc.
   }
   ```

4. **Add to nav sidebar:**
   ```html
   <li><button class="nav-item" data-section="my-section">
     <span class="nav-icon">📊</span> My Section
   </button></li>
   ```

### Adding a new chart

Use Chart.js consistently:

```javascript
function renderMyChart(data) {
  const canvas = document.getElementById('my-chart');
  if (!canvas) return;
  
  if (charts['my-chart']) {
    charts['my-chart'].destroy();
  }
  
  charts['my-chart'] = new Chart(canvas.getContext('2d'), {
    type: 'bar',  // or 'line', 'pie', etc.
    data: {
      labels: ['Jan', 'Feb', 'Mar'],
      datasets: [{
        label: 'My Data',
        data: [10, 20, 30],
        backgroundColor: 'var(--s1)',  // Use CSS variables
        borderRadius: 4,
        borderSkipped: false
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false }  // Single series, no legend
      },
      scales: {
        y: { beginAtZero: true }
      }
    }
  });
}
```

### Updating the design system

Color palette is defined in `public/style.css` as CSS variables:

```css
:root {
  --page: #0d0d0d;
  --surface: #1a1a19;
  --s1: #3987e5;  /* Categorical slot 1 (blue) */
  /* ... */
}
```

To change colors:
1. Update `public/style.css` variables
2. Run `node scripts/validate_palette.js` (if you have it) to check CVD safety
3. Test in both light and dark modes
4. Update this doc if semantics changed

## Testing Your Changes

### Manual Testing

1. **Researcher:**
   ```bash
   npm run research
   # Check console output for [ok]/[!] markers
   # Verify data files are written correctly
   ```

2. **Server:**
   ```bash
   npm start
   # Test each API endpoint with curl or Postman
   # Navigate each section in the browser
   ```

3. **Edge cases:**
   - No data (first run) → empty states should show
   - Missing source → researcher should skip it
   - Form validation → submit invalid data, expect clear error
   - Network failure → Refresh Now should retry, show status

### Code quality

```bash
# Syntax check all JS files
node --check server.js
node --check researcher/index.js
node --check public/app.js
```

### Browser DevTools

- Console: watch for errors/warnings
- Network: verify API calls and response times
- Performance: check for unnecessary re-renders

## Submitting Changes

1. **Create a feature branch:**
   ```bash
   git checkout -b feature/my-feature
   ```

2. **Make changes and test:**
   ```bash
   npm run research  # If you changed researcher
   npm start         # If you changed server/frontend
   # Manual testing in browser
   ```

3. **Commit with clear message:**
   ```bash
   git add .
   git commit -m "Add new data source: Example Feed"
   # or
   git commit -m "Fix: Escape HTML in news titles"
   ```

4. **Push and open a PR:**
   ```bash
   git push origin feature/my-feature
   # Open PR on GitHub with description
   ```

## Debugging Tips

### Researcher not running

1. Check `data/last-run.json` — see which sources failed
2. Test individual sources:
   ```bash
   node -e "fetch('https://hn.algolia.com/api/v1/search_by_date?query=AI').then(r => r.json()).then(d => console.log(d.hits.length))"
   ```
3. Check Ollama (if using):
   ```bash
   curl http://localhost:11434/api/tags
   ```

### Charts not rendering

1. Open browser DevTools → Console
2. Check for JS errors
3. Verify data in Network tab (`/api/section/...`)
4. Ensure canvas element exists in HTML
5. Check that `charts[id]` isn't already cached

### API endpoints returning 500

1. Check server console for error stack trace
2. Verify data files exist in `/data`
3. Check JSON file for corruption:
   ```bash
   node -e "console.log(JSON.parse(require('fs').readFileSync('./data/ai.json')))"
   ```

### UI looks broken

1. Clear browser cache (Ctrl+Shift+Delete)
2. Check browser DevTools → Elements for missing DOM
3. Verify CSS variables are defined
4. Check responsive breakpoints (resize browser)

## Performance Optimization

### Researcher

- **Parallel fetches:** Use `Promise.all()` for independent sources
- **Caching:** Market overview results cached in memory for 10 minutes
- **Timeouts:** Network requests timeout at 8-30s depending on source
- **Deduplication:** Title-based dedup reduces storage

### Frontend

- **Lazy loading:** Charts only render when section is visible
- **Memoization:** Section data cached after first fetch
- **Chart.js:** Destroy old chart before creating new one
- **DOM:** Batch updates, avoid per-item reflows

### Storage

- **JSON** not suitable for >10,000 items; consider SQLite if growing
- **Snapshots:** Networth history keeps one entry per day, auto-replace

## Documentation

Update these files when you make significant changes:
- **README.md** — Setup, features, high-level overview
- **ARCHITECTURE.md** — System design, data flow, tech decisions
- **CONTRIBUTING.md** — This file; development guide

## Code of Conduct

- Be respectful and inclusive
- Test before submitting
- Provide context in commit messages
- Ask questions if unclear

## Questions?

Open an issue or discussion on GitHub. Thanks for contributing!
