import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createJsonRpcHandler, executeTool, auditPlainTextLedger } from '../src/mcpServer.mjs';
import { runGitHubAction } from '../bin/github-action.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const binMcp = path.resolve(__dirname, '..', 'bin', 'ledgerbridge-mcp.mjs');

function runStdioFramingProbe(framing = 'ndjson', requests = []) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [binMcp], { stdio: ['pipe', 'pipe', 'pipe'] });
    let buf = Buffer.alloc(0);
    const replies = [];

    child.on('error', reject);
    child.stdout.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      while (buf.length > 0) {
        if (framing === 'content-length') {
          const sep = buf.indexOf('\r\n\r\n');
          if (sep === -1) break;
          const m = buf.subarray(0, sep).toString('utf8').match(/Content-Length:\s*(\d+)/i);
          if (!m) break;
          const len = Number(m[1]);
          if (buf.length < sep + 4 + len) break;
          const json = buf.subarray(sep + 4, sep + 4 + len).toString('utf8');
          buf = buf.subarray(sep + 4 + len);
          replies.push(JSON.parse(json));
        } else {
          const nl = buf.indexOf('\n');
          if (nl === -1) break;
          const line = buf.subarray(0, nl).toString('utf8').trim();
          buf = buf.subarray(nl + 1);
          if (line) replies.push(JSON.parse(line));
        }
      }
      const expected = requests.filter((r) => r.id !== undefined).length;
      if (replies.length >= expected) {
        child.stdin.end();
        child.kill('SIGTERM');
        resolve(replies);
      }
    });

    for (const req of requests) {
      const s = JSON.stringify(req);
      if (framing === 'content-length') {
        const b = Buffer.from(s, 'utf8');
        child.stdin.write(`Content-Length: ${b.length}\r\n\r\n`);
        child.stdin.write(b);
      } else {
        child.stdin.write(`${s}\n`);
      }
    }
  });
}

test('01. MCP stdio server supports NDJSON framing for initialize, tools/list, prompts/list, resources/list', async () => {
  const replies = await runStdioFramingProbe('ndjson', [
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05' } },
    { jsonrpc: '2.0', method: 'notifications/initialized', params: {} },
    { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} },
    { jsonrpc: '2.0', id: 3, method: 'prompts/list', params: {} },
    { jsonrpc: '2.0', id: 4, method: 'resources/list', params: {} },
  ]);
  assert.equal(replies.length, 4);
  assert.equal(replies[0].result.serverInfo.name, 'ledgerbridge-mcp');
  assert.ok(replies[0].result.instructions.length >= 60);
  assert.equal(replies[1].result.tools.length, 4);
  assert.equal(replies[2].result.prompts.length, 2);
  assert.equal(replies[3].result.resources.length, 1);
});

test('02. MCP stdio server supports Content-Length framing cleanly', async () => {
  const replies = await runStdioFramingProbe('content-length', [
    { jsonrpc: '2.0', id: 10, method: 'initialize', params: { protocolVersion: '2024-11-05' } },
    { jsonrpc: '2.0', id: 11, method: 'tools/list', params: {} },
  ]);
  assert.equal(replies.length, 2);
  assert.equal(replies[0].id, 10);
  assert.equal(replies[1].result.tools.length, 4);
});

test('03. reconcile_and_convert_statements deduplicates cross-account transfers and nets partial refunds', async () => {
  const res = await executeTool('reconcile_and_convert_statements', {
    statements: [
      {
        filename: 'cmb_debit.csv',
        content: '交易日期,收入,支出,交易备注\n2026-11-18,,5000.00,偿还信用卡\n2026-11-19,,50.00,星巴克咖啡\n',
      },
      {
        filename: 'cmb_credit.csv',
        content:
          '交易日期,收入,支出,交易备注\n2026-11-16,,399.00,京东数码\n2026-11-17,80.00,,京东数码退款\n2026-11-18,5000.00,,信用卡还款入账\n',
      },
    ],
    exportFormat: 'ofx',
    includeMarkdownCertificate: true,
  });

  assert.equal(res.doubleEntryProof.verified, true);
  assert.equal(res.transferPairsMatched, 1);
  assert.equal(res.refundsLinkedCount, 1);
  assert.equal(res.summary.netExpenseDecimal, '369.00');
  assert.match(res.exportedOutput, /<BANKTRANLIST>/);
  assert.match(res.markdownCertificate, /True Net Spend/);
});

test('04. detect_cross_account_transfers_and_refunds reports exact transfer pairs and WeChat embedded partial refunds', async () => {
  const wechat = [
    '微信支付账单明细',
    '交易时间,交易类型,交易对方,商品,收/支,金额(元),支付方式,当前状态,交易单号,商户单号,备注',
    '2026-11-12 20:00:00,商户消费,拼多多,护眼台灯,支出,¥180.00,零钱,已部分退款(¥45.00),4201,PDD01,""',
  ].join('\n');

  const res = await executeTool('detect_cross_account_transfers_and_refunds', { content: wechat });
  assert.equal(res.refundsLinkedCount, 1);
  assert.equal(res.grossExpenseDecimal, '180.00');
  assert.equal(res.netExpenseDecimal, '135.00');
});

