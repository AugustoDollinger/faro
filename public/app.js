import { exportLocalBackupPayload, localApi } from './local-api.js';
import { renderPixelDogHtml } from './pixel-pet.js';

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];

const moneyFmt = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const shortDateFmt = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short' });
const monthFmt = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' });

const state = {
  offlineMode: false,
  authRequired: false,
  authenticated: false,
  activeTab: 'hoje',
  activeMonth: null,
  availableMonths: [],
  settings: null,
  categories: [],
  categoryMap: {},
  transactions: [],
  fixedExpenses: [],
  goals: [],
  wishlist: [],
  rules: [],
  summary: null,
  // Filters
  searchQuery: '',
  filterCategory: 'all',
  // Quick add state
  qaType: 'expense',
  qaCategoryId: 'market',
  // Import preview state
  importPreview: null,
  // Theme state
  themePref: 'auto',
  resolvedTheme: 'dark',
  // Calculator state
  calcExpr: '',
  calcResultCents: 0,
  calcJustEvaluated: false,
  // Goal deposit sheet state
  goalDepositOp: 'add',
  // Toast undo timer
  toastTimer: null,
  undoHandler: null,
};

function formatMoney(cents) {
  return moneyFmt.format((Number(cents) || 0) / 100);
}

function formatInputMoney(cents) {
  if (!cents) return '';
  return (cents / 100).toFixed(2).replace('.', ',');
}

function parseCentsInput(raw) {
  const str = String(raw || '').trim().replace(/[R$\s]/g, '');
  if (!str) return 0;
  let cleaned = str;
  if (cleaned.includes(',') && cleaned.includes('.')) {
    cleaned = cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')
      ? cleaned.replace(/\./g, '').replace(',', '.')
      : cleaned.replace(/,/g, '');
  } else if (cleaned.includes(',')) {
    cleaned = cleaned.replace(',', '.');
  }
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.round((num + Number.EPSILON) * 100);
}

function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function todayLocalIso() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function formatDayHeader(iso) {
  const today = todayLocalIso();
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const yesterdayDt = new Date();
  yesterdayDt.setDate(yesterdayDt.getDate() - 1);
  const yesterday = `${yesterdayDt.getFullYear()}-${String(yesterdayDt.getMonth() + 1).padStart(2, '0')}-${String(yesterdayDt.getDate()).padStart(2, '0')}`;
  if (iso === today) return 'Hoje';
  if (iso === yesterday) return 'Ontem';
  return shortDateFmt.format(dt);
}

function formatMonthLabel(monthKey) {
  if (!monthKey || !/^\d{4}-\d{2}$/.test(monthKey)) return 'Mês atual';
  const [y, m] = monthKey.split('-').map(Number);
  return monthFmt.format(new Date(y, m - 1, 1));
}

function formatWeekRange(startIso, endIso) {
  if (!startIso || !endIso) return 'esta semana';
  const [sy, sm, sd] = startIso.split('-').map(Number);
  const [ey, em, ed] = endIso.split('-').map(Number);
  const a = shortDateFmt.format(new Date(sy, sm - 1, sd)).replace('.', '');
  const b = shortDateFmt.format(new Date(ey, em - 1, ed)).replace('.', '');
  return `${a} – ${b}`;
}

function isStaticHost() {
  const h = String(window.location.hostname || '').toLowerCase();
  return (
    window.location.protocol === 'file:'
    || h.endsWith('.github.io')
    || h.endsWith('.pages.dev')
    || h.endsWith('.netlify.app')
    || h.endsWith('.vercel.app')
  );
}

