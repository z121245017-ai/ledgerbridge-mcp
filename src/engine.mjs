/**
 * LedgerBridge Core Engine (`ledgerbridge_engine.mjs`)
 * Zero-dependency, 100% offline integer-cent (`BigInt`) multi-bank, Alipay (GB18030),
 * WeChat Pay, and pasted PDF statement reconciler, cross-account transfer deduplicator,
 * full/partial refund netter, and lossless 5-format double-entry converter:
 *   1. OFX 2.2 XML (deterministic SHA-256 FITID)
 *   2. Beancount (.bean) & hledger (.journal)
 *   3. YNAB Official Import CSV (Date,Payee,Memo,Outflow,Inflow)
 *   4. QIF (!Type:Bank / !Type:CCard)
 *   5. BOM-prefixed Excel/WPS Master Reconciliation Table (.csv) + Markdown Certificate
 *
 * Isomorphic: runs identically in air-gapped Browser (`connect-src 'none'`) and Node.js >= 20.
 */

// ---------------------------------------------------------------------------
// 1. Pure-JS RFC 6234 SHA-256 (Synchronous in Browser + Node.js)
// ---------------------------------------------------------------------------

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

const UTF8_ENCODER = new TextEncoder();

export function toUtf8Bytes(input) {
  if (input instanceof Uint8Array) return input;
  return UTF8_ENCODER.encode(String(input ?? ''));
}

export function bytesToHex(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

export function sha256Bytes(input) {
  const msg = toUtf8Bytes(input);
  const bitLenHi = Math.floor((msg.length * 8) / 0x100000000);
  const bitLenLo = (msg.length * 8) >>> 0;
  const padLen = ((msg.length + 9 + 63) & ~63);
  const buf = new Uint8Array(padLen);
  buf.set(msg, 0);
  buf[msg.length] = 0x80;
  const dv = new DataView(buf.buffer);
  dv.setUint32(padLen - 8, bitLenHi, false);
  dv.setUint32(padLen - 4, bitLenLo, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  for (let offset = 0; offset < padLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = dv.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
      const x0 = w[i - 15];
      const s0 = ((x0 >>> 7) | (x0 << 25)) ^ ((x0 >>> 18) | (x0 << 14)) ^ (x0 >>> 3);
      const x1 = w[i - 2];
      const s1 = ((x1 >>> 17) | (x1 << 15)) ^ ((x1 >>> 19) | (x1 << 13)) ^ (x1 >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i += 1) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  const out = new Uint8Array(32);
  const outDv = new DataView(out.buffer);
  outDv.setUint32(0, h0, false);
  outDv.setUint32(4, h1, false);
  outDv.setUint32(8, h2, false);
  outDv.setUint32(12, h3, false);
  outDv.setUint32(16, h4, false);
  outDv.setUint32(20, h5, false);
  outDv.setUint32(24, h6, false);
  outDv.setUint32(28, h7, false);
  return out;
}

export function sha256Hex(input) {
  return bytesToHex(sha256Bytes(input));
}

// ---------------------------------------------------------------------------
// 2. Binary Encoding Auto-Decoder (UTF-8 + Automatic GB18030 Fallback)
// ---------------------------------------------------------------------------

export function decodeStatementBytes(input) {
  if (typeof input === 'string') {
    const hasBom = input.charCodeAt(0) === 0xfeff;
    return {
      text: hasBom ? input.slice(1) : input,
      encoding: hasBom ? 'utf-8-bom' : 'utf-8',
    };
  }
  let u8;
  if (input instanceof Uint8Array) {
    u8 = input;
  } else if (input instanceof ArrayBuffer) {
    u8 = new Uint8Array(input);
  } else if (ArrayBuffer.isView(input)) {
    u8 = new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  } else {
    return { text: String(input ?? ''), encoding: 'utf-8' };
  }

  if (u8.length >= 3 && u8[0] === 0xef && u8[1] === 0xbb && u8[2] === 0xbf) {
    return {
      text: new TextDecoder('utf-8').decode(u8.subarray(3)),
      encoding: 'utf-8-bom',
    };
  }
  if (u8.length >= 2 && u8[0] === 0xff && u8[1] === 0xfe) {
    return {
      text: new TextDecoder('utf-16le').decode(u8.subarray(2)),
      encoding: 'utf-16le',
    };
  }
  if (u8.length >= 2 && u8[0] === 0xfe && u8[1] === 0xff) {
    return {
      text: new TextDecoder('utf-16be').decode(u8.subarray(2)),
      encoding: 'utf-16be',
    };
  }

  try {
    const utf8Text = new TextDecoder('utf-8', { fatal: true }).decode(u8);
    return { text: utf8Text, encoding: 'utf-8' };
  } catch {
    const gbText = new TextDecoder('gb18030').decode(u8);
    return { text: gbText, encoding: 'gb18030' };
  }
}

// ---------------------------------------------------------------------------
// 3. Exact BigInt Minor-Unit Arithmetic (ZERO IEEE-754 Float Operations!)
// ---------------------------------------------------------------------------

export function parseAmountToMinor(raw, scale = 2) {
  if (typeof raw === 'bigint') return raw;
  if (raw === null || raw === undefined) return null;
  let s = String(raw).trim();
  if (!s || s === '-' || s === '--' || s === '/' || s === 'N/A') return null;

  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1).trim();
  }

  // Strip currency codes/symbols, tabs, spaces, and thousands commas
  s = s
    .replace(/(?:CNY|RMB|USD|EUR|GBP|HKD|JPY|CAD|AUD|SGD|CHF)/gi, '')
    .replace(/[¥￥$€£,\s\u00a0\t]/g, '');

  if (s.startsWith('-')) {
    negative = !negative;
    s = s.slice(1);
  } else if (s.startsWith('+')) {
    s = s.slice(1);
  }
  if (s.endsWith('-')) {
    negative = !negative;
    s = s.slice(0, -1);
  }

  if (!/^\d+(?:\.\d+)?$/.test(s)) {
    return null;
  }

  const parts = s.split('.');
  const intPart = parts[0] || '0';
  const fracRaw = parts[1] || '';

  const paddedFrac = fracRaw.padEnd(scale + 1, '0');
  const mainFrac = paddedFrac.slice(0, scale);
  const roundDigit = Number(paddedFrac[scale] || '0');

  const factor = 10n ** BigInt(scale);
  let minor = BigInt(intPart) * factor + (scale > 0 ? BigInt(mainFrac || '0') : 0n);
  if (roundDigit >= 5) {
    minor += 1n;
  }

  if (minor === 0n) return 0n;
  return negative ? -minor : minor;
}

export function absBigInt(v) {
  return v < 0n ? -v : v;
}

export function formatMinorToDecimal(minor, { scale = 2, showPlus = false, absolute = false } = {}) {
  const val = BigInt(minor);
  const isNeg = val < 0n;
  const abs = isNeg ? -val : val;
  const factor = 10n ** BigInt(scale);
  const whole = abs / factor;
  const frac = abs % factor;
  const fracStr = scale > 0 ? `.${frac.toString().padStart(scale, '0')}` : '';
  if (absolute) {
    return `${whole.toString()}${fracStr}`;
  }
  const sign = isNeg ? '-' : showPlus && abs > 0n ? '+' : '';
  return `${sign}${whole.toString()}${fracStr}`;
}

export function formatMinorCurrency(minor, currency = 'CNY') {
  const cur = String(currency || 'CNY').toUpperCase();
  const sym = cur === 'CNY' || cur === 'RMB' ? '¥' : cur === 'USD' ? '$' : cur === 'EUR' ? '€' : cur === 'GBP' ? '£' : `${cur} `;
  const val = BigInt(minor);
  const isNeg = val < 0n;
  const absStr = formatMinorToDecimal(val, { absolute: true });
  const [w, f] = absStr.split('.');
  const withCommas = w.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${isNeg ? '-' : ''}${sym}${withCommas}${f !== undefined ? '.' + f : ''}`;
}

// ---------------------------------------------------------------------------
// 4. RFC 4180 CSV Parser & Serializer + Timestamp Normalizer
// ---------------------------------------------------------------------------

export function parseCsvRows(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  const len = text.length;

  for (let i = 0; i < len; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < len && text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (i + 1 < len && text[i + 1] === '\n') i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

export function serializeCsvRows(rows, { leadingBom = false } = {}) {
  const body = rows
    .map((r) =>
      r
        .map((cell) => {
          const s = String(cell ?? '');
          if (/[",\r\n]/.test(s)) {
            return `"${s.replace(/"/g, '""')}"`;
          }
          return s;
        })
        .join(',')
    )
    .join('\n');
  return (leadingBom ? '\uFEFF' : '') + body + '\n';
}

const MONTH_MAP = {
  jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
  jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12',
};

export function normalizeDateTime(rawDate, rawTime = '') {
  const combined = `${String(rawDate || '').trim()} ${String(rawTime || '').trim()}`.trim();
  if (!combined) return null;

  let y = '';
  let m = '';
  let d = '';
  let hh = '00';
  let mm = '00';
  let ss = '00';

  // Extract optional HH:MM(:SS)
  const timeMatch = combined.match(/\b(\d{1,2}):(\d{2})(?::(\d{2}))?\b/);
  if (timeMatch) {
    hh = timeMatch[1].padStart(2, '0');
    mm = timeMatch[2].padStart(2, '0');
    ss = (timeMatch[3] || '00').padStart(2, '0');
  } else if (/^\d{6}$/.test(String(rawTime || '').trim())) {
    const t6 = String(rawTime).trim();
    hh = t6.slice(0, 2);
    mm = t6.slice(2, 4);
    ss = t6.slice(4, 6);
  }

  // Pattern 1: YYYY-MM-DD or YYYY/MM/DD or YYYY.MM.DD or YYYY年MM月DD日
  let dm = combined.match(/\b(20\d{2}|19\d{2})[-/.年](\d{1,2})[-/.月](\d{1,2})(?:日)?\b/);
  if (dm) {
    y = dm[1];
    m = dm[2].padStart(2, '0');
    d = dm[3].padStart(2, '0');
  } else {
    // Pattern 2: YYYYMMDD compact (8 digits)
    dm = combined.match(/\b(20\d{2}|19\d{2})(\d{2})(\d{2})\b/);
    if (dm) {
      y = dm[1];
      m = dm[2];
      d = dm[3];
    } else {
      // Pattern 3: MM/DD/YYYY or DD/MM/YYYY
      dm = combined.match(/\b(\d{1,2})[/-](\d{1,2})[/-](20\d{2}|19\d{2})\b/);
      if (dm) {
        const p1 = Number(dm[1]);
        const p2 = Number(dm[2]);
        y = dm[3];
        if (p1 > 12 && p2 <= 12) {
          d = String(p1).padStart(2, '0');
          m = String(p2).padStart(2, '0');
        } else {
          m = String(p1).padStart(2, '0');
          d = String(p2).padStart(2, '0');
        }
      } else {
        // Pattern 4: DD Mon YYYY or Mon DD, YYYY
        dm = combined.match(/\b(\d{1,2})\s+([A-Za-z]{3})[a-z]*\s+(20\d{2}|19\d{2})\b/);
        if (dm && MONTH_MAP[dm[2].toLowerCase()]) {
          d = dm[1].padStart(2, '0');
          m = MONTH_MAP[dm[2].toLowerCase()];
          y = dm[3];
        } else {
          dm = combined.match(/\b([A-Za-z]{3})[a-z]*\s+(\d{1,2}),?\s+(20\d{2}|19\d{2})\b/);
          if (dm && MONTH_MAP[dm[1].toLowerCase()]) {
            m = MONTH_MAP[dm[1].toLowerCase()];
            d = dm[2].padStart(2, '0');
            y = dm[3];
          }
        }
      }
    }
  }

  if (!y || !m || !d) return null;
  const mNum = Number(m);
  const dNum = Number(d);
  if (mNum < 1 || mNum > 12 || dNum < 1 || dNum > 31) return null;

  const dateIso = `${y}-${m}-${d}`;
  const timeIso = `${hh}:${mm}:${ss}`;
  const epochMs = Date.UTC(Number(y), mNum - 1, dNum, Number(hh), Number(mm), Number(ss));
  const ofxTimestamp = `${y}${m}${d}${hh}${mm}${ss}`;
  return { dateIso, timeIso, dateTimeIso: `${dateIso}T${timeIso}Z`, epochMs, ofxTimestamp };
}

