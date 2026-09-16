// ============================================================
//  PDF logo resolution guard — `logoForPdf()` သည် **website/Admin UI တွင် မြင်ရသည့်
//  logo အတိအကျ** ကို PDF ထဲ ထည့်ကြောင်း စစ်သည်။
//
//  ဘာကြောင့် လိုအပ်လဲ — ယခင် `logoForPdf()` သည် `/uploads/brand/<file>` URL ကိုသာ
//  လက်ခံသဖြင့် `settings.logo` က `/icons/umtk-logo.png` (Admin UI ၏ မူလ တန်ဖိုး) ဖြစ်နေလျှင်
//  တိတ်တဆိတ် **built-in badge** (`umtk-logo.svg` — မတူသော အမှတ်တံဆိပ်) သို့ ကျသွားသည်။
//  Website တွင် logo မှန်၊ PDF တွင် မှား ဖြစ်နေခဲ့သည် — error မတက်သဖြင့် လက်ဖြင့်
//  PDF ဖွင့်ကြည့်မှသာ တွေ့သည်။ ဤ test က static ဖြင့် ဖမ်းသည် (DB မလိုပါ)။
//
//  စစ်သည့်အချက် —
//    (၁) guard self-check — configured PNG နှင့် built-in SVG badge သည် တကယ် ကွဲသည်
//    (၂) `settings.logo` = `/icons/…` → ထို ဖိုင်၏ ပုံ အတိအကျ (built-in badge မဟုတ်)
//    (၃) ဖိုင်မရှိသော URL → ပြိုမကျဘဲ သုံးနိုင်သော PNG buffer (stub/blank ပုံ မဖြစ်ရ)
//
//  ⚠️ `logoDataUri()` (pdf-html.js) သည် Buffer ကို `image/png` ဟု သတ်မှတ်သဖြင့်
//     `logoForPdf()` သည် Buffer (PNG) ကိုသာ ပြန်ရမည် — path/WebP bytes ပြန်လျှင်
//     data URI mime မှား၍ PDF ထဲ logo ပျောက်မည် (test ၂ တွင် Buffer ဖြစ်ကြောင်း စစ်သည်)။
// ============================================================
import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { logoForPdf } from '../src/lib/images.js';
import { pool } from '../src/db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ICONS = path.resolve(__dirname, '../../client/public/icons');
const CONFIGURED = path.join(ICONS, 'umtk-logo.png');   // settings.logo ၏ မူလ တန်ဖိုး (/icons/umtk-logo.png)
const BUILTIN_SVG = path.join(ICONS, 'umtk-logo.svg');  // fallback badge

// DB pool ကို ပိတ် — ဤ test သည် DB မလိုဘဲ run နိုင်ရမည် (query မအောင်လျှင် null ပြန်သည့်
// လမ်းကြောင်းကို ဖြတ်စမ်းသည့်အတွက် pool ဖွင့်မိနိုင်သည် — process တွင် ဆွဲထားမနေစေရ)
after(async () => { await pool.end().catch(() => {}); });

const grey = async (input) =>
  sharp(input).flatten({ background: '#ffffff' }).greyscale().resize(96, 96).raw().toBuffer();

async function meanDiff(a, b) {
  const [x, y] = [await grey(a), await grey(b)];
  let sum = 0;
  for (let i = 0; i < x.length; i++) sum += Math.abs(x[i] - y[i]);
  return sum / x.length; // 0–255
}

const builtinBadge = () => sharp(fs.readFileSync(BUILTIN_SVG), { density: 600 }).png().toBuffer();

describe('PDF logo resolution — settings logo ↔ PDF ထဲ embed လုပ်သည့် ပုံ', () => {
  it('guard ကိုယ်တိုင် အလုပ်လုပ်နေသည် — reference ပုံ ၂ ခု ခွဲခြားနိုင်သည်', async () => {
    assert.ok(fs.existsSync(CONFIGURED), `configured logo ဖိုင် မတွေ့: ${CONFIGURED}`);
    assert.ok(fs.existsSync(BUILTIN_SVG), `built-in logo ဖိုင် မတွေ့: ${BUILTIN_SVG}`);
    const d = await meanDiff(fs.readFileSync(CONFIGURED), await builtinBadge());
    assert.ok(d > 30, `configured logo နှင့် built-in badge သည် သိသာကွဲရမည် — မကွဲလျှင် ဤ guard က ဘာမှ မစစ်နိုင် (diff=${d.toFixed(1)})`);
  });

  it('settings logo = /icons/… → PDF တွင် ထို logo အတိအကျ (built-in badge မဟုတ်)', async () => {
    const out = await logoForPdf('/icons/umtk-logo.png');
    assert.ok(Buffer.isBuffer(out), 'PNG buffer (path မဟုတ်) ပြန်ရမည် — မဟုတ်လျှင် data URI mime မှား၍ PDF ထဲ ပုံပျောက်နိုင်သည်');
    const vsConfigured = await meanDiff(out, fs.readFileSync(CONFIGURED));
    assert.ok(vsConfigured < 8, `configured logo နှင့် တူရမည် (diff=${vsConfigured.toFixed(1)})`);
    const vsBuiltin = await meanDiff(out, await builtinBadge());
    assert.ok(vsBuiltin > 30, `built-in badge သို့ ကျနေသည် (diff=${vsBuiltin.toFixed(1)}) — /icons/… URL ကို logoForPdf က မဖြေတော့ပါ`);
  });

  it('ဖိုင်မရှိသော /icons/… URL → ပြိုမကျဘဲ သုံးနိုင်သော PNG buffer (stub/blank မဖြစ်ရ)', async () => {
    const out = await logoForPdf('/icons/definitely-not-here.png');
    assert.ok(Buffer.isBuffer(out), 'PNG buffer ပြန်ရမည်');
    const meta = await sharp(out).metadata();
    assert.ok(Math.min(meta.width, meta.height) >= 8, `stub/blank ပုံ ဖြစ်နေသည် (${meta.width}x${meta.height})`);
  });
});
