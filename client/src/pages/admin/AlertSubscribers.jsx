// ============================================================
//  🔔 စာရင်းအသစ် အကြောင်းကြားချက် စာရင်းသွင်းသူများ — ယခင် Administration tab မှ
//  ဤစာမျက်နှာသို့ ရွှေ့ထားသည် (sidebar → ဆက်သွယ်ရေး · /app/alert-subscribers)
//  Website မှ Buyer များ စာရင်းသွင်းထားသည့် alert (email/ဖုန်း · နေရာ · ရည်ရွယ်ချက် · ဘတ်ဂျက်)
// ============================================================
import { useCallback, useEffect, useState } from 'react';
import { api, fmtDateTime } from '../../api.js';
import { useToast } from '../../components/Toast.jsx';
import { useConfirm } from '../../components/ConfirmDialog.jsx';
import { useLang } from '../../context/LangContext.jsx';
import { PageSkeleton } from '../../components/Skeleton.jsx';

export default function AlertSubscribersPage() {
  const { t } = useLang();
  const { toast } = useToast();
  const confirm = useConfirm(); // ⚠️ destructure ({ confirm }) မလုပ်ရ — context value သည် function ဖြစ်သည်
  const [items, setItems] = useState(null);
  const load = useCallback(async () => {
    try { setItems((await api.get('/api/admin/alerts')).items || []); } catch { setItems([]); }
  }, []);
  useEffect(() => { load(); }, [load]);
  const del = async (id) => {
    // in-app ConfirmDialog သည် object တစ်ခုသာ လက်ခံသည် (positional string မဟုတ်) — မှားပေးလျှင်
    // dialog တွင် ခေါင်းစီး/စာ လုံးဝ မပေါ်ဘဲ မူလစာများ ကျန်ခဲ့သည (2026-09-29 ပြင်ပြီး)
    if (!(await confirm({ title: t('ဖျက်မည်လား?'), message: t('ဤအကြောင်းကြားချက် စာရင်းသွင်းမှုကို ဖျက်မည်လား?'), danger: true, okText: t('ဖျက်မည်') }))) return;
    await api.delete(`/api/admin/alerts/${id}`);
    toast(t('ဖျက်ပြီးပါပြီ'));
    load();
  };
  if (items === null) return <PageSkeleton />;
  return (
    <>
      <div className="mb-4">
        <h1 style={{ marginBottom: 2 }}>🔔 {t('စာရင်းအသစ် အကြောင်းကြားချက်')}</h1>
        <div className="muted text-sm">{t('Website မှ "စာရင်းအသစ် ပေါ်လျှင် အကြောင်းကြားပါ" ဟု စာရင်းသွင်းထားသူများ — ကိုက်ညီသော စာရင်းအသစ် တင်တိုင်း အီးမေးလ်ဖြင့် အကြောင်းကြားခံရသူများ')}</div>
      </div>
      <div className="card card-pad">
        <div className="row-between" style={{ marginBottom: 10 }}>
          <div className="card-title" style={{ margin: 0 }}>{t('စာရင်းအသစ် အကြောင်းကြားချက် စာရင်းသွင်းသူများ')} ({items.length})</div>
          <button type="button" className="btn btn-outline btn-sm" onClick={load}>🔄 {t('ပြန်စစ်မည်')}</button>
        </div>
        {items.length === 0 ? (
          <div className="empty">{t('စာရင်းသွင်းသူ မရှိသေးပါ')}</div>
        ) : (
          <div className="col" style={{ gap: 6 }}>
            {items.map((a) => (
              <div key={a.id} className="row-between" style={{ border: '1px solid var(--border)', borderRadius: 10, padding: '8px 12px', gap: 10, flexWrap: 'wrap' }}>
                <div className="col" style={{ gap: 2 }}>
                  <span className="text-sm bold">{a.email || a.phone || '—'}</span>
                  <span className="text-xs muted">
                    {[a.region, a.township].filter(Boolean).join(' · ') || t('အားလုံး')}
                    {a.purpose ? ` · ${a.purpose === 'sale' ? t('ရောင်းရန်') : a.purpose === 'rent' ? t('ငှားရန်') : a.purpose}` : ''}
                    {a.type ? ` · ${a.type}` : ''}
                    {a.max_price ? ` · ≤ ${Math.round(Number(a.max_price) / 100000).toLocaleString()} ${t('သိန်း')}` : ''}
                  </span>
                  <span className="text-xs muted">{t('စာရင်းသွင်း')}: {fmtDateTime(a.created_at)} · {t('နောက်ဆုံး အကြောင်းကြား')}: {a.last_notified_at ? fmtDateTime(a.last_notified_at) : '—'}</span>
                </div>
                <div className="row" style={{ gap: 6 }}>
                  <span className={`pill ${a.active ? 'active' : ''}`} style={{ fontSize: 12 }}>{a.active ? t('ဖွင့်ထား') : t('ပိတ်ထား')}</span>
                  <button type="button" className="btn btn-sm btn-outline" style={{ color: '#dc2626' }} aria-label={t('ဖျက်ရန်')} onClick={() => del(a.id)}>🗑</button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
