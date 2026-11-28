#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import {
  reconcileStatements,
  exportOfx22,
  exportBeancount,
  exportHledger,
  exportYnabCsv,
  exportQif,
  exportMasterCsv,
} from '../src/engine.mjs';
import {
  SERVER_VERSION,
  TOOLS,
  auditPlainTextLedger,
  executeTool,
  startStdioServer,
} from '../src/mcpServer.mjs';

const args = process.argv.slice(2);

if (args.includes('--help') || args.includes('-h')) {
  console.log(
    [
      `ledgerbridge-mcp v${SERVER_VERSION} — Offline Multi-Bank / Alipay (GB18030) / WeChat Reconciler MCP Server & CLI`,
      '',
      'Usage:',
      '  ledgerbridge-mcp                                                     Start MCP stdio server (NDJSON + Content-Length)',
      '  ledgerbridge-mcp --list                                              List MCP tool schemas',
      '  ledgerbridge-mcp --cli <tool> [jsonArgs]                             Invoke one MCP tool directly and print JSON',
      '  ledgerbridge-mcp --input <f1> [--input <f2>] [--export <fmt>] [-o f] Reconcile statements offline',
      '  ledgerbridge-mcp --audit-ledger <file.bean> [--json]                 Verify BigInt zero-sum ledger balance (exits 2 if unbalanced)',
      '  ledgerbridge-mcp --version                                           Print version',
      '',
    ].join('\n')
  );
  process.exit(0);
}

if (args.includes('--version') || args.includes('-v')) {
  console.log(SERVER_VERSION);
  process.exit(0);
}

if (args.includes('--list')) {
  console.log(JSON.stringify(TOOLS, null, 2));
  process.exit(0);
}

const cliIdx = args.indexOf('--cli');
if (cliIdx !== -1) {
  const toolName = args[cliIdx + 1];
  const rawJson = args[cliIdx + 2] || '{}';
  if (!toolName) {
    console.error('Missing tool name after --cli');
    process.exit(1);
  }
  let parsed;
  try {
    parsed = JSON.parse(rawJson);
  } catch (err) {
    console.error(`Invalid JSON arguments: ${err.message}`);
    process.exit(1);
  }
  executeTool(toolName, parsed)
    .then((res) => {
      console.log(JSON.stringify(res, null, 2));
    })
    .catch((err) => {
      console.error(err?.message || String(err));
      process.exit(1);
    });
} else if (args.includes('--audit-ledger')) {
  const idx = args.indexOf('--audit-ledger');
  const file = args[idx + 1] || '';
  const jsonOut = args.includes('--json');
  if (!file) {
    console.error('Missing path after --audit-ledger');
    process.exit(1);
  }
  const abs = path.resolve(file);
  const report = auditPlainTextLedger(fs.readFileSync(abs, 'utf8'), path.basename(abs));
  if (jsonOut) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(`[LedgerBridge] ${report.filename} · Status: ${report.status} · Checked: ${report.transactionsChecked}`);
  }
  process.exit(report.verified ? 0 : 2);
} else if (args.includes('--input') || args.includes('-i')) {
  const inputs = [];
  let exportFmt = 'beancount';
  let outputFile = '';
  let jsonOut = false;

  for (let i = 0; i < args.length; i += 1) {
    const a = args[i];
    if (a === '--input' || a === '-i') inputs.push(args[++i] || '');
    else if (a === '--export' || a === '-f') exportFmt = (args[++i] || 'beancount').toLowerCase();
    else if (a === '--output' || a === '-o') outputFile = args[++i] || '';
    else if (a === '--json') jsonOut = true;
  }

  try {
    const descriptors = inputs.filter(Boolean).map((p) => {
      const abs = path.resolve(p);
      return { filename: path.basename(abs), bytes: new Uint8Array(fs.readFileSync(abs)) };
    });
    const res = reconcileStatements(descriptors);
    let rendered = '';
    if (exportFmt === 'ofx') rendered = exportOfx22(res);
    else if (exportFmt === 'hledger') rendered = exportHledger(res);
    else if (exportFmt === 'ynab') rendered = exportYnabCsv(res);
    else if (exportFmt === 'qif') rendered = exportQif(res);
    else if (exportFmt === 'csv') rendered = exportMasterCsv(res, { lang: 'en' });
    else rendered = exportBeancount(res);

    if (outputFile) {
      const absOut = path.resolve(outputFile);
      fs.mkdirSync(path.dirname(absOut), { recursive: true });
      fs.writeFileSync(absOut, rendered, 'utf8');
    }
    if (jsonOut) {
      console.log(
        JSON.stringify(
          {
            certificateId: res.certificateId,
            doubleEntryVerified: res.doubleEntryProof.verified,
            transferPairsMatched: res.transferPairsMatched,
            refundsLinkedCount: res.refundsLinkedCount,
            netExpenseDecimal: res.summary.netExpenseDecimal,
          },
          null,
          2
        )
      );
    } else if (!outputFile) {
      process.stdout.write(rendered);
    } else {
      console.log(
        `[LedgerBridge] Exported ${exportFmt} (${res.reconciledEntryCount} entries, Net Spend=${res.summary.netExpenseFormatted}, cert=${res.certificateId})`
      );
    }
  } catch (err) {
    console.error(err?.message || String(err));
    process.exit(1);
  }
} else {
  startStdioServer();
}
