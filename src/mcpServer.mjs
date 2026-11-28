import fs from 'node:fs';
import path from 'node:path';
import {
  sha256Hex,
  parseAmountToMinor,
  formatMinorToDecimal,
  normalizeDateTime,
  reconcileStatements,
  exportOfx22,
  exportBeancount,
  exportHledger,
  exportYnabCsv,
  exportQif,
  exportMasterCsv,
  exportMarkdownCertificate,
} from './engine.mjs';

export const SERVER_VERSION = '1.0.0';

export const SERVER_INSTRUCTIONS =
  'Use ledgerbridge-mcp to parse and reconcile Chase, Amex, Revolut, Wise, CMB bank CSVs, Alipay (GB18030) CSVs, WeChat Pay CSVs, and pasted PDF statement lines offline using exact BigInt minor-unit arithmetic—deduplicating cross-account transfers within 0-48h, netting partial/full refunds within 30d, verifying SUM(postings) === 0, and exporting lossless OFX 2.2, Beancount, hledger, YNAB, QIF, or Master CSV files.';

const READ_ONLY_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

export function auditPlainTextLedger(rawText, filename = 'ledger.bean') {
  const lines = String(rawText ?? '').split(/\r?\n/);
  const txHeaderRe = /^(\d{4}[-/]\d{2}[-/]\d{2})\s+(?:[*!]|txn\b)(.*)$/;
  const postingRe =
    /^\s{2,}([A-Z][A-Za-z0-9:-]*(?::[A-Za-z0-9-]+)+)\s+([+-]?(?:[¥￥$€£]?\s*)?[\d,]+(?:\.\d+)?)\s*([A-Z]{2,6})?(?:\s*;.*)?$/;

  let txCount = 0;
  let currentTx = null;
  const unbalancedTransactions = [];
  const globalSumByCurrency = new Map();

  function finalizeCurrent() {
    if (!currentTx || currentTx.postings.length === 0) return;
    txCount += 1;
    const sumMap = new Map();
    for (const p of currentTx.postings) {
      sumMap.set(p.currency, (sumMap.get(p.currency) || 0n) + p.amountMinor);
      globalSumByCurrency.set(p.currency, (globalSumByCurrency.get(p.currency) || 0n) + p.amountMinor);
    }
    for (const [cur, sumVal] of sumMap.entries()) {
      if (sumVal !== 0n) {
        unbalancedTransactions.push({
          line: currentTx.line,
          date: currentTx.date,
          header: currentTx.header.trim(),
          currency: cur,
          residualMinor: sumVal.toString(),
          residualDecimal: formatMinorToDecimal(sumVal),
        });
      }
    }
  }

  for (let idx = 0; idx < lines.length; idx += 1) {
    const line = lines[idx];
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith(';') || trimmed.startsWith('#')) continue;

    const hm = line.match(txHeaderRe);
    if (hm) {
      finalizeCurrent();
      currentTx = { line: idx + 1, date: hm[1], header: hm[2] || '', postings: [] };
      continue;
    }

    if (/^\d{4}[-/]\d{2}[-/]\d{2}\s+(?:open|close|balance|pad|note|document|price|event|custom)\b/.test(line)) {
      finalizeCurrent();
      currentTx = null;
      continue;
    }

    if (currentTx) {
      const pm = line.match(postingRe);
      if (pm) {
        const amtMinor = parseAmountToMinor(pm[2]);
        if (amtMinor !== null) {
          currentTx.postings.push({
            account: pm[1],
            amountMinor: amtMinor,
            currency: (pm[3] || 'CNY').toUpperCase(),
          });
        }
      }
    }
  }
  finalizeCurrent();

  const status = unbalancedTransactions.length === 0 ? 'BALANCED' : 'UNBALANCED';
  return {
    filename,
    status,
    verified: unbalancedTransactions.length === 0,
    transactionsChecked: txCount,
    unbalancedCount: unbalancedTransactions.length,
    trialBalanceByCurrency: Object.fromEntries(
      [...globalSumByCurrency.entries()].map(([k, v]) => [k, formatMinorToDecimal(v)])
    ),
    unbalancedTransactions,
  };
}

