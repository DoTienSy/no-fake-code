#!/usr/bin/env node
// no-fake-code UI audit — uses the running app like a person would, so renaming
// fake data cannot fool it. Needs Playwright:  npm i -D playwright && npx playwright install chromium
//
//   node scripts/no-fake/audit-ui.mjs --url http://localhost:3000
//   node scripts/no-fake/audit-ui.mjs --url http://localhost:3000 --start "npm run dev"
//
// For every page it finds:
//   • forms:   fills them with a unique value, submits, and checks that a request reached a
//              server (POST/PUT/PATCH/DELETE) and that the value is still there after a reload
//   • buttons: clicks every action button (Save, Add, Pay, Lưu, Thêm, Thanh toán…) and checks
//              that it sent something to a server, navigated, or opened a form
// Run it against a development/test database: it really submits forms.
//
// Pages behind a login:
//   NOFAKE_LOGIN_USER=test@shop.vn NOFAKE_LOGIN_PASSWORD=... node scripts/no-fake/audit-ui.mjs --url ... --login /login
//   node scripts/no-fake/audit-ui.mjs --url ... --storage-state auth.json   (a saved session, for Google/2FA logins:
//   create it once with  npx playwright codegen --save-storage=auth.json http://localhost:3000 )

import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const ACTION = /\b(save|add|create|new|update|edit|submit|send|post|pay|checkout|order|buy|purchase|book|confirm|approve|publish|upload|import|export|download|share|like|follow|subscribe|register|apply|invite|delete|remove|cancel|clear|reset)\b|lưu|thêm|tạo|cập nhật|sửa|gửi|đăng(?! nhập| xuất)|thanh toán|đặt|mua|xác nhận|duyệt|tải lên|tải xuống|xuất|chia sẻ|thích|theo dõi|đăng ký|xóa|xoá|hủy|huỷ/i;
const DESTRUCTIVE = /\b(delete|remove|cancel|clear|reset|destroy)\b|xóa|xoá|hủy|huỷ/i;
const NEVER_CLICK = /\b(log ?out|sign ?out)\b|đăng xuất/i;
const NOISE = /google-analytics|googletagmanager|_vercel\/(insights|speed-insights)|vitals\.vercel|sentry\.io|segment\.(io|com)|posthog|mixpanel|hotjar|plausible|clarity\.ms|doubleclick|facebook\.com\/tr|__nextjs_original-stack-frame|webpack-hmr|\/__vite|hot-update/;
const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const CLICKABLE = 'button, [role="button"], input[type="button"], input[type="submit"]';

const MSG = {
  'form-sent-nothing': {
    en: 'Submitting this form sent nothing to any server — the data is not saved anywhere.',
    vi: 'Gửi form này không gửi gì lên server — dữ liệu không được lưu ở đâu cả.',
  },
  'fake-save': {
    en: 'The form shows the new value but sent nothing to a server — it only changed the screen (local state). After a reload it is gone.',
    vi: 'Form hiện giá trị mới nhưng không gửi gì lên server — chỉ đổi giao diện (state cục bộ). Tải lại trang là mất.',
  },
  'fake-success-alert': {
    en: 'Shows a success message but sent nothing to a server — a fake success.',
    vi: 'Hiện thông báo thành công nhưng không gửi gì lên server — thành công giả.',
  },
  'save-request-failed': {
    en: 'The save request reached the server but failed (HTTP error or network error).',
    vi: 'Yêu cầu lưu tới server nhưng thất bại (lỗi HTTP hoặc lỗi mạng).',
  },
  'not-persisted': {
    en: 'A request was sent, but the submitted value is not shown after a reload. Check that it was really saved (or pass --check-page to look on the list page).',
    vi: 'Đã gửi yêu cầu nhưng tải lại trang không thấy giá trị vừa gửi. Kiểm tra xem có lưu thật không (hoặc dùng --check-page để xem ở trang danh sách).',
  },
  'login-required': {
    en: 'Only login forms were found, so nothing behind the login was tested. Run again with --login <path> and NOFAKE_LOGIN_USER / NOFAKE_LOGIN_PASSWORD (or --storage-state).',
    vi: 'Chỉ thấy form đăng nhập nên chưa kiểm tra được gì phía sau. Chạy lại với --login <đường dẫn> và NOFAKE_LOGIN_USER / NOFAKE_LOGIN_PASSWORD (hoặc --storage-state).',
  },
  'dead-button': {
    en: 'Action button did nothing: no server request, no navigation, no form opened.',
    vi: 'Nút hành động không làm gì cả: không gửi yêu cầu, không chuyển trang, không mở form.',
  },
  'page-error': {
    en: 'The page threw a JavaScript error.',
    vi: 'Trang bị lỗi JavaScript.',
  },
  'page-unreachable': {
    en: 'The page could not be loaded.',
    vi: 'Không tải được trang.',
  },
  'login-failed': {
    en: 'Could not log in: the login form is still shown. Check NOFAKE_LOGIN_USER / NOFAKE_LOGIN_PASSWORD and --login.',
    vi: 'Không đăng nhập được: vẫn còn form đăng nhập. Kiểm tra NOFAKE_LOGIN_USER / NOFAKE_LOGIN_PASSWORD và --login.',
  },
  'form-invalid': {
    en: 'Could not fill the form with valid test values — test it manually.',
    vi: 'Không điền được form với giá trị hợp lệ — hãy kiểm tra thủ công.',
  },
};

