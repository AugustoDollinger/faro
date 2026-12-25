import {
  DEFAULT_CATEGORIES,
  diffDaysIso,
  isValidIsoDate,
  makeId,
  normalizeTextKey,
  toCents,
} from './core.mjs';

const REMOVABLE_PREFIXES = [
  'COMPRA NO DEBITO',
  'COMPRA DEBITO',
  'COMPRA NO CREDITO',
  'COMPRA CREDITO',
  'TRANSFERENCIA ENVIADA PELO PIX',
  'TRANSFERENCIA RECEBIDA PELO PIX',
  'TRANSFERENCIA ENVIADA',
  'TRANSFERENCIA RECEBIDA',
  'PIX ENVIADO',
  'PIX RECEBIDO',
  'PAGAMENTO DE BOLETO EFETUADO',
  'PAGAMENTO EFETUADO',
  'PAGAMENTO RECEBIDO',
  'NUPAY',
  'DL ',
  'PAG ',
  'MP ',
  'PIX ',
];

const BUILTIN_CATEGORY_HINTS = [
  // Delivery / food apps must match BEFORE generic Uber/99
  { categoryId: 'food', keywords: ['UBER EATS', '99FOOD', '99 FOOD', 'IFOOD', 'RAPPI', 'AIOFOME', 'AIQFOME'] },
  { categoryId: 'transport', keywords: ['UBER', 'UBERRIDES', '99 TECNOLOGIA', '99APP', '99 POP', '99POP', 'CABIFY', 'ESTACIONAMENTO', 'AUTO POSTO', 'POSTO ', 'COMBUSTIVEL', 'SHELL', 'IPIRANGA', 'PETROBRAS', 'SEM PARAR'] },
  { categoryId: 'market', keywords: ['SUPERMERCADO', 'HIPERMERCADO', 'MERCADO', 'ATACADAO', 'ASSAI', 'CARREFOUR', 'EXTRA ', 'SACOLAO', 'HORTIFRUTI', 'VERDURAO', 'ACOUGUE', 'EMPÓRIO', 'EMPORIO'] },
  { categoryId: 'food', keywords: ['PADARIA', 'PANIFICADORA', 'LANCHONETE', 'PIZZARIA', 'PIZZA', 'BURGER', 'HAMBURGUERIA', 'RESTAURANTE', 'CAFETERIA', 'CAFE ', 'SORVETERIA', 'ACAI', 'SUSHI', 'CHURRASCARIA', 'DOCERIA', 'CONFEITARIA', 'MCDONALDS', 'BURGER KING', 'SUBWAY', 'OUTBACK', 'MADERO', 'BOBS'] },
  { categoryId: 'health', keywords: ['FARMACIA', 'DROGARIA', 'DROGA ', 'RAIA', 'PACHECO', 'ARAUJO', 'PAGUE MENOS', 'CLINICA', 'LABORATORIO', 'HOSPITAL', 'ODONTO', 'MEDICO', 'PSICOLOG', 'ACADEMIA', 'SMARTFIT'] },
  { categoryId: 'leisure', keywords: ['NETFLIX', 'SPOTIFY', 'DISNEY', 'PRIME VIDEO', 'HBO', 'MAX ', 'YOUTUBE', 'CINEMA', 'CINEMARK', 'CINEPOLIS', 'INGRESSO', 'STEAM', 'PLAYSTATION', 'NINTENDO', 'XBOX', 'BAR ', 'PUB ', 'CERVEJARIA'] },
  { categoryId: 'shopping', keywords: ['AMAZON', 'MERCADOLIVRE', 'MERCADO LIVRE', 'MERCADOPAGO', 'SHOPEE', 'MAGALU', 'MAGAZINE LUIZA', 'AMERICANAS', 'SHEIN', 'RENNER', 'RIACHUELO', 'CEA ', 'ZARA', 'CENTAURO', 'NETSHOES', 'KABUM', 'ALIEXPRESS'] },
  { categoryId: 'home', keywords: ['CEMIG', 'ENEL', 'COPASA', 'SABESP', 'LIGHT ', 'VIVO ', 'CLARO ', 'TIM ', 'OI ', 'INTERNET', 'CONDOMINIO', 'ALUGUEL', 'GAS ', 'LEROY MERLIN'] },
];