export const TOOLS = [
  {
    name: 'reconcile_and_convert_statements',
    description:
      'Parses one or more bank CSVs (Chase, Amex, Revolut, Wise, CMB), Alipay (GB18030/UTF-8) CSVs, WeChat Pay CSVs, or pasted PDF statement blocks offline, deduplicates 0-48h cross-account transfers, nets 30d partial/full refunds, proves SUM(postings) === 0 in BigInt cents, and exports OFX 2.2, Beancount, hledger, YNAB, QIF, or Master CSV.',
    annotations: READ_ONLY_ANNOTATIONS,
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        content: {
          type: 'string',
          description: 'Raw statement text (single statement or multi-file === FILE: name.csv === blocks).',
        },
        statements: {
          type: 'array',
          description: 'Optional list of multiple statement objects ({ filename, content, accountName?, accountType?, currency? }).',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['filename', 'content'],
            properties: {
              filename: { type: 'string', description: 'Statement file name hint (e.g. "alipay.csv", "cmb_debit.csv").' },
              content: { type: 'string', description: 'Raw CSV or pasted PDF text content.' },
              accountName: { type: 'string', description: 'Optional explicit Beancount account name.' },
              accountType: { type: 'string', enum: ['bank', 'ccard'], description: 'Account class hint.' },
              currency: { type: 'string', description: 'ISO currency code (e.g. CNY, USD, EUR).' },
            },
          },
        },
        filePaths: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional local file paths read as raw bytes (automatically decodes GB18030 & UTF-8).',
        },
        exportFormat: {
          type: 'string',
          enum: ['beancount', 'ofx', 'hledger', 'ynab', 'qif', 'csv'],
          description: 'Target accounting export format (defaults to "beancount").',
        },
        transferWindowHours: {
          type: 'number',
          description: 'Cross-account transfer matching window in hours (defaults to 48).',
        },
        refundWindowDays: {
          type: 'number',
          description: 'Lookback window in days for partial/full refund netting (defaults to 30).',
        },
        includeMarkdownCertificate: {
          type: 'boolean',
          description: 'When true, attaches a Markdown reconciliation summary table alongside exportedOutput.',
        },
      },
    },
  },
  {
    name: 'detect_cross_account_transfers_and_refunds',
    description:
      'Analyzes multi-account bank, Alipay, and WeChat Pay statements offline to identify matched cross-account internal transfers, linked partial/full refunds, and exact BigInt Naive Outflow vs Gross Spend vs True Net Spend.',
    annotations: READ_ONLY_ANNOTATIONS,
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        content: {
          type: 'string',
          description: 'Combined multi-statement text (using === FILE: ... === markers) or single statement.',
        },
        statements: {
          type: 'array',
          description: 'Optional array of { filename, content } statement objects.',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['filename', 'content'],
            properties: {
              filename: { type: 'string' },
              content: { type: 'string' },
            },
          },
        },
        transferWindowHours: {
          type: 'number',
          description: 'Maximum hour gap between outflow in Account A and inflow in Account B (defaults to 48).',
        },
        refundWindowDays: {
          type: 'number',
          description: 'Maximum day gap between purchase and refund reversal (defaults to 30).',
        },
      },
    },
  },
  {
    name: 'audit_double_entry_ledger_balance',
    description:
      'Audits Beancount (.bean) or hledger (.journal) double-entry ledger text offline using exact BigInt minor-unit math to verify that every transaction satisfies SUM(postings) === 0 without floating-point drift.',
    annotations: READ_ONLY_ANNOTATIONS,
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        ledgerText: {
          type: 'string',
          description: 'Raw Beancount (.bean) or hledger (.journal) text to audit in memory.',
        },
        filePath: {
          type: 'string',
          description: 'Optional local path to a .bean, .beancount, or .journal file when ledgerText is omitted.',
        },
        filename: {
          type: 'string',
          description: 'Optional display filename attached to audit results.',
        },
      },
    },
  },
  {
    name: 'generate_deterministic_ofx_fitids',
    description:
      'Generates deterministic SHA-256 OFX 2.2 FITID keys (LB<22HEX>) for statement rows so QuickBooks, Xero, Wave, and GnuCash remain duplicate-safe across re-imports while preserving distinct IDs for identical same-day purchases.',
    annotations: READ_ONLY_ANNOTATIONS,
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['items'],
      properties: {
        account: {
          type: 'string',
          description: 'Logical account identifier (defaults to "Assets:Bank:Primary").',
        },
        currency: {
          type: 'string',
          description: 'ISO currency code (defaults to "USD").',
        },
        items: {
          type: 'array',
          minItems: 1,
          description: 'Transactions to compute deterministic OFX FITIDs and exact minor-unit amounts for.',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['date', 'amount', 'payee'],
            properties: {
              date: { type: 'string', description: 'Transaction date/time string (e.g. "2026-11-15 08:30:00").' },
              amount: { type: 'string', description: 'Signed decimal amount string (e.g. "-32.50").' },
              payee: { type: 'string', description: 'Merchant or counterparty name.' },
              orderRef: { type: 'string', description: 'Optional bank or merchant order reference.' },
            },
          },
        },
      },
    },
  },
];

