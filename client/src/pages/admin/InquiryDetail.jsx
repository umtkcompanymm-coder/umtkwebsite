import { useEffect, useState } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { api, fmtDateTime } from '../../api.js';
import { useLang } from '../../context/LangContext.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { useToast } from '../../components/Toast.jsx';
import { useConfirm } from '../../components/ConfirmDialog.jsx';
import { PageSkeleton } from '../../components/Skeleton.jsx';
import { IconMail, IconTrash, IconPhone, IconAt, IconDoc, IconUser, IconArrowLeft } from '../../components/Icons.jsx';
import SearchableSelect from '../../components/SearchableSelect.jsx';

// Website မှ လာသော မေးမြန်းချက် တစ်ခုချင်းစီ၏ အသေးစိတ် — NotificationsBell (🔔) မှ နှိပ်လျှင် /app/inquiries/:id သို့ ရောက်သည်
export default function InquiryDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { t } = useLang();
  const { user } = useAuth();
  const { toast } = useToast();
  const confirm = useConfirm();
  const [data, setData] = useState(null);
  // 📩 Company reply — ဖြေကြားချက် form + reply history
  const [replies, setReplies] = useState([]);
  const [replyMsg, setReplyMsg] = useState('');
  const [viaEmail, setViaEmail] = useState(true);
  const [viaSms, setViaSms] = useState(false);
  const [sending, setSending] = useState(false);
  // 👤 တာဝန်ခံ (assign) — active user စာရင်း + ခွဲဝေခြင်း
  const [assignees, setAssignees] = useState([]);
  useEffect(() => { api.get('/api/admin/inquiries/assignees').then((r) => setAssignees(r.items || [])).catch(() => {}); }, []);

  const assignTo = async (v) => {
    try {
      await api.patch(`/api/admin/inquiries/${id}/assign`, { assigned_to: v || null });
      toast(t('တာဝန်ခံ ပြောင်းပြီးပါပြီ'));
      load();
    } catch (e) { toast(e.message, 'error'); }
  };

  // ✅ လက်ခံပြီး — ခွဲဝေခံရသူ ကိုယ်တိုင် အတည်ပြုခြင်း (server ကလည်း တာဝန်ခံကိုယ်တိုင်သာ ခွင့်ပြုသည်)
  const acceptInquiry = async () => {
    try {
      await api.post(`/api/admin/inquiries/${id}/accept`, {});
      toast(`✅ ${t('လက်ခံပြီးပါပြီ')}`);
      load();
    } catch (e) { toast(e.message, 'error'); }
  };

  const load = async () => {
    try {
      const res = await api.get(`/api/admin/inquiries/${id}`);
      setData(res.inquiry);
      api.get(`/api/admin/inquiries/${id}/replies`).then((r) => setReplies(r.items || [])).catch(() => setReplies([]));
    } catch (e) {
      // မတွေ့ပါက (ဥပမာ ဖျက်ထားပြီးသား) skeleton မှာ မရစ်ဘဲ စာရင်းသို့ ပြန်သွား
      toast(e.message || t('မတွေ့ပါ'), 'error');
      navigate('/app/inquiries', { replace: true });
    }
  };
  useEffect(() => { load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const sendReply = async () => {
    if (!replyMsg.trim()) { toast(t('ဖြေကြားချက် ထည့်ပါ'), 'error'); return; }
    if (!viaEmail && !viaSms) { toast(t('Email (သို့) SMS — အနည်းဆုံး တစ်ခု ရွေးပါ'), 'error'); return; }
    setSending(true);
    try {
      const r = await api.post(`/api/admin/inquiries/${id}/reply`, { message: replyMsg.trim(), via_email: viaEmail, via_sms: viaSms });
      const parts = [];
      if (r.email_ok === true) parts.push('✉️ OK');
      if (r.email_ok === false) parts.push(`✉️ ${r.email_error || 'error'}`);
      if (r.sms_ok === true) parts.push('📱 OK');
      if (r.sms_ok === false) parts.push(`📱 ${r.sms_error || 'error'}`);
      toast(`${t('ဖြေကြားပြီးပါပြီ')} — ${parts.join(' · ')}${r.status_set ? ` · ${t('status → ဆက်သွယ်ပြီး')}` : ''}`);
      setReplyMsg('');
      load();
      window.dispatchEvent(new Event('inquiries-changed'));
    } catch (e) { toast(e.message, 'error'); }
    finally { setSending(false); }
  };

  const setStatus = async (s) => {
    try {
      await api.patch(`/api/admin/inquiries/${id}`, { status: s });
      toast(t('ပြောင်းပြီးပါပြီ'));
      load();
      window.dispatchEvent(new Event('inquiries-changed'));
    } catch (e) { toast(e.message, 'error'); }
  };

  const del = async () => {
    if (!(await confirm({ title: t('မေးမြန်းချက် ဖျက်မည်'), message: t('ဤ မေးမြန်းချက်ကို ဖျက်မှာ သေချာပါသလား?'), danger: true, okText: t('ဖျက်မည်') }))) return;
    try {
      await api.del(`/api/admin/inquiries/${id}`);
      toast(t('ဖျက်ပြီးပါပြီ'));
      window.dispatchEvent(new Event('inquiries-changed'));
      navigate('/app/inquiries');
    } catch (e) { toast(e.message, 'error'); }
  };

  if (!data) return <PageSkeleton variant="detail" />;

  const i = data;
  const propLink = i.property_id ? `/app/properties/${i.property_id}` : null;

  return (
    <div>
      <div className="row-between mb-4">
        <Link to="/app/inquiries" className="btn btn-outline btn-sm"><IconArrowLeft /> {t('မေးမြန်းချက်များ စာရင်းသို့')}</Link>
        <div className="row" style={{ gap: 8 }}>
          <span className={`badge ${i.status === 'new' ? 'badge-new' : i.status === 'contacted' ? 'badge-contacted' : 'badge-closed'}`}>
            {i.status === 'new' ? t('🆕 အသစ်') : i.status === 'contacted' ? t('📞 ဆက်သွယ်ပြီး') : t('✅ ပိတ်ပြီး')}
          </span>
          {i.routed_to === 'agent'
            ? <span className="badge" style={{ background: 'rgba(22,163,74,0.85)', color: '#fff' }} title={t('⭐ Paid agent စာရင်းမှ — Agent inbox ထံ တိုက်ရိုက် ရောက်သည်')}>🏪 {t('Agent')}{i.owner_name ? ` — ${i.owner_name}` : ''}</span>
            : <span className="badge" style={{ background: 'rgba(100,116,139,0.85)', color: '#fff' }} title={t('Free agent စာရင်းမှ — Company က စီမံရန်')}>🏢 {t('Company မှတဆင့် စီမံ')}</span>}
          <button className="btn btn-danger-outline btn-sm" onClick={del}><IconTrash /> {t('ဖျက်ရန်')}</button>
        </div>
      </div>

      <div className="detail-hero mb-4">
        <div className="row-between" style={{ position: 'relative', zIndex: 1 }}>
          <div>
            <div className="row" style={{ gap: 8, marginBottom: 6 }}>
              <span className="badge" style={{ background: 'rgba(255,255,255,0.18)', color: '#fff' }}><IconMail /> #{i.id}</span>
              {propLink && <Link to={propLink} className="badge" style={{ background: 'rgba(255,255,255,0.18)', color: '#fff', textDecoration: 'underline' }}>{i.property_code || t('အိမ်ခြံမြေ')}</Link>}
            </div>
            <h2>{i.name || t('အမည်မသိ')}</h2>
            <div className="sub">{fmtDateTime(i.created_at)}</div>
          </div>
          <div className="text-right" style={{ zIndex: 1 }}>
            <div className="row" style={{ gap: 8, justifyContent: 'flex-end' }}>
              {i.phone && <a className="btn btn-outline btn-sm" href={`tel:${i.phone}`}><IconPhone /> {i.phone}</a>}
              {i.email && <a className="btn btn-outline btn-sm" href={`mailto:${i.email}`}><IconAt /> {i.email}</a>}
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-stack" style={{ gridTemplateColumns: '1.6fr 1fr', alignItems: 'start' }}>
        <div className="col" style={{ gap: 16 }}>
          <div className="card card-pad">
            <div className="card-title"><IconDoc /> {t('မက်ဆေ့ချ်')}</div>
            <p style={{ whiteSpace: 'pre-wrap', lineHeight: 1.7 }}>{i.message || t('မက်ဆေ့ချ် မပါပါ')}</p>
          </div>

          {/* 📩 Company reply — company-routed inquiry တွင်သာ ဖြေကြားနိုင် (agent-routed ကို agent inbox မှ စီမံ) */}
          {i.routed_to !== 'agent' ? (
            <div className="card card-pad">
              <div className="card-title">💬 {t('ဖြေကြားမည်')} <span className="text-xs muted" style={{ fontWeight: 400 }}>— {t('ဖောက်သည်ထံ တိုက်ရိုက် ပို့မည် (email/SMS)')}</span></div>
              <textarea className="input" rows={4} style={{ resize: 'vertical', marginBottom: 10 }}
                placeholder={t('ဖြေကြားချက် ရေးပါ…')}
                value={replyMsg} onChange={(e) => setReplyMsg(e.target.value)} />
              <div className="row" style={{ gap: 14, flexWrap: 'wrap', marginBottom: 10 }}>
                <label className="row" style={{ gap: 6, alignItems: 'center', cursor: i.email ? 'pointer' : 'not-allowed', opacity: i.email ? 1 : 0.5 }}
                  title={i.email ? '' : t('ဤမေးမြန်းချက်တွင် email မပါပါ')}>
                  <input type="checkbox" disabled={!i.email} checked={viaEmail && !!i.email} onChange={(e) => setViaEmail(e.target.checked)} />
                  <span className="text-sm">✉️ Email{i.email ? '' : ' —'}</span>
                </label>
                <label className="row" style={{ gap: 6, alignItems: 'center', cursor: i.phone ? 'pointer' : 'not-allowed', opacity: i.phone ? 1 : 0.5 }}
                  title={i.phone ? '' : t('ဤမေးမြန်းချက်တွင် ဖုန်းနံပါတ် မပါပါ')}>
                  <input type="checkbox" disabled={!i.phone} checked={viaSms && !!i.phone} onChange={(e) => setViaSms(e.target.checked)} />
                  <span className="text-sm">📱 SMS{i.phone ? '' : ' —'}</span>
                </label>
              </div>
              <button className="btn btn-primary" disabled={sending || !replyMsg.trim() || (!viaEmail && !viaSms)} onClick={sendReply}>
                {sending ? t('ပို့နေသည်…') : `📤 ${t('ဖြေကြားချက် ပို့မည်')}`}
              </button>
              <div className="hint" style={{ marginTop: 8 }}>{t('ပို့ပြီးလျှင် အခြေအနေကို 📞 ဆက်သွယ်ပြီး (contacted) အလိုအလျောက် ပြောင်းသည် — မှတ်တမ်း အောက်တွင် ကျန်ရစ်သည်')}</div>
              {replies.length > 0 && (
                <div className="col" style={{ gap: 8, marginTop: 14 }}>
                  <div className="text-sm bold">📜 {t('ဖြေကြားမှု မှတ်တမ်း')} ({replies.length})</div>
                  {replies.map((r) => (
                    <div key={r.id} style={{ border: '1px solid var(--border)', borderRadius: 8, padding: '8px 12px', background: 'var(--surface-2, #f8fafc)' }}>
                      <div className="row-between" style={{ marginBottom: 4 }}>
                        <span className="text-xs muted">{fmtDateTime(r.created_at)} · @{r.replied_by_name || '—'}</span>
                        <span className="text-xs">
                          {r.via_email && <span style={{ color: r.email_ok ? '#166534' : '#b91c1c' }}>✉️{r.email_ok === false ? '✗' : ''} </span>}
                          {r.via_sms && <span style={{ color: r.sms_ok ? '#166534' : '#b91c1c' }}>📱{r.sms_ok === false ? '✗' : ''}</span>}
                        </span>
                      </div>
                      <div className="text-sm" style={{ whiteSpace: 'pre-wrap', lineHeight: 1.6 }}>{r.message}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="card card-pad">
              <div className="text-sm muted">🏪 {t('ဤမေးမြန်းချက်သည် Agent inbox ထံ ရောက်နေပြီးဖြစ်သည် — Agent မှ တိုက်ရိုက် ဖြေကြားမည်')}</div>
            </div>
          )}
        </div>

        <div className="col" style={{ gap: 16 }}>
          <div className="card card-pad">
            <div className="card-title">{t('ဆက်သွယ်ရန် အချက်အလက်')}</div>
            <div className="col">
              <div className="row-between"><span className="text-2"><IconUser /> {t('အမည်')}</span><span className="bold">{i.name || '—'}</span></div>
              <div className="row-between"><span className="text-2"><IconPhone /> {t('ဖုန်း')}</span><span className="bold">{i.phone || '—'}</span></div>
              <div className="row-between"><span className="text-2"><IconAt /> {t('အီးမေးလ်')}</span><span className="bold">{i.email || '—'}</span></div>
              <div className="row-between"><span className="text-2">🚦 {t('လမ်းကြောင်း')}</span>
                <span className="bold">{i.routed_to === 'agent'
                  ? `🏪 ${t('Agent ထံ တိုက်ရိုက်')}${i.owner_name ? ` — ${i.owner_name}` : ''}`
                  : `🏢 ${t('Company မှတဆင့်')} — ${t('Company က ဖြေကြားရန်')}`}</span>
              </div>
              <div className="row-between"><span className="text-2">{t('ရောက်ရှိချိန်')}</span><span>{fmtDateTime(i.created_at)}</span></div>
              {i.client_id && (
                <div className="row-between"><span className="text-2">Client CRM</span>
                  <Link className="bold" to={`/app/clients?q=${encodeURIComponent(i.client_name || '')}`} style={{ color: 'var(--brand-600)' }}>{i.client_name || t('ချိတ်ထားသည်')}</Link>
                </div>
              )}
            </div>
          </div>

          <div className="card card-pad">
            <div className="card-title">{t('အိမ်ခြံမြေ')}</div>
            {propLink ? (
              <Link to={propLink} className="row" style={{ gap: 8, alignItems: 'center', textDecoration: 'none', color: 'inherit' }}>
                <span className="badge badge-available" style={{ background: 'var(--brand)', color: '#fff' }}>{i.property_code || '—'}</span>
                <span className="bold text-sm" style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{i.property_title || t('အိမ်ခြံမြေ အသေးစိတ်')}</span>
              </Link>
            ) : (
              <div className="text-sm muted">{t('(ယေဘုယျ မေးမြန်းချက် — အိမ်ခြံမြေနှင့် မချိတ်ဆက်ထားပါ)')}</div>
            )}
          </div>

          <div className="card card-pad">
            <div className="card-title">👤 {t('တာဝန်ခံ')}</div>
            <SearchableSelect
              options={[
                ...(i.assigned_to ? [{ value: String(i.assigned_to), label: `👤 ${i.assigned_name || '#' + i.assigned_to}` }] : []),
                ...assignees.filter((u) => u.id !== i.assigned_to).map((u) => ({ value: String(u.id), label: u.full_name || u.username })),
              ]}
              value={i.assigned_to ? String(i.assigned_to) : ''}
              onChange={assignTo}
              placeholder={t('— မခွဲရသေး —')}
              emptyLabel={t('— မခွဲရသေး —')}
              style={{ width: '100%' }}
            />
            {i.assigned_to ? (
              <>
                <div className="text-xs muted" style={{ marginTop: 6 }}>
                  {t('တာဝန်ယူသူ')}: <span className="bold">{i.assigned_name || `#${i.assigned_to}`}</span>{i.assigned_email ? ` · ${i.assigned_email}` : ''}
                </div>
                {/* 🧑‍💼 ခွဲပေးလိုက်သူ + ✅/⏳ လက်ခံ အခြေအနေ (028) */}
                <div className="row" style={{ gap: 6, flexWrap: 'wrap', alignItems: 'center', marginTop: 6 }}>
                  {i.assigned_by_name && (
                    <span className="text-xs muted">{t('ခွဲပေးသူ')}: <span className="bold">{i.assigned_by_name}</span></span>
                  )}
                  {i.accepted_at
                    ? <span className="badge" style={{ background: 'rgba(22,163,74,0.15)', color: '#16a34a' }}>✅ {t('လက်ခံပြီး')} · {fmtDateTime(i.accepted_at)}</span>
                    : <span className="badge badge-pending">⏳ {t('မလက်ခံရသေး')}</span>}
                </div>
                {/* ✅ တာဝန်ခံ ကိုယ်တိုင်ဖြစ်မှသာ (သို့) မလက်ခံရသေးမှသာ — အတည်ပြုခလုတ် ပြသည် */}
                {i.accepted_at == null && Number(i.assigned_to) === Number(user?.id) && (
                  <button className="btn btn-primary" style={{ marginTop: 8 }} onClick={acceptInquiry}>
                    ✅ {t('လက်ခံပြီး အတည်ပြုမည်')}
                  </button>
                )}
              </>
            ) : (
              <div className="text-xs muted" style={{ marginTop: 6 }}>{t('ဝန်ထမ်း/Admin တစ်ဦးကို ရွေး၍ ဖြေရှင်းရန် လွှဲပြောင်းနိုင်သည်')}</div>
            )}
          </div>

          <div className="card card-pad">
            <div className="card-title">{t('အခြေအနေ ပြောင်းရန်')}</div>
            <div className="status-pills">
              {[{ v: 'new', l: t('အသစ်') }, { v: 'contacted', l: t('ဆက်သွယ်ပြီး') }, { v: 'closed', l: t('ပိတ်ပြီး') }].map(({ v, l }) => (
                <button key={v} className={`status-pill ${i.status === v ? 'active ' + v : ''}`} onClick={() => setStatus(v)}>{l}</button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
