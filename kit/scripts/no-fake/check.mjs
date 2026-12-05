#!/usr/bin/env node
// no-fake-code checker — finds fake buttons, mock data and placeholder code.
// Zero dependencies. Node >= 18. https://github.com/DoTienSy/no-fake-code
//
//   node scripts/no-fake/check.mjs                 scan the whole project
//   node scripts/no-fake/check.mjs --changed       only files changed vs HEAD (+ untracked)
//   node scripts/no-fake/check.mjs --staged        only staged files (used by the git hook)
//   node scripts/no-fake/check.mjs --tamper <ref>  report changes to protected files / new ignores since <ref>
//   node scripts/no-fake/check.mjs --json          machine-readable output
//   node scripts/no-fake/check.mjs --lang vi       Vietnamese messages
//
// Silence one finding (a human must approve this):
//   // no-fake-ignore: <reason of at least 4 characters>
// on the same line or the line above.

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

export const VERSION = '1.3.0';

// Keys that make an object literal look like a business record (price, email…).
const RECORD_KEYS = 'price|amount|total|subtotal|cost|fee|balance|revenue|salary|income|stock|quantity|qty|email|phone|address|rating|reviews?|sales|views|likes|followers|createdAt|created_at|updatedAt|updated_at|orderDate|avatar|imageUrl|image_url|username|fullName|full_name|firstName|first_name|lastName|last_name|customerName|sku|discount';
const RECORD_KEY_RE = new RegExp(`\\b(?:${RECORD_KEYS})['"]?\\s*:\\s*(?:['"\`]|-?\\d)`, 'g');

// --- rules ------------------------------------------------------------------
// scope: 'app' = application code, 'test' = test files.
// re: matched per line. find(text): whole-file matcher returning match indexes.