function loadPlaywright() {
  const tries = [path.join(process.cwd(), 'package.json'), import.meta.url];
  for (const from of tries) {
    try {
      return createRequire(from)('playwright');
    } catch {
      // try next
    }
  }
  throw new Error('Playwright is not installed. Run:  npm i -D playwright && npx playwright install chromium');
}

async function waitForUrl(url, timeoutMs) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    try {
      const res = await fetch(url, { redirect: 'manual' });
      if (res.status < 500) return true;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

function startServer(command) {
  const child = spawn(command, { shell: true, stdio: 'ignore', detached: process.platform !== 'win32' });
  return () => {
    try {
      if (process.platform === 'win32') execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
      else process.kill(-child.pid, 'SIGTERM');
    } catch {
      // already gone
    }
  };
}

export async function audit(options) {
  const {
    url, pages = ['/'], crawl = true, maxPages = 10, includeDestructive = false,
    checkPage, timeout = 5000, headed = false,
    login, storageState,
    loginUser = process.env.NOFAKE_LOGIN_USER, loginPassword = process.env.NOFAKE_LOGIN_PASSWORD,
  } = options;
  const origin = new URL(url).origin;
  const { chromium } = loadPlaywright();
  const browser = await chromium.launch({ headless: !headed });
  if (storageState && !fs.existsSync(storageState)) {
    await browser.close();
    throw new Error(`--storage-state file not found: ${storageState}`);
  }
  const context = await browser.newContext({ acceptDownloads: true, ...(storageState ? { storageState } : {}) });
  const page = await context.newPage();
  page.setDefaultTimeout(timeout);

  const findings = [];
  const passed = [];
  const skipped = [];
  let ev = null;
  const resetEvents = () => { ev = { mutations: [], reads: [], downloads: [], dialogs: [], errors: [], failed: [] }; };
  resetEvents();
  page.on('request', (r) => {
    if (NOISE.test(r.url())) return;
    if (MUTATING.has(r.method())) ev.mutations.push(r);
    else if (['fetch', 'xhr'].includes(r.resourceType())) ev.reads.push(r);
  });
  page.on('download', (d) => ev.downloads.push(d.suggestedFilename()));
  page.on('requestfailed', (r) => {
    if (MUTATING.has(r.method()) && !NOISE.test(r.url())) ev.failed.push(r);
  });
  page.on('dialog', async (d) => {
    ev.dialogs.push(d.message());
    await d.accept().catch(() => {});
  });
  page.on('pageerror', (e) => ev.errors.push(e.message));

  const add = (rule, where, detail, severity = 'error') =>
    findings.push({ rule, severity, where, detail, en: MSG[rule].en, vi: MSG[rule].vi });

  async function settle() {
    await page.waitForTimeout(600);
    await page.waitForLoadState('networkidle', { timeout }).catch(() => {});
    await page.waitForTimeout(200);
  }

  async function open(pathname) {
    resetEvents();
    const res = await page.goto(origin + pathname, { waitUntil: 'load' });
    await settle();
    return res;
  }

  async function mutationResults() {
    const results = [];
    for (const r of ev.mutations) {
      const res = await r.response().catch(() => null);
      results.push({ method: r.method(), url: r.url(), status: res ? res.status() : 0 });
    }
    return results;
  }

  async function bodyText() {
    return page.evaluate(() => document.body ? document.body.innerText : '').catch(() => '');
  }

  // Fill and submit one form; returns an outcome object.
  async function testForm(form, where, startPath) {
    const info = await form.evaluate((f) => ({
      password: !!f.querySelector('input[type=password]'),
      // Only an explicit method="get" counts: a form with no method attribute is usually handled by JavaScript.
      search: !!f.querySelector('input[type=search]') || f.getAttribute('role') === 'search' ||
        (f.getAttribute('method') || '').toLowerCase() === 'get' || /search|tim-kiem|tìm/i.test(f.getAttribute('action') || ''),
      fields: f.querySelectorAll('input:not([type=hidden]):not([type=submit]):not([type=button]), textarea, select').length,
    }));
    if (info.search) return skipped.push({ where, why: 'search form' });
    if (info.password) return skipped.push({ where, why: 'login/sign-up form (has a password field)' });
    if (!info.fields) return skipped.push({ where, why: 'form has no fields' });

    const token = `nofake-${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
    let usedToken = false;
    const inputs = form.locator('input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=file]), textarea, select');
    const n = await inputs.count();
    for (let i = 0; i < n; i++) {
      const el = inputs.nth(i);
      if (!(await el.isVisible().catch(() => false)) || (await el.isDisabled().catch(() => true))) continue;
      const tag = await el.evaluate((e) => e.tagName.toLowerCase());
      const type = ((await el.getAttribute('type')) || 'text').toLowerCase();
      try {
        if (tag === 'select') {
          const count = await el.locator('option').count();
          if (count > 1) await el.selectOption({ index: 1 });
        } else if (type === 'checkbox' || type === 'radio') {
          if (await el.evaluate((e) => e.required)) await el.check();
        } else if (type === 'email') await el.fill(`${token}@example.com`), (usedToken = true);
        else if (type === 'number' || type === 'range') await el.fill('7');
        else if (type === 'tel') await el.fill('0900000000');
        else if (type === 'url') await el.fill(`https://example.com/${token}`), (usedToken = true);
        else if (type === 'date') await el.fill('2026-01-15');
        else if (type === 'datetime-local') await el.fill('2026-01-15T10:00');
        else if (type === 'time') await el.fill('10:00');
        else if (type === 'color') await el.fill('#336699');
        else await el.fill(token), (usedToken = true);
      } catch {
        // field could not be filled; validity check below decides
      }
    }
    if (!(await form.evaluate((f) => f.checkValidity()))) {
      return add('form-invalid', where, '', 'warn');
    }

    resetEvents();
    const before = page.url();
    const submit = form.locator('button[type=submit], input[type=submit], button:not([type])').first();
    if (await submit.count()) await submit.click().catch(() => form.evaluate((f) => f.requestSubmit()));
    else await form.evaluate((f) => f.requestSubmit());
    await settle();

    const sent = await mutationResults();
    const ok = sent.filter((s) => s.status && s.status < 400);
    const text = await bodyText();
    const shownNow = usedToken && text.includes(token);

    if (!sent.length) {
      if (ev.dialogs.length) return add('fake-success-alert', where, `alert: "${ev.dialogs[0]}"`);
      if (shownNow) return add('fake-save', where, `value "${token}" appeared on screen, nothing was sent`);
      if (page.url() !== before) return skipped.push({ where, why: `navigated to ${page.url()} without a request (GET form?)` });
      return add('form-sent-nothing', where, '');
    }
    if (!ok.length) {
      return add('save-request-failed', where, sent.map((s) => `${s.method} ${s.url} → ${s.status || 'failed'}`).join(', '));
    }
    if (!usedToken) {
      return passed.push({ where, what: `form saved (${ok[0].method} ${new URL(ok[0].url).pathname}); no text field to check after reload` });
    }
    // Persistence: after a reload the value must still be there.
    const places = [...new Set([page.url().replace(origin, '') || '/', startPath, checkPage].filter(Boolean))];
    for (const p of places) {
      await open(p);
      if ((await bodyText()).includes(token)) {
        return passed.push({ where, what: `saved (${ok[0].method} ${new URL(ok[0].url).pathname}) and still there after reload on ${p}` });
      }
    }
    return add('not-persisted', where, `looked for "${token}" on ${places.join(', ')}`, 'warn');
  }

  // Log in once; the browser context keeps the session cookies for every page after that.
  if (login) {
    if (!loginUser || !loginPassword) {
      await browser.close();
      throw new Error('--login needs the NOFAKE_LOGIN_USER and NOFAKE_LOGIN_PASSWORD environment variables (use a test account)');
    }
    await open(login);
    const pw = page.locator('input[type=password]:visible').first();
    if (!(await pw.count())) {
      await browser.close();
      throw new Error(`no password field found on ${login}`);
    }
    const form = page.locator('form', { has: pw }).first();
    const scope = (await form.count()) ? form : page;
    const user = scope.locator([
      'input[type=email]', 'input[autocomplete=username]', 'input[autocomplete=email]',
      'input[name*=user i]', 'input[name*=email i]', 'input[name*=login i]', 'input[name*=phone i]',
      'input[id*=user i]', 'input[id*=email i]', 'input[type=text]', 'input[type=tel]',
    ].map((sel) => `${sel}:visible`).join(', ')).first();
    if (await user.count()) await user.fill(loginUser);
    await pw.fill(loginPassword);
    const submit = scope.locator('button[type=submit], input[type=submit], button:not([type])').first();
    if (await submit.count()) await submit.click();
    else await pw.press('Enter');
    await page.waitForLoadState('load').catch(() => {});
    await settle();
    if (await page.locator('input[type=password]:visible').count()) {
      add('login-failed', login, `still on ${page.url().replace(origin, '') || '/'}`);
      await browser.close();
      return { url, pagesVisited: [], errors: 1, warnings: 0, findings, passed, skipped };
    }
    passed.push({ where: login, what: `logged in, now on ${page.url().replace(origin, '') || '/'}` });
  }

  const queue = [...pages];
  const seen = new Set(login ? [login] : []);
  while (queue.length && seen.size < maxPages) {
    const p = queue.shift();
    if (seen.has(p)) continue;
    seen.add(p);

    let res;
    try {
      res = await open(p);
    } catch (err) {
      add('page-unreachable', p, err.message.split('\n')[0]);
      continue;
    }
    if (!res || res.status() >= 400) {
      add('page-unreachable', p, `HTTP ${res ? res.status() : 'no response'}`);
      continue;
    }
    for (const e of ev.errors) add('page-error', p, e, 'warn');

    if (crawl) {
      const links = await page.$$eval('a[href]', (as) => as.map((a) => a.href)).catch(() => []);
      for (const href of links) {
        try {
          const u = new URL(href);
          if (u.origin === origin && !NEVER_CLICK.test(u.pathname) && !/\.(pdf|zip|png|jpe?g|svg|webp)$/i.test(u.pathname)) {
            const rel = u.pathname + u.search;
            if (!seen.has(rel) && !queue.includes(rel)) queue.push(rel);
          }
        } catch {
          // ignore bad links
        }
      }
    }

    // Forms on the page.
    const formCount = await page.locator('form').count();
    for (let i = 0; i < formCount; i++) {
      await open(p);
      const form = page.locator('form').nth(i);
      if (!(await form.isVisible().catch(() => false))) continue;
      await testForm(form, `${p} form #${i + 1}`, p);
    }

    // Action buttons outside forms.
    await open(p);
    const buttons = await page.$$eval(CLICKABLE, (els) => els.map((el) => ({
      text: (el.innerText || el.value || el.getAttribute('aria-label') || el.title || '').trim().replace(/\s+/g, ' ').slice(0, 60),
      inForm: !!el.closest('form'),
      visible: !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length),
      disabled: !!el.disabled,
    })));
    for (let i = 0; i < buttons.length; i++) {
      const b = buttons[i];
      if (b.inForm || !b.visible || b.disabled || !b.text || !ACTION.test(b.text) || NEVER_CLICK.test(b.text)) continue;
      const where = `${p} button "${b.text}"`;
      if (DESTRUCTIVE.test(b.text) && !includeDestructive) {
        skipped.push({ where, why: 'destructive (use --include-destructive on a test database)' });
        continue;
      }
      await open(p);
      // Find the same button again: the k-th one with this text (earlier clicks may have changed the page).
      const k = buttons.slice(0, i).filter((x) => x.text === b.text).length;
      const texts = await page.$$eval(CLICKABLE, (els) => els.map((el) =>
        (el.innerText || el.value || el.getAttribute('aria-label') || el.title || '').trim().replace(/\s+/g, ' ').slice(0, 60)));
      const idx = texts.map((t, j) => (t === b.text ? j : -1)).filter((j) => j >= 0)[k];
      if (idx === undefined) continue;
      const target = page.locator(CLICKABLE).nth(idx);
      if (!(await target.isVisible().catch(() => false))) continue;
      const formsBefore = await page.locator('form:visible, [role=dialog]:visible, dialog[open]').count();
      const before = page.url();
      resetEvents();
      await target.click().catch(() => {});
      await settle();
      const sent = await mutationResults();
      const ok = sent.filter((s) => s.status && s.status < 400);
      if (ok.length) {
        passed.push({ where, what: `${ok[0].method} ${new URL(ok[0].url).pathname} → ${ok[0].status}` });
        continue;
      }
      if (sent.length) {
        add('save-request-failed', where, sent.map((s) => `${s.method} ${s.url} → ${s.status || 'failed'}`).join(', '));
        continue;
      }
      if (ev.downloads.length) {
        passed.push({ where, what: `downloads ${ev.downloads[0]}` });
        continue;
      }
      if (ev.reads.length) {
        // A read-only request (export, refresh, load more): it reached a server, so it is not dead.
        passed.push({ where, what: `requests ${ev.reads[0].method()} ${new URL(ev.reads[0].url()).pathname} (read only)` });
        continue;
      }
      if (page.url() !== before) {
        const next = page.url().replace(origin, '');
        passed.push({ where, what: `navigates to ${next}` });
        if (crawl && !seen.has(next) && !queue.includes(next)) queue.push(next);
        continue;
      }
      const formsAfter = await page.locator('form:visible, [role=dialog]:visible, dialog[open]').count();
      if (formsAfter > formsBefore) {
        const form = page.locator('form:visible').last();
        if (await form.count()) await testForm(form, `${where} → dialog form`, p);
        else passed.push({ where, what: 'opens a dialog' });
        continue;
      }
      if (ev.dialogs.length) add('fake-success-alert', where, `alert: "${ev.dialogs[0]}"`);
      else add('dead-button', where, '');
    }
  }

  // Never report "all clear" when the login wall stopped the audit from testing anything.
  const loginWall = skipped.some((x) => /login\/sign-up form/.test(x.why));
  if (loginWall && !options.login && !options.storageState && passed.length === 0 && findings.length === 0) {
    add('login-required', url, `${skipped.length} login form(s) skipped`, 'warn');
  }

  await browser.close();
  return {
    url,
    pagesVisited: [...seen],
    errors: findings.filter((f) => f.severity === 'error').length,
    warnings: findings.filter((f) => f.severity === 'warn').length,
    findings,
    passed,
    skipped,
  };
}