const NOISE_PATTERNS = [
  { reason: 'Pagamento de fatura', keywords: ['PAGAMENTO DE FATURA', 'PAGAMENTO FATURA', 'PAGAMENTO RECEBIDO', 'FATURA CARTAO', 'PAG BOLETO FATURA', 'ITAU CARTAO PAG', 'DEBITO AUTOMATICO FATURA'] },
  { reason: 'Caixinha / investimento', keywords: ['APLICACAO RDB', 'RESGATE RDB', 'APLICACAO CDB', 'RESGATE CDB', 'CAIXINHA', 'RENDIMENTO', 'RESGATE FUNDO', 'APLICACAO FUNDO', 'TESOURO DIRETO'] },
];

export function cleanMerchantDisplay(raw) {
  const cleaned = String(raw || '')
    .replace(/[\r\n|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.slice(0, 120) || 'Lançamento importado';
}

export function extractMerchantKey(raw) {
  let text = normalizeTextKey(cleanMerchantDisplay(raw));
  for (const prefix of REMOVABLE_PREFIXES) {
    if (text.startsWith(prefix)) {
      text = text.slice(prefix.length).trim();
    }
  }
  return text.slice(0, 60);
}

export function parseDateFlexible(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;

  // YYYY-MM-DD (ISO)
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) {
    const candidate = `${iso[1]}-${iso[2]}-${iso[3]}`;
    return isValidIsoDate(candidate) ? candidate : null;
  }

  // DD/MM/YYYY or DD-MM-YYYY (Brazilian standard)
  const br = s.match(/^(\d{2})[/-](\d{2})[/-](\d{4})/);
  if (br) {
    const candidate = `${br[3]}-${br[2]}-${br[1]}`;
    return isValidIsoDate(candidate) ? candidate : null;
  }

  // OFX YYYYMMDD...
  const ofx = s.match(/^(\d{4})(\d{2})(\d{2})/);
  if (ofx) {
    const candidate = `${ofx[1]}-${ofx[2]}-${ofx[3]}`;
    return isValidIsoDate(candidate) ? candidate : null;
  }

  return null;
}

function parseCsvRows(text) {
  const cleanText = String(text || '').replace(/^\uFEFF/, '');
  const lines = cleanText.split(/\r?\n/).filter((line) => line.trim().length > 0);
  if (lines.length < 2) return { delimiter: ',', rows: [] };

  // Detect delimiter from header line
  const firstLine = lines[0];
  const semicolons = (firstLine.match(/;/g) || []).length;
  const commas = (firstLine.match(/,/g) || []).length;
  const delimiter = semicolons > commas ? ';' : ',';

  const rows = [];
  for (const line of lines) {
    const fields = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (inQuotes) {
        if (ch === '"' && line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          current += ch;
        }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === delimiter) {
        fields.push(current.trim());
        current = '';
      } else {
        current += ch;
      }
    }
    fields.push(current.trim());
    rows.push(fields);
  }
  return { delimiter, rows };
}

function parseOfxTag(block, tag) {
  // Supports both SGML (<TAG>value\n) and XML (<TAG>value</TAG>)
  const xmlRegex = new RegExp(`<${tag}>([^<]*)</${tag}>`, 'i');
  const xmlMatch = block.match(xmlRegex);
  if (xmlMatch) return xmlMatch[1].trim();
  const sgmlRegex = new RegExp(`<${tag}>([^<\\r\\n]+)`, 'i');
  const sgmlMatch = block.match(sgmlRegex);
  return sgmlMatch ? sgmlMatch[1].trim() : '';
}

