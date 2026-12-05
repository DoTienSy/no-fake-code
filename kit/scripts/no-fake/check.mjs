#!/usr/bin/env node
// no-fake-code checker — finds fake buttons, mock data and placeholder code.
// Zero dependencies. Node >= 18. https://github.com/DoTienSy/no-fake-code
//
//   node scripts/no-fake/check.mjs              scan the whole project
//   node scripts/no-fake/check.mjs --changed    only files changed vs HEAD (+ untracked)
//   node scripts/no-fake/check.mjs --staged     only staged files (used by the git hook)
//   node scripts/no-fake/check.mjs --json       machine-readable output
//   node scripts/no-fake/check.mjs --lang vi    Vietnamese messages
//
// Silence one finding (a human should approve this):
//   // no-fake-ignore: <reason of at least 4 characters>
// on the same line or the line above.

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

export const VERSION = '1.0.0';

export const RULES = [
  {
    id: 'todo-marker',
    severity: 'error',
    re: /\b(TODO|FIXME|HACK)\b/,
    en: 'Unfinished work marker (TODO/FIXME/HACK). Finish it or ask the user.',
    vi: 'Còn đánh dấu việc chưa làm (TODO/FIXME/HACK). Làm cho xong hoặc hỏi người dùng.',
  },
  {
    id: 'not-implemented',
    severity: 'error',
    re: /not[\s_-]*implemented|coming[\s_-]*soon|under[\s_-]*construction|chưa\s+(được\s+)?(làm|triển\s*khai|hỗ\s*trợ)|đang\s+phát\s+triển|sắp\s+ra\s+mắt/i,
    en: 'Placeholder for a feature that does not exist ("not implemented", "coming soon").',
    vi: 'Chỗ giữ chỗ cho tính năng chưa có ("not implemented", "coming soon", "đang phát triển").',
  },
  {
    id: 'lorem-ipsum',
    severity: 'error',
    re: /lorem\s+ipsum/i,
    en: 'Lorem ipsum filler text.',
    vi: 'Chữ lorem ipsum giả.',
  },
  {
    id: 'mock-data',
    severity: 'error',
    re: /\b(mock|fake|dummy|stub|hard_?coded)_?(data|users?|items?|products?|orders?|posts?|customers?|list|response|results?|db|api|stats|records?|rows?)\b/i,
    en: 'Mock/fake data in app code. Read it from the real data source.',
    vi: 'Dữ liệu giả trong code app. Phải đọc từ nguồn dữ liệu thật.',
  },
  {
    id: 'empty-handler',
    severity: 'error',
    re: /\bon[A-Z]\w*\s*=\s*\{\s*(async\s*)?\(\s*[^)]*\)\s*=>\s*(\{\s*\}|null|undefined|void\s+0)\s*\}/,
    en: 'Event handler that does nothing — a fake button.',
    vi: 'Hàm xử lý sự kiện rỗng — nút bấm giả.',
  },
  {
    id: 'log-only-handler',
    severity: 'error',
    re: /\bon[A-Z]\w*\s*=\s*\{\s*(async\s*)?\(\s*[^)]*\)\s*=>\s*\{?\s*(console\.\w+|alert)\s*\(/,
    en: 'Event handler that only logs or alerts — a fake button.',
    vi: 'Hàm xử lý sự kiện chỉ console.log/alert — nút bấm giả.',
  },
  {
    id: 'fake-latency',
    severity: 'error',
    re: /setTimeout\s*\(\s*\(\s*\)\s*=>\s*resolve\s*\(\s*[\[{'"`\w]/,
    en: 'Fake API: resolves hardcoded data after a timeout.',
    vi: 'API giả: trả dữ liệu cứng sau setTimeout.',
  },
  {
    id: 'placeholder-secret',
    severity: 'error',
    re: /YOUR_[A-Z0-9_]*(KEY|TOKEN|SECRET|URL)|your[-_ ]?api[-_ ]?key|api\.example\.com|sk-x{4,}|<your[-_ ][a-z-]+>/i,
    en: 'Placeholder credential or URL. Ask the user for the real value and read it from env.',
    vi: 'Key/URL giả. Hỏi người dùng giá trị thật và đọc từ biến môi trường.',
  },
  {
    id: 'hardcoded-secret',
    severity: 'error',
    re: /\b(sk_live_[0-9a-zA-Z]{10,}|sk_test_[0-9a-zA-Z]{10,}|sk-[A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9]{30,}|eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,})/,
    en: 'Secret key hardcoded in source. Move it to an environment variable.',
    vi: 'Khóa bí mật viết thẳng trong code. Chuyển sang biến môi trường.',
  },
  {
    id: 'alert-call',
    severity: 'warn',
    re: /(^|[^.\w])alert\s*\(/,
    en: 'alert() is often used to fake a success message. Make sure the action really happened.',
    vi: 'alert() thường dùng để giả thông báo thành công. Kiểm tra hành động có chạy thật không.',
  },
  {
    id: 'resolved-literal',
    severity: 'warn',
    re: /Promise\.resolve\s*\(\s*[\[{]/,
    en: 'Promise.resolve(literal) in app code often fakes an API call.',
    vi: 'Promise.resolve(dữ liệu cứng) trong code app thường là API giả.',
  },
  {
    id: 'random-data',
    severity: 'warn',
    re: /Math\.random\s*\(\s*\)\s*\*\s*\d{2,}/,
    en: 'Math.random() used to produce numbers — fake stats?',
    vi: 'Dùng Math.random() tạo số liệu — số liệu giả?',
  },
];

const DEFAULT_EXTENSIONS = [
  '.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs', '.vue', '.svelte', '.astro', '.py',
];

// Places where mocks and sample data are legitimate.
const EXCLUDED_DIR = /(^|\/)(node_modules|\.git|dist|build|out|\.next|\.nuxt|\.output|\.svelte-kit|\.vercel|coverage|vendor|venv|\.venv|__pycache__|__mocks__|__tests__|__fixtures__|tests?|e2e|cypress|playwright|fixtures|stories|\.storybook|seeds?|migrations|\.agents|\.claude|\.cursor)(\/|$)/;
const EXCLUDED_FILE = /(\.(test|spec|stories|story|d)\.[a-z]+$)|((^|\/)(seed|seeds)\.[a-z]+$)|((^|\/)scripts\/no-fake\/)|((^|\/)(playwright|vitest|jest|cypress)\.config\.[a-z]+$)/;
const IGNORE_COMMENT = /no-fake-ignore\s*:\s*\S.{3,}/;
const IGNORE_WITHOUT_REASON = /no-fake-ignore(?!\s*:\s*\S.{3,})/;
const ENV_FILE = /(^|\/)\.env(\.(local|development|dev|production|prod|staging|test))?$/;

function git(root, args) {
  return execFileSync('git', ['-C', root, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    maxBuffer: 64 * 1024 * 1024,
  });
}

function isGitRepo(root) {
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
      if (!EXCLUDED_DIR.test(rel)) walk(root, rel, out);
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
      // No commit yet: everything staged counts as changed.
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

export function scanText(text, file, rules = RULES) {
  const findings = [];
  const src = text.split(/\r?\n/);
  src.forEach((line, i) => {
    const prev = i > 0 ? src[i - 1] : '';
    const ignored = IGNORE_COMMENT.test(line) || IGNORE_COMMENT.test(prev);
    if (IGNORE_WITHOUT_REASON.test(line)) {
      findings.push({
        file, line: i + 1, column: line.search(/no-fake-ignore/) + 1,
        rule: 'ignore-needs-reason', severity: 'error', ignored: false,
        en: 'no-fake-ignore needs a reason: "no-fake-ignore: why this is OK".',
        vi: 'no-fake-ignore cần lý do: "no-fake-ignore: lý do vì sao chấp nhận được".',
        snippet: line.trim().slice(0, 160),
      });
    }
    for (const rule of rules) {
      const m = rule.re.exec(line);
      if (!m) continue;
      findings.push({
        file, line: i + 1, column: m.index + 1,
        rule: rule.id, severity: rule.severity, ignored,
        en: rule.en, vi: rule.vi,
        snippet: line.trim().slice(0, 160),
      });
    }
  });
  return findings;
}

export function scan({ root = process.cwd(), mode = 'all' } = {}) {
  root = path.resolve(root);
  const config = loadConfig(root);
  const useGit = isGitRepo(root);
  if ((mode === 'changed' || mode === 'staged') && !useGit) {
    mode = 'all';
  }

  const extensions = config.extensions || DEFAULT_EXTENSIONS;
  const userExcludes = (config.exclude || []).map((p) => p.replace(/\\/g, '/').replace(/^\.\//, ''));
  const ruleOverrides = config.rules || {};
  const rules = RULES
    .filter((r) => ruleOverrides[r.id] !== 'off')
    .map((r) => (ruleOverrides[r.id] ? { ...r, severity: ruleOverrides[r.id] } : r));

  const all = listFiles(root, mode, useGit).map((f) => f.replace(/\\/g, '/'));
  const files = all.filter((f) =>
    extensions.includes(path.extname(f).toLowerCase()) &&
    !EXCLUDED_DIR.test(f) &&
    !EXCLUDED_FILE.test(f) &&
    !userExcludes.some((p) => f === p || f.startsWith(p.endsWith('/') ? p : `${p}/`)),
  );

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
  if (useGit && ruleOverrides['env-committed'] !== 'off') {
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

  const active = findings.filter((f) => !f.ignored);
  return {
    version: VERSION,
    root,
    mode,
    filesScanned: files.length,
    errors: active.filter((f) => f.severity === 'error').length,
    warnings: active.filter((f) => f.severity === 'warn').length,
    ignored: findings.filter((f) => f.ignored).length,
    findings,
  };
}

export function format(result, lang = 'en') {
  const vi = lang === 'vi';
  const out = [];
  const head = vi
    ? `no-fake-code: đã quét ${result.filesScanned} file (chế độ: ${result.mode})`
    : `no-fake-code: scanned ${result.filesScanned} files (mode: ${result.mode})`;
  out.push(head, '');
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

const HELP = `no-fake-code check ${VERSION}

Usage: node scripts/no-fake/check.mjs [dir] [--changed | --staged] [--json] [--lang en|vi]

  --changed   only files changed since the last commit, plus untracked files
  --staged    only files staged for commit (used by the pre-commit hook)
  --json      print JSON
  --lang vi   Vietnamese messages (or set NOFAKE_LANG=vi)

Exit code: 0 = no errors, 1 = fake code found, 2 = bad usage.`;

export function run(argv) {
  let root = process.cwd();
  let mode = 'all';
  let json = false;
  let lang = process.env.NOFAKE_LANG || 'en';
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--changed') mode = 'changed';
    else if (a === '--staged') mode = 'staged';
    else if (a === '--json') json = true;
    else if (a === '--lang') lang = argv[++i];
    else if (a.startsWith('--lang=')) lang = a.slice(7);
    else if (a === '-h' || a === '--help') { console.log(HELP); return 0; }
    else if (a === '-v' || a === '--version') { console.log(VERSION); return 0; }
    else if (a.startsWith('-')) { console.error(`Unknown option: ${a}\n\n${HELP}`); return 2; }
    else root = a;
  }
  let result;
  try {
    result = scan({ root, mode });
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
