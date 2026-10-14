import { useEffect, useState } from 'react';
import { api, fmtDate, fmtDateTime } from '../api.js';
import Modal from './Modal.jsx';
import TransactionMediaPanel from './TransactionMediaPanel.jsx';
import { useLang } from '../context/LangContext.jsx';
import { fmtNum, STATUS_LABELS } from './Labels.jsx';

// ============================================================
//  📜 အိမ်ခြံမြေ တစ်ခု၏ ရောင်း/ငှား **မှတ်တမ်း အားလုံး** — ကြည့်ရုံသာ (read-only)
// ------------------------------------------------------------
//  ဖောက်သည် တောင်းဆိုချက် (2026-10-13) —
//   ① “UMTK-0204 ကို ရှာလိုက်ရင် နှစ်လိုင်း မပြပဲ တစ်လိုင်းပဲ ပြပြီး မှတ်တမ်း
//      အကြိမ်အရေအတွက်နှင့် နောက်ဆုံး လုပ်ဆောင်ချက် အချက်အလက် (ဘယ်သူ စာရင်းသွင်းတယ်
//      အပါ) ကို ပြစေချင်တယ်” → `/app/transactions` သည် တစ်လိုင်း = အိမ်ခြံမြေ တစ်ခု
//      ဖြစ်လာသည် (server `group=property`)။
//   ② “History ခလုတ် နှိပ်ရင် သူ့ အရောင်း၊ အဝယ်၊ အငှား မှတ်တမ်းကို အသေးစိတ် ပြစေချင်
//      တယ် · Document တွေကို ကြည့်လို့ရတာမျိုးပဲ လိုချင် တယ် · Update လုပ်လို့ရတာမျိုး
//      မလိုချင်ဘူး” → ဤ modal သည် **ဖတ်ရုံသာ** — ပြင်/ဖျက်/တင် ခလုတ် လုံးဝ မပါ။
//      မီဒီယာ (ဓာတ်ပုံ · ဗီဒီယို · စာချုပ်/စာရွက်စာတမ်း) ကို ကြည့်/ဒေါင်းလုဒ် ရသည်
//      (`TransactionMediaPanel` ၏ `readOnly`)။
//
//  ဒေတာ — `GET /api/transactions/property/:id` (မှတ်တမ်း အားလုံး + မီဒီယာ တစ်ခါတည်း)။
//  `summary` (ရှိလျှင်) — ဇယားလိုင်းမှ သိပြီးသား အချက်အလက် (ရုတ်တရက် ဗလာ မဖြစ်စေရန်)။
// ============================================================
export default function PropertyTransactionHistory({ propertyId, open, onClose, summary }) {
  const { t } = useLang();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState(null);

  useEffect(() => {
    if (!open || !propertyId) return undefined;
    let alive = true;
    setLoading(true);
    setErr(null);
    setData(null);
    api.get(`/api/transactions/property/${encodeURIComponent(propertyId)}`)
      .then((r) => { if (alive) setData(r); })
      .catch((e) => { if (alive) setErr(e.message || 'error'); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [open, propertyId]);

  if (!open) return null;

  const prop = data?.property || summary || {};
  const items = data?.items || [];
  const code = prop.code || prop.property_code || '—';
  const title = prop.title || prop.property_title || '';

  return (
    <Modal open onClose={onClose} size="lg" title={`📜 ${code} — ${t('ရောင်း/ငှား မှတ်တမ်း အားလုံး')}`}>
      {/* 🔒 ဖတ်ရုံသာ ဖြစ်ကြောင်း ရှင်းရှင်းလင်းလင်း ပြ — အသုံးပြုသူ ပြင်ရန် ရှာမနေစေရ */}
      <div
        className="text-sm"
        style={{
          marginBottom: 12, padding: '8px 12px', borderRadius: 8, fontWeight: 600,
          border: '1px solid var(--border-2)', background: 'var(--surface-2)',
        }}
      >
        🔒 {t('ကြည့်ရုံသာ — ဤနေရာမှ ပြင်/ဖျက်၍ မရပါ')}
      </div>

      <div className="spec-grid mb-4">
        <div className="spec-item"><div className="k">{t('အိမ်ခြံမြေ')}</div><div className="v" style={{ fontSize: 13 }}>{title || '—'}</div></div>
        <div className="spec-item"><div className="k">{t('ကုဒ်')}</div><div className="v mono">{code}</div></div>
        <div className="spec-item"><div className="k">{t('မှတ်တမ်း အကြိမ်အရေအတွက်')}</div><div className="v"><b>{data ? items.length : (summary?.txn_count ?? '—')}</b> {t('ကြိမ်')}</div></div>
        <div className="spec-item">
          <div className="k">{t('နောက်ဆုံး လုပ်ဆောင်ချက်')}</div>
          <div className="v" style={{ fontSize: 13 }}>
            {data && items[0]
              ? `${fmtDate(items[0].transaction.deal_date)} · ${items[0].transaction.kind === 'rent' ? t('ငှား') : t('ရောင်း')}`
              : '—'}
            {items[0]?.transaction?.creator_name && (
              <div className="text-xs muted">{t('စာရင်းသွင်းသူ')}: {items[0].transaction.creator_name}</div>
            )}
          </div>
        </div>
      </div>

      {loading && <div className="muted text-sm">{t('ဖတ်နေသည်…')}</div>}
      {err && <div className="text-sm" style={{ color: 'var(--danger, #dc2626)' }}>⚠️ {err}</div>}
      {!loading && !err && !items.length && <div className="empty">{t('ရောင်း/ငှားမှု မှတ်တမ်း မရှိသေးပါ')}</div>}

      {items.map((it, i) => {
        const tx = it.transaction;
        return (
          <div key={tx.id} className="card card-pad" style={{ marginBottom: 12 }}>
            <div className="row-between" style={{ marginBottom: 8 }}>
              <div className="bold">
                {i === 0 ? '🕒 ' : ''}{`#${items.length - i}`} — {tx.kind === 'rent' ? t('ငှားရမ်းမှု') : t('ရောင်းချမှု')}
              </div>
              <span className={`badge badge-${tx.status}`}>{STATUS_LABELS[tx.status] || tx.status}</span>
            </div>
            <div className="spec-grid mb-4">
              <div className="spec-item"><div className="k">{t('ရက်')}</div><div className="v">{fmtDate(tx.deal_date)}</div></div>
              <div className="spec-item"><div className="k">{t('ပမာဏ')}</div><div className="v">{fmtNum(tx.price, tx.currency)}</div></div>
              <div className="spec-item"><div className="k">{t('ကော်မရှင်')}</div><div className="v">{fmtNum(tx.commission, tx.currency)}</div></div>
              <div className="spec-item"><div className="k">Client</div><div className="v">{tx.client_name || '—'}{tx.client_phone && <div className="text-xs muted">{tx.client_phone}</div>}</div></div>
              <div className="spec-item"><div className="k">{t('အကျိုးဆောင်')}</div><div className="v">{tx.agent_name || '—'}{tx.agent_phone && <div className="text-xs muted">{tx.agent_phone}</div>}</div></div>
              <div className="spec-item"><div className="k">{t('စာရင်းသွင်းသူ')}</div><div className="v">{tx.creator_name || '—'}<div className="text-xs muted">{fmtDateTime(tx.created_at)}</div></div></div>
            </div>
            {tx.notes && <p className="mb-4 text-sm">{tx.notes}</p>}
            <TransactionMediaPanel transactionId={tx.id} media={it.media} readOnly title={t('စာချုပ် / စာရွက်စာတမ်း')} />
          </div>
        );
      })}
    </Modal>
  );
}