export function formatAudit(r, lang = 'en') {
  const vi = lang === 'vi';
  const out = [vi
    ? `no-fake-code UI audit: ${r.url} — đã mở ${r.pagesVisited.length} trang`
    : `no-fake-code UI audit: ${r.url} — visited ${r.pagesVisited.length} pages`, ''];
  for (const f of r.findings) {
    out.push(`${f.severity === 'error' ? '✖' : '⚠'} ${f.where}  ${f.rule}  ${vi ? f.vi : f.en}`);
    if (f.detail) out.push(`    ${f.detail}`);
  }
  for (const p of r.passed) out.push(`✔ ${p.where}  ${p.what}`);
  for (const s of r.skipped) out.push(`· ${s.where}  ${vi ? 'bỏ qua' : 'skipped'}: ${s.why}`);
  out.push('');
  out.push(r.errors
    ? (vi ? `❌ ${r.errors} lỗi, ${r.warnings} cảnh báo. Đây là chức năng giả — hãy nối với backend thật.`
      : `❌ ${r.errors} errors, ${r.warnings} warnings. These features are fake — connect them to a real backend.`)
    : (vi ? `✅ Không phát hiện chức năng giả. (${r.warnings} cảnh báo, ${r.passed.length} mục đạt)`
      : `✅ No fake features found. (${r.warnings} warnings, ${r.passed.length} checks passed)`));
  return out.join('\n');
}