function cleanCell(v) {
  return String(v ?? '')
    .replace(/^[\s\t\uFEFF]+|[\s\t]+$/g, '')
    .replace(/\t+$/g, '')
    .trim();
}

// ---------------------------------------------------------------------------
// 5. Account Naming, Transfer Keyword & Deterministic Category Rules
// ---------------------------------------------------------------------------

const DEFAULT_CATEGORY_RULES = [
  { re: /工资|薪资|代发工资|奖金|payroll|salary|direct\s*deposit/i, dir: 'in', account: 'Income:Salary' },
  { re: /利息|分红|收益|interest|dividend|yield/i, dir: 'in', account: 'Income:Interest' },
  { re: /报销|reimburse/i, dir: 'in', account: 'Income:Reimbursements' },
  { re: /星巴克|瑞幸|咖啡|喜茶|霸王茶姬|manner|starbucks|coffee|cafe|tea/i, dir: 'out', account: 'Expenses:Food:Coffee' },
  { re: /美团|饿了么|餐饮|美食|火锅|烧烤|麦当劳|肯德基|shake\s*shack|chipotle|uber\s*eats|doordash|restaurant|dining|bistro|lunch|dinner/i, dir: 'out', account: 'Expenses:Food:Dining' },
  { re: /盒马|山姆|沃尔玛|超市|买菜|生鲜|whole\s*foods|trader\s*joe|costco|grocery|supermarket|aldi/i, dir: 'out', account: 'Expenses:Food:Groceries' },
  { re: /滴滴|打车|地铁|公交|高德|铁路|12306|航空|机票|加油|停车|uber|lyft|metro|transit|airline|delta|united|parking|fuel|shell/i, dir: 'out', account: 'Expenses:Transit' },
  { re: /酒店|民宿|携程|华住|airbnb|marriott|hilton|booking\.com|hotel/i, dir: 'out', account: 'Expenses:Travel:Lodging' },
  { re: /阿里云|腾讯云|苹果|软件|会员|订阅|aws|amazon\s*web|github|openai|anthropic|vercel|cloudflare|apple\.com\/bill|google\s*\*|notion|figma|saas/i, dir: 'out', account: 'Expenses:Software' },
  { re: /电费|水费|燃气|宽带|话费|联通|移动|电信|物业|房租|rent|electric|water|internet|comcast|verizon|at&t|utility/i, dir: 'out', account: 'Expenses:Housing:Utilities' },
  { re: /医院|药房|体检|医保|pharmacy|clinic|hospital|dental|medical/i, dir: 'out', account: 'Expenses:Health' },
  { re: /京东|淘宝|天猫|拼多多|数码|百货|服饰|amazon|ikea|target|uniqlo|apple\s*store|shopping/i, dir: 'out', account: 'Expenses:Shopping' },
  { re: /手续费|服务费|年费|汇兑|fee|commission|wire\s*charge/i, dir: 'out', account: 'Expenses:Finance:Fees' },
];

export function categorizeTransaction({ payee = '', description = '', rawCategory = '', amountMinor = 0n, customRules = [] }) {
  const haystack = `${payee} ${description} ${rawCategory}`;
  const isOutflow = amountMinor < 0n;
  const allRules = [...customRules, ...DEFAULT_CATEGORY_RULES];
  for (const r of allRules) {
    const regex = r.re instanceof RegExp ? r.re : new RegExp(String(r.re), 'i');
    if (r.dir === 'in' && isOutflow) continue;
    if (r.dir === 'out' && !isOutflow) continue;
    if (regex.test(haystack)) {
      return r.account;
    }
  }
  return isOutflow ? 'Expenses:Uncategorized' : 'Income:Other';
}

export function sanitizeBeancountSegment(raw, fallback = 'Account') {
  const cleaned = String(raw || '')
    .replace(/[^A-Za-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join('');
  if (!cleaned) return fallback;
  return /^[A-Z]/.test(cleaned) ? cleaned : `Acct${cleaned}`;
}

export function inferDefaultAccount({ format, filename = '', explicitAccount = '', accountType = '' }) {
  if (explicitAccount && /^(Assets|Liabilities|Equity|Income|Expenses):[A-Z]/.test(explicitAccount)) {
    return {
      account: explicitAccount,
      accountType: accountType || (explicitAccount.startsWith('Liabilities:') ? 'ccard' : 'bank'),
    };
  }
  const lower = `${filename} ${explicitAccount}`.toLowerCase();
  if (format === 'alipay_csv' || /alipay|支付宝/.test(lower)) {
    return { account: 'Assets:Wallet:Alipay', accountType: 'bank' };
  }
  if (format === 'wechat_csv' || /wechat|weixin|微信/.test(lower)) {
    return { account: 'Assets:Wallet:WeChat', accountType: 'bank' };
  }
  const isCard =
    accountType === 'ccard' ||
    /credit|ccard|amex|sapphire|信用卡|mastercard|visa\s*card/.test(lower);

  let bankSlug = 'Checking';
  if (/cmb|招行|招商/.test(lower)) bankSlug = isCard ? 'CMBCredit' : 'CMBDebit';
  else if (/icbc|工行|工商/.test(lower)) bankSlug = isCard ? 'ICBCCredit' : 'ICBCDebit';
  else if (/chase/.test(lower)) bankSlug = isCard ? 'ChaseSapphire' : 'ChaseChecking';
  else if (/amex/.test(lower)) bankSlug = 'AmexCard';
  else if (/revolut/.test(lower)) bankSlug = 'Revolut';
  else if (/wise/.test(lower)) bankSlug = 'Wise';
  else if (explicitAccount) bankSlug = sanitizeBeancountSegment(explicitAccount, isCard ? 'Card' : 'Bank');
  else if (filename) {
    const stem = filename.replace(/\.[^.]+$/, '');
    bankSlug = sanitizeBeancountSegment(stem, isCard ? 'Card' : 'Bank');
  }

  return {
    account: isCard ? `Liabilities:CreditCard:${bankSlug}` : `Assets:Bank:${bankSlug}`,
    accountType: isCard ? 'ccard' : 'bank',
  };
}

function isTransferHint(text) {
  return /信用卡还款|自动还款|偿还信用卡|约定还款|还款入账|零钱提现|零钱充值|提现-实时|提现已到账|支付宝提现|财付通提现|转入余额宝|余额宝-转出|转出到银行卡|本人互转|跨行转入|账户间转账|credit\s*card\s*payment|autopay|payment\s*thank\s*you|online\s*transfer|transfer\s*(?:to|from)|top[- ]?up|withdrawal/i.test(
    text
  );
}

function isRefundHint(text) {
  return /退款|退回|退货|冲正|撤销|refund|reversal|chargeback|returned\s*item/i.test(text);
}

function inferUnmatchedTransferTarget(tx) {
  const hay = `${tx.payee} ${tx.description} ${tx.paymentMethod || ''}`;
  if (/余额宝|yuebao/i.test(hay)) return 'Assets:Savings:YuEBao';
  if (/理财通|朝朝宝|零钱通/i.test(hay)) return 'Assets:Savings:MoneyMarket';
  if (/花呗|huabei/i.test(hay)) return 'Liabilities:CreditCard:Huabei';
  if (/信用卡|credit\s*card|autopay/i.test(hay)) return 'Liabilities:CreditCard:Card';
  if (/提现|转出到.*卡|withdrawal/i.test(hay)) return 'Assets:Bank:SettlementCard';
  if (/充值|top[- ]?up/i.test(hay)) return 'Assets:Bank:FundingCard';
  return tx.account.startsWith('Liabilities:') ? 'Assets:Bank:Primary' : 'Assets:Savings:InternalTransfer';
}

function normalizeMerchantKey(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/退款|退回|退货|冲正|商户消费|消费|支付|订单|refund|reversal|-/g, ' ')
    .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '')
    .trim();
}

// ---------------------------------------------------------------------------
// 6. Multi-Statement Block Splitter & Individual Format Parsers
// ---------------------------------------------------------------------------

export function splitMultiStatementBlocks(rawInput, defaultFilename = 'statement.csv') {
  const decoded = decodeStatementBytes(rawInput);
  const text = decoded.text;

  // Support explicit multi-file markers: === FILE: name.csv ===
  const markerRe = /^===\s*FILE:\s*([^=\n]+?)\s*===\s*$/gm;
  const matches = [...text.matchAll(markerRe)];
  if (matches.length === 0) {
    return [{ filename: defaultFilename, text, encoding: decoded.encoding }];
  }

  const blocks = [];
  for (let i = 0; i < matches.length; i += 1) {
    const fname = matches[i][1].trim() || `part_${i + 1}.csv`;
    const start = matches[i].index + matches[i][0].length;
    const end = i + 1 < matches.length ? matches[i + 1].index : text.length;
    const slice = text.slice(start, end).trim();
    if (slice) {
      blocks.push({ filename: fname, text: slice, encoding: decoded.encoding });
    }
  }
  return blocks;
}