export function parseOfxStatement(text) {
  const raw = String(text || '');
  const blocks = raw.match(/<STMTTRN>[\s\S]*?(?=<\/STMTTRN>|<STMTTRN>|<\/BANKTRANLIST>|$)/gi) || [];
  const isCreditCard = /<CREDITCARDMSGSRSV1>|<CCSTMTRS>/i.test(raw);
  const items = [];

  for (const block of blocks) {
    const date = parseDateFlexible(parseOfxTag(block, 'DTPOSTED'));
    const rawAmt = parseOfxTag(block, 'TRNAMT');
    const signedCents = toCents(rawAmt, 0);
    if (!date || signedCents === 0) continue;

    const memo = parseOfxTag(block, 'MEMO');
    const name = parseOfxTag(block, 'NAME');
    const description = cleanMerchantDisplay(memo || name || 'Lançamento OFX');
    const fitId = parseOfxTag(block, 'FITID') || null;
    const trnType = parseOfxTag(block, 'TRNTYPE').toUpperCase();

    // In standard OFX (bank & credit card in BR banks like Itaú/Nubank), negative TRNAMT is outflow/expense
    const isExpense = signedCents < 0 || (trnType === 'DEBIT' && signedCents > 0);
    items.push({
      date,
      type: isExpense ? 'expense' : 'income',
      amountCents: Math.abs(signedCents),
      description,
      externalId: fitId ? `ofx:${fitId}` : null,
      rawFormat: isCreditCard ? 'ofx_card' : 'ofx_bank',
    });
  }

  return {
    format: isCreditCard ? 'OFX (Cartão)' : 'OFX (Extrato bancário)',
    items,
  };
}

export function parseCsvStatement(text) {
  const { rows } = parseCsvRows(text);
  if (rows.length < 2) return { format: 'CSV', items: [] };

  // Find header row (some Itaú exports have 1-2 metadata lines before header)
  let headerIndex = 0;
  let dateCol = -1;
  let descCol = -1;
  let amountCol = -1;
  let idCol = -1;
  let isNubankCard = false;

  for (let r = 0; r < Math.min(rows.length, 6); r += 1) {
    const normalized = rows[r].map((cell) => normalizeTextKey(cell));
    const dIdx = normalized.findIndex((c) => c === 'DATA' || c === 'DATE' || c.startsWith('DATA '));
    const aIdx = normalized.findIndex((c) => c === 'VALOR' || c === 'AMOUNT' || c.includes('VALOR'));
    const tIdx = normalized.findIndex((c) =>
      c === 'DESCRICAO' || c === 'TITLE' || c === 'LANCAMENTO' || c === 'HISTORICO' || c === 'ESTABELECIMENTO' || c === 'TITULO',
    );
    if (dIdx !== -1 && aIdx !== -1 && tIdx !== -1) {
      headerIndex = r;
      dateCol = dIdx;
      amountCol = aIdx;
      descCol = tIdx;
      idCol = normalized.findIndex((c) => c === 'IDENTIFICADOR' || c === 'ID');
      // Nubank Credit Card CSV header is specifically: date,title,amount (or data,title,valor) with positive amounts for expenses
      if (normalized[dIdx] === 'DATE' && normalized[tIdx] === 'TITLE' && normalized[aIdx] === 'AMOUNT') {
        isNubankCard = true;
      }
      break;
    }
  }

  // Fallback for headerless 3-column Brazilian CSV (date;description;amount)
  if (dateCol === -1) {
    const sample = rows[0];
    if (sample.length >= 3 && parseDateFlexible(sample[0])) {
      headerIndex = -1;
      dateCol = 0;
      descCol = 1;
      amountCol = 2;
    } else {
      return { format: 'CSV não reconhecido', items: [] };
    }
  }

  // Heuristic for credit card CSV where almost all rows are positive expenses (e.g. Nubank fatura with PT headers)
  const dataRows = rows.slice(headerIndex + 1);
  if (!isNubankCard && idCol === -1) {
    let positives = 0;
    let negatives = 0;
    for (const row of dataRows) {
      const c = toCents(row[amountCol], 0);
      if (c > 0) positives += 1;
      else if (c < 0) negatives += 1;
    }
    const headerRowText = headerIndex >= 0 ? normalizeTextKey(rows[headerIndex].join(' ')) : '';
    if ((headerRowText.includes('TITLE') || headerRowText.includes('ESTABELECIMENTO')) && positives > negatives * 2) {
      isNubankCard = true;
    }
  }

  const items = [];
  for (let i = 0; i < dataRows.length; i += 1) {
    const row = dataRows[i];
    if (row.length <= Math.max(dateCol, descCol, amountCol)) continue;
    const date = parseDateFlexible(row[dateCol]);
    const signedCents = toCents(row[amountCol], 0);
    if (!date || signedCents === 0) continue;

    const description = cleanMerchantDisplay(row[descCol]);
    const extRaw = idCol !== -1 && row[idCol] ? row[idCol].trim() : null;
    const isExpense = isNubankCard ? signedCents > 0 : signedCents < 0;
    const externalId = extRaw
      ? `csv:${extRaw}`
      : `csv:${date}|${isExpense ? 'E' : 'I'}|${Math.abs(signedCents)}|${extractMerchantKey(description).slice(0, 28)}|${i}`;

    items.push({
      date,
      type: isExpense ? 'expense' : 'income',
      amountCents: Math.abs(signedCents),
      description,
      externalId,
      rawFormat: isNubankCard ? 'nubank_card_csv' : 'bank_csv',
    });
  }

  return {
    format: isNubankCard ? 'CSV (Fatura de cartão)' : (idCol !== -1 ? 'CSV (Extrato Nubank)' : 'CSV (Extrato bancário)'),
    items,
  };
}