export const PROMPTS = [
  {
    name: 'yearend-multi-statement-closing',
    description: 'Reconcile Alipay, WeChat Pay, and bank statements into a zero-sum Beancount ledger with transfer & refund netting.',
    arguments: [
      {
        name: 'filePath',
        description: 'Path to statement CSV or multi-statement bundle.',
        required: false,
      },
    ],
  },
  {
    name: 'audit-beancount-trial-balance',
    description: 'Audit a Beancount or hledger journal for BigInt minor-unit zero-sum compliance.',
    arguments: [
      {
        name: 'filePath',
        description: 'Path to .bean or .journal file.',
        required: false,
      },
    ],
  },
];

export const RESOURCES = [
  {
    uri: 'ledgerbridge://spec/reconciliation-rules',
    name: 'LedgerBridge BigInt Reconciliation & Exporter Specification',
    description: 'Reference guide covering GB18030 decoding, 0-48h transfer pairing, 30d partial refund netting, and OFX 2.2 FITID generation.',
    mimeType: 'application/json',
  },
];

const RESOURCE_CONTENTS = {
  'ledgerbridge://spec/reconciliation-rules': JSON.stringify(
    {
      engine: 'ledgerbridge-mcp',
      version: SERVER_VERSION,
      arithmetic: 'Exact BigInt minor units (0 IEEE-754 floating-point operations)',
      supportedInputs: ['alipay_csv (GB18030 & UTF-8)', 'wechat_csv', 'bank_csv (Chase/Amex/Revolut/Wise/CMB)', 'pdf_text'],
      supportedExports: ['ofx_2_2', 'beancount', 'hledger', 'ynab_csv', 'qif', 'bom_master_csv'],
      invariants: [
        'SUM(postings) === 0n per transaction and across global trial balance',
        'Cross-account transfers within 0-48h merged into 1 balanced Transfer',
        'Full and partial refunds within 30d credited back to original Expense category',
        'Deterministic SHA-256 OFX FITID (LB + 22 uppercase hex chars)',
      ],
    },
    null,
    2
  ),
};

