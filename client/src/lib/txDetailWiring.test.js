// 🧾 ရောင်း/ငှား မှတ်တမ်း — အသေးစိတ် modal wiring guard
// ----------------------------------------------------------------------------
// ဘာကာလဲ — မှတ်တမ်း အသေးစိတ် ကြည့်သည့်နေရာ နှစ်ခု ရှိသည် —
//   ① `/app/transactions` — row ကို တစ်ချက်နှိပ် (click)
//   ② `/app/properties/:id` → ရောင်း/ငှား မှတ်တမ်း tab — row ကို နှစ်ချက်နှိပ် (double-click)
// နှစ်နေရာလုံး **တူညီသော** modal ကို သုံးရမည် (UI ကွဲ/duplicate မဖြစ်စေရ — မီဒီယာ panel ကဲ့သို့
// တစ်နေရာတည်းမှ မျှသုံး)။ `transactions.view` မရှိသူအတွက် double-click သည် 403 ဖြစ်သဖြင့်
// ထိုခလုတ်/နှိပ်လို့ရမှုကို permission ဖြင့် ခြုံထားရမည်။
// ----------------------------------------------------------------------------
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const countOf = (src, needle) => src.split(needle).length - 1;

const TX = '../pages/admin/Transactions.jsx';
const PD = '../pages/admin/PropertyDetail.jsx';
const MODAL = '../components/TransactionDetailModal.jsx';

describe('transaction detail modal — မျှသုံး wiring', () => {
  it('နှစ်ဖိုင်လုံး မျှသုံး component တစ်ခုတည်းကိုသာ import လုပ်သည် (ထပ်တူ UI မသတ်မှတ်ရ)', () => {
    for (const f of [TX, PD]) {
      expect(read(f), f).toMatch(/import TransactionDetailModal from '\.\.\/\.\.\/components\/TransactionDetailModal\.jsx'/);
      expect(read(f), `${f} — TxDetailModal ထပ်သတ်မှတ်မထားရ`).not.toContain('function TxDetailModal');
    }
  });

  it('Transactions page — row click ဖြင့် အသေးစိတ် ပေါ်သည်', () => {
    expect(countOf(read(TX), 'onClick={() => openDetail(tx)}')).toBeGreaterThanOrEqual(1);
  });

  it('PropertyDetail — မှတ်တမ်း row နှစ်ချက်နှိပ် (double-click) + permission ခြံ', () => {
    const src = read(PD);
    expect(countOf(src, 'onDoubleClick={canTxView ? () => openTxDetail(tx) : undefined}')).toBeGreaterThanOrEqual(1);
    expect(src).toContain("'transactions.view'");
    expect(src).toContain('<TransactionDetailModal detail={txDetail} onClose={() => setTxDetail(null)} onChanged={refreshTxDetail} />');
  });

  it('မျှသုံး modal — မီဒီယာ panel ပါဝင်သည် (ဖိုင် တွဲ/ကြည့် နေရာ တစ်မျိုးတည်း)', () => {
    const src = read(MODAL);
    expect(src).toContain("import TransactionMediaPanel from './TransactionMediaPanel.jsx'");
    expect(src).toContain('<TransactionMediaPanel transactionId={t.id} media={detail.media} onChanged={onChanged} />');
  });
});
