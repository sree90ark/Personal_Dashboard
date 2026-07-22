'use strict';

/**
 * public/app.js
 * Vanilla-JS single-page app logic for the personal dashboard.
 * Client-side "routing" is just show/hide of section elements.
 * Data per section is fetched lazily and cached in memory.
 */

(function () {
  const cache = {}; // section-name -> data
  let currentSection = 'ai';
  let refreshPolling = null;

  const charts = {}; // chart-name -> Chart.js instance

  // ---------------------------------------------------------------------
  // Utilities
  // ---------------------------------------------------------------------

  function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  const currencyFormatter = new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 2
  });

  function formatCurrency(value) {
    const num = Number(value);
    if (Number.isNaN(num)) return '$0.00';
    return currencyFormatter.format(num);
  }

  function formatRelativeTime(isoString) {
    if (!isoString) return '';
    const date = new Date(isoString);
    if (Number.isNaN(date.getTime())) return '';
    const diffMs = Date.now() - date.getTime();
    const diffSec = Math.round(diffMs / 1000);
    const diffMin = Math.round(diffSec / 60);
    const diffHr = Math.round(diffMin / 60);
    const diffDay = Math.round(diffHr / 24);

    if (diffSec < 60) return 'just now';
    if (diffMin < 60) return `${diffMin} minute${diffMin === 1 ? '' : 's'} ago`;
    if (diffHr < 24) return `${diffHr} hour${diffHr === 1 ? '' : 's'} ago`;
    if (diffDay < 30) return `${diffDay} day${diffDay === 1 ? '' : 's'} ago`;
    return date.toLocaleDateString();
  }

  function todayIso() {
    return new Date().toISOString().slice(0, 10);
  }

  async function apiGet(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`GET ${url} failed: ${res.status}`);
    return res.json();
  }

  async function apiSend(url, method, body) {
    const res = await fetch(url, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined
    });
    if (!res.ok) {
      let message = `${method} ${url} failed: ${res.status}`;
      try {
        const errBody = await res.json();
        if (errBody && errBody.error) message = errBody.error;
      } catch (e) { /* ignore parse failure */ }
      throw new Error(message);
    }
    return res.json();
  }

  // ---------------------------------------------------------------------
  // Sidebar navigation
  // ---------------------------------------------------------------------

  const sectionTitles = {
    ai: 'AI',
    finance: 'Personal Finance',
    stocks: 'Stocks',
    motivation: 'Motivation',
    health: 'Health'
  };

  function initNav() {
    const navItems = document.querySelectorAll('.nav-item');
    navItems.forEach((btn) => {
      btn.addEventListener('click', () => {
        const section = btn.getAttribute('data-section');
        showSection(section);
      });
    });
  }

  function showSection(section) {
    currentSection = section;
    document.querySelectorAll('.nav-item').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-section') === section);
    });
    document.querySelectorAll('.page').forEach((page) => {
      page.classList.toggle('active', page.id === `section-${section}`);
    });
    document.getElementById('section-title').textContent = sectionTitles[section] || section;
    loadSection(section);
  }

  function loadSection(section) {
    switch (section) {
      case 'ai': return loadAiSection();
      case 'finance': return loadFinanceSection();
      case 'stocks': return loadStocksSection();
      case 'motivation': return loadMotivationSection();
      case 'health': return loadHealthSection();
      default: return;
    }
  }

  // ---------------------------------------------------------------------
  // Header: status / refresh
  // ---------------------------------------------------------------------

  async function refreshStatus() {
    try {
      const status = await apiGet('/api/status');
      const indicator = document.getElementById('ollama-indicator');
      indicator.textContent = status.ollamaAvailable ? 'Ollama: available' : 'Ollama: not running';

      const lastUpdatedEl = document.getElementById('last-updated');
      if (status.lastResearchRun) {
        lastUpdatedEl.textContent = `Last updated: ${formatRelativeTime(status.lastResearchRun)}`;
      } else {
        lastUpdatedEl.textContent = 'Last updated: never (hit Refresh Now)';
      }
      return status;
    } catch (err) {
      console.error('Failed to load status', err);
      return null;
    }
  }

  function initRefreshButton() {
    const btn = document.getElementById('refresh-btn');
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      btn.textContent = 'Refreshing...';
      try {
        const statusBefore = await apiGet('/api/status');
        const previousRun = statusBefore.lastResearchRun;
        await apiSend('/api/refresh', 'POST');

        if (refreshPolling) clearInterval(refreshPolling);
        let attempts = 0;
        refreshPolling = setInterval(async () => {
          attempts++;
          const status = await refreshStatus();
          const runChanged = status && status.lastResearchRun && status.lastResearchRun !== previousRun;
          const stoppedRunning = status && !status.running;
          if (runChanged || attempts > 60) {
            clearInterval(refreshPolling);
            refreshPolling = null;
            btn.disabled = false;
            btn.textContent = 'Refresh Now';
            // Invalidate caches and reload whatever section is showing
            Object.keys(cache).forEach((k) => delete cache[k]);
            loadSection(currentSection);
          } else if (attempts > 3 && stoppedRunning && !runChanged) {
            // Run already finished before we started polling meaningfully; stop waiting forever
            clearInterval(refreshPolling);
            refreshPolling = null;
            btn.disabled = false;
            btn.textContent = 'Refresh Now';
            Object.keys(cache).forEach((k) => delete cache[k]);
            loadSection(currentSection);
          }
        }, 2000);
      } catch (err) {
        console.error('Refresh failed', err);
        btn.disabled = false;
        btn.textContent = 'Refresh Now';
      }
    });
  }

  // ---------------------------------------------------------------------
  // AI section
  // ---------------------------------------------------------------------

  async function loadAiSection() {
    const listEl = document.getElementById('ai-news-list');
    if (!cache.ai) {
      try {
        cache.ai = await apiGet('/api/section/ai');
      } catch (err) {
        listEl.innerHTML = `<p class="empty-state">Failed to load AI news.</p>`;
        return;
      }
    }
    renderAiSection(cache.ai);
  }

  function renderAiSection(data) {
    const briefingCard = document.getElementById('ai-briefing-card');
    const briefingText = document.getElementById('ai-briefing-text');
    if (data.briefing) {
      briefingText.textContent = data.briefing;
      briefingCard.classList.remove('hidden');
    } else {
      briefingCard.classList.add('hidden');
    }

    const listEl = document.getElementById('ai-news-list');
    const items = data.items || [];
    if (items.length === 0) {
      listEl.innerHTML = `<p class="empty-state">No data yet &mdash; hit Refresh Now.</p>`;
    } else {
      listEl.innerHTML = '';
      items.forEach((item) => listEl.appendChild(buildNewsItem(item)));
    }

    const resourcesGrid = document.getElementById('ai-resources-grid');
    resourcesGrid.innerHTML = '';
    (data.resources || []).forEach((r) => resourcesGrid.appendChild(buildResourceCard(r)));
  }

  function buildNewsItem(item) {
    const wrap = document.createElement('div');
    wrap.className = 'news-item';

    const main = document.createElement('div');
    main.className = 'news-item-main';

    const link = document.createElement('a');
    link.className = 'news-item-title';
    link.href = item.url || '#';
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = item.title || '(untitled)'; // textContent -> safe from injection

    const meta = document.createElement('div');
    meta.className = 'news-item-meta';

    const badge = document.createElement('span');
    badge.className = 'badge';
    badge.textContent = item.source || 'Unknown';
    meta.appendChild(badge);

    if (item.points) {
      const points = document.createElement('span');
      points.textContent = `${item.points} pts`;
      meta.appendChild(points);
    }

    if (item.publishedAt) {
      const time = document.createElement('span');
      time.textContent = formatRelativeTime(item.publishedAt);
      meta.appendChild(time);
    }

    main.appendChild(link);
    main.appendChild(meta);
    wrap.appendChild(main);
    return wrap;
  }

  function buildResourceCard(resource) {
    const card = document.createElement('div');
    card.className = 'resource-card';

    const title = document.createElement('h4');
    const link = document.createElement('a');
    link.href = resource.url || '#';
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = resource.title || 'Untitled';
    title.appendChild(link);

    const desc = document.createElement('p');
    desc.textContent = resource.description || '';

    card.appendChild(title);
    card.appendChild(desc);
    return card;
  }

  // ---------------------------------------------------------------------
  // Stocks section
  // ---------------------------------------------------------------------

  async function loadStocksSection() {
    if (!cache.stocks) {
      try {
        cache.stocks = await apiGet('/api/section/stocks');
      } catch (err) {
        document.getElementById('stocks-news-list').innerHTML = `<p class="empty-state">Failed to load stock news.</p>`;
        return;
      }
    }
    renderStocksSection(cache.stocks);
    await loadWatchlistAndQuotes();
  }

  function renderStocksSection(data) {
    const briefingCard = document.getElementById('stocks-briefing-card');
    const briefingText = document.getElementById('stocks-briefing-text');
    if (data.briefing) {
      briefingText.textContent = data.briefing;
      briefingCard.classList.remove('hidden');
    } else {
      briefingCard.classList.add('hidden');
    }

    const listEl = document.getElementById('stocks-news-list');
    const items = data.items || [];
    if (items.length === 0) {
      listEl.innerHTML = `<p class="empty-state">No data yet &mdash; hit Refresh Now.</p>`;
    } else {
      listEl.innerHTML = '';
      items.forEach((item) => listEl.appendChild(buildNewsItem(item)));
    }

    const suggestionsEl = document.getElementById('stocks-suggestions-list');
    suggestionsEl.innerHTML = '';
    (data.suggestions || []).forEach((s) => {
      const card = document.createElement('div');
      card.className = 'suggestion-card';

      const idea = document.createElement('p');
      idea.className = 'suggestion-idea';
      idea.textContent = s.idea || '';

      const basedOn = document.createElement('p');
      basedOn.className = 'suggestion-based-on';
      basedOn.textContent = s.basedOn ? `Based on: ${s.basedOn}` : '';

      const disclaimer = document.createElement('p');
      disclaimer.className = 'suggestion-disclaimer';
      disclaimer.textContent = s.disclaimer || 'Not financial advice.';

      card.appendChild(idea);
      card.appendChild(basedOn);
      card.appendChild(disclaimer);
      suggestionsEl.appendChild(card);
    });
    if ((data.suggestions || []).length === 0) {
      suggestionsEl.innerHTML = `<p class="empty-state">No suggestions yet &mdash; hit Refresh Now.</p>`;
    }

    const chipsEl = document.getElementById('trending-tickers-chips');
    chipsEl.innerHTML = '';
    (data.trendingTickers || []).forEach((ticker) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'chip';
      chip.textContent = ticker;
      chip.addEventListener('click', () => {
        document.getElementById('watchlist-symbol').value = ticker;
      });
      chipsEl.appendChild(chip);
    });
    if ((data.trendingTickers || []).length === 0) {
      chipsEl.innerHTML = `<p class="empty-state">No trending tickers detected yet.</p>`;
    }
  }

  async function loadWatchlistAndQuotes() {
    const tbody = document.querySelector('#watchlist-table tbody');
    try {
      const watchlist = await apiGet('/api/watchlist');
      if (!watchlist.symbols || watchlist.symbols.length === 0) {
        tbody.innerHTML = `<tr><td colspan="4" class="empty-state">No symbols in your watchlist yet.</td></tr>`;
        return;
      }
      tbody.innerHTML = `<tr><td colspan="4" class="empty-state">Loading quotes&hellip;</td></tr>`;
      const quotesResp = await apiGet('/api/stock-quotes');
      const quotes = quotesResp.quotes || [];
      const bySymbol = {};
      quotes.forEach((q) => { bySymbol[q.symbol] = q; });

      tbody.innerHTML = '';
      watchlist.symbols.forEach((symbol) => {
        const q = bySymbol[symbol] || { symbol, error: true };
        const tr = document.createElement('tr');

        const symTd = document.createElement('td');
        symTd.textContent = symbol;

        const priceTd = document.createElement('td');
        const changeTd = document.createElement('td');
        if (q.error) {
          priceTd.textContent = 'N/A';
          changeTd.textContent = 'N/A';
        } else {
          priceTd.textContent = formatCurrency(q.price);
          const pct = q.changePercent;
          changeTd.textContent = `${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%`;
          changeTd.className = pct >= 0 ? 'positive' : 'negative';
        }

        const actionTd = document.createElement('td');
        const removeBtn = document.createElement('button');
        removeBtn.className = 'btn-danger-icon';
        removeBtn.textContent = '✕';
        removeBtn.title = 'Remove from watchlist';
        removeBtn.addEventListener('click', async () => {
          try {
            await apiSend(`/api/watchlist/${encodeURIComponent(symbol)}`, 'DELETE');
            await loadWatchlistAndQuotes();
          } catch (err) {
            alert(`Failed to remove ${symbol}: ${err.message}`);
          }
        });
        actionTd.appendChild(removeBtn);

        tr.appendChild(symTd);
        tr.appendChild(priceTd);
        tr.appendChild(changeTd);
        tr.appendChild(actionTd);
        tbody.appendChild(tr);
      });
    } catch (err) {
      tbody.innerHTML = `<tr><td colspan="4" class="empty-state">Failed to load watchlist.</td></tr>`;
    }
  }

  function initWatchlistForm() {
    const form = document.getElementById('watchlist-form');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const input = document.getElementById('watchlist-symbol');
      const symbol = input.value.trim();
      if (!symbol) return;
      try {
        await apiSend('/api/watchlist', 'POST', { symbol });
        input.value = '';
        await loadWatchlistAndQuotes();
      } catch (err) {
        alert(`Failed to add symbol: ${err.message}`);
      }
    });
  }

  // ---------------------------------------------------------------------
  // Motivation section
  // ---------------------------------------------------------------------

  async function loadMotivationSection() {
    if (!cache.motivation) {
      try {
        cache.motivation = await apiGet('/api/section/motivation');
      } catch (err) {
        document.getElementById('quote-of-day-text').textContent = 'Failed to load motivation data.';
        return;
      }
    }
    renderMotivationSection(cache.motivation);
  }

  function renderMotivationSection(data) {
    const quotes = data.quotes || [];
    const quoteText = document.getElementById('quote-of-day-text');
    const quoteAuthor = document.getElementById('quote-of-day-author');

    if (quotes.length === 0) {
      quoteText.textContent = 'No data yet — hit Refresh Now.';
      quoteAuthor.textContent = '';
    } else {
      quoteText.textContent = quotes[0].text;
      quoteAuthor.textContent = `— ${quotes[0].author}`;
    }

    const moreList = document.getElementById('more-quotes-list');
    moreList.innerHTML = '';
    quotes.slice(1).forEach((q) => {
      const item = document.createElement('div');
      item.className = 'quote-list-item';
      const p = document.createElement('p');
      p.textContent = q.text;
      const span = document.createElement('span');
      span.textContent = `— ${q.author}`;
      item.appendChild(p);
      item.appendChild(span);
      moreList.appendChild(item);
    });
    if (quotes.length <= 1) {
      moreList.innerHTML = `<p class="empty-state">No additional quotes yet.</p>`;
    }

    const resourcesGrid = document.getElementById('motivation-resources-grid');
    resourcesGrid.innerHTML = '';
    (data.resources || []).forEach((r) => resourcesGrid.appendChild(buildResourceCard(r)));
  }

  // ---------------------------------------------------------------------
  // Health section
  // ---------------------------------------------------------------------

  async function loadHealthSection() {
    if (!cache['health-suggestions']) {
      try {
        cache['health-suggestions'] = await apiGet('/api/section/health-suggestions');
      } catch (err) {
        document.getElementById('workout-of-day-content').innerHTML = `<p class="empty-state">Failed to load suggestions.</p>`;
      }
    }
    if (cache['health-suggestions']) {
      renderHealthSuggestions(cache['health-suggestions']);
    }
    await loadHealthLog();
    refreshGoogleHealthModal();
  }

  function renderWorkoutSummary(workout) {
    const container = document.createElement('div');
    const meta = document.createElement('div');
    meta.className = 'workout-meta-row';

    const catBadge = document.createElement('span');
    catBadge.className = 'badge';
    catBadge.textContent = workout.category;
    meta.appendChild(catBadge);

    const duration = document.createElement('span');
    duration.textContent = `${workout.duration_min} min`;
    meta.appendChild(duration);

    const difficulty = document.createElement('span');
    difficulty.textContent = workout.difficulty;
    meta.appendChild(difficulty);

    const desc = document.createElement('p');
    desc.textContent = workout.description;

    const list = document.createElement('ul');
    list.className = 'workout-exercise-list';
    (workout.exercises || []).forEach((ex) => {
      const li = document.createElement('li');
      li.textContent = ex;
      list.appendChild(li);
    });

    const title = document.createElement('h4');
    title.textContent = workout.name;

    container.appendChild(title);
    container.appendChild(meta);
    container.appendChild(desc);
    container.appendChild(list);
    return container;
  }

  function renderHealthSuggestions(data) {
    const wodContent = document.getElementById('workout-of-day-content');
    wodContent.innerHTML = '';
    if (data.workoutOfTheDay) {
      wodContent.appendChild(renderWorkoutSummary(data.workoutOfTheDay));
    } else {
      wodContent.innerHTML = `<p class="empty-state">No data yet — hit Refresh Now.</p>`;
    }

    const tipText = document.getElementById('health-tip-text');
    tipText.textContent = data.tip || 'No tip yet — hit Refresh Now.';

    const alternatesGrid = document.getElementById('alternates-grid');
    alternatesGrid.innerHTML = '';
    (data.alternates || []).forEach((w) => {
      const card = document.createElement('div');
      card.className = 'resource-card';
      const title = document.createElement('h4');
      title.textContent = w.name;
      const meta = document.createElement('p');
      meta.textContent = `${w.category} • ${w.duration_min} min • ${w.difficulty}`;
      const desc = document.createElement('p');
      desc.textContent = w.description;
      card.appendChild(title);
      card.appendChild(meta);
      card.appendChild(desc);
      alternatesGrid.appendChild(card);
    });
    if ((data.alternates || []).length === 0) {
      alternatesGrid.innerHTML = `<p class="empty-state">No alternates yet.</p>`;
    }
  }

  async function loadHealthLog() {
    try {
      const health = await apiGet('/api/health');
      cache.health = health;
      renderHealthLog(health);
    } catch (err) {
      document.querySelector('#workouts-table tbody').innerHTML =
        `<tr><td colspan="6" class="empty-state">Failed to load workout history.</td></tr>`;
    }
  }

  function renderHealthLog(health) {
    const workouts = (health.workouts || []).slice().sort((a, b) => (a.date < b.date ? 1 : -1));
    const tbody = document.querySelector('#workouts-table tbody');
    tbody.innerHTML = '';
    if (workouts.length === 0) {
      tbody.innerHTML = `<tr><td colspan="6" class="empty-state">No workouts logged yet.</td></tr>`;
    } else {
      workouts.forEach((w) => {
        const tr = document.createElement('tr');

        const dateTd = document.createElement('td');
        dateTd.textContent = w.date;
        const typeTd = document.createElement('td');
        typeTd.textContent = w.type;
        const durationTd = document.createElement('td');
        durationTd.textContent = `${w.duration_min} min`;
        const caloriesTd = document.createElement('td');
        caloriesTd.textContent = w.calories !== null && w.calories !== undefined ? w.calories : '—';
        const notesTd = document.createElement('td');
        notesTd.textContent = w.notes || '';

        const actionTd = document.createElement('td');
        const delBtn = document.createElement('button');
        delBtn.className = 'btn-danger-icon';
        delBtn.textContent = '✕';
        delBtn.title = 'Delete workout';
        delBtn.addEventListener('click', async () => {
          try {
            await apiSend(`/api/health/workouts/${encodeURIComponent(w.id)}`, 'DELETE');
            await loadHealthLog();
          } catch (err) {
            alert(`Failed to delete workout: ${err.message}`);
          }
        });
        actionTd.appendChild(delBtn);

        tr.appendChild(dateTd);
        tr.appendChild(typeTd);
        tr.appendChild(durationTd);
        tr.appendChild(caloriesTd);
        tr.appendChild(notesTd);
        tr.appendChild(actionTd);
        tbody.appendChild(tr);
      });
    }

    renderHealthStats(workouts);
    renderWeeklyMinutesChart(workouts);
  }

  function statCard(label, value) {
    const card = document.createElement('div');
    card.className = 'card stat-card';
    const labelEl = document.createElement('div');
    labelEl.className = 'stat-label';
    labelEl.textContent = label;
    const valueEl = document.createElement('div');
    valueEl.className = 'stat-value';
    valueEl.textContent = value;
    card.appendChild(labelEl);
    card.appendChild(valueEl);
    return card;
  }

  function renderHealthStats(workouts) {
    // Streak: consecutive days (including today or yesterday) with a logged workout.
    const daysWithWorkout = new Set(workouts.map((w) => w.date));
    let streak = 0;
    let cursor = new Date();
    // Allow streak to still count if today has no workout yet, starting from yesterday.
    if (!daysWithWorkout.has(todayIso())) {
      cursor.setDate(cursor.getDate() - 1);
    }
    while (true) {
      const iso = cursor.toISOString().slice(0, 10);
      if (daysWithWorkout.has(iso)) {
        streak++;
        cursor.setDate(cursor.getDate() - 1);
      } else {
        break;
      }
    }

    const now = new Date();
    const startOfWeek = new Date(now);
    const dayOfWeek = (now.getDay() + 6) % 7; // Monday = 0
    startOfWeek.setDate(now.getDate() - dayOfWeek);
    startOfWeek.setHours(0, 0, 0, 0);

    const workoutsThisWeek = workouts.filter((w) => new Date(w.date) >= startOfWeek).length;

    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const workoutsThisMonth = workouts.filter((w) => new Date(w.date) >= startOfMonth);
    const minutesThisMonth = workoutsThisMonth.reduce((sum, w) => sum + (Number(w.duration_min) || 0), 0);
    const avgSessionMinutes = workoutsThisMonth.length
      ? Math.round(minutesThisMonth / workoutsThisMonth.length)
      : 0;

    const kpiRow = document.getElementById('health-kpis');
    kpiRow.innerHTML = '';
    kpiRow.appendChild(statCard('Streak', `${streak} day${streak === 1 ? '' : 's'}`));
    kpiRow.appendChild(statCard('Workouts This Week', String(workoutsThisWeek)));
    kpiRow.appendChild(statCard('Minutes This Month', String(minutesThisMonth)));
    kpiRow.appendChild(statCard('Avg Session Length', `${avgSessionMinutes} min`));
  }

  function renderWeeklyMinutesChart(workouts) {
    const days = [];
    const labels = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const iso = d.toISOString().slice(0, 10);
      days.push(iso);
      labels.push(d.toLocaleDateString(undefined, { weekday: 'short' }));
    }
    const minutesByDay = days.map((iso) =>
      workouts.filter((w) => w.date === iso).reduce((sum, w) => sum + (Number(w.duration_min) || 0), 0)
    );

    renderChart('weekly-volume-chart', 'bar', {
      labels,
      datasets: [{
        label: 'Minutes',
        data: minutesByDay,
        backgroundColor: '#6c5ce7'
      }]
    }, {
      scales: {
        y: { beginAtZero: true, ticks: { color: '#9aa3b2' }, grid: { color: '#2a303c' } },
        x: { ticks: { color: '#9aa3b2' }, grid: { display: false } }
      },
      plugins: { legend: { display: false } }
    });
  }

  function initWorkoutForm() {
    const form = document.getElementById('workout-form');
    document.getElementById('workout-date').value = todayIso();
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const date = document.getElementById('workout-date').value || todayIso();
      const type = document.getElementById('workout-type').value;
      const duration_min = document.getElementById('workout-duration').value;
      const caloriesRaw = document.getElementById('workout-calories').value;
      const notes = document.getElementById('workout-notes').value;
      try {
        await apiSend('/api/health/workouts', 'POST', {
          date,
          type,
          duration_min: Number(duration_min),
          calories: caloriesRaw === '' ? null : Number(caloriesRaw),
          notes
        });
        form.reset();
        document.getElementById('workout-date').value = todayIso();
        await loadHealthLog();
      } catch (err) {
        alert(`Failed to log workout: ${err.message}`);
      }
    });
  }

  // ---------------------------------------------------------------------
  // Finance section
  // ---------------------------------------------------------------------

  async function loadFinanceSection() {
    try {
      cache.finance = await apiGet('/api/finance');
    } catch (err) {
      console.error('Failed to load finance data', err);
      cache.finance = { assets: [], transactions: [] };
    }
    renderFinanceSection(cache.finance);
  }

  function currentMonthKey(date = new Date()) {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
  }

  function renderFinanceSection(finance) {
    const assets = finance.assets || [];
    const transactions = finance.transactions || [];

    const totalAssets = assets.reduce((sum, a) => sum + (Number(a.value) || 0), 0);
    document.getElementById('fin-total-assets').textContent = formatCurrency(totalAssets);

    const nowKey = currentMonthKey();
    const monthTransactions = transactions.filter((t) => (t.date || '').slice(0, 7) === nowKey && Number(t.amount) < 0);
    const monthSpending = monthTransactions.reduce((sum, t) => sum + Math.abs(Number(t.amount) || 0), 0);
    document.getElementById('fin-month-spending').textContent = formatCurrency(monthSpending);

    const categoryTotals = {};
    monthTransactions.forEach((t) => {
      const cat = t.category || 'Uncategorized';
      categoryTotals[cat] = (categoryTotals[cat] || 0) + Math.abs(Number(t.amount) || 0);
    });
    const topCategory = Object.keys(categoryTotals).sort((a, b) => categoryTotals[b] - categoryTotals[a])[0];
    document.getElementById('fin-top-category').textContent = topCategory || 'None';

    renderAssetsTable(assets);
    renderTransactionsTable(transactions);
    renderAssetsPieChart(assets);
    renderSpendingBarChart(transactions);
    renderSpendingLineChart(transactions);
    renderSavingsInsights(transactions);
  }

  function renderAssetsTable(assets) {
    const tbody = document.querySelector('#assets-table tbody');
    tbody.innerHTML = '';
    if (assets.length === 0) {
      tbody.innerHTML = `<tr><td colspan="5" class="empty-state">No assets yet.</td></tr>`;
      return;
    }
    assets.forEach((a) => {
      const tr = document.createElement('tr');
      const nameTd = document.createElement('td');
      nameTd.textContent = a.name;
      const typeTd = document.createElement('td');
      typeTd.textContent = a.type;
      const valueTd = document.createElement('td');
      valueTd.textContent = formatCurrency(a.value);
      const dateTd = document.createElement('td');
      dateTd.textContent = a.date ? new Date(a.date).toLocaleDateString() : '';

      const actionTd = document.createElement('td');
      const delBtn = document.createElement('button');
      delBtn.className = 'btn-danger-icon';
      delBtn.textContent = '✕';
      delBtn.title = 'Delete asset';
      delBtn.addEventListener('click', async () => {
        try {
          await apiSend(`/api/finance/assets/${encodeURIComponent(a.id)}`, 'DELETE');
          await loadFinanceSection();
        } catch (err) {
          alert(`Failed to delete asset: ${err.message}`);
        }
      });
      actionTd.appendChild(delBtn);

      tr.appendChild(nameTd);
      tr.appendChild(typeTd);
      tr.appendChild(valueTd);
      tr.appendChild(dateTd);
      tr.appendChild(actionTd);
      tbody.appendChild(tr);
    });
  }

  function renderTransactionsTable(transactions) {
    const tbody = document.querySelector('#transactions-table tbody');
    tbody.innerHTML = '';
    const sorted = transactions.slice().sort((a, b) => (a.date < b.date ? 1 : -1));
    if (sorted.length === 0) {
      tbody.innerHTML = `<tr><td colspan="5" class="empty-state">No transactions yet.</td></tr>`;
      return;
    }
    sorted.forEach((t) => {
      const tr = document.createElement('tr');
      const dateTd = document.createElement('td');
      dateTd.textContent = t.date;
      const descTd = document.createElement('td');
      descTd.textContent = t.description;
      const catTd = document.createElement('td');
      catTd.textContent = t.category;
      const amountTd = document.createElement('td');
      const amt = Number(t.amount) || 0;
      amountTd.textContent = formatCurrency(amt);
      amountTd.className = amt < 0 ? 'negative' : 'positive';

      const actionTd = document.createElement('td');
      const delBtn = document.createElement('button');
      delBtn.className = 'btn-danger-icon';
      delBtn.textContent = '✕';
      delBtn.title = 'Delete transaction';
      delBtn.addEventListener('click', async () => {
        try {
          await apiSend(`/api/finance/transactions/${encodeURIComponent(t.id)}`, 'DELETE');
          await loadFinanceSection();
        } catch (err) {
          alert(`Failed to delete transaction: ${err.message}`);
        }
      });
      actionTd.appendChild(delBtn);

      tr.appendChild(dateTd);
      tr.appendChild(descTd);
      tr.appendChild(catTd);
      tr.appendChild(amountTd);
      tr.appendChild(actionTd);
      tbody.appendChild(tr);
    });
  }

  const CHART_COLORS = ['#6c5ce7', '#2ecc71', '#e74c3c', '#f1c40f', '#3498db', '#e67e22', '#1abc9c', '#9b59b6'];

  function renderChart(canvasId, type, data, options) {
    const canvas = document.getElementById(canvasId);
    if (!canvas) return;
    if (charts[canvasId]) {
      charts[canvasId].destroy();
    }
    charts[canvasId] = new Chart(canvas.getContext('2d'), {
      type,
      data,
      options: Object.assign({ responsive: true, maintainAspectRatio: false }, options || {})
    });
  }

  function renderAssetsPieChart(assets) {
    const totalsByType = {};
    assets.forEach((a) => {
      totalsByType[a.type] = (totalsByType[a.type] || 0) + (Number(a.value) || 0);
    });
    const labels = Object.keys(totalsByType);
    const values = labels.map((l) => totalsByType[l]);

    if (labels.length === 0) {
      if (charts['assets-pie-chart']) {
        charts['assets-pie-chart'].destroy();
        delete charts['assets-pie-chart'];
      }
      return;
    }

    renderChart('assets-pie-chart', 'pie', {
      labels,
      datasets: [{ data: values, backgroundColor: CHART_COLORS }]
    }, {
      plugins: { legend: { position: 'bottom', labels: { color: '#e8eaed' } } }
    });
  }

  function renderSpendingBarChart(transactions) {
    const nowKey = currentMonthKey();
    const monthTx = transactions.filter((t) => (t.date || '').slice(0, 7) === nowKey && Number(t.amount) < 0);
    const totalsByCategory = {};
    monthTx.forEach((t) => {
      const cat = t.category || 'Uncategorized';
      totalsByCategory[cat] = (totalsByCategory[cat] || 0) + Math.abs(Number(t.amount) || 0);
    });
    const labels = Object.keys(totalsByCategory);
    const values = labels.map((l) => totalsByCategory[l]);

    renderChart('spending-bar-chart', 'bar', {
      labels: labels.length ? labels : ['No spending this month'],
      datasets: [{
        label: 'Spending',
        data: labels.length ? values : [0],
        backgroundColor: '#e74c3c'
      }]
    }, {
      scales: {
        y: { beginAtZero: true, ticks: { color: '#9aa3b2' }, grid: { color: '#2a303c' } },
        x: { ticks: { color: '#9aa3b2' }, grid: { display: false } }
      },
      plugins: { legend: { display: false } }
    });
  }

  function renderSpendingLineChart(transactions) {
    const totalsByMonth = {};
    transactions.filter((t) => Number(t.amount) < 0).forEach((t) => {
      const key = (t.date || '').slice(0, 7);
      if (!key) return;
      totalsByMonth[key] = (totalsByMonth[key] || 0) + Math.abs(Number(t.amount) || 0);
    });
    const labels = Object.keys(totalsByMonth).sort();
    const values = labels.map((l) => totalsByMonth[l]);

    renderChart('spending-line-chart', 'line', {
      labels: labels.length ? labels : ['No data'],
      datasets: [{
        label: 'Monthly Spending',
        data: labels.length ? values : [0],
        borderColor: '#6c5ce7',
        backgroundColor: 'rgba(108,92,231,0.15)',
        fill: true,
        tension: 0.3
      }]
    }, {
      scales: {
        y: { beginAtZero: true, ticks: { color: '#9aa3b2' }, grid: { color: '#2a303c' } },
        x: { ticks: { color: '#9aa3b2' }, grid: { display: false } }
      },
      plugins: { legend: { display: false } }
    });
  }

  function renderSavingsInsights(transactions) {
    const panel = document.getElementById('fin-insights');
    const list = document.getElementById('fin-insights-list');
    list.innerHTML = '';

    const spendingTx = transactions.filter((t) => Number(t.amount) < 0);
    if (spendingTx.length === 0) {
      panel.classList.add('hidden');
      return;
    }
    panel.classList.remove('hidden');

    const insights = [];

    // Category >30% of total spending
    const nowKey = currentMonthKey();
    const monthTx = spendingTx.filter((t) => (t.date || '').slice(0, 7) === nowKey);
    const monthTotal = monthTx.reduce((sum, t) => sum + Math.abs(Number(t.amount) || 0), 0);
    if (monthTotal > 0) {
      const totalsByCategory = {};
      monthTx.forEach((t) => {
        const cat = t.category || 'Uncategorized';
        totalsByCategory[cat] = (totalsByCategory[cat] || 0) + Math.abs(Number(t.amount) || 0);
      });
      Object.keys(totalsByCategory).forEach((cat) => {
        const pct = (totalsByCategory[cat] / monthTotal) * 100;
        if (pct > 30) {
          insights.push({
            type: 'flag',
            text: `"${cat}" makes up ${pct.toFixed(0)}% of this month's spending (${formatCurrency(totalsByCategory[cat])}) — consider reviewing this category for savings opportunities.`
          });
        }
      });
    }

    // Month-over-month increase > 20%
    const totalsByMonth = {};
    spendingTx.forEach((t) => {
      const key = (t.date || '').slice(0, 7);
      if (!key) return;
      totalsByMonth[key] = (totalsByMonth[key] || 0) + Math.abs(Number(t.amount) || 0);
    });
    const months = Object.keys(totalsByMonth).sort();
    if (months.length >= 2) {
      const lastMonth = months[months.length - 1];
      const prevMonth = months[months.length - 2];
      const lastTotal = totalsByMonth[lastMonth];
      const prevTotal = totalsByMonth[prevMonth];
      if (prevTotal > 0) {
        const change = ((lastTotal - prevTotal) / prevTotal) * 100;
        if (change > 20) {
          insights.push({
            type: 'flag',
            text: `Spending in ${lastMonth} is up ${change.toFixed(0)}% vs ${prevMonth} (${formatCurrency(lastTotal)} vs ${formatCurrency(prevTotal)}).`
          });
        }
      }
    }

    // 50/30/20 rule suggestion based on actual income (positive transactions) if available
    const incomeTx = transactions.filter((t) => Number(t.amount) > 0);
    const totalIncome = incomeTx.reduce((sum, t) => sum + Number(t.amount), 0);
    if (totalIncome > 0) {
      const needs = totalIncome * 0.5;
      const wants = totalIncome * 0.3;
      const savings = totalIncome * 0.2;
      insights.push({
        type: 'info',
        text: `Based on total recorded income of ${formatCurrency(totalIncome)}, a 50/30/20 split would suggest roughly ${formatCurrency(needs)} for needs, ${formatCurrency(wants)} for wants, and ${formatCurrency(savings)} for savings. You've spent ${formatCurrency(spendingTx.reduce((s, t) => s + Math.abs(Number(t.amount)), 0))} in total so far.`
      });
    }

    if (insights.length === 0) {
      insights.push({ type: 'info', text: 'No spending flags detected yet. Keep logging transactions for more personalized insights.' });
    }

    insights.forEach((insight) => {
      const div = document.createElement('div');
      div.className = `insight-item ${insight.type}`;
      div.textContent = insight.text;
      list.appendChild(div);
    });
  }

  function initFinanceForms() {
    document.getElementById('asset-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = document.getElementById('asset-name').value.trim();
      const type = document.getElementById('asset-type').value;
      const value = document.getElementById('asset-value').value;
      if (!name) return;
      try {
        await apiSend('/api/finance/assets', 'POST', { name, type, value: Number(value) });
        e.target.reset();
        await loadFinanceSection();
      } catch (err) {
        alert(`Failed to add asset: ${err.message}`);
      }
    });

    const txnDateInput = document.getElementById('txn-date');
    txnDateInput.value = todayIso();
    document.getElementById('transaction-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const date = document.getElementById('txn-date').value || todayIso();
      const description = document.getElementById('txn-description').value.trim();
      const category = document.getElementById('txn-category').value.trim();
      const amount = Math.abs(Number(document.getElementById('txn-amount').value));
      const kind = document.getElementById('txn-kind').value;
      if (!description) return;
      try {
        await apiSend('/api/finance/transactions', 'POST', {
          // Convention throughout the app: spending is negative, income positive.
          date, description, category, amount: kind === 'expense' ? -amount : amount
        });
        e.target.reset();
        txnDateInput.value = todayIso();
        await loadFinanceSection();
      } catch (err) {
        alert(`Failed to add transaction: ${err.message}`);
      }
    });

    document.getElementById('csv-import-btn').addEventListener('click', async () => {
      const resultEl = document.getElementById('csv-import-result');
      const csvText = document.getElementById('csv-input').value.trim();
      if (!csvText) {
        resultEl.textContent = 'Paste or choose a CSV file first.';
        return;
      }
      try {
        const result = await apiSend('/api/finance/import-csv', 'POST', { csv: csvText });
        resultEl.textContent = `Imported ${result.imported} transaction(s).${result.errors && result.errors.length ? ` ${result.errors.length} row(s) had errors.` : ''}`;
        document.getElementById('csv-input').value = '';
        await loadFinanceSection();
      } catch (err) {
        resultEl.textContent = `Import failed: ${err.message}`;
      }
    });

    document.getElementById('csv-file-input').addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        document.getElementById('csv-input').value = String(reader.result || '');
      };
      reader.readAsText(file);
    });
  }

  // ---------------------------------------------------------------------
  // Google Health
  // ---------------------------------------------------------------------

  async function refreshGoogleHealthModal() {
    const setupEl = document.getElementById('google-health-setup');
    const connectedEl = document.getElementById('google-health-connected');
    const infoEl = document.getElementById('google-health-sync-info');
    const statusEl = document.getElementById('google-health-status');
    try {
      const status = await apiGet('/api/google-health/status');
      if (status.connected) {
        setupEl.classList.add('hidden');
        connectedEl.classList.remove('hidden');
        infoEl.textContent = status.lastSyncAt
          ? `Last synced ${formatRelativeTime(status.lastSyncAt)} (${status.lastSyncCount} new workout(s)).`
          : 'Not synced yet — click Sync Now.';
        statusEl.textContent = 'Connected';
      } else {
        setupEl.classList.remove('hidden');
        connectedEl.classList.add('hidden');
        statusEl.textContent = status.configured ? 'Not connected yet' : '';
      }
    } catch (err) {
      statusEl.textContent = '';
    }
  }

  // ---------------------------------------------------------------------
  // Modals
  // ---------------------------------------------------------------------

  function initModals() {
    const bankBtn = document.getElementById('connect-bank-btn');
    const bankModal = document.getElementById('bank-modal');
    bankBtn.addEventListener('click', () => bankModal.classList.remove('hidden'));

    const googleBtn = document.getElementById('connect-google-btn');
    const googleModal = document.getElementById('google-health-modal');
    googleBtn.addEventListener('click', () => {
      googleModal.classList.remove('hidden');
      refreshGoogleHealthModal();
    });

    document.getElementById('google-redirect-uri').textContent =
      `${window.location.origin}/auth/google/callback`;

    document.getElementById('google-save-credentials-btn').addEventListener('click', async () => {
      const clientId = document.getElementById('google-client-id').value.trim();
      const clientSecret = document.getElementById('google-client-secret').value.trim();
      const resultEl = document.getElementById('google-setup-result');
      if (!clientId || !clientSecret) {
        resultEl.textContent = 'Enter both the Client ID and Client Secret.';
        return;
      }
      try {
        resultEl.textContent = 'Saving...';
        await apiSend('/api/google-health/credentials', 'POST', { clientId, clientSecret });
        resultEl.textContent = 'Saved. Redirecting to Google to authorize...';
        window.location.href = '/auth/google';
      } catch (err) {
        resultEl.textContent = `Failed to save: ${err.message}`;
      }
    });

    document.getElementById('google-sync-now-btn').addEventListener('click', async () => {
      const infoEl = document.getElementById('google-health-sync-info');
      infoEl.textContent = 'Syncing...';
      try {
        const result = await apiSend('/api/google-health/sync', 'POST');
        infoEl.textContent = `Synced ${result.imported} new workout(s) (${result.total} found in the last 30 days).`;
        await loadHealthSection();
      } catch (err) {
        infoEl.textContent = `Sync failed: ${err.message}`;
      }
    });

    document.getElementById('google-disconnect-btn').addEventListener('click', async () => {
      try {
        await apiSend('/api/google-health/disconnect', 'POST');
        await refreshGoogleHealthModal();
      } catch (err) {
        alert(`Failed to disconnect: ${err.message}`);
      }
    });

    document.querySelectorAll('.modal-close-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        btn.closest('.modal-overlay').classList.add('hidden');
      });
    });

    document.querySelectorAll('.modal-overlay').forEach((overlay) => {
      overlay.addEventListener('click', (e) => {
        if (e.target === overlay) overlay.classList.add('hidden');
      });
    });
  }

  // ---------------------------------------------------------------------
  // Init
  // ---------------------------------------------------------------------

  document.addEventListener('DOMContentLoaded', () => {
    initNav();
    initRefreshButton();
    initWatchlistForm();
    initWorkoutForm();
    initFinanceForms();
    initModals();

    refreshStatus();
    setInterval(refreshStatus, 30000);

    showSection('ai');
  });
})();
