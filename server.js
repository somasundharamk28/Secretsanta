// Secret Santa chat: local server. Run: node server.js  (optional: PORT=4000)
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

const PORT = Number(process.env.PORT) || 3000;
const STATE_FILE = path.join(__dirname, 'state.json');
const PAGE = path.join(__dirname, 'index.html');

let S = { hostKey: crypto.randomBytes(4).toString('hex'), players: {}, msgs: [], revealed: false, seq: 0 };
try { S = { ...S, ...JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) }; } catch {}
let saveT = null;
const save = () => { clearTimeout(saveT); saveT = setTimeout(() => fs.writeFile(STATE_FILE, JSON.stringify(S), () => {}), 300); };
save();
const saveNow = () => { try { fs.writeFileSync(STATE_FILE, JSON.stringify(S)); } catch {} };
process.on('SIGINT', () => { saveNow(); console.log('\n  Chat saved. Bye!'); process.exit(0); });
process.on('SIGTERM', () => { saveNow(); process.exit(0); });

const A = ['Jolly','Sparkly','Frosty','Sneaky','Cosy','Twinkly','Merry','Snowy','Jingly','Gingery','Sleepy','Glittery','Mysterious','Cheeky','Toasty','Fuzzy'];
const N = ['Reindeer','Elf','Snowman','Penguin','Gingerbread','Nutcracker','Polar Bear','Candy Cane','Snowflake','Owl','Robin','Fox','Pudding','Bauble','Mitten','Sleigh'];
const pick = a => a[crypto.randomInt(a.length)];
const used = () => new Set(Object.values(S.players).map(p => p.code));
function newCode() {
  const u = used();
  for (let i = 0; i < 500; i++) { const c = `${pick(A)} ${pick(N)} ${10 + crypto.randomInt(90)}`; if (!u.has(c)) return c; }
  return 'Elf ' + crypto.randomBytes(3).toString('hex');
}

const reveal = () => S.revealed ? Object.values(S.players).map(p => ({ code: p.code, name: p.name })) : [];
function view(since) {
  return { seq: S.seq, cleared: S.cleared || 0, revealed: S.revealed, reveal: reveal(), players: Object.keys(S.players).length,
    msgs: S.msgs.filter(m => m.id > since) };
}

function body(req) {
  return new Promise((ok, bad) => {
    let d = ''; req.on('data', c => { d += c; if (d.length > 10000) req.destroy(); });
    req.on('end', () => { try { ok(d ? JSON.parse(d) : {}); } catch (e) { bad(e); } });
  });
}
const send = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); };
const clean = (s, n) => String(s || '').replace(/[\u0000-\u0008\u000b-\u001f]/g, '').trim().slice(0, n);

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return fs.createReadStream(PAGE).pipe(res);
    }
    if (req.method === 'GET' && url.pathname === '/api/state') {
      return send(res, 200, view(Number(url.searchParams.get('since')) || 0));
    }
    if (req.method !== 'POST') return send(res, 404, { error: 'Not found' });
    const b = await body(req);

    if (url.pathname === '/api/code') return send(res, 200, { code: newCode() });

    if (url.pathname === '/api/join') {
      const code = newCode();
      const token = crypto.randomBytes(16).toString('hex');
      S.players[token] = { code, t: Date.now() }; save();
      console.log(`  + someone joined as "${code}"`);
      return send(res, 200, { token, code });
    }
    if (url.pathname === '/api/me') {
      const p = S.players[b.token];
      return p ? send(res, 200, { code: p.code }) : send(res, 404, { error: 'Unknown player' });
    }
    if (url.pathname === '/api/send') {
      const p = S.players[b.token], text = clean(b.text, 500);
      if (!p) return send(res, 403, { error: 'Join first' });
      if (!text) return send(res, 400, { error: 'Empty message' });
      S.msgs.push({ id: ++S.seq, code: p.code, text, t: Date.now() });
      if (S.msgs.length > 1000) S.msgs = S.msgs.slice(-1000);
      save(); return send(res, 200, { ok: true });
    }
    if (url.pathname.startsWith('/api/host/')) {
      if (b.key !== S.hostKey) return send(res, 403, { error: 'Wrong host key' });
      const act = url.pathname.slice(10);
      if (act === 'check') return send(res, 200, { ok: true, players: Object.values(S.players) });
      if (act === 'reveal') S.revealed = true;
      else if (act === 'hide') S.revealed = false;
      else if (act === 'clear') { S.msgs = []; S.seq++; S.cleared = S.seq; }
      else if (act === 'reset') { S.msgs = []; S.players = {}; S.revealed = false; S.seq++; S.cleared = S.seq; }
      else return send(res, 404, { error: 'Unknown action' });
      save(); console.log(`  * host: ${act}`);
      return send(res, 200, { ok: true });
    }
    send(res, 404, { error: 'Not found' });
  } catch (e) { send(res, 400, { error: 'Bad request' }); }
}).listen(PORT, '0.0.0.0', () => {
  const ips = Object.values(os.networkInterfaces()).flat().filter(i => i && i.family === 'IPv4' && !i.internal).map(i => i.address);
  console.log('\n  Secret Santa chat is running\n');
  for (const ip of ips) console.log(`  Share this link with friends:  http://${ip}:${PORT}`);
  console.log(`  On this computer:              http://localhost:${PORT}`);
  console.log(`\n  Host page (clear chat / new game):  http://localhost:${PORT}/?host=${S.hostKey}`);
  console.log(`  Chat is saved in state.json and comes back when you start again.\n`);
  console.log('  Press Ctrl+C to stop.\n');
});