export function detectStatementFormat(text, filename = '') {
  const lines = text.split(/\r?\n/).slice(0, 45);
  const headSample = lines.join('\n');

  if (
    /支付宝交易记录明细|支付宝账户|交易记录明细列表/.test(headSample) ||
    (/交易时间/.test(headSample) && /收\/支/.test(headSample) && /(?:商品说明|交易分类|收\/付款方式|商家订单号)/.test(headSample))
  ) {
    return 'alipay_csv';
  }

  if (
    /微信支付账单明细|微信昵称/.test(headSample) ||
    (/交易时间/.test(headSample) && /当前状态/.test(headSample) && /金额\(元\)|商户单号|支付方式/.test(headSample))
  ) {
    return 'wechat_csv';
  }

  const csvCandidateRows = parseCsvRows(lines.slice(0, 15).join('\n')).filter((r) =>
    r.some((c) => cleanCell(c).length > 0)
  );
  const hasMultiColHeader = csvCandidateRows.some((r) => {
    if (r.length < 3) return false;
    const joined = r.map((c) => cleanCell(c).toLowerCase()).join('|');
    return /(?:date|日期|时间)/.test(joined) && /(?:amount|debit|credit|outflow|inflow|金额|支出|收入|交易摘要|description|payee|merchant)/.test(joined);
  });
  if (hasMultiColHeader) {
    return 'bank_csv';
  }

  // Check raw copy-pasted PDF statement lines
  const pdfLineRe = /^\s*(?:\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[/-]\d{1,2}[/-]\d{4})\s+.+?\s+[+-]?(?:[¥￥$€£]?\s*)?\(?[\d,]+\.\d{2}\)?(?:\s*[A-Z]{3})?\s*$/m;
  if (pdfLineRe.test(text) || /\.pdf\.txt$|\.txt$/i.test(filename)) {
    return 'pdf_text';
  }

  return 'bank_csv';
}

function parseAlipayCsv(text, meta) {
  const allRows = parseCsvRows(text);
  let headerIdx = -1;
  for (let i = 0; i < allRows.length; i += 1) {
    const cleaned = allRows[i].map(cleanCell);
    if (
      cleaned.length >= 6 &&
      cleaned.some((c) => /交易时间|付款时间|创建时间/.test(c)) &&
      cleaned.some((c) => /金额/.test(c))
    ) {
      headerIdx = i;
      break;
    }
  }
  if (headerIdx === -1) {
    return { records: [], ignoredClosedCount: 0, skippedMetaLines: 0 };
  }

  const headers = allRows[headerIdx].map(cleanCell);
  const idxOf = (re) => headers.findIndex((h) => re.test(h));

  const iTime = idxOf(/交易时间|付款时间|创建时间/);
  const iCat = idxOf(/交易分类|类型/);
  const iPayee = idxOf(/交易对方/);
  const iDesc = idxOf(/商品说明|商品名称/);
  const iDir = idxOf(/收\/支/);
  const iAmt = idxOf(/^金额/);
  const iMethod = idxOf(/收\/付款方式|付款方式/);
  const iStatus = idxOf(/交易状态|状态/);
  const iTxNo = idxOf(/交易订单号|交易号/);
  const iMerchNo = idxOf(/商家订单号|商户订单号/);
  const iMemo = idxOf(/^备注$/);

  const acctInfo = inferDefaultAccount({
    format: 'alipay_csv',
    filename: meta.filename,
    explicitAccount: meta.accountName,
    accountType: meta.accountType,
  });
  const currency = (meta.currency || 'CNY').toUpperCase();

  const records = [];
  let ignoredClosedCount = 0;

  for (let r = headerIdx + 1; r < allRows.length; r += 1) {
    const row = allRows[r].map(cleanCell);
    if (row.every((c) => !c)) continue;
    if (/^-{3,}|^共\d+笔|^已收入|^已支出/.test(row[0] || '')) continue;

    const dt = normalizeDateTime(row[iTime] || '');
    const absAmt = parseAmountToMinor(row[iAmt] || '');
    if (!dt || absAmt === null || absAmt === 0n) continue;

    const dirRaw = row[iDir] || '';
    const statusRaw = row[iStatus] || '';
    const payee = row[iPayee] || 'Alipay Counterparty';
    const desc = row[iDesc] || '';
    const rawCat = row[iCat] || '';
    const paymentMethod = iMethod >= 0 ? row[iMethod] : '';
    const txRef = iTxNo >= 0 ? row[iTxNo] : '';
    const merchRef = iMerchNo >= 0 ? row[iMerchNo] : '';
    const memo = iMemo >= 0 ? row[iMemo] : '';

    // Filter closed unpaid orders
    if (/交易关闭|等待付款|未付款/.test(statusRaw) && !/退款成功/.test(statusRaw)) {
      ignoredClosedCount += 1;
      continue;
    }

    const absMinor = absBigInt(absAmt);
    const combinedText = `${payee} ${desc} ${rawCat} ${statusRaw} ${memo}`;
    const refundFlag = /退款成功/.test(statusRaw) || (dirRaw !== '支出' && isRefundHint(combinedText));

    let signedMinor = 0n;
    let isNeutralTransfer = false;
    let isPassThroughVoucher = false;

    if (refundFlag) {
      signedMinor = absMinor;
    } else if (dirRaw === '支出') {
      signedMinor = -absMinor;
    } else if (dirRaw === '收入') {
      signedMinor = absMinor;
    } else {
      // 不计收支 / 其他
      isNeutralTransfer = true;
      if (/转出到.*余额|充值|转入到余额/.test(combinedText)) {
        signedMinor = absMinor;
      } else {
        signedMinor = -absMinor;
      }
      if (/储蓄卡|借记卡|银行/.test(paymentMethod) && /信用卡还款|还款/.test(combinedText)) {
        isPassThroughVoucher = true;
      }
    }

    records.push({
      sourceFormat: 'alipay_csv',
      sourceFile: meta.filename || 'alipay.csv',
      account: acctInfo.account,
      accountType: acctInfo.accountType,
      currency,
      ...dt,
      payee,
      description: desc || rawCat,
      rawCategory: rawCat,
      paymentMethod,
      status: statusRaw,
      txOrderRef: txRef,
      merchantOrderRef: merchRef,
      memo,
      amountMinor: signedMinor,
      feeMinor: 0n,
      isRefundCandidate: refundFlag,
      isTransferCandidate: isNeutralTransfer || isTransferHint(combinedText),
      isNeutralTransfer,
      isPassThroughVoucher,
      embeddedRefundMinor: 0n,
    });
  }

  return {
    records,
    ignoredClosedCount,
    skippedMetaLines: headerIdx,
  };
}

function parseWeChatCsv(text, meta) {
  const allRows = parseCsvRows(text);
  let headerIdx = -1;
  for (let i = 0; i < allRows.length; i += 1) {
    const cleaned = allRows[i].map(cleanCell);
    if (
      cleaned.length >= 6 &&
      cleaned.some((c) => /交易时间/.test(c)) &&
      cleaned.some((c) => /当前状态/.test(c))
    ) {
      headerIdx = i;
      break;
    }
  }
  if (headerIdx === -1) {
    return { records: [], ignoredClosedCount: 0, skippedMetaLines: 0 };
  }

  const headers = allRows[headerIdx].map(cleanCell);
  const idxOf = (re) => headers.findIndex((h) => re.test(h));

  const iTime = idxOf(/交易时间/);
  const iType = idxOf(/交易类型/);
  const iPayee = idxOf(/交易对方/);
  const iGoods = idxOf(/^商品/);
  const iDir = idxOf(/收\/支/);
  const iAmt = idxOf(/金额/);
  const iMethod = idxOf(/支付方式/);
  const iStatus = idxOf(/当前状态/);
  const iTxNo = idxOf(/交易单号/);
  const iMerchNo = idxOf(/商户单号/);
  const iMemo = idxOf(/^备注$/);

  const acctInfo = inferDefaultAccount({
    format: 'wechat_csv',
    filename: meta.filename,
    explicitAccount: meta.accountName,
    accountType: meta.accountType,
  });
  const currency = (meta.currency || 'CNY').toUpperCase();

  const records = [];
  let ignoredClosedCount = 0;

  for (let r = headerIdx + 1; r < allRows.length; r += 1) {
    const row = allRows[r].map(cleanCell);
    if (row.every((c) => !c)) continue;
    if (/^-{3,}|^共\d+笔/.test(row[0] || '')) continue;

    const dt = normalizeDateTime(row[iTime] || '');
    const absAmt = parseAmountToMinor(row[iAmt] || '');
    if (!dt || absAmt === null || absAmt === 0n) continue;

    const txType = row[iType] || '';
    const payee = row[iPayee] || 'WeChat Counterparty';
    const goods = row[iGoods] || '';
    const dirRaw = row[iDir] || '';
    const paymentMethod = iMethod >= 0 ? row[iMethod] : '';
    const statusRaw = row[iStatus] || '';
    const txRef = iTxNo >= 0 ? row[iTxNo] : '';
    const merchRef = iMerchNo >= 0 ? row[iMerchNo] : '';
    const memo = iMemo >= 0 ? row[iMemo] : '';

    if (/已关闭|未支付|已撤销/.test(statusRaw) && !/退款/.test(statusRaw)) {
      ignoredClosedCount += 1;
      continue;
    }

    const absMinor = absBigInt(absAmt);
    const combinedText = `${payee} ${goods} ${txType} ${statusRaw} ${memo}`;

    // Explicit refund inflow row vs original expense row carrying embedded refund status
    const isExplicitRefundRow =
      (dirRaw === '收入' || dirRaw === '/' || dirRaw === '不计收支') &&
      (/退款/.test(txType) || /退款/.test(goods) || (dirRaw === '收入' && /退款/.test(statusRaw)));

    let embeddedRefundMinor = 0n;
    if (!isExplicitRefundRow && dirRaw === '支出') {
      const partMatch = statusRaw.match(/已部分退款\s*[(（]\s*[¥￥]?\s*([\d,.]+)\s*[)）]/);
      if (partMatch) {
        embeddedRefundMinor = absBigInt(parseAmountToMinor(partMatch[1]) || 0n);
      } else if (/^已全额退款$/.test(statusRaw)) {
        embeddedRefundMinor = absMinor;
      }
    }

    let signedMinor = 0n;
    let isNeutralTransfer = false;
    let isPassThroughVoucher = false;

    if (isExplicitRefundRow) {
      signedMinor = absMinor;
    } else if (dirRaw === '支出') {
      signedMinor = -absMinor;
    } else if (dirRaw === '收入') {
      signedMinor = absMinor;
    } else {
      isNeutralTransfer = true;
      if (/零钱充值|转入零钱/.test(combinedText)) {
        signedMinor = absMinor;
      } else {
        signedMinor = -absMinor;
      }
      if (/储蓄卡|借记卡|银行/.test(paymentMethod) && /信用卡还款/.test(combinedText)) {
        isPassThroughVoucher = true;
      }
    }

    records.push({
      sourceFormat: 'wechat_csv',
      sourceFile: meta.filename || 'wechat.csv',
      account: acctInfo.account,
      accountType: acctInfo.accountType,
      currency,
      ...dt,
      payee,
      description: goods && goods !== '/' ? goods : txType,
      rawCategory: txType,
      paymentMethod,
      status: statusRaw,
      txOrderRef: txRef,
      merchantOrderRef: merchRef && merchRef !== '/' ? merchRef : '',
      memo: memo && memo !== '/' ? memo : '',
      amountMinor: signedMinor,
      feeMinor: 0n,
      isRefundCandidate: isExplicitRefundRow,
      isTransferCandidate: isNeutralTransfer || isTransferHint(combinedText),
      isNeutralTransfer,
      isPassThroughVoucher,
      embeddedRefundMinor,
    });
  }

  return {
    records,
    ignoredClosedCount,
    skippedMetaLines: headerIdx,
  };
}

