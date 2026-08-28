import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../api.js';
import { useToast } from '../../components/Toast.jsx';
import Skeleton from '../../components/Skeleton.jsx';
import AgentAvatar from '../../components/AgentAvatar.jsx';
import AgentTabs from '../../components/AgentTabs.jsx';
import { useLang } from '../../context/LangContext.jsx';
import { IconSearch, IconPhone, IconHome, IconChart, IconGlobe, IconMail } from '../../components/Icons.jsx';

// အကျိုးဆောင်များ (Agent) စာမျက်နှာ — တစ်ဦးချင်းစီ၏ အိမ်ခြံမြေ/ရောင်းငှား/ကြော်ငြာ အရေအတွက် စုပြ
// (အသေးစိတ်ကို /app/agents/:id တွင် ကြည့်နိုင်သည်)
export default function Agents() {
  const { t } = useLang();
  const { toast } = useToast();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [showEmail, setShowEmail] = useState(false);
  const [emailTo, setEmailTo] = useState('');
  const [sending, setSending] = useState(false);
  const sendEmail = async () => {
    if (!emailTo.trim()) { toast(t('Email လိပ်စာ ထည့်ပါ'), 'warning'); return; }
    setSending(true);
    try {
      const res = await api.post('/api/agents/email', { recipient: emailTo.trim() });
      toast(res.message || t('Email ပို့ပြီးပါပြီ'));
      setEmailTo('');
      setShowEmail(false);
    } catch (e) { toast(e.message, 'error'); }
    finally { setSending(false); }
  };

  useEffect(() => {
    api.get('/api/agents').then((r) => setItems(r.items || [])).catch(() => {}).finally(() => setLoading(false));
  }, []);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return items;
    return items.filter((a) => (a.name || '').toLowerCase().includes(s) || (a.phone || '').includes(s));
  }, [items, q]);

  return (
    <div>
      <AgentTabs />
      <div className="row-between mb-4">
        <div>
          <h1 style={{ marginBottom: 2 }}>{t('အကျိုးဆောင်များ')}</h1>
          <div className="muted text-sm">{t('စုစုပေါင်း')} {items.length} {t('ဦး')} — {t('သူတို့ရဲ့ အိမ်ခြံမြေစာရင်းများ၊ ရောင်း/ငှားမှတ်တမ်းများနှင့် ကြော်ငြာမှတ်တမ်းများကို စုကြည့်ရန် ကတ်ကို နှိပ်ပါ')}</div>
        </div>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <div className="search-box" style={{ width: 260, maxWidth: '100%', flex: '0 1 auto' }}>
            <IconSearch />
            <input className="input" placeholder={t('အမည် / ဖုန်း ရှာရန်…')} value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <button className="btn btn-outline" onClick={() => setShowEmail((v) => !v)} title={t('အကျိုးဆောင် စာရင်း PDF ကို email သို့ ပို့ရန်')}>
            <IconMail /> {t('Email ပို့ရန်')}
          </button>
        </div>
      </div>

      {showEmail && (
        <div className="filter-bar mb-4" style={{ border: '1px dashed var(--brand)', background: 'color-mix(in srgb, var(--brand) 4%, white)' }}>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <IconMail />
            <input className="input" style={{ maxWidth: 340 }} type="email" placeholder="recipient@example.com" value={emailTo}
              onChange={(e) => setEmailTo(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && sendEmail()} />
            <button className="btn btn-brand" disabled={sending} onClick={sendEmail}>
              {sending ? t('ပို့နေသည်…') : '📧 ' + t('အကျိုးဆောင် စာရင်း PDF ပို့မည်')}
            </button>
          </div>
        </div>
      )}

      {loading ? (
        <div className="grid grid-auto"><Skeleton h={150} r={14} /><Skeleton h={150} r={14} /><Skeleton h={150} r={14} /></div>
      ) : (
        <div className="grid grid-auto">
          {filtered.map((a) => (
            <Link key={a.id} to={`/app/agents/${a.id}`} className="card card-pad agent-card" style={{ textDecoration: 'none', color: 'var(--text)', display: 'block', transition: 'transform .15s ease, box-shadow .15s ease' }}>
              <div className="row" style={{ gap: 12 }}>
                <AgentAvatar name={a.name} src={a.avatar} />
                <div className="flex-1" style={{ minWidth: 0 }}>
                  <div className="row-between">
                    <div className="bold" style={{ fontSize: 15 }}>{a.name}</div>
                    <span className={`badge ${a.active ? 'badge-active' : 'badge-inactive'}`}>{a.active ? t('ဖွင့်ထား') : t('ပိတ်ထား')}</span>
                  </div>
                  <div className="text-sm muted row" style={{ gap: 6, marginTop: 2 }}>
                    <IconPhone /> <span>{a.phone || '—'}</span>
                  </div>
                </div>
              </div>
              {a.note && <p className="text-sm muted mt-2 ellipsis" style={{ marginTop: 10 }}>{a.note}</p>}
              <div className="agent-stats row" style={{ gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
                <span className="agent-stat"><IconHome /> {t('အိမ်ခြံမြေ')} {a.property_count || 0}</span>
                <span className="agent-stat"><IconChart /> {t('ရောင်း/ငှား')} {a.transaction_count || 0}</span>
                <span className="agent-stat"><IconGlobe /> {t('ကြော်ငြာ')} {a.ad_count || 0}</span>
              </div>
            </Link>
          ))}
        </div>
      )}
      {!loading && !filtered.length && <div className="empty">{t('အကျိုးဆောင် ရှာမတွေ့ပါ')}</div>}
    </div>
  );
}