function resolveInputsFromArgs(args) {
  const list = [];
  if (Array.isArray(args.filePaths)) {
    for (const fp of args.filePaths) {
      const abs = path.resolve(String(fp));
      const bytes = new Uint8Array(fs.readFileSync(abs));
      list.push({ filename: path.basename(abs), bytes });
    }
  }
  if (Array.isArray(args.statements)) {
    for (const st of args.statements) {
      list.push(st);
    }
  }
  if (typeof args.content === 'string' && args.content.trim()) {
    list.push(args.content);
  }
  if (list.length === 0) {
    throw new Error('Provide at least one of content, statements, or filePaths.');
  }
  return list;
}

export async function executeTool(name, args = {}) {
  if (name === 'reconcile_and_convert_statements') {
    const inputs = resolveInputsFromArgs(args);
    const fmt = (args.exportFormat || 'beancount').toLowerCase();
    const res = reconcileStatements(inputs, {
      transferWindowHours: args.transferWindowHours,
      refundWindowDays: args.refundWindowDays,
    });

    let exportedOutput = '';
    if (fmt === 'ofx') exportedOutput = exportOfx22(res);
    else if (fmt === 'hledger') exportedOutput = exportHledger(res);
    else if (fmt === 'ynab') exportedOutput = exportYnabCsv(res);
    else if (fmt === 'qif') exportedOutput = exportQif(res);
    else if (fmt === 'csv') exportedOutput = exportMasterCsv(res, { lang: 'en' });
    else exportedOutput = exportBeancount(res);

    const payload = {
      certificateId: res.certificateId,
      exportFormat: fmt,
      parsedFiles: res.parsedFiles,
      rawRecordCount: res.rawRecordCount,
      reconciledEntryCount: res.reconciledEntryCount,
      transferPairsMatched: res.transferPairsMatched,
      refundsLinkedCount: res.refundsLinkedCount,
      doubleEntryProof: res.doubleEntryProof,
      summary: {
        currency: res.summary.currency,
        naiveRawOutflowDecimal: res.summary.naiveRawOutflowDecimal,
        internalTransferVolumeDecimal: res.summary.internalTransferVolumeDecimal,
        grossExpenseDecimal: res.summary.grossExpenseDecimal,
        refundNettedDecimal: res.summary.refundNettedDecimal,
        netExpenseDecimal: res.summary.netExpenseDecimal,
        overstatedSpendEliminatedDecimal: res.summary.overstatedSpendEliminatedDecimal,
        totalIncomeDecimal: res.summary.totalIncomeDecimal,
      },
      exportedOutput,
    };
    if (args.includeMarkdownCertificate) {
      payload.markdownCertificate = exportMarkdownCertificate(res, { lang: 'en' });
    }
    return payload;
  }

  if (name === 'detect_cross_account_transfers_and_refunds') {
    const inputs = resolveInputsFromArgs(args);
    const res = reconcileStatements(inputs, {
      transferWindowHours: args.transferWindowHours,
      refundWindowDays: args.refundWindowDays,
    });

    const transfers = res.entries
      .filter((e) => e.kind === 'transfer')
      .map((e) => ({
        date: e.dateIso,
        fromAccount: e.primaryAccount,
        toAccount: e.counterAccount,
        amountDecimal: formatMinorToDecimal(e.transferMinor),
        currency: e.currency,
        status: e.reconcileStatus,
        fitid: e.fitid,
      }));

    const refunds = res.entries
      .filter((e) => e.kind === 'refund')
      .map((e) => ({
        date: e.dateIso,
        payee: e.payee,
        creditedCategory: e.counterAccount,
        amountDecimal: formatMinorToDecimal(e.signedMinor),
        currency: e.currency,
        linkedExpenseFitid: e.linkedExpenseFitid,
        status: e.reconcileStatus,
      }));

    return {
      certificateId: res.certificateId,
      transferPairsMatched: res.transferPairsMatched,
      refundsLinkedCount: res.refundsLinkedCount,
      naiveRawOutflowDecimal: res.summary.naiveRawOutflowDecimal,
      grossExpenseDecimal: res.summary.grossExpenseDecimal,
      netExpenseDecimal: res.summary.netExpenseDecimal,
      overstatedSpendEliminatedDecimal: res.summary.overstatedSpendEliminatedDecimal,
      transfers,
      refunds,
    };
  }

  if (name === 'audit_double_entry_ledger_balance') {
    let text = args.ledgerText;
    let fname = args.filename || 'ledger.bean';
    if ((text === undefined || text === null) && args.filePath) {
      const abs = path.resolve(String(args.filePath));
      text = fs.readFileSync(abs, 'utf8');
      fname = args.filename || path.basename(abs);
    }
    if (typeof text !== 'string') {
      throw new Error('Provide ledgerText or filePath to audit.');
    }
    return auditPlainTextLedger(text, fname);
  }

  if (name === 'generate_deterministic_ofx_fitids') {
    const acct = args.account || 'Assets:Bank:Primary';
    const cur = (args.currency || 'USD').toUpperCase();
    const seen = new Map();
    const generated = [];

    for (const item of args.items || []) {
      const dt = normalizeDateTime(item.date);
      if (!dt) throw new Error(`Invalid transaction date: ${item.date}`);
      const minor = parseAmountToMinor(item.amount);
      if (minor === null) throw new Error(`Invalid transaction amount: ${item.amount}`);

      const baseKey = [
        acct,
        dt.ofxTimestamp,
        minor.toString(),
        cur,
        String(item.payee || '').trim().toLowerCase(),
        String(item.orderRef || '').trim(),
      ].join('|');
      const occ = (seen.get(baseKey) || 0) + 1;
      seen.set(baseKey, occ);
      const fitid = `LB${sha256Hex(`${baseKey}#${occ}`).slice(0, 22).toUpperCase()}`;

      generated.push({
        dateIso: dt.dateIso,
        ofxTimestamp: dt.ofxTimestamp,
        payee: item.payee,
        amountMinor: minor.toString(),
        amountDecimal: formatMinorToDecimal(minor),
        currency: cur,
        occurrence: occ,
        fitid,
      });
    }

    return {
      account: acct,
      currency: cur,
      count: generated.length,
      items: generated,
    };
  }

  throw new Error(`Unknown tool: ${name}`);
}