function parseBankCsv(text, meta) {
  const allRows = parseCsvRows(text);
  let headerIdx = -1;
  for (let i = 0; i < Math.min(allRows.length, 30); i += 1) {
    const cleaned = allRows[i].map(cleanCell);
    if (cleaned.length < 3) continue;
    const joined = cleaned.join('|').toLowerCase();
    if (
      /(?:date|日期|记账日)/.test(joined) &&
      /(?:amount|debit|credit|outflow|inflow|金额|支出|收入|description|payee|摘要|备注)/.test(joined)
    ) {
      headerIdx = i;
      break;
    }
  }
  if (headerIdx === -1) {
    return { records: [], ignoredClosedCount: 0, skippedMetaLines: 0 };
  }

  const headers = allRows[headerIdx].map(cleanCell);
  const idxOf = (re) => headers.findIndex((h) => re.test(h));

  const iDate = idxOf(/^(?:transaction\s*date|completed\s*date|posting\s*date|post\s*date|date|交易日期|记账日期|日期)$/i);
  const iDateFallback = iDate >= 0 ? iDate : idxOf(/date|日期/i);
  const iTime = idxOf(/^(?:time|交易时间|时间)$/i);
  const iPayee = idxOf(/^(?:payee|merchant|counterparty|对手信息|交易对方|收款方)$/i);
  const iDesc = idxOf(/^(?:description|narrative|details|memo|交易摘要|交易备注|摘要)$/i);
  const iCat = idxOf(/^(?:category|type|交易类型|分类)$/i);
  const iDebit = idxOf(/^(?:debit|outflow|withdrawal|paid\s*out|支出|借方|借方金额)$/i);
  const iCredit = idxOf(/^(?:credit|inflow|deposit|paid\s*in|收入|贷方|贷方金额)$/i);
  const iAmount = idxOf(/^(?:amount|transaction\s*amount|交易金额|金额|入账金额)$/i);
  const iFee = idxOf(/^(?:fee|手续费)$/i);
  const iCurrency = idxOf(/^(?:currency|ccy|货币|币种)$/i);
  const iRef = idxOf(/^(?:reference|ref|id|transaction\s*id|流水号|订单号)$/i);
  const iMemo = idxOf(/^(?:memo|notes|附言|备注)$/i);

  const acctInfo = inferDefaultAccount({
    format: 'bank_csv',
    filename: meta.filename,
    explicitAccount: meta.accountName,
    accountType: meta.accountType,
  });
  const defaultCurrency = (
    meta.currency ||
    (/chase|amex|usd/i.test(`${meta.filename} ${meta.accountName || ''}`) ? 'USD' : 'CNY')
  ).toUpperCase();

  const invertPositiveCharges = Boolean(meta.amexPositiveCharges);

  const records = [];
  for (let r = headerIdx + 1; r < allRows.length; r += 1) {
    const row = allRows[r].map(cleanCell);
    if (row.every((c) => !c)) continue;

    const dt = normalizeDateTime(row[iDateFallback] || '', iTime >= 0 ? row[iTime] : '');
    if (!dt) continue;

    let signedMinor = null;
    if (iDebit >= 0 || iCredit >= 0) {
      const deb = iDebit >= 0 ? parseAmountToMinor(row[iDebit]) : null;
      const cred = iCredit >= 0 ? parseAmountToMinor(row[iCredit]) : null;
      const debAbs = deb !== null ? absBigInt(deb) : 0n;
      const credAbs = cred !== null ? absBigInt(cred) : 0n;
      if (debAbs > 0n || credAbs > 0n) {
        signedMinor = credAbs - debAbs;
      }
    }
    if (signedMinor === null && iAmount >= 0) {
      const parsedAmt = parseAmountToMinor(row[iAmount]);
      if (parsedAmt !== null) {
        signedMinor = invertPositiveCharges ? -parsedAmt : parsedAmt;
      }
    }
    if (signedMinor === null || signedMinor === 0n) continue;

    const feeRaw = iFee >= 0 ? parseAmountToMinor(row[iFee]) : 0n;
    const feeAbs = feeRaw !== null ? absBigInt(feeRaw) : 0n;

    const desc = iDesc >= 0 ? row[iDesc] : '';
    const payee = (iPayee >= 0 && row[iPayee]) || desc || 'Bank Counterparty';
    const rawCat = iCat >= 0 ? row[iCat] : '';
    const memo = iMemo >= 0 && iMemo !== iDesc ? row[iMemo] : '';
    const ref = iRef >= 0 ? row[iRef] : '';
    const rawCur = iCurrency >= 0 && row[iCurrency] ? row[iCurrency] : defaultCurrency;
    const currency = rawCur === '人民币' ? 'CNY' : rawCur.toUpperCase();

    const combinedText = `${payee} ${desc} ${rawCat} ${memo}`;
    const refundFlag = signedMinor > 0n && (isRefundHint(combinedText) || /return|credit\s*adjustment/i.test(rawCat));

    // Revolut / Wise semantics: total cash balance impact includes fee (`amount - fee`)
    const totalCashMinor = feeAbs > 0n ? signedMinor - feeAbs : signedMinor;

    records.push({
      sourceFormat: 'bank_csv',
      sourceFile: meta.filename || 'bank.csv',
      account: acctInfo.account,
      accountType: acctInfo.accountType,
      currency,
      ...dt,
      payee,
      description: desc || payee,
      rawCategory: rawCat,
      paymentMethod: '',
      status: 'POSTED',
      txOrderRef: ref,
      merchantOrderRef: ref,
      memo,
      amountMinor: totalCashMinor,
      feeMinor: feeAbs,
      isRefundCandidate: refundFlag,
      isTransferCandidate: isTransferHint(combinedText),
      isNeutralTransfer: false,
      isPassThroughVoucher: false,
      embeddedRefundMinor: 0n,
    });
  }

  return {
    records,
    ignoredClosedCount: 0,
    skippedMetaLines: headerIdx,
  };
}

function parsePdfStatementText(text, meta) {
  const lines = text.split(/\r?\n/);
  const acctInfo = inferDefaultAccount({
    format: 'pdf_text',
    filename: meta.filename,
    explicitAccount: meta.accountName,
    accountType: meta.accountType,
  });
  const defaultCurrency = (meta.currency || 'CNY').toUpperCase();

  // Matches: <date> [optional time] <merchant/desc> <signed amount> [optional currency]
  const lineRe =
    /^\s*(\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[/-]\d{1,2}[/-]\d{4})(?:\s+(\d{1,2}:\d{2}(?::\d{2})?))?\s+(.+?)\s+([+-]?(?:[¥￥$€£]\s*)?\(?[+-]?[\d,]+\.\d{2}\)?)(?:\s+(CNY|RMB|USD|EUR|GBP|HKD))?\s*$/i;

  const records = [];
  let skippedMetaLines = 0;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    const m = trimmed.match(lineRe);
    if (!m) {
      skippedMetaLines += 1;
      continue;
    }
    const [, dPart, tPart, midDesc, amtPart, curPart] = m;
    const dt = normalizeDateTime(dPart, tPart || '');
    const amt = parseAmountToMinor(amtPart);
    if (!dt || amt === null || amt === 0n) {
      skippedMetaLines += 1;
      continue;
    }
    const currency = curPart ? (curPart.toUpperCase() === 'RMB' ? 'CNY' : curPart.toUpperCase()) : defaultCurrency;
    const cleanMid = midDesc.replace(/\s{2,}/g, ' ').trim();
    const refundFlag = amt > 0n && isRefundHint(cleanMid);

    records.push({
      sourceFormat: 'pdf_text',
      sourceFile: meta.filename || 'statement_pdf.txt',
      account: acctInfo.account,
      accountType: acctInfo.accountType,
      currency,
      ...dt,
      payee: cleanMid,
      description: cleanMid,
      rawCategory: '',
      paymentMethod: '',
      status: 'POSTED',
      txOrderRef: '',
      merchantOrderRef: '',
      memo: 'Parsed from PDF statement text',
      amountMinor: amt,
      feeMinor: 0n,
      isRefundCandidate: refundFlag,
      isTransferCandidate: isTransferHint(cleanMid),
      isNeutralTransfer: false,
      isPassThroughVoucher: false,
      embeddedRefundMinor: 0n,
    });
  }

  return {
    records,
    ignoredClosedCount: 0,
    skippedMetaLines,
  };
}

export function parseStatementInput(input, meta = {}) {
  const decoded = decodeStatementBytes(input);
  const format =
    meta.format && meta.format !== 'auto'
      ? meta.format
      : detectStatementFormat(decoded.text, meta.filename || '');

  let parsed;
  if (format === 'alipay_csv') {
    parsed = parseAlipayCsv(decoded.text, meta);
  } else if (format === 'wechat_csv') {
    parsed = parseWeChatCsv(decoded.text, meta);
  } else if (format === 'pdf_text') {
    parsed = parsePdfStatementText(decoded.text, meta);
  } else {
    parsed = parseBankCsv(decoded.text, meta);
  }

  return {
    detectedFormat: format,
    detectedEncoding: decoded.encoding,
    filename: meta.filename || 'statement.csv',
    ...parsed,
  };
}

// ---------------------------------------------------------------------------
// 7. Deterministic FITID + Reconciliation Engine (Transfers, Refunds & Proof)
// ---------------------------------------------------------------------------

function assignDeterministicFitids(records) {
  const seenCounts = new Map();
  for (const rec of records) {
    const baseKey = [
      rec.account,
      rec.ofxTimestamp,
      rec.amountMinor.toString(),
      rec.currency,
      rec.payee.trim().toLowerCase(),
      rec.txOrderRef || rec.merchantOrderRef || '',
    ].join('|');
    const occ = (seenCounts.get(baseKey) || 0) + 1;
    seenCounts.set(baseKey, occ);
    const digest = sha256Hex(`${baseKey}#${occ}`).slice(0, 22).toUpperCase();
    rec.fitid = `LB${digest}`;
  }
}