const HELP = `no-fake-code UI audit

Usage: node scripts/no-fake/audit-ui.mjs --url <http://localhost:3000> [options]

  --start "<cmd>"          start the app first (e.g. "npm run dev") and stop it afterwards
  --pages /,/products      pages to start from (default /)
  --no-crawl               only the listed pages (default: follow same-site links)
  --max-pages <n>          default 10
  --check-page /products   also look here for submitted values after a reload
  --include-destructive    also click Delete/Remove/Xóa… (use a test database!)
  --login /login           log in first with NOFAKE_LOGIN_USER / NOFAKE_LOGIN_PASSWORD (env vars, test account)
  --storage-state <file>   start from a saved session (for Google, 2FA…):
                           npx playwright codegen --save-storage=auth.json <url>
  --headed                 show the browser
  --json                   print JSON
  --lang vi                Vietnamese messages

Exit code: 0 = no fake features found, 1 = fake features found, 2 = could not run.`;

export async function main(argv) {
  const o = { pages: ['/'] };
  let json = false;
  let start;
  let lang = process.env.NOFAKE_LANG || 'en';
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--url') o.url = argv[++i];
    else if (a === '--start') start = argv[++i];
    else if (a === '--pages') o.pages = argv[++i].split(',').map((s) => s.trim()).filter(Boolean);
    else if (a === '--no-crawl') o.crawl = false;
    else if (a === '--max-pages') o.maxPages = Number(argv[++i]);
    else if (a === '--check-page') o.checkPage = argv[++i];
    else if (a === '--include-destructive') o.includeDestructive = true;
    else if (a === '--headed') o.headed = true;
    else if (a === '--login') o.login = argv[++i];
    else if (a === '--storage-state') o.storageState = argv[++i];
    else if (a === '--json') json = true;
    else if (a === '--lang') lang = argv[++i];
    else if (a === '-h' || a === '--help') { console.log(HELP); return 0; }
    else { console.error(`Unknown option: ${a}\n\n${HELP}`); return 2; }
  }
  if (!o.url) { console.error(HELP); return 2; }
  let stop = () => {};
  try {
    if (start) {
      stop = startServer(start);
      if (!(await waitForUrl(o.url, 120000))) throw new Error(`app did not respond at ${o.url} within 120s`);
    }
    const result = await audit(o);
    console.log(json ? JSON.stringify(result, null, 2) : formatAudit(result, lang));
    return result.errors ? 1 : 0;
  } catch (err) {
    console.error(`no-fake-code UI audit: ${err.message}`);
    return 2;
  } finally {
    stop();
  }
}

function isMain() {
  try {
    return import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href;
  } catch {
    return false;
  }
}

if (isMain()) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; });
}
