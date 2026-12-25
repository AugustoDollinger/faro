import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_CATEGORIES,
  buildSummary,
  evaluateMoneyExpression,
  normalizeSettings,
  normalizeTransaction,
  parseQuickInput,
  toCents,
} from '../src/core.mjs';

test('toCents converte formatos brasileiros e decimais sem erro de ponto flutuante', () => {
  assert.equal(toCents('15'), 1500);
  assert.equal(toCents('15,50'), 1550);
  assert.equal(toCents('1.234,56'), 123456);
  assert.equal(toCents('-18,86'), -1886);
  assert.equal(toCents('(42,10)'), -4210);
  assert.equal(toCents(19.99), 1999);
  assert.equal(toCents('R$ 0,01'), 1);
});

test('parseQuickInput interpreta texto curto para lançamento rápido', () => {
  const a = parseQuickInput('15,50 mercado', DEFAULT_CATEGORIES);
  assert.equal(a.amountCents, 1550);
  assert.equal(a.categoryId, 'market');

  const b = parseQuickInput('uber 22', DEFAULT_CATEGORIES);
  assert.equal(b.amountCents, 2200);
  assert.equal(b.categoryId, 'transport');

  const c = parseQuickInput('R$ 34,90 ifood', DEFAULT_CATEGORIES);
  assert.equal(c.amountCents, 3490);
  assert.equal(c.categoryId, 'food');
});

test('buildSummary calcula cota semanal, resta no mês, radar e parte dividida em centavos', () => {
  const settings = normalizeSettings({
    onboarded: true,
    monthlyIncomeCents: 350000, // R$ 3.500,00
    weekStartsOn: 1,
  });

  const categories = DEFAULT_CATEGORIES.map((c) => {
    if (c.id === 'market') return { ...c, watch: true, weeklyLimitCents: 6000 }; // R$ 60/sem
    if (c.id === 'transport') return { ...c, watch: true, weeklyLimitCents: 10000 };
    return c;
  });

  const fixedExpenses = [
    { id: 'f1', name: 'Aluguel', amountCents: 100000, active: true },
    { id: 'f2', name: 'Internet', amountCents: 10000, active: true },
  ]; // R$ 1.100,00

  const goals = [
    { id: 'g1', name: 'Reserva', targetCents: 1000000, savedCents: 200000, monthlyContributionCents: 40000, active: true },
  ]; // R$ 400,00/mês → orçamento variável do mês = R$ 2.000,00

  // Reference date: 2026-08-05 (quarta-feira), semana 2026-08-03 a 2026-08-09
  const transactions = [
    normalizeTransaction({ id: 't1', date: '2026-08-03', type: 'expense', amountCents: 1500, categoryId: 'market', description: 'Mercado esquina' }),
    normalizeTransaction({ id: 't2', date: '2026-08-04', type: 'expense', amountCents: 2000, categoryId: 'market', description: 'Mercado esquina' }),
    normalizeTransaction({
      id: 't3',
      date: '2026-08-05',
      type: 'expense',
      amountCents: 5000,
      sharedCents: 2000, // parte de outra pessoa: R$ 20,00 → parte pessoal = R$ 30,00
      sharedReceived: false,
      categoryId: 'market',
      description: 'Compra dividida',
    }),
  ];

  const summary = buildSummary({
    transactions,
    settings,
    categories,
    fixedExpenses,
    goals,
    wishlist: [],
    referenceDate: '2026-08-05',
    monthKey: '2026-08',
  });

  // Personal expenses in market this week: 15 + 20 + 30 = R$ 65,00 (6500 cents)
  assert.equal(summary.totals.variableBudgetMonthCents, 200000);
  assert.equal(summary.totals.personalExpensesMonthCents, 6500);
  assert.equal(summary.totals.personalExpensesWeekCents, 6500);
  assert.equal(summary.totals.remainingMonthCents, 193500);
  assert.equal(summary.totals.pendingReceivableCents, 2000);

  const marketRadar = summary.watchedCategories.find((c) => c.id === 'market');
  assert.equal(marketRadar.weekCount, 3);
  assert.equal(marketRadar.weekSpentCents, 6500);
  assert.equal(marketRadar.status, 'over');

  // Mascot should switch to sniffing because market exceeded weekly limit
  assert.equal(summary.mascot.mood, 'sniffing');
});

test('mascote fica feliz quando semana fecha bem sem alertas', () => {
  const settings = normalizeSettings({ onboarded: true, monthlyIncomeCents: 300000, weekStartsOn: 1 });
  const categories = DEFAULT_CATEGORIES.map((c) => (c.id === 'market' ? { ...c, watch: true, weeklyLimitCents: 10000 } : c));
  const transactions = [
    normalizeTransaction({ id: 't1', date: '2026-08-07', type: 'expense', amountCents: 2500, categoryId: 'market' }),
  ];

  // 2026-08-08 = sábado (dayIndex = 5 >= 4)
  const summary = buildSummary({
    transactions,
    settings,
    categories,
    referenceDate: '2026-08-08',
    monthKey: '2026-08',
  });
  assert.equal(summary.mascot.mood, 'happy');
});

test('normalizeSettings usa tema auto por padrão e aceita auto/light/dark', () => {
  assert.equal(normalizeSettings({}).theme, 'auto');
  assert.equal(normalizeSettings({ theme: 'light' }).theme, 'light');
  assert.equal(normalizeSettings({ theme: 'dark' }).theme, 'dark');
  assert.equal(normalizeSettings({ theme: 'invalido' }).theme, 'auto');
});

test('buildSummary não inclui nomes de cachorros nas mensagens do mascote', () => {
  const settings = normalizeSettings({ onboarded: true, monthlyIncomeCents: 300000 });
  const summary = buildSummary({ settings, referenceDate: '2026-08-05', monthKey: '2026-08' });
  assert.doesNotMatch(summary.mascot.message, /Luke|Cleiton|Clayton/i);
  assert.doesNotMatch(summary.mascot.title, /Luke|Cleiton|Clayton/i);
});

test('evaluateMoneyExpression avalia continhas, decimais BR, porcentagem e rejeita inválidos', () => {
  assert.equal(evaluateMoneyExpression('15 + 8,50').cents, 2350);
  assert.equal(evaluateMoneyExpression('3 × 18,90').cents, 5670);
  assert.equal(evaluateMoneyExpression('42 ÷ 2').cents, 2100);
  assert.equal(evaluateMoneyExpression('100 - 15%').cents, 8500);
  assert.equal(evaluateMoneyExpression('100 + 10%').cents, 11000);
  assert.equal(evaluateMoneyExpression('(12,50 + 7,50) / 2').cents, 1000);
  assert.equal(evaluateMoneyExpression('1.200,50 + 50').cents, 125050);
  assert.equal(evaluateMoneyExpression('10 / 0').ok, false);
  assert.equal(evaluateMoneyExpression('15 +').ok, false);
  assert.equal(evaluateMoneyExpression('alert(1)').ok, false);
});