export function reconcileStatements(inputs, options = {}) {
  const transferWindowHours =
    options.transferWindowHours !== undefined ? Number(options.transferWindowHours) : 48;
  const refundWindowDays =
    options.refundWindowDays !== undefined ? Number(options.refundWindowDays) : 30;
  const customRules = Array.isArray(options.customRules) ? options.customRules : [];

  // Normalize `inputs` into an array of statement descriptors
  let statementDescriptors = [];
  if (Array.isArray(inputs)) {
    for (const item of inputs) {
      if (typeof item === 'string' || item instanceof Uint8Array || item instanceof ArrayBuffer) {
        statementDescriptors.push(...splitMultiStatementBlocks(item, 'statement.csv'));
      } else if (item && typeof item === 'object') {
        const rawPayload = item.bytes !== undefined ? item.bytes : item.content;
        const subBlocks = splitMultiStatementBlocks(rawPayload, item.filename || 'statement.csv');
        if (subBlocks.length <= 1) {
          statementDescriptors.push({
            filename: item.filename || subBlocks[0]?.filename || 'statement.csv',
            text: subBlocks[0]?.text ?? '',
            encoding: subBlocks[0]?.encoding ?? 'utf-8',
            accountName: item.accountName,
            accountType: item.accountType,
            currency: item.currency,
            format: item.format,
            amexPositiveCharges: item.amexPositiveCharges,
          });
        } else {
          statementDescriptors.push(...subBlocks);
        }
      }
    }
  } else {
    statementDescriptors = splitMultiStatementBlocks(inputs, options.filename || 'statement.csv');
  }

  const parsedFiles = [];
  const rawRecords = [];
  let totalIgnoredClosed = 0;
  let totalSkippedMetaLines = 0;

  for (const desc of statementDescriptors) {
    const p = parseStatementInput(desc.bytes !== undefined ? desc.bytes : desc.text, desc);
    const encoding = desc.encoding && desc.encoding !== 'utf-8' ? desc.encoding : p.detectedEncoding;
    parsedFiles.push({
      filename: p.filename,
      detectedFormat: p.detectedFormat,
      detectedEncoding: encoding,
      rowCount: p.records.length,
      ignoredClosedCount: p.ignoredClosedCount,
      skippedMetaLines: p.skippedMetaLines,
    });
    totalIgnoredClosed += p.ignoredClosedCount;
    totalSkippedMetaLines += p.skippedMetaLines;
    for (const rec of p.records) {
      rawRecords.push(rec);
    }
  }

  // Sort deterministically by timestamp, then account, then amount
  rawRecords.sort((a, b) => {
    if (a.epochMs !== b.epochMs) return a.epochMs - b.epochMs;
    if (a.account !== b.account) return a.account.localeCompare(b.account);
    if (a.amountMinor !== b.amountMinor) return a.amountMinor < b.amountMinor ? -1 : 1;
    return a.payee.localeCompare(b.payee);
  });

  rawRecords.forEach((rec, idx) => {
    rec.rawId = `RAW-${String(idx + 1).padStart(4, '0')}`;
  });
  assignDeterministicFitids(rawRecords);

  const windowMs = Math.max(0, transferWindowHours) * 3600 * 1000;
  const consumedIds = new Set();
  const transferPairs = [];

  // Step A: Cross-Account Internal Transfer Deduplicator
  // Outflow (< 0n, non-pass-through first) paired with Inflow (> 0n, not an explicit merchant refund)
  const outflows = rawRecords.filter((r) => r.amountMinor < 0n && !r.isPassThroughVoucher);
  const inflows = rawRecords.filter((r) => r.amountMinor > 0n && !r.isRefundCandidate);

  for (const outRec of outflows) {
    if (consumedIds.has(outRec.rawId)) continue;
    const targetAbs = absBigInt(outRec.amountMinor);

    let bestIn = null;
    let bestScore = -1;
    let bestDelta = Infinity;

    for (const inRec of inflows) {
      if (consumedIds.has(inRec.rawId)) continue;
      if (inRec.account === outRec.account) continue;
      if (inRec.currency !== outRec.currency) continue;
      if (inRec.amountMinor !== targetAbs) continue;

      const delta = Math.abs(inRec.epochMs - outRec.epochMs);
      if (delta > windowMs) continue;

      // Require either at least one side has transfer hint OR Liabilities <-> Assets card repayment
      const eitherHint = outRec.isTransferCandidate || inRec.isTransferCandidate;
      const bankToCard =
        outRec.account.startsWith('Assets:') && inRec.account.startsWith('Liabilities:');
      if (!eitherHint && !bankToCard) continue;

      const score = (outRec.isTransferCandidate ? 2 : 0) + (inRec.isTransferCandidate ? 2 : 0) + (bankToCard ? 1 : 0);
      if (score > bestScore || (score === bestScore && delta < bestDelta)) {
        bestScore = score;
        bestDelta = delta;
        bestIn = inRec;
      }
    }

    if (bestIn) {
      consumedIds.add(outRec.rawId);
      consumedIds.add(bestIn.rawId);
      transferPairs.push({ outRec, inRec: bestIn, deltaMs: bestDelta });
    }
  }

  // Suppress redundant 3rd-party Alipay/WeChat `不计收支` pass-through vouchers when the underlying
  // Bank <-> CreditCard transfer leg (or Bank outflow leg) is already present in rawRecords!
  let suppressedPassThroughCount = 0;
  for (const rec of rawRecords) {
    if (!rec.isPassThroughVoucher || consumedIds.has(rec.rawId)) continue;
    const absAmt = absBigInt(rec.amountMinor);
    const matchingBankOutflow = rawRecords.find(
      (other) =>
        other.rawId !== rec.rawId &&
        !other.isPassThroughVoucher &&
        other.currency === rec.currency &&
        absBigInt(other.amountMinor) === absAmt &&
        Math.abs(other.epochMs - rec.epochMs) <= windowMs &&
        (other.account.startsWith('Assets:Bank:') || other.account.startsWith('Liabilities:'))
    );
    if (matchingBankOutflow) {
      consumedIds.add(rec.rawId);
      suppressedPassThroughCount += 1;
    }
  }

  // Step B: Build Preliminary Ledger Entries (Transfers, Expenses, Refunds, Incomes)
  const ledgerEntries = [];

  for (const pair of transferPairs) {
    const { outRec, inRec } = pair;
    const amt = absBigInt(outRec.amountMinor);
    const fee = outRec.feeMinor || 0n;
    const netTransferred = fee > 0n && amt > fee ? amt - fee : amt;

    const postings = [
      { account: outRec.account, amountMinor: -amt, currency: outRec.currency },
      { account: inRec.account, amountMinor: netTransferred, currency: outRec.currency },
    ];
    if (fee > 0n && amt > fee) {
      postings.push({ account: 'Expenses:Finance:Fees', amountMinor: fee, currency: outRec.currency });
    }

    ledgerEntries.push({
      entryId: '',
      fitid: outRec.fitid,
      pairedFitid: inRec.fitid,
      dateIso: outRec.dateIso,
      timeIso: outRec.timeIso,
      ofxTimestamp: outRec.ofxTimestamp,
      epochMs: outRec.epochMs,
      kind: 'transfer',
      primaryAccount: outRec.account,
      primaryAccountType: outRec.accountType,
      counterAccount: inRec.account,
      payee: `${outRec.payee} -> ${inRec.payee}`,
      description: `${outRec.description} [Deduplicated Cross-Account Transfer]`,
      currency: outRec.currency,
      signedMinor: -amt,
      grossExpenseMinor: 0n,
      refundNettedMinor: 0n,
      netExpenseMinor: 0n,
      incomeMinor: 0n,
      transferMinor: amt,
      reconcileStatus: 'TRANSFER_DEDUPLICATED',
      sourceRawIds: [outRec.rawId, inRec.rawId],
      txOrderRef: outRec.txOrderRef || inRec.txOrderRef || '',
      merchantOrderRef: outRec.merchantOrderRef || inRec.merchantOrderRef || '',
      embeddedRefundMinor: 0n,
      postings,
    });
  }

  for (const rec of rawRecords) {
    if (consumedIds.has(rec.rawId)) continue;
    const absAmt = absBigInt(rec.amountMinor);

    // Single-statement internal transfer (e.g. Alipay 不计收支 转入余额宝 or unmatched withdrawal)
    if (rec.isNeutralTransfer || (rec.isTransferCandidate && !rec.isRefundCandidate)) {
      const targetAcct = inferUnmatchedTransferTarget(rec);
      const isOut = rec.amountMinor < 0n;
      const postings = [
        { account: rec.account, amountMinor: rec.amountMinor, currency: rec.currency },
        { account: targetAcct, amountMinor: -rec.amountMinor, currency: rec.currency },
      ];
      ledgerEntries.push({
        entryId: '',
        fitid: rec.fitid,
        pairedFitid: null,
        dateIso: rec.dateIso,
        timeIso: rec.timeIso,
        ofxTimestamp: rec.ofxTimestamp,
        epochMs: rec.epochMs,
        kind: 'transfer',
        primaryAccount: rec.account,
        primaryAccountType: rec.accountType,
        counterAccount: targetAcct,
        payee: rec.payee,
        description: rec.description,
        currency: rec.currency,
        signedMinor: rec.amountMinor,
        grossExpenseMinor: 0n,
        refundNettedMinor: 0n,
        netExpenseMinor: 0n,
        incomeMinor: 0n,
        transferMinor: absAmt,
        reconcileStatus: isOut ? 'INTERNAL_TRANSFER_OUT' : 'INTERNAL_TRANSFER_IN',
        sourceRawIds: [rec.rawId],
        txOrderRef: rec.txOrderRef,
        merchantOrderRef: rec.merchantOrderRef,
        embeddedRefundMinor: 0n,
        postings,
      });
      continue;
    }

    if (rec.isRefundCandidate && rec.amountMinor > 0n) {
      // Placeholder category until Step C links to original purchase's Expense category
      const fallbackExpense = categorizeTransaction({
        payee: rec.payee,
        description: rec.description,
        rawCategory: rec.rawCategory,
        amountMinor: -absAmt,
        customRules,
      });
      ledgerEntries.push({
        entryId: '',
        fitid: rec.fitid,
        pairedFitid: null,
        dateIso: rec.dateIso,
        timeIso: rec.timeIso,
        ofxTimestamp: rec.ofxTimestamp,
        epochMs: rec.epochMs,
        kind: 'refund',
        primaryAccount: rec.account,
        primaryAccountType: rec.accountType,
        counterAccount: fallbackExpense,
        payee: rec.payee,
        description: rec.description,
        currency: rec.currency,
        signedMinor: absAmt,
        grossExpenseMinor: 0n,
        refundNettedMinor: absAmt,
        netExpenseMinor: 0n,
        incomeMinor: 0n,
        transferMinor: 0n,
        reconcileStatus: 'UNLINKED_REFUND_CREDIT',
        linkedExpenseFitid: null,
        sourceRawIds: [rec.rawId],
        txOrderRef: rec.txOrderRef,
        merchantOrderRef: rec.merchantOrderRef,
        embeddedRefundMinor: 0n,
        postings: [
          { account: rec.account, amountMinor: absAmt, currency: rec.currency },
          { account: fallbackExpense, amountMinor: -absAmt, currency: rec.currency },
        ],
      });
      continue;
    }

    if (rec.amountMinor < 0n) {
      const catAcct = categorizeTransaction({
        payee: rec.payee,
        description: rec.description,
        rawCategory: rec.rawCategory,
        amountMinor: rec.amountMinor,
        customRules,
      });
      const fee = rec.feeMinor || 0n;
      const baseMerchMinor = fee > 0n && absAmt > fee ? absAmt - fee : absAmt;
      const postings = [
        { account: rec.account, amountMinor: -absAmt, currency: rec.currency },
        { account: catAcct, amountMinor: baseMerchMinor, currency: rec.currency },
      ];
      if (fee > 0n && absAmt > fee) {
        postings.push({ account: 'Expenses:Finance:Fees', amountMinor: fee, currency: rec.currency });
      }
      ledgerEntries.push({
        entryId: '',
        fitid: rec.fitid,
        pairedFitid: null,
        dateIso: rec.dateIso,
        timeIso: rec.timeIso,
        ofxTimestamp: rec.ofxTimestamp,
        epochMs: rec.epochMs,
        kind: 'expense',
        primaryAccount: rec.account,
        primaryAccountType: rec.accountType,
        counterAccount: catAcct,
        payee: rec.payee,
        description: rec.description,
        currency: rec.currency,
        signedMinor: -absAmt,
        grossExpenseMinor: absAmt,
        refundNettedMinor: 0n,
        netExpenseMinor: absAmt,
        incomeMinor: 0n,
        transferMinor: 0n,
        reconcileStatus: 'EXPENSE_POSTED',
        sourceRawIds: [rec.rawId],
        txOrderRef: rec.txOrderRef,
        merchantOrderRef: rec.merchantOrderRef,
        embeddedRefundMinor: rec.embeddedRefundMinor || 0n,
        postings,
      });
    } else {
      const incAcct = categorizeTransaction({
        payee: rec.payee,
        description: rec.description,
        rawCategory: rec.rawCategory,
        amountMinor: rec.amountMinor,
        customRules,
      });
      ledgerEntries.push({
        entryId: '',
        fitid: rec.fitid,
        pairedFitid: null,
        dateIso: rec.dateIso,
        timeIso: rec.timeIso,
        ofxTimestamp: rec.ofxTimestamp,
        epochMs: rec.epochMs,
        kind: 'income',
        primaryAccount: rec.account,
        primaryAccountType: rec.accountType,
        counterAccount: incAcct,
        payee: rec.payee,
        description: rec.description,
        currency: rec.currency,
        signedMinor: absAmt,
        grossExpenseMinor: 0n,
        refundNettedMinor: 0n,
        netExpenseMinor: 0n,
        incomeMinor: absAmt,
        transferMinor: 0n,
        reconcileStatus: 'INCOME_POSTED',
        sourceRawIds: [rec.rawId],
        txOrderRef: rec.txOrderRef,
        merchantOrderRef: rec.merchantOrderRef,
        embeddedRefundMinor: 0n,
        postings: [
          { account: rec.account, amountMinor: absAmt, currency: rec.currency },
          { account: incAcct, amountMinor: -absAmt, currency: rec.currency },
        ],
      });
    }
  }

  // Step C: Refund Netting (Link explicit refund rows + synthesize missing WeChat embedded refunds)
  const refundWindowMs = Math.max(0, refundWindowDays) * 86400 * 1000;
  const expenseEntries = ledgerEntries.filter((e) => e.kind === 'expense');
  const refundEntries = ledgerEntries.filter((e) => e.kind === 'refund');
  let linkedRefundCount = 0;

  for (const refEntry of refundEntries) {
    const refAmt = refEntry.signedMinor; // positive
    const refMerchNorm = normalizeMerchantKey(refEntry.payee);
    const refOrderBase = String(refEntry.merchantOrderRef || refEntry.txOrderRef || '')
      .replace(/[_-]?(?:R|REFUND\d*)$/i, '')
      .trim();

    let matchedExp = null;

    // Priority 1: Order reference match
    if (refOrderBase && refOrderBase.length >= 5) {
      matchedExp = expenseEntries.find((exp) => {
        if (exp.currency !== refEntry.currency) return false;
        if (exp.netExpenseMinor < refAmt) return false;
        const expOrder = String(exp.merchantOrderRef || exp.txOrderRef || '').trim();
        return expOrder && (expOrder === refOrderBase || refOrderBase.includes(expOrder) || expOrder.includes(refOrderBase));
      });
    }

    // Priority 2: Merchant similarity + <= remaining refundable amount within 0..refundWindowDays
    if (!matchedExp) {
      let bestDelta = Infinity;
      for (const exp of expenseEntries) {
        if (exp.currency !== refEntry.currency) continue;
        if (exp.netExpenseMinor < refAmt) continue;
        const dtDiff = refEntry.epochMs - exp.epochMs;
        if (dtDiff < -3600 * 1000 || dtDiff > refundWindowMs) continue;
        const expMerchNorm = normalizeMerchantKey(exp.payee);
        const sameMerch =
          (refMerchNorm && expMerchNorm && (refMerchNorm.includes(expMerchNorm) || expMerchNorm.includes(refMerchNorm))) ||
          exp.primaryAccount === refEntry.primaryAccount;
        if (!sameMerch) continue;
        // Prefer exact merchant match first, then closest prior purchase
        const exactBonus =
          refMerchNorm && expMerchNorm && (refMerchNorm.includes(expMerchNorm) || expMerchNorm.includes(refMerchNorm))
            ? 0
            : refundWindowMs;
        const rankDist = Math.max(0, dtDiff) + exactBonus;
        if (rankDist < bestDelta) {
          bestDelta = rankDist;
          matchedExp = exp;
        }
      }
    }

    if (matchedExp) {
      matchedExp.refundNettedMinor += refAmt;
      matchedExp.netExpenseMinor = matchedExp.grossExpenseMinor - matchedExp.refundNettedMinor;
      matchedExp.reconcileStatus =
        matchedExp.netExpenseMinor === 0n ? 'EXPENSE_FULLY_REFUNDED' : 'EXPENSE_PARTIALLY_REFUNDED';

      // Align refund's credit leg to the exact Expense category of the original purchase!
      refEntry.counterAccount = matchedExp.counterAccount;
      refEntry.postings = [
        { account: refEntry.primaryAccount, amountMinor: refAmt, currency: refEntry.currency },
        { account: matchedExp.counterAccount, amountMinor: -refAmt, currency: refEntry.currency },
      ];
      refEntry.linkedExpenseFitid = matchedExp.fitid;
      refEntry.reconcileStatus = 'REFUND_LINKED_TO_PURCHASE';
      linkedRefundCount += 1;
    }
  }

  // Handle WeChat Pay embedded `已部分退款(¥X.XX)` / `已全额退款` when no separate refund row existed
  const synthesizedRefunds = [];
  for (const exp of expenseEntries) {
    if (exp.embeddedRefundMinor > exp.refundNettedMinor) {
      const missingRefund = exp.embeddedRefundMinor - exp.refundNettedMinor;
      const cappedRefund = missingRefund <= exp.netExpenseMinor ? missingRefund : exp.netExpenseMinor;
      if (cappedRefund > 0n) {
        exp.refundNettedMinor += cappedRefund;
        exp.netExpenseMinor = exp.grossExpenseMinor - exp.refundNettedMinor;
        exp.reconcileStatus =
          exp.netExpenseMinor === 0n ? 'EXPENSE_FULLY_REFUNDED' : 'EXPENSE_PARTIALLY_REFUNDED';

        const synFitid = `LB${sha256Hex(`${exp.fitid}|WECHAT_STATUS_REFUND`).slice(0, 22).toUpperCase()}`;
        synthesizedRefunds.push({
          entryId: '',
          fitid: synFitid,
          pairedFitid: null,
          dateIso: exp.dateIso,
          timeIso: exp.timeIso,
          ofxTimestamp: exp.ofxTimestamp,
          epochMs: exp.epochMs + 1000,
          kind: 'refund',
          primaryAccount: exp.primaryAccount,
          primaryAccountType: exp.primaryAccountType,
          counterAccount: exp.counterAccount,
          payee: exp.payee,
          description: `${exp.description} [WeChat Status Refund Adjustment]`,
          currency: exp.currency,
          signedMinor: cappedRefund,
          grossExpenseMinor: 0n,
          refundNettedMinor: cappedRefund,
          netExpenseMinor: 0n,
          incomeMinor: 0n,
          transferMinor: 0n,
          reconcileStatus: 'REFUND_FROM_WECHAT_STATUS',
          linkedExpenseFitid: exp.fitid,
          sourceRawIds: exp.sourceRawIds,
          txOrderRef: exp.txOrderRef,
          merchantOrderRef: exp.merchantOrderRef,
          embeddedRefundMinor: 0n,
          postings: [
            { account: exp.primaryAccount, amountMinor: cappedRefund, currency: exp.currency },
            { account: exp.counterAccount, amountMinor: -cappedRefund, currency: exp.currency },
          ],
        });
        linkedRefundCount += 1;
      }
    }
  }
  ledgerEntries.push(...synthesizedRefunds);

  // Final chronological sort + sequential entryId
  ledgerEntries.sort((a, b) => {
    if (a.epochMs !== b.epochMs) return a.epochMs - b.epochMs;
    return a.fitid.localeCompare(b.fitid);
  });
  ledgerEntries.forEach((e, idx) => {
    e.entryId = `TX-${String(idx + 1).padStart(4, '0')}`;
  });

  // Step D: Exact Integer-Cent KPIs + `SUM(postings) === 0n` Double-Entry Proof
  const primaryCurrency =
    options.primaryCurrency ||
    ledgerEntries[0]?.currency ||
    rawRecords[0]?.currency ||
    'CNY';

  let naiveRawOutflowMinor = 0n;
  for (const r of rawRecords) {
    if (r.currency === primaryCurrency && r.amountMinor < 0n) {
      naiveRawOutflowMinor += absBigInt(r.amountMinor);
    }
  }

  let grossExpenseMinor = 0n;
  let totalRefundNettedMinor = 0n;
  let totalIncomeMinor = 0n;
  let internalTransferVolumeMinor = 0n;

  const accountBalancesByCurrency = new Map();
  const trialSumByCurrency = new Map();
  let unbalancedCount = 0;

  for (const entry of ledgerEntries) {
    if (entry.currency === primaryCurrency) {
      if (entry.kind === 'expense') {
        grossExpenseMinor += entry.grossExpenseMinor;
      } else if (entry.kind === 'refund') {
        totalRefundNettedMinor += entry.signedMinor;
      } else if (entry.kind === 'income') {
        totalIncomeMinor += entry.incomeMinor;
      } else if (entry.kind === 'transfer') {
        internalTransferVolumeMinor += entry.transferMinor;
      }
    }

    const perTxCurrencySum = new Map();
    for (const p of entry.postings) {
      perTxCurrencySum.set(p.currency, (perTxCurrencySum.get(p.currency) || 0n) + p.amountMinor);
      trialSumByCurrency.set(p.currency, (trialSumByCurrency.get(p.currency) || 0n) + p.amountMinor);
      const acctKey = `${p.account}|${p.currency}`;
      accountBalancesByCurrency.set(acctKey, (accountBalancesByCurrency.get(acctKey) || 0n) + p.amountMinor);
    }
    for (const [, sumVal] of perTxCurrencySum.entries()) {
      if (sumVal !== 0n) unbalancedCount += 1;
    }
  }

  const netExpenseMinor = grossExpenseMinor - totalRefundNettedMinor;
  const overstatedSpendEliminatedMinor = naiveRawOutflowMinor - netExpenseMinor;
  const netSavingsMinor = totalIncomeMinor - netExpenseMinor;

  const allCurrenciesZero = [...trialSumByCurrency.values()].every((v) => v === 0n);
  const doubleEntryVerified = unbalancedCount === 0 && allCurrenciesZero;

  const trialBalance = [...accountBalancesByCurrency.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, minor]) => {
      const [account, currency] = key.split('|');
      return {
        account,
        currency,
        balanceMinor: minor,
        balanceDecimal: formatMinorToDecimal(minor),
        balanceFormatted: formatMinorCurrency(minor, currency),
      };
    });

  // Category breakdown (Net Spend per Expense category in primaryCurrency)
  const categoryNetMap = new Map();
  const categoryCountMap = new Map();
  for (const entry of ledgerEntries) {
    for (const p of entry.postings) {
      if (p.currency === primaryCurrency && p.account.startsWith('Expenses:')) {
        categoryNetMap.set(p.account, (categoryNetMap.get(p.account) || 0n) + p.amountMinor);
        if (p.amountMinor > 0n) {
          categoryCountMap.set(p.account, (categoryCountMap.get(p.account) || 0) + 1);
        }
      }
    }
  }
  const categoryBreakdown = [...categoryNetMap.entries()]
    .sort(([, a], [, b]) => (b > a ? 1 : b < a ? -1 : 0))
    .map(([account, minor]) => ({
      account,
      currency: primaryCurrency,
      txCount: categoryCountMap.get(account) || 0,
      netMinor: minor,
      netDecimal: formatMinorToDecimal(minor),
      netFormatted: formatMinorCurrency(minor, primaryCurrency),
    }));

  const digestSeed = ledgerEntries.map((e) => `${e.fitid}:${e.signedMinor.toString()}:${e.reconcileStatus}`).join('|');
  const certificateId = `LBR-${sha256Hex(digestSeed).slice(0, 12).toUpperCase()}`;

  return {
    certificateId,
    primaryCurrency,
    parsedFiles,
    rawRecordCount: rawRecords.length,
    reconciledEntryCount: ledgerEntries.length,
    ignoredClosedCount: totalIgnoredClosed,
    skippedMetaLines: totalSkippedMetaLines,
    transferPairsMatched: transferPairs.length,
    suppressedPassThroughCount,
    refundsLinkedCount: linkedRefundCount,
    summary: {
      currency: primaryCurrency,
      naiveRawOutflowMinor,
      naiveRawOutflowDecimal: formatMinorToDecimal(naiveRawOutflowMinor),
      naiveRawOutflowFormatted: formatMinorCurrency(naiveRawOutflowMinor, primaryCurrency),
      internalTransferVolumeMinor,
      internalTransferVolumeDecimal: formatMinorToDecimal(internalTransferVolumeMinor),
      internalTransferVolumeFormatted: formatMinorCurrency(internalTransferVolumeMinor, primaryCurrency),
      grossExpenseMinor,
      grossExpenseDecimal: formatMinorToDecimal(grossExpenseMinor),
      grossExpenseFormatted: formatMinorCurrency(grossExpenseMinor, primaryCurrency),
      refundNettedMinor: totalRefundNettedMinor,
      refundNettedDecimal: formatMinorToDecimal(totalRefundNettedMinor),
      refundNettedFormatted: formatMinorCurrency(totalRefundNettedMinor, primaryCurrency),
      netExpenseMinor,
      netExpenseDecimal: formatMinorToDecimal(netExpenseMinor),
      netExpenseFormatted: formatMinorCurrency(netExpenseMinor, primaryCurrency),
      overstatedSpendEliminatedMinor,
      overstatedSpendEliminatedDecimal: formatMinorToDecimal(overstatedSpendEliminatedMinor),
      overstatedSpendEliminatedFormatted: formatMinorCurrency(overstatedSpendEliminatedMinor, primaryCurrency),
      totalIncomeMinor,
      totalIncomeDecimal: formatMinorToDecimal(totalIncomeMinor),
      totalIncomeFormatted: formatMinorCurrency(totalIncomeMinor, primaryCurrency),
      netSavingsMinor,
      netSavingsDecimal: formatMinorToDecimal(netSavingsMinor),
      netSavingsFormatted: formatMinorCurrency(netSavingsMinor, primaryCurrency),
    },
    doubleEntryProof: {
      verified: doubleEntryVerified,
      unbalancedTransactionCount: unbalancedCount,
      trialBalanceSumByCurrency: Object.fromEntries(
        [...trialSumByCurrency.entries()].map(([k, v]) => [k, v.toString()])
      ),
    },
    categoryBreakdown,
    trialBalance,
    entries: ledgerEntries,
  };
}