export function createJsonRpcHandler() {
  return async function handleMessage(msg) {
    if (!msg || typeof msg !== 'object' || !msg.method) return null;
    const { id, method, params } = msg;

    if (id === undefined || id === null) return null;

    try {
      if (method === 'initialize') {
        return {
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion: params?.protocolVersion || '2024-11-05',
            capabilities: { tools: {}, prompts: {}, resources: {} },
            serverInfo: { name: 'ledgerbridge-mcp', version: SERVER_VERSION },
            instructions: SERVER_INSTRUCTIONS,
          },
        };
      }
      if (method === 'ping' || method === 'logging/setLevel') {
        return { jsonrpc: '2.0', id, result: {} };
      }
      if (method === 'tools/list') {
        return { jsonrpc: '2.0', id, result: { tools: TOOLS } };
      }
      if (method === 'prompts/list') {
        return { jsonrpc: '2.0', id, result: { prompts: PROMPTS } };
      }
      if (method === 'prompts/get') {
        const promptName = params?.name;
        const found = PROMPTS.find((p) => p.name === promptName);
        if (!found) {
          return {
            jsonrpc: '2.0',
            id,
            error: { code: -32602, message: `Unknown prompt: ${promptName}` },
          };
        }
        const targetPath = params?.arguments?.filePath || './statements.csv';
        const userText =
          promptName === 'yearend-multi-statement-closing'
            ? `Use reconcile_and_convert_statements on "${targetPath}" with includeMarkdownCertificate=true to deduplicate cross-account transfers, net partial refunds, and output a zero-sum Beancount ledger.`
            : `Use audit_double_entry_ledger_balance on "${targetPath}" to verify that every transaction satisfies exact BigInt zero-sum balance.`;
        return {
          jsonrpc: '2.0',
          id,
          result: {
            description: found.description,
            messages: [{ role: 'user', content: { type: 'text', text: userText } }],
          },
        };
      }
      if (method === 'resources/list') {
        return { jsonrpc: '2.0', id, result: { resources: RESOURCES } };
      }
      if (method === 'resources/read') {
        const uri = params?.uri;
        const meta = RESOURCES.find((r) => r.uri === uri);
        if (!meta || !(uri in RESOURCE_CONTENTS)) {
          return {
            jsonrpc: '2.0',
            id,
            error: { code: -32602, message: `Unknown resource URI: ${uri}` },
          };
        }
        return {
          jsonrpc: '2.0',
          id,
          result: {
            contents: [{ uri: meta.uri, mimeType: meta.mimeType, text: RESOURCE_CONTENTS[uri] }],
          },
        };
      }
      if (method === 'resources/templates/list') {
        return { jsonrpc: '2.0', id, result: { resourceTemplates: [] } };
      }
      if (method === 'tools/call') {
        const toolName = params?.name;
        const toolArgs = params?.arguments || {};
        const output = await executeTool(toolName, toolArgs);
        return {
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: JSON.stringify(output, null, 2) }],
          },
        };
      }
      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `Method not found: ${method}` },
      };
    } catch (err) {
      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32000, message: err?.message || String(err) },
      };
    }
  };
}

