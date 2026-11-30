// ============================================================
//  🧪 Redis cache — **process ၂ ခု** တကယ် မျှဝေကြောင်း စမ်းသပ်ချက်
// ------------------------------------------------------------
//  ဘာကြောင့် လိုသည် — B4 (Redis cache) ကို `test/shared-cache.test.js` က
//  fake object ဖြင့် စစ်ထားသည်။ သို့သော် “instance ၂ ခု” ဆိုသည်မှာ
//  **OS process ၂ ခု** ဖြစ်သဖြင့် client (ioredis) · socket · TTL (PX) ·
//  SCAN/UNLINK လမ်းကြောင်း တကယ် ဖြတ်ကြောင်း ကွဲပြားစွာ စစ်ရန် လိုသည်။
//
//  ဤ test က —
//   ① RESP (Redis protocol) server လေးတစ်ခုကို ဤ process ထဲ တင်၍
//   ② worker ၂ ခုကို သီးခြား process အဖြစ် spawn လုပ်ပြီး (တကယ့် ioredis
//      client ဖြင့်) ③ A ရေးလိုက်သည်ကို B ဖတ်နိုင်ခြင်း · invalidate (SCAN +
//      UNLINK) က နှစ်ဖက်လုံး ရှင်းခြင်း · PX TTL သက်တမ်းကုန်ခြင်းကို စစ်သည်။
//
//  ⚠️ ကန့်သတ်ချက် — server က ကျွန်တော်တို့ ရေးထားသည့် **mini RESP** ဖြစ်သည်
//  (တကယ့် Redis binary မ ဟုတ်)။ ဒါကြောင့် “client + protocol + process ၂ ခု”
//  ကို သက်သေပြသည်; တကယ့် Redis ၏ cluster/failover အပြုအမူ ကို မ စစ်ပါ။
//  (ဒီစက်တွင် redis-server/docker မ ရှိသဖြင့် ဤနည်းကို သုံးသည်)
// ============================================================
import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WORKER = path.join(__dirname, 'fixtures', 'redis-cache-worker.mjs');

// ---------------- mini RESP server (ကျွန်တော်တို့ သုံးသည့် အမိန့်များသာ) ----------------
function startMiniRedis() {
  const data = new Map(); // key -> { value, expiresAt }
  const stats = { get: 0, set: 0, del: 0, unlink: 0, scan: 0 };
  const live = (k) => {
    const e = data.get(k);
    if (!e) return null;
    if (e.expiresAt && Date.now() > e.expiresAt) { data.delete(k); return null; }
    return e;
  };
  const bulk = (s) => `$${Buffer.byteLength(s)}\r\n${s}\r\n`;
  const int = (n) => `:${n}\r\n`;

  const server = net.createServer((socket) => {
    let buf = Buffer.alloc(0);
    const parseOne = () => {
      // RESP array of bulk strings သာ လက်ခံသည်
      if (buf.length === 0 || buf[0] !== 0x2a /* '*' */) return null;
      const nl = buf.indexOf('\r\n');
      if (nl < 0) return null;
      const count = Number(buf.slice(1, nl).toString());
      let pos = nl + 2;
      const args = [];
      for (let i = 0; i < count; i += 1) {
        if (buf[pos] !== 0x24 /* '$' */) return null;
        const nl2 = buf.indexOf('\r\n', pos);
        if (nl2 < 0) return null;
        const len = Number(buf.slice(pos + 1, nl2).toString());
        const start = nl2 + 2;
        if (buf.length < start + len + 2) return null;
        args.push(buf.slice(start, start + len).toString());
        pos = start + len + 2;
      }
      buf = buf.slice(pos);
      return args;
    };

    socket.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      let args;
      while ((args = parseOne())) {
        const cmd = String(args[0] || '').toUpperCase();
        const key = args[1];
        let reply;
        switch (cmd) {
          case 'PING': reply = '+PONG\r\n'; break;
          case 'INFO': reply = bulk('# Server\r\nredis_version:7.0.0-mini\r\n'); break;
          case 'SELECT': case 'CLIENT': case 'AUTH': case 'COMMAND': reply = '+OK\r\n'; break;
          case 'SET': {
            stats.set += 1;
            const pxIdx = args.findIndex((a, i) => i > 2 && String(a).toUpperCase() === 'PX');
            const expiresAt = pxIdx > 0 ? Date.now() + Number(args[pxIdx + 1]) : 0;
            data.set(key, { value: String(args[2]), expiresAt });
            reply = '+OK\r\n';
            break;
          }
          case 'GET': {
            stats.get += 1;
            const e = live(key);
            reply = e ? bulk(e.value) : '$-1\r\n';
            break;
          }
          case 'DEL': case 'UNLINK': {
            if (cmd === 'DEL') stats.del += 1; else stats.unlink += 1;
            const n = args.slice(1).filter((k) => data.delete(k)).length;
            reply = int(n);
            break;
          }
          case 'SCAN': {
            stats.scan += 1;
            const matchIdx = args.findIndex((a) => String(a).toUpperCase() === 'MATCH');
            const pattern = matchIdx > 0 ? String(args[matchIdx + 1]) : '*';
            const re = new RegExp('^' + pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\\\*/g, '.*') + '$');
            const keys = [...data.keys()].filter((k) => re.test(k));
            // cursor တစ်ခုတည်း (0) ဖြင့် အားလုံး ပြန် — UNLINK loop တစ်ကြိမ် ရပ်မည်
            reply = `*2\r\n${bulk('0')}*${keys.length}\r\n${keys.map(bulk).join('')}`;
            break;
          }
          case 'QUIT': reply = '+OK\r\n'; socket.end(); break;
          default: reply = '+OK\r\n'; // အခြား handshake အမိန့်များကို သည်းခံ
        }
        socket.write(reply);
      }
    });
    socket.on('error', () => {});
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, port: server.address().port, data, stats });
    });
  });
}

