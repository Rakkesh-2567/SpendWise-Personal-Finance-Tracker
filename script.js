/* ==========================================================================
   SpendWise – frontend logic
   Google Sheets is the database. Every record is read from and written to the
   Apps Script Web App (see Code.gs). The screen only changes after the server
   confirms a save. Monthly savings target is kept in this browser.
   ========================================================================== */
(function () {
  'use strict';

  /* ---------- Configuration ---------- */
  const SPENDWISE_CONFIG = {
    API_URL: 'https://script.google.com/macros/s/AKfycbwyVKUMuey7Xpgce890lf8FvAgSyqvZgQZh-JYGBiJblySwfWHv2uROVAnIy_AqEVE7GQ/exec',
    API_KEY: '', // Only needed if you added an API_KEY Script Property in Apps Script.
    REQUEST_TIMEOUT_MS: 25000,
  };
  const SETTINGS_KEY = 'spendwise.settings.v1';
  const DEFAULT_SAVINGS_TARGET = 8000;
  const BUDGET_WARN_PERCENT = 75;
  const MAX_AMOUNT = 10000000;
  const CATEGORIES = {
    expense: ['Food & Dining', 'Bills & Utilities', 'Transportation', 'Shopping', 'Education', 'Entertainment'],
    income: ['Salary', 'Freelance', 'Other income'],
  };
  const ALL_CATEGORIES = CATEGORIES.expense.concat(CATEGORIES.income);
  const CHART_COLORS = ['#10b981', '#6ee7b7', '#cbd5e1', '#d97706', '#94a3b8', '#f87171'];
  const GOAL_ICONS = ['i-laptop', 'i-shield', 'i-plane', 'i-target'];

  /*
    Demo records for "Load demo data" (only offered while the sheet is empty).
    Format: [monthOffset, day, type, category, description, amount]
  */
  const DEMO_ROWS = [
    [0, 1, 'income', 'Salary', 'Monthly salary', 22000],
    [0, 15, 'income', 'Freelance', 'Design project', 3000],
    [0, 1, 'expense', 'Food & Dining', 'Groceries', 1850],
    [0, 3, 'expense', 'Bills & Utilities', 'Electricity bill', 1430],
    [0, 5, 'expense', 'Transportation', 'Fuel', 1200],
    [0, 6, 'expense', 'Shopping', 'Clothing', 1720],
    [0, 9, 'expense', 'Food & Dining', 'Dinner out', 1260],
    [0, 10, 'expense', 'Education', 'Online course', 2030],
    [0, 12, 'expense', 'Bills & Utilities', 'Internet', 999],
    [0, 13, 'expense', 'Transportation', 'Cab rides', 811],
    [0, 16, 'expense', 'Food & Dining', 'Groceries', 1500],
    [0, 17, 'expense', 'Bills & Utilities', 'Gas cylinder', 1001],
    [0, 19, 'expense', 'Entertainment', 'Streaming & movies', 1475],
    [0, 23, 'expense', 'Bills & Utilities', 'Mobile recharge', 1000],
    [0, 25, 'expense', 'Transportation', 'Fuel', 1124],
    [0, 27, 'expense', 'Shopping', 'Home essentials', 1050],
    [-1, 1, 'income', 'Salary', 'Monthly salary', 22000],
    [-1, 15, 'income', 'Freelance', 'Design project', 3000],
    [-1, 4, 'expense', 'Food & Dining', 'Groceries', 2600],
    [-1, 5, 'expense', 'Bills & Utilities', 'Electricity bill', 1500],
    [-1, 6, 'expense', 'Transportation', 'Fuel', 2000],
    [-1, 9, 'expense', 'Bills & Utilities', 'Water & gas', 1300],
    [-1, 11, 'expense', 'Food & Dining', 'Dining out', 2400],
    [-1, 12, 'expense', 'Shopping', 'Clothing', 2400],
    [-1, 14, 'expense', 'Education', 'Online course', 2000],
    [-1, 18, 'expense', 'Transportation', 'Cab rides', 1400],
    [-1, 20, 'expense', 'Bills & Utilities', 'Mobile & internet', 1500],
    [-1, 22, 'expense', 'Entertainment', 'Streaming & outings', 2200],
    [-1, 25, 'expense', 'Shopping', 'Home essentials', 1650],
    [-5, 1, 'income', 'Salary', 'Monthly salary', 25000],
    [-5, 20, 'expense', 'Food & Dining', 'Monthly spending (summary)', 19300],
    [-4, 1, 'income', 'Salary', 'Monthly salary', 25000],
    [-4, 20, 'expense', 'Food & Dining', 'Monthly spending (summary)', 21100],
    [-3, 1, 'income', 'Salary', 'Monthly salary', 25000],
    [-3, 20, 'expense', 'Food & Dining', 'Monthly spending (summary)', 18700],
    [-2, 1, 'income', 'Salary', 'Monthly salary', 25000],
    [-2, 20, 'expense', 'Food & Dining', 'Monthly spending (summary)', 22300],
  ];

  /* ---------- Small helpers ---------- */
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const fieldOf = (form, name) => form.elements.namedItem(name);
  const valueOf = (form, name) => {
    const f = fieldOf(form, name);
    return f ? String(f.value) : '';
  };
  const setText = (id, text) => {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  };
  const setBind = (name, text) => $$(`[data-bind="${name}"]`).forEach((el) => { el.textContent = text; });

  const fmtINR = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
  const money = (n) => fmtINR.format(Math.round(n) || 0);
  const compactINR = (v) => (Math.abs(v) >= 1000 ? `₹${Math.round(v / 1000)}k` : `₹${Math.round(v)}`);
  const percentOf = (part, whole) => (whole > 0 ? (part / whole) * 100 : 0);
  const clampPct = (v) => Math.max(0, Math.min(100, v));
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = (n) => String(n).padStart(2, '0');

  const addMonths = (d, n) => new Date(d.getFullYear(), d.getMonth() + n, 1);
  const monthKeyOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
  const isoOf = (monthDate, day) => `${monthDate.getFullYear()}-${pad(monthDate.getMonth() + 1)}-${pad(day)}`;
  const todayISO = () => { const d = new Date(); return isoOf(d, d.getDate()); };
  const fmtMonth = (d, opts) => new Intl.DateTimeFormat('en-IN', opts).format(d);
  const monthLong = (d) => fmtMonth(d, { month: 'long' });
  const monthShort = (d) => fmtMonth(d, { month: 'short' });
  const monthYear = (d) => fmtMonth(d, { month: 'long', year: 'numeric' });
  const dateLabel = (iso) => {
    const [y, m, d] = String(iso).split('-').map(Number);
    return fmtMonth(new Date(y, m - 1, d), { day: 'numeric', month: 'short', year: 'numeric' });
  };
  const errorMessage = (err) => (err && err.message) ? err.message : 'Something went wrong. Please try again.';

  /* ---------- API client (JSONP, works from file://) ---------- */
  class ApiFailure extends Error {
    constructor(code, message) {
      super(message);
      this.name = 'ApiFailure';
      this.code = code;
    }
  }

  let jsonpCounter = 0;

  function apiCall(action, params) {
    return new Promise((resolve, reject) => {
      if (!SPENDWISE_CONFIG.API_URL) {
        reject(new ApiFailure('NOT_CONFIGURED', 'The Google Apps Script URL is not configured.'));
        return;
      }
      jsonpCounter += 1;
      const callbackName = `swCallback_${Date.now().toString(36)}_${jsonpCounter}`;
      const query = new URLSearchParams();
      query.set('action', action);
      query.set('callback', callbackName);
      if (SPENDWISE_CONFIG.API_KEY) query.set('apiKey', SPENDWISE_CONFIG.API_KEY);
      Object.keys(params || {}).forEach((key) => {
        const value = params[key];
        if (value !== undefined && value !== null) query.set(key, String(value));
      });

      const script = document.createElement('script');
      let timer = null;
      const cleanup = () => {
        if (timer) clearTimeout(timer);
        delete window[callbackName];
        script.remove();
      };

      window[callbackName] = (payload) => {
        cleanup();
        if (payload && payload.success) {
          resolve(payload.data);
        } else {
          const error = (payload && payload.error) || {};
          reject(new ApiFailure(error.code || 'API_ERROR', error.message || 'The server returned an error.'));
        }
      };
      script.onerror = () => {
        cleanup();
        reject(new ApiFailure('NETWORK_ERROR', 'Could not reach Google Sheets. Check your connection and the Apps Script deployment.'));
      };
      timer = setTimeout(() => {
        cleanup();
        reject(new ApiFailure('TIMEOUT', 'Google Sheets did not respond in time. Please try again.'));
      }, SPENDWISE_CONFIG.REQUEST_TIMEOUT_MS);

      script.async = true;
      script.src = `${SPENDWISE_CONFIG.API_URL}?${query.toString()}`;
      document.head.appendChild(script);
    });
  }

  const Db = {
    listTransactions: () => apiCall('getTransactions'),
    addTransaction: (t) => apiCall('addTransaction', t),
    updateTransaction: (id, t) => apiCall('updateTransaction', Object.assign({ id }, t)),
    deleteTransaction: (id) => apiCall('deleteTransaction', { id }),

    listBudgets: () => apiCall('getBudgets'),
    addBudget: (b) => apiCall('addBudget', b),
    updateBudget: (id, b) => apiCall('updateBudget', Object.assign({ id }, b)),
    deleteBudget: (id) => apiCall('deleteBudget', { id }),

    listGoals: () => apiCall('getSavingsGoals'),
    addGoal: (g) => apiCall('addSavingsGoal', g),
    updateGoal: (id, g) => apiCall('updateSavingsGoal', Object.assign({ id }, g)),
    updateSavedAmount: (id, amountSaved) => apiCall('updateSavedAmount', { id, amountSaved }),
    deleteGoal: (id) => apiCall('deleteSavingsGoal', { id }),
  };

  /* ---------- Local settings (not stored in Sheets) ---------- */
  const Settings = {
    load() {
      try {
        const parsed = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
        const target = Number(parsed.monthlySavingsTarget);
        return { monthlySavingsTarget: Number.isFinite(target) && target >= 0 ? target : DEFAULT_SAVINGS_TARGET };
      } catch (err) {
        return { monthlySavingsTarget: DEFAULT_SAVINGS_TARGET };
      }
    },
    save(settings) {
      try {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
        return true;
      } catch (err) {
        return false;
      }
    },
  };

  /* ---------- State (mirrors the Google Sheet) ---------- */
  const state = {
    transactions: [],
    budgets: [],
    goals: [],
    settings: Settings.load(),
    loaded: false,
  };
  let selectedMonth = 'current';
  let editingTxId = null;
  let editingGoalId = null;
  let savingGoalId = null;
  let pendingConfirm = null;
  const charts = {};

  /* ---------- Derived calculations ---------- */
  function sortTransactions(list) {
    return list.sort((a, b) => (b.date.localeCompare(a.date)) || String(b.createdAt).localeCompare(String(a.createdAt)));
  }

  function totalsFor(txs, key) {
    const t = { income: 0, expense: 0, byCategory: {} };
    txs.forEach((tx) => {
      if (!tx.date.startsWith(key)) return;
      if (tx.type === 'income') {
        t.income += tx.amount;
      } else {
        t.expense += tx.amount;
        t.byCategory[tx.category] = (t.byCategory[tx.category] || 0) + tx.amount;
      }
    });
    t.savings = t.income - t.expense;
    return t;
  }

  function sumByType(txs, type) {
    return txs.reduce((total, tx) => (tx.type === type ? total + tx.amount : total), 0);
  }

  function weeklyExpenses(txs, key) {
    const weeks = [0, 0, 0, 0];
    txs.forEach((tx) => {
      if (tx.type !== 'expense' || !tx.date.startsWith(key)) return;
      const day = Number(tx.date.slice(8, 10));
      weeks[Math.min(3, Math.floor((day - 1) / 7))] += tx.amount;
    });
    return weeks;
  }

  function changeNote(current, previous, prevLabel) {
    if (previous <= 0) return `No ${prevLabel} data to compare`;
    const diff = ((current - previous) / previous) * 100;
    const rounded = Math.round(Math.abs(diff));
    if (rounded === 0) return `Same as ${prevLabel}`;
    return diff < 0 ? `${rounded}% lower vs ${prevLabel}` : `${rounded}% higher vs ${prevLabel}`;
  }

  function budgetProgress(budget, monthTotals) {
    const spent = monthTotals.byCategory[budget.category] || 0;
    const used = percentOf(spent, budget.monthlyLimit);
    let level = 'ok';
    if (used >= 100) level = 'danger';
    else if (used >= BUDGET_WARN_PERCENT) level = 'warn';
    return { spent, used, level };
  }

  function currentBudgets() {
    const now = new Date();
    const month = now.getMonth() + 1;
    const year = now.getFullYear();
    return state.budgets.filter((b) => b.month === month && b.year === year);
  }

  function topCategories(totals, count) {
    return Object.entries(totals.byCategory).sort((a, b) => b[1] - a[1]).slice(0, count);
  }

  /* ---------- Charts ---------- */
  function setupCharts() {
    if (typeof window.Chart === 'undefined') {
      console.warn('SpendWise: Chart.js did not load. Charts are unavailable.');
      return;
    }
    Chart.defaults.color = '#94a3b8';
    Chart.defaults.font.family = "'Instrument Sans', system-ui, sans-serif";
    Chart.defaults.borderColor = '#2b3854';

    const barDatasets = () => [
      { label: 'Income', data: [], backgroundColor: '#10b981', borderRadius: 4, maxBarThickness: 22 },
      { label: 'Expense', data: [], backgroundColor: '#64748b', borderRadius: 4, maxBarThickness: 22 },
    ];
    const barOptions = () => ({
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${money(c.parsed.y)}` } },
      },
      scales: {
        x: { grid: { display: false } },
        y: { beginAtZero: true, ticks: { callback: compactINR } },
      },
    });

    const heroCanvas = $('#hero-chart');
    const sixCanvas = $('#chart-six-month');
    const donutCanvas = $('#chart-donut');
    const weeklyCanvas = $('#chart-weekly');
    if (heroCanvas) charts.hero = new Chart(heroCanvas, { type: 'bar', data: { labels: [], datasets: barDatasets() }, options: barOptions() });
    if (sixCanvas) charts.six = new Chart(sixCanvas, { type: 'bar', data: { labels: [], datasets: barDatasets() }, options: barOptions() });
    if (donutCanvas) {
      charts.donut = new Chart(donutCanvas, {
        type: 'doughnut',
        data: { labels: CATEGORIES.expense.slice(), datasets: [{ data: [], backgroundColor: CHART_COLORS, borderWidth: 0 }] },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          cutout: '70%',
          plugins: {
            legend: { display: false },
            tooltip: { callbacks: { label: (c) => `${c.label}: ${money(c.parsed)}` } },
          },
        },
      });
    }
    if (weeklyCanvas) {
      charts.weekly = new Chart(weeklyCanvas, {
        type: 'line',
        data: {
          labels: ['Wk 1', 'Wk 2', 'Wk 3', 'Wk 4'],
          datasets: [{ label: 'Expenses', data: [], borderColor: '#10b981', backgroundColor: '#10b981', pointRadius: 4, tension: 0.35 }],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { display: false },
            tooltip: { callbacks: { label: (c) => money(c.parsed.y) } },
          },
          scales: {
            x: { grid: { display: false } },
            y: { beginAtZero: true, ticks: { callback: compactINR } },
          },
        },
      });
    }
  }

  function updateBarChart(chart, labels, incomes, expenses) {
    if (!chart) return;
    chart.data.labels = labels;
    chart.data.datasets[0].data = incomes;
    chart.data.datasets[1].data = expenses;
    chart.update();
  }

  /* ---------- Rendering: summary & hero ---------- */
  function renderSummary() {
    const now = new Date();
    const cur = totalsFor(state.transactions, monthKeyOf(now));
    const income = sumByType(state.transactions, 'income');
    const expense = sumByType(state.transactions, 'expense');

    setText('sum-income', money(income));
    setText('sum-expense', money(expense));
    setText('sum-balance', money(income - expense));
    setText('sum-savings-label', `Monthly savings (${monthLong(now)})`);
    setText('sum-savings', money(cur.savings));
    const target = $('#savings-target');
    if (target && document.activeElement !== target) target.value = state.settings.monthlySavingsTarget;
  }

  function renderHero() {
    const now = new Date();
    const prev = addMonths(now, -1);
    const cur = totalsFor(state.transactions, monthKeyOf(now));
    const last = totalsFor(state.transactions, monthKeyOf(prev));
    const target = state.settings.monthlySavingsTarget;
    const rate = percentOf(cur.savings, cur.income).toFixed(1);

    setText('hero-month', monthLong(now));
    setText('hero-saved-badge', `${rate}% Saved`);
    setText('kpi-income', money(cur.income));
    setText('kpi-expense', money(cur.expense));
    setText('kpi-expense-note', changeNote(cur.expense, last.expense, monthShort(prev)));
    setText('kpi-balance', money(cur.savings));
    setText('hero-quarter', `Q${Math.floor(now.getMonth() / 3) + 1}`);

    const savingsPct = percentOf(cur.savings, target);
    setText('hero-savings-label', `${money(cur.savings)} / ${money(target)} target (${Math.round(savingsPct)}%)`);
    const bar = $('#hero-savings-bar');
    if (bar) bar.style.width = `${clampPct(savingsPct)}%`;

    const keys = [-2, -1, 0].map((n) => addMonths(now, n));
    const totals = keys.map((d) => totalsFor(state.transactions, monthKeyOf(d)));
    updateBarChart(
      charts.hero,
      keys.map((d) => monthShort(d)),
      totals.map((t) => t.income),
      totals.map((t) => t.expense)
    );

    const list = $('#hero-categories');
    if (list) {
      const top = topCategories(cur, 4);
      list.innerHTML = top.length
        ? top.map(([name, amount]) => `
          <li>
            <div class="line"><span>${esc(name)}</span><strong>${money(amount)}</strong></div>
            <div class="progress progress--dark progress--thin"><div class="progress__bar" style="width:${clampPct(percentOf(amount, cur.expense))}%"></div></div>
          </li>`).join('')
        : '<li class="muted small">No expenses recorded this month yet.</li>';
    }
  }

  /* ---------- Rendering: feature card footers ---------- */
  function renderFeatureStats() {
    const now = new Date();
    const cur = totalsFor(state.transactions, monthKeyOf(now));
    const latestExpense = sortTransactions(state.transactions.slice()).find((t) => t.type === 'expense');

    setBind('feat-latest-label', latestExpense ? `Latest: ${latestExpense.description}` : 'No expenses yet');
    setBind('feat-latest-value', latestExpense ? `-${money(latestExpense.amount)}` : '—');
    setBind('feat-income-value', `+${money(cur.income)}`);
    setBind('feat-analytics-value', `${percentOf(cur.savings, cur.income).toFixed(1)}%`);
    setBind('feat-goals-value', `${state.goals.length} ${state.goals.length === 1 ? 'Goal' : 'Goals'}`);
    setBind('feat-history-value', `${state.transactions.length} ${state.transactions.length === 1 ? 'Entry' : 'Entries'}`);

    const pill = $('#feat-budget-value');
    const first = currentBudgets()[0];
    if (pill) {
      if (first) {
        const prog = budgetProgress(first, cur);
        setBind('feat-budget-label', `${first.category} budget`);
        pill.textContent = `${Math.round(prog.used)}% used`;
        pill.className = `status-pill mono status-pill--${prog.level === 'ok' ? 'ok' : prog.level === 'warn' ? 'warn' : 'danger'}`;
      } else {
        setBind('feat-budget-label', 'No budgets set');
        pill.textContent = '—';
        pill.className = 'status-pill mono status-pill--ok';
      }
    }
  }

  /* ---------- Rendering: insights ---------- */
  function renderInsights() {
    const now = new Date();
    const anchor = selectedMonth === 'current' ? now : addMonths(now, -1);
    const prevAnchor = addMonths(anchor, -1);
    const cur = totalsFor(state.transactions, monthKeyOf(anchor));
    const prev = totalsFor(state.transactions, monthKeyOf(prevAnchor));
    const target = state.settings.monthlySavingsTarget;

    $$('[data-month-toggle]').forEach((btn) => {
      btn.setAttribute('aria-pressed', String(btn.dataset.monthToggle === selectedMonth));
    });
    setText('toggle-current', monthYear(now));
    setText('toggle-previous', monthYear(prevAnchor));

    const months = [-5, -4, -3, -2, -1, 0].map((n) => addMonths(anchor, n));
    const monthTotals = months.map((d) => totalsFor(state.transactions, monthKeyOf(d)));
    updateBarChart(
      charts.six,
      months.map((d) => monthShort(d)),
      monthTotals.map((t) => t.income),
      monthTotals.map((t) => t.expense)
    );

    const catValues = CATEGORIES.expense.map((c) => cur.byCategory[c] || 0);
    if (charts.donut) {
      charts.donut.data.datasets[0].data = catValues;
      charts.donut.update();
    }
    setText('donut-total', money(cur.expense));
    const legend = $('#donut-legend');
    if (legend) {
      legend.innerHTML = CATEGORIES.expense.map((name, i) => `
        <li><span class="dot" style="background:${CHART_COLORS[i]}"></span><span>${esc(name)}</span><span>${Math.round(percentOf(catValues[i], cur.expense))}%</span></li>`).join('');
    }
    const breakdown = $('#category-breakdown');
    if (breakdown) {
      breakdown.innerHTML = CATEGORIES.expense.map((name, i) => `
        <li><span>${esc(name)}</span><span>${money(catValues[i])}</span></li>`).join('');
    }

    const weeks = weeklyExpenses(state.transactions, monthKeyOf(anchor));
    if (charts.weekly) {
      charts.weekly.data.datasets[0].data = weeks;
      charts.weekly.update();
    }
    setText('weekly-note', weeklyNote(weeks, monthLong(anchor)));

    const curPct = clampPct(percentOf(Math.max(0, cur.savings), target));
    const prevPct = clampPct(percentOf(Math.max(0, prev.savings), target));
    setText('sav-current-label', monthYear(anchor));
    setText('sav-current-value', money(cur.savings));
    setText('sav-previous-label', monthYear(prevAnchor));
    setText('sav-previous-value', money(prev.savings));
    const curBar = $('#sav-current-bar');
    const prevBar = $('#sav-previous-bar');
    if (curBar) curBar.style.width = `${curPct}%`;
    if (prevBar) prevBar.style.width = `${prevPct}%`;
    const diff = cur.savings - prev.savings;
    setText('sav-diff', diff >= 0
      ? `+${money(diff)} more saved than ${monthShort(prevAnchor)}`
      : `${money(Math.abs(diff))} less saved than ${monthShort(prevAnchor)}`);

    setText('insight-1', spendingChangeText(cur, prev, monthLong(anchor), monthLong(prevAnchor)));
    setText('insight-2', topCategoryText(cur));
    setText('insight-3', savingsGoalText(cur.savings, target));
  }

  function weeklyNote(weeks, monthName) {
    if (!weeks.some((v) => v > 0)) return `No expenses recorded in ${monthName}`;
    return weeks[3] < weeks[0] ? `Steady decline across ${monthName}` : `Weekly spending in ${monthName}`;
  }

  function spendingChangeText(cur, prev, monthName, prevName) {
    if (prev.expense <= 0) {
      return cur.expense > 0
        ? `No spending was recorded for ${prevName}, so there is nothing to compare yet.`
        : 'Add transactions to see how your spending changes month to month.';
    }
    const diff = ((cur.expense - prev.expense) / prev.expense) * 100;
    const rounded = Math.round(Math.abs(diff));
    if (rounded === 0) return `You spent about the same in ${monthName} as in ${prevName}.`;
    return diff < 0
      ? `You spent ${rounded}% less in ${monthName} compared to ${prevName}.`
      : `You spent ${rounded}% more in ${monthName} compared to ${prevName}.`;
  }

  function topCategoryText(cur) {
    const top = topCategories(cur, 1)[0];
    if (!top) return 'No expenses recorded for this month yet.';
    return `${top[0]} accounts for ${Math.round(percentOf(top[1], cur.expense))}% of your expenses.`;
  }

  function savingsGoalText(savings, target) {
    if (target <= 0) return 'Set a monthly savings target to see how you are tracking.';
    if (savings >= target) return 'You are on track to reach your monthly savings goal.';
    return `You are ${money(target - savings)} away from your monthly savings goal.`;
  }

  /* ---------- Rendering: transactions ---------- */
  function filteredTransactions() {
    const q = $('#tx-search').value.trim().toLowerCase();
    const type = $('#tx-filter-type').value;
    const category = $('#tx-filter-category').value;
    const list = state.transactions
      .filter((t) => type === 'all' || t.type === type)
      .filter((t) => category === 'all' || t.category === category)
      .filter((t) => !q || t.description.toLowerCase().includes(q) || t.category.toLowerCase().includes(q));
    return sortTransactions(list);
  }

  function renderTransactions() {
    const rows = filteredTransactions();
    const total = state.transactions.length;
    const body = $('#tx-body');
    const empty = $('#tx-empty');

    setText('tx-count', `Showing ${rows.length} of ${total} ${total === 1 ? 'entry' : 'entries'}`);
    body.innerHTML = rows.map((t) => {
      const isIncome = t.type === 'income';
      const label = esc(t.description);
      return `
        <tr>
          <td>${esc(dateLabel(t.date))}</td>
          <td>${label}</td>
          <td><span class="badge ${isIncome ? 'badge--income' : ''}">${esc(t.category)}</span></td>
          <td class="num ${isIncome ? 'amt-in' : 'amt-out'}">${isIncome ? '+' : '-'}${money(t.amount)}</td>
          <td class="row-actions">
            <button type="button" class="icon-btn" data-tx-edit="${esc(t.id)}" aria-label="Edit ${label}">
              <svg class="icon" aria-hidden="true"><use href="#i-edit"/></svg>
            </button>
            <button type="button" class="icon-btn icon-btn--danger" data-tx-delete="${esc(t.id)}" aria-label="Delete ${label}">
              <svg class="icon" aria-hidden="true"><use href="#i-trash"/></svg>
            </button>
          </td>
        </tr>`;
    }).join('');

    if (!rows.length) {
      empty.hidden = false;
      empty.textContent = !state.loaded
        ? 'Loading transactions from Google Sheets…'
        : total === 0
          ? 'No transactions yet. Add your first income or expense above.'
          : 'No transactions match your search or filters.';
    } else {
      empty.hidden = true;
    }
  }

  function populateCategorySelect(select, type, selected) {
    const list = type === 'all' ? ALL_CATEGORIES : CATEGORIES[type];
    select.innerHTML = list.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
    if (selected && list.includes(selected)) select.value = selected;
  }

  /* ---------- Rendering: budgets ---------- */
  function renderBudgets() {
    const cur = totalsFor(state.transactions, monthKeyOf(new Date()));
    const list = $('#budget-list');
    const empty = $('#budget-empty');
    const budgets = currentBudgets().sort((a, b) => a.category.localeCompare(b.category));
    setText('budget-heading', `Budgets · ${monthYear(new Date())}`);

    list.innerHTML = budgets.map((b) => {
      const prog = budgetProgress(b, cur);
      let status;
      if (prog.level === 'danger') status = `<span class="status--danger">Over budget by ${money(prog.spent - b.monthlyLimit)}</span>`;
      else if (prog.level === 'warn') status = `<span class="status--warn">Approaching limit (${Math.round(prog.used)}% used)</span>`;
      else status = `<span class="status--ok">${Math.round(prog.used)}% used · ${money(b.monthlyLimit - prog.spent)} left</span>`;
      const barClass = prog.level === 'danger' ? ' progress__bar--danger' : prog.level === 'warn' ? ' progress__bar--warn' : '';
      return `
        <li class="budget-item">
          <div class="row"><span>${esc(b.category)}</span><span class="mono">${money(prog.spent)} / ${money(b.monthlyLimit)}</span></div>
          <div class="progress"><div class="progress__bar${barClass}" style="width:${clampPct(prog.used)}%"></div></div>
          <div class="foot">${status}<button type="button" class="text-btn" data-budget-delete="${esc(b.id)}">Delete</button></div>
        </li>`;
    }).join('');
    empty.hidden = budgets.length > 0;
    empty.textContent = state.loaded
      ? `No budgets for ${monthYear(new Date())} yet. Set a monthly limit for a category to start tracking.`
      : 'Loading budgets from Google Sheets…';
  }

  /* ---------- Rendering: goals ---------- */
  function renderGoals() {
    const showcase = $('#goals-showcase');
    const showcaseEmpty = $('#goals-showcase-empty');
    showcase.innerHTML = state.goals.map((g, i) => {
      const p = percentOf(g.amountSaved, g.targetAmount);
      const status = p >= 100 ? 'Completed' : g.amountSaved > 0 ? 'On Track' : 'Not started';
      const statusClass = p >= 100 || g.amountSaved > 0 ? 'ok' : '';
      const remaining = g.targetAmount - g.amountSaved;
      return `
        <article class="goal-card">
          <div class="goal-head">
            <div class="goal-title">
              <span class="goal-icon"><svg class="icon" aria-hidden="true"><use href="#${GOAL_ICONS[i % GOAL_ICONS.length]}"/></svg></span>
              <h3>${esc(g.name)}</h3>
            </div>
            <span class="status-pill">${Math.round(p)}%</span>
          </div>
          <div class="progress"><div class="progress__bar" style="width:${clampPct(p)}%"></div></div>
          <div class="goal-meta"><span>Amount Saved: ${money(g.amountSaved)}</span><span>Target: ${money(g.targetAmount)}</span></div>
          <div class="goal-foot">
            <span>${remaining > 0 ? `${money(remaining)} remaining` : 'Target reached'}</span>
            <span class="${statusClass}">${status}</span>
          </div>
        </article>`;
    }).join('');
    showcaseEmpty.hidden = state.goals.length > 0;
    showcaseEmpty.textContent = state.loaded
      ? 'No savings goals yet. Create one to start tracking your progress.'
      : 'Loading savings goals from Google Sheets…';

    $('#goal-manage-list').innerHTML = state.goals.map((g) => {
      const p = percentOf(g.amountSaved, g.targetAmount);
      return `
        <li class="manage-item">
          <div class="manage-main">
            <strong>${esc(g.name)}</strong>
            <span class="muted-ink">${money(g.amountSaved)} of ${money(g.targetAmount)} · ${Math.round(p)}%</span>
            <div class="progress progress--thin"><div class="progress__bar" style="width:${clampPct(p)}%"></div></div>
          </div>
          <div class="manage-actions">
            <button type="button" class="btn btn-ghost btn-sm" data-goal-saved="${esc(g.id)}">Update saved</button>
            <button type="button" class="btn btn-ghost btn-sm" data-goal-edit="${esc(g.id)}">Edit</button>
            <button type="button" class="btn btn-ghost btn-sm" data-goal-delete="${esc(g.id)}">Delete</button>
          </div>
        </li>`;
    }).join('');
    $('#goal-manage-empty').hidden = state.goals.length > 0;
  }

  function renderDemoButton() {
    const btn = $('#demo-btn');
    if (!btn) return;
    const empty = state.loaded && !state.transactions.length && !state.goals.length && !state.budgets.length;
    btn.hidden = !empty;
  }

  function renderAll() {
    renderSummary();
    renderHero();
    renderFeatureStats();
    renderInsights();
    renderTransactions();
    renderBudgets();
    renderGoals();
    renderDemoButton();
  }

  /* ---------- Feedback: toasts, dialogs, errors, busy state ---------- */
  function toast(message, kind = 'success') {
    const region = $('#toast-region');
    const el = document.createElement('div');
    el.className = `toast toast--${kind}`;
    el.textContent = message;
    region.appendChild(el);
    setTimeout(() => el.classList.add('is-leaving'), 3600);
    setTimeout(() => el.remove(), 4100);
  }

  function openDialog(dlg) {
    if (typeof dlg.showModal === 'function') dlg.showModal();
    else dlg.setAttribute('open', '');
  }

  function closeDialog(dlg) {
    if (!dlg) return;
    if (typeof dlg.close === 'function') dlg.close();
    else dlg.removeAttribute('open');
  }

  function setFieldError(form, name, message) {
    const err = form.querySelector(`[data-error-for="${name}"]`);
    if (err) {
      err.textContent = message;
      err.hidden = false;
    }
    const input = fieldOf(form, name);
    if (input && input.setAttribute) input.setAttribute('aria-invalid', 'true');
  }

  function clearErrors(form) {
    form.querySelectorAll('[data-error-for]').forEach((el) => { el.hidden = true; el.textContent = ''; });
    form.querySelectorAll('[aria-invalid]').forEach((el) => el.removeAttribute('aria-invalid'));
  }

  function askConfirm(message, label, action) {
    setText('confirm-text', message);
    $('#confirm-ok').textContent = label;
    pendingConfirm = action;
    openDialog($('#confirm-dialog'));
  }

  function setBusy(el, busy) {
    if (!el) return;
    el.disabled = busy;
  }

  /** Runs a server write. Returns the saved record, or null if the server refused it. */
  async function save(trigger, work) {
    setBusy(trigger, true);
    try {
      return await work();
    } catch (err) {
      toast(errorMessage(err), 'error');
      return null;
    } finally {
      setBusy(trigger, false);
    }
  }

  function setSync(kind, message, showRetry) {
    const el = $('#sync-status');
    if (!el) return;
    el.className = `sync-status sync-status--${kind}`;
    el.textContent = '';
    const text = document.createElement('span');
    text.textContent = message;
    el.appendChild(text);
    if (showRetry) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'inline-btn';
      btn.textContent = 'Retry';
      btn.addEventListener('click', refreshData);
      el.appendChild(btn);
    }
  }

  function checkBudgetAlert(category) {
    const budget = currentBudgets().find((b) => b.category === category);
    if (!budget) return;
    const cur = totalsFor(state.transactions, monthKeyOf(new Date()));
    const prog = budgetProgress(budget, cur);
    if (prog.level === 'danger') toast(`${category} is over its monthly budget.`, 'error');
    else if (prog.level === 'warn') toast(`${category} has used ${Math.round(prog.used)}% of its budget.`, 'warn');
  }

  /* ---------- Loading from Google Sheets ---------- */
  async function refreshData() {
    setSync('loading', 'Loading your records from Google Sheets…');
    try {
      const [transactions, budgets, goals] = await Promise.all([
        Db.listTransactions(),
        Db.listBudgets(),
        Db.listGoals(),
      ]);
      state.transactions = sortTransactions(transactions);
      state.budgets = budgets;
      state.goals = goals;
      state.loaded = true;
      renderAll();
      setSync('ok', `Synced with Google Sheets at ${new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}.`);
    } catch (err) {
      state.loaded = false;
      renderAll();
      setSync('error', `Could not load your records. ${errorMessage(err)}`, true);
    }
  }

  /* ---------- Transactions ---------- */
  function resetTransactionForm() {
    const form = $('#transaction-form');
    form.reset();
    clearErrors(form);
    editingTxId = null;
    $('#tx-form-title').textContent = 'Add transaction';
    $('#tx-submit').textContent = 'Add transaction';
    $('#tx-cancel').hidden = true;
    form.querySelector('input[name="type"][value="expense"]').checked = true;
    populateCategorySelect($('#tx-category'), 'expense');
    $('#tx-date').value = todayISO();
  }

  function startEditTransaction(id) {
    const tx = state.transactions.find((t) => t.id === id);
    if (!tx) return;
    const form = $('#transaction-form');
    clearErrors(form);
    editingTxId = id;
    form.querySelector(`input[name="type"][value="${tx.type}"]`).checked = true;
    populateCategorySelect($('#tx-category'), tx.type, tx.category);
    fieldOf(form, 'amount').value = tx.amount;
    fieldOf(form, 'date').value = tx.date;
    fieldOf(form, 'description').value = tx.description;
    $('#tx-form-title').textContent = 'Edit transaction';
    $('#tx-submit').textContent = 'Save changes';
    $('#tx-cancel').hidden = false;
    $('#workspace').scrollIntoView({ behavior: 'smooth', block: 'start' });
    fieldOf(form, 'amount').focus();
  }

  function validateTransactionForm(form) {
    const type = form.querySelector('input[name="type"]:checked')?.value || 'expense';
    const amount = Math.round(Number(valueOf(form, 'amount')) * 100) / 100;
    const date = valueOf(form, 'date');
    const category = valueOf(form, 'category');
    const description = valueOf(form, 'description').trim();
    let ok = true;

    if (!(amount > 0) || amount > MAX_AMOUNT) {
      setFieldError(form, 'amount', 'Enter an amount greater than ₹0.');
      ok = false;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      setFieldError(form, 'date', 'Choose a valid date.');
      ok = false;
    } else if (date > todayISO()) {
      setFieldError(form, 'date', 'The date cannot be in the future.');
      ok = false;
    }
    if (!CATEGORIES[type].includes(category)) {
      setFieldError(form, 'category', 'Choose a category for this type.');
      ok = false;
    }
    if (!description) {
      setFieldError(form, 'description', 'Add a short description.');
      ok = false;
    }
    return ok ? { type, amount, date, category, description } : null;
  }

  async function onTransactionSubmit(e) {
    e.preventDefault();
    const form = e.currentTarget;
    clearErrors(form);
    const fields = validateTransactionForm(form);
    if (!fields) return;

    const submit = form.querySelector('[type="submit"]');
    const wasEditing = editingTxId;
    const record = await save(submit, () => (wasEditing
      ? Db.updateTransaction(wasEditing, fields)
      : Db.addTransaction(fields)));
    if (!record) return;

    if (wasEditing) {
      const index = state.transactions.findIndex((t) => t.id === wasEditing);
      if (index >= 0) state.transactions[index] = record;
    } else {
      state.transactions.push(record);
    }
    sortTransactions(state.transactions);
    resetTransactionForm();
    renderAll();
    toast(wasEditing ? 'Transaction updated in Google Sheets.' : 'Transaction saved to Google Sheets.');
    if (record.type === 'expense') checkBudgetAlert(record.category);
  }

  function deleteTransaction(id) {
    const tx = state.transactions.find((t) => t.id === id);
    if (!tx) return;
    askConfirm(`Delete "${tx.description}" (${money(tx.amount)})? This removes the row from Google Sheets.`, 'Delete', async () => {
      const result = await save(null, () => Db.deleteTransaction(id));
      if (!result) return;
      state.transactions = state.transactions.filter((t) => t.id !== id);
      if (editingTxId === id) resetTransactionForm();
      renderAll();
      toast('Transaction deleted from Google Sheets.');
    });
  }

  /* ---------- Budgets ---------- */
  async function onBudgetSubmit(e) {
    e.preventDefault();
    const form = e.currentTarget;
    clearErrors(form);
    const category = valueOf(form, 'category');
    const limit = Math.round(Number(valueOf(form, 'limit')));
    let ok = true;
    if (!CATEGORIES.expense.includes(category)) {
      setFieldError(form, 'category', 'Choose an expense category.');
      ok = false;
    }
    if (!(limit > 0) || limit > MAX_AMOUNT) {
      setFieldError(form, 'limit', 'Enter a limit greater than ₹0.');
      ok = false;
    }
    if (!ok) return;

    const now = new Date();
    const month = now.getMonth() + 1;
    const year = now.getFullYear();
    const existing = state.budgets.find((b) => b.category === category && b.month === month && b.year === year);
    const submit = form.querySelector('[type="submit"]');
    const record = await save(submit, () => (existing
      ? Db.updateBudget(existing.id, { monthlyLimit: limit })
      : Db.addBudget({ category, monthlyLimit: limit, month, year })));
    if (!record) return;

    if (existing) Object.assign(existing, record);
    else state.budgets.push(record);
    form.reset();
    renderAll();
    toast(`Budget saved to Google Sheets for ${category}.`);
    checkBudgetAlert(category);
  }

  function deleteBudget(id) {
    askConfirm('Remove this budget from Google Sheets?', 'Remove', async () => {
      const result = await save(null, () => Db.deleteBudget(id));
      if (!result) return;
      state.budgets = state.budgets.filter((b) => b.id !== id);
      renderAll();
      toast('Budget removed from Google Sheets.', 'info');
    });
  }

  /* ---------- Savings goals ---------- */
  function openGoalDialog(goal) {
    editingGoalId = goal ? goal.id : null;
    const form = $('#goal-form');
    form.reset();
    clearErrors(form);
    setText('goal-dialog-title', goal ? 'Edit savings goal' : 'New savings goal');
    fieldOf(form, 'name').value = goal ? goal.name : '';
    fieldOf(form, 'target').value = goal ? goal.targetAmount : '';
    fieldOf(form, 'saved').value = '0';
    $('#goal-saved-field').hidden = Boolean(goal);
    openDialog($('#goal-dialog'));
    fieldOf(form, 'name').focus();
  }

  async function onGoalSubmit(e) {
    e.preventDefault();
    const form = e.currentTarget;
    clearErrors(form);
    const name = valueOf(form, 'name').trim();
    const target = Math.round(Number(valueOf(form, 'target')));
    const saved = Math.round(Number(valueOf(form, 'saved') || 0));
    let ok = true;
    if (!name || name.length > 40) {
      setFieldError(form, 'name', 'Enter a goal name of up to 40 characters.');
      ok = false;
    }
    if (!(target > 0) || target > MAX_AMOUNT) {
      setFieldError(form, 'target', 'Enter a target amount greater than ₹0.');
      ok = false;
    }
    if (!editingGoalId && (!(saved >= 0) || saved > MAX_AMOUNT)) {
      setFieldError(form, 'saved', 'Enter an amount of ₹0 or more.');
      ok = false;
    }
    if (!ok) return;

    const submit = form.querySelector('[type="submit"]');
    const editId = editingGoalId;
    const record = await save(submit, () => (editId
      ? Db.updateGoal(editId, { name, targetAmount: target })
      : Db.addGoal({ name, targetAmount: target, amountSaved: saved })));
    if (!record) return;

    if (editId) {
      const index = state.goals.findIndex((g) => g.id === editId);
      if (index >= 0) state.goals[index] = record;
    } else {
      state.goals.push(record);
    }
    editingGoalId = null;
    closeDialog($('#goal-dialog'));
    renderAll();
    toast(editId ? 'Savings goal updated in Google Sheets.' : 'Savings goal saved to Google Sheets.');
  }

  function openSavedDialog(goal) {
    savingGoalId = goal.id;
    const form = $('#saved-form');
    form.reset();
    clearErrors(form);
    setText('saved-goal-name', `${goal.name} · target ${money(goal.targetAmount)}`);
    fieldOf(form, 'amount').value = goal.amountSaved;
    openDialog($('#saved-dialog'));
    fieldOf(form, 'amount').focus();
  }

  async function onSavedSubmit(e) {
    e.preventDefault();
    const form = e.currentTarget;
    clearErrors(form);
    const amount = Math.round(Number(valueOf(form, 'amount')));
    if (!(amount >= 0) || amount > MAX_AMOUNT) {
      setFieldError(form, 'amount', 'Enter an amount of ₹0 or more.');
      return;
    }
    const goalId = savingGoalId;
    const submit = form.querySelector('[type="submit"]');
    const record = await save(submit, () => Db.updateSavedAmount(goalId, amount));
    if (!record) return;

    const index = state.goals.findIndex((g) => g.id === goalId);
    if (index >= 0) state.goals[index] = record;
    savingGoalId = null;
    closeDialog($('#saved-dialog'));
    renderAll();
    toast(record.amountSaved >= record.targetAmount
      ? `Goal reached: ${record.name}.`
      : 'Saved amount updated in Google Sheets.');
  }

  function deleteGoal(id) {
    const goal = state.goals.find((g) => g.id === id);
    if (!goal) return;
    askConfirm(`Delete the "${goal.name}" goal from Google Sheets?`, 'Delete', async () => {
      const result = await save(null, () => Db.deleteGoal(id));
      if (!result) return;
      state.goals = state.goals.filter((g) => g.id !== id);
      renderAll();
      toast('Savings goal deleted from Google Sheets.');
    });
  }

  /* ---------- Monthly savings target (kept in this browser) ---------- */
  function onTargetSubmit(e) {
    e.preventDefault();
    const form = e.currentTarget;
    clearErrors(form);
    const value = Math.round(Number(valueOf(form, 'target')));
    if (!(value >= 0) || value > MAX_AMOUNT) {
      setFieldError(form, 'target', 'Enter a target of ₹0 or more.');
      return;
    }
    state.settings.monthlySavingsTarget = value;
    if (!Settings.save(state.settings)) toast('Could not save the target in this browser.', 'error');
    renderAll();
    toast('Monthly savings target saved.');
  }

  /* ---------- Demo data (writes to Google Sheets, only when empty) ---------- */
  async function loadDemoData(trigger) {
    const now = new Date();
    const today = todayISO();
    const rows = DEMO_ROWS
      .map(([offset, day, type, category, description, amount]) => ({
        type, category, description, amount, date: isoOf(addMonths(now, offset), day),
      }))
      .filter((r) => r.date <= today);
    const budget = { category: 'Food & Dining', monthlyLimit: 5900, month: now.getMonth() + 1, year: now.getFullYear() };
    const goals = [
      { name: 'New Laptop', targetAmount: 35000, amountSaved: 22000 },
      { name: 'Emergency Fund', targetAmount: 50000, amountSaved: 30000 },
      { name: 'Vacation', targetAmount: 20000, amountSaved: 12000 },
    ];
    const total = rows.length + 1 + goals.length;
    let done = 0;

    setBusy(trigger, true);
    setSync('loading', `Loading demo data into Google Sheets… 0/${total}`);
    try {
      for (let i = 0; i < rows.length; i += 5) {
        const batch = rows.slice(i, i + 5);
        const saved = await Promise.all(batch.map((r) => Db.addTransaction(r)));
        state.transactions.push(...saved);
        done += saved.length;
        setSync('loading', `Loading demo data into Google Sheets… ${done}/${total}`);
      }
      state.budgets.push(await Db.addBudget(budget));
      done += 1;
      for (const g of goals) {
        state.goals.push(await Db.addGoal(g));
        done += 1;
        setSync('loading', `Loading demo data into Google Sheets… ${done}/${total}`);
      }
      sortTransactions(state.transactions);
      renderAll();
      setSync('ok', 'Demo data is saved in your Google Sheet.');
      toast('Demo data saved to Google Sheets.');
    } catch (err) {
      renderAll();
      setSync('error', `Demo data stopped after ${done} of ${total} records. ${errorMessage(err)}`, true);
    } finally {
      setBusy(trigger, false);
    }
  }

  /* ---------- Navigation ---------- */
  function initNav() {
    const toggle = $('.nav-toggle');
    const links = $('#nav-links');
    const setOpen = (open) => {
      toggle.setAttribute('aria-expanded', String(open));
      toggle.setAttribute('aria-label', open ? 'Close navigation menu' : 'Open navigation menu');
      links.classList.toggle('is-open', open);
    };
    toggle.addEventListener('click', () => setOpen(toggle.getAttribute('aria-expanded') !== 'true'));
    links.addEventListener('click', (e) => { if (e.target.closest('a')) setOpen(false); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') setOpen(false); });

    const tracked = $$('#nav-links a[href^="#"]')
      .map((a) => ({ link: a, section: document.querySelector(a.getAttribute('href')) }))
      .filter((t) => t.section);
    const updateActive = () => {
      const y = window.scrollY + 120;
      let current = null;
      tracked.forEach((t) => { if (t.section.offsetTop <= y) current = t; });
      tracked.forEach((t) => t.link.classList.toggle('is-active', t === current));
    };
    window.addEventListener('scroll', updateActive, { passive: true });
    updateActive();
  }

  /* ---------- Event wiring ---------- */
  function bindEvents() {
    document.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      switch (btn.dataset.action) {
        case 'login':
          toast('Sign-in is not connected yet. Opening the workspace.', 'info');
          $('#workspace').scrollIntoView({ behavior: 'smooth' });
          break;
        case 'legal':
          toast('This page is not available yet.', 'info');
          break;
        case 'new-goal':
          openGoalDialog(null);
          break;
        case 'load-demo':
          loadDemoData(btn);
          break;
        default:
          break;
      }
    });

    $('#transaction-form').addEventListener('submit', onTransactionSubmit);
    $('#tx-cancel').addEventListener('click', () => { resetTransactionForm(); toast('Edit cancelled.', 'info'); });
    $$('input[name="type"]').forEach((radio) => {
      radio.addEventListener('change', () => populateCategorySelect($('#tx-category'), radio.value));
    });
    $('#tx-body').addEventListener('click', (e) => {
      const edit = e.target.closest('[data-tx-edit]');
      const del = e.target.closest('[data-tx-delete]');
      if (edit) startEditTransaction(edit.dataset.txEdit);
      if (del) deleteTransaction(del.dataset.txDelete);
    });
    ['tx-search', 'tx-filter-type', 'tx-filter-category'].forEach((id) => {
      const el = document.getElementById(id);
      el.addEventListener('input', renderTransactions);
      el.addEventListener('change', renderTransactions);
    });

    $('#budget-form').addEventListener('submit', onBudgetSubmit);
    $('#budget-list').addEventListener('click', (e) => {
      const del = e.target.closest('[data-budget-delete]');
      if (del) deleteBudget(del.dataset.budgetDelete);
    });

    $('#goal-form').addEventListener('submit', onGoalSubmit);
    $('#saved-form').addEventListener('submit', onSavedSubmit);
    $('#goal-manage-list').addEventListener('click', (e) => {
      const saved = e.target.closest('[data-goal-saved]');
      const edit = e.target.closest('[data-goal-edit]');
      const del = e.target.closest('[data-goal-delete]');
      if (saved) openSavedDialog(state.goals.find((g) => g.id === saved.dataset.goalSaved));
      if (edit) openGoalDialog(state.goals.find((g) => g.id === edit.dataset.goalEdit));
      if (del) deleteGoal(del.dataset.goalDelete);
    });

    $('#target-form').addEventListener('submit', onTargetSubmit);

    $$('[data-month-toggle]').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedMonth = btn.dataset.monthToggle === 'previous' ? 'previous' : 'current';
        renderInsights();
      });
    });

    $$('[data-close]').forEach((btn) => {
      btn.addEventListener('click', () => closeDialog(btn.closest('dialog')));
    });
    $('#confirm-ok').addEventListener('click', () => {
      const action = pendingConfirm;
      pendingConfirm = null;
      closeDialog($('#confirm-dialog'));
      if (action) action();
    });
    $('#confirm-dialog').addEventListener('close', () => { pendingConfirm = null; });
    $('#goal-dialog').addEventListener('close', () => { editingGoalId = null; });
    $('#saved-dialog').addEventListener('close', () => { savingGoalId = null; });
  }

  /* ---------- Init ---------- */
  function init() {
    populateCategorySelect($('#tx-category'), 'expense');
    populateCategorySelect($('#bud-category'), 'expense');
    populateCategorySelect($('#tx-filter-category'), 'all');
    $('#tx-filter-category').insertAdjacentHTML('afterbegin', '<option value="all">All categories</option>');
    $('#tx-filter-category').value = 'all';
    $('#tx-date').value = todayISO();
    $('#tx-date').max = todayISO();

    bindEvents();
    initNav();
    setupCharts();
    renderAll();
    refreshData();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
