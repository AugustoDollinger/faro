import {
  DEFAULT_CATEGORIES,
  DEFAULT_SETTINGS,
  SCHEMA_VERSION,
  VERSION,
  buildSummary,
  makeId,
  normalizeCategories,
  normalizeFixedExpense,
  normalizeGoal,
  normalizeRule,
  normalizeSettings,
  normalizeTransaction,
  normalizeWishlistItem,
  parseQuickInput,
  todayIso,
  validateBackupPayload,
} from './lib/core.mjs';
import { extractMerchantKey, previewStatementImport } from './lib/importer.mjs';

const STORAGE_KEY = 'faro_store_v1';

function defaultStore() {
  return {
    schemaVersion: SCHEMA_VERSION,
    settings: normalizeSettings(DEFAULT_SETTINGS),
    categories: normalizeCategories(DEFAULT_CATEGORIES),
    transactions: [],
    fixedExpenses: [],
    goals: [],
    wishlist: [],
    rules: [],
  };
}

function normalizeStore(raw = {}) {
  const categories = normalizeCategories(raw.categories);
  const validCatIds = new Set(categories.map((c) => c.id));
  return {
    schemaVersion: SCHEMA_VERSION,
    settings: normalizeSettings(raw.settings),
    categories,
    transactions: Array.isArray(raw.transactions)
      ? raw.transactions.map((t) => normalizeTransaction(t, validCatIds))
      : [],
    fixedExpenses: Array.isArray(raw.fixedExpenses)
      ? raw.fixedExpenses.map((f) => normalizeFixedExpense(f))
      : [],
    goals: Array.isArray(raw.goals)
      ? raw.goals.map((g) => normalizeGoal(g))
      : [],
    wishlist: Array.isArray(raw.wishlist)
      ? raw.wishlist.map((w) => normalizeWishlistItem(w))
      : [],
    rules: Array.isArray(raw.rules)
      ? raw.rules.map((r) => normalizeRule(r, validCatIds)).filter(Boolean)
      : [],
  };
}

function readStore() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const initial = defaultStore();
      writeStore(initial);
      return initial;
    }
    return normalizeStore(JSON.parse(raw));
  } catch {
    return defaultStore();
  }
}

function writeStore(store) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
}

function buildStateResponse(store, requestedMonth = null) {
  const refDate = todayIso();
  const currentMonth = refDate.slice(0, 7);
  const monthSet = new Set([currentMonth]);
  for (const tx of store.transactions) {
    if (tx.date && tx.date.length >= 7) monthSet.add(tx.date.slice(0, 7));
  }
  const availableMonths = [...monthSet].sort((a, b) => b.localeCompare(a));
  const activeMonth = requestedMonth && /^\d{4}-\d{2}$/.test(requestedMonth) ? requestedMonth : currentMonth;

  const sortedTx = [...store.transactions].sort((a, b) =>
    b.date.localeCompare(a.date) || String(b.createdAt).localeCompare(String(a.createdAt)),
  );

  const summary = buildSummary({
    transactions: sortedTx,
    settings: store.settings,
    categories: store.categories,
    fixedExpenses: store.fixedExpenses,
    goals: store.goals,
    wishlist: store.wishlist,
    referenceDate: refDate,
    monthKey: activeMonth,
  });

  return {
    ok: true,
    version: VERSION,
    offlineMode: true,
    settings: store.settings,
    categories: store.categories,
    transactions: sortedTx,
    fixedExpenses: store.fixedExpenses,
    goals: store.goals,
    wishlist: store.wishlist,
    rules: store.rules,
    availableMonths,
    summary,
  };
}

function makeError(message, status = 400) {
  const err = new Error(message);
  err.status = status;
  return err;
}

export function exportLocalBackupPayload() {
  return {
    app: 'faro',
    version: VERSION,
    schemaVersion: SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    data: readStore(),
  };
}