// ---------------- worker ကို spawn + JSON လိုင်း ဖြင့် စကားပြော ----------------
function startWorker(port) {
  const child = spawn(process.execPath, [WORKER], {
    env: {
      ...process.env,
      // ⚠️ `server/.env` ထဲ `REDIS_URL` ပါလျှင် ကိုယ့် mini server ကို မ ခေါ်ဘဲ
      // အစစ် Redis သို့ ရောကျသွားမည် — ထို့ကြောင့် process env ကို ဦးစားပေးစေ
      DOTENV_NO_OVERRIDE: '1',
      REDIS_URL: `redis://127.0.0.1:${port}`,
      RATE_LIMIT_REDIS_TIMEOUT_MS: '3000',
    },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const queue = [];
  const waiters = [];
  let stderr = '';
  child.stderr.on('data', (d) => { stderr += d.toString(); });
  let acc = '';
  child.stdout.on('data', (chunk) => {
    acc += chunk.toString();
    let nl;
    while ((nl = acc.indexOf('\n')) >= 0) {
      const line = acc.slice(0, nl).trim();
      acc = acc.slice(nl + 1);
      if (!line) continue;
      let msg;
      try { msg = JSON.parse(line); } catch { continue; }
      if (waiters.length) waiters.shift().resolve(msg);
      else queue.push(msg);
    }
  });
  const send = (obj) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`worker timeout (stderr: ${stderr.slice(-400)})`)), 10_000);
    waiters.push({ resolve: (m) => { clearTimeout(timer); resolve(m); } });
    if (queue.length) {
      const m = queue.shift();
      clearTimeout(timer);
      // အရင် ရောက်နေသည့် reply ရှိလျှင် ချက်ချင်း ပြန်
      waiters.pop();
      resolve(m);
      return;
    }
    child.stdin.write(JSON.stringify(obj) + '\n');
  });
  return { child, send, getStderr: () => stderr };
}

async function stopWorker(w) {
  try { await w.send({ op: 'exit' }); } catch { /* ပိတ်သွားလျှင် ရပ် */ }
  try { w.child.kill(); } catch { /* မ ရှိတော့ */ }
}

test('Redis (RESP) — process ၂ ခု တကယ် မျှဝေသည် · SCAN+UNLINK · PX TTL', async (t) => {
  const mini = await startMiniRedis();
  const a = startWorker(mini.port);
  const b = startWorker(mini.port);
  t.after(async () => {
    await stopWorker(a);
    await stopWorker(b);
    await new Promise((r) => mini.server.close(r));
  });

  // ① client တကယ် ချိတ်ပြီး backend 'redis' ဖြစ်ကြောင်း
  const helloA = await a.send({ op: 'hello' });
  const helloB = await b.send({ op: 'hello' });
  assert.equal(helloA.backend, 'redis', 'A — Redis backend ဖြစ်ရမည် (memory fallback မဟုတ်)');
  assert.equal(helloB.backend, 'redis', 'B — Redis backend ဖြစ်ရမည်');
  assert.equal(helloA.connected, true);

  // ② A ရေး → B ဖတ် (process နှစ်ခု · socket မှတဆင့်)
  await a.send({ op: 'set', key: '/api/public/announcements', value: [{ id: 1, title: 'hello' }] });
  const fromB = await b.send({ op: 'get', key: '/api/public/announcements' });
  assert.deepEqual(fromB.value, [{ id: 1, title: 'hello' }], 'B က A ရေးထားသည်ကို မြင်ရမည်');
  assert.ok(mini.stats.set >= 1 && mini.stats.get >= 1, 'တကယ့် SET/GET ဖြတ်ရမည်');
  const key = [...mini.data.keys()].find((k) => k.endsWith('/api/public/announcements'));
  assert.ok(key, 'Redis ထဲ တကယ် ရောက်ရမည် (namespace ပါ)');
  assert.ok(mini.data.get(key).expiresAt > Date.now(), 'TTL (PX) သတ်မှတ်ရမည်');

  // ③ invalidate — A က clear ⇒ B လည်း မ မြင်တော့ (SCAN + UNLINK)
  const cleared = await a.send({ op: 'clear' });
  assert.equal(cleared.removed, 1);
  assert.ok(mini.stats.scan >= 1 && mini.stats.unlink >= 1, 'SCAN + UNLINK ဖြတ်ရမည်');
  assert.equal((await b.send({ op: 'get', key: '/api/public/announcements' })).value, null);

  // ④ PX TTL — ကုန်လျှင် နှစ်ဖက်လုံး miss
  await a.send({ op: 'setShort', key: 'ttl', value: { n: 1 } });
  assert.deepEqual((await b.send({ op: 'getShort', key: 'ttl' })).value, { n: 1 }, 'TTL မ ကုန်သေး — ရမည်');
  await new Promise((r) => setTimeout(r, 600));
  assert.equal((await b.send({ op: 'getShort', key: 'ttl' })).value, null, 'TTL ကုန်ပြီးနောက် miss');
});