// ---------------------------------------------------------------------------
// 8. Five Lossless Exporters (OFX 2.2, Beancount/hledger, YNAB, QIF, BOM CSV)
// ---------------------------------------------------------------------------

function xmlEsc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function exportOfx22(result, options = {}) {
  const bankId = String(options.bankId || '000000000');
  const filterAccount = options.account || '';
  const entries = filterAccount
    ? result.entries.filter((e) => e.primaryAccount === filterAccount || e.counterAccount === filterAccount)
    : result.entries;

  // Group legs per Asset / Liability account so multi-account reconciliations emit clean <STMTTRNRS> per account
  const assetOrLiabAccounts = new Set();
  for (const e of entries) {
    for (const p of e.postings) {
      if (p.account.startsWith('Assets:') || p.account.startsWith('Liabilities:')) {
        if (!filterAccount || p.account === filterAccount) {
          assetOrLiabAccounts.add(p.account);
        }
      }
    }
  }
  const accountList = [...assetOrLiabAccounts].sort();
  if (accountList.length === 0) {
    accountList.push('Assets:Bank:Primary');
  }

  const dtServer = entries[entries.length - 1]?.ofxTimestamp || '20261129000000';
  const stmtResponses = [];

  accountList.forEach((acctName, idx) => {
    const acctHash = sha256Hex(acctName).slice(0, 12).toUpperCase();
    const isCard = acctName.startsWith('Liabilities:');
    const acctTypeTag = isCard ? 'CREDITLINE' : 'CHECKING';

    const trnXml = [];
    let ledgerBalMinor = 0n;
    let currency = result.primaryCurrency;
    let dtStart = dtServer;
    let dtEnd = '19700101000000';

    for (const e of entries) {
      const leg = e.postings.find((p) => p.account === acctName);
      if (!leg) continue;
      currency = leg.currency;
      ledgerBalMinor += leg.amountMinor;
      if (e.ofxTimestamp < dtStart) dtStart = e.ofxTimestamp;
      if (e.ofxTimestamp > dtEnd) dtEnd = e.ofxTimestamp;

      const trnType =
        e.kind === 'transfer' ? 'XFER' : leg.amountMinor < 0n ? 'DEBIT' : 'CREDIT';
      const legFitid =
        leg.account === e.primaryAccount
          ? e.fitid
          : e.pairedFitid || `${e.fitid}C`;
      const safeName = xmlEsc(e.payee.slice(0, 32));
      const memoBody = `${e.description} [${e.counterAccount}] (${e.reconcileStatus})`.slice(0, 250);

      trnXml.push(
        [
          '          <STMTTRN>',
          `            <TRNTYPE>${trnType}</TRNTYPE>`,
          `            <DTPOSTED>${e.ofxTimestamp}</DTPOSTED>`,
          `            <TRNAMT>${formatMinorToDecimal(leg.amountMinor)}</TRNAMT>`,
          `            <FITID>${xmlEsc(legFitid)}</FITID>`,
          `            <NAME>${safeName}</NAME>`,
          `            <MEMO>${xmlEsc(memoBody)}</MEMO>`,
          '          </STMTTRN>',
        ].join('\n')
      );
    }

    if (dtEnd < dtStart) dtEnd = dtStart;

    stmtResponses.push(
      [
        '    <STMTTRNRS>',
        `      <TRNUID>${1001 + idx}</TRNUID>`,
        '      <STATUS><CODE>0</CODE><SEVERITY>INFO</SEVERITY></STATUS>',
        '      <STMTRS>',
        `        <CURDEF>${xmlEsc(currency)}</CURDEF>`,
        '        <BANKACCTFROM>',
        `          <BANKID>${xmlEsc(bankId)}</BANKID>`,
        `          <ACCTID>${xmlEsc(`LB-${acctHash}`)}</ACCTID>`,
        `          <ACCTTYPE>${acctTypeTag}</ACCTTYPE>`,
        '        </BANKACCTFROM>',
        '        <BANKTRANLIST>',
        `          <DTSTART>${dtStart}</DTSTART>`,
        `          <DTEND>${dtEnd}</DTEND>`,
        ...trnXml,
        '        </BANKTRANLIST>',
        '        <LEDGERBAL>',
        `          <BALAMT>${formatMinorToDecimal(ledgerBalMinor)}</BALAMT>`,
        `          <DTASOF>${dtEnd}</DTASOF>`,
        '        </LEDGERBAL>',
        '      </STMTRS>',
        '    </STMTTRNRS>',
      ].join('\n')
    );
  });

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<?OFX OFXHEADER="200" VERSION="220" SECURITY="NONE" OLDFILEUID="NONE" NEWFILEUID="NONE"?>',
    '<OFX>',
    '  <SIGNONMSGSRSV1>',
    '    <SONRS>',
    '      <STATUS><CODE>0</CODE><SEVERITY>INFO</SEVERITY></STATUS>',
    `      <DTSERVER>${dtServer}</DTSERVER>`,
    '      <LANGUAGE>ENG</LANGUAGE>',
    '    </SONRS>',
    '  </SIGNONMSGSRSV1>',
    '  <BANKMSGSRSV1>',
    ...stmtResponses,
    '  </BANKMSGSRSV1>',
    '</OFX>',
    '',
  ].join('\n');
}

