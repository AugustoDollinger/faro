import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createAppServer } from '../src/server.mjs';

async function startTestServer(opts = {}) {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'faro-test-'));
  const server = await createAppServer({ dataDir, isProduction: false, ...opts });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  let cookie = '';

  async function request(urlPath, { method = 'GET', body } = {}) {
    const res = await fetch(`${baseUrl}${urlPath}`, {
      method,
      headers: {
        ...(body ? { 'content-type': 'application/json' } : {}),
        ...(cookie ? { cookie } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const setCookie = res.headers.get('set-cookie');
    if (setCookie) cookie = setCookie.split(';')[0];
    const json = await res.json().catch(() => ({}));
    return { status: res.status, data: json };
  }

  async function close() {
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(dataDir, { recursive: true, force: true });
  }

  return { request, close, dataDir, baseUrl };
}

test('autenticação por PIN protege API e mantém sessão', async () => {
  const env = await startTestServer({ appPin: '123456', sessionSecret: 'test-secret-key-123456' });
  try {
    const unauth = await env.request('/api/state');
    assert.equal(unauth.status, 401);

    const badLogin = await env.request('/api/login', { method: 'POST', body: { pin: '000000' } });
    assert.equal(badLogin.status, 401);

    const okLogin = await env.request('/api/login', { method: 'POST', body: { pin: '123456' } });
    assert.equal(okLogin.status, 200);

    const stateRes = await env.request('/api/state');
    assert.equal(stateRes.status, 200);
    assert.equal(stateRes.data.settings.onboarded, false);
  } finally {
    await env.close();
  }
});

test('fluxo completo: onboarding, gasto rápido, edição, importação CSV com aprendizado e backup/restauração', async () => {
  const env = await startTestServer({ appPin: '' });
  try {
    // 1. Onboarding
    const ob = await env.request('/api/onboarding', {
      method: 'POST',
      body: {
        monthlyIncomeCents: 400000,
        monthlySavingsGoalCents: 50000,
        fixedExpenses: [{ name: 'Casa', amountCents: 100000 }],
        watchedLimits: [{ id: 'market', watch: true, weeklyLimitCents: 6000 }],
      },
    });
    assert.equal(ob.status, 200);
    assert.equal(ob.data.settings.onboarded, true);
    assert.equal(ob.data.totals ?? ob.data.summary.totals.variableBudgetMonthCents, 250000);

    // 2. Criar gasto rápido
    const created = await env.request('/api/transactions', {
      method: 'POST',
      body: {
        type: 'expense',
        amountCents: 1850,
        categoryId: 'market',
        description: 'Mercadinho',
      },
    });
    assert.equal(created.status, 201);
    assert.equal(created.data.summary.totals.personalExpensesMonthCents, 1850);
    const txId = created.data.transaction.id;

    // 3. Editar com parte dividida (R$ 8,50 de outra pessoa → meu gasto = R$ 10,00)
    const edited = await env.request(`/api/transactions/${txId}`, {
      method: 'PATCH',
      body: { sharedCents: 850, sharedReceived: false },
    });
    assert.equal(edited.status, 200);
    assert.equal(edited.data.summary.totals.personalExpensesMonthCents, 1000);
    assert.equal(edited.data.summary.totals.pendingReceivableCents, 850);

    // 4. Preview e commit de importação CSV com aprendizado de regra
    const csv = 'date,title,amount\n2026-12-20,LOJA ESQUINA TESTE,27.00';
    const preview = await env.request('/api/import/preview', {
      method: 'POST',
      body: { content: csv, fileName: 'fatura.csv' },
    });
    assert.equal(preview.status, 200);
    assert.equal(preview.data.items.length, 1);

    const item = preview.data.items[0];
    const commit = await env.request('/api/import/commit', {
      method: 'POST',
      body: {
        items: [{ ...item, categoryId: 'market', learnRule: true }],
      },
    });
    assert.equal(commit.status, 200);
    assert.equal(commit.data.importedCount, 1);
    assert.equal(commit.data.rules.length, 1);
    assert.equal(commit.data.rules[0].categoryId, 'market');

    // 5. Exportar backup, apagar gasto e restaurar backup
    const backup = await env.request('/api/backup');
    assert.equal(backup.status, 200);
    assert.equal(backup.data.app, 'faro');

    await env.request(`/api/transactions/${txId}`, { method: 'DELETE' });
    const afterDelete = await env.request('/api/state');
    assert.equal(afterDelete.data.transactions.length, 1);

    const restored = await env.request('/api/backup/restore', {
      method: 'POST',
      body: backup.data,
    });
    assert.equal(restored.status, 200);
    assert.equal(restored.data.transactions.length, 2);

    // 6. Editar meta e adicionar/retirar valor livre
    const goalId = restored.data.goals[0].id;
    const goalAdded = await env.request(`/api/goals/${goalId}`, {
      method: 'PATCH',
      body: { addSavedCents: 1250 },
    });
    assert.equal(goalAdded.status, 200);
    assert.equal(goalAdded.data.goals[0].savedCents, 1250);

    const goalSub = await env.request(`/api/goals/${goalId}`, {
      method: 'PATCH',
      body: { addSavedCents: -250 },
    });
    assert.equal(goalSub.status, 200);
    assert.equal(goalSub.data.goals[0].savedCents, 1000);

    const goalEdited = await env.request(`/api/goals/${goalId}`, {
      method: 'PATCH',
      body: { name: 'Reserva Turbo', targetCents: 800000, savedCents: 15000, monthlyContributionCents: 30000 },
    });
    assert.equal(goalEdited.status, 200);
    assert.equal(goalEdited.data.goals[0].name, 'Reserva Turbo');
    assert.equal(goalEdited.data.goals[0].targetCents, 800000);
    assert.equal(goalEdited.data.goals[0].savedCents, 15000);
    assert.equal(goalEdited.data.goals[0].monthlyContributionCents, 30000);
  } finally {
    await env.close();
  }
});

test('serve todos os arquivos estáticos da PWA offline-first e mascotes flat', async () => {
  const env = await startTestServer({ appPin: '' });
  try {
    const paths = [
      '/',
      '/styles.css',
      '/app.js',
      '/local-api.js',
      '/pixel-pet.js',
      '/lib/core.mjs',
      '/lib/importer.mjs',
      '/manifest.webmanifest',
      '/sw.js',
      '/assets/icon-192.png',
      '/assets/icon-512.png',
      '/assets/sprites/light-idle.png',
      '/assets/sprites/light-sniff.png',
      '/assets/sprites/light-walk.png',
      '/assets/sprites/light-happy.png',
      '/assets/sprites/dark-idle.png',
      '/assets/sprites/dark-sniff.png',
      '/assets/sprites/dark-walk.png',
      '/assets/sprites/dark-happy.png',
    ];
    for (const p of paths) {
      const res = await fetch(`${env.baseUrl}${p}`);
      assert.equal(res.status, 200, `Esperava 200 em ${p}`);
      const buf = await res.arrayBuffer();
      assert.ok(buf.byteLength > 100, `Arquivo vazio em ${p}`);
    }
  } finally {
    await env.close();
  }
});