export function detectNoise(description, selfTransferKeywords = []) {
  const norm = normalizeTextKey(description);
  if (!norm) return null;

  for (const rule of NOISE_PATTERNS) {
    if (rule.keywords.some((kw) => norm.includes(kw))) {
      return { reason: rule.reason };
    }
  }

  if (Array.isArray(selfTransferKeywords) && selfTransferKeywords.length > 0) {
    for (const kw of selfTransferKeywords) {
      const cleanKw = normalizeTextKey(kw);
      if (cleanKw.length >= 3 && norm.includes(cleanKw)) {
        return { reason: 'Transferência própria' };
      }
    }
  }

  return null;
}

export function suggestCategory(description, type, userRules = [], categories = DEFAULT_CATEGORIES) {
  if (type === 'income') return 'income';
  const validIds = new Set(categories.map((c) => c.id));
  const norm = normalizeTextKey(description);
  if (!norm) return 'other';

  // 1. User learned rules first (longest pattern wins)
  const sortedRules = [...(userRules || [])]
    .filter((r) => r && r.pattern && validIds.has(r.categoryId))
    .sort((a, b) => b.pattern.length - a.pattern.length);

  for (const rule of sortedRules) {
    if (norm.includes(rule.pattern)) {
      return rule.categoryId;
    }
  }

  // 2. Built-in generic hints (zero personal info)
  for (const hint of BUILTIN_CATEGORY_HINTS) {
    if (!validIds.has(hint.categoryId)) continue;
    if (hint.keywords.some((kw) => norm.includes(kw))) {
      return hint.categoryId;
    }
  }

  return 'other';
}

