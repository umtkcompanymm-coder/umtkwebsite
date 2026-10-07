// 🔐 ရောင်း/ငှား မှတ်တမ်း ခလုတ်များ — ခွင့်ပြုချက် (permission) wiring guard
// ----------------------------------------------------------------------------
// ဘာကာလဲ — server က `transactions.create` / `.edit` / `.delete` မရှိသူကို 403 ပြန်သည်။
// client က ခလုတ်ကို မဖျောက်ထားလျှင် သုံးသူသည် “ခလုတ်နှိပ် → error” သာ ရမည် (ခလုတ် ရှိရင်းကြီး
// လုပ်ဆောင်ချက် မလုပ်လို့ ရှုပ်သည်)။ AdminLayout nav · App.jsx RequirePerm တို့နှင့် တူညီစွာ
// ခလုတ်များကို `can(user.permissions, 'transactions.xxx')` ဖြင့် ခြုံထားရမည်။
// ----------------------------------------------------------------------------
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const countOf = (src, needle) => src.split(needle).length - 1;

const TX = '../pages/admin/Transactions.jsx';
const PD = '../pages/admin/PropertyDetail.jsx';

describe('transaction ခလုတ်များ — permission wiring', () => {
  it('နှစ်ဖိုင်လုံး can() helper ကို import လုပ်ထားသည်', () => {
    for (const f of [TX, PD]) {
      expect(read(f), f).toMatch(/import \{ can \} from '\.\.\/\.\.\/lib\/permissions\.js'/);
    }
  });

  it('Transactions — မှတ်တမ်းသစ် / ပြင်ရန် / ဖျက်ရန် ခလုတ်များ ခွင့်ပြုချက်အလိုက်', () => {
    const src = read(TX);
    for (const p of ['transactions.create', 'transactions.edit', 'transactions.delete']) {
      expect(src, `${p} စစ်ထားသည်`).toContain(`'${p}'`);
    }
    // ခလုတ်တစ်ခုချင်းစီကို `{canXxx && <button …` ဖြင့် ခြုံထားရမည်
    expect(countOf(src, 'canCreate &&')).toBeGreaterThanOrEqual(1);
    expect(countOf(src, 'canEdit &&')).toBeGreaterThanOrEqual(1);
    expect(countOf(src, 'canDelete &&')).toBeGreaterThanOrEqual(1);
  });

  it('PropertyDetail — header နှင့် tab ရောင်း/ငှား ခလုတ် ၂ ခုလုံး transactions.create ဖြင့် ခြုံထားသည်', () => {
    const src = read(PD);
    expect(src).toContain("'transactions.create'");
    expect(countOf(src, 'canTxCreate &&')).toBeGreaterThanOrEqual(2);
  });
});
