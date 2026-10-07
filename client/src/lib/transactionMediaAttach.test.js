// ============================================================
//  🧾 ရောင်း/ငှားမှု မှတ်တမ်း — ဖိုင် (ဓာတ်ပုံ · ဗီဒီယို · စာချုပ်) တွဲခြင်း
//
//  ပြဿနာ (2026-10-01): "ရောင်းငှားမှု လုပ်လိုက်တုန်း Photo/Document/Video ကို Attached
//  လုပ်လို့ မရဘူးလား?" — ဖိုင် တွဲနိုင်သည့် နေရာသည် **မှတ်တမ်း အသေးစိတ်တွင်သာ**
//  (Transactions page → row နှိပ်) ရှိခဲ့သည်။ အသုံးပြုသူ ဖွင့်သည့် မှတ်တမ်း ထည့်/ပြင်
//  modal (အိမ်ခြံမြေ detail → "ရောင်း/ငှားမှု ထည့်ရန်" · မှတ်တမ်း စာမျက်နှာ → "မှတ်တမ်းသစ်")
//  များတွင် uploader လုံးဝ မပါခဲ့ပါ။
//
//  ဤ test က — မှတ်တမ်း ထည့်/ပြင် modal များနှင့် အသေးစိတ် modal အားလုံး **တူညီသော
//  TransactionMediaPanel** ကို သုံးကြောင်း၊ မီဒီယာ UI ကို ထပ်ပွားရေးထားခြင်း မရှိကြောင်း
//  ကာသည် (drift ဖြစ်လျှင် ပြန်ပြင်ရ ခက်သည် — မူရင်း ပြဿနာ ပြန်ဖြစ်နိုင်)။
// ============================================================
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

// မှတ်ချက် (/* … */ · // …) များကို ဖယ်သည် — မဟုတ်လျှင် မှတ်ချက်ထဲက URL စာသားများ စစ်ဆေးမှုကို လွဲမှားစေသည်
// (qgisLayerTableCss.test.js နည်းတူ)
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const readCode = (p) => stripComments(read(p));

const PANEL = read('components/TransactionMediaPanel.jsx');
const TRANSACTIONS = readCode('pages/admin/Transactions.jsx');
const PROPERTY_DETAIL = readCode('pages/admin/PropertyDetail.jsx');
// 🧾 detail modal — Transactions.jsx မှ ခွဲထုတ်ထားသည် (မှတ်တမ်း နှစ်နေရာလုံး မျှသုံး)
const TX_DETAIL_MODAL = readCode('components/TransactionDetailModal.jsx');

/** `<PanelName` ... `/>` block များ */
function blocksOf(src, tag) {
  const out = [];
  let i = 0;
  while (true) {
    const start = src.indexOf(`<${tag}`, i);
    if (start < 0) break;
    const end = src.indexOf('/>', start);
    out.push(src.slice(start, end === -1 ? start + 400 : end));
    i = start + 1;
  }
  return out;
}