export function previewStatementImport({
  content,
  fileName = '',
  existingTransactions = [],
  userRules = [],
  categories = DEFAULT_CATEGORIES,
  settings = {},
} = {}) {
  const text = String(content || '').trim();
  if (!text) {
    return { ok: false, error: 'O arquivo está vazio.' };
  }

  const looksLikeOfx = /<OFX>|<STMTTRN>|OFXHEADER/i.test(text) || /\.ofx$/i.test(fileName);
  const parsed = looksLikeOfx ? parseOfxStatement(text) : parseCsvStatement(text);

  if (parsed.items.length === 0) {
    return {
      ok: false,
      error: 'Não consegui encontrar lançamentos nesse arquivo. Confira se é um extrato CSV ou OFX do banco.',
    };
  }

  const existingExternalIds = new Set(
    existingTransactions.filter((t) => t.externalId).map((t) => t.externalId),
  );
  // Keep track of already-matched manual transactions (1-to-1) so two distinct R$15 buys aren't both flagged if only 1 was logged
  const availableManual = existingTransactions.filter((t) => t.source === 'manual');
  const matchedManualIds = new Set();

  // Detect internal transfer pairs inside the imported file (same day, opposite direction, exact same cents)
  const pairedIndices = new Set();
  for (let i = 0; i < parsed.items.length; i += 1) {
    if (pairedIndices.has(i)) continue;
    const a = parsed.items[i];
    for (let j = i + 1; j < parsed.items.length; j += 1) {
      if (pairedIndices.has(j)) continue;
      const b = parsed.items[j];
      if (
        a.date === b.date
        && a.amountCents === b.amountCents
        && a.type !== b.type
        && (normalizeTextKey(a.description).includes('TRANSFERENCIA') || normalizeTextKey(a.description).includes('PIX'))
        && (normalizeTextKey(b.description).includes('TRANSFERENCIA') || normalizeTextKey(b.description).includes('PIX'))
      ) {
        pairedIndices.add(i);
        pairedIndices.add(j);
        break;
      }
    }
  }

  const selfKeywords = settings?.selfTransferKeywords || [];
  const previewItems = parsed.items.map((item, idx) => {
    const merchantKey = extractMerchantKey(item.description);
    let status = 'ready'; // 'ready' | 'duplicate' | 'manual_match' | 'noise'
    let statusReason = null;

    if (item.externalId && existingExternalIds.has(item.externalId)) {
      status = 'duplicate';
      statusReason = 'Já importado antes';
    } else if (pairedIndices.has(idx)) {
      status = 'noise';
      statusReason = 'Transferência pareada';
    } else {
      const noise = detectNoise(item.description, selfKeywords);
      if (noise) {
        status = 'noise';
        statusReason = noise.reason;
      } else {
        // Check fuzzy match against manual transactions (±2 days, exact same cents & type)
        const manualMatch = availableManual.find(
          (m) =>
            !matchedManualIds.has(m.id)
            && m.type === item.type
            && m.amountCents === item.amountCents
            && Math.abs(diffDaysIso(m.date, item.date)) <= 2,
        );
        if (manualMatch) {
          matchedManualIds.add(manualMatch.id);
          status = 'manual_match';
          statusReason = `Já lançado manualmente (${manualMatch.date.slice(8, 10)}/${manualMatch.date.slice(5, 7)})`;
        }
      }
    }

    const categoryId = suggestCategory(item.description, item.type, userRules, categories);

    return {
      tempId: makeId('imp'),
      date: item.date,
      type: item.type,
      amountCents: item.amountCents,
      description: item.description,
      merchantKey,
      externalId: item.externalId,
      categoryId,
      status,
      statusReason,
      selected: status === 'ready',
    };
  });

  // Most recent first for easier review
  previewItems.sort((a, b) => b.date.localeCompare(a.date));

  return {
    ok: true,
    format: parsed.format,
    totalParsed: previewItems.length,
    suggestedImportCount: previewItems.filter((i) => i.selected).length,
    duplicateCount: previewItems.filter((i) => i.status === 'duplicate' || i.status === 'manual_match').length,
    noiseCount: previewItems.filter((i) => i.status === 'noise').length,
    items: previewItems,
  };
}
