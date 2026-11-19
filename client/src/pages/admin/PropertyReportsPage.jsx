import { useCallback, useEffect, useState } from 'react';
import { api, fmtDateTime } from '../../api.js';
import { useLang } from '../../context/LangContext.jsx';
import { useToast } from '../../components/Toast.jsx';
import { useConfirm } from '../../components/ConfirmDialog.jsx';
import { IconTrash } from '../../components/Icons.jsx';
import TableMoreHint from '../../components/TableMoreHint.jsx';

// 🚩 Listing reports (scam/spam ကာကွယ်ရေး)
// Website 🚩 Report ခလုတ်မှ ဝင်လာသော သတင်းပို့ချက်များ —
// ဖြေရှင်းနိုင် (resolve) သို့မဟုတ် စာရင်း ဖျက် (takedown — scam အတည်ပြုလျှင်)
export default function PropertyReportsPage() {
  const { t } = useLang();
  const { toast } = useToast();
  const confirm = useConfirm();
  const [data, setData] = useState({ items: [], open_count: 0 });
  const [status, setStatus] = useState('open');
  // ⚠️ ဖတ်၍ မရခြင်း (server error) ကို "သတင်းပို့မှု မရှိပါ" နှင့် မရောထွေးရ —
  // ယခင်က error တက်လျှင် ဇယားက အလွတ်ဖြစ်ပြီး "မရှိပါ — အကောင်းပါ" ဟု ပြသခဲ့သည်
  // (အမှားရှိလျက်နှင့် အားလုံး ကောင်းသည်ဟု ထင်ရသည်)။ ယခု error ကို အတိအကျ ပြသည်။
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await api.get(`/api/properties/reports?status=${status}`);
      setData(res);
      setError('');
    } catch (e) {
      setError(e.message || 'Request failed');
      toast(e.message, 'error');
    }
  }, [status, toast]);
  useEffect(() => { load(); }, [load]);

  const resolve = async (r) => {
    try {
      await api.patch(`/api/properties/reports/${r.id}`, { status: 'resolved' });
      toast(t('ဖြေရှင်းပြီးပါပြီ'));
      load();
    } catch (e) { toast(e.message, 'error'); }
  };

  const takedown = async (r) => {
    if (!(await confirm({
      title: t('🚩 စာရင်း ဖျက်မည်'),
      message: `${r.property_code} — ${r.property_title}\n\n${t('ဤ report ကို ဖြေရှင်းပြီး စာရင်းကို ဖျက်ပါမည် (scam အတည်ပြုလျှင်)။ ပြန်၍မရပါ။')}`,
      danger: true,
      okText: t('စာရင်း ဖျက်မည်'),
    }))) return;
    try {
      const res = await api.del(`/api/properties/reports/${r.id}`);
      toast(res.property_deleted ? t('စာရင်း ဖျက်ပြီး report ပိတ်ပြီးပါပြီ')
        : res.property_hidden ? t('အရောင်းအဝယ် မှတ်တမ်း ရှိသဖြင့် စာရင်းကို မ ဖျက်ဘဲ Website မှ ဖျောက်ထားပြီး report ပိတ်ပါပြီ')
        : t('Report ပိတ်ပြီးပါပြီ'));
      load();
    } catch (e) { toast(e.message, 'error'); }
  };

  return (
    <div>
      <div className="row-between mb-4">
        <div>
          <h1 style={{ marginBottom: 2 }}>{t('စာရင်း သတင်းပို့မှုများ')}</h1>
          <div className="muted text-sm">{t('Website 🚩 Report ခလုတ်မှ ဝင်လာသော သတင်းပို့ချက်များ — ဖြေရှင်းပါ သို့မဟုတ် scam ဆိုလျှင် စာရင်း ဖျက်ပါ')}</div>
        </div>
        <div className="filter-bar" style={{ border: 'none', padding: 0, margin: 0 }}>
          <span className="badge" style={{ background: status === 'open' ? 'var(--danger,#dc2626)' : 'var(--success,#16a34a)', color: '#fff' }}>
            {status === 'open' ? `${t('ဖွင့်ထားသည်')}: ${data.open_count}` : t('ဖြေရှင်းပြီး')}
          </span>
          <button className={`btn ${status === 'open' ? 'btn-primary' : 'btn-ghost'} btn-sm`} onClick={() => setStatus('open')}>{t('ဖွင့်ထားသည်')}</button>
          <button className={`btn ${status === 'resolved' ? 'btn-primary' : 'btn-ghost'} btn-sm`} onClick={() => setStatus('resolved')}>{t('ဖြေရှင်းပြီး')}</button>
        </div>
      </div>

      <div className="table-wrap">
        <div className="table-scroll">
          <table className="data-table">
            <thead><tr>
              <th>{t('အချိန်')}</th>
              <th>{t('အကြောင်းရင်း')}</th>
              <th>{t('အသေးစိတ်')}</th>
              <th>{t('သတင်းပို့သူ')}</th>
              <th>{t('စာရင်း')}</th>
              <th>{t('လုပ်ဆောင်ချက်')}</th>
            </tr></thead>
            <tbody>
              {data.items.map((r) => (
                <tr key={r.id}>
                  <td style={{ whiteSpace: 'nowrap' }}>{fmtDateTime(r.created_at)}</td>
                  <td className="bold">{r.reason}</td>
                  <td className="text-sm" style={{ maxWidth: 280 }}>{r.details || '—'}</td>
                  <td className="text-sm">{r.reporter_name || '—'}{r.reporter_name && r.reporter_phone ? ` · ${r.reporter_phone}` : r.reporter_phone || ''}</td>
                  <td className="text-sm">{r.property_code} {r.property_title ? `· ${r.property_title}` : ''}</td>
                  {/* `.row` (display:flex) ကို td ပေါ် မတပ်ရ — table-cell မ ဖြစ်တော့ဘဲ အတန်း မျဉ်း ပြတ်မည် */}
                  <td>
                    <div className="row" style={{ gap: 6 }}>
                      {status === 'open' && (
                        <>
                          <button className="btn btn-outline btn-sm" onClick={() => resolve(r)}>✅ {t('ဖြေရှင်းပြီး')}</button>
                          <button className="btn btn-danger btn-sm" onClick={() => takedown(r)}><IconTrash /> {t('စာရင်း ဖျက်')}</button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <TableMoreHint />
        </div>
        {!data.items.length && !error && (
          <div className="empty">
            <div style={{ fontSize: 34 }}>🚩</div>
            <h3>{status === 'open' ? t('သတင်းပို့မှု မရှိပါ — အကောင်းပါ') : t('ဖြေရှင်းပြီးသော သတင်းပို့မှု မရှိသေးပါ')}</h3>
          </div>
        )}
        {/* ဖတ်၍ မရခြင်း — ဘာကြောင့်လဲ (server message) + ပြန်စမ်းရန် */}
        {error && (
          <div className="empty" role="alert" style={{ borderTop: '1px solid var(--border, #e5e7eb)' }}>
            <div style={{ fontSize: 34 }}>⚠️</div>
            <h3 style={{ marginBottom: 6 }}>{error}</h3>
            <div className="muted text-sm" style={{ marginBottom: 12 }}>
              {`GET /api/properties/reports?status=${status}`}
            </div>
            <button className="btn btn-outline btn-sm" onClick={() => load()}>{t('ပြန်စမ်းရန်')}</button>
          </div>
        )}
      </div>
    </div>
  );
}
