import { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { api, timeAgoShort } from '../../api.js';
import { useLang } from '../../context/LangContext.jsx';
import { useToast } from '../../components/Toast.jsx';
import { useConfirm } from '../../components/ConfirmDialog.jsx';
import { PageSkeleton } from '../../components/Skeleton.jsx';
import { EmptyState, ErrorState } from '../../components/EmptyState.jsx';
import { labelMap } from '../../components/Labels.jsx';
import { IconMail, IconCard, IconMagnet, IconPhone, IconUnlock, IconCheck, IconHome, IconInbox } from '../../components/Icons.jsx';

// ဖတ်ချိန်တွင် T() ဖြင့် ဘာသာပြန်မည် (labels.jsx ထဲက Proxy နည်းတူ)
const STATUS_LABELS = labelMap({ new: 'အသစ်', contacted: 'ဆက်သွယ်ပြီး', closed: 'ပိတ်ပြီး' });

export default function PortalInquiries() {
  const { t } = useLang();
  const { toast } = useToast();
  const confirm = useConfirm();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  // 💳 Lead unlock — ကိုယ့်စာရင်းပေါ်က lead များ (Free agent — credit ဖြင့် ဆက်သွယ်ရန် အချက်အလက် ဖွင့်)
  // false = 📩 မေးမြန်းချက်များ (agent-routed — အခမဲ့ မြင်ရ) · true = 🧲 Leads (masked + unlock)
  const [leadsMode, setLeadsMode] = useState(false);
  const [cost, setCost] = useState(1);
  const [credits, setCredits] = useState(0);
  const [unlocking, setUnlocking] = useState(0); // unlock လုပ်နေသည့် lead id (နှိပ်တိုင်း နှစ်ကြိမ် မလုပ်ရန်)
  const [error, setError] = useState('');

  const load = useCallback(async (mode = leadsMode) => {
    try {
      setLoading(true);
      if (mode) {
        const r = await api.get('/api/agent/leads');
        setItems(r.items || []);
        setCost(r.cost ?? 1);
        setCredits(r.credit_balance ?? 0);
      } else {
        const r = await api.get('/api/agent/inquiries');
        setItems(r.items || []);
      }
      setError('');
    }
    catch (e) { setError(e.message); }
    finally { setLoading(false); }
  }, [leadsMode]);
  useEffect(() => { load(leadsMode); }, [leadsMode]); // eslint-disable-line react-hooks/exhaustive-deps


  const setStatus = async (inq, status) => {
    try {
      await api.patch(`/api/agent/inquiries/${inq.id}`, { status });
      toast(t('အခြေအနေ ပြောင်းပြီးပါပြီ'));
      window.dispatchEvent(new CustomEvent('portal-inquiries-changed'));
      load();
    } catch (e) { toast(e.message, 'error'); }
  };

  // 💳 Unlock — credit ဖြင့် ဆက်သွယ်ရန် အချက်အလက် ဖွင့် (402 = လက်ကျန် မလုံလောက်)
  const unlock = async (lead) => {
    const ok = await confirm({
      title: t('Lead ဖွင့်မည်'),
      message: `${t('ဤ lead ၏ ဆက်သွယ်ရန် အချက်အလက်ကို ဖွင့်ရန်')} ${cost} ${t('credit ကုန်မည်')} — ${t('လက်ကျန်')}: ${credits}`,
      okText: `${cost} 💳 ${t('ဖွင့်မည်')}`,    });
    if (!ok) return;
    setUnlocking(lead.id);
    try {
      const r = await api.post(`/api/agent/leads/${lead.id}/unlock`);
      if (typeof r.credit_balance === 'number') setCredits(r.credit_balance);
      toast(t('Lead ဖွင့်ပြီးပါပြီ — ဆက်သွယ်ရန် အချက်အလက် ပေါ်လာပါပြီ'));
      load(true);
    } catch (e) {
      // 402 — credit မလုံလောက် — top-up အကြောင်း ပြသည်
      toast(e.message, 'error');
    } finally { setUnlocking(0); }
  };

  if (loading && !items.length) return <PageSkeleton variant="table" />;

  return (
    <div>
      <div className="row-between mb-4">
        <h2>
          {leadsMode ? <IconMagnet /> : <IconMail />} {t('မေးမြန်းချက်များ')}
          <span className="muted text-sm"> ({items.filter((i) => i.status === 'new').length} {t('အသစ်')})</span>
        </h2>
        {/* 💳 Free agent — ကိုယ့်စာရင်းပေါ်က lead များကို credit ဖြင့် ဖွင့်နိုင်သည့် tab */}
        <div className="row" style={{ gap: 8 }}>
          {leadsMode && (
            <span className="badge" style={{ background: 'var(--success-50)', color: 'var(--success-readable)', fontSize: 13, padding: '4px 10px' }}>
              <IconCard /> {t('Credit လက်ကျန်')}: <b>{credits}</b>
            </span>
          )}
          <button
            type="button"
            className={`btn btn-sm ${leadsMode ? 'btn-primary' : 'btn-outline'}`}
            onClick={() => setLeadsMode((m) => !m)}
            title={t('Free agent များ — credit ဖြင့် ဆက်သွယ်ရန် အချက်အလက် ဖွင့်ရန်')}
          >
            <IconMagnet /> {t('Leads (unlock)')}
          </button>
        </div>
      </div>

      {leadsMode && items.length > 0 && (
        <div className="hint mb-3">
          <IconCard /> {t('ကိုယ့်စာရင်းများပေါ်က မေးမြန်းချက်များ — unlock လုပ်မှ ဖုန်း/အီးမေးလ် ပြမည်')} · {t('ဖွင့်ရန် ကုန်ကျ')}: <b>{cost}</b> <IconCard /> · {t('unlock ပြီးသား lead ကို ပြန်ဖွင့်လျှင် အခမဲ့')}
        </div>
      )}

      {error && items.length === 0 ? (
        <div className="chart-card"><ErrorState compact message={error} onRetry={() => load(leadsMode)} retryLabel={t('ပြန်ကြိုးစားရန်')} /></div>
      ) : items.length === 0 ? (
        <div className="chart-card"><EmptyState compact icon={leadsMode ? <IconMagnet /> : <IconInbox />} title={t('မေးမြန်းချက် မရှိသေးပါ')} hint={t('website ပေါ်မှ သင့်စာရင်းအတွက် မေးမြန်းလာသည့်အခါ ဤနေရာတွင် ပေါ်ပါမည်')} /></div>
      ) : (
        <div className="chart-card">
          {items.map((i) => (
            <div key={i.id} className="row-between" style={{ padding: '12px 14px', borderBottom: '1px solid var(--border)', gap: 12, alignItems: 'flex-start' }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  <span className="badge badge-new">{STATUS_LABELS[i.status] || i.status}</span>
                  <b>{i.name}</b>
                  {leadsMode ? (
                    // 💳 Unlock — masked contact · unlock ပြီးလျှင် အပြည့်အစုံ ပြ
                    i.unlocked ? (
                      <span className="text-sm">{i.phone}{i.email ? ` · ${i.email}` : ''} <span className="badge" style={{ background: 'var(--success-50)', color: 'var(--success-readable)' }}><IconCheck /> {t('ဖွင့်ပြီး')}</span></span>
                    ) : (
                      <span className="text-sm muted" style={{ letterSpacing: 1 }}>{i.phone || '—'}{i.email ? ` · ${i.email}` : ''}</span>
                    )
                  ) : (
                    <span className="muted text-sm">{i.phone}{i.email ? ` · ${i.email}` : ''}</span>
                  )}
                  <span className="muted text-xs">{timeAgoShort(i.created_at)}</span>
                </div>
                <div className="muted text-sm mt-1"><IconHome /> <Link to={`/portal/properties/${i.property_id}/edit`}>{(i.property && (i.property.title || i.property.code)) || i.title || i.code}</Link>{i.property?.township || i.township ? ` — ${i.property?.township || i.township}` : ''}</div>
                {i.message && <div className="mt-1" style={{ fontSize: 13.5, whiteSpace: 'pre-wrap' }}>{i.message}</div>}
              </div>
              {leadsMode ? (
                i.unlocked ? (
                  <a className="btn btn-sm btn-outline" href={`tel:${i.phone}`}><IconPhone /> {t('ဆက်သွယ်မည်')}</a>
                ) : (
                  <button className="btn btn-sm btn-primary" onClick={() => unlock(i)} disabled={unlocking === i.id}>
                    <IconUnlock /> {t('ဖွင့်ရန်')} ({i.unlock_cost ?? cost} <IconCard />)
                  </button>
                )
              ) : (
                <select className="input" style={{ width: 150 }} value={i.status} onChange={(e) => setStatus(i, e.target.value)} aria-label={`${t('အခြေအနေ')} — ${i.name || ''}`}>
                  <option value="new">{t('အသစ်')}</option>
                  <option value="contacted">{t('ဆက်သွယ်ပြီး')}</option>
                  <option value="closed">{t('ပိတ်ပြီး')}</option>
                </select>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