export function startStdioServer(stdin = process.stdin, stdout = process.stdout) {
  const handle = createJsonRpcHandler();
  let buffer = Buffer.alloc(0);
  let processing = false;

  async function processBuffer() {
    if (processing) return;
    processing = true;
    try {
      while (buffer.length > 0) {
        let trimIdx = 0;
        while (
          trimIdx < buffer.length &&
          (buffer[trimIdx] === 13 || buffer[trimIdx] === 10 || buffer[trimIdx] === 32 || buffer[trimIdx] === 9)
        ) {
          trimIdx += 1;
        }
        if (trimIdx > 0) {
          buffer = buffer.subarray(trimIdx);
          if (buffer.length === 0) return;
        }

        const headStr = buffer.subarray(0, Math.min(buffer.length, 64)).toString('utf8');
        if (/^Content-Length:/i.test(headStr)) {
          const sepIdx = buffer.indexOf('\r\n\r\n');
          if (sepIdx === -1) return;
          const headerText = buffer.subarray(0, sepIdx).toString('utf8');
          const m = headerText.match(/Content-Length:\s*(\d+)/i);
          if (!m) {
            buffer = Buffer.alloc(0);
            return;
          }
          const len = Number(m[1]);
          const bodyStart = sepIdx + 4;
          if (buffer.length < bodyStart + len) return;
          const bodyBuf = buffer.subarray(bodyStart, bodyStart + len);
          buffer = buffer.subarray(bodyStart + len);
          const msg = JSON.parse(bodyBuf.toString('utf8'));
          const reply = await handle(msg);
          if (reply) {
            const payload = Buffer.from(JSON.stringify(reply), 'utf8');
            stdout.write(`Content-Length: ${payload.length}\r\n\r\n`);
            stdout.write(payload);
          }
        } else {
          const nlIdx = buffer.indexOf('\n');
          if (nlIdx === -1) return;
          const line = buffer.subarray(0, nlIdx).toString('utf8').trim();
          buffer = buffer.subarray(nlIdx + 1);
          if (!line) continue;
          const msg = JSON.parse(line);
          const reply = await handle(msg);
          if (reply) stdout.write(`${JSON.stringify(reply)}\n`);
        }
      }
    } finally {
      processing = false;
    }
  }

  stdin.on('data', (chunk) => {
    const bufChunk = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, 'utf8');
    buffer = Buffer.concat([buffer, bufChunk]);
    void processBuffer();
  });
}
