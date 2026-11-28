#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { reconcileStatements, exportBeancount, exportOfx22 } from '../src/engine.mjs';
import { auditPlainTextLedger } from '../src/mcpServer.mjs';

const LEDGER_EXTS = new Set(['.bean', '.beancount', '.journal', '.hledger']);
const STATEMENT_EXTS = new Set(['.csv']);

function readActionInput(name, fallback = '') {
  const envKey = `INPUT_${name.replace(/ /g, '_').toUpperCase()}`;
  const underscoreKey = `INPUT_${name.replace(/[- ]/g, '_').toUpperCase()}`;
  const val = process.env[envKey] ?? process.env[underscoreKey];
  return val !== undefined && String(val).trim() !== '' ? String(val).trim() : fallback;
}

function escapeCmdData(s) {
  return String(s ?? '')
    .replace(/%/g, '%25')
    .replace(/\r/g, '%0D')
    .replace(/\n/g, '%0A');
}

function escapeCmdProp(s) {
  return escapeCmdData(s).replace(/:/g, '%3A').replace(/,/g, '%2C');
}

function discoverFiles(specs, ignoreSet, workspaceRoot) {
  const found = [];
  const seen = new Set();

  function walk(absItem) {
    if (!fs.existsSync(absItem)) return;
    const st = fs.statSync(absItem);
    if (st.isFile()) {
      const resolved = path.resolve(absItem);
      if (!seen.has(resolved)) {
        seen.add(resolved);
        found.push(resolved);
      }
      return;
    }
    if (!st.isDirectory()) return;
    for (const d of fs.readdirSync(absItem, { withFileTypes: true })) {
      if (ignoreSet.has(d.name)) continue;
      const full = path.join(absItem, d.name);
      if (d.isDirectory()) {
        walk(full);
      } else if (d.isFile()) {
        const ext = path.extname(d.name).toLowerCase();
        if (LEDGER_EXTS.has(ext) || STATEMENT_EXTS.has(ext)) {
          const resolved = path.resolve(full);
          if (!seen.has(resolved)) {
            seen.add(resolved);
            found.push(resolved);
          }
        }
      }
    }
  }

  for (const rawSpec of specs) {
    walk(path.resolve(workspaceRoot, rawSpec));
  }
  return found.sort();
}

function writeGitHubOutputs(kv) {
  const outPath = process.env.GITHUB_OUTPUT;
  if (!outPath) return;
  const lines = [];
  for (const [k, v] of Object.entries(kv)) {
    const str = String(v ?? '');
    if (str.includes('\n')) {
      const delim = 'EOF_LEDGERBRIDGE_OUT';
      lines.push(`${k}<<${delim}`, str, delim);
    } else {
      lines.push(`${k}=${str}`);
    }
  }
  fs.appendFileSync(outPath, lines.join('\n') + '\n', 'utf8');
}

function writeStepSummary(md) {
  const sumPath = process.env.GITHUB_STEP_SUMMARY;
  if (!sumPath) return;
  fs.appendFileSync(sumPath, md + '\n', 'utf8');
}

