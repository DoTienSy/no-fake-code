// Two tiny apps for testing the UI audit. Neither file uses the words "mock" or "fake":
// the fake app hides its fakeness behind ordinary names, which only a runtime check can catch.
import http from 'node:http';

const page = (body, script) => `<!doctype html><html><head><meta charset="utf-8"><title>Shop</title></head>
<body><a href="/about">About</a>${body}<script>${script}</script></body></html>`;

const FORM = `
<form id="product">
  <label>Name <input name="name" required></label>
  <label>Price <input name="price" type="number" required></label>
  <button>Thêm sản phẩm</button>
</form>
<ul id="list"></ul>`;

// Real: every action goes to the server, data lives on the server.
const REAL = page(`${FORM}
<button id="like">Thích</button>
<button id="clear">Xóa tất cả</button>`, `
async function load() {
  const items = await (await fetch('/api/items')).json();
  document.getElementById('list').innerHTML = items.map((p) => '<li>' + p.name + ' — ' + p.price + '</li>').join('');
}
document.getElementById('product').addEventListener('submit', async (e) => {
  e.preventDefault();
  const data = Object.fromEntries(new FormData(e.target));
  await fetch('/api/items', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });
  e.target.reset();
  load();
});
document.getElementById('like').onclick = () => fetch('/api/likes', { method: 'POST' });
document.getElementById('clear').onclick = async () => { await fetch('/api/items', { method: 'DELETE' }); load(); };
load();`);

// Fake: looks identical, but nothing ever reaches a server.
const FAKE = page(`${FORM}
<button onclick="alert('Đã lưu thành công!')">Lưu</button>
<button onclick="paid = true">Thanh toán</button>
<button onclick="items.length = 0; render()">Xóa tất cả</button>
<form id="contact"><input type="email" name="email" required><button>Gửi liên hệ</button></form>`, `
let paid = false;
const items = [{ name: 'Áo thun', price: 150000 }, { name: 'Quần jean', price: 350000 }];
function render() {
  document.getElementById('list').innerHTML = items.map((p) => '<li>' + p.name + ' — ' + p.price + '</li>').join('');
}
document.getElementById('product').addEventListener('submit', (e) => {
  e.preventDefault();
  items.push(Object.fromEntries(new FormData(e.target)));
  render();
});
document.getElementById('contact').addEventListener('submit', (e) => e.preventDefault());
render();`);

const ABOUT = page('<h1>About us</h1>', '');

function start(html, withApi) {
  const items = [];
  const server = http.createServer((req, res) => {
    const send = (code, type, body) => { res.writeHead(code, { 'content-type': type }); res.end(body); };
    if (req.url === '/about') return send(200, 'text/html; charset=utf-8', ABOUT);
    if (withApi && req.url === '/api/items' && req.method === 'GET') return send(200, 'application/json', JSON.stringify(items));
    if (withApi && req.url === '/api/items' && req.method === 'POST') {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => { items.push(JSON.parse(body)); send(201, 'application/json', '{}'); });
      return;
    }
    if (withApi && req.url === '/api/items' && req.method === 'DELETE') { items.length = 0; return send(204, 'text/plain', ''); }
    if (withApi && req.url === '/api/likes' && req.method === 'POST') return send(201, 'application/json', '{}');
    if (req.url === '/' || req.url === '/index.html') return send(200, 'text/html; charset=utf-8', html);
    send(404, 'text/plain', 'not found');
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => {
    resolve({ url: `http://127.0.0.1:${server.address().port}`, close: () => server.close() });
  }));
}

// App behind a login: the dashboard has one real form and one fake button.
const LOGIN = page(`<h1>Đăng nhập</h1>
<form method="post" action="/login">
  <input type="email" name="email" required><input type="password" name="password" required>
  <button>Đăng nhập</button>
</form>`, '');
const DASHBOARD = page(`<h1>Dashboard</h1>
<form id="note"><input name="text" required><button>Lưu ghi chú</button></form>
<ul id="list"></ul>
<button onclick="document.title = 'ok'">Xuất báo cáo</button>
<a href="/logout">Đăng xuất</a>`, `
async function load() {
  const notes = await (await fetch('/api/notes')).json();
  document.getElementById('list').innerHTML = notes.map((n) => '<li>' + n.text + '</li>').join('');
}
document.getElementById('note').addEventListener('submit', async (e) => {
  e.preventDefault();
  await fetch('/api/notes', { method: 'POST', body: JSON.stringify(Object.fromEntries(new FormData(e.target))) });
  load();
});
load();`);

export function startAuthApp({ email = 'test@shop.vn', password = 'Secret#123' } = {}) {
  const notes = [];
  const sessions = new Set();
  const server = http.createServer((req, res) => {
    const sid = (/sid=(\w+)/.exec(req.headers.cookie || '') || [])[1];
    const authed = sid && sessions.has(sid);
    const send = (code, type, body, headers = {}) => { res.writeHead(code, { 'content-type': type, ...headers }); res.end(body); };
    const body = () => new Promise((r) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => r(b)); });
    if (req.url === '/login' && req.method === 'GET') return send(200, 'text/html; charset=utf-8', LOGIN);
    if (req.url === '/login' && req.method === 'POST') {
      return body().then((b) => {
        const f = new URLSearchParams(b);
        if (f.get('email') === email && f.get('password') === password) {
          const id = Math.random().toString(36).slice(2);
          sessions.add(id);
          return send(303, 'text/plain', '', { location: '/', 'set-cookie': `sid=${id}; Path=/; HttpOnly` });
        }
        send(401, 'text/html; charset=utf-8', LOGIN);
      });
    }
    if (req.url === '/logout') { sessions.delete(sid); return send(303, 'text/plain', '', { location: '/login' }); }
    if (!authed) return send(303, 'text/plain', '', { location: '/login' });
    if (req.url === '/api/notes' && req.method === 'GET') return send(200, 'application/json', JSON.stringify(notes));
    if (req.url === '/api/notes' && req.method === 'POST') {
      return body().then((b) => { notes.push(JSON.parse(b)); send(201, 'application/json', '{}'); });
    }
    if (req.url === '/') return send(200, 'text/html; charset=utf-8', DASHBOARD);
    if (req.url === '/about') return send(200, 'text/html; charset=utf-8', ABOUT);
    send(404, 'text/plain', 'not found');
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => {
    resolve({ url: `http://127.0.0.1:${server.address().port}`, close: () => server.close(), email, password });
  }));
}

export const startReal = () => start(REAL, true);
export const startFake = () => start(FAKE, false);

if (process.argv[2] === 'real' || process.argv[2] === 'fake') {
  (process.argv[2] === 'real' ? startReal() : startFake()).then((s) => console.log(s.url));
}