function beanEsc(s) {
  return String(s ?? '').replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n/g, ' ');
}

export function exportBeancount(result, options = {}) {
  const title = options.title || `LedgerBridge Reconciled Ledger (${result.certificateId})`;
  const opCurrency = result.primaryCurrency || 'CNY';
  const earliestDate = result.entries[0]?.dateIso || '2026-01-01';
  const openDate = `${earliestDate.slice(0, 4)}-01-01`;

  const accountCurrencies = new Map();
  for (const e of result.entries) {
    for (const p of e.postings) {
      if (!accountCurrencies.has(p.account)) {
        accountCurrencies.set(p.account, new Set());
      }
      accountCurrencies.get(p.account).add(p.currency);
    }
  }

  const lines = [
    `; Generated offline by LedgerBridge (${result.certificateId})`,
    `; Double-Entry Proof: verified=${result.doubleEntryProof.verified}, transfersDeduplicated=${result.transferPairsMatched}, refundsLinked=${result.refundsLinkedCount}`,
    `option "title" "${beanEsc(title)}"`,
    `option "operating_currency" "${beanEsc(opCurrency)}"`,
    '',
  ];

  for (const acct of [...accountCurrencies.keys()].sort()) {
    const curs = [...accountCurrencies.get(acct)].sort().join(',');
    lines.push(`${openDate} open ${acct} ${curs}`);
  }
  lines.push('');

  for (const e of result.entries) {
    const narration =
      e.kind === 'refund' && e.linkedExpenseFitid
        ? `${e.description} [Netted against ${e.linkedExpenseFitid}]`
        : e.description;
    lines.push(`${e.dateIso} * "${beanEsc(e.payee)}" "${beanEsc(narration)}"`);
    lines.push(`  fitid: "${e.fitid}"`);
    lines.push(`  status: "${e.reconcileStatus}"`);
    for (const p of e.postings) {
      const amtStr = formatMinorToDecimal(p.amountMinor);
      lines.push(`  ${p.account.padEnd(38, ' ')} ${amtStr.padStart(12, ' ')} ${p.currency}`);
    }
    lines.push('');
  }

  return lines.join('\n');
}

