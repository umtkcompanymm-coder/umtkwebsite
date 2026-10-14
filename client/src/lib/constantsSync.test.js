// ============================================================
//  🔗 Cross-layer constants — အလွှာ ၂ ခု (client ↔ server) ကြားမှာ ကူးရေးထားရသည့်
//  ကိန်းသတ်မှတ်ချက်များ (magic numbers) ကွဲမသွားရန် guard
// ------------------------------------------------------------
//  ဖြစ်ခဲ့သည့် အမျိုးအစား —
//   · `KYAT_PER_LAKH` — server (importMoney.js · propertyPriceRepair.js) ၏ သိန်း→ကျပ်
//     ပြောင်းချက်နှင့် client (Labels.jsx · importHints.js) ၏ ဖော်ပြချက်/သတိပေးချက် ကွဲလျှင် —
//     import ပြီးသည့် ဈေးနှုန်းကို UI က မှား၍ ပြမည် (သိန်း 2,250 ≠ ကျပ် 2,250)
//   · `DOC_APPROVER_ROLES` / `OVERSIZE_DOC_MB` — server က ခွင့်ပြုသည့် role ထဲ client
//     မပါလျှင် 100MB+ ဖိုင်ကို client က အရင်ပိတ်သည် (server နှင့် ဆန့်ကျင်) — ဘယ်ဘက်
//     တစ်ဘက်သာ ပြင်လျှင် "တင်လို့ရသင့်သည်ကို မရ" (သို့) "server က ငြင်းသည့် ဖိုင်ကို
//     confirm dialog မေးပြီး ပို့" ဖြစ်သွားမည်
//   · `KYAT_PER_LAKH` (props:repair script ထဲ သီးသန့် copy) — CLI က မှား၍ ဈေး ပြန်တွက်မည်
//
//  စည်းမျဉ်း — ကိန်းအသစ် ထပ်ပေါင်းလျှင် ဤ test ထဲ ထည့်ပါ (source-of-truth ဖြစ်သည့်
//  ဘက်ကို အရင် ပြင်ပြီး ကျန်ဘက်ကို လိုက်ပြင်ရမည် — test က ညီမှုကိုသာ ကာသည်)
// ============================================================
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { KYAT_PER_LAKH as LABELS_LAKH } from '../components/Labels.jsx';
import { KYAT_PER_LAKH as HINTS_LAKH } from './importHints.js';
import { DOC_APPROVER_ROLES, DOC_SOFT_LIMIT_BYTES } from './largeFileConfirm.js';
import { FILL_PATTERN_KEYS } from './plotPatterns.js';
import { SELECT_STYLE_KEYS } from './plots.js';

const here = dirname(fileURLToPath(import.meta.url));
const read = (rel) => readFileSync(resolve(here, rel), 'utf8');

describe('KYAT_PER_LAKH — သိန်း ↔ ကျပ် (client ↔ server parity)', () => {
  it('client အလွှာ ၂ ခု (Labels · importHints) တူညီရမည်', () => {
    expect(LABELS_LAKH).toBe(HINTS_LAKH);
  });

  it('server importMoney.js — 100000 (မှန်ကန်ကြောင်း တစ်နေရာတည်း ထိန်း)', () => {
    const src = read('../../../server/src/lib/importMoney.js');
    expect(src).toMatch(/export const KYAT_PER_LAKH = 100000;/);
  });

  it('server propertyPriceRepair.js — importMoney မှ import သုံးရမည် (သီးသန့် copy ထပ်ရေးမှန်း ကာ)', () => {
    const src = read('../../../server/src/lib/propertyPriceRepair.js');
    expect(src).toMatch(/from '\.\/importMoney\.js'/);
    expect(src).not.toMatch(/const KYAT_PER_LAKH =/);
  });

  it('server props-price-repair.mjs — 100000 (script သီးသန့် copy — မတူလျှင် CLI က မှားတွက်)', () => {
    const src = read('../../../server/scripts/props-price-repair.mjs');
    expect(src).toMatch(/const KYAT_PER_LAKH = 100000;/);
  });
});

describe('Upload policy — server ↔ client (role / size gate)', () => {
  it('DOC_APPROVER_ROLES — Internal ဝန်ထမ်း ၃ ဦး (admin/manager/staff)', () => {
    expect(DOC_APPROVER_ROLES).toEqual(['admin', 'manager', 'staff']);
    // server ဘက် — middleware ထဲပါတည်းဖြစ်ရမည်
    const src = read('../../../server/src/middleware/upload.js');
    const m = src.match(/export const DOC_APPROVER_ROLES = \[([^\]]*)\]/);
    expect(m, 'server middleware တွင် DOC_APPROVER_ROLES export ရှိရမည်').not.toBeNull();
    const serverRoles = m[1].split(',').map((s) => s.trim().replace(/['"]/g, ''));
    expect(serverRoles).toEqual(DOC_APPROVER_ROLES);
  });

  it('100MB soft limit — client DOC_SOFT_LIMIT ↔ server OVERSIZE_DOC_MB', () => {
    expect(DOC_SOFT_LIMIT_BYTES).toBe(100 * 1024 * 1024);
    const src = read('../../../server/src/middleware/upload.js');
    expect(src).toMatch(/const OVERSIZE_DOC_MB = 100;/);
  });
});

describe('🖌 Fill pattern keys — client ↔ server (Admin ရွေးသည့် အဖြည့် ပုံစံ)', () => {
  it('server `plotPatterns.js` ၏ FILL_PATTERN_KEYS သည် client နှင့် တိတိကျကျ တူရမည်', () => {
    const src = read('../../../server/src/lib/plotPatterns.js');
    const m = src.match(/export const FILL_PATTERN_KEYS = \[([\s\S]*?)\];/);
    expect(m, 'server တွင် FILL_PATTERN_KEYS export ရှိရမည်').not.toBeNull();
    const serverKeys = m[1].split(',').map((s) => s.trim().replace(/['"]/g, '')).filter(Boolean);
    // မတူလျှင် — Admin ရွေးလို့ ရသည့် ပုံစံ တစ်ခုကို server က 400 ဖြင့် ငြင်းမည် (သို့)
    // မြေပုံပေါ်တွင် မဆွဲတတ်သည့် အမည် ဖြစ်နေမည်
    expect(serverKeys).toEqual(FILL_PATTERN_KEYS);
  });
});

// ✏️ ရွေးချယ်မှု မျဉ်းပုံစံ (Selection Type — Line Style) — client dropdown ရွေးသည့် key များကို
// server က မသိလျှင် 400 ဖြင့် ငြင်းမည် (Admin ချိန်လို့ မရ) · အစဉ်လိုက် တူရမည် (dropdown အစဉ်)
describe('✏️ Selection line style — client ↔ server', () => {
  it('server `plotStylePatch.js` ၏ SELECT_STYLE_KEYS သည် client နှင့် တိတိကျကျ တူရမည်', () => {
    const src = read('../../../server/src/lib/plotStylePatch.js');
    const m = src.match(/export const SELECT_STYLE_KEYS = \[([^\]]*)\]/);
    expect(m, 'server တွင် SELECT_STYLE_KEYS export ရှိရမည်').not.toBeNull();
    const serverKeys = m[1].split(',').map((s) => s.trim().replace(/['"]/g, '')).filter(Boolean);
    expect(serverKeys).toEqual(SELECT_STYLE_KEYS);
  });
});
