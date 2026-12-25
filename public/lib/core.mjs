export const VERSION = '1.3.0';
export const SCHEMA_VERSION = 1;

export const DEFAULT_CATEGORIES = [
  { id: 'market', label: 'Mercado', emoji: '🛒', watch: true, weeklyLimitCents: 0, monthlyLimitCents: 0, quick: true, order: 0 },
  { id: 'transport', label: 'Transporte', emoji: '🚗', watch: true, weeklyLimitCents: 0, monthlyLimitCents: 0, quick: true, order: 1 },
  { id: 'food', label: 'Lanche / Delivery', emoji: '🍔', watch: true, weeklyLimitCents: 0, monthlyLimitCents: 0, quick: true, order: 2 },
  { id: 'leisure', label: 'Lazer', emoji: '🎮', watch: false, weeklyLimitCents: 0, monthlyLimitCents: 0, quick: true, order: 3 },
  { id: 'home', label: 'Casa', emoji: '🏠', watch: false, weeklyLimitCents: 0, monthlyLimitCents: 0, quick: true, order: 4 },
  { id: 'health', label: 'Saúde', emoji: '💊', watch: false, weeklyLimitCents: 0, monthlyLimitCents: 0, quick: false, order: 5 },
  { id: 'shopping', label: 'Compras', emoji: '🛍️', watch: false, weeklyLimitCents: 0, monthlyLimitCents: 0, quick: false, order: 6 },
  { id: 'other', label: 'Outros', emoji: '📌', watch: false, weeklyLimitCents: 0, monthlyLimitCents: 0, quick: true, order: 7 },
];

export const DEFAULT_SETTINGS = {
  onboarded: false,
  monthlyIncomeCents: 0,
  weekStartsOn: 1, // 1 = segunda-feira
  theme: 'auto',
  selfTransferKeywords: [],
};

export function clampInt(value, min, max, fallback = min) {
  const num = Number.parseInt(String(value ?? ''), 10);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

export function toCents(value, fallback = 0) {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return fallback;
    return Math.round((value + Number.EPSILON) * 100);
  }
  const raw = String(value ?? '').trim();
  if (!raw) return fallback;
  let cleaned = raw.replace(/[R$\s]/g, '');
  let negative = false;
  if (cleaned.startsWith('(') && cleaned.endsWith(')')) {
    negative = true;
    cleaned = cleaned.slice(1, -1);
  }
  if (cleaned.startsWith('-')) {
    negative = true;
    cleaned = cleaned.slice(1);
  } else if (cleaned.startsWith('+')) {
    cleaned = cleaned.slice(1);
  }
  if (!cleaned) return fallback;

  const hasComma = cleaned.includes(',');
  const hasDot = cleaned.includes('.');
  if (hasComma && hasDot) {
    if (cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')) {
      cleaned = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
      cleaned = cleaned.replace(/,/g, '');
    }
  } else if (hasComma) {
    const parts = cleaned.split(',');
    if (parts.length === 2 && parts[1].length <= 2) {
      cleaned = `${parts[0]}.${parts[1]}`;
    } else {
      cleaned = cleaned.replace(/,/g, '');
    }
  }

  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed)) return fallback;
  const cents = Math.round((parsed + Number.EPSILON) * 100);
  return negative ? -cents : cents;
}

export function fromCents(cents) {
  const safe = Number.isFinite(Number(cents)) ? Math.round(Number(cents)) : 0;
  return Number((safe / 100).toFixed(2));
}

export function formatMoneyBR(cents) {
  const value = fromCents(cents);
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value);
}

