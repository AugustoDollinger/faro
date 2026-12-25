import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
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
} from './core.mjs';
import { extractMerchantKey, previewStatementImport } from './importer.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

const SESSION_COOKIE_NAME = 'faro_session';
const SESSION_TTL_SECONDS = 90 * 24 * 60 * 60; // 90 dias para não irritar no celular

async function loadEnvFile(filePath) {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq < 1) continue;
      const key = trimmed.slice(0, eq).trim();
      let val = trimmed.slice(eq + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (process.env[key] === undefined) process.env[key] = val;
    }
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
}

export async function createAppServer(options = {}) {
  const dataDir = path.resolve(options.dataDir || process.env.DATA_DIR || path.join(ROOT_DIR, 'data'));
  const isProduction = options.isProduction ?? (String(process.env.NODE_ENV || '').toLowerCase() === 'production');
  const appPin = String(options.appPin ?? process.env.APP_PIN ?? '').trim();
  const sessionSecret = String(
    options.sessionSecret ?? process.env.SESSION_SECRET ?? (appPin ? crypto.createHash('sha256').update(`faro:${appPin}`).digest('hex') : 'faro-local-dev-secret'),
  ).trim();

  if (isProduction) {
    if (appPin.length < 4) {
      throw new Error('Defina APP_PIN (mínimo 4 caracteres) nas variáveis de ambiente do Railway.');
    }
    if (sessionSecret.length < 16) {
      throw new Error('Defina SESSION_SECRET (mínimo 16 caracteres) nas variáveis de ambiente do Railway.');
    }
  }

  const authRequired = appPin.length > 0;
  await fs.mkdir(dataDir, { recursive: true });

  const STORE_FILE = path.join(dataDir, 'faro-store.json');
  const SNAPSHOTS_DIR = path.join(dataDir, 'snapshots');

  let writeQueue = Promise.resolve();
  const failedLogins = new Map();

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

  async function readStore() {
    try {
      const raw = await fs.readFile(STORE_FILE, 'utf8');
      return normalizeStore(JSON.parse(raw));
    } catch (err) {
      if (err.code === 'ENOENT') {
        const initial = defaultStore();
        await writeStoreAtomic(initial);
        return initial;
      }
      throw err;
    }
  }

  async function writeStoreAtomic(store) {
    const tmp = `${STORE_FILE}.${process.pid}.${Date.now()}.tmp`;
    const serialized = JSON.stringify(store, null, 2);
    await fs.writeFile(tmp, serialized, 'utf8');
    await fs.rename(tmp, STORE_FILE);
  }

  function mutateStore(mutator) {
    const next = writeQueue.then(async () => {
      const current = await readStore();
      const result = await mutator(current);
      await writeStoreAtomic(current);
      return { store: current, result };
    });
    writeQueue = next.catch(() => {});
    return next;
  }

  function securityHeaders(extra = {}) {
    return {
      'x-content-type-options': 'nosniff',
      'x-frame-options': 'DENY',
      'referrer-policy': 'no-referrer',
      ...(isProduction ? { 'strict-transport-security': 'max-age=31536000; includeSubDomains' } : {}),
      'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
      ...extra,
    };
  }

  function sendJson(res, status, payload, extraHeaders = {}) {
    const body = JSON.stringify(payload);
    res.writeHead(status, securityHeaders({
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'content-length': Buffer.byteLength(body),
      ...extraHeaders,
    }));
    res.end(body);
  }

  function sendError(res, status, message) {
    return sendJson(res, status, { ok: false, error: message });
  }

  function parseCookies(req) {
    const header = req.headers.cookie || '';
    const cookies = {};
    for (const part of header.split(';')) {
      const idx = part.indexOf('=');
      if (idx < 1) continue;
      cookies[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
    }
    return cookies;
  }

  function signToken(payload) {
    const data = Buffer.from(JSON.stringify(payload)).toString('base64url');
    const sig = crypto.createHmac('sha256', sessionSecret).update(data).digest('base64url');
    return `${data}.${sig}`;
  }

  function verifyToken(token) {
    if (!token || typeof token !== 'string' || !token.includes('.')) return false;
    const [data, sig] = token.split('.');
    const expected = crypto.createHmac('sha256', sessionSecret).update(data).digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
    try {
      const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8'));
      return Number(parsed.exp) > Date.now();
    } catch {
      return false;
    }
  }

  function isAuthenticated(req) {
    if (!authRequired) return true;
    const cookies = parseCookies(req);
    return verifyToken(cookies[SESSION_COOKIE_NAME]);
  }

  function safePinEqual(candidate) {
    const a = crypto.createHash('sha256').update(String(candidate || '')).digest();
    const b = crypto.createHash('sha256').update(appPin).digest();
    return crypto.timingSafeEqual(a, b);
  }

  async function readJsonBody(req, maxBytes = 4 * 1024 * 1024) {
    const chunks = [];
    let total = 0;
    for await (const chunk of req) {
      total += chunk.length;
      if (total > maxBytes) {
        const err = new Error('Arquivo ou requisição grande demais.');
        err.status = 413;
        throw err;
      }
      chunks.push(chunk);
    }
    const raw = Buffer.concat(chunks).toString('utf8').trim();
    if (!raw) return {};
    try {
      return JSON.parse(raw);
    } catch {
      const err = new Error('JSON inválido.');
      err.status = 400;
      throw err;
    }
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

  async function handleApi(req, res, url) {
    const { method } = req;
    const pathname = url.pathname;

    if (method === 'GET' && pathname === '/api/health') {
      return sendJson(res, 200, { ok: true, version: VERSION });
    }

    if (method === 'GET' && pathname === '/api/status') {
      return sendJson(res, 200, {
        ok: true,
        version: VERSION,
        authRequired,
        authenticated: isAuthenticated(req),
      });
    }

    if (method === 'POST' && pathname === '/api/login') {
      if (!authRequired) {
        return sendJson(res, 200, { ok: true, authenticated: true });
      }
      const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'local').split(',')[0].trim();
      const attempt = failedLogins.get(ip) || { count: 0, blockedUntil: 0 };
      if (attempt.blockedUntil > Date.now()) {
        return sendError(res, 429, 'Muitas tentativas. Aguarde um minuto e tente novamente.');
      }
      const body = await readJsonBody(req);
      if (!safePinEqual(body?.pin)) {
        attempt.count += 1;
        if (attempt.count >= 5) {
          attempt.blockedUntil = Date.now() + 60_000;
          attempt.count = 0;
        }
        failedLogins.set(ip, attempt);
        return sendError(res, 401, 'PIN incorreto.');
      }
      failedLogins.delete(ip);
      const token = signToken({ exp: Date.now() + SESSION_TTL_SECONDS * 1000 });
      const cookieParts = [
        `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
        'Path=/',
        'HttpOnly',
        'SameSite=Lax',
        `Max-Age=${SESSION_TTL_SECONDS}`,
        ...(isProduction ? ['Secure'] : []),
      ];
      return sendJson(res, 200, { ok: true, authenticated: true }, { 'set-cookie': cookieParts.join('; ') });
    }

    if (method === 'POST' && pathname === '/api/logout') {
      return sendJson(
        res,
        200,
        { ok: true },
        { 'set-cookie': `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0` },
      );
    }

    // All routes below require authentication (when APP_PIN is configured)
    if (!isAuthenticated(req)) {
      return sendError(res, 401, 'Sessão expirada. Digite seu PIN para entrar.');
    }

    // GET /api/state
    if (method === 'GET' && pathname === '/api/state') {
      const store = await readStore();
      const month = url.searchParams.get('month');
      return sendJson(res, 200, buildStateResponse(store, month));
    }

    // POST /api/onboarding
    if (method === 'POST' && pathname === '/api/onboarding') {
      const body = await readJsonBody(req);
      const { store } = await mutateStore((s) => {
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
      });
      return sendJson(res, 200, buildStateResponse(store));
    }

    // PATCH /api/settings
    if (method === 'PATCH' && pathname === '/api/settings') {
      const body = await readJsonBody(req);
      const { store } = await mutateStore((s) => {
        s.settings = normalizeSettings({ ...s.settings, ...body });
      });
      return sendJson(res, 200, buildStateResponse(store));
    }

    // POST /api/transactions
    if (method === 'POST' && pathname === '/api/transactions') {
      const body = await readJsonBody(req);
      const { store, result } = await mutateStore((s) => {
        const validCatIds = new Set(s.categories.map((c) => c.id));
        let payload = { ...body };
        if (typeof body.quickText === 'string' && body.quickText.trim()) {
          const parsed = parseQuickInput(body.quickText, s.categories);
          if (!parsed) {
            const err = new Error('Digite um valor para registrar (ex.: 15 mercado).');
            err.status = 400;
            throw err;
          }
          payload = {
            ...payload,
            amountCents: payload.amountCents || parsed.amountCents,
            description: payload.description || parsed.description,
            categoryId: payload.categoryId || parsed.categoryId || 'other',
          };
        }
        const tx = normalizeTransaction(payload, validCatIds);
        if (tx.amountCents <= 0) {
          const err = new Error('Informe um valor maior que zero.');
          err.status = 400;
          throw err;
        }
        s.transactions.unshift(tx);
        return tx;
      });
      return sendJson(res, 201, { ...buildStateResponse(store, body.activeMonth), transaction: result });
    }

    // PATCH /api/transactions/:id
    const txMatch = pathname.match(/^\/api\/transactions\/([^/]+)$/);
    if (txMatch && method === 'PATCH') {
      const id = decodeURIComponent(txMatch[1]);
      const body = await readJsonBody(req);
      const { store, result } = await mutateStore((s) => {
        const idx = s.transactions.findIndex((t) => t.id === id);
        if (idx === -1) {
          const err = new Error('Lançamento não encontrado.');
          err.status = 404;
          throw err;
        }
        const validCatIds = new Set(s.categories.map((c) => c.id));
        const updated = normalizeTransaction(
          { ...s.transactions[idx], ...body, id, updatedAt: new Date().toISOString() },
          validCatIds,
        );
        if (updated.amountCents <= 0) {
          const err = new Error('Informe um valor maior que zero.');
          err.status = 400;
          throw err;
        }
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
        return updated;
      });
      return sendJson(res, 200, { ...buildStateResponse(store, body.activeMonth), transaction: result });
    }

    // DELETE /api/transactions/:id
    if (txMatch && method === 'DELETE') {
      const id = decodeURIComponent(txMatch[1]);
      const activeMonth = url.searchParams.get('month');
      const { store, result } = await mutateStore((s) => {
        const idx = s.transactions.findIndex((t) => t.id === id);
        if (idx === -1) {
          const err = new Error('Lançamento não encontrado.');
          err.status = 404;
          throw err;
        }
        const [removed] = s.transactions.splice(idx, 1);
        return removed;
      });
      return sendJson(res, 200, { ...buildStateResponse(store, activeMonth), deleted: result });
    }

    // PUT /api/categories (bulk update watch/limits/order)
    if (method === 'PUT' && pathname === '/api/categories') {
      const body = await readJsonBody(req);
      const { store } = await mutateStore((s) => {
        if (!Array.isArray(body.categories)) {
          const err = new Error('Lista de categorias inválida.');
          err.status = 400;
          throw err;
        }
        s.categories = normalizeCategories(body.categories);
      });
      return sendJson(res, 200, buildStateResponse(store));
    }

    // POST /api/categories
    if (method === 'POST' && pathname === '/api/categories') {
      const body = await readJsonBody(req);
      const { store } = await mutateStore((s) => {
        const label = String(body.label || '').trim();
        if (!label) {
          const err = new Error('Informe um nome para a categoria.');
          err.status = 400;
          throw err;
        }
        const slug = label
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '_')
          .replace(/^_|_$/g, '')
          .slice(0, 24) || makeId('cat');
        const id = s.categories.some((c) => c.id === slug) ? `${slug}_${Date.now().toString(36).slice(-3)}` : slug;
        s.categories = normalizeCategories([
          ...s.categories,
          { ...body, id, label, order: s.categories.length },
        ]);
      });
      return sendJson(res, 201, buildStateResponse(store));
    }

    // DELETE /api/categories/:id
    const catMatch = pathname.match(/^\/api\/categories\/([^/]+)$/);
    if (catMatch && method === 'DELETE') {
      const id = decodeURIComponent(catMatch[1]);
      if (id === 'other') return sendError(res, 400, 'A categoria Outros não pode ser removida.');
      const { store } = await mutateStore((s) => {
        s.categories = s.categories.filter((c) => c.id !== id);
        s.transactions = s.transactions.map((t) => (t.categoryId === id ? { ...t, categoryId: 'other' } : t));
        s.rules = s.rules.filter((r) => r.categoryId !== id);
      });
      return sendJson(res, 200, buildStateResponse(store));
    }

    // Fixed expenses CRUD
    if (method === 'POST' && pathname === '/api/fixed') {
      const body = await readJsonBody(req);
      const { store } = await mutateStore((s) => {
        const item = normalizeFixedExpense(body);
        if (!item.name || item.amountCents <= 0) {
          const err = new Error('Informe nome e valor da conta fixa.');
          err.status = 400;
          throw err;
        }
        s.fixedExpenses.push(item);
      });
      return sendJson(res, 201, buildStateResponse(store));
    }

    const fixMatch = pathname.match(/^\/api\/fixed\/([^/]+)$/);
    if (fixMatch && method === 'PATCH') {
      const id = decodeURIComponent(fixMatch[1]);
      const body = await readJsonBody(req);
      const { store } = await mutateStore((s) => {
        const idx = s.fixedExpenses.findIndex((f) => f.id === id);
        if (idx === -1) {
          const err = new Error('Conta fixa não encontrada.');
          err.status = 404;
          throw err;
        }
        s.fixedExpenses[idx] = normalizeFixedExpense({ ...s.fixedExpenses[idx], ...body, id });
      });
      return sendJson(res, 200, buildStateResponse(store));
    }

    if (fixMatch && method === 'DELETE') {
      const id = decodeURIComponent(fixMatch[1]);
      const { store } = await mutateStore((s) => {
        s.fixedExpenses = s.fixedExpenses.filter((f) => f.id !== id);
      });
      return sendJson(res, 200, buildStateResponse(store));
    }

    // Goals CRUD
    if (method === 'POST' && pathname === '/api/goals') {
      const body = await readJsonBody(req);
      const { store } = await mutateStore((s) => {
        const goal = normalizeGoal(body);
        if (!goal.name || goal.targetCents <= 0) {
          const err = new Error('Informe nome e valor-alvo da meta.');
          err.status = 400;
          throw err;
        }
        s.goals.push(goal);
      });
      return sendJson(res, 201, buildStateResponse(store));
    }

    const goalMatch = pathname.match(/^\/api\/goals\/([^/]+)$/);
    if (goalMatch && method === 'PATCH') {
      const id = decodeURIComponent(goalMatch[1]);
      const body = await readJsonBody(req);
      const { store } = await mutateStore((s) => {
        const idx = s.goals.findIndex((g) => g.id === id);
        if (idx === -1) {
          const err = new Error('Meta não encontrada.');
          err.status = 404;
          throw err;
        }
        const current = s.goals[idx];
        const nextSaved = Number.isInteger(body.addSavedCents)
          ? Math.max(0, current.savedCents + body.addSavedCents)
          : (body.savedCents ?? current.savedCents);
        s.goals[idx] = normalizeGoal({
          ...current,
          ...body,
          savedCents: nextSaved,
          id,
          updatedAt: new Date().toISOString(),
        });
      });
      return sendJson(res, 200, buildStateResponse(store));
    }

    if (goalMatch && method === 'DELETE') {
      const id = decodeURIComponent(goalMatch[1]);
      const { store } = await mutateStore((s) => {
        s.goals = s.goals.filter((g) => g.id !== id);
      });
      return sendJson(res, 200, buildStateResponse(store));
    }

    // Wishlist CRUD
    if (method === 'POST' && pathname === '/api/wishlist') {
      const body = await readJsonBody(req);
      const { store } = await mutateStore((s) => {
        const item = normalizeWishlistItem(body);
        if (!item.name) {
          const err = new Error('Informe o nome do item.');
          err.status = 400;
          throw err;
        }
        s.wishlist.unshift(item);
      });
      return sendJson(res, 201, buildStateResponse(store));
    }

    const wishMatch = pathname.match(/^\/api\/wishlist\/([^/]+)$/);
    if (wishMatch && method === 'PATCH') {
      const id = decodeURIComponent(wishMatch[1]);
      const body = await readJsonBody(req);
      const { store } = await mutateStore((s) => {
        const idx = s.wishlist.findIndex((w) => w.id === id);
        if (idx === -1) {
          const err = new Error('Item não encontrado.');
          err.status = 404;
          throw err;
        }
        s.wishlist[idx] = normalizeWishlistItem({
          ...s.wishlist[idx],
          ...body,
          id,
          updatedAt: new Date().toISOString(),
        });
      });
      return sendJson(res, 200, buildStateResponse(store));
    }

    if (wishMatch && method === 'DELETE') {
      const id = decodeURIComponent(wishMatch[1]);
      const { store } = await mutateStore((s) => {
        s.wishlist = s.wishlist.filter((w) => w.id !== id);
      });
      return sendJson(res, 200, buildStateResponse(store));
    }

    // Learned rules delete
    const ruleMatch = pathname.match(/^\/api\/rules\/([^/]+)$/);
    if (ruleMatch && method === 'DELETE') {
      const id = decodeURIComponent(ruleMatch[1]);
      const { store } = await mutateStore((s) => {
        s.rules = s.rules.filter((r) => r.id !== id);
      });
      return sendJson(res, 200, buildStateResponse(store));
    }

    // Statement Import Preview (CSV / OFX)
    if (method === 'POST' && pathname === '/api/import/preview') {
      const body = await readJsonBody(req);
      const store = await readStore();
      const preview = previewStatementImport({
        content: body.content,
        fileName: body.fileName || '',
        existingTransactions: store.transactions,
        userRules: store.rules,
        categories: store.categories,
        settings: store.settings,
      });
      if (!preview.ok) return sendError(res, 400, preview.error);
      return sendJson(res, 200, preview);
    }

    // Statement Import Commit
    if (method === 'POST' && pathname === '/api/import/commit') {
      const body = await readJsonBody(req);
      if (!Array.isArray(body.items) || body.items.length === 0) {
        return sendError(res, 400, 'Nenhum lançamento selecionado para importar.');
      }
      const { store, result } = await mutateStore((s) => {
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
        return { importedCount, skippedCount };
      });

      return sendJson(res, 200, { ...buildStateResponse(store), ...result });
    }

    // Backup Export
    if (method === 'GET' && pathname === '/api/backup') {
      const store = await readStore();
      const payload = {
        app: 'faro',
        version: VERSION,
        schemaVersion: SCHEMA_VERSION,
        exportedAt: new Date().toISOString(),
        data: store,
      };
      const fileName = `faro-backup-${todayIso()}.json`;
      return sendJson(res, 200, payload, {
        'content-disposition': `attachment; filename="${fileName}"`,
      });
    }

    // Backup Restore
    if (method === 'POST' && pathname === '/api/backup/restore') {
      const body = await readJsonBody(req);
      const validation = validateBackupPayload(body);
      if (!validation.ok) return sendError(res, 400, validation.error);

      const { store } = await mutateStore(async (current) => {
        await fs.mkdir(SNAPSHOTS_DIR, { recursive: true });
        const snapPath = path.join(SNAPSHOTS_DIR, `pre-restore-${Date.now()}.json`);
        await fs.writeFile(snapPath, JSON.stringify(current, null, 2), 'utf8');
        const restored = normalizeStore(body.data);
        Object.assign(current, restored);
      });
      return sendJson(res, 200, buildStateResponse(store));
    }

    return sendError(res, 404, 'Rota não encontrada.');
  }

  async function serveStatic(req, res, url) {
    let relPath = decodeURIComponent(url.pathname);
    if (relPath === '/') relPath = '/index.html';
    const fullPath = path.resolve(PUBLIC_DIR, `.${relPath}`);
    if (!fullPath.startsWith(PUBLIC_DIR)) {
      res.writeHead(403);
      return res.end('Forbidden');
    }
    try {
      const stat = await fs.stat(fullPath);
      if (!stat.isFile()) throw new Error('Not a file');
      const data = await fs.readFile(fullPath);
      const ext = path.extname(fullPath).toLowerCase();
      const cacheControl = ['.png', '.jpg', '.jpeg', '.svg', '.ico'].includes(ext)
        ? 'public, max-age=604800'
        : 'no-cache';
      res.writeHead(200, securityHeaders({
        'content-type': MIME_TYPES[ext] || 'application/octet-stream',
        'cache-control': cacheControl,
        'content-length': data.length,
      }));
      res.end(data);
    } catch {
      res.writeHead(404, securityHeaders({ 'content-type': 'text/plain; charset=utf-8' }));
      res.end('Not found');
    }
  }

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      if (url.pathname.startsWith('/api/')) {
        await handleApi(req, res, url);
      } else {
        await serveStatic(req, res, url);
      }
    } catch (err) {
      const status = Number(err.status) || 500;
      const message = status >= 500 ? 'Erro interno no servidor.' : err.message;
      if (status >= 500) console.error('[Faro server error]', err);
      if (!res.headersSent) sendError(res, status, message);
    }
  });

  return server;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  await loadEnvFile(path.join(ROOT_DIR, '.env'));
  const port = Number(process.env.PORT || 3000);
  const host = process.env.HOST || '0.0.0.0';
  const server = await createAppServer();
  server.listen(port, host, () => {
    console.log(`Faro v${VERSION} rodando em http://localhost:${port}`);
  });
}