export function exportHledger(result) {
  const opCurrency = result.primaryCurrency || 'CNY';
  const accounts = new Set();
  for (const e of result.entries) {
    for (const p of e.postings) accounts.add(p.account);
  }

  const lines = [
    `; hledger journal generated offline by LedgerBridge (${result.certificateId})`,
    `commodity 1,000.00 ${opCurrency}`,
    '',
  ];
  for (const acct of [...accounts].sort()) {
    lines.push(`account ${acct}`);
  }
  lines.push('');

  for (const e of result.entries) {
    lines.push(`${e.dateIso} * ${e.payee} | ${e.description.replace(/\r?\n/g, ' ')}`);
    lines.push(`    ; fitid: ${e.fitid}, status: ${e.reconcileStatus}`);
    for (const p of e.postings) {
      const amtStr = formatMinorToDecimal(p.amountMinor);
      lines.push(`    ${p.account.padEnd(38, ' ')}  ${amtStr} ${p.currency}`);
    }
    lines.push('');
  }

  return lines.join('\n');
}

export function exportYnabCsv(result, options = {}) {
  const filterAccount = options.account || '';
  const rows = [['Date', 'Payee', 'Memo', 'Outflow', 'Inflow']];

  for (const e of result.entries) {
    if (filterAccount && e.primaryAccount !== filterAccount && e.counterAccount !== filterAccount) {
      continue;
    }

    let signedMinor = e.signedMinor;
    let payee = e.payee;
    if (e.kind === 'transfer') {
      if (filterAccount && e.counterAccount === filterAccount) {
        signedMinor = -e.signedMinor;
        payee = `Transfer : ${e.primaryAccount}`;
      } else {
        payee = `Transfer : ${e.counterAccount}`;
      }
    }

    const outflow = signedMinor < 0n ? formatMinorToDecimal(signedMinor, { absolute: true }) : '';
    const inflow = signedMinor > 0n ? formatMinorToDecimal(signedMinor, { absolute: true }) : '';
    const memo = `${e.description} [${e.reconcileStatus} · ${e.fitid}]`;

    rows.push([e.dateIso, payee, memo, outflow, inflow]);
  }

  return serializeCsvRows(rows, { leadingBom: false });
}

export function exportQif(result, options = {}) {
  const qifType = options.accountType === 'ccard' ? 'CCard' : 'Bank';
  const lines = [`!Type:${qifType}`];

  for (const e of result.entries) {
    const catLine =
      e.kind === 'transfer' ? `L[${e.counterAccount}]` : `L${e.counterAccount}`;
    lines.push(`D${e.dateIso}`);
    lines.push(`T${formatMinorToDecimal(e.signedMinor)}`);
    lines.push(`P${e.payee.replace(/\r?\n/g, ' ')}`);
    lines.push(`M${e.description.replace(/\r?\n/g, ' ')} (${e.fitid})`);
    lines.push(catLine);
    lines.push('^');
  }

  return lines.join('\n') + '\n';
}

export function exportMasterCsv(result, { lang = 'zh' } = {}) {
  const isZh = lang === 'zh';
  const header = isZh
    ? [
        '流水编号',
        '日期',
        '时间',
        '分录类型',
        '主账户',
        '对手账户或分类',
        '商户与交易对方',
        '摘要说明',
        '原始收支金额',
        '已冲抵退款额',
        '净支出计入额',
        '币种',
        '对账状态',
        'FITID唯一防重码',
      ]
    : [
        'EntryID',
        'Date',
        'Time',
        'Kind',
        'PrimaryAccount',
        'CounterAccount',
        'Payee',
        'Description',
        'SignedAmount',
        'RefundNetted',
        'NetExpenseImpact',
        'Currency',
        'ReconcileStatus',
        'FITID',
      ];

  const rows = [header];
  for (const e of result.entries) {
    rows.push([
      e.entryId,
      e.dateIso,
      e.timeIso,
      e.kind,
      e.primaryAccount,
      e.counterAccount,
      e.payee,
      e.description,
      formatMinorToDecimal(e.signedMinor),
      formatMinorToDecimal(e.refundNettedMinor),
      formatMinorToDecimal(e.netExpenseMinor),
      e.currency,
      e.reconcileStatus,
      e.fitid,
    ]);
  }

  return serializeCsvRows(rows, { leadingBom: true });
}

export function exportMarkdownCertificate(result, { lang = 'zh' } = {}) {
  const s = result.summary;
  const isZh = lang === 'zh';

  const catLines =
    result.categoryBreakdown.length > 0
      ? result.categoryBreakdown
          .map((c) => `| \`${c.account}\` | ${c.txCount} | **${c.netFormatted}** |`)
          .join('\n')
      : isZh
        ? '| *(暂无净支出项)* | 0 | ¥0.00 |'
        : '| *(no net expenses)* | 0 | $0.00 |';

  if (isZh) {
    return [
      `# LedgerBridge 多账单对账与复式试算平衡报告 (\`${result.certificateId}\`)`,
      '',
      `- **分精度零浮点漂移校验**: \`SUM(postings) === 0\` -> **${result.doubleEntryProof.verified ? '通过 (0 误差)' : '异常'}**`,
      `- **识别账单份数**: \`${result.parsedFiles.length}\` 份（原始有效记录 \`${result.rawRecordCount}\` 条，已过滤关闭未成交单 \`${result.ignoredClosedCount}\` 条）`,
      `- **跨账户内转自动抵消**: \`${result.transferPairsMatched}\` 组（消除虚增流水 **${s.internalTransferVolumeFormatted}**）`,
      `- **全额与部分退款冲抵**: \`${result.refundsLinkedCount}\` 笔（冲抵退款 **${s.refundNettedFormatted}**）`,
      '',
      '## 一、真实收支净额对账表',
      '',
      '| 指标项 | 金额 | 说明 |',
      '| :--- | ---: | :--- |',
      `| 未去重原始总流出 | ${s.naiveRawOutflowFormatted} | 直接把各表支出相加会虚增的毛流出 |`,
      `| 跨卡还款/提现/互转抵消 | -${s.internalTransferVolumeFormatted} | 已合并为资产与负债间内部划转 |`,
      `| 冲抵前毛消费支出 | ${s.grossExpenseFormatted} | 剔除内部转账后的消费总额 |`,
      `| 退款冲抵金额 | -${s.refundNettedFormatted} | 已回溯冲减原消费科目 |`,
      `| **真实净消费支出 (Net Spend)** | **${s.netExpenseFormatted}** | **最终计入损益表的真实花销** |`,
      `| 真实总收入 | ${s.totalIncomeFormatted} | 剔除退款与内转后的净收入 |`,
      `| **本期净结余** | **${s.netSavingsFormatted}** | 真实总收入 - 真实净消费支出 |`,
      '',
      '## 二、支出分类净额拆解',
      '',
      '| 科目分类 | 笔数 | 冲抵退款后净支出 |',
      '| :--- | ---: | ---: |',
      catLines,
      '',
    ].join('\n');
  }

  return [
    `# LedgerBridge Multi-Statement Reconciliation & Double-Entry Certificate (\`${result.certificateId}\`)`,
    '',
    `- **BigInt Minor-Unit Double-Entry Proof**: \`SUM(postings) === 0\` -> **${result.doubleEntryProof.verified ? 'VERIFIED (0 cent drift)' : 'FAILED'}**`,
    `- **Statements Parsed**: \`${result.parsedFiles.length}\` (raw active rows: \`${result.rawRecordCount}\`, unpaid closed skipped: \`${result.ignoredClosedCount}\`)`,
    `- **Cross-Account Transfers Deduplicated**: \`${result.transferPairsMatched}\` pair(s) (**${s.internalTransferVolumeFormatted}** removed from fake spend)`,
    `- **Full & Partial Refunds Netted**: \`${result.refundsLinkedCount}\` refund(s) (**${s.refundNettedFormatted}** credited against purchases)`,
    '',
    '## 1. True Net Spend vs Naive Outflow Summary',
    '',
    '| Metric | Amount | Accounting Note |',
    '| :--- | ---: | :--- |',
    `| Naive Raw Outflow Sum | ${s.naiveRawOutflowFormatted} | Inflated sum before transfer & refund netting |`,
    `| Internal Transfers Deduplicated | -${s.internalTransferVolumeFormatted} | Reclassified as balanced Asset/Liability transfers |`,
    `| Gross Spend (Before Refunds) | ${s.grossExpenseFormatted} | Real merchant outflows excluding transfers |`,
    `| Refunds & Chargebacks Netted | -${s.refundNettedFormatted} | Linked back to original Expense accounts |`,
    `| **True Net Spend** | **${s.netExpenseFormatted}** | **Exact integer-cent net expenditure** |`,
    `| True Total Income | ${s.totalIncomeFormatted} | Excludes refunds and wallet top-ups |`,
    `| **Net Period Savings** | **${s.netSavingsFormatted}** | True Income minus True Net Spend |`,
    '',
    '## 2. Net Spend by Double-Entry Category',
    '',
    '| Expense Account | Count | Net Spend (Post-Refund) |',
    '| :--- | ---: | ---: |',
    catLines,
    '',
  ].join('\n');
}