export function todayIso(now = new Date()) {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function isValidIsoDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function isoToUtcNoon(iso) {
  const [y, m, d] = String(iso).split('-').map(Number);
  return Date.UTC(y, (m || 1) - 1, d || 1, 12);
}

export function utcNoonToIso(ms) {
  const dt = new Date(ms);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysIso(iso, days) {
  return utcNoonToIso(isoToUtcNoon(iso) + days * 86400000);
}

export function diffDaysIso(isoA, isoB) {
  return Math.round((isoToUtcNoon(isoA) - isoToUtcNoon(isoB)) / 86400000);
}

export function getMonthBounds(monthKey) {
  const safe = /^\d{4}-\d{2}$/.test(String(monthKey || '')) ? String(monthKey) : todayIso().slice(0, 7);
  const [y, m] = safe.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return {
    monthKey: safe,
    startIso: `${safe}-01`,
    endIso: `${safe}-${String(daysInMonth).padStart(2, '0')}`,
    daysInMonth,
  };
}

export function getWeekBounds(referenceIso, weekStartsOn = 1) {
  const ref = isValidIsoDate(referenceIso) ? referenceIso : todayIso();
  const dt = new Date(isoToUtcNoon(ref));
  const weekday = dt.getUTCDay(); // 0=Sun..6=Sat
  const offset = (weekday - weekStartsOn + 7) % 7;
  const startIso = addDaysIso(ref, -offset);
  const endIso = addDaysIso(startIso, 6);
  const daysRemainingInWeek = 7 - offset;
  return { startIso, endIso, dayIndex: offset, daysRemainingInWeek };
}

export function normalizeTextKey(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function makeId(prefix = 'id') {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function normalizeSettings(input = {}) {
  const raw = input && typeof input === 'object' ? input : {};
  const keywords = Array.isArray(raw.selfTransferKeywords)
    ? [...new Set(raw.selfTransferKeywords.map((k) => normalizeTextKey(k)).filter(Boolean))].slice(0, 20)
    : [];
  const incomeCents = Number.isInteger(raw.monthlyIncomeCents)
    ? Math.max(0, raw.monthlyIncomeCents)
    : Math.max(0, toCents(raw.monthlyIncome ?? 0, 0));
  const theme = ['auto', 'light', 'dark'].includes(raw.theme) ? raw.theme : 'auto';
  return {
    onboarded: Boolean(raw.onboarded),
    monthlyIncomeCents: incomeCents,
    weekStartsOn: clampInt(raw.weekStartsOn, 0, 6, 1),
    theme,
    selfTransferKeywords: keywords,
  };
}

function normalizeCalcNumberToken(token) {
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
    // Brazilian thousands like 1.200 -> 1200 when all groups after first have 3 digits
    if (parts.length > 1 && parts.slice(1).every((p) => p.length === 3)) {
      cleaned = parts.join('');
    }
  }
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : NaN;
}

export function evaluateMoneyExpression(raw) {
  const input = String(raw ?? '')
    .replace(/R\$/gi, '')
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/−/g, '-')
    .replace(/\s+/g, '')
    .trim();

  if (!input) return { ok: false };
  if (/[^0-9.,+\-*/()%]/.test(input)) return { ok: false };

  // Tokenize into numbers (with optional trailing %), operators, and parens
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
      const value = normalizeCalcNumberToken(numStr);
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

  function parsePrimary() {
    const tok = peek();
    if (!tok) return NaN;
    if (tok.type === 'op' && tok.value === '+') {
      consume();
      return parsePrimary();
    }
    if (tok.type === 'op' && tok.value === '-') {
      consume();
      const val = parsePrimary();
      return Number.isFinite(val) ? -val : NaN;
    }
    if (tok.type === 'op' && tok.value === '(') {
      consume();
      const val = parseExpr();
      if (!peek() || peek().value !== ')') return NaN;
      consume();
      return val;
    }
    if (tok.type === 'num') {
      consume();
      return tok.isPct ? { value: tok.value, isPct: true } : tok.value;
    }
    return NaN;
  }

  function unwrapValue(node) {
    if (node && typeof node === 'object' && node.isPct) return node.value / 100;
    return node;
  }

  function parseTerm() {
    let left = parsePrimary();
    while (peek() && peek().type === 'op' && (peek().value === '*' || peek().value === '/')) {
      const op = consume().value;
      const rightRaw = parsePrimary();
      const lVal = unwrapValue(left);
      const rVal = unwrapValue(rightRaw);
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
      const lVal = unwrapValue(left);
      if (!Number.isFinite(lVal)) return NaN;
      let rVal;
      if (rightRaw && typeof rightRaw === 'object' && rightRaw.isPct) {
        rVal = lVal * (rightRaw.value / 100);
      } else {
        rVal = unwrapValue(rightRaw);
      }
      if (!Number.isFinite(rVal)) return NaN;
      left = op === '+' ? lVal + rVal : lVal - rVal;
    }
    return unwrapValue(left);
  }

  const rawResult = parseExpr();
  if (pos !== tokens.length || !Number.isFinite(rawResult)) {
    return { ok: false };
  }

  const roundedCents = Math.round((rawResult + Number.EPSILON) * 100);
  const value = Number((roundedCents / 100).toFixed(2));
  return { ok: true, value, cents: roundedCents };
}

export function normalizeCategories(input) {
  const source = Array.isArray(input) && input.length > 0 ? input : DEFAULT_CATEGORIES;
  const seen = new Set();
  const result = [];
  for (let i = 0; i < source.length; i += 1) {
    const item = source[i];
    if (!item || typeof item !== 'object') continue;
    const rawId = String(item.id || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
    const id = rawId || makeId('cat');
    if (seen.has(id)) continue;
    const label = String(item.label || '').trim().slice(0, 40);
    if (!label) continue;
    seen.add(id);
    const weeklyLimitCents = Number.isInteger(item.weeklyLimitCents)
      ? Math.max(0, item.weeklyLimitCents)
      : Math.max(0, toCents(item.weeklyLimit ?? 0, 0));
    const monthlyLimitCents = Number.isInteger(item.monthlyLimitCents)
      ? Math.max(0, item.monthlyLimitCents)
      : Math.max(0, toCents(item.monthlyLimit ?? 0, 0));
    result.push({
      id,
      label,
      emoji: String(item.emoji || '📌').trim().slice(0, 8) || '📌',
      watch: Boolean(item.watch),
      weeklyLimitCents,
      monthlyLimitCents,
      quick: item.quick !== false,
      order: clampInt(item.order, 0, 999, result.length),
    });
  }
  if (!seen.has('other')) {
    result.push({ ...DEFAULT_CATEGORIES.find((c) => c.id === 'other'), order: result.length });
  }
  return result.sort((a, b) => a.order - b.order || a.label.localeCompare(b.label, 'pt-BR'));
}

export function normalizeTransaction(input = {}, validCategoryIds = null) {
  const raw = input && typeof input === 'object' ? input : {};
  const amountCents = Number.isInteger(raw.amountCents)
    ? Math.abs(raw.amountCents)
    : Math.abs(toCents(raw.amount ?? 0, 0));
  const type = raw.type === 'income' ? 'income' : 'expense';
  const date = isValidIsoDate(raw.date) ? raw.date : todayIso();
  const fallbackCategory = 'other';
  let categoryId = String(raw.categoryId || fallbackCategory).trim() || fallbackCategory;
  if (validCategoryIds && !validCategoryIds.has(categoryId)) categoryId = fallbackCategory;

  const rawShared = Number.isInteger(raw.sharedCents)
    ? Math.max(0, raw.sharedCents)
    : Math.max(0, toCents(raw.sharedAmount ?? 0, 0));
  const sharedCents = type === 'expense' ? Math.min(amountCents, rawShared) : 0;

  const nowIso = new Date().toISOString();
  return {
    id: String(raw.id || makeId('tx')).trim(),
    date,
    type,
    amountCents,
    categoryId: type === 'income' ? 'income' : categoryId,
    description: String(raw.description || '').trim().slice(0, 120),
    note: String(raw.note || '').trim().slice(0, 300),
    sharedCents,
    sharedReceived: sharedCents > 0 ? Boolean(raw.sharedReceived) : false,
    source: raw.source === 'import' ? 'import' : 'manual',
    externalId: raw.externalId ? String(raw.externalId).trim().slice(0, 160) : null,
    createdAt: raw.createdAt || nowIso,
    updatedAt: raw.updatedAt || nowIso,
  };
}

export function normalizeFixedExpense(input = {}) {
  const raw = input && typeof input === 'object' ? input : {};
  const amountCents = Number.isInteger(raw.amountCents)
    ? Math.max(0, raw.amountCents)
    : Math.max(0, toCents(raw.amount ?? 0, 0));
  return {
    id: String(raw.id || makeId('fix')).trim(),
    name: String(raw.name || 'Conta fixa').trim().slice(0, 80),
    amountCents,
    dayOfMonth: clampInt(raw.dayOfMonth, 1, 31, 5),
    active: raw.active !== false,
  };
}

export function normalizeGoal(input = {}) {
  const raw = input && typeof input === 'object' ? input : {};
  const targetCents = Number.isInteger(raw.targetCents)
    ? Math.max(0, raw.targetCents)
    : Math.max(0, toCents(raw.target ?? 0, 0));
  const savedCents = Number.isInteger(raw.savedCents)
    ? Math.max(0, raw.savedCents)
    : Math.max(0, toCents(raw.saved ?? 0, 0));
  const monthlyContributionCents = Number.isInteger(raw.monthlyContributionCents)
    ? Math.max(0, raw.monthlyContributionCents)
    : Math.max(0, toCents(raw.monthlyContribution ?? 0, 0));
  return {
    id: String(raw.id || makeId('goal')).trim(),
    name: String(raw.name || 'Meta').trim().slice(0, 80),
    targetCents,
    savedCents,
    monthlyContributionCents,
    active: raw.active !== false,
    updatedAt: raw.updatedAt || new Date().toISOString(),
  };
}

export function normalizeWishlistItem(input = {}) {
  const raw = input && typeof input === 'object' ? input : {};
  const priceCents = Number.isInteger(raw.priceCents)
    ? Math.max(0, raw.priceCents)
    : Math.max(0, toCents(raw.price ?? 0, 0));
  const status = ['waiting', 'bought', 'resisted'].includes(raw.status) ? raw.status : 'waiting';
  const nowIso = new Date().toISOString();
  return {
    id: String(raw.id || makeId('wish')).trim(),
    name: String(raw.name || 'Item').trim().slice(0, 100),
    priceCents,
    waitDays: clampInt(raw.waitDays, 0, 365, 7),
    status,
    note: String(raw.note || '').trim().slice(0, 240),
    createdAt: raw.createdAt || nowIso,
    updatedAt: raw.updatedAt || nowIso,
  };
}

export function normalizeRule(input = {}, validCategoryIds = null) {
  const raw = input && typeof input === 'object' ? input : {};
  const pattern = normalizeTextKey(raw.pattern);
  if (!pattern || pattern.length < 2) return null;
  let categoryId = String(raw.categoryId || 'other').trim();
  if (validCategoryIds && !validCategoryIds.has(categoryId)) categoryId = 'other';
  return {
    id: String(raw.id || makeId('rule')).trim(),
    pattern: pattern.slice(0, 80),
    categoryId,
    createdAt: raw.createdAt || new Date().toISOString(),
  };
}

export function personalExpenseCents(tx) {
  if (!tx || tx.type !== 'expense') return 0;
  return Math.max(0, (tx.amountCents || 0) - (tx.sharedCents || 0));
}

export function parseQuickInput(rawText, categories = DEFAULT_CATEGORIES) {
  const text = String(rawText || '').trim();
  if (!text) return null;

  // Match first numeric amount token like 15, 15,50, 15.50, R$ 15,00
  const amountMatch = text.match(/(?:R\$\s*)?(\d{1,3}(?:\.\d{3})+,\d{1,2}|\d+[.,]\d{1,2}|\d+)/i);
  if (!amountMatch) return null;

  const amountCents = toCents(amountMatch[1], 0);
  if (amountCents <= 0) return null;

  const rest = `${text.slice(0, amountMatch.index)} ${text.slice(amountMatch.index + amountMatch[0].length)}`
    .replace(/\s+/g, ' ')
    .trim();

  const normalizedRest = normalizeTextKey(rest);
  let matchedCategoryId = null;

  if (normalizedRest) {
    for (const cat of categories) {
      const catKey = normalizeTextKey(cat.label);
      const firstWord = catKey.split(' ')[0];
      if (normalizedRest.includes(catKey) || (firstWord.length >= 4 && normalizedRest.includes(firstWord))) {
        matchedCategoryId = cat.id;
        break;
      }
    }
    if (!matchedCategoryId) {
      if (/\b(UBER|99|TAXI|ONIBUS|METRO|GASOLINA)\b/.test(normalizedRest)) matchedCategoryId = 'transport';
      else if (/\b(MERCADO|SUPERMERCADO|BH|PADARIA|FEIRA|SACOLAO)\b/.test(normalizedRest)) matchedCategoryId = 'market';
      else if (/\b(IFOOD|99FOOD|LANCHE|ALMOCO|JANTA|PIZZA|CAFE|ACAI|BURGER)\b/.test(normalizedRest)) matchedCategoryId = 'food';
      else if (/\b(FARMACIA|REMEDIO|DROGARIA)\b/.test(normalizedRest)) matchedCategoryId = 'health';
      else if (/\b(CINEMA|BAR|JOGO|STEAM|SHOW)\b/.test(normalizedRest)) matchedCategoryId = 'leisure';
    }
  }

  return {
    amountCents,
    description: rest,
    categoryId: matchedCategoryId,
  };
}

export function buildSummary({
  transactions = [],
  settings = DEFAULT_SETTINGS,
  categories = DEFAULT_CATEGORIES,
  fixedExpenses = [],
  goals = [],
  wishlist = [],
  referenceDate = todayIso(),
  monthKey = null,
} = {}) {
  const refIso = isValidIsoDate(referenceDate) ? referenceDate : todayIso();
  const activeMonthKey = /^\d{4}-\d{2}$/.test(String(monthKey || '')) ? String(monthKey) : refIso.slice(0, 7);
  const isCurrentMonth = activeMonthKey === refIso.slice(0, 7);
  const monthBounds = getMonthBounds(activeMonthKey);
  const weekBounds = getWeekBounds(refIso, settings.weekStartsOn ?? 1);

  const monthTransactions = transactions.filter((t) => t.date.startsWith(activeMonthKey));
  const extraIncomeMonthCents = monthTransactions
    .filter((t) => t.type === 'income')
    .reduce((sum, t) => sum + t.amountCents, 0);

  const activeFixed = fixedExpenses.filter((f) => f.active !== false);
  const fixedExpensesTotalCents = activeFixed.reduce((sum, f) => sum + f.amountCents, 0);

  const activeGoals = goals.filter((g) => g.active !== false);
  const goalsContributionCents = activeGoals.reduce((sum, g) => sum + g.monthlyContributionCents, 0);

  const totalIncomeMonthCents = (settings.monthlyIncomeCents || 0) + extraIncomeMonthCents;
  const variableBudgetMonthCents = totalIncomeMonthCents - fixedExpensesTotalCents - goalsContributionCents;

  let personalExpensesMonthCents = 0;
  let personalExpensesWeekCents = 0;
  let personalExpensesWeekInMonthCents = 0;
  let spentBeforeThisWeekInMonthCents = 0;
  let pendingReceivableCents = 0;

  const categoryMonthMap = new Map();
  const categoryWeekMap = new Map();

  for (const cat of categories) {
    categoryMonthMap.set(cat.id, { spentCents: 0, count: 0 });
    categoryWeekMap.set(cat.id, { spentCents: 0, count: 0 });
  }

  const weekStartInMonth = weekBounds.startIso < monthBounds.startIso ? monthBounds.startIso : weekBounds.startIso;
  const weekEndInMonth = weekBounds.endIso > monthBounds.endIso ? monthBounds.endIso : weekBounds.endIso;

  for (const tx of transactions) {
    if (tx.type !== 'expense') continue;
    if (tx.sharedCents > 0 && !tx.sharedReceived) {
      pendingReceivableCents += tx.sharedCents;
    }

    const personal = personalExpenseCents(tx);
    const inSelectedMonth = tx.date.startsWith(activeMonthKey);
    const inCurrentWeek = tx.date >= weekBounds.startIso && tx.date <= weekBounds.endIso;

    if (inSelectedMonth) {
      personalExpensesMonthCents += personal;
      const bucket = categoryMonthMap.get(tx.categoryId) || { spentCents: 0, count: 0 };
      bucket.spentCents += personal;
      bucket.count += 1;
      categoryMonthMap.set(tx.categoryId, bucket);

      if (isCurrentMonth) {
        if (tx.date < weekStartInMonth) {
          spentBeforeThisWeekInMonthCents += personal;
        } else if (tx.date <= weekEndInMonth) {
          personalExpensesWeekInMonthCents += personal;
        }
      }
    }

    if (inCurrentWeek) {
      personalExpensesWeekCents += personal;
      const wBucket = categoryWeekMap.get(tx.categoryId) || { spentCents: 0, count: 0 };
      wBucket.spentCents += personal;
      wBucket.count += 1;
      categoryWeekMap.set(tx.categoryId, wBucket);
    }
  }

  const remainingMonthCents = variableBudgetMonthCents - personalExpensesMonthCents;

  // Weekly safe-to-spend proportional to days in this week within current month
  let weekAllowanceCents = 0;
  let availableWeekCents = 0;
  if (isCurrentMonth) {
    const daysRemainingFromWeekStart = Math.max(1, diffDaysIso(monthBounds.endIso, weekStartInMonth) + 1);
    const daysInWeekWithinMonth = Math.max(1, diffDaysIso(weekEndInMonth, weekStartInMonth) + 1);
    const remainingAtStartOfWeekCents = variableBudgetMonthCents - spentBeforeThisWeekInMonthCents;
    weekAllowanceCents = Math.round(remainingAtStartOfWeekCents * (daysInWeekWithinMonth / daysRemainingFromWeekStart));
    availableWeekCents = weekAllowanceCents - personalExpensesWeekInMonthCents;
  } else {
    weekAllowanceCents = Math.round(variableBudgetMonthCents / 4);
    availableWeekCents = remainingMonthCents;
  }

  const watchedCategories = categories
    .filter((c) => c.watch)
    .map((c) => {
      const w = categoryWeekMap.get(c.id) || { spentCents: 0, count: 0 };
      const m = categoryMonthMap.get(c.id) || { spentCents: 0, count: 0 };
      const limit = c.weeklyLimitCents || 0;
      const ratio = limit > 0 ? w.spentCents / limit : 0;
      let status = 'ok';
      if (limit > 0 && ratio > 1) status = 'over';
      else if (limit > 0 && ratio >= 0.75) status = 'warning';
      return {
        id: c.id,
        label: c.label,
        emoji: c.emoji,
        weekSpentCents: w.spentCents,
        weekCount: w.count,
        weekLimitCents: limit,
        monthSpentCents: m.spentCents,
        monthCount: m.count,
        monthLimitCents: c.monthlyLimitCents || 0,
        progressPct: limit > 0 ? Math.min(100, Math.round(ratio * 100)) : 0,
        status,
      };
    });

  const categoryBreakdownMonth = categories
    .map((c) => {
      const m = categoryMonthMap.get(c.id) || { spentCents: 0, count: 0 };
      return {
        id: c.id,
        label: c.label,
        emoji: c.emoji,
        spentCents: m.spentCents,
        count: m.count,
        monthlyLimitCents: c.monthlyLimitCents || 0,
      };
    })
    .filter((c) => c.spentCents > 0 || c.monthlyLimitCents > 0)
    .sort((a, b) => b.spentCents - a.spentCents);

  // Wishlist readiness calculation
  const enrichedWishlist = wishlist.map((item) => {
    const createdIso = isValidIsoDate(String(item.createdAt || '').slice(0, 10))
      ? String(item.createdAt).slice(0, 10)
      : refIso;
    const elapsedDays = Math.max(0, diffDaysIso(refIso, createdIso));
    const daysLeft = Math.max(0, (item.waitDays || 0) - elapsedDays);
    return {
      ...item,
      elapsedDays,
      daysLeft,
      readyToDecide: item.status === 'waiting' && daysLeft === 0,
    };
  });

  // Enrich goals with progress
  const enrichedGoals = activeGoals.map((g) => ({
    ...g,
    progressPct: g.targetCents > 0 ? Math.min(100, Math.round((g.savedCents / g.targetCents) * 100)) : 0,
    remainingCents: Math.max(0, g.targetCents - g.savedCents),
  }));

  // Mascot mood & warm 1-line copy (without dog names)
  const overWatched = watchedCategories.filter((c) => c.status === 'over');
  const warnWatched = watchedCategories.filter((c) => c.status === 'warning');
  const resistedCount = wishlist.filter((w) => w.status === 'resisted').length;

  let mood = 'calm';
  let mascotTitle = 'Tudo tranquilo por aqui';
  let mascotMessage = 'Seus gastos da semana seguem sob controle.';

  if (!settings.onboarded || totalIncomeMonthCents === 0) {
    mood = 'calm';
    mascotTitle = 'Tudo pronto pra farejar';
    mascotMessage = 'Defina sua renda no Plano para ver quanto fica livre na semana.';
  } else if (remainingMonthCents < 0) {
    mood = 'sniffing';
    mascotTitle = 'Opa, faro ligado!';
    mascotMessage = `O mês passou ${formatMoneyBR(Math.abs(remainingMonthCents))} do planejado. Hora de segurar os gastos soltos.`;
  } else if (availableWeekCents < 0) {
    mood = 'sniffing';
    mascotTitle = 'Semana apertou um pouco';
    mascotMessage = `Você passou ${formatMoneyBR(Math.abs(availableWeekCents))} da cota desta semana, mas ainda tem ${formatMoneyBR(remainingMonthCents)} no mês.`;
  } else if (overWatched.length > 0) {
    mood = 'sniffing';
    const top = overWatched[0];
    mascotTitle = `Olho em ${top.label}`;
    mascotMessage = `Foram ${top.weekCount} ${top.weekCount === 1 ? 'ida' : 'idas'} em ${top.label} (${formatMoneyBR(top.weekSpentCents)} / ${formatMoneyBR(top.weekLimitCents)}).`;
  } else if (warnWatched.length > 0) {
    mood = 'sniffing';
    const top = warnWatched[0];
    mascotTitle = `${top.label} quase no limite`;
    mascotMessage = `Já foram ${formatMoneyBR(top.weekSpentCents)} de ${formatMoneyBR(top.weekLimitCents)} em ${top.label} esta semana.`;
  } else if (
    (weekBounds.dayIndex >= 4 && availableWeekCents > 0 && overWatched.length === 0 && warnWatched.length === 0)
    || (resistedCount > 0 && personalExpensesWeekCents === 0)
    || (enrichedGoals.some((g) => g.progressPct >= 100))
  ) {
    mood = 'happy';
    mascotTitle = 'Mandando muito bem!';
    mascotMessage = `Ainda tem ${formatMoneyBR(availableWeekCents)} livres até domingo.`;
  } else if (personalExpensesWeekCents === 0) {
    mood = 'calm';
    mascotTitle = 'Semana zerada';
    mascotMessage = `Você tem ${formatMoneyBR(availableWeekCents)} livres para esta semana. Toque no + quando gastar.`;
  } else {
    mood = 'calm';
    mascotTitle = 'No ritmo certo';
    mascotMessage = `Restam ${formatMoneyBR(availableWeekCents)} livres esta semana (${weekBounds.daysRemainingInWeek} ${weekBounds.daysRemainingInWeek === 1 ? 'dia' : 'dias'}).`;
  }

  return {
    version: VERSION,
    todayIso: refIso,
    monthKey: activeMonthKey,
    isCurrentMonth,
    week: weekBounds,
    totals: {
      monthlyIncomeCents: settings.monthlyIncomeCents || 0,
      extraIncomeMonthCents,
      totalIncomeMonthCents,
      fixedExpensesTotalCents,
      goalsContributionCents,
      variableBudgetMonthCents,
      personalExpensesMonthCents,
      personalExpensesWeekCents,
      remainingMonthCents,
      weekAllowanceCents,
      availableWeekCents,
      pendingReceivableCents,
    },
    watchedCategories,
    categoryBreakdownMonth,
    goals: enrichedGoals,
    wishlist: enrichedWishlist,
    mascot: {
      mood,
      title: mascotTitle,
      message: mascotMessage,
    },
  };
}

export function validateBackupPayload(payload) {
  if (!payload || typeof payload !== 'object') {
    return { ok: false, error: 'Arquivo de backup inválido.' };
  }
  if (!payload.data || typeof payload.data !== 'object') {
    return { ok: false, error: 'Estrutura de backup não reconhecida.' };
  }
  const { transactions, categories, settings } = payload.data;
  if (!Array.isArray(transactions)) {
    return { ok: false, error: 'Lista de lançamentos ausente no backup.' };
  }
  if (categories !== undefined && !Array.isArray(categories)) {
    return { ok: false, error: 'Lista de categorias inválida no backup.' };
  }
  if (settings !== undefined && (typeof settings !== 'object' || settings === null)) {
    return { ok: false, error: 'Configurações inválidas no backup.' };
  }
  return { ok: true };
}