export function runGitHubAction({ workspaceRoot = process.env.GITHUB_WORKSPACE || process.cwd() } = {}) {
  const rawPaths = readActionInput('paths', '.');
  const transferWindowHours = Number(readActionInput('transfer-window-hours', '48'));
  const refundWindowDays = Number(readActionInput('refund-window-days', '30'));
  const exportOutputDir = readActionInput('export-output-dir', '');
  const ignoreRaw = readActionInput('ignore', 'node_modules,.git,dist,build,coverage,vendor');

  const ignoreSet = new Set(
    ignoreRaw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  );
  const specs = rawPaths
    .split(/[\n,\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const files = discoverFiles(specs, ignoreSet, workspaceRoot);
  const ledgerFiles = files.filter((f) => LEDGER_EXTS.has(path.extname(f).toLowerCase()));
  const statementFiles = files.filter((f) => STATEMENT_EXTS.has(path.extname(f).toLowerCase()));

  const fileReports = [];
  let unbalancedFiles = 0;

  // 1. Audit plain-text ledger files (.bean, .beancount, .journal, .hledger)
  for (const absFile of ledgerFiles) {
    const relFile = path.relative(workspaceRoot, absFile) || path.basename(absFile);
    const rawText = fs.readFileSync(absFile, 'utf8');
    const audit = auditPlainTextLedger(rawText, relFile);
    if (!audit.verified) {
      unbalancedFiles += 1;
      for (const u of audit.unbalancedTransactions) {
        process.stdout.write(
          `::error file=${escapeCmdProp(relFile)},line=${u.line},title=UNBALANCED_DOUBLE_ENTRY::${escapeCmdData(
            `Transaction on ${u.date} (${u.header}) has non-zero residual ${u.residualDecimal} ${u.currency}`
          )}\n`
        );
      }
    }
    fileReports.push({
      file: relFile,
      kind: 'ledger',
      status: audit.verified ? 'PASS' : 'BLOCKED',
      checkedCount: audit.transactionsChecked,
      unbalancedCount: audit.unbalancedCount,
    });
  }

  // 2. Reconcile statement CSV batch (if present)
  let statementReconciliation = null;
  if (statementFiles.length > 0) {
    const descriptors = statementFiles.map((absFile) => ({
      filename: path.basename(absFile),
      bytes: new Uint8Array(fs.readFileSync(absFile)),
    }));
    const rec = reconcileStatements(descriptors, { transferWindowHours, refundWindowDays });
    if (!rec.doubleEntryProof.verified) {
      unbalancedFiles += 1;
    }
    statementReconciliation = {
      certificateId: rec.certificateId,
      statementCount: statementFiles.length,
      reconciledEntryCount: rec.reconciledEntryCount,
      transferPairsMatched: rec.transferPairsMatched,
      refundsLinkedCount: rec.refundsLinkedCount,
      netExpenseDecimal: rec.summary.netExpenseDecimal,
      verified: rec.doubleEntryProof.verified,
    };

    if (exportOutputDir) {
      const destDir = path.resolve(workspaceRoot, exportOutputDir);
      fs.mkdirSync(destDir, { recursive: true });
      fs.writeFileSync(path.join(destDir, 'reconciled.bean'), exportBeancount(rec), 'utf8');
      fs.writeFileSync(path.join(destDir, 'reconciled.ofx'), exportOfx22(rec), 'utf8');
    }

    for (const absFile of statementFiles) {
      const relFile = path.relative(workspaceRoot, absFile) || path.basename(absFile);
      fileReports.push({
        file: relFile,
        kind: 'statement_csv',
        status: rec.doubleEntryProof.verified ? 'PASS' : 'BLOCKED',
        checkedCount: rec.reconciledEntryCount,
        unbalancedCount: rec.doubleEntryProof.unbalancedTransactionCount,
      });
    }
  }

  const passed = unbalancedFiles === 0;
  const summaryPayload = {
    scannedFiles: files.length,
    unbalancedFiles,
    passed,
    files: fileReports,
    statementReconciliation,
  };

  writeGitHubOutputs({
    'scanned-files': String(files.length),
    'unbalanced-files': String(unbalancedFiles),
    passed: String(passed),
    'report-json': JSON.stringify(summaryPayload),
  });

  const mdRows =
    fileReports.length > 0
      ? fileReports
          .map(
            (r) =>
              `| \`${r.file}\` | ${r.kind} | **${r.status}** | ${r.checkedCount} | ${r.unbalancedCount} |`
          )
          .join('\n')
      : '| *(no ledger or statement files matched)* | — | **PASS** | 0 | 0 |';

  writeStepSummary(
    [
      `## LedgerBridge Double-Entry CI Gate — ${passed ? 'PASS' : 'BLOCKED'}`,
      '',
      '| File | Kind | Verdict | Checked | Unbalanced |',
      '| :--- | :--- | :--- | ---: | ---: |',
      mdRows,
      '',
    ].join('\n')
  );

  return summaryPayload;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const report = runGitHubAction();
  console.log(JSON.stringify(report, null, 2));
  process.exit(report.passed ? 0 : 1);
}