export async function localApi(pathWithQuery, options = {}) {
  const method = String(options.method || 'GET').toUpperCase();
  const url = new URL(pathWithQuery, 'https://faro.local');
  const pathname = url.pathname;
  const body = options.body ? JSON.parse(options.body) : {};

  if (method === 'GET' && pathname === '/api/status') {
    return { ok: true, version: VERSION, authRequired: false, authenticated: true, offlineMode: true };
  }

  if (method === 'GET' && pathname === '/api/state') {
    return buildStateResponse(readStore(), url.searchParams.get('month'));
  }

  if (method === 'POST' && pathname === '/api/onboarding') {
    const s = readStore();
    s.settings = normalizeSettings({
      ...s.settings,
      onboarded: true,
      monthlyIncomeCents: body.monthlyIncomeCents ?? s.settings.monthlyIncomeCents,
      monthlyIncome: body.monthlyIncome,
    });
    if (Array.isArray(body.fixedExpenses)) {
      s.fixedExpenses = body.fixedExpenses
        .filter((f) => f && String(f.name || '').trim() && (Number(f.amountCents) > 0 || Number(f.amount) > 0))
        .map((f) => normalizeFixedExpense(f));
    }
    if (Array.isArray(body.watchedLimits)) {
      const limitById = new Map(body.watchedLimits.map((w) => [String(w.id), w]));
      s.categories = s.categories.map((cat) => {
        const incoming = limitById.get(cat.id);
        if (!incoming) return cat;
        return {
          ...cat,
          watch: Boolean(incoming.watch),
          weeklyLimitCents: Number.isInteger(incoming.weeklyLimitCents)
            ? Math.max(0, incoming.weeklyLimitCents)
            : cat.weeklyLimitCents,
        };
      });
    }
    if (body.monthlySavingsGoalCents > 0) {
      const existsReserve = s.goals.some((g) => g.name.toLowerCase() === 'reserva');
      if (!existsReserve) {
        s.goals.push(normalizeGoal({
          name: 'Reserva',
          targetCents: body.monthlySavingsGoalCents * 12,
          savedCents: 0,
          monthlyContributionCents: body.monthlySavingsGoalCents,
        }));
      }
    }
    writeStore(s);
    return buildStateResponse(s);
  }

  if (method === 'PATCH' && pathname === '/api/settings') {
    const s = readStore();
    s.settings = normalizeSettings({ ...s.settings, ...body });
    writeStore(s);
    return buildStateResponse(s);
  }

  if (method === 'POST' && pathname === '/api/transactions') {
    const s = readStore();
    const validCatIds = new Set(s.categories.map((c) => c.id));
    let payload = { ...body };
    if (typeof body.quickText === 'string' && body.quickText.trim()) {
      const parsed = parseQuickInput(body.quickText, s.categories);
      if (!parsed) throw makeError('Digite um valor para registrar (ex.: 15 mercado).', 400);
      payload = {
        ...payload,
        amountCents: payload.amountCents || parsed.amountCents,
        description: payload.description || parsed.description,
        categoryId: payload.categoryId || parsed.categoryId || 'other',
      };
    }
    const tx = normalizeTransaction(payload, validCatIds);
    if (tx.amountCents <= 0) throw makeError('Informe um valor maior que zero.', 400);
    s.transactions.unshift(tx);
    writeStore(s);
    return { ...buildStateResponse(s, body.activeMonth), transaction: tx };
  }

  const txMatch = pathname.match(/^\/api\/transactions\/([^/]+)$/);
  if (txMatch && method === 'PATCH') {
    const id = decodeURIComponent(txMatch[1]);
    const s = readStore();
    const idx = s.transactions.findIndex((t) => t.id === id);
    if (idx === -1) throw makeError('Lançamento não encontrado.', 404);
    const validCatIds = new Set(s.categories.map((c) => c.id));
    const updated = normalizeTransaction(
      { ...s.transactions[idx], ...body, id, updatedAt: new Date().toISOString() },
      validCatIds,
    );
    if (updated.amountCents <= 0) throw makeError('Informe um valor maior que zero.', 400);
    s.transactions[idx] = updated;
    if (body.learnRule && updated.type === 'expense' && updated.description) {
      const pattern = extractMerchantKey(updated.description);
      if (pattern.length >= 3) {
        const existingIdx = s.rules.findIndex((r) => r.pattern === pattern);
        const rule = normalizeRule({ pattern, categoryId: updated.categoryId }, validCatIds);
        if (rule) {
          if (existingIdx >= 0) s.rules[existingIdx] = rule;
          else s.rules.unshift(rule);
        }
      }
    }
    writeStore(s);
    return { ...buildStateResponse(s, body.activeMonth), transaction: updated };
  }

  if (txMatch && method === 'DELETE') {
    const id = decodeURIComponent(txMatch[1]);
    const s = readStore();
    const idx = s.transactions.findIndex((t) => t.id === id);
    if (idx === -1) throw makeError('Lançamento não encontrado.', 404);
    const [removed] = s.transactions.splice(idx, 1);
    writeStore(s);
    return { ...buildStateResponse(s, url.searchParams.get('month')), deleted: removed };
  }

  if (method === 'PUT' && pathname === '/api/categories') {
    const s = readStore();
    if (!Array.isArray(body.categories)) throw makeError('Lista de categorias inválida.', 400);
    s.categories = normalizeCategories(body.categories);
    writeStore(s);
    return buildStateResponse(s);
  }

  if (method === 'POST' && pathname === '/api/categories') {
    const s = readStore();
    const label = String(body.label || '').trim();
    if (!label) throw makeError('Informe um nome para a categoria.', 400);
    const slug = label
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '')
      .slice(0, 24) || makeId('cat');
    const id = s.categories.some((c) => c.id === slug) ? `${slug}_${Date.now().toString(36).slice(-3)}` : slug;
    s.categories = normalizeCategories([...s.categories, { ...body, id, label, order: s.categories.length }]);
    writeStore(s);
    return buildStateResponse(s);
  }

  const catMatch = pathname.match(/^\/api\/categories\/([^/]+)$/);
  if (catMatch && method === 'DELETE') {
    const id = decodeURIComponent(catMatch[1]);
    if (id === 'other') throw makeError('A categoria Outros não pode ser removida.', 400);
    const s = readStore();
    s.categories = s.categories.filter((c) => c.id !== id);
    s.transactions = s.transactions.map((t) => (t.categoryId === id ? { ...t, categoryId: 'other' } : t));
    s.rules = s.rules.filter((r) => r.categoryId !== id);
    writeStore(s);
    return buildStateResponse(s);
  }

  if (method === 'POST' && pathname === '/api/fixed') {
    const s = readStore();
    const item = normalizeFixedExpense(body);
    if (!item.name || item.amountCents <= 0) throw makeError('Informe nome e valor da conta fixa.', 400);
    s.fixedExpenses.push(item);
    writeStore(s);
    return buildStateResponse(s);
  }

  const fixMatch = pathname.match(/^\/api\/fixed\/([^/]+)$/);
  if (fixMatch && method === 'PATCH') {
    const id = decodeURIComponent(fixMatch[1]);
    const s = readStore();
    const idx = s.fixedExpenses.findIndex((f) => f.id === id);
    if (idx === -1) throw makeError('Conta fixa não encontrada.', 404);
    s.fixedExpenses[idx] = normalizeFixedExpense({ ...s.fixedExpenses[idx], ...body, id });
    writeStore(s);
    return buildStateResponse(s);
  }

  if (fixMatch && method === 'DELETE') {
    const id = decodeURIComponent(fixMatch[1]);
    const s = readStore();
    s.fixedExpenses = s.fixedExpenses.filter((f) => f.id !== id);
    writeStore(s);
    return buildStateResponse(s);
  }

  if (method === 'POST' && pathname === '/api/goals') {
    const s = readStore();
    const goal = normalizeGoal(body);
    if (!goal.name || goal.targetCents <= 0) throw makeError('Informe nome e valor-alvo da meta.', 400);
    s.goals.push(goal);
    writeStore(s);
    return buildStateResponse(s);
  }

  const goalMatch = pathname.match(/^\/api\/goals\/([^/]+)$/);
  if (goalMatch && method === 'PATCH') {
    const id = decodeURIComponent(goalMatch[1]);
    const s = readStore();
    const idx = s.goals.findIndex((g) => g.id === id);
    if (idx === -1) throw makeError('Meta não encontrada.', 404);
    const current = s.goals[idx];
    const nextSaved = Number.isInteger(body.addSavedCents)
      ? Math.max(0, current.savedCents + body.addSavedCents)
      : (body.savedCents ?? current.savedCents);
    s.goals[idx] = normalizeGoal({ ...current, ...body, savedCents: nextSaved, id, updatedAt: new Date().toISOString() });
    writeStore(s);
    return buildStateResponse(s);
  }

  if (goalMatch && method === 'DELETE') {
    const id = decodeURIComponent(goalMatch[1]);
    const s = readStore();
    s.goals = s.goals.filter((g) => g.id !== id);
    writeStore(s);
    return buildStateResponse(s);
  }

  if (method === 'POST' && pathname === '/api/wishlist') {
    const s = readStore();
    const item = normalizeWishlistItem(body);
    if (!item.name) throw makeError('Informe o nome do item.', 400);
    s.wishlist.unshift(item);
    writeStore(s);
    return buildStateResponse(s);
  }

  const wishMatch = pathname.match(/^\/api\/wishlist\/([^/]+)$/);
  if (wishMatch && method === 'PATCH') {
    const id = decodeURIComponent(wishMatch[1]);
    const s = readStore();
    const idx = s.wishlist.findIndex((w) => w.id === id);
    if (idx === -1) throw makeError('Item não encontrado.', 404);
    s.wishlist[idx] = normalizeWishlistItem({ ...s.wishlist[idx], ...body, id, updatedAt: new Date().toISOString() });
    writeStore(s);
    return buildStateResponse(s);
  }

  if (wishMatch && method === 'DELETE') {
    const id = decodeURIComponent(wishMatch[1]);
    const s = readStore();
    s.wishlist = s.wishlist.filter((w) => w.id !== id);
    writeStore(s);
    return buildStateResponse(s);
  }

  const ruleMatch = pathname.match(/^\/api\/rules\/([^/]+)$/);
  if (ruleMatch && method === 'DELETE') {
    const id = decodeURIComponent(ruleMatch[1]);
    const s = readStore();
    s.rules = s.rules.filter((r) => r.id !== id);
    writeStore(s);
    return buildStateResponse(s);
  }

  if (method === 'POST' && pathname === '/api/import/preview') {
    const s = readStore();
    const preview = previewStatementImport({
      content: body.content,
      fileName: body.fileName || '',
      existingTransactions: s.transactions,
      userRules: s.rules,
      categories: s.categories,
      settings: s.settings,
    });
    if (!preview.ok) throw makeError(preview.error, 400);
    return preview;
  }

  if (method === 'POST' && pathname === '/api/import/commit') {
    if (!Array.isArray(body.items) || body.items.length === 0) {
      throw makeError('Nenhum lançamento selecionado para importar.', 400);
    }
    const s = readStore();
    const validCatIds = new Set(s.categories.map((c) => c.id));
    const existingExt = new Set(s.transactions.filter((t) => t.externalId).map((t) => t.externalId));
    let importedCount = 0;
    let skippedCount = 0;

    for (const rawItem of body.items) {
      if (rawItem.externalId && existingExt.has(rawItem.externalId)) {
        skippedCount += 1;
        continue;
      }
      const tx = normalizeTransaction({
        date: rawItem.date,
        type: rawItem.type,
        amountCents: rawItem.amountCents,
        categoryId: rawItem.categoryId,
        description: rawItem.description,
        source: 'import',
        externalId: rawItem.externalId || null,
      }, validCatIds);
      if (tx.amountCents <= 0) {
        skippedCount += 1;
        continue;
      }
      s.transactions.unshift(tx);
      if (tx.externalId) existingExt.add(tx.externalId);
      importedCount += 1;

      if (rawItem.learnRule && tx.type === 'expense' && tx.description) {
        const pattern = extractMerchantKey(tx.description);
        if (pattern.length >= 3) {
          const rule = normalizeRule({ pattern, categoryId: tx.categoryId }, validCatIds);
          if (rule) {
            const idx = s.rules.findIndex((r) => r.pattern === pattern);
            if (idx >= 0) s.rules[idx] = rule;
            else s.rules.unshift(rule);
          }
        }
      }
    }
    writeStore(s);
    return { ...buildStateResponse(s), importedCount, skippedCount };
  }

  if (method === 'GET' && pathname === '/api/backup') {
    return exportLocalBackupPayload();
  }

  if (method === 'POST' && pathname === '/api/backup/restore') {
    const validation = validateBackupPayload(body);
    if (!validation.ok) throw makeError(validation.error, 400);
    const restored = normalizeStore(body.data);
    writeStore(restored);
    return buildStateResponse(restored);
  }

  throw makeError('Ação não disponível no modo offline.', 404);
}