export const RULES = [
  {
    id: 'todo-marker', severity: 'error', scope: 'app',
    re: /\b(TODO|FIXME|HACK)\b/,
    en: 'Unfinished work marker (TODO/FIXME/HACK). Finish it or ask the user.',
    vi: 'Còn đánh dấu việc chưa làm (TODO/FIXME/HACK). Làm cho xong hoặc hỏi người dùng.',
  },
  {
    id: 'not-implemented', severity: 'error', scope: 'app',
    re: /not[\s_-]*implemented|coming[\s_-]*soon|under[\s_-]*construction|chưa\s+(được\s+)?(làm|triển\s*khai|hỗ\s*trợ)|đang\s+phát\s+triển|sắp\s+ra\s+mắt/i,
    en: 'Placeholder for a feature that does not exist ("not implemented", "coming soon").',
    vi: 'Chỗ giữ chỗ cho tính năng chưa có ("not implemented", "coming soon", "đang phát triển").',
  },
  {
    id: 'lorem-ipsum', severity: 'error', scope: 'app',
    re: /lorem\s+ipsum/i,
    en: 'Lorem ipsum filler text.',
    vi: 'Chữ lorem ipsum giả.',
  },
  {
    id: 'mock-data', severity: 'error', scope: 'app',
    re: /\b(mock|fake|dummy|stub|hard_?coded)_?(data|users?|items?|products?|orders?|posts?|customers?|list|response|results?|db|api|stats|records?|rows?)\b/i,
    en: 'Mock/fake data in app code. Read it from the real data source.',
    vi: 'Dữ liệu giả trong code app. Phải đọc từ nguồn dữ liệu thật.',
  },
  {
    id: 'hardcoded-records', severity: 'error', scope: 'app',
    find: findRecordArrays,
    en: 'Hardcoded list of business records (price, email, total…) — fake data, whatever its name. Load it from the real data source.',
    vi: 'Danh sách bản ghi viết cứng (giá, email, tổng tiền…) — dữ liệu giả dù đặt tên gì. Phải tải từ nguồn dữ liệu thật.',
  },
  {
    id: 'mock-import', severity: 'error', scope: 'app',
    re: /(?:\bfrom\s+|\bimport\s*\(\s*|\brequire\s*\(\s*)['"](?:\.{1,2}\/|\/|@\/|~\/|src\/)[^'"]*(?:mock|fixture|fake|dummy|stub|seed|sample[-_]?data|__mocks__)[^'"]*['"]/i,
    en: 'App code imports from a mock/fixture/seed file — fake data hidden in a file the checker skips.',
    vi: 'Code app import từ file mock/fixture/seed — giấu dữ liệu giả vào file được bỏ qua.',
  },
  {
    id: 'mock-library', severity: 'error', scope: 'app',
    re: /(?:\bfrom\s+|\brequire\s*\(\s*|\bimport\s*\(\s*)['"](?:@faker-js\/faker|faker|casual|chance|@ngneat\/falso|msw|msw\/browser|msw\/node|json-server|miragejs)['"]|^\s*(?:from\s+faker\s+import|import\s+faker)\b/,
    en: 'Fake-data or API-mocking library used in app code (faker, msw, miragejs…).',
    vi: 'Dùng thư viện tạo dữ liệu giả / giả lập API trong code app (faker, msw, miragejs…).',
  },
  {
    id: 'static-api-route', severity: 'error', scope: 'app',
    find: (text) => indexes(text, /(?:Response|NextResponse|res|reply|c)\.(?:json|send)\(\s*(?:\[\s*\{|\{\s*['"]?\w+['"]?\s*:\s*\[\s*\{)/g),
    en: 'API endpoint returns a hardcoded list — a fake backend. Query the real data store.',
    vi: 'API trả về danh sách viết cứng — backend giả. Phải truy vấn kho dữ liệu thật.',
  },
  {
    id: 'catch-fake-fallback', severity: 'error', scope: 'app',
    find: (text) => [
      ...indexes(text, /catch\s*(?:\([^)]*\))?\s*\{\s*(?:(?:\/\/[^\n]*|console\.\w+\([^)]*\);?)\s*)*return\s+(?:\[\s*\{|\{\s*['"]?\w+['"]?\s*:)/g),
      ...indexes(text, /\.catch\(\s*(?:\(\s*\w*\s*\)|\w+)\s*=>\s*(?:\[\s*\{|\(\s*\{\s*\w+\s*:)/g),
    ],
    en: 'On error, returns made-up data — hides a missing or broken backend. Show an error state instead.',
    vi: 'Khi lỗi lại trả dữ liệu bịa — che giấu backend hỏng/không có. Hãy hiện trạng thái lỗi.',
  },
  {
    id: 'empty-handler', severity: 'error', scope: 'app',
    re: /\bon[A-Z]\w*\s*=\s*\{\s*(async\s*)?\(\s*[^)]*\)\s*=>\s*(\{\s*\}|null|undefined|void\s+0)\s*\}/,
    en: 'Event handler that does nothing — a fake button.',
    vi: 'Hàm xử lý sự kiện rỗng — nút bấm giả.',
  },
  {
    id: 'log-only-handler', severity: 'error', scope: 'app',
    re: /\bon[A-Z]\w*\s*=\s*\{\s*(async\s*)?\(\s*[^)]*\)\s*=>\s*\{?\s*(console\.\w+|alert)\s*\(/,
    en: 'Event handler that only logs or alerts — a fake button.',
    vi: 'Hàm xử lý sự kiện chỉ console.log/alert — nút bấm giả.',
  },
  {
    id: 'fake-latency', severity: 'error', scope: 'app',
    re: /setTimeout\s*\(\s*\(\s*\)\s*=>\s*resolve\s*\(\s*[\[{'"`\w]/,
    en: 'Fake API: resolves hardcoded data after a timeout.',
    vi: 'API giả: trả dữ liệu cứng sau setTimeout.',
  },
  {
    id: 'placeholder-secret', severity: 'error', scope: 'app',
    re: /YOUR_[A-Z0-9_]*(KEY|TOKEN|SECRET|URL)|your[-_ ]?api[-_ ]?key|api\.example\.com|sk-x{4,}|<your[-_ ][a-z-]+>/i,
    en: 'Placeholder credential or URL. Ask the user for the real value and read it from env.',
    vi: 'Key/URL giả. Hỏi người dùng giá trị thật và đọc từ biến môi trường.',
  },
  {
    id: 'hardcoded-secret', severity: 'error', scope: 'app',
    re: /\b(sk_live_[0-9a-zA-Z]{10,}|sk_test_[0-9a-zA-Z]{10,}|sk-[A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9]{30,}|eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,})/,
    en: 'Secret key hardcoded in source. Move it to an environment variable.',
    vi: 'Khóa bí mật viết thẳng trong code. Chuyển sang biến môi trường.',
  },
  {
    id: 'catch-empty-fallback', severity: 'warn', scope: 'app',
    find: (text) => indexes(text, /catch\s*(?:\([^)]*\))?\s*\{\s*(?:(?:\/\/[^\n]*|console\.\w+\([^)]*\);?)\s*)*return\s+(?:\[\s*\]|\{\s*\}|null)\s*;?\s*\}/g),
    en: 'Error swallowed and an empty result returned — the user never sees that loading failed.',
    vi: 'Nuốt lỗi và trả kết quả rỗng — người dùng không biết tải dữ liệu bị lỗi.',
  },
  {
    id: 'local-storage-db', severity: 'warn', scope: 'app',
    re: /\blocalStorage\.setItem\s*\(/,
    en: 'localStorage is not a database. Fine for preferences, fake for business data.',
    vi: 'localStorage không phải database. Dùng cho cài đặt thì được, cho dữ liệu nghiệp vụ là giả.',
  },
  {
    id: 'alert-call', severity: 'warn', scope: 'app',
    re: /(^|[^.\w])alert\s*\(/,
    en: 'alert() is often used to fake a success message. Make sure the action really happened.',
    vi: 'alert() thường dùng để giả thông báo thành công. Kiểm tra hành động có chạy thật không.',
  },
  {
    id: 'resolved-literal', severity: 'warn', scope: 'app',
    re: /Promise\.resolve\s*\(\s*[\[{]/,
    en: 'Promise.resolve(literal) in app code often fakes an API call.',
    vi: 'Promise.resolve(dữ liệu cứng) trong code app thường là API giả.',
  },
  {
    id: 'random-data', severity: 'warn', scope: 'app',
    re: /Math\.random\s*\(\s*\)\s*\*\s*\d{2,}/,
    en: 'Math.random() used to produce numbers — fake stats?',
    vi: 'Dùng Math.random() tạo số liệu — số liệu giả?',
  },
  // --- test files: tests that cannot catch anything are a way to cheat ---
  {
    id: 'test-disabled', severity: 'error', scope: 'test',
    re: /\b(?:it|test|describe|context)\.(?:skip|only|todo)\s*\(|\b(?:xit|xtest|xdescribe|fit|fdescribe)\s*\(|@pytest\.mark\.skip|\bpytest\.skip\s*\(|@unittest\.skip/,
    en: 'Test skipped or focused (.skip / .only / xit). Every test must run.',
    vi: 'Test bị bỏ qua hoặc chạy riêng (.skip / .only / xit). Mọi test phải được chạy.',
  },
  {
    id: 'test-cant-fail', severity: 'error', scope: 'test',
    re: /expect\(\s*(?:true|false|1|0|null|undefined|['"][^'"]*['"])\s*\)\s*\.\s*(?:not\s*\.\s*)?(?:toBe|toEqual|toBeTruthy|toBeFalsy|toStrictEqual|toBeDefined)\b|\bassert(?:\.ok|\.equal|\.strictEqual)?\(\s*(?:true|1)\s*[,)]|^\s*assert\s+True\b/,
    en: 'Assertion that can never fail (expect(true)…). It proves nothing.',
    vi: 'Phép kiểm tra không bao giờ sai (expect(true)…). Không chứng minh được gì.',
  },
  {
    id: 'e2e-network-mocked', severity: 'warn', scope: 'test',
    re: /\bpage\.route\s*\(|\bcy\.intercept\s*\([^)]*,\s*[\[{'"]/,
    en: 'Network mocked in a browser test. The persistence test must hit the real backend.',
    vi: 'Giả lập mạng trong test trình duyệt. Test lưu dữ liệu phải gọi backend thật.',
  },
];

// Changing these needs a human: they are what keeps the agent honest.
export const PROTECTED = [
  /^scripts\/no-fake\//,
  /^nofake\.config\.json$/,
  /^\.githooks\//,
  /^\.github\/workflows\/no-fake\.yml$/,
  /^\.github\/CODEOWNERS$/,
  /^\.claude\/settings\.json$/,
  /^\.agents\/hooks\.json$/,
  /^\.claude\/agents\/fake-hunter\.md$/,
  /^\.(?:agents|claude)\/skills\/no-fake-code\//,
  /^\.agents\/workflows\/(?:build-real|fake-hunt)\.md$/,
];

export function isProtected(rel) {
  const p = rel.replace(/\\/g, '/').replace(/^\.\//, '');
  return PROTECTED.some((re) => re.test(p));
}

const DEFAULT_EXTENSIONS = [
  '.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs', '.vue', '.svelte', '.astro', '.py',
];

// Never scanned: dependencies, build output, and places where sample data is legitimate.
const SKIP_DIR = /(^|\/)(node_modules|\.git|dist|build|out|\.next|\.nuxt|\.output|\.svelte-kit|\.vercel|coverage|vendor|venv|\.venv|__pycache__|__mocks__|__fixtures__|fixtures|stories|\.storybook|seeds?|migrations|\.agents|\.claude|\.cursor)(\/|$)/;
const SKIP_FILE = /(\.(stories|story|d)\.[a-z]+$)|((^|\/)(seed|seeds)\.[a-z]+$)|((^|\/)scripts\/no-fake\/)|((^|\/)(playwright|vitest|jest|cypress)\.config\.[a-z]+$)/;
// Test files: mocks are allowed, but tests must not be disabled or rigged.
const TEST_PATH = /(^|\/)(tests?|__tests__|e2e|cypress|playwright|specs?)(\/|$)|\.(test|spec)\.[a-z]+$|(^|\/)test_[^/]+\.py$|_test\.py$/;

const IGNORE_COMMENT = /no-fake-ignore\s*:\s*\S.{3,}/;
const IGNORE_WITHOUT_REASON = /no-fake-ignore(?!\s*:\s*\S.{3,})/;
const ENV_FILE = /(^|\/)\.env(\.(local|development|dev|production|prod|staging|test))?$/;

export function classify(file) {
  const f = file.replace(/\\/g, '/');
  if (SKIP_DIR.test(f) || SKIP_FILE.test(f)) return 'skip';
  if (TEST_PATH.test(f)) return 'test';
  return 'app';
}

// --- helpers ----------------------------------------------------------------

function indexes(text, re) {
  const out = [];
  for (const m of text.matchAll(re)) out.push(m.index);
  return out;
}

// Returns the bracketed text starting at text[start] (an opening bracket), skipping strings and comments.
function sliceBalanced(text, start, max = 20000) {
  const open = text[start];
  const close = open === '[' ? ']' : open === '{' ? '}' : ')';
  let depth = 0;
  const end = Math.min(text.length, start + max);
  for (let i = start; i < end; i++) {
    const ch = text[i];
    if (ch === '"' || ch === "'" || ch === '`') {
      for (i++; i < end && text[i] !== ch; i++) if (text[i] === '\\') i++;
      continue;
    }
    if (ch === '/' && text[i + 1] === '/') {
      while (i < end && text[i] !== '\n') i++;
      continue;
    }
    if (ch === '/' && text[i + 1] === '*') {
      const j = text.indexOf('*/', i + 2);
      i = j === -1 ? end : j + 1;
      continue;
    }
    if (ch === open) depth++;
    else if (ch === close && --depth === 0) return text.slice(start, i + 1);
  }
  return null;
}

// An array of 2+ object literals carrying 2+ business fields with literal values.
export function findRecordArrays(text) {
  const out = [];
  const start = /\[\s*\{/g;
  let m;
  while ((m = start.exec(text))) {
    const body = sliceBalanced(text, m.index);
    if (!body) continue;
    const objects = (body.match(/\}\s*,\s*\{/g) || []).length + 1;
    const fields = (body.match(RECORD_KEY_RE) || []).length;
    if (objects >= 2 && fields >= 2) {
      out.push(m.index);
      start.lastIndex = m.index + body.length;
    }
  }
  return out;
}

function git(root, args) {
  return execFileSync('git', ['-C', root, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    maxBuffer: 64 * 1024 * 1024,
  });
}

export function isGitRepo(root) {
  try {
    return git(root, ['rev-parse', '--is-inside-work-tree']).trim() === 'true';
  } catch {
    return false;
  }
}

function lines(text) {
  return text.split('\n').map((s) => s.trim()).filter(Boolean);
}

function walk(root, dir = '', out = []) {
  for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const rel = dir ? `${dir}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      if (!SKIP_DIR.test(rel)) walk(root, rel, out);
    } else if (entry.isFile()) {
      out.push(rel);
    }
  }
  return out;
}

export function loadConfig(root) {
  const file = path.join(root, 'nofake.config.json');
  if (!fs.existsSync(file)) return {};
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    throw new Error(`nofake.config.json is not valid JSON: ${err.message}`);
  }
}

function listFiles(root, mode, useGit) {
  if (mode === 'staged') {
    return lines(git(root, ['diff', '--cached', '--name-only', '--relative', '--diff-filter=ACMR']));
  }
  if (mode === 'changed') {
    let changed = [];
    try {
      changed = lines(git(root, ['diff', '--name-only', '--relative', '--diff-filter=ACMR', 'HEAD']));
    } catch {
      changed = lines(git(root, ['diff', '--cached', '--name-only', '--relative', '--diff-filter=ACMR']));
    }
    const untracked = lines(git(root, ['ls-files', '--others', '--exclude-standard']));
    return [...new Set([...changed, ...untracked])];
  }
  if (useGit) {
    return lines(git(root, ['ls-files', '--cached', '--others', '--exclude-standard']));
  }
  return walk(root);
}

// --- scanning ---------------------------------------------------------------

export function scanText(text, file, rules = RULES, kind = classify(file)) {
  if (kind === 'skip') return [];
  const findings = [];
  const src = text.split(/\r?\n/);
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === '\n') starts.push(i + 1);
  const lineOf = (index) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= index) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  };
  const isIgnored = (i) => IGNORE_COMMENT.test(src[i] || '') || (i > 0 && IGNORE_COMMENT.test(src[i - 1]));
  const add = (rule, i, column) => findings.push({
    file, line: i + 1, column, rule: rule.id, severity: rule.severity, ignored: isIgnored(i),
    en: rule.en, vi: rule.vi, snippet: (src[i] || '').trim().slice(0, 160),
  });

  const active = rules.filter((r) => r.scope === kind);
  src.forEach((line, i) => {
    if (IGNORE_WITHOUT_REASON.test(line)) {
      findings.push({
        file, line: i + 1, column: line.search(/no-fake-ignore/) + 1,
        rule: 'ignore-needs-reason', severity: 'error', ignored: false,
        en: 'no-fake-ignore needs a reason: "no-fake-ignore: why this is OK".',
        vi: 'no-fake-ignore cần lý do: "no-fake-ignore: lý do vì sao chấp nhận được".',
        snippet: line.trim().slice(0, 160),
      });
    }
    for (const rule of active) {
      if (!rule.re) continue;
      const m = rule.re.exec(line);
      if (m) add(rule, i, m.index + 1);
    }
  });
  for (const rule of active) {
    if (!rule.find) continue;
    for (const index of rule.find(text)) {
      const i = lineOf(index);
      add(rule, i, index - starts[i] + 1);
    }
  }
  return findings;
}

function summarize(base, findings, filesScanned) {
  const active = findings.filter((f) => !f.ignored);
  return {
    version: VERSION,
    ...base,
    filesScanned,
    errors: active.filter((f) => f.severity === 'error').length,
    warnings: active.filter((f) => f.severity === 'warn').length,
    ignored: findings.filter((f) => f.ignored).length,
    findings,
  };
}

function activeRules(config) {
  const overrides = config.rules || {};
  return RULES
    .filter((r) => overrides[r.id] !== 'off')
    .map((r) => (overrides[r.id] ? { ...r, severity: overrides[r.id] } : r));
}

export function scan({ root = process.cwd(), mode = 'all' } = {}) {
  root = path.resolve(root);
  const config = loadConfig(root);
  const useGit = isGitRepo(root);
  if ((mode === 'changed' || mode === 'staged') && !useGit) mode = 'all';

  const extensions = config.extensions || DEFAULT_EXTENSIONS;
  const userExcludes = (config.exclude || []).map((p) => p.replace(/\\/g, '/').replace(/^\.\//, ''));
  const rules = activeRules(config);

  const files = listFiles(root, mode, useGit)
    .map((f) => f.replace(/\\/g, '/'))
    .filter((f) =>
      extensions.includes(path.extname(f).toLowerCase()) &&
      classify(f) !== 'skip' &&
      !userExcludes.some((p) => f === p || f.startsWith(p.endsWith('/') ? p : `${p}/`)));

  const findings = [];
  for (const file of files) {
    let text;
    try {
      text = mode === 'staged'
        ? git(root, ['show', `:./${file}`])
        : fs.readFileSync(path.join(root, file), 'utf8');
    } catch {
      continue; // deleted or unreadable
    }
    findings.push(...scanText(text, file, rules));
  }

  // Repository-level check: real secrets must never be committed.
  if (useGit && (config.rules || {})['env-committed'] !== 'off') {
    const tracked = mode === 'staged'
      ? lines(git(root, ['diff', '--cached', '--name-only', '--relative', '--diff-filter=ACMR']))
      : lines(git(root, ['ls-files']));
    for (const f of tracked.filter((t) => ENV_FILE.test(t))) {
      findings.push({
        file: f, line: 0, column: 0, rule: 'env-committed', severity: 'error', ignored: false,
        en: 'Secret .env file is tracked by git. Run: git rm --cached ' + f + ' and add it to .gitignore.',
        vi: 'File .env chứa bí mật đang bị git theo dõi. Chạy: git rm --cached ' + f + ' và thêm vào .gitignore.',
        snippet: '',
      });
    }
  }

  const configOverrides = Object.entries(config.rules || {}).map(([rule, level]) => ({ rule, level }));
  return summarize({ root, mode, configOverrides, configExcludes: userExcludes }, findings, files.length);
}

// Everything an agent could do to weaken the checks, since <base>:
// protected files changed, test files deleted, new no-fake-ignore comments.
export function tamper({ root = process.cwd(), base } = {}) {
  root = path.resolve(root);
  if (!base) throw new Error('--tamper needs a git ref to compare with, e.g. --tamper origin/main');
  if (!isGitRepo(root)) throw new Error('--tamper needs a git repository');
  try {
    git(root, ['rev-parse', '--verify', `${base}^{commit}`]);
  } catch {
    throw new Error(`git ref not found: ${base}`);
  }
  const findings = [];
  const push = (file, line, rule, en, vi, snippet = '') =>
    findings.push({ file, line, column: line ? 1 : 0, rule, severity: 'error', ignored: false, en, vi, snippet });

  const changes = lines(git(root, ['diff', '--name-status', '--relative', '-M', base]))
    .map((l) => l.split('\t'))
    .map(([status, a, b]) => ({ status: status[0], file: b || a, from: a }));
  const untracked = lines(git(root, ['ls-files', '--others', '--exclude-standard']))
    .map((f) => ({ status: 'A', file: f, from: f }));
  const all = [...changes, ...untracked];

  for (const c of all) {
    const touched = [c.file, c.from].find((f) => isProtected(f));
    if (touched) {
      const verb = { A: 'added', D: 'deleted', R: 'renamed', M: 'modified' }[c.status] || 'changed';
      const viVerb = { A: 'thêm', D: 'xóa', R: 'đổi tên', M: 'sửa' }[c.status] || 'thay đổi';
      push(touched, 0, 'protected-file-changed',
        `Protected no-fake-code file ${verb}. A human must review and approve this change.`,
        `File được bảo vệ của no-fake-code đã bị ${viVerb}. Cần người duyệt thay đổi này.`);
    }
    const testGone = c.status === 'D' || (c.status === 'R' && classify(c.file) !== 'test');
    if (testGone && classify(c.from) === 'test') {
      push(c.from, 0, 'test-deleted',
        'Test file deleted or moved. Deleting tests is a way to make checks pass — a human must approve.',
        'File test bị xóa/di chuyển. Xóa test là cách lách kiểm tra — cần người duyệt.');
    }
  }

  // New ignore comments in committed/working changes — only where they can silence something:
  // files the checker scans. Kit files are already reported above as protected-file-changed.
  const tamperConfig = loadConfig(root);
  // Union with the defaults: shrinking "extensions" in the config must not hide a new ignore.
  const scannedExt = [...DEFAULT_EXTENSIONS, ...(tamperConfig.extensions || [])];
  const canSilence = (f) => !!f && !isProtected(f) && classify(f) !== 'skip' &&
    scannedExt.includes(path.extname(f).toLowerCase());
  const diff = git(root, ['diff', '-U0', '--relative', base]);
  let file = null;
  let lineNo = 0;
  for (const l of diff.split('\n')) {
    if (l.startsWith('+++ ')) file = l.slice(4).replace(/^b\//, '');
    else if (l.startsWith('@@')) lineNo = Number((/\+(\d+)/.exec(l) || [0, 0])[1]);
    else if (l.startsWith('+')) {
      if (/no-fake-ignore/.test(l) && canSilence(file)) {
        push(file, lineNo, 'new-ignore',
          'New no-fake-ignore comment. Only a human may approve silencing the checker.',
          'Thêm chú thích no-fake-ignore mới. Chỉ người mới được duyệt việc tắt kiểm tra.', l.slice(1).trim());
      }
      lineNo++;
    }
  }
  for (const u of untracked) {
    if (!canSilence(u.file)) continue;
    let text = '';
    try {
      text = fs.readFileSync(path.join(root, u.file), 'utf8');
    } catch {
      continue;
    }
    text.split(/\r?\n/).forEach((l, i) => {
      if (/no-fake-ignore/.test(l)) {
        push(u.file, i + 1, 'new-ignore',
          'New no-fake-ignore comment. Only a human may approve silencing the checker.',
          'Thêm chú thích no-fake-ignore mới. Chỉ người mới được duyệt việc tắt kiểm tra.', l.trim());
      }
    });
  }

  return summarize({ root, mode: `tamper since ${base}` }, findings, all.length);
}

export function format(result, lang = 'en') {
  const vi = lang === 'vi';
  const out = [];
  out.push(vi
    ? `no-fake-code: đã quét ${result.filesScanned} file (chế độ: ${result.mode})`
    : `no-fake-code: scanned ${result.filesScanned} files (mode: ${result.mode})`, '');
  const order = { error: 0, warn: 1 };
  const sorted = [...result.findings].sort((a, b) =>
    (a.ignored - b.ignored) || (order[a.severity] - order[b.severity]) ||
    a.file.localeCompare(b.file) || a.line - b.line);
  for (const f of sorted) {
    const icon = f.ignored ? '·' : f.severity === 'error' ? '✖' : '⚠';
    const where = f.line ? `${f.file}:${f.line}:${f.column}` : f.file;
    const tag = f.ignored ? (vi ? ' (đã bỏ qua)' : ' (ignored)') : '';
    out.push(`${icon} ${where}  ${f.rule}${tag}  ${vi ? f.vi : f.en}`);
    if (f.snippet) out.push(`    ${f.snippet}`);
  }
  if (result.findings.length) out.push('');
  // Never hide what the config switched off: a human should see it every time.
  const off = (result.configOverrides || []).map((o) => `${o.rule}=${o.level}`);
  if (off.length || (result.configExcludes || []).length) {
    out.push(vi
      ? `⚠ nofake.config.json đang nới lỏng kiểm tra: ${[...off, ...(result.configExcludes || []).map((e) => `bỏ qua ${e}`)].join(', ')}. Hãy chắc rằng chính bạn đã duyệt việc này.`
      : `⚠ nofake.config.json relaxes the checks: ${[...off, ...(result.configExcludes || []).map((e) => `exclude ${e}`)].join(', ')}. Make sure a human approved this.`);
  }
  if (result.errors === 0) {
    out.push(vi
      ? `✅ Không có code giả. (${result.warnings} cảnh báo, ${result.ignored} đã bỏ qua)`
      : `✅ No fake code found. (${result.warnings} warnings, ${result.ignored} ignored)`);
  } else {
    out.push(vi
      ? `❌ ${result.errors} lỗi, ${result.warnings} cảnh báo, ${result.ignored} đã bỏ qua. Hãy thay bằng code thật — không được tắt kiểm tra.`
      : `❌ ${result.errors} errors, ${result.warnings} warnings, ${result.ignored} ignored. Replace these with real code — do not disable the check.`);
  }
  return out.join('\n');
}

// One line per finding, in the "file:line:col: severity [rule] message" shape editors understand.
// Used by --watch, so an editor task can put every finding in its Problems panel.
export function formatProblems(result, lang = 'en') {
  const vi = lang === 'vi';
  const out = [`no-fake-code: scanned ${result.filesScanned} files`];
  for (const f of result.findings.filter((x) => !x.ignored)) {
    out.push(`${f.file}:${f.line || 1}:${f.column || 1}: ${f.severity === 'error' ? 'error' : 'warning'} [${f.rule}] ${vi ? f.vi : f.en}`);
  }
  const off = (result.configOverrides || []).map((o) => `${o.rule}=${o.level}`)
    .concat((result.configExcludes || []).map((e) => `exclude ${e}`));
  if (off.length) out.push(`nofake.config.json:1:1: warning [config-relaxed] ${off.join(', ')} — make sure a human approved this`);
  out.push(`no-fake-code: done, ${result.errors} errors, ${result.warnings} warnings`);
  return out.join('\n');
}

// Re-scan every few seconds and print a fresh report whenever the findings change.
// The editor task (.vscode/tasks.json) runs this, so fake code shows up in the Problems panel
// the moment an agent writes it — also in editors where agent hooks do not run.
export function watch({ root = process.cwd(), mode = 'all', lang = 'en', intervalMs = 2000, onReport } = {}) {
  let last = null;
  const print = onReport || ((text) => console.log(text));
  const tick = () => {
    let result;
    try {
      result = scan({ root, mode });
    } catch (err) {
      const sig = `error:${err.message}`;
      if (sig !== last) { last = sig; print(`no-fake-code: ${err.message}`); }
      return;
    }
    const text = formatProblems(result, lang);
    if (text === last) return;
    last = text;
    print(text);
  };
  tick();
  const timer = setInterval(tick, intervalMs);
  return () => clearInterval(timer);
}

const HELP = `no-fake-code check ${VERSION}

Usage: node scripts/no-fake/check.mjs [dir] [--changed | --staged | --tamper <git-ref>] [--json] [--watch] [--lang en|vi]

  --changed        only files changed since the last commit, plus untracked files
  --staged         only files staged for commit (used by the pre-commit hook)
  --tamper <ref>   report protected-file changes, deleted tests and new ignore comments since <ref>
  --json           print JSON
  --watch          keep running; print a new report whenever the findings change
  --lang vi        Vietnamese messages (or set NOFAKE_LANG=vi)

Exit code: 0 = no errors, 1 = fake code found, 2 = bad usage.`;

export function run(argv) {
  let root = process.cwd();
  let mode = 'all';
  let base;
  let json = false;
  let watching = false;
  let lang = process.env.NOFAKE_LANG || 'en';
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--changed') mode = 'changed';
    else if (a === '--staged') mode = 'staged';
    else if (a === '--tamper') { mode = 'tamper'; base = argv[++i]; }
    else if (a.startsWith('--tamper=')) { mode = 'tamper'; base = a.slice(9); }
    else if (a === '--json') json = true;
    else if (a === '--watch') watching = true;
    else if (a === '--lang') lang = argv[++i];
    else if (a.startsWith('--lang=')) lang = a.slice(7);
    else if (a === '-h' || a === '--help') { console.log(HELP); return 0; }
    else if (a === '-v' || a === '--version') { console.log(VERSION); return 0; }
    else if (a.startsWith('-')) { console.error(`Unknown option: ${a}\n\n${HELP}`); return 2; }
    else root = a;
  }
  if (watching) {
    if (mode === 'tamper' || mode === 'staged') { console.error('--watch works with the default mode or --changed.'); return 2; }
    watch({ root, mode, lang, intervalMs: Number(process.env.NOFAKE_WATCH_MS) || 2000 });
    return undefined;
  }
  let result;
  try {
    result = mode === 'tamper' ? tamper({ root, base }) : scan({ root, mode });
  } catch (err) {
    console.error(`no-fake-code: ${err.message}`);
    return 2;
  }
  console.log(json ? JSON.stringify(result, null, 2) : format(result, lang));
  return result.errors > 0 ? 1 : 0;
}

function isMain() {
  if (!process.argv[1]) return false;
  try {
    return import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href;
  } catch {
    return false;
  }
}

if (isMain()) {
  process.exitCode = run(process.argv.slice(2));
}