async function api(path, options = {}) {
  if (state.offlineMode) {
    return localApi(path, options);
  }
  const res = await fetch(path, {
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  const ct = res.headers.get('content-type') || '';
  const data = ct.includes('application/json') ? await res.json().catch(() => ({})) : {};
  if (!res.ok) {
    if (res.status === 401 && state.authRequired) {
      showScreen('login');
    }
    const err = new Error(data.error || `Erro ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return data;
}

function showToast(message, undoFn = null) {
  clearTimeout(state.toastTimer);
  $('#toast-text').textContent = message;
  state.undoHandler = undoFn;
  $('#toast-undo-btn').classList.toggle('hidden', !undoFn);
  $('#toast').classList.remove('hidden');
  state.toastTimer = setTimeout(() => {
    $('#toast').classList.add('hidden');
    state.undoHandler = null;
  }, undoFn ? 5500 : 2800);
}

function resolveTheme(pref) {
  if (pref === 'light') return 'light';
  if (pref === 'dark') return 'dark';
  const hour = new Date().getHours();
  return hour >= 6 && hour < 19 ? 'light' : 'dark';
}

// Removed generic circle SVG renderer — now using crisp flat mascot PNGs with CSS micro-animations.

function applyTheme(pref = 'auto') {
  const safePref = ['auto', 'light', 'dark'].includes(pref) ? pref : 'auto';
  const resolved = resolveTheme(safePref);
  state.themePref = safePref;
  state.resolvedTheme = resolved;

  document.documentElement.setAttribute('data-theme', resolved);
  const meta = $('#theme-color-meta');
  if (meta) meta.setAttribute('content', resolved === 'light' ? '#f6f1ea' : '#151210');

  const toggleBtn = $('#theme-toggle-btn');
  if (toggleBtn) {
    const icon = resolved === 'light' ? '☀' : '☾';
    toggleBtn.textContent = safePref === 'auto' ? `Auto ${icon}` : (safePref === 'light' ? '☀ Claro' : '☾ Escuro');
    toggleBtn.title = safePref === 'auto'
      ? `Tema automático (${resolved === 'light' ? 'dia' : 'noite'}) — toque para mudar`
      : `Tema ${safePref === 'light' ? 'claro' : 'escuro'} — toque para mudar`;
  }

  const sub = $('#topbar-subtitle');
  if (sub) {
    sub.textContent = resolved === 'light' ? 'Modo dia' : 'Modo noite';
  }

  $$('.theme-seg-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.setTheme === safePref);
  });

  if (state.summary) {
    renderMascotCard();
  }
}

function renderMascotCard(overrideMood = null) {
  const s = state.summary;
  if (!s) return;
  const mood = overrideMood || s.mascot?.mood || 'calm';
  const mascotCard = $('#mascot-card');
  mascotCard.classList.remove('mood-calm', 'mood-sniffing', 'mood-happy');
  mascotCard.classList.add(`mood-${mood}`);
  // Light/Day theme shows the dark dog (slightly shorter); Dark/Night shows the light dog (slightly taller)
  const themeDog = state.resolvedTheme === 'light' ? 'dark' : 'light';
  const animMap = { calm: 'idle', sniffing: 'sniff', happy: 'happy' };
  const anim = animMap[mood] || 'idle';

  const heroPet = $('#hero-pixel-pet');
  const spriteFrame = $('#hero-sprite-frame');
  if (heroPet && spriteFrame) {
    heroPet.classList.remove('dog-dark', 'dog-light');
    heroPet.classList.add(`dog-${themeDog}`);
    spriteFrame.className = `sprite-frame anim-${anim}`;
    spriteFrame.style.backgroundImage = `url('./assets/sprites/${themeDog}-${anim}.png')`;
  }
  const qaPet = $('#qa-pixel-pet');
  if (qaPet) {
    qaPet.innerHTML = renderPixelDogHtml(themeDog, state.qaHasAmount ? 'happy' : 'calm', 58);
  }
  $('#mascot-title').textContent = s.mascot?.title || 'Tudo tranquilo';
  $('#mascot-message').textContent = s.mascot?.message || '';
}

function normalizeCalcNumber(token) {
  let cleaned = token.replace(/\s+/g, '');
  const hasComma = cleaned.includes(',');
  const hasDot = cleaned.includes('.');
  if (hasComma && hasDot) {
    cleaned = cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')
      ? cleaned.replace(/\./g, '').replace(',', '.')
      : cleaned.replace(/,/g, '');
  } else if (hasComma) {
    const parts = cleaned.split(',');
    cleaned = parts.length === 2 ? `${parts[0]}.${parts[1]}` : cleaned.replace(/,/g, '');
  } else if (hasDot) {
    const parts = cleaned.split('.');
    if (parts.length > 1 && parts.slice(1).every((p) => p.length === 3)) {
      cleaned = parts.join('');
    }
  }
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : NaN;
}

function evalCalcExpression(raw) {
  const input = String(raw ?? '')
    .replace(/R\$/gi, '')
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/−/g, '-')
    .replace(/\s+/g, '')
    .trim();

  if (!input || /[^0-9.,+\-*/()%]/.test(input)) return { ok: false };

  const tokens = [];
  let i = 0;
  while (i < input.length) {
    const ch = input[i];
    if ('+-*/()'.includes(ch)) {
      tokens.push({ type: 'op', value: ch });
      i += 1;
    } else if (/[0-9.,]/.test(ch)) {
      let numStr = '';
      while (i < input.length && /[0-9.,]/.test(input[i])) {
        numStr += input[i];
        i += 1;
      }
      if (!/[0-9]/.test(numStr)) return { ok: false };
      let isPct = false;
      if (input[i] === '%') {
        isPct = true;
        i += 1;
      }
      const value = normalizeCalcNumber(numStr);
      if (!Number.isFinite(value)) return { ok: false };
      tokens.push({ type: 'num', value, isPct });
    } else {
      return { ok: false };
    }
  }

  if (tokens.length === 0) return { ok: false };

  let pos = 0;
  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];
  const unwrap = (node) => (node && typeof node === 'object' && node.isPct ? node.value / 100 : node);

  function parsePrimary() {
    const tok = peek();
    if (!tok) return NaN;
    if (tok.type === 'op' && tok.value === '+') { consume(); return parsePrimary(); }
    if (tok.type === 'op' && tok.value === '-') { consume(); const v = parsePrimary(); return Number.isFinite(v) ? -v : NaN; }
    if (tok.type === 'op' && tok.value === '(') {
      consume();
      const v = parseExpr();
      if (!peek() || peek().value !== ')') return NaN;
      consume();
      return v;
    }
    if (tok.type === 'num') {
      consume();
      return tok.isPct ? { value: tok.value, isPct: true } : tok.value;
    }
    return NaN;
  }

  function parseTerm() {
    let left = parsePrimary();
    while (peek() && peek().type === 'op' && (peek().value === '*' || peek().value === '/')) {
      const op = consume().value;
      const rVal = unwrap(parsePrimary());
      const lVal = unwrap(left);
      if (!Number.isFinite(lVal) || !Number.isFinite(rVal)) return NaN;
      if (op === '/') {
        if (Math.abs(rVal) < 1e-12) return NaN;
        left = lVal / rVal;
      } else {
        left = lVal * rVal;
      }
    }
    return left;
  }

  function parseExpr() {
    let left = parseTerm();
    while (peek() && peek().type === 'op' && (peek().value === '+' || peek().value === '-')) {
      const op = consume().value;
      const rightRaw = parseTerm();
      const lVal = unwrap(left);
      if (!Number.isFinite(lVal)) return NaN;
      const rVal = rightRaw && typeof rightRaw === 'object' && rightRaw.isPct
        ? lVal * (rightRaw.value / 100)
        : unwrap(rightRaw);
      if (!Number.isFinite(rVal)) return NaN;
      left = op === '+' ? lVal + rVal : lVal - rVal;
    }
    return unwrap(left);
  }

  const rawResult = parseExpr();
  if (pos !== tokens.length || !Number.isFinite(rawResult)) return { ok: false };
  const cents = Math.round((rawResult + Number.EPSILON) * 100);
  return { ok: true, value: Number((cents / 100).toFixed(2)), cents };
}

function hasOperator(raw) {
  const s = String(raw || '').trim();
  return /[+\-×÷*/%]/.test(s.replace(/^-/, ''));
}

function updateQaCalcPreview() {
  const val = $('#qa-amount').value;
  const previewEl = $('#qa-calc-preview');
  const evaluated = evalCalcExpression(val);
  const hasVal = evaluated.ok ? evaluated.cents > 0 : parseCentsInput(val) > 0;
  if (state.qaHasAmount !== hasVal) {
    state.qaHasAmount = hasVal;
    const qaWrap = $('#qa-submit-wrap');
    if (qaWrap) qaWrap.classList.toggle('peeking', hasVal);
    const qaPet = $('#qa-pixel-pet');
    if (qaPet) {
      const themeDog = state.resolvedTheme === 'light' ? 'dark' : 'light';
      qaPet.innerHTML = renderPixelDogHtml(themeDog, hasVal ? 'happy' : 'calm', 58);
    }
  }
  if (!previewEl) return;
  if (!hasOperator(val)) {
    previewEl.classList.add('hidden');
    return;
  }
  if (evaluated.ok && evaluated.cents >= 0) {
    previewEl.textContent = `= ${formatMoney(evaluated.cents)}`;
    previewEl.classList.remove('hidden');
  } else {
    previewEl.classList.add('hidden');
  }
}

/* ===========================
   CALCULATOR SHEET
   =========================== */
function formatCalcNumberDisplay(cents) {
  const abs = Math.abs(cents) / 100;
  const formatted = new Intl.NumberFormat('pt-BR', {
    minimumFractionDigits: abs % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(abs);
  return cents < 0 ? `−${formatted}` : formatted;
}

function updateCalcDisplay() {
  const exprEl = $('#calc-expr');
  const resEl = $('#calc-result');
  const impactEl = $('#calc-impact');
  const sendBtn = $('#calc-to-expense-btn');

  exprEl.textContent = state.calcExpr || '';

  const evaluated = state.calcExpr ? evalCalcExpression(state.calcExpr) : { ok: false };
  if (evaluated.ok) {
    state.calcResultCents = evaluated.cents;
    resEl.textContent = formatCalcNumberDisplay(evaluated.cents);
  } else if (!state.calcExpr) {
    state.calcResultCents = 0;
    resEl.textContent = '0';
  } else {
    // Incomplete expression (e.g., "15+"), keep showing last valid number
    resEl.textContent = state.calcExpr.replace(/\.$/, ',');
  }

  const positive = state.calcResultCents > 0;
  sendBtn.disabled = !positive;

  if (positive && state.summary?.totals) {
    const afterCents = state.summary.totals.availableWeekCents - state.calcResultCents;
    impactEl.classList.remove('hidden', 'good', 'over');
    if (afterCents >= 0) {
      impactEl.classList.add('good');
      impactEl.textContent = `Se gastar isso → ficam ${formatMoney(afterCents)} livres esta semana`;
    } else {
      impactEl.classList.add('over');
      impactEl.textContent = `Passa ${formatMoney(Math.abs(afterCents))} da cota desta semana`;
    }
  } else {
    impactEl.classList.add('hidden');
  }
}

function openCalculator() {
  state.calcExpr = '';
  state.calcResultCents = 0;
  state.calcJustEvaluated = false;
  updateCalcDisplay();
  const dlg = $('#calc-sheet');
  if (!dlg.open) dlg.showModal();
}

function handleCalcKey(key) {
  const ops = ['+', '−', '×', '÷'];
  if (key === 'C') {
    state.calcExpr = '';
    state.calcResultCents = 0;
    state.calcJustEvaluated = false;
  } else if (key === 'BACK') {
    state.calcExpr = state.calcExpr.slice(0, -1);
    state.calcJustEvaluated = false;
  } else if (key === '=') {
    const ev = evalCalcExpression(state.calcExpr);
    if (ev.ok) {
      state.calcResultCents = ev.cents;
      state.calcExpr = (ev.cents / 100).toFixed(ev.cents % 100 === 0 ? 0 : 2).replace('.', ',').replace('-', '−');
      state.calcJustEvaluated = true;
    }
  } else if (ops.includes(key)) {
    state.calcJustEvaluated = false;
    if (!state.calcExpr && key !== '−') return;
    const last = state.calcExpr.slice(-1);
    if (ops.includes(last)) {
      state.calcExpr = state.calcExpr.slice(0, -1) + key;
    } else {
      state.calcExpr += key;
    }
  } else if (key === '%') {
    state.calcJustEvaluated = false;
    if (state.calcExpr && /[0-9]/.test(state.calcExpr.slice(-1))) {
      state.calcExpr += '%';
    }
  } else if (key === ',') {
    if (state.calcJustEvaluated) {
      state.calcExpr = '0,';
      state.calcJustEvaluated = false;
    } else {
      const lastSeg = state.calcExpr.split(/[+\-−×÷*/()]/).pop() || '';
      if (!lastSeg.includes(',')) {
        state.calcExpr += lastSeg ? ',' : '0,';
      }
    }
  } else {
    // Digit or 00
    if (state.calcJustEvaluated) {
      state.calcExpr = key === '00' ? '0' : key;
      state.calcJustEvaluated = false;
    } else {
      state.calcExpr += key;
    }
  }
  updateCalcDisplay();
}

function showScreen(screen) {
  $('#login-view').classList.toggle('hidden', screen !== 'login');
  $('#onboarding-view').classList.toggle('hidden', screen !== 'onboarding');
  $('#main-view').classList.toggle('hidden', screen !== 'main');
}

function applyServerState(payload) {
  if (!payload) return;
  state.settings = payload.settings;
  state.categories = payload.categories || [];
  state.categoryMap = Object.fromEntries(state.categories.map((c) => [c.id, c]));
  state.transactions = payload.transactions || [];
  state.fixedExpenses = payload.fixedExpenses || [];
  state.goals = payload.goals || [];
  state.wishlist = payload.wishlist || [];
  state.rules = payload.rules || [];
  state.availableMonths = payload.availableMonths || [];
  state.summary = payload.summary;
  if (!state.activeMonth || !state.availableMonths.includes(state.activeMonth)) {
    state.activeMonth = payload.summary?.monthKey || todayLocalIso().slice(0, 7);
  }
  applyTheme(state.settings?.theme || 'auto');
  $('#version-tag').textContent = `Faro v${payload.version || '1.2.0'}${state.offlineMode ? ' · offline' : ''}`;
  $('#logout-btn').classList.toggle('hidden', state.offlineMode || !state.authRequired);
  $('#storage-mode-hint')?.classList.toggle('hidden', !state.offlineMode);

  if (!state.settings?.onboarded) {
    renderOnboarding();
    showScreen('onboarding');
    return;
  }

  showScreen('main');
  renderAll();
}

function switchTab(tab) {
  state.activeTab = tab;
  $$('.tab-page').forEach((el) => el.classList.toggle('hidden', el.id !== `page-${tab}`));
  $$('.nav-btn').forEach((btn) => {
    const active = btn.dataset.tab === tab;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-current', active ? 'page' : 'false');
  });
  window.scrollTo({ top: 0, behavior: 'instant' });
}

/* ===========================
   RENDER: ONBOARDING
   =========================== */
function renderOnboarding() {
  const fixedList = $('#ob-fixed-list');
  if (!fixedList.children.length) {
    addOnboardingFixedRow('Casa / aluguel', '');
    addOnboardingFixedRow('Internet / celular', '');
  }

  const watchList = $('#ob-watch-list');
  const defaults = [
    { id: 'market', placeholder: '60' },
    { id: 'transport', placeholder: '100' },
    { id: 'food', placeholder: '80' },
  ];
  watchList.innerHTML = defaults.map((item) => {
    const cat = state.categoryMap[item.id];
    if (!cat) return '';
    return `
      <div class="ob-watch-row" data-cat-id="${cat.id}">
        <label class="ob-watch-left">
          <input type="checkbox" class="ob-watch-check" checked />
          <span>${escapeHtml(cat.emoji)} ${escapeHtml(cat.label)}</span>
        </label>
        <div class="money-input-wrap ob-watch-input">
          <span class="money-prefix">R$</span>
          <input type="text" inputmode="decimal" class="ob-watch-limit" placeholder="${item.placeholder}/sem" />
        </div>
      </div>
    `;
  }).join('');
}

function addOnboardingFixedRow(nameVal = '', amountVal = '') {
  const row = document.createElement('div');
  row.className = 'grid-2';
  row.innerHTML = `
    <input type="text" class="ob-fixed-name" placeholder="Ex.: Internet" value="${escapeHtml(nameVal)}" />
    <div class="money-input-wrap">
      <span class="money-prefix">R$</span>
      <input type="text" inputmode="decimal" class="ob-fixed-amount" placeholder="Valor/mês" value="${escapeHtml(amountVal)}" />
    </div>
  `;
  $('#ob-fixed-list').appendChild(row);
}

/* ===========================
   RENDER: ALL MAIN TABS
   =========================== */
function renderAll() {
  renderHoje();
  renderGastos();
  renderPlano();
}

function renderHoje() {
  const s = state.summary;
  if (!s) return;

  // Mascot card (minimalist SVG reacting to theme + mood)
  renderMascotCard();

  // Hero balance
  $('#week-range-badge').textContent = formatWeekRange(s.week?.startIso, s.week?.endIso);
  const availEl = $('#available-week-value');
  availEl.textContent = formatMoney(s.totals.availableWeekCents);
  availEl.classList.toggle('negative', s.totals.availableWeekCents < 0);
  availEl.classList.toggle('positive', s.totals.availableWeekCents >= 0);

  $('#remaining-month-value').textContent = formatMoney(s.totals.remainingMonthCents);
  $('#spent-week-value').textContent = formatMoney(s.totals.personalExpensesWeekCents);

  // Pending receivable pill
  const recBanner = $('#receivable-banner');
  if (s.totals.pendingReceivableCents > 0) {
    $('#receivable-banner-amount').textContent = formatMoney(s.totals.pendingReceivableCents);
    recBanner.classList.remove('hidden');
  } else {
    recBanner.classList.add('hidden');
  }

  // Radar "No faro"
  const radarList = $('#radar-list');
  const watched = s.watchedCategories || [];
  if (watched.length === 0) {
    radarList.innerHTML = '<div class="empty-box">Nenhuma categoria marcada como "No faro". Ative em <strong>Plano</strong> para vigiar seus gastos soltos aqui.</div>';
  } else {
    radarList.innerHTML = watched.map((item) => {
      const visitsLabel = item.weekCount === 0
        ? 'nenhuma vez'
        : `${item.weekCount} ${item.weekCount === 1 ? 'vez' : 'vezes'}`;
      const limitText = item.weekLimitCents > 0
        ? `<small> / ${formatMoney(item.weekLimitCents)}</small>`
        : '<small> sem limite</small>';
      const fillClass = item.status === 'over' ? 'over' : (item.status === 'warning' ? 'warning' : '');
      const barWidth = item.weekLimitCents > 0 ? item.progressPct : (item.weekSpentCents > 0 ? 18 : 0);
      return `
        <button type="button" class="radar-card status-${item.status}" data-quick-cat="${escapeHtml(item.id)}">
          <div class="radar-top">
            <div class="radar-name">
              <span>${escapeHtml(item.emoji)}</span>
              <span>${escapeHtml(item.label)}</span>
              <span class="radar-count">${visitsLabel}</span>
            </div>
            <div class="radar-money">${formatMoney(item.weekSpentCents)}${limitText}</div>
          </div>
          <div class="progress-track">
            <div class="progress-fill ${fillClass}" style="width: ${barWidth}%"></div>
          </div>
          <div class="radar-foot">
            <span>No mês: ${formatMoney(item.monthSpentCents)} (${item.monthCount}x)</span>
            <span class="radar-quick-hint">+ lançar</span>
          </div>
        </button>
      `;
    }).join('');
  }

  // Recent 4 transactions
  const recent = state.transactions.slice(0, 4);
  const recentEl = $('#recent-tx-list');
  if (recent.length === 0) {
    recentEl.innerHTML = '<div class="empty-box">Nenhum gasto lançado ainda. Toque em <strong>+ Gasto</strong> quando comprar algo.</div>';
  } else {
    recentEl.innerHTML = recent.map((tx) => renderTxRowHtml(tx, true)).join('');
  }
}

function renderTxRowHtml(tx, showDate = false) {
  const cat = state.categoryMap[tx.categoryId] || { emoji: tx.type === 'income' ? '💰' : '📌', label: tx.type === 'income' ? 'Entrada' : 'Outros' };
  const title = tx.description || cat.label;
  const personal = tx.type === 'expense' ? Math.max(0, tx.amountCents - (tx.sharedCents || 0)) : tx.amountCents;
  const amountPrefix = tx.type === 'income' ? '+' : '−';
  const tags = [];
  if (showDate) tags.push(`<span>${formatDayHeader(tx.date)}</span>`);
  if (tx.description) tags.push(`<span>${escapeHtml(cat.label)}</span>`);
  if (tx.source === 'import') tags.push('<span class="tx-tag">extrato</span>');
  if (tx.sharedCents > 0) {
    tags.push(
      tx.sharedReceived
        ? `<span class="tx-tag received">dividido · recebido</span>`
        : `<span class="tx-tag shared">a receber ${formatMoney(tx.sharedCents)}</span>`,
    );
  }
  return `
    <button type="button" class="tx-row" data-edit-tx="${escapeHtml(tx.id)}">
      <div class="tx-left">
        <div class="tx-emoji">${escapeHtml(cat.emoji)}</div>
        <div class="tx-copy">
          <span class="tx-title">${escapeHtml(title)}</span>
          <div class="tx-meta">${tags.join('')}</div>
        </div>
      </div>
      <span class="tx-amount ${tx.type}">${amountPrefix} ${formatMoney(personal)}</span>
    </button>
  `;
}

function renderGastos() {
  const s = state.summary;
  if (!s) return;

  $('#active-month-label').textContent = formatMonthLabel(state.activeMonth);
  $('#gastos-month-total').textContent = formatMoney(s.totals.personalExpensesMonthCents);
  $('#gastos-month-remaining').textContent = formatMoney(s.totals.remainingMonthCents);

  // Filter chips
  const hasReceivable = state.transactions.some((t) => t.sharedCents > 0 && !t.sharedReceived);
  const chips = [
    { id: 'all', label: 'Tudo' },
    ...(hasReceivable ? [{ id: '__receivable', label: '💸 A receber' }] : []),
    ...state.categories.map((c) => ({ id: c.id, label: `${c.emoji} ${c.label}` })),
  ];
  $('#tx-filter-chips').innerHTML = chips.map((c) => `
    <button type="button" class="filter-chip ${state.filterCategory === c.id ? 'active' : ''}" data-filter-cat="${escapeHtml(c.id)}">
      ${escapeHtml(c.label)}
    </button>
  `).join('');

  // Filter transactions
  const q = state.searchQuery.trim().toLowerCase();
  const filtered = state.transactions.filter((tx) => {
    if (state.filterCategory === '__receivable') {
      if (!(tx.sharedCents > 0 && !tx.sharedReceived)) return false;
    } else {
      if (!tx.date.startsWith(state.activeMonth)) return false;
      if (state.filterCategory !== 'all' && tx.categoryId !== state.filterCategory) return false;
    }
    if (q) {
      const cat = state.categoryMap[tx.categoryId]?.label || '';
      const haystack = `${tx.description} ${tx.note} ${cat}`.toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });

  const listEl = $('#full-tx-list');
  if (filtered.length === 0) {
    listEl.innerHTML = '<div class="empty-box">Nenhum lançamento neste filtro. Toque em <strong>+ Gasto</strong> ou importe seu extrato.</div>';
    return;
  }

  // Group by day
  const groups = new Map();
  for (const tx of filtered) {
    if (!groups.has(tx.date)) groups.set(tx.date, []);
    groups.get(tx.date).push(tx);
  }

  listEl.innerHTML = [...groups.entries()].map(([date, items]) => {
    const dayTotal = items
      .filter((t) => t.type === 'expense')
      .reduce((sum, t) => sum + Math.max(0, t.amountCents - (t.sharedCents || 0)), 0);
    return `
      <div class="tx-day-group">
        <div class="tx-day-header">
          <span>${formatDayHeader(date)}</span>
          ${dayTotal > 0 ? `<span>${formatMoney(dayTotal)}</span>` : ''}
        </div>
        ${items.map((tx) => renderTxRowHtml(tx, false)).join('')}
      </div>
    `;
  }).join('');
}

function renderPlano() {
  const s = state.summary;
  if (!s || !state.settings) return;

  $('#plan-income-display').textContent = formatMoney(state.settings.monthlyIncomeCents);
  const incomeInput = $('#plan-income-input');
  if (document.activeElement !== incomeInput) {
    incomeInput.value = formatInputMoney(state.settings.monthlyIncomeCents);
  }
  $('#plan-budget-summary').textContent =
    `Renda ${formatMoney(s.totals.totalIncomeMonthCents)} − Fixas ${formatMoney(s.totals.fixedExpensesTotalCents)} − Metas ${formatMoney(s.totals.goalsContributionCents)} = ${formatMoney(s.totals.variableBudgetMonthCents)} livres para o mês.`;

  // Fixed expenses
  $('#fixed-total-display').textContent = formatMoney(s.totals.fixedExpensesTotalCents);
  const fixedEl = $('#fixed-list');
  if (state.fixedExpenses.length === 0) {
    fixedEl.innerHTML = '<p class="hint">Nenhuma conta fixa cadastrada ainda.</p>';
  } else {
    fixedEl.innerHTML = state.fixedExpenses.map((f) => `
      <div class="manage-row">
        <div>
          <strong>${escapeHtml(f.name)}</strong>
        </div>
        <div class="inline-form">
          <strong class="accent-num">${formatMoney(f.amountCents)}</strong>
          <button type="button" class="btn-text danger-text" data-del-fixed="${escapeHtml(f.id)}" aria-label="Remover">✕</button>
        </div>
      </div>
    `).join('');
  }

  // Categories & No faro
  const catList = $('#categories-manage-list');
  catList.innerHTML = state.categories.map((c) => `
    <div class="cat-manage-card" data-cat-manage="${escapeHtml(c.id)}">
      <div class="cat-manage-top">
        <strong>${escapeHtml(c.emoji)} ${escapeHtml(c.label)}</strong>
        <div class="inline-form">
          <button type="button" class="watch-toggle ${c.watch ? 'active' : ''}" data-toggle-watch="${escapeHtml(c.id)}">
            ${c.watch ? '🐾 No faro' : '+ Colocar no faro'}
          </button>
          ${c.id !== 'other' ? `<button type="button" class="btn-text danger-text" data-del-cat="${escapeHtml(c.id)}" aria-label="Remover">✕</button>` : ''}
        </div>
      </div>
      <div class="inline-form">
        <span class="hint">Limite semanal:</span>
        <div class="money-input-wrap flex-1">
          <span class="money-prefix">R$</span>
          <input type="text" inputmode="decimal" class="cat-limit-input" data-limit-cat="${escapeHtml(c.id)}" value="${formatInputMoney(c.weeklyLimitCents)}" placeholder="Sem limite" />
        </div>
        <button type="button" class="btn btn-secondary btn-sm" data-save-limit-cat="${escapeHtml(c.id)}">OK</button>
      </div>
    </div>
  `).join('');

  // Goals
  const goalsEl = $('#goals-list');
  const goals = s.goals || [];
  if (goals.length === 0) {
    goalsEl.innerHTML = '<p class="hint">Nenhuma meta ainda. Crie uma abaixo (ex.: Reserva de emergência).</p>';
  } else {
    goalsEl.innerHTML = goals.map((g) => `
      <div class="goal-card">
        <div class="goal-card-head">
          <strong>${escapeHtml(g.name)}</strong>
          <span class="accent-num">${formatMoney(g.savedCents)} / ${formatMoney(g.targetCents)}</span>
        </div>
        <div class="progress-track">
          <div class="progress-fill" style="width: ${g.progressPct}%"></div>
        </div>
        <div class="row-between">
          <span class="hint">${g.progressPct}%${g.monthlyContributionCents > 0 ? ` · ${formatMoney(g.monthlyContributionCents)}/mês` : ''}</span>
          <div class="goal-actions">
            <button type="button" class="btn btn-secondary btn-sm" data-goal-deposit="${escapeHtml(g.id)}">± Valor</button>
            <button type="button" class="btn-text" data-goal-edit="${escapeHtml(g.id)}">Editar</button>
          </div>
        </div>
      </div>
    `).join('');
  }

  // Wishlist (anti-impulso)
  const wishEl = $('#wishlist-list');
  const wishes = s.wishlist || [];
  if (wishes.length === 0) {
    wishEl.innerHTML = '<p class="hint">Nenhum item em espera. Quando bater vontade de comprar algo caro, coloque aqui primeiro.</p>';
  } else {
    wishEl.innerHTML = wishes.map((w) => {
      let badge = `Espere mais ${w.daysLeft} ${w.daysLeft === 1 ? 'dia' : 'dias'}`;
      if (w.status === 'resisted') badge = '🎉 Resisti! Dinheiro salvo';
      else if (w.status === 'bought') badge = 'Comprado';
      else if (w.readyToDecide) badge = '✅ Tempo cumprido — pode decidir';
      return `
        <div class="wish-card">
          <div class="row-between">
            <strong>${escapeHtml(w.name)}</strong>
            <strong>${formatMoney(w.priceCents)}</strong>
          </div>
          <span class="hint">${badge}</span>
          <div class="wish-actions">
            ${w.status === 'waiting' ? `
              <button type="button" class="btn btn-secondary btn-sm" data-wish-status="resisted" data-wish-id="${escapeHtml(w.id)}">Resisti 🎉</button>
              <button type="button" class="btn btn-secondary btn-sm" data-wish-status="bought" data-wish-id="${escapeHtml(w.id)}">Comprei</button>
            ` : ''}
            <button type="button" class="btn-text danger-text" data-del-wish="${escapeHtml(w.id)}">Remover</button>
          </div>
        </div>
      `;
    }).join('');
  }

  // Self-transfer keywords & learned rules
  const kwInput = $('#self-keywords-input');
  if (document.activeElement !== kwInput) {
    kwInput.value = (state.settings.selfTransferKeywords || []).join(', ');
  }

  const rulesSection = $('#rules-section');
  if (state.rules.length > 0) {
    rulesSection.classList.remove('hidden');
    $('#rules-list').innerHTML = state.rules.map((r) => {
      const cat = state.categoryMap[r.categoryId];
      return `
        <span class="rule-chip">
          ${escapeHtml(r.pattern)} → ${escapeHtml(cat ? `${cat.emoji} ${cat.label}` : r.categoryId)}
          <button type="button" data-del-rule="${escapeHtml(r.id)}" aria-label="Remover regra">×</button>
        </span>
      `;
    }).join('');
  } else {
    rulesSection.classList.add('hidden');
  }
}

/* ===========================
   QUICK ADD SHEET (3 SEGUNDOS)
   =========================== */
function openQuickAdd(preselectCategoryId = null, prefillCents = 0) {
  state.qaType = 'expense';
  state.qaCategoryId = preselectCategoryId && state.categoryMap[preselectCategoryId]
    ? preselectCategoryId
    : (state.categories.find((c) => c.watch)?.id || state.categories[0]?.id || 'other');

  $('#qa-amount').value = prefillCents > 0 ? formatInputMoney(prefillCents) : '';
  $('#qa-description').value = '';
  $('#qa-date').value = todayLocalIso();
  $('#qa-shared').value = '';
  $('#qa-note').value = '';
  $('#qa-error').textContent = '';
  $('#qa-more-details').open = false;
  updateQaCalcPreview();

  updateQuickAddUI();
  const dialog = $('#quick-add-sheet');
  if (!dialog.open) dialog.showModal();
  setTimeout(() => $('#qa-amount').focus(), 60);
}

function updateQuickAddUI() {
  $$('#quick-add-sheet .seg-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.txType === state.qaType);
  });
  const isExpense = state.qaType === 'expense';
  $('#qa-categories-wrap').classList.toggle('hidden', !isExpense);
  $('#qa-shared-wrap').classList.toggle('hidden', !isExpense);

  $('#qa-category-grid').innerHTML = state.categories.map((c) => `
    <button type="button" class="cat-chip ${state.qaCategoryId === c.id ? 'active' : ''}" data-qa-cat="${escapeHtml(c.id)}">
      <span>${escapeHtml(c.emoji)}</span>
      <span>${escapeHtml(c.label)}</span>
    </button>
  `).join('');
}

/* ===========================
   EDIT TRANSACTION SHEET
   =========================== */
function openEditTransaction(id) {
  const tx = state.transactions.find((t) => t.id === id);
  if (!tx) return;

  $('#edit-tx-id').value = tx.id;
  $('#edit-tx-amount').value = formatInputMoney(tx.amountCents);
  $('#edit-tx-date').value = tx.date;
  $('#edit-tx-description').value = tx.description || '';
  $('#edit-tx-note').value = tx.note || '';
  $('#edit-tx-shared').value = formatInputMoney(tx.sharedCents || 0);
  $('#edit-tx-shared-received').checked = Boolean(tx.sharedReceived);
  $('#edit-tx-learn').checked = false;
  $('#edit-tx-error').textContent = '';

  const isExpense = tx.type === 'expense';
  $('#edit-tx-cat-wrap').classList.toggle('hidden', !isExpense);
  $('#edit-tx-shared-box').classList.toggle('hidden', !isExpense);
  $('#edit-tx-learn-row').classList.toggle('hidden', !isExpense || !tx.description);

  const select = $('#edit-tx-category');
  select.innerHTML = state.categories.map((c) => `
    <option value="${escapeHtml(c.id)}" ${c.id === tx.categoryId ? 'selected' : ''}>${escapeHtml(c.emoji)} ${escapeHtml(c.label)}</option>
  `).join('');

  $('#edit-tx-sheet').showModal();
}

/* ===========================
   GOAL SHEETS (DEPOSIT / EDIT)
   =========================== */
function updateGoalDepositPreview() {
  const id = $('#goal-deposit-id').value;
  const goal = state.goals.find((g) => g.id === id);
  const previewEl = $('#goal-deposit-preview');
  const submitBtn = $('#goal-deposit-submit');
  if (!goal || !previewEl) return;

  const isAdd = state.goalDepositOp === 'add';
  $$('#goal-deposit-sheet .seg-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.goalOp === state.goalDepositOp);
  });
  $$('[data-goal-preset]').forEach((btn) => {
    btn.textContent = `${isAdd ? '+' : '−'}${btn.dataset.goalPreset}`;
  });
  if (submitBtn) submitBtn.textContent = isAdd ? 'Guardar na meta' : 'Retirar da meta';

  const amountCents = parseCentsInput($('#goal-deposit-amount').value);
  const delta = isAdd ? amountCents : -amountCents;
  const nextSaved = Math.max(0, (goal.savedCents || 0) + delta);
  const pct = goal.targetCents > 0 ? Math.min(100, Math.round((nextSaved / goal.targetCents) * 100)) : 0;
  previewEl.textContent = amountCents > 0
    ? `Vai ficar ${formatMoney(nextSaved)} / ${formatMoney(goal.targetCents)} (${pct}%)`
    : `Atual: ${formatMoney(goal.savedCents)} / ${formatMoney(goal.targetCents)}`;
}

function openGoalDeposit(id) {
  const goal = state.goals.find((g) => g.id === id);
  if (!goal) return;
  state.goalDepositOp = 'add';
  $('#goal-deposit-id').value = goal.id;
  $('#goal-deposit-title').textContent = goal.name;
  $('#goal-deposit-amount').value = '';
  $('#goal-deposit-error').textContent = '';
  updateGoalDepositPreview();
  const dlg = $('#goal-deposit-sheet');
  if (!dlg.open) dlg.showModal();
  setTimeout(() => $('#goal-deposit-amount').focus(), 60);
}

function openEditGoal(id) {
  const goal = state.goals.find((g) => g.id === id);
  if (!goal) return;
  $('#edit-goal-id').value = goal.id;
  $('#edit-goal-name').value = goal.name || '';
  $('#edit-goal-target').value = formatInputMoney(goal.targetCents);
  $('#edit-goal-saved').value = formatInputMoney(goal.savedCents);
  $('#edit-goal-monthly').value = formatInputMoney(goal.monthlyContributionCents);
  $('#edit-goal-error').textContent = '';
  const dlg = $('#edit-goal-sheet');
  if (!dlg.open) dlg.showModal();
}

/* ===========================
   IMPORT SHEET (CSV / OFX)
   =========================== */
function openImportSheet() {
  state.importPreview = null;
  $('#import-file-input').value = '';
  $('#import-error').textContent = '';
  $('#import-commit-error').textContent = '';
  $('#import-step-pick').classList.remove('hidden');
  $('#import-step-preview').classList.add('hidden');
  $('#import-sheet').showModal();
}

async function readBankFileText(file) {
  const buffer = await file.arrayBuffer();
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    return new TextDecoder('windows-1252').decode(buffer);
  }
}

function renderImportPreview() {
  const p = state.importPreview;
  if (!p) return;

  $('#import-step-pick').classList.add('hidden');
  $('#import-step-preview').classList.remove('hidden');
  $('#import-format-label').textContent = p.format;

  const selectedCount = p.items.filter((i) => i.selected).length;
  $('#import-counts-label').textContent =
    `${p.totalParsed} encontrados · ${p.duplicateCount} repetidos · ${p.noiseCount} ignorados`;
  $('#import-commit-btn').textContent = selectedCount > 0
    ? `Importar ${selectedCount} ${selectedCount === 1 ? 'lançamento' : 'lançamentos'}`
    : 'Selecione ao menos 1 lançamento';
  $('#import-commit-btn').disabled = selectedCount === 0;

  const catOptions = state.categories.map((c) => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.emoji)} ${escapeHtml(c.label)}</option>`).join('');

  $('#import-preview-list').innerHTML = p.items.map((item, idx) => {
    const sign = item.type === 'income' ? '+' : '−';
    let badgeHtml = '<span class="imp-badge ok">Novo</span>';
    if (item.status === 'manual_match' || item.status === 'duplicate') {
      badgeHtml = `<span class="imp-badge warn">${escapeHtml(item.statusReason)}</span>`;
    } else if (item.status === 'noise') {
      badgeHtml = `<span class="imp-badge">${escapeHtml(item.statusReason)}</span>`;
    }
    return `
      <div class="imp-row ${item.selected ? '' : 'dimmed'}" data-imp-idx="${idx}">
        <div class="imp-top">
          <label class="imp-check">
            <input type="checkbox" class="imp-toggle" data-imp-idx="${idx}" ${item.selected ? 'checked' : ''} />
            <div>
              <div class="imp-desc">${escapeHtml(item.description)}</div>
              <span class="hint">${formatDayHeader(item.date)} (${item.date.slice(8, 10)}/${item.date.slice(5, 7)})</span>
            </div>
          </label>
          <strong class="tx-amount ${item.type}">${sign} ${formatMoney(item.amountCents)}</strong>
        </div>
        <div class="imp-bottom">
          ${badgeHtml}
          ${item.type === 'expense' ? `<select class="imp-cat-select" data-imp-idx="${idx}">${catOptions}</select>` : '<span class="hint">Entrada extra</span>'}
        </div>
      </div>
    `;
  }).join('');

  // Set current select values
  p.items.forEach((item, idx) => {
    const sel = document.querySelector(`.imp-cat-select[data-imp-idx="${idx}"]`);
    if (sel) sel.value = item.categoryId;
  });
}

/* ===========================
   EVENT BINDINGS
   =========================== */
function bindEvents() {
  // Login
  $('#login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('#login-error').textContent = '';
    try {
      await api('/api/login', { method: 'POST', body: JSON.stringify({ pin: $('#login-pin').value }) });
      $('#login-pin').value = '';
      await loadState();
    } catch (err) {
      $('#login-error').textContent = err.message;
    }
  });

  // Onboarding
  $('#ob-add-fixed-btn').addEventListener('click', () => addOnboardingFixedRow());
  $('#onboarding-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('#ob-error').textContent = '';
    const monthlyIncomeCents = parseCentsInput($('#ob-income').value);
    if (monthlyIncomeCents <= 0) {
      $('#ob-error').textContent = 'Informe sua renda mensal aproximada (pode ajustar depois).';
      return;
    }
    const monthlySavingsGoalCents = parseCentsInput($('#ob-savings').value);
    const fixedExpenses = [];
    $$('#ob-fixed-list .grid-2').forEach((row) => {
      const name = row.querySelector('.ob-fixed-name')?.value?.trim();
      const amountCents = parseCentsInput(row.querySelector('.ob-fixed-amount')?.value);
      if (name && amountCents > 0) fixedExpenses.push({ name, amountCents });
    });
    const watchedLimits = [];
    $$('#ob-watch-list .ob-watch-row').forEach((row) => {
      const id = row.dataset.catId;
      const watch = row.querySelector('.ob-watch-check')?.checked;
      const weeklyLimitCents = parseCentsInput(row.querySelector('.ob-watch-limit')?.value);
      watchedLimits.push({ id, watch, weeklyLimitCents });
    });
    try {
      const data = await api('/api/onboarding', {
        method: 'POST',
        body: JSON.stringify({ monthlyIncomeCents, monthlySavingsGoalCents, fixedExpenses, watchedLimits }),
      });
      applyServerState(data);
      showToast('Tudo pronto! Faro configurado.');
    } catch (err) {
      $('#ob-error').textContent = err.message;
    }
  });

  // Save theme preference helper
  async function setThemePreference(pref) {
    applyTheme(pref);
    if (state.settings) state.settings.theme = pref;
    try {
      const data = await api('/api/settings', { method: 'PATCH', body: JSON.stringify({ theme: pref }) });
      state.settings = data.settings;
    } catch { /* ignore */ }
  }

  // Tap peeking pixel buddy for a cute happy hop!
  let petHopTimer = null;
  $('#hero-pixel-pet')?.addEventListener('click', () => {
    const btn = $('#hero-pixel-pet');
    btn.classList.remove('hop');
    void btn.offsetWidth;
    btn.classList.add('hop');
    renderMascotCard('happy');
    clearTimeout(petHopTimer);
    petHopTimer = setTimeout(() => {
      btn.classList.remove('hop');
      renderMascotCard();
    }, 1350);
  });

  // Theme toggle cycles: auto -> light -> dark -> auto
  $('#theme-toggle-btn').addEventListener('click', () => {
    const order = ['auto', 'light', 'dark'];
    const idx = order.indexOf(state.themePref);
    const next = order[(idx + 1) % order.length];
    setThemePreference(next);
  });

  // Plano theme segmented selector
  $$('[data-set-theme]').forEach((btn) => {
    btn.addEventListener('click', () => setThemePreference(btn.dataset.setTheme));
  });

  // Calculator open, keys, send to expense, and desktop keyboard support
  $('#open-calc-btn').addEventListener('click', openCalculator);
  $('.calc-grid').addEventListener('click', (e) => {
    const keyBtn = e.target.closest('[data-calc-key]');
    if (!keyBtn) return;
    handleCalcKey(keyBtn.dataset.calcKey);
  });
  $('#calc-to-expense-btn').addEventListener('click', () => {
    const cents = state.calcResultCents;
    if (cents <= 0) return;
    $('#calc-sheet').close();
    openQuickAdd(null, cents);
  });
  document.addEventListener('keydown', (e) => {
    if (!$('#calc-sheet').open) return;
    if (e.key >= '0' && e.key <= '9') handleCalcKey(e.key);
    else if (e.key === ',' || e.key === '.') handleCalcKey(',');
    else if (e.key === '+') handleCalcKey('+');
    else if (e.key === '-') handleCalcKey('−');
    else if (e.key === '*') handleCalcKey('×');
    else if (e.key === '/') { e.preventDefault(); handleCalcKey('÷'); }
    else if (e.key === '%') handleCalcKey('%');
    else if (e.key === 'Enter' || e.key === '=') { e.preventDefault(); handleCalcKey('='); }
    else if (e.key === 'Backspace') handleCalcKey('BACK');
    else if (e.key === 'Delete') handleCalcKey('C');
  });

  // Navigation
  $$('.nav-btn').forEach((btn) => btn.addEventListener('click', () => switchTab(btn.dataset.tab)));
  $$('[data-go-tab]').forEach((btn) => btn.addEventListener('click', () => switchTab(btn.dataset.goTab)));

  $('#receivable-banner').addEventListener('click', () => {
    state.filterCategory = '__receivable';
    switchTab('gastos');
    renderGastos();
  });

  // FAB & Quick Add
  $('#fab-add-btn').addEventListener('click', () => openQuickAdd());

  // Close sheet buttons & backdrop click
  $$('[data-close-sheet]').forEach((btn) => {
    btn.addEventListener('click', () => btn.closest('dialog')?.close());
  });
  $$('dialog.sheet').forEach((dlg) => {
    dlg.addEventListener('click', (e) => {
      if (e.target === dlg) dlg.close();
    });
  });

  // Quick Add interactions
  $$('#quick-add-sheet .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.qaType = btn.dataset.txType;
      updateQuickAddUI();
    });
  });

  $('#qa-amount').addEventListener('input', updateQaCalcPreview);

  $$('.calc-op-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const op = btn.dataset.qaOp;
      const input = $('#qa-amount');
      if (op === '=') {
        const ev = evalCalcExpression(input.value);
        if (ev.ok && ev.cents >= 0) {
          input.value = formatInputMoney(ev.cents);
          updateQaCalcPreview();
        }
        return;
      }
      const trimmed = input.value.trim();
      if (!trimmed) return;
      const last = trimmed.slice(-1);
      if (['+', '−', '-', '×', '*', '÷', '/'].includes(last)) {
        input.value = `${trimmed.slice(0, -1)} ${op} `;
      } else {
        input.value = `${trimmed} ${op} `;
      }
      updateQaCalcPreview();
      input.focus();
    });
  });

  $$('.preset-chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      const add = Number(btn.dataset.addAmount) * 100;
      const ev = evalCalcExpression($('#qa-amount').value);
      const current = ev.ok ? Math.max(0, ev.cents) : parseCentsInput($('#qa-amount').value);
      $('#qa-amount').value = formatInputMoney(current + add);
      updateQaCalcPreview();
    });
  });

  $('#qa-category-grid').addEventListener('click', (e) => {
    const chip = e.target.closest('[data-qa-cat]');
    if (!chip) return;
    state.qaCategoryId = chip.dataset.qaCat;
    updateQuickAddUI();
  });

  $('#quick-add-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('#qa-error').textContent = '';
    const evaluated = evalCalcExpression($('#qa-amount').value);
    const amountCents = evaluated.ok ? evaluated.cents : parseCentsInput($('#qa-amount').value);
    if (amountCents <= 0) {
      $('#qa-error').textContent = 'Digite um valor maior que zero.';
      return;
    }
    const payload = {
      type: state.qaType,
      amountCents,
      categoryId: state.qaCategoryId,
      description: $('#qa-description').value.trim(),
      date: $('#qa-date').value || todayLocalIso(),
      sharedCents: parseCentsInput($('#qa-shared').value),
      note: $('#qa-note').value.trim(),
      activeMonth: state.activeMonth,
    };
    try {
      const data = await api('/api/transactions', { method: 'POST', body: JSON.stringify(payload) });
      $('#quick-add-sheet').close();
      applyServerState(data);
      const createdId = data.transaction?.id;
      showToast(
        `${state.qaType === 'income' ? 'Entrada' : 'Gasto'} de ${formatMoney(amountCents)} registrado!`,
        createdId ? async () => {
          const undone = await api(`/api/transactions/${encodeURIComponent(createdId)}?month=${encodeURIComponent(state.activeMonth)}`, { method: 'DELETE' });
          applyServerState(undone);
          showToast('Lançamento desfeito.');
        } : null,
      );
    } catch (err) {
      $('#qa-error').textContent = err.message;
    }
  });

  // Radar click -> quick add directly in that category!
  $('#radar-list').addEventListener('click', (e) => {
    const card = e.target.closest('[data-quick-cat]');
    if (!card) return;
    openQuickAdd(card.dataset.quickCat);
  });

  // Edit transaction click (from Hoje or Gastos)
  document.addEventListener('click', (e) => {
    const row = e.target.closest('[data-edit-tx]');
    if (row) openEditTransaction(row.dataset.editTx);
  });

  // Edit transaction submit & delete
  $('#edit-tx-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('#edit-tx-error').textContent = '';
    const id = $('#edit-tx-id').value;
    const amountCents = parseCentsInput($('#edit-tx-amount').value);
    if (amountCents <= 0) {
      $('#edit-tx-error').textContent = 'Informe um valor maior que zero.';
      return;
    }
    try {
      const data = await api(`/api/transactions/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          amountCents,
          date: $('#edit-tx-date').value,
          categoryId: $('#edit-tx-category').value,
          description: $('#edit-tx-description').value.trim(),
          note: $('#edit-tx-note').value.trim(),
          sharedCents: parseCentsInput($('#edit-tx-shared').value),
          sharedReceived: $('#edit-tx-shared-received').checked,
          learnRule: $('#edit-tx-learn').checked,
          activeMonth: state.activeMonth,
        }),
      });
      $('#edit-tx-sheet').close();
      applyServerState(data);
      showToast('Lançamento atualizado.');
    } catch (err) {
      $('#edit-tx-error').textContent = err.message;
    }
  });

  $('#delete-tx-btn').addEventListener('click', async () => {
    const id = $('#edit-tx-id').value;
    try {
      const data = await api(`/api/transactions/${encodeURIComponent(id)}?month=${encodeURIComponent(state.activeMonth)}`, {
        method: 'DELETE',
      });
      $('#edit-tx-sheet').close();
      applyServerState(data);
      const removed = data.deleted;
      showToast('Lançamento apagado.', removed ? async () => {
        const restored = await api('/api/transactions', {
          method: 'POST',
          body: JSON.stringify({ ...removed, activeMonth: state.activeMonth }),
        });
        applyServerState(restored);
        showToast('Lançamento restaurado.');
      } : null);
    } catch (err) {
      $('#edit-tx-error').textContent = err.message;
    }
  });

  // Toast undo
  $('#toast-undo-btn').addEventListener('click', async () => {
    const fn = state.undoHandler;
    state.undoHandler = null;
    $('#toast').classList.add('hidden');
    if (fn) await fn();
  });

  // Gastos: Month switcher, search, filter chips
  function shiftMonth(delta) {
    const [y, m] = (state.activeMonth || todayLocalIso().slice(0, 7)).split('-').map(Number);
    const dt = new Date(y, m - 1 + delta, 1);
    const nextKey = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
    state.activeMonth = nextKey;
    loadState(nextKey);
  }
  $('#month-prev-btn').addEventListener('click', () => shiftMonth(-1));
  $('#month-next-btn').addEventListener('click', () => shiftMonth(1));

  $('#tx-search').addEventListener('input', (e) => {
    state.searchQuery = e.target.value;
    renderGastos();
  });

  $('#tx-filter-chips').addEventListener('click', (e) => {
    const chip = e.target.closest('[data-filter-cat]');
    if (!chip) return;
    state.filterCategory = chip.dataset.filterCat;
    renderGastos();
  });

  // Import statement
  $('#open-import-btn').addEventListener('click', openImportSheet);
  $('#import-pick-another-btn').addEventListener('click', () => {
    $('#import-file-input').value = '';
    $('#import-step-pick').classList.remove('hidden');
    $('#import-step-preview').classList.add('hidden');
  });

  $('#import-file-input').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    $('#import-error').textContent = '';
    try {
      const content = await readBankFileText(file);
      const preview = await api('/api/import/preview', {
        method: 'POST',
        body: JSON.stringify({ content, fileName: file.name }),
      });
      state.importPreview = preview;
      renderImportPreview();
    } catch (err) {
      $('#import-error').textContent = err.message;
    }
  });

  $('#import-preview-list').addEventListener('change', (e) => {
    const p = state.importPreview;
    if (!p) return;
    if (e.target.classList.contains('imp-toggle')) {
      const idx = Number(e.target.dataset.impIdx);
      p.items[idx].selected = e.target.checked;
      e.target.closest('.imp-row')?.classList.toggle('dimmed', !e.target.checked);
      const count = p.items.filter((i) => i.selected).length;
      $('#import-commit-btn').textContent = count > 0
        ? `Importar ${count} ${count === 1 ? 'lançamento' : 'lançamentos'}`
        : 'Selecione ao menos 1 lançamento';
      $('#import-commit-btn').disabled = count === 0;
    } else if (e.target.classList.contains('imp-cat-select')) {
      const idx = Number(e.target.dataset.impIdx);
      p.items[idx].categoryId = e.target.value;
      p.items[idx].userAdjustedCategory = true;
    }
  });

  $('#import-commit-btn').addEventListener('click', async () => {
    const p = state.importPreview;
    if (!p) return;
    $('#import-commit-error').textContent = '';
    const learn = $('#import-learn-rules').checked;
    const selected = p.items
      .filter((i) => i.selected)
      .map((i) => ({
        date: i.date,
        type: i.type,
        amountCents: i.amountCents,
        categoryId: i.categoryId,
        description: i.description,
        externalId: i.externalId,
        learnRule: learn && Boolean(i.userAdjustedCategory),
      }));
    if (selected.length === 0) return;
    try {
      const data = await api('/api/import/commit', {
        method: 'POST',
        body: JSON.stringify({ items: selected }),
      });
      $('#import-sheet').close();
      applyServerState(data);
      showToast(`${data.importedCount} ${data.importedCount === 1 ? 'lançamento importado' : 'lançamentos importados'}!`);
    } catch (err) {
      $('#import-commit-error').textContent = err.message;
    }
  });

  // Plano: Income
  $('#income-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const monthlyIncomeCents = parseCentsInput($('#plan-income-input').value);
    const data = await api('/api/settings', { method: 'PATCH', body: JSON.stringify({ monthlyIncomeCents }) });
    applyServerState(data);
    showToast('Renda mensal atualizada.');
  });

  // Plano: Fixed expenses
  $('#fixed-add-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = $('#fixed-name').value.trim();
    const amountCents = parseCentsInput($('#fixed-amount').value);
    if (!name || amountCents <= 0) return;
    const data = await api('/api/fixed', { method: 'POST', body: JSON.stringify({ name, amountCents }) });
    $('#fixed-name').value = '';
    $('#fixed-amount').value = '';
    applyServerState(data);
    showToast('Conta fixa adicionada.');
  });

  $('#fixed-list').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-del-fixed]');
    if (!btn) return;
    const data = await api(`/api/fixed/${encodeURIComponent(btn.dataset.delFixed)}`, { method: 'DELETE' });
    applyServerState(data);
    showToast('Conta fixa removida.');
  });

  // Plano: Categories (watch toggle, weekly limit save, add, delete)
  $('#categories-manage-list').addEventListener('click', async (e) => {
    const watchBtn = e.target.closest('[data-toggle-watch]');
    if (watchBtn) {
      const id = watchBtn.dataset.toggleWatch;
      const updated = state.categories.map((c) => (c.id === id ? { ...c, watch: !c.watch } : c));
      const data = await api('/api/categories', { method: 'PUT', body: JSON.stringify({ categories: updated }) });
      applyServerState(data);
      return;
    }
    const saveLimitBtn = e.target.closest('[data-save-limit-cat]');
    if (saveLimitBtn) {
      const id = saveLimitBtn.dataset.saveLimitCat;
      const input = document.querySelector(`[data-limit-cat="${id}"]`);
      const weeklyLimitCents = parseCentsInput(input?.value);
      const updated = state.categories.map((c) => (c.id === id ? { ...c, weeklyLimitCents } : c));
      const data = await api('/api/categories', { method: 'PUT', body: JSON.stringify({ categories: updated }) });
      applyServerState(data);
      showToast('Limite semanal salvo.');
      return;
    }
    const delBtn = e.target.closest('[data-del-cat]');
    if (delBtn) {
      const data = await api(`/api/categories/${encodeURIComponent(delBtn.dataset.delCat)}`, { method: 'DELETE' });
      applyServerState(data);
      showToast('Categoria removida.');
    }
  });

  $('#category-add-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const emoji = $('#new-cat-emoji').value.trim() || '✨';
    const label = $('#new-cat-label').value.trim();
    if (!label) return;
    const data = await api('/api/categories', { method: 'POST', body: JSON.stringify({ emoji, label, watch: false }) });
    $('#new-cat-label').value = '';
    applyServerState(data);
    showToast('Categoria criada.');
  });

  // Plano: Goals
  $('#goal-add-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = $('#goal-name').value.trim();
    const targetCents = parseCentsInput($('#goal-target').value);
    const savedCents = parseCentsInput($('#goal-saved').value);
    const monthlyContributionCents = parseCentsInput($('#goal-monthly').value);
    if (!name || targetCents <= 0) return;
    const data = await api('/api/goals', {
      method: 'POST',
      body: JSON.stringify({ name, targetCents, savedCents, monthlyContributionCents }),
    });
    $('#goal-name').value = '';
    $('#goal-target').value = '';
    $('#goal-saved').value = '';
    $('#goal-monthly').value = '';
    applyServerState(data);
    showToast('Meta criada!');
  });

  $('#goals-list').addEventListener('click', (e) => {
    const depBtn = e.target.closest('[data-goal-deposit]');
    if (depBtn) {
      openGoalDeposit(depBtn.dataset.goalDeposit);
      return;
    }
    const editBtn = e.target.closest('[data-goal-edit]');
    if (editBtn) {
      openEditGoal(editBtn.dataset.goalEdit);
    }
  });

  // Goal Deposit / Withdraw Sheet events
  $$('#goal-deposit-sheet .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.goalDepositOp = btn.dataset.goalOp;
      updateGoalDepositPreview();
    });
  });

  $$('[data-goal-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const add = Number(btn.dataset.goalPreset) * 100;
      const current = parseCentsInput($('#goal-deposit-amount').value);
      $('#goal-deposit-amount').value = formatInputMoney(current + add);
      updateGoalDepositPreview();
    });
  });

  $('#goal-deposit-amount').addEventListener('input', updateGoalDepositPreview);

  $('#goal-deposit-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('#goal-deposit-error').textContent = '';
    const id = $('#goal-deposit-id').value;
    const amountCents = parseCentsInput($('#goal-deposit-amount').value);
    if (amountCents <= 0) {
      $('#goal-deposit-error').textContent = 'Digite um valor maior que zero.';
      return;
    }
    const isAdd = state.goalDepositOp === 'add';
    const delta = isAdd ? amountCents : -amountCents;
    try {
      const data = await api(`/api/goals/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ addSavedCents: delta }),
      });
      $('#goal-deposit-sheet').close();
      applyServerState(data);
      showToast(isAdd ? `+ ${formatMoney(amountCents)} na meta!` : `− ${formatMoney(amountCents)} retirado da meta.`);
    } catch (err) {
      $('#goal-deposit-error').textContent = err.message;
    }
  });

  // Edit Goal Sheet events
  $('#edit-goal-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('#edit-goal-error').textContent = '';
    const id = $('#edit-goal-id').value;
    const name = $('#edit-goal-name').value.trim();
    const targetCents = parseCentsInput($('#edit-goal-target').value);
    const savedCents = parseCentsInput($('#edit-goal-saved').value);
    const monthlyContributionCents = parseCentsInput($('#edit-goal-monthly').value);
    if (!name || targetCents <= 0) {
      $('#edit-goal-error').textContent = 'Informe nome e valor-alvo maior que zero.';
      return;
    }
    try {
      const data = await api(`/api/goals/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ name, targetCents, savedCents, monthlyContributionCents }),
      });
      $('#edit-goal-sheet').close();
      applyServerState(data);
      showToast('Meta atualizada!');
    } catch (err) {
      $('#edit-goal-error').textContent = err.message;
    }
  });

  $('#delete-goal-btn').addEventListener('click', async () => {
    const id = $('#edit-goal-id').value;
    try {
      const data = await api(`/api/goals/${encodeURIComponent(id)}`, { method: 'DELETE' });
      $('#edit-goal-sheet').close();
      applyServerState(data);
      showToast('Meta apagada.');
    } catch (err) {
      $('#edit-goal-error').textContent = err.message;
    }
  });

  // Plano: Wishlist
  $('#wishlist-add-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = $('#wish-name').value.trim();
    const priceCents = parseCentsInput($('#wish-price').value);
    const waitDays = Number($('#wish-days').value) || 7;
    if (!name) return;
    const data = await api('/api/wishlist', { method: 'POST', body: JSON.stringify({ name, priceCents, waitDays }) });
    $('#wish-name').value = '';
    $('#wish-price').value = '';
    applyServerState(data);
    showToast('Item em espera! Dê uns dias antes de decidir.');
  });

  $('#wishlist-list').addEventListener('click', async (e) => {
    const statusBtn = e.target.closest('[data-wish-status]');
    if (statusBtn) {
      const id = statusBtn.dataset.wishId;
      const status = statusBtn.dataset.wishStatus;
      const data = await api(`/api/wishlist/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      applyServerState(data);
      showToast(status === 'resisted' ? 'Boa! Dinheiro salvo!' : 'Marcado como comprado.');
      return;
    }
    const del = e.target.closest('[data-del-wish]');
    if (del) {
      const data = await api(`/api/wishlist/${encodeURIComponent(del.dataset.delWish)}`, { method: 'DELETE' });
      applyServerState(data);
    }
  });

  // Self-transfer keywords & rules
  $('#save-keywords-btn').addEventListener('click', async () => {
    const selfTransferKeywords = $('#self-keywords-input').value
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const data = await api('/api/settings', { method: 'PATCH', body: JSON.stringify({ selfTransferKeywords }) });
    applyServerState(data);
    showToast('Preferências salvas.');
  });

  $('#rules-list').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-del-rule]');
    if (!btn) return;
    const data = await api(`/api/rules/${encodeURIComponent(btn.dataset.delRule)}`, { method: 'DELETE' });
    applyServerState(data);
  });

  // Backup download (works identically in Offline-First and Server mode)
  $('#download-backup-btn').addEventListener('click', async () => {
    try {
      const payload = state.offlineMode
        ? exportLocalBackupPayload()
        : await api('/api/backup');
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `faro-backup-${todayLocalIso()}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast('Backup baixado!');
    } catch (err) {
      showToast(err.message || 'Erro ao baixar backup.');
    }
  });

  // Backup restore (from Plano or Onboarding)
  $('#ob-restore-backup-btn')?.addEventListener('click', () => $('#restore-backup-input').click());
  $('#restore-backup-btn').addEventListener('click', () => $('#restore-backup-input').click());
  $('#restore-backup-input').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const data = await api('/api/backup/restore', { method: 'POST', body: JSON.stringify(parsed) });
      applyServerState(data);
      showToast('Backup restaurado com sucesso!');
    } catch (err) {
      showToast(err.message || 'Erro ao restaurar backup.');
    } finally {
      e.target.value = '';
    }
  });

  // Logout
  $('#logout-btn').addEventListener('click', async () => {
    await api('/api/logout', { method: 'POST' });
    showScreen('login');
  });
}

async function loadState(month = null) {
  const query = month ? `?month=${encodeURIComponent(month)}` : '';
  const data = await api(`/api/state${query}`);
  applyServerState(data);
}

async function bootstrap() {
  applyTheme('auto');
  bindEvents();
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
  // Auto-switch between day (light) and night (dark) when set to 'auto'
  setInterval(() => {
    if (state.themePref === 'auto' && resolveTheme('auto') !== state.resolvedTheme) {
      applyTheme('auto');
    }
  }, 60_000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && state.themePref === 'auto' && resolveTheme('auto') !== state.resolvedTheme) {
      applyTheme('auto');
    }
  });

  // Instant Offline-First mode on GitHub Pages / static hosts
  if (isStaticHost()) {
    state.offlineMode = true;
    state.authRequired = false;
    state.authenticated = true;
    await loadState();
    return;
  }

  // On localhost/custom servers, use server if available; otherwise seamlessly fall back to offline-first
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1800);
    const res = await fetch('/api/status', { credentials: 'same-origin', signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) throw new Error('No server API');
    const status = await res.json();
    state.offlineMode = false;
    state.authRequired = Boolean(status.authRequired);
    state.authenticated = Boolean(status.authenticated);
    if (state.authRequired && !state.authenticated) {
      showScreen('login');
      return;
    }
    await loadState();
  } catch {
    state.offlineMode = true;
    state.authRequired = false;
    state.authenticated = true;
    await loadState();
  }
}

bootstrap();
