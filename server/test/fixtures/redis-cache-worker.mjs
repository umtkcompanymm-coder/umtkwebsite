// ============================================================
//  စမ်းသပ်ရေး worker — သီးခြား OS process တစ်ခုအဖြစ် `sharedCache` ကို
//  **တကယ့် Redis client** (ioredis · `REDIS_URL`) ဖြင့် ခေါ်သည်။
//
//  stdin မှ JSON လိုင်း တစ်ကြောင်း = အမိန့် တစ်ခု · stdout သို့ JSON လိုင်း ပြန်
//  (test/redis-two-instance.test.js က spawn လုပ်ပြီး နှစ်ဖက် စကားပြောသည်)
// ============================================================
import readline from 'node:readline';
import { createSharedCache } from '../../src/lib/sharedCache.js';
import { getRedisClient, rateLimitBackend } from '../../src/lib/rateLimitStore.js';

const cache = createSharedCache({ ns: 'itest', ttlMs: 60_000 });
const shortCache = createSharedCache({ ns: 'itest-ttl', ttlMs: 400 });

const out = (obj) => process.stdout.write(JSON.stringify(obj) + '\n');

const rl = readline.createInterface({ input: process.stdin });
rl.on('line', async (line) => {
  const t = line.trim();
  if (!t) return;
  let cmd;
  try { cmd = JSON.parse(t); } catch { return out({ error: 'bad json' }); }
  try {
    switch (cmd.op) {
      case 'hello': {
        // Redis ကို တကယ် ချိတ်ပြီးမှ ပြန်သည် — backend 'redis' ဖြစ်ရမည်
        const client = await getRedisClient();
        out({ op: 'hello', backend: rateLimitBackend(), connected: !!client });
        break;
      }
      case 'set': await cache.set(cmd.key, cmd.value); out({ op: 'set', ok: true }); break;
      case 'get': out({ op: 'get', key: cmd.key, value: await cache.get(cmd.key) }); break;
      case 'del': await cache.del(cmd.key); out({ op: 'del', ok: true }); break;
      case 'clear': out({ op: 'clear', removed: await cache.clear() }); break;
      case 'setShort': await shortCache.set(cmd.key, cmd.value); out({ op: 'setShort', ok: true }); break;
      case 'getShort': out({ op: 'getShort', key: cmd.key, value: await shortCache.get(cmd.key) }); break;
      case 'exit': out({ op: 'exit' }); process.exit(0); break;
      default: out({ error: 'unknown op' });
    }
  } catch (e) {
    out({ error: e.message });
  }
});
