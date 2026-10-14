// 🧾 ရောင်း/ငှား မှတ်တမ်း — အသေးစိတ် modal wiring guard
// ----------------------------------------------------------------------------
// ဘာကာလဲ — မှတ်တမ်း အသေးစိတ် ကြည့်သည့်နေရာ ၂ ခု —
//   ① `/app/transactions` — မှတ်တမ်း **တစ်ခုချင်း** အသေးစိတ် *မဟုတ်တော့*။
//      2026-10-13 အသုံးပြုသူ တောင်းဆိုချက် — “UMTK-0204 ကို ရှာလိုက်ရင် နှစ်လိုင်း မပြပဲ
//      တစ်လိုင်းပဲ ပြပြီး … History ခလုတ် နှိပ်ရင် သူ့ အရောင်း၊ အဝယ်၊ အငှား မှတ်တမ်းကို
//      အသေးစိတ် ပြစေချင်တယ် · Document တွေကို ကြည့်လို့ရတာမျိုးပဲ လိုချင်တယ်
//      Update လုပ်လို့ရတာမျိုး မလိုချင်ဘူး”။
//      → row click က **📜 PropertyTransactionHistory (ကြည့်ရုံသာ)** ကို ဖွင့်သည်။
//   ② `/app/properties/:id` → ရောင်း/ငှား မှတ်တမ်း tab — row နှစ်ချက်နှိပ် (double-click) →
//      မျှသုံး `TransactionDetailModal` (မီဒီယာ panel ကဲ့သို့ တစ်နေရာတည်းမှ မျှသုံး)။
//      `transactions.view` မရှိသူအတွက် double-click သည် 403 ဖြစ်သဖြင့် permission ခြုံရမည်။
//
//  ⚠️ **ကြည့်ရုံသာ (read-only)** — History modal တွင် ပြင်/ဖျက်/တင် လုံးဝ မပါရ။ ပါလာလျှင်
//  “မှတ်တမ်း ကြည့်ရင်း မတော်တဆ ပြင်မိ/ဖျက်မိ” ဖြစ်နိုင်သဖြင့် ဤ guard က ကာသည်။
// ----------------------------------------------------------------------------
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const countOf = (src, needle) => src.split(needle).length - 1;

const TX = '../pages/admin/Transactions.jsx';
const HISTORY = '../components/PropertyTransactionHistory.jsx';
const PD = '../pages/admin/PropertyDetail.jsx';
const MODAL = '../components/TransactionDetailModal.jsx';
const MEDIA = '../components/TransactionMediaPanel.jsx';

describe('transaction detail modal — မျှသုံး wiring', () => {
  it('PropertyDetail — မျှသုံး component ကို import လုပ်သည် (ထပ်တူ UI မသတ်မှတ်ရ)', () => {
    expect(read(PD)).toContain("import TransactionDetailModal from '../../components/TransactionDetailModal.jsx'");
    expect(read(PD), 'TxDetailModal ထပ်သတ်မှတ်မထားရ').not.toContain('function TxDetailModal');
  });

  it('Transactions — row click က 📜 History (မှတ်တမ်း အားလုံး) ကို ဖွင့်သည် (မှတ်တမ်း တစ်ခုချင်း modal မဟုတ်တော့)', () => {
    const src = read(TX);
    expect(src, 'History component import လိုသည်').toContain("import PropertyTransactionHistory from '../../components/PropertyTransactionHistory.jsx'");
    expect(countOf(src, 'onClick={() => openHistory(tx)}')).toBeGreaterThanOrEqual(1);
    expect(src).toContain('<PropertyTransactionHistory');
    // ⚠️ မှတ်တမ်း တစ်ခုချင်း အသေးစိတ် modal ကို ဤစာမျက်နှာတွင် ထပ်မသုံးတော့ (History ပါဝင်ပြီး)
    expect(src).not.toContain('TransactionDetailModal');
    // 🏠 grouped query — အိမ်ခြံမြေ တစ်ခုကို လိုင်း တစ်ခု
    expect(src).toContain("group: 'property'");
  });

  it('📜 History — ကြည့်ရုံသာ (readOnly) · ပြင်/ဖျက်/တင် လုံးဝ မပါ', () => {
    const src = read(HISTORY);
    // မီဒီယာ panel ကို readOnly ဖြင့်သာ ခေါ်ရ — တင် (uploader) နှင့် ဖျက် (🗑) မပေါ်စေရ
    expect(src).toContain('<TransactionMediaPanel');
    expect(src).toContain('readOnly');
    // ဒေတာ ပြောင်းသည့် ခေါ်ဆိုမှု မရှိရ
    expect(src).not.toContain('api.put(');
    expect(src).not.toContain('api.del(');
    expect(src).not.toContain('api.post(');
    expect(src).not.toContain('MediaUploader');
  });

  it('🧾 TransactionMediaPanel — readOnly တွင် uploader/ဖျက် ခလုတ် မပေါ်', () => {
    const src = read(MEDIA);
    // uploader ကို `readOnly ? null : …` ဖြင့် ပိတ်သည် · 🗑 ခလုတ်များလည်း `!readOnly &&`
    expect(src).toContain('{readOnly ? null : transactionId ? (');
    expect(src).toContain('{!readOnly && <div className="g-overlay">');
    expect(src).toContain('{!readOnly && <button className="icon-btn danger"');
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
