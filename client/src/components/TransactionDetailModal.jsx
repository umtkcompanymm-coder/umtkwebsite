import Modal from './Modal.jsx';
import TransactionMediaPanel from './TransactionMediaPanel.jsx';
import { useLang } from '../context/LangContext.jsx';
import { fmtDate } from '../api.js';
import { fmtNum, STATUS_LABELS } from './Labels.jsx';

// ============================================================
//  🧾 ရောင်း/ငှားမှု မှတ်တမ်း — အသေးစိတ် modal
//
//  ဘယ်နေရာတွေမှာ သုံးသလဲ —
//   ① `/app/transactions` (ရောင်း/ငှား မှတ်တမ်း) — row တစ်ချက်နှိပ် (click)
//   ② `/app/properties/:id` → ရောင်း/ငှား မှတ်တမ်း tab — row နှစ်ချက်နှိပ် (double-click)
//
//  မူလက Transactions.jsx အတွင်းတွင်သာ ရှိခဲ့သည် — အိမ်ခြံမြေ အသေးစိတ်မှ မှတ်တမ်းများ
//  ကြည့်ရာတွင်လည်း တူတူ လိုအပ်သဖြင့် ဤနေရာသို့ ခွဲထုတ်လိုက်သည် (မီဒီယာ panel ကဲ့သို့
//  တစ်နေရာတည်းမှ မျှသုံး — အလုပ်အသွားအလာ တစ်မျိုးတည်း)။
//
//  `detail` — GET /api/transactions/:id ၏ တုံ့ပြန်ချက် { transaction, media }
//  (မရှိလျှင် / ပိတ်လိုက်လျှင် ဘာမှ မပြပါ)
// ============================================================
export default function TransactionDetailModal({ detail, onClose, onChanged }) {
  const { t: tr } = useLang();
  if (!detail) return null;
  const t = detail.transaction;

  return (
    <Modal open onClose={onClose} title={`${t.property_code} — ${t.kind === 'sale' ? tr('ရောင်းချမှု') : tr('ငှားရမ်းမှု')}`} size="lg">
      <div className="spec-grid mb-4">
        <div className="spec-item"><div className="k">{tr('အိမ်ခြံမြေ')}</div><div className="v" style={{ fontSize: 13 }}>{t.property_title}</div></div>
        <div className="spec-item"><div className="k">Client</div><div className="v">{t.client_name || '—'}</div></div>
        <div className="spec-item"><div className="k">{tr('အကျိုးဆောင်')}</div><div className="v">{t.agent_name || '—'}{t.agent_phone && <div className="text-xs muted">{t.agent_phone}</div>}</div></div>
        <div className="spec-item"><div className="k">{tr('ပမာဏ')}</div><div className="v">{fmtNum(t.price, t.currency)}</div></div>
        <div className="spec-item"><div className="k">{tr('ကော်မရှင်')}</div><div className="v">{fmtNum(t.commission, t.currency)}</div></div>
        <div className="spec-item"><div className="k">{tr('ရက်')}</div><div className="v">{fmtDate(t.deal_date)}</div></div>
        <div className="spec-item"><div className="k">{tr('အခြေအနေ')}</div><div className="v"><span className={`badge badge-${t.status}`}>{STATUS_LABELS[t.status]}</span></div></div>
      </div>
      {t.notes && <p className="mb-4 text-sm">{t.notes}</p>}

      {/* 🧾 မီဒီယာ (ဓာတ်ပုံ · ဗီဒီယို · စာချုပ်/စာရွက်စာတမ်း) — မှတ်တမ်း ထည့်/ပြင် modal များတွင်ပါ
          တူတူ သုံးသည် (ဖိုင် တွဲသည့် နေရာ တစ်မျိုးတည်း) */}
      <TransactionMediaPanel transactionId={t.id} media={detail.media} onChanged={onChanged} />
    </Modal>
  );
}
