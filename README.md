# `ledgerbridge-mcp` — Offline Multi-Bank, Alipay (`GB18030`) & WeChat Statement Reconciler + `OFX 2.2` / `Beancount` / `YNAB` MCP Server, CLI & GitHub Action

[![z121245017-ai/ledgerbridge-mcp MCP server](https://glama.ai/mcp/servers/z121245017-ai/ledgerbridge-mcp/badges/score.svg)](https://glama.ai/mcp/servers/z121245017-ai/ledgerbridge-mcp)

> - **Interactive Browser Sandbox (6 Tools, Zero Upload)**: **[https://z121245017-ai.github.io/try/](https://z121245017-ai.github.io/try/)** — Test NovaCraft's in-browser `BigInt`, SQL/CSV, and binary engines with `connect-src 'none'` network isolation.
> - **Open-Core Edition Split**: This MIT repo provides the full local CLI, `stdio` MCP server, and `@v1` GitHub Action; the **LedgerBridge Pro** air-gapped single-file HTML reconciler is included in the **8-in-1 Offline Developer Suite**.
> - **Self-Serve Commercial Checkout**: Unlock the **8-in-1 Offline Developer Suite (`$29.00`)** or individual studios (`$6.90–$9.90`) via Base `USDC` / BSC `USDT` at **[https://z121245017-ai.github.io/try/](https://z121245017-ai.github.io/try/)**.

Zero-dependency, 100% offline **Model Context Protocol (`MCP`) Server**, **CLI**, and **GitHub Action** enabling AI coding and finance agents (Claude Desktop, Claude Code, Cursor, Windsurf, Antigravity) and pull-request CI pipelines to deterministically reconcile **Chase / Amex / Revolut / Wise / CMB bank CSVs**, **Alipay (`GB18030` 24-line header) CSVs**, **WeChat Pay CSVs** (including embedded `已部分退款(¥X.XX)` statuses), and **copy-pasted PDF statement text** using exact **`BigInt` integer-cent math** (`0` IEEE-754 floating-point drift)—deduplicating cross-account credit card repayments and wallet withdrawals, netting full/partial refunds, and exporting lossless **`OFX 2.2` XML**, **`Beancount` (`.bean`)**, **`hledger` (`.journal`)**, **`YNAB` Import `.csv`**, and **`QIF`**.

## MCP Tools Exposed (`stdio`)

| Tool | Purpose | Safety Annotations |
| :--- | :--- | :--- |
| `reconcile_and_convert_statements` | Parses one or more bank CSVs, Alipay (`GB18030` / UTF-8) CSVs, WeChat Pay CSVs, or pasted PDF statement blocks offline, deduplicates `0–48h` cross-account transfers, nets `30d` partial/full refunds, proves `SUM(postings) === 0`, and exports `ofx`, `beancount`, `hledger`, `ynab`, `qif`, or `csv`. | `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: false` |
| `detect_cross_account_transfers_and_refunds` | Inspects multi-account statement inputs to report matched cross-account transfer pairs (`Assets <-> Liabilities` / `Wallet <-> Bank`), linked refund adjustments, and exact `BigInt` **Naive Outflow vs Gross Spend vs True Net Spend**. | `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: false` |
| `audit_double_entry_ledger_balance` | Audits `Beancount` (`.bean`) or `hledger` (`.journal`) ledger text offline to verify that every transaction's explicit postings sum to `0` minor units per currency without floating-point drift. | `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: false` |
| `generate_deterministic_ofx_fitids` | Computes deterministic SHA-256 `OFX 2.2` `<FITID>` keys (`LB<22HEX>`) for transaction lists so QuickBooks, Xero, Wave, and GnuCash never import duplicates while keeping identical same-day purchases distinct. | `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: false` |

## Quick Start (MCP Client & Local CLI)

```bash
# Start MCP server over stdio (supports both NDJSON and Content-Length framing)
npx -y github:z121245017-ai/ledgerbridge-mcp

# List MCP tool schemas from terminal
npx -y github:z121245017-ai/ledgerbridge-mcp --list

# Reconcile multiple bank / Alipay (GB18030) / WeChat files offline to Beancount or OFX 2.2
npx -y github:z121245017-ai/ledgerbridge-mcp --input ./alipay.csv --input ./cmb_debit.csv --export beancount --output ./2026.bean

# Audit a Beancount or hledger file for unbalanced postings (exits 2 if unbalanced)
npx -y github:z121245017-ai/ledgerbridge-mcp --audit-ledger ./books/2026.bean

# Invoke any MCP tool directly via --cli
npx -y github:z121245017-ai/ledgerbridge-mcp --cli generate_deterministic_ofx_fitids '{"account":"Assets:Bank:Chase","items":[{"date":"2026-11-15","amount":"-32.50","payee":"Starbucks"}]}'
```

### Claude Desktop / Cursor / Windsurf / Antigravity Config

```json
{
  "mcpServers": {
    "ledgerbridge": {
      "command": "npx",
      "args": ["-y", "github:z121245017-ai/ledgerbridge-mcp"]
    }
  }
}
```

### Docker (`node:22-alpine`, non-root `USER node`)

```bash
docker build -t ledgerbridge-mcp .
docker run -i --rm ledgerbridge-mcp
```

## GitHub Action (`z121245017-ai/ledgerbridge-mcp@v1`)

Enforce exact `BigInt` zero-cent trial-balance integrity across plain-text accounting repositories (`.bean`, `.beancount`, `.journal`, `.hledger`) and statement fixtures on every pull request:

```yaml
name: LedgerBridge Double-Entry Gate

on:
  pull_request:
    paths:
      - '**/*.bean'
      - '**/*.beancount'
      - '**/*.journal'
      - '**/*.csv'

permissions:
  contents: read

jobs:
  ledgerbridge:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - name: Verify zero-cent double-entry balance
        uses: z121245017-ai/ledgerbridge-mcp@v1
        with:
          paths: 'ledgers,fixtures'
          transfer-window-hours: '48'
```

## Accounting Fidelity & Format Matrix

| Capability | Deterministic Engine Guarantee | Downstream Software Compatibility |
| :--- | :--- | :--- |
| **Binary Encoding (`GB18030`)** | Automatic `TextDecoder('gb18030')` fallback + 24-line metadata stripper | Direct Alipay & Chinese bank `.csv` reads with `0` mojibake |
| **Cross-Account Transfers** | Pairs `Account A -X` & `Account B +X` within `0–48h` into `1` balanced `Transfer` | Eliminates inflated double-counted credit card & wallet spend |
| **Partial & Full Refunds** | Links `退款` / chargebacks + WeChat `已部分退款(¥X.XX)` to original purchase | Credits original `Expenses:*` category for exact **True Net Spend** |
| **OFX 2.2 Idempotency** | Deterministic SHA-256 `FITID` (`LB<22HEX>`) + same-day occurrence index | QuickBooks, Xero, Wave, GnuCash duplicate-safe import |
| **Plain-Text Accounting** | `BigInt` minor units (`SUM(postings) === 0n` verified per currency) | `Beancount`, `hledger`, `YNAB`, `QIF`, and BOM-prefixed Excel/WPS |

## Commercial Air-Gapped Browser Workbench & Multi-Account Closing Suite

Need a zero-install **Bilingual Air-Gapped Browser Workbench (`connect-src 'none'`)** for drag-and-drop multi-file statement reconciliation, interactive `OFX 2.2` / `Beancount` / `YNAB` / `QIF` tabs, BOM-prefixed Excel/WPS pivot tables, and `1080×1440` reconciliation sign-off cards without touching the command line?

Explore **LedgerBridge Pro Workbench** and our full offline engineering & finance utility catalog at **[https://z121245017-ai.github.io/](https://z121245017-ai.github.io/)**.

## Verification

```bash
npm test
```

## License

MIT License — `0` external npm dependencies, `0` network calls, `100%` local deterministic `BigInt` execution.