describe('ရောင်း/ငှားမှု မှတ်တမ်း — ဖိုင် တွဲခြင်း (attachments)', () => {
  test('🧾 panel သည် မှတ်တမ်း id ရှိမှ uploader ပြသည် · မရှိသေးလျှင် သိမ်းရန် သတိပေးစာ', () => {
    // `/api/media/transaction/<id>` — id မရှိဘဲ တင်လို့ မရသဖြင့် uploader ကို id ရှိမှ ပြရမည်
    expect(PANEL).toMatch(/transactionId \? \(/);
    expect(PANEL).toMatch(/<MediaUploader url=\{`\/api\/media\/transaction\/\$\{transactionId\}`\}/);
    // မသိမ်းရသေးလျှင် uploader အစား ညွှန်ကြားချက် (ခလုတ် နှိပ်လို့ မရသော အခြေအနေ မဖြစ်စေရ)
    expect(PANEL).toMatch(/'မှတ်တမ်း သိမ်းပြီးလျှင် ဤနေရာတွင် ဓာတ်ပုံ · ဗီဒီယို · စာချုပ်\/စာရွက်စာတမ်း တွဲနိုင်ပါသည်'/);
  });

  test('Transactions — အသေးစိတ် modal + ထည့်/ပြင် modal နှစ်ခုလုံးတွင် panel ပါသည်', () => {
    expect(TRANSACTIONS).toMatch(/import TransactionMediaPanel from '\.\.\/\.\.\/components\/TransactionMediaPanel\.jsx';/);
    const blocks = blocksOf(TRANSACTIONS, 'TransactionMediaPanel');
    expect(blocks.length, 'မှတ်တမ်း စာမျက်နှာတွင် panel နှစ်နေရာ (အသေးစိတ် · ထည့်/ပြင်) ရှိရမည်').toBeGreaterThanOrEqual(1);
    // ထည့်/ပြင် modal — `txId` (သိမ်းပြီးသည့် id) ကို ပေးရမည် (မဟုတ်လျှင် uploader ဘယ်တော့မှ မပေါ်)
    expect(blocks.some((b) => /transactionId=\{txId\}/.test(b))).toBe(true);
    // အသေးစိတ် modal — မှတ်တမ်း၏ media စာရင်းကို တိုက်ရိုက် ပေးရမည်
    // 🔀 component ခွဲထုတ်ပြီးနောက် — အသေးစိတ် panel သည် components/TransactionDetailModal.jsx တွင်
    const detailBlocks = blocksOf(TX_DETAIL_MODAL, 'TransactionMediaPanel');
    expect(detailBlocks.length, 'အသေးစိတ် modal တွင် panel ရှိရမည်').toBeGreaterThanOrEqual(1);
    expect(detailBlocks.some((b) => /transactionId=\{t\.id\}/.test(b))).toBe(true);
  });

  test('အိမ်ခြံမြေ detail — "ရောင်းငှားမှု ထည့်ရန်" modal တွင် panel ပါသည်', () => {
    expect(PROPERTY_DETAIL).toMatch(/import TransactionMediaPanel from '\.\.\/\.\.\/components\/TransactionMediaPanel\.jsx';/);
    const blocks = blocksOf(PROPERTY_DETAIL, 'TransactionMediaPanel');
    expect(blocks.length).toBeGreaterThan(0);
    expect(blocks.some((b) => /transactionId=\{txId\}/.test(b))).toBe(true);
  });

  test('🚫 မီဒီယာ UI ကို စာမျက်နှာများတွင် ထပ်ပွား မရေးရ (panel ထဲ တစ်နေရာတည်း)', () => {
    // မှတ်တမ်း media ကို စာမျက်နှာများမှ တိုက်ရိုက် တင်သည့် URL ဖြင့် ပြန်ရေးလျှင် အလုပ်အသွားအလာ ကွဲမည်
    // (URL ကို TransactionMediaPanel တွင်သာ ဖန်တီးရမည်)
    for (const [name, src] of [['Transactions.jsx', TRANSACTIONS], ['PropertyDetail.jsx', PROPERTY_DETAIL]]) {
      expect(src, `${name} တွင် မှတ်တမ်း media upload URL ကို ထပ်ရေးထားပါသည်`).not.toMatch(/api\/media\/transaction\//);
    }
    // မှတ်တမ်း စာမျက်နှာတွင် gallery/doc-list markup မကျန်ရ (panel ထဲ ရွှေ့ပြီးသား)
    expect(TRANSACTIONS).not.toMatch(/className="gallery/);
    expect(TRANSACTIONS).not.toMatch(/className="doc-list/);
  });

  test('🧾 မှတ်တမ်းသစ် သိမ်းပြီးနောက် modal မပိတ်ဘဲ id ကို storage ထဲထား၍ ဖိုင် တွဲခွင့်ပြုသည်', () => {
    for (const [name, src] of [['Transactions.jsx', TRANSACTIONS], ['PropertyDetail.jsx', PROPERTY_DETAIL]]) {
      // POST အဖြေမှ ရသည့် id ကို သိမ်းသည် (မှတ်တမ်းသစ်)
      expect(src, `${name} — အသစ် သိမ်းပြီး id မသိမ်းပါ`).toMatch(/setSavedId\(id|setTxId\(res\.transaction/);
      // ထို id ဖြင့် မီဒီယာ ပြန်စစ်ခေါ်ရန် helper ရှိရမည်
      expect(src, `${name} — loadMedia မရှိပါ`).toMatch(/const loadMedia = useCallback/);
    }
  });
});
