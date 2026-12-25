import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_CATEGORIES, normalizeTransaction } from '../src/core.mjs';
import { previewStatementImport } from '../src/importer.mjs';

test('importa CSV de conta Nubank, filtra ruído e deduplica lançamento manual', () => {
  const csv = [
    'Data,Valor,Identificador,Descrição',
    '10/08/2026,-18.86,uuid-1,Compra no débito - SUPERMERCADO CENTRAL',
    '10/08/2026,-22.50,uuid-2,NuPay - 99 TECNOLOGIA LTDA',
    '10/08/2026,-500.00,uuid-3,Pagamento de fatura',
    '10/08/2026,-300.00,uuid-4,Aplicação RDB',
    '11/08/2026,-18.86,uuid-5,Compra no débito - SUPERMERCADO CENTRAL',
  ].join('\n');

  // Usuário já lançou manualmente UM gasto de R$ 18,86 no dia 10/08
  const existing = [
    normalizeTransaction({
      id: 'manual-1',
      date: '2026-08-10',
      type: 'expense',
      amountCents: 1886,
      categoryId: 'market',
      description: 'Mercado',
      source: 'manual',
    }),
  ];

  const preview = previewStatementImport({
    content: csv,
    fileName: 'NU_extrato.csv',
    existingTransactions: existing,
    categories: DEFAULT_CATEGORIES,
  });

  assert.equal(preview.ok, true);
  assert.equal(preview.totalParsed, 5);
  assert.equal(preview.noiseCount, 2); // fatura + RDB

  // Só 1 dos dois R$ 18,86 deve casar com o manual (matching 1-para-1)
  const manualMatches = preview.items.filter((i) => i.status === 'manual_match');
  assert.equal(manualMatches.length, 1);
  assert.equal(manualMatches[0].selected, false);

  const ready = preview.items.filter((i) => i.selected);
  assert.equal(ready.length, 2); // o segundo R$ 18,86 + 99 Tecnologia
  const ride = ready.find((i) => i.amountCents === 2250);
  assert.equal(ride.categoryId, 'transport');
});

test('importa CSV de fatura de cartão Nubank (valores positivos = gasto)', () => {
  const csv = [
    'date,title,amount',
    '2026-08-12,Uber *Trip,24.90',
    '2026-08-12,iFood *Restaurante,42.00',
    '2026-08-13,Pagamento recebido,-500.00',
  ].join('\n');

  const preview = previewStatementImport({
    content: csv,
    fileName: 'nubank-fatura.csv',
    categories: DEFAULT_CATEGORIES,
  });

  assert.equal(preview.ok, true);
  assert.equal(preview.format, 'CSV (Fatura de cartão)');
  assert.equal(preview.suggestedImportCount, 2);

  const uber = preview.items.find((i) => i.amountCents === 2490);
  assert.equal(uber.type, 'expense');
  assert.equal(uber.categoryId, 'transport');

  const ifood = preview.items.find((i) => i.amountCents === 4200);
  assert.equal(ifood.type, 'expense');
  assert.equal(ifood.categoryId, 'food');

  const pay = preview.items.find((i) => i.amountCents === 50000);
  assert.equal(pay.status, 'noise');
  assert.equal(pay.selected, false);
});

test('importa extrato Itaú CSV com ponto-e-vírgula e aplica regra aprendida', () => {
  const csv = [
    'data;lançamento;valor',
    '14/08/2026;MERCADINHO DO BAIRRO;-15,40',
    '14/08/2026;PIX ENVIADO FULANO;-200,00',
  ].join('\n');

  const preview = previewStatementImport({
    content: csv,
    fileName: 'extrato-itau.csv',
    userRules: [{ id: 'r1', pattern: 'MERCADINHO DO BAIRRO', categoryId: 'market' }],
    categories: DEFAULT_CATEGORIES,
    settings: { selfTransferKeywords: ['FULANO'] },
  });

  assert.equal(preview.ok, true);
  assert.equal(preview.suggestedImportCount, 1);
  const market = preview.items.find((i) => i.amountCents === 1540);
  assert.equal(market.categoryId, 'market');
  const selfTransfer = preview.items.find((i) => i.amountCents === 20000);
  assert.equal(selfTransfer.status, 'noise');
  assert.equal(selfTransfer.statusReason, 'Transferência própria');
});

test('importa arquivo OFX padrão de bancos brasileiros e impede reimportação pelo FITID', () => {
  const ofx = `OFXHEADER:100
<OFX>
<BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKTRANLIST>
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20260815120000[-3:BRT]
<TRNAMT>-31.20
<FITID>ITAU-998877
<MEMO>DROGARIA SAUDE
</STMTTRN>
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20260815120000[-3:BRT]
<TRNAMT>-12.00
<FITID>ITAU-998878
<MEMO>PADARIA PAO QUENTE
</STMTTRN>
</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1>
</OFX>`;

  const existing = [
    normalizeTransaction({
      id: 'imp-old',
      date: '2026-08-15',
      type: 'expense',
      amountCents: 3120,
      categoryId: 'health',
      description: 'DROGARIA SAUDE',
      source: 'import',
      externalId: 'ofx:ITAU-998877',
    }),
  ];

  const preview = previewStatementImport({
    content: ofx,
    fileName: 'extrato.ofx',
    existingTransactions: existing,
    categories: DEFAULT_CATEGORIES,
  });

  assert.equal(preview.ok, true);
  assert.equal(preview.totalParsed, 2);
  assert.equal(preview.duplicateCount, 1);
  assert.equal(preview.suggestedImportCount, 1);

  const bakery = preview.items.find((i) => i.amountCents === 1200);
  assert.equal(bakery.selected, true);
  assert.equal(bakery.categoryId, 'food');
});