test('05. audit_double_entry_ledger_balance detects unbalanced Beancount transactions with 1-cent precision', async () => {
  const cleanLedger = [
    '2026-11-15 * "Starbucks" "Latte"',
    '  Assets:Bank:Checking   -6.50 USD',
    '  Expenses:Food:Coffee    6.50 USD',
  ].join('\n');
  const okAudit = await executeTool('audit_double_entry_ledger_balance', { ledgerText: cleanLedger });
  assert.equal(okAudit.verified, true);
  assert.equal(okAudit.transactionsChecked, 1);

  const driftedLedger = [
    '2026-11-15 * "Starbucks" "Drifted"',
    '  Assets:Bank:Checking   -6.50 USD',
    '  Expenses:Food:Coffee    6.49 USD',
  ].join('\n');
  const badAudit = auditPlainTextLedger(driftedLedger, 'drifted.bean');
  assert.equal(badAudit.verified, false);
  assert.equal(badAudit.unbalancedCount, 1);
  assert.equal(badAudit.unbalancedTransactions[0].residualDecimal, '-0.01');
});

test('06. generate_deterministic_ofx_fitids guarantees idempotency while separating same-day identical purchases', async () => {
  const out = await executeTool('generate_deterministic_ofx_fitids', {
    account: 'Assets:Bank:Chase',
    currency: 'USD',
    items: [
      { date: '2026-11-15 08:30:00', amount: '-5.75', payee: 'Blue Bottle Coffee' },
      { date: '2026-11-15 08:30:00', amount: '-5.75', payee: 'Blue Bottle Coffee' },
    ],
  });
  assert.equal(out.count, 2);
  assert.notEqual(out.items[0].fitid, out.items[1].fitid);
  assert.match(out.items[0].fitid, /^LB[0-9A-F]{22}$/);
});

test('07. JSON-RPC handler serves prompts/get and resources/read cleanly', async () => {
  const handle = createJsonRpcHandler();
  const promptReply = await handle({
    jsonrpc: '2.0',
    id: 21,
    method: 'prompts/get',
    params: { name: 'yearend-multi-statement-closing', arguments: { filePath: './nov.csv' } },
  });
  assert.ok(promptReply.result.messages[0].content.text.includes('./nov.csv'));

  const resReply = await handle({
    jsonrpc: '2.0',
    id: 22,
    method: 'resources/read',
    params: { uri: 'ledgerbridge://spec/reconciliation-rules' },
  });
  assert.ok(resReply.result.contents[0].text.includes('BigInt'));
});

test('08. CLI supports --version, --list, --cli, and --audit-ledger exit code 2 on drifted ledger', () => {
  const ver = execFileSync(process.execPath, [binMcp, '--version'], { encoding: 'utf8' }).trim();
  assert.equal(ver, '1.0.0');

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lbr-mcp-cli-'));
  try {
    const badBean = path.join(tmp, 'bad.bean');
    fs.writeFileSync(badBean, '2026-11-01 * "X" "Y"\n  Assets:Cash  -10.00 USD\n  Expenses:Misc  9.99 USD\n', 'utf8');
    let code = 0;
    try {
      execFileSync(process.execPath, [binMcp, '--audit-ledger', badBean], { stdio: 'pipe' });
    } catch (e) {
      code = e.status;
    }
    assert.equal(code, 2);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('09. GitHub Action passes on balanced ledger & statement CSVs and blocks unbalanced ledgers', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lbr-gha-'));
  try {
    fs.writeFileSync(
      path.join(tmp, 'clean.bean'),
      '2026-11-10 * "Salary" "Payroll"\n  Assets:Bank:Checking  5000.00 USD\n  Income:Salary  -5000.00 USD\n',
      'utf8'
    );
    fs.writeFileSync(
      path.join(tmp, 'stmt.csv'),
      'Date,Description,Amount\n2026-11-12,GitHub,-4.00\n',
      'utf8'
    );

    process.env.INPUT_PATHS = '.';
    process.env.INPUT_EXPORT_OUTPUT_DIR = 'artifacts';
    const passReport = runGitHubAction({ workspaceRoot: tmp });
    assert.equal(passReport.passed, true);
    assert.equal(passReport.unbalancedFiles, 0);
    assert.ok(fs.existsSync(path.join(tmp, 'artifacts', 'reconciled.bean')));
    assert.ok(fs.existsSync(path.join(tmp, 'artifacts', 'reconciled.ofx')));

    fs.writeFileSync(
      path.join(tmp, 'broken.bean'),
      '2026-11-11 * "Broken" "Drift"\n  Assets:Bank:Checking  -20.00 USD\n  Expenses:Food  19.50 USD\n',
      'utf8'
    );
    delete process.env.INPUT_EXPORT_OUTPUT_DIR;
    const failReport = runGitHubAction({ workspaceRoot: tmp });
    assert.equal(failReport.passed, false);
    assert.equal(failReport.unbalancedFiles, 1);
  } finally {
    delete process.env.INPUT_PATHS;
    delete process.env.INPUT_EXPORT_OUTPUT_DIR;
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
