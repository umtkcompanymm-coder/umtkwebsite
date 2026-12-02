// ============================================================
//  🔐 H-5 guard — `/api/ai/integrity/repair` က UPDATE + DELETE (write op) လုပ်သည်
//  ထို့ကြောင့် requireSuperAdmin ဖြစ်ရမည် — `reports.view` (ဖတ်ခွင့်) ဖြင့်
//  ကာထားလျှင် staff/manager က property_media အများကြီး ဖျက်နိုင်သည် (CWE-862)။
//
//  static စစ်ချက် (DB မလို) — guard ပြောင်းလဲမှု ပြန်ကျသွားလျှင် ဤ test က ဖမ်းသည်။
// ============================================================
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// 2026-12-02 — `routes/ai.js` ကို `routes/ai/` ဖိုဒါ အဖြစ် ခွဲထုတ်သဖြင့် module ဖိုင်အားလုံးကို
// ပေါင်းဖတ်သည် (စစ်ချက် အားလုံး မူလအတိုင်း — ဖိုင်တစ်ခုတည်း မ ဟုတ်တော့သည့် အတွက်သာ)
const AI_DIR = path.join(__dirname, '../src/routes/ai');
const SRC = fs.readdirSync(AI_DIR)
  .filter((f) => f.endsWith('.js'))
  .sort()
  .map((f) => fs.readFileSync(path.join(AI_DIR, f), 'utf8'))
  .join('\n');

/** `/integrity/repair` ကို router.<method> ဖြင့် မှတ်သားထားသော လိုင်း */
function repairRouteLine() {
  const lines = SRC.split('\n');
  const i = lines.findIndex((l) => l.includes("'/integrity/repair'"));
  assert.ok(i >= 0, '/integrity/repair route ကို ai.js ထဲ တွေ့မရ (route အမည် ပြောင်းသွားလျှင် ဤ test ကိုလည်း ပြင်ပါ)');
  return { line: lines[i], lineno: i + 1 };
}

describe('H-5 — /api/ai/integrity/repair guard', () => {
  it('requireSuperAdmin ဖြင့်သာ ကာထားရမည် (requirePerm မသုံးရ)', () => {
    const { line, lineno } = repairRouteLine();
    assert.ok(
      line.includes('requireSuperAdmin'),
      `ai.js:${lineno} တွင် requireSuperAdmin မပါ — DB-wide delete endpoint ကို ` +
      `ဖတ်ခွင့်ဖြင့် ကာထားမိနေသည်:\n  ${line.trim()}`,
    );
    assert.ok(
      !line.includes('requirePerm('),
      `ai.js:${lineno} တွင် requirePerm ကို သုံးထားသည် — write endpoint ကို ` +
      `permission ဖြင့် ကာရန် မသင့် (superadmin သီးသန့်):\n  ${line.trim()}`,
    );
  });

  it('endpoint ထဲတွင် UPDATE/DELETE (write op) ရှိနေသောကြောင့် ကာကွယ်မှု မဖြစ်မနေ လိုအပ်ကြောင်း static', () => {
    const start = SRC.indexOf("'/integrity/repair'");
    const end = SRC.indexOf("router.get('/integrity/:key'", start);
    assert.ok(start > 0 && end > start, 'repair handler အစ/အဆုံး သတ်မှတ်၍ မရ — code shape ပြောင်းသွားသည်');
    const body = SRC.slice(start, end);
    assert.match(body, /DELETE FROM property_media/, 'repair handler ထဲ DELETE statement မတွေ့');
    assert.match(body, /UPDATE property_media/, 'repair handler ထဲ UPDATE statement မတွေ့');
  });

  it('repair အောင်မြင်လျှင် audit log (logActivity) ရှိရမည်', () => {
    const start = SRC.indexOf("'/integrity/repair'");
    const end = SRC.indexOf("router.get('/integrity/:key'", start);
    const body = SRC.slice(start, end);
    assert.match(
      body,
      /logActivity\(\s*req\.user\s*,\s*'ai\.integrity\.repair'/,
      'repair handler ထဲ logActivity call မရှိ — ဘယ်သူ ပြင်ခဲ့သည် ခြေရာ မချနိုင်',
    );
  });

  it('requireSuperAdmin import ပါရမည် (module ကျရံ boot crash မဖြစ်စေရ)', () => {
    // 2026-12-02 — ဖိုင် ခွဲပြီးနောက် shared.js သည် ဖိုဒါ တစ်ထပ် နက်သဖြင့် '../../lib/…' ဖြစ်သည်
    assert.match(SRC, /import \{[^}]*requireSuperAdmin[^}]*\} from '(?:\.\.\/)+lib\/permissions\.js'/);
    assert.match(SRC, /import \{[^}]*logActivity[^}]*\} from '(?:\.\.\/)+lib\/audit\.js'/);
  });
});
