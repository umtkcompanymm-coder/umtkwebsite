import { useCallback, useEffect, useState } from 'react';
import { api } from '../../api.js';
import { useLang } from '../../context/LangContext.jsx';
import { useToast } from '../../components/Toast.jsx';
import { useConfirm } from '../../components/ConfirmDialog.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import UserAvatar from '../../components/UserAvatar.jsx';
import { useColumnResize, ResizeHandle, ResizeCols } from '../../components/TableResize.jsx';
import { IconPlus, IconEdit, IconTrash } from '../../components/Icons.jsx';
import { ROLE_LABELS } from '../../components/Labels.jsx';
import Modal from '../../components/Modal.jsx';
import { PlanModal, ResetModal } from './AdminPanel.jsx';
import TableMoreHint from '../../components/TableMoreHint.jsx';

// 🏢 Company/Agent Portal အကောင့်များ — Admin/Staff (WebOwner) နှင့် သီးခြား
// (portal မှ ကိုယ်တိုင်စာရင်းဖွင့်သော ပြင်ပအကျိုးဆောင်/ကုမ္ပဏီ/အေဂျင်စီ အကောင့်များ —
//  plan (Free/Paid) · စကားဝှက် · ဖွင့်/ပိတ် စီမံခန့်ခွဲနိုင်သည်)
const fmtDateTime = (iso) => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()];
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${dd} ${mon} ${d.getFullYear()}, ${hh}:${mm}`;
};

export default function PortalAccounts() {
  const { t } = useLang();
  const { toast } = useToast();
  const confirm = useConfirm();
  const { user: me } = useAuth();
  const [users, setUsers] = useState([]);
  const [groups, setGroups] = useState([]);
  const { colWidths, startResize } = useColumnResize('umtk:portal-accounts-table');
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState(null);
  const [resetUser, setResetUser] = useState(null);
  const [planUser, setPlanUser] = useState(null);
  // 💳 Lead unlock credit — ထည့်/ဖြုတ် modal (delta)
  const [creditUser, setCreditUser] = useState(null);
  // 💳 Plan များ (Admin-defined) — အကောင့်ဖောင်နှင့် PlanModal တွင် ရွေးရန်
  const [plans, setPlans] = useState([]);
  const [showPlans, setShowPlans] = useState(false);
  // 🔀 Merge — email/ဖုန်း ထပ်နေသော (duplicate) အကောင့်များကို ပေါင်းရန်
  const [mergeUser, setMergeUser] = useState(null);
  // ⏳ သက်တမ်းစစ်ထုတ် — '' = အားလုံး · 'soon' = 30 ရက်အတွင်း ကုန်မည့်သူ · 'expired' = ကုန်ပြီးသူ
  const [expiryFilter, setExpiryFilter] = useState('');
  // ⚙️ စနစ်အဆင့် monetization ပုံစံ (free/trial/paid) — 💳 Plan ၏ သက်ရောက်မှုကို ရှင်းပြရန်
  const [mcfg, setMcfg] = useState(null);
  useEffect(() => {
    api.get('/api/settings').then((r) => {
      const s = r.settings || {};
      setMcfg({ mode: s.monetization_mode || 'free', free_until: s.monetization_free_until || '' });
    }).catch(() => setMcfg(null));
  }, []);

  const load = useCallback(async () => {
    try {
      const u = await api.get('/api/admin/users');
      // portal အကောင့်များသာ (role='agent') — Admin/Staff/Company ဖြန့်ကျက် မပါ
      setUsers((u.items || []).filter((x) => x.role === 'agent'));
    }
    catch (e) { toast(e.message, 'error'); }
    api.get('/api/admin/groups').then((g) => setGroups(g.items)).catch(() => setGroups([]));
    api.get('/api/admin/plans').then((p) => setPlans(p.items || [])).catch(() => setPlans([]));
  }, [toast]);
  useEffect(() => { load(); }, [load]);

  // ⏳ Plan သက်တမ်းကုန်ခါနီး — ရက်ရေတွက် (server reminder 30/7/1 နှင့် ကိုက်ညီအောင် 30 ရက်အတွင်း အနီ)
  const daysLeftOf = (u) => {
    if (!u.plan_until || u.plan_key === 'free') return null;
    const d = new Date(u.plan_until);
    if (Number.isNaN(d.getTime())) return null;
    return Math.ceil((d - new Date()) / 86400000);
  };
  const expiringSoon = users.filter((u) => {
    const dl = daysLeftOf(u);
    return dl !== null && dl >= 1 && dl <= 30; // ⏳ 1–30 ရက် ကျန်သူသာ (ကုန်ပြီးသူ မပါ)
  });
  // ⏳ expiry filter အတိုင်း ပြရန် စာရင်း — 'soon' = ကုန်ခါနီး (အနီ badge ပါသူ) · 'expired' = ကုန်ပြီးသူ
  const shownUsers = expiryFilter === 'soon'
    ? expiringSoon
    : expiryFilter === 'expired'
      ? users.filter((u) => daysLeftOf(u) !== null && daysLeftOf(u) <= 0)
      : users;
  const sendReminders = async () => {
    const ok = await confirm({ title: t('သေချာပါသလား?'), message: t('Plan ကုန်ခါနီး အကောင့်များထံ email သတိပေးစာ ချက်ချင်း ပို့မည်လား? (30/7/1 ရက် ကျန်သူများ — နှစ်ခါ မပို့စေရန် duplicate ကာကွယ်ထား)'), okText: t('ပို့မည်') });
    if (!ok) return;
    try {
      const r = await api.post('/api/admin/plan-expiry/run');
      toast(`${t('သတိပေးစာ ပို့ပြီးပါပြီ')} — ${t('ပို့ပြီး')} ${r.sent || 0} · ${t('အကောင့်')} ${r.notified?.length || 0}`);
    } catch (e) { toast(e.message, 'error'); }
  };

  const toggleActive = async (u) => {
    try { await api.put(`/api/admin/users/${u.id}`, { active: !u.active }); toast(u.active ? t('အကောင့် ပိတ်ပြီးပါပြီ') : t('အကောင့် ဖွင့်ပြီးပါပြီ')); load(); }
    catch (e) { toast(e.message, 'error'); }
  };
  const del = async (u) => {
    if (!(await confirm({ title: t('Portal အကောင့် ဖျက်မည်'), message: `"${u.username}" ${t('၏ အကောင့်ကို ဖျက်မည်လား?')}`, danger: true, okText: t('ဖျက်မည်') }))) return;
    try { await api.del(`/api/admin/users/${u.id}`); toast(t('ဖျက်ပြီးပါပြီ')); load(); }
    catch (e) { toast(e.message, 'error'); }
  };

  // 📛 duplicate အကောင့်များ ရှာဖွေ — email / ဖုန်း အတူတူရှိသူများကို group လုပ်သည်
  const dupByEmail = {};
  const dupByPhone = {};
  for (const u of users) {
    const ek = (u.email || '').trim().toLowerCase();
    if (ek) (dupByEmail[ek] = dupByEmail[ek] || []).push(u);
    const pk = (u.phone || '').trim();
    if (pk) (dupByPhone[pk] = dupByPhone[pk] || []).push(u);
  }
  const dupGroups = [...Object.values(dupByEmail), ...Object.values(dupByPhone)].filter((g) => g.length > 1);
  const dupIds = new Set(dupGroups.flat().map((u) => u.id));
  const dupCount = dupGroups.reduce((n, g) => n + g.length, 0);

  return (
    <>
      <div className="row-between mb-4">
        <div>
          <div className="muted text-sm">{t('Company/Agent Portal အကောင့်များ — portal (စာရင်းတင်ရန်) တွင် ကိုယ်တိုင် စာရင်းဖွင့်ထားသော ပြင်ပ အကျိုးဆောင်/ကုမ္ပဏီ/အေဂျင်စီ အကောင့်များ — WebOwner ၏ Admin/Staff အကောင့်များနှင့် သီးခြားဖြစ်သည်')}</div>
          <div className="text-xs muted" style={{ marginTop: 4 }}>{t('Free → Company မှတဆင့်သာ ဆက်သွယ် · ⭐ Paid → ဖောက်သည်က တိုက်ရိုက် ဆက်သွယ်နိုင်')}</div>
        </div>
        <div className="row" style={{ gap: 8 }}>
          <select className="select" style={{ maxWidth: 210 }} value={expiryFilter} onChange={(e) => setExpiryFilter(e.target.value)} aria-label={t('သက်တမ်းစစ်ထုတ်')}>
            <option value="">{t('သက်တမ်း အားလုံး')}</option>
            <option value="soon">⏳ {t('သက်တမ်းကုန်ခါနီး')} ({expiringSoon.length})</option>
            <option value="expired">⛔ {t('ကုန်သွားပြီ')}</option>
          </select>
          <button className="btn btn-outline btn-sm" onClick={() => setShowPlans(true)}>💳 {t('Plan များ စီမံရန်')}</button>
          <button className="btn btn-outline btn-sm" style={{ color: '#b45309', borderColor: '#d97706' }} onClick={sendReminders} title={t('30/7/1 ရက် ကျန်သူများထံ email ချက်ချင်း ပို့မည်')}>📧 {t('အခု သတိပေးစာ ပို့မည်')}</button>
          <button className="btn btn-primary btn-sm" onClick={() => { setEditing(null); setShowForm(true); }}><IconPlus />{t('Portal အကောင့် အသစ်')}</button>
        </div>
      </div>
      {expiringSoon.length > 0 && (
        <div className="hint" style={{ marginBottom: 10, padding: '8px 12px', border: '1px solid #fecaca', borderRadius: 8, background: '#fef2f2', color: '#b91c1c' }}>
          ⏳ {t('Plan သက်တမ်း ကုန်ခါနီး')} {expiringSoon.length} {t('ခု — အောက်ပါ အကောင့်များတွင် အနီ badge ဖြင့် ပြထားသည် · 📧 “အခု သတိပေးစာ ပို့မည်” နှိပ်၍ email ချက်ချင်း ပို့နိုင်သည်')}
        </div>
      )}
      {dupCount > 0 && (
        <div className="hint" style={{ marginBottom: 10, padding: '8px 12px', border: '1px solid #fecaca', borderRadius: 8, background: '#fef2f2', color: '#b91c1c' }}>
          ⚠️ {t('email/ဖုန်း ထပ်နေသော အကောင့်')} {dupCount} {t('ခု ရှိသည်')} — {t('အတူတူ အကောင့်များကို 🔀 Merge လုပ်ရန် (ဒေတာ ရွှေ့ပြီး ဖျက်မည်)')}
        </div>
      )}
      {mcfg && (
        <div className="hint" style={{ marginBottom: 10 }}>
          ⚙️ {t('စနစ် ငွေကောက်ခံမှုပုံစံ')}:{' '}
          <b>{mcfg.mode === 'paid' ? t('လစဉ်ကြေးစနစ် (Paid)') : mcfg.mode === 'trial'
            ? `${t('အခမဲ့ကာလ')}${mcfg.free_until ? ` — ${String(mcfg.free_until).slice(0, 10)} အထိ` : ''}`
            : t('လုံးဝ အခမဲ့')}</b>
          {' — '}{mcfg.mode === 'paid'
            ? t('💳 Plan ရှိသူသာ Paid — ဤစာရင်းမှ အကောင့်တစ်ခုချင်းစီကို 💳 Plan ခလုတ်ဖြင့် သတ်မှတ်ပါ')
            : t('🆓 Plan မချိတ်ရသေးသော (free) အကောင့်များသာ အခမဲ့ (unlimited) — ⚡ Paid/စိတ်ကြိုက် Plan ချိတ်ထားသူများတွင် ချက်ချင်း သက်ရောက်သည်')}
        </div>
      )}
      <div className="table-wrap">
        <div className="table-scroll">
          <table className="data-table">
            <ResizeCols n={7} colWidths={colWidths} />
            <thead><tr>
              <th style={{ minWidth: colWidths[0] }}>User<ResizeHandle idx={0} onResize={startResize} /></th>
              <th style={{ minWidth: colWidths[1] }}>{t('Plan')}<ResizeHandle idx={1} onResize={startResize} /></th>
              <th style={{ minWidth: colWidths[2] }}>{t('အီးမေးလ် / ဖုန်း')}<ResizeHandle idx={2} onResize={startResize} /></th>
              <th style={{ minWidth: colWidths[3] }}>{t('နောက်ဆုံးဝင်ရောက်')}<ResizeHandle idx={3} onResize={startResize} /></th>
              <th style={{ minWidth: colWidths[4] }}>{t('အခြေအနေ')}<ResizeHandle idx={4} onResize={startResize} /></th>
              <th style={{ minWidth: colWidths[5] }}>{t('လုပ်ဆောင်ချက်')}<ResizeHandle idx={5} onResize={startResize} /></th>
            </tr></thead>
            <tbody>
              {shownUsers.map((u) => (
                <tr key={u.id}>
                  <td>
                    <div className="row" style={{ gap: 10 }}>
                      <UserAvatar src={u.avatar} name={u.full_name || u.username} size={32} iconSize={15} />
                      <div className="col" style={{ gap: 1 }}>
                        <div className="row" style={{ gap: 6, alignItems: 'center' }}>
                          <span className="bold">{u.full_name || u.username}</span>
                          {dupIds.has(u.id) && <span className="badge" style={{ background: '#fef2f2', color: '#b91c1c' }}>⚠️ {t('ထပ်')}</span>}
                        </div>
                        <span className="text-xs muted mono">@{u.username}</span>
                      </div>
                    </div>
                  </td>
                  <td>
                    <div className="col" style={{ gap: 3, alignItems: 'flex-start' }}>
                      <span className={`badge badge-${u.role}`}>{ROLE_LABELS[u.role] || u.role}</span>
                      {u.plan_label
                        ? <span className="badge" style={u.plan_key === 'free' ? { background: 'var(--surface-2)', color: 'var(--text-2)' } : { background: '#fef3c7', color: '#92400e' }}>{u.plan_label}{u.plan_until ? ` · ${String(u.plan_until).slice(0, 10)}` : ''}</span>
                        : (u.plan_tier === 'paid' && (!u.plan_until || new Date(u.plan_until) > new Date()))
                          ? <span className="badge" style={{ background: '#fef3c7', color: '#92400e' }}>⭐ Paid{u.plan_until ? ` · ${String(u.plan_until).slice(0, 10)}` : ''}</span>
                          : <span className="badge" style={{ background: 'var(--surface-2)', color: 'var(--text-2)' }}>Free</span>}
                      {daysLeftOf(u) !== null && (() => {
                        const dl = daysLeftOf(u);
                        if (dl > 30) return null;
                        return dl <= 0
                          ? <span className="badge" style={{ background: '#fecaca', color: '#991b1b' }}>⛔ {t('သက်တမ်းကုန်')}</span>
                          : <span className="badge" style={{ background: '#fee2e2', color: '#b91c1c' }} title={`${String(u.plan_until).slice(0, 10)}`}>⏳ {dl} {t('ရက် ကျန်')}</span>;
                      })()}
                      {/* 💳 Lead unlock credit — Free agent များ lead ဖွင့်ရန် (0 ဆိုလျှင် မပြ) */}
                      {Number(u.credit_balance) > 0 && (
                        <span className="badge" style={{ background: '#ecfdf5', color: '#065f46' }}>💳 {Number(u.credit_balance)}</span>
                      )}
                      {/* ✎ per-account override — Plan ကိုယ်တိုင်ကမဟုတ်ဘဲ ဤအကောင့်အတွက်သာ သတ်မှတ်ထားခြင်း */}
                      {(() => {
                        const ov = [];
                        if (Number(u.listing_limit) !== 999999) ov.push(`📋 ${u.listing_limit}`);
                        if (Number(u.featured_limit) !== 999999) ov.push(`⭐ ${u.featured_limit}`);
                        if (u.direct_contact !== null && u.direct_contact !== undefined) ov.push(`📞 ${u.direct_contact ? '✓' : '✗'}`);
                        if (u.plan_price_monthly !== null && u.plan_price_monthly !== undefined && u.plan_price_monthly !== '') ov.push(`💰 ${Number(u.plan_price_monthly)}`);
                        if (!ov.length) return null;
                        return (
                          <span className="badge" style={{ background: '#eef2ff', color: '#4338ca' }} title={ov.join(' · ')}>✎ {ov.join(' · ')}</span>
                        );
                      })()}
                    </div>
                  </td>
                  <td className="text-sm">{u.email || '—'}{u.phone ? ` · ${u.phone}` : ''}</td>
                  <td className="text-sm muted">{u.last_login ? fmtDateTime(u.last_login) : '—'}</td>
                  <td><button className={`badge ${u.active ? 'badge-available' : 'badge-cancelled'}`} style={{ cursor: 'pointer', border: 'none' }}
                    onClick={() => toggleActive(u)} title={t('နှိပ်၍ ဖွင့်/ပိတ်')}>
                    {u.active ? t('ဖွင့်ထား') : t('ပိတ်ထား')}
                  </button></td>
                  <td>
                    <div className="row" style={{ gap: 5 }}>
                      <button className="btn btn-sm btn-outline" onClick={() => setPlanUser(u)}>💳 Plan</button>
                      <button className="btn btn-sm btn-outline" onClick={() => setCreditUser(u)} title={t('Lead unlock credit — ထည့်/ဖြုတ် (Free agent များ lead ဖွင့်ရန် သုံးသည်)')}>🪙 Credit</button>
                      <button className="btn btn-sm btn-outline" onClick={() => setResetUser(u)}>{t('စကားဝှက်ပြန်')}</button>
                      {dupIds.has(u.id) && <button className="btn btn-sm btn-outline" style={{ color: '#b45309' }} onClick={() => setMergeUser(u)} title={t('Merge — ထပ်နေသော အကောင့်များကို ပေါင်းရန်')}>🔀 {t('Merge')}</button>}
                      <button className="icon-btn" aria-label={t('ပြင်ရန်')} title={t('ပြင်ရန်')} onClick={() => { setEditing(u); setShowForm(true); }}><IconEdit /></button>
                      <button className="icon-btn danger" aria-label={t('ဖျက်ရန်')} title={t('ဖျက်ရန်')} onClick={() => del(u)} disabled={me?.id === u.id}><IconTrash /></button>
                    </div>
                  </td>
                </tr>
              ))}
              {!shownUsers.length && (
                <tr><td colSpan={6}><div className="empty" style={{ padding: '28px 0' }}>
                  {users.length
                    ? <>
                        <h3>{expiryFilter === 'soon' ? t('သက်တမ်းကုန်ခါနီး အကောင့် မရှိပါ') : expiryFilter === 'expired' ? t('သက်တမ်းကုန်ပြီး အကောင့် မရှိပါ') : t('Portal အကောင့် မရှိသေးပါ')}</h3>
                        <p className="text-sm muted">{t('သက်တမ်းစစ်ထုတ်မှု ပြောင်းကြည့်ပါ')}</p>
                      </>
                    : <>
                        <h3>{t('Portal အကောင့် မရှိသေးပါ')}</h3>
                        <p className="text-sm muted">{t('Portal မှ ကိုယ်တိုင်စာရင်းဖွင့်သော အကျိုးဆောင်/ကုမ္ပဏီ အကောင့်များ ဤနေရာတွင် ပေါ်လာမည်')}</p>
                      </>}
                </div></td></tr>
              )}
            </tbody>
          </table>
          <TableMoreHint />
        </div>
      </div>
      <div className="hint mt-3">💡 {t('Plan သတ်မှတ်ရန် 💳 ခလုတ်ကို သုံးပါ — Free အကောင့်မှာ ဖောက်သည်က Company မှတဆင့်သာ ဆက်သွယ်နိုင်ပြီး ⭐ Paid မှ စတင်၍ တိုက်ရိုက် ဆက်သွယ်နိုင်သည်')}</div>

      <PortalAccountFormModal open={showForm} onClose={() => setShowForm(false)} editing={editing} plans={plans} onSaved={() => { setShowForm(false); load(); }} />
      <ResetModal user={resetUser} onClose={() => setResetUser(null)} />
      <CreditModal user={creditUser} onClose={() => setCreditUser(null)} onSaved={() => { setCreditUser(null); load(); }} />
      <PlanModal user={planUser} onClose={() => setPlanUser(null)} onSaved={() => { setPlanUser(null); load(); }} />
      <PlansManager open={showPlans} onClose={() => setShowPlans(false)} onChanged={() => { load(); }} />
      {mergeUser && (
        <MergeModal
          user={mergeUser}
          group={dupGroups.find((g) => g.some((x) => x.id === mergeUser.id)) || []}
          onClose={() => setMergeUser(null)}
          onDone={() => { setMergeUser(null); load(); }}
        />
      )}
    </>
  );
}

// 🏢 Portal အကောင့် သီးသန့်ပုံစံ — WebOwner ၏ Staff form (permission editor) မပါ
// Plan (Free/⭐Paid) ပေါ်မူတည်၍ သတ်မှတ်ချက်များသာ — နောက်ပိုင်း upgrade များတွင် လိုအပ်သလို ပြင်ဆင်မည်
function PortalAccountFormModal({ open, onClose, editing, plans, onSaved }) {
  const { t } = useLang();
  const { toast } = useToast();
  // 💳 per-account overrides — 'auto'/'' = Plan အတိုင်း (server sentinel 999999 / NULL)
  const [form, setForm] = useState({ username: '', full_name: '', email: '', phone: '', password: '', plan_id: '', plan_until: '', listing_limit: '', featured_limit: '', direct_contact: 'auto', plan_price_monthly: '', active: true });
  useEffect(() => {
    if (open) setForm(editing
      ? { username: editing.username || '', full_name: editing.full_name || '', email: editing.email || '', phone: editing.phone || '', password: '', plan_id: editing.plan_id ? String(editing.plan_id) : '', plan_until: editing.plan_until ? String(editing.plan_until).slice(0, 10) : '', listing_limit: editing.listing_limit !== undefined && editing.listing_limit !== null && Number(editing.listing_limit) !== 999999 ? String(editing.listing_limit) : '', featured_limit: editing.featured_limit !== undefined && editing.featured_limit !== null && Number(editing.featured_limit) !== 999999 ? String(editing.featured_limit) : '', direct_contact: editing.direct_contact === true ? 'true' : editing.direct_contact === false ? 'false' : 'auto', plan_price_monthly: editing.plan_price_monthly === null || editing.plan_price_monthly === undefined || editing.plan_price_monthly === '' ? '' : String(Number(editing.plan_price_monthly)), active: !!editing.active }
      : { username: '', full_name: '', email: '', phone: '', password: '', plan_id: '', plan_until: '', listing_limit: '', featured_limit: '', direct_contact: 'auto', plan_price_monthly: '', active: true });
  }, [open, editing]);
  // 💎 ရွေးထားသော Plan ၏ default တန်ဖိုးများ (ဗလာထားသော field များမှာ ဤသည်ကို အသုံးပြု)
  const selPlan = (plans || []).find((p) => String(p.id) === String(form.plan_id));
  const planFeat = selPlan?.features || null;
  const limText = (v) => (v === null || v === undefined || v === '' ? t('အကန့်အသတ်မဲ့') : String(v));

  const submit = async () => {
    if (!form.username.trim()) { toast(t('Username ထည့်ပါ'), 'warning'); return; }
    if (!editing && form.password.length < 6) { toast(t('စကားဝှက် အနည်းဆုံး 6 လုံး'), 'warning'); return; }
    try {
      const body = { full_name: form.full_name, email: form.email, phone: form.phone, active: form.active, listing_limit: form.listing_limit === '' ? 999999 : parseInt(form.listing_limit, 10) };
      // 💳 per-account overrides — '' ⇒ Plan အတိုင်း (server သို့ 999999 / null)
      const planBody = {
        ...body,
        plan_id: form.plan_id ? parseInt(form.plan_id, 10) : null,
        plan_until: form.plan_until || null,
        featured_limit: form.featured_limit === '' ? 999999 : parseInt(form.featured_limit, 10),
        direct_contact: form.direct_contact === 'auto' ? null : form.direct_contact === 'true',
        plan_price_monthly: form.plan_price_monthly === '' ? null : Number(form.plan_price_monthly),
      };
      if (editing) {
        await api.put(`/api/admin/users/${editing.id}`, planBody);
      } else {
        await api.post('/api/admin/users', { ...planBody, username: form.username, password: form.password, role: 'agent' });
      }
      toast(editing ? t('ပြင်ဆင်ပြီးပါပြီ') : t('Portal အကောင့် ဖန်တီးပြီးပါပြီ'));
      onSaved();
    } catch (e) { toast(e.message, 'error'); }
  };

  return (
    <Modal open={open} onClose={onClose} title={editing ? `${t('Portal အကောင့် ပြင်ဆင်ရန်')} — ${editing.username}` : t('Portal အကောင့် အသစ်')} size="lg"
      footer={<div className="row"><button className="btn btn-ghost" onClick={onClose}>{t('ပိတ်မည်')}</button><button className="btn btn-primary" onClick={submit}>{t('သိမ်းမည်')}</button></div>}>
      <div className="grid grid-2">
        <div className="field"><label>Username *</label><input className="input" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} disabled={!!editing} /></div>
        <div className="field"><label>{t('အမည်အပြည့်အစုံ')}</label><input className="input" value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} /></div>
        <div className="field"><label>{t('အီးမေးလ်')}</label><input className="input" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></div>
        <div className="field"><label>{t('ဖုန်း')}</label><input className="input" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></div>
        <div className="field"><label>{t('Plan အဆင့်')}</label>
          <select className="select" value={form.plan_id} onChange={(e) => setForm({ ...form, plan_id: e.target.value })}>
            {(plans || []).map((p) => (
              <option key={p.id} value={p.id}>{t(p.label)}{Number(p.price_monthly) > 0 ? ` — ${p.price_monthly}` : ''}{p.is_default ? ` (${t('မူလ')})` : ''}</option>
            ))}
          </select>
          <div className="hint">{t('Plan တစ်ခုချင်းစီ၏ အင်္ဂါရပ်များကို 💳 Plan များ စီမံရန် မှ ပြင်နိုင်သည်')}</div>
        </div>
        <div className="field"><label>{t('သက်တမ်း ဆုံးမည့်ရက် (ဗလာထားလျှင် အကန့်အသတ်မဲ့)')}</label>
          <input className="input" type="date" value={form.plan_until} onChange={(e) => setForm({ ...form, plan_until: e.target.value })} />
        </div>
        <div className="field"><label>{t('စာရင်း Limit (ကိုယ်တိုင် — ဗလာထားလျှင် Plan အတိုင်း)')}</label>
          <input className="input mono" type="number" min="0" value={form.listing_limit} onChange={(e) => setForm({ ...form, listing_limit: e.target.value })} placeholder={t('Plan အတိုင်း')} />
          <div className="hint">{t('Free = အကန့်အသတ်မဲ့ (လက်ရှိ) · ⭐ Paid = အကန့်အသတ်မဲ့ — Admin က Plan မှ Free ၏ စာရင်း ကန့်သတ်ချက်ကို သတ်မှတ်နိုင်သည် · ဂဏန်းထည့်ပါက ထိုအကောင့်အတွက် သီးသန့် သတ်မှတ်သည်')}{planFeat ? ` · ${t('Plan')}: ${limText(planFeat.listing_limit)}` : ''}</div>
        </div>
        {/* 💳 အကောင့်တစ်ခုချင်းစီ စိတ်ကြိုက်စီမံချက် — Plan ကိုယ်တိုင်ကို မဖုံးဘဲ ဤအကောင့်အတွက်သာ သတ်မှတ်နိုင်သည် */}
        <div className="field"><label>{t('⭐ ထိပ်တန်းစာရင်း Limit (ကိုယ်တိုင် — ဗလာထားလျှင် Plan အတိုင်း)')}</label>
          <input className="input mono" type="number" min="0" value={form.featured_limit} onChange={(e) => setForm({ ...form, featured_limit: e.target.value })} placeholder={t('Plan အတိုင်း')} />
          <div className="hint">{t('Free = 0 (လက်ရှိ) · ⭐ Paid = အကန့်အသတ်မဲ့ · Starter အစရှိသည်ဖြင့် Admin က ပြင်နိုင်သည် — ဂဏန်းထည့်ပါက ထိုအကောင့်အတွက်သာ သတ်မှတ်မည်')}{planFeat ? ` · ${t('Plan')}: ${limText(planFeat.featured_limit)}` : ''}</div>
        </div>
        <div className="field"><label>{t('လစဉ်ကြေး (ကိုယ်တိုင် — ဗလာထားလျှင် Plan ဈေး)')}</label>
          <input className="input mono" type="number" min="0" step="1000" value={form.plan_price_monthly} onChange={(e) => setForm({ ...form, plan_price_monthly: e.target.value })} placeholder={t('Plan ဈေး')} />
          <div className="hint">{t('ထိုအကောင့်အတွက် သီးသန့် လစဉ်ကြေး (ကျပ်) — သက်တမ်း/အကြောင်းကြားများတွင် ပေါ်လာမည်')}{selPlan ? ` · ${t('Plan')}: ${Number(selPlan.price_monthly) || 0}` : ''}</div>
        </div>
        <div className="field"><label>{t('ဖောက်သည်က တိုက်ရိုက် ဆက်သွယ်ခွင့် (ကိုယ်တိုင်)')}</label>
          <select className="select" value={form.direct_contact} onChange={(e) => setForm({ ...form, direct_contact: e.target.value })}>
            <option value="auto">{t('Plan အတိုင်း')}</option>
            <option value="true">{t('ရ — ဖုန်း/အီးမေးလ် တိုက်ရိုက် ပေါ်လာမည်')}</option>
            <option value="false">{t('မ — Company မှတဆင့်သာ')}</option>
          </select>
          <div className="hint">{t('Free → Company မှတဆင့်သာ ဆက်သွယ် · ⭐ Paid → တိုက်ရိုက် ဆက်သွယ်နိုင်')}{planFeat ? ` · ${t('Plan')}: ${planFeat.direct_contact ? '✓' : '✗'}` : ''}</div>
        </div>
        <div className="field"><label>{t('စကားဝှက်')} {editing ? t('(ပြောင်းရန် မလိုပါက ချန်ထားပါ)') : '*'}</label><input className="input" type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></div>
      </div>
      <label className="row" style={{ gap: 8, cursor: 'pointer', marginTop: 8 }}>
        <input type="checkbox" className="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} />
        {t('အကောင့် ဖွင့်ထားရန်')}
      </label>
      <div className="hint" style={{ marginTop: 8 }}>💡 {t('Portal အကောင့်၏ သတ်မှတ်ချက်များကို Plan ပေါ်မူတည်၍ သတ်မှတ်သည် — Free → Company မှတဆင့်သာ ဆက်သွယ် · ⭐ Paid → ဖောက်သည်က တိုက်ရိုက် ဆက်သွယ်နိုင်')}</div>
    </Modal>
  );
}

// 💳 Lead unlock credit ထည့်/ဖြုတ် — delta (အပေါင်း = ထည့် · အနှုတ် = ဖြုတ်)
// Free agent များ ဤ credit ဖြင့် ကိုယ့်စာရင်းပေါ်က lead (မေးမြန်းချက်) ဖွင့်နိုင်သည်
function CreditModal({ user, onClose, onSaved }) {
  const { t } = useLang();
  const { toast } = useToast();
  const [delta, setDelta] = useState('10');
  if (!user) return null;
  const submit = async () => {
    const n = parseInt(delta, 10);
    if (!Number.isFinite(n) || n === 0) { toast(t('ဂဏန်း ထည့်ပါ (အနှုတ်လည်း ရ — ဥပမာ -5)'), 'warning'); return; }
    try {
      const r = await api.post(`/api/admin/users/${user.id}/credits`, { delta: n });
      toast(`${t('Credit ချိန်ညှိပြီးပါပြီ')} — ${t('လက်ကျန်')} ${r.credit_balance}`);
      onSaved();
    } catch (e) { toast(e.message, 'error'); }
  };
  return (
    <Modal open onClose={onClose} title={`🪙 ${t('Lead unlock credit')} — ${user.full_name || user.username}`}
      footer={<div className="row"><button className="btn btn-ghost" onClick={onClose}>{t('ပိတ်မည်')}</button><button className="btn btn-primary" onClick={submit}>{t('သိမ်းမည်')}</button></div>}>
      <div className="hint" style={{ marginBottom: 10 }}>💡 {t('Free agent များ ဤ credit ဖြင့် ကိုယ့်စာရင်းပေါ်က မေးမြန်းချက် (lead) ၏ ဆက်သွယ်ရန် အချက်အလက်ကို ဖွင့်ယူသည် · လက်ရှိလက်ကျန်')}: <b>{Number(user.credit_balance) || 0}</b></div>
      <div className="field">
        <label>{t('ထည့်မည့်/ဖြုတ်မည့် အရေအတွက် (delta)')}</label>
        <input className="input mono" type="number" value={delta} onChange={(e) => setDelta(e.target.value)} placeholder="10 / -5" />
        <div className="hint">{t('အပေါင်း = ထည့် · အနှုတ် = ဖြုတ် (0 အောက် မသွားစေရ)')}</div>
      </div>
    </Modal>
  );
}

// 💳 Plan များ စီမံရန် — Admin က coding မလိုဘဲ Plan ဖန်တီး/ပြင်/ဖျက် လုပ်နိုင်သည်
// (features — direct_contact · listing_limit · featured_limit — တစ်ခုချင်းစီကို သတ်မှတ်နိုင်သည်)
const fmtPlanLimit = (v) => (v === Infinity || v === null || v === undefined || v === '' ? '∞' : v);

function PlansManager({ open, onClose, onChanged }) {
  const { t } = useLang();
  const { toast } = useToast();
  const confirm = useConfirm();
  const [plans, setPlans] = useState([]);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState(null);
  // ⚙️ စနစ်အဆင့် monetization ပုံစံ — Plan များ သက်ရောက်နေမနေ ရှင်းပြရန်
  const [mcfg, setMcfg] = useState(null);

  const load = useCallback(async () => {
    try {
      const r = await api.get('/api/admin/plans');
      setPlans(r.items || []);
    } catch (e) { toast(e.message, 'error'); }
    api.get('/api/settings').then((r2) => {
      const s = r2.settings || {};
      setMcfg({ mode: s.monetization_mode || 'free', free_until: s.monetization_free_until || '' });
    }).catch(() => setMcfg(null));
  }, [toast]);
  useEffect(() => { if (open) load(); }, [open, load]);

  const toggleActive = async (p) => {
    try {
      await api.put(`/api/admin/plans/${p.id}`, { active: !p.active });
      toast(t('သိမ်းပြီးပါပြီ'));
      load(); onChanged();
    } catch (e) { toast(e.message, 'error'); }
  };
  const del = async (p) => {
    if (!(await confirm({ title: t('Plan ဖျက်မည်'), message: `"${p.label}" ${t('ကို ဖျက်မည်လား?')}`, danger: true, okText: t('ဖျက်မည်') }))) return;
    try {
      await api.del(`/api/admin/plans/${p.id}`);
      toast(t('ဖျက်ပြီးပါပြီ'));
      load(); onChanged();
    } catch (e) { toast(e.message, 'error'); }
  };
  const featText = (p) => {
    const f = p.features || {};
    return [
      f.direct_contact ? t('ဖောက်သည်က တိုက်ရိုက် ဆက်သွယ်နိုင်') : t('Company မှတဆင့်သာ ဆက်သွယ်နိုင်'),
      `${t('စာရင်း')} ${fmtPlanLimit(f.listing_limit)}`,
      `${t('Featured')} ${fmtPlanLimit(f.featured_limit)}`,
    ].join(' · ');
  };

  return (
    <Modal open={open} onClose={onClose} title={`💳 ${t('Plan များ စီမံရန်')}`} size="lg"
      footer={<div className="row">
        <button className="btn btn-ghost" onClick={onClose}>{t('ပိတ်မည်')}</button>
        <button className="btn btn-primary" onClick={() => { setEditing(null); setShowForm(true); }}><IconPlus />{t('Plan အသစ် ဖန်တီးရန်')}</button>
      </div>}>
      <div className="hint" style={{ marginBottom: 10 }}>💡 {t('Plan များကို ဤနေရာမှ ဖန်တီး/ပြင်နိုင်သည် — coding မလိုပါ · အကောင့်တစ်ခုချင်းစီကို 💳 Plan ခလုတ်ဖြင့် သတ်မှတ်ပါ · ∞ = အကန့်အသတ်မဲ့')}</div>
      {mcfg && (
        <div className="hint" style={{ marginBottom: 10, padding: '8px 10px', border: '1px solid var(--border)', borderRadius: 8, background: 'var(--surface-2, #f8fafc)' }}>
          ⚙️ {t('စနစ် ငွေကောက်ခံမှုပုံစံ')}:{' '}
          <b>{mcfg.mode === 'paid' ? t('လစဉ်ကြေးစနစ် (Paid)') : mcfg.mode === 'trial'
            ? `${t('အခမဲ့ကာလ')}${mcfg.free_until ? ` — ${String(mcfg.free_until).slice(0, 10)} အထိ` : ''}`
            : t('လုံးဝ အခမဲ့')}</b>
          {' — '}{mcfg.mode === 'paid'
            ? <span style={{ color: '#166534' }}>✅ {t('💳 Plan သတ်မှတ်ချက်များ သက်ရောက်နေသည်')}</span>
            : <span style={{ color: '#166534' }}>🆓 {t('Plan မချိတ်ရသေးသူများသာ အခမဲ့ — Plan ချိတ်ထားသူများတွင် ချက်ချင်း သက်ရောက်သည်')}</span>}
        </div>
      )}
      <div className="table-wrap">
        <div className="table-scroll">
          <table className="data-table">
            <thead><tr>
              <th>{t('Plan')}</th>
              <th>{t('လစဉ်ကြေး')}</th>
              <th>{t('အင်္ဂါရပ်များ')}</th>
              <th>{t('အခြေအနေ')}</th>
              <th>{t('လုပ်ဆောင်ချက်')}</th>
            </tr></thead>
            <tbody>
              {plans.map((p) => (
                <tr key={p.id}>
                  <td>
                    <div className="col" style={{ gap: 2, alignItems: 'flex-start' }}>
                      <span className="bold">{t(p.label)}{p.is_default ? <span className="badge" style={{ background: '#dbeafe', color: '#1e40af', marginLeft: 6 }}>⭐ {t('မူလ')}</span> : null}</span>
                      <span className="text-xs muted mono">{p.key}</span>
                    </div>
                  </td>
                  <td className="text-sm">{Number(p.price_monthly) > 0 ? `${p.price_monthly} ကျပ်` : '—'}</td>
                  <td className="text-sm">{featText(p)}</td>
                  <td>
                    <button className={`badge ${p.active ? 'badge-available' : 'badge-cancelled'}`} style={{ cursor: 'pointer', border: 'none' }}
                      onClick={() => toggleActive(p)} title={t('နှိပ်၍ ဖွင့်/ပိတ်')}>
                      {p.active ? t('ဖွင့်ထား') : t('ပိတ်ထား')}
                    </button>
                  </td>
                  <td>
                    <div className="row" style={{ gap: 5 }}>
                      <button className="btn btn-sm btn-outline" onClick={() => { setEditing(p); setShowForm(true); }}>{t('ပြင်ရန်')}</button>
                      <button className="icon-btn danger" aria-label={t('ဖျက်ရန်')} title={t('ဖျက်ရန်')} onClick={() => del(p)}><IconTrash /></button>
                    </div>
                  </td>
                </tr>
              ))}
              {!plans.length && (
                <tr><td colSpan={5}><div className="empty" style={{ padding: 24 }}><h3>{t('Plan မရှိသေးပါ')}</h3><p className="text-sm muted">{t('Plan အသစ် ဖန်တီးရန် ခလုတ်ကို နှိပ်ပါ')}</p></div></td></tr>
              )}
            </tbody>
          </table>
          <TableMoreHint />
        </div>
      </div>
      <PlanFormModal open={showForm} onClose={() => setShowForm(false)} editing={editing} onSaved={() => { setShowForm(false); load(); onChanged(); }} />
    </Modal>
  );
}

// Plan တစ်ခုချင်းစီ၏ အချက်အလက် + အင်္ဂါရပ်များ သတ်မှတ်ရန် ဖောင်
function PlanFormModal({ open, onClose, editing, onSaved }) {
  const { t } = useLang();
  const { toast } = useToast();
  const [form, setForm] = useState({ label: '', key: '', description: '', price_monthly: '', direct_contact: false, listing_limit: '', featured_limit: '', active: true, is_default: false });
  useEffect(() => {
    if (open) setForm(editing
      ? {
        label: editing.label || '', key: editing.key || '', description: editing.description || '',
        price_monthly: editing.price_monthly ? String(editing.price_monthly) : '',
        direct_contact: !!(editing.features || {}).direct_contact,
        listing_limit: fmtPlanLimit((editing.features || {}).listing_limit) === '∞' ? '' : String((editing.features || {}).listing_limit ?? ''),
        featured_limit: fmtPlanLimit((editing.features || {}).featured_limit) === '∞' ? '' : String((editing.features || {}).featured_limit ?? ''),
        active: !!editing.active, is_default: !!editing.is_default,
      }
      : { label: '', key: '', description: '', price_monthly: '', direct_contact: false, listing_limit: '', featured_limit: '', active: true, is_default: false });
  }, [open, editing]);

  const submit = async () => {
    if (!form.label.trim()) { toast(t('Plan အမည် ထည့်ပါ'), 'warning'); return; }
    try {
      const body = {
        label: form.label, key: form.key || undefined, description: form.description,
        price_monthly: form.price_monthly || 0,
        features: {
          direct_contact: !!form.direct_contact,
          listing_limit: form.listing_limit === '' ? null : parseInt(form.listing_limit, 10),
          featured_limit: form.featured_limit === '' ? null : parseInt(form.featured_limit, 10),
        },
        active: !!form.active, is_default: !!form.is_default,
      };
      if (editing) await api.put(`/api/admin/plans/${editing.id}`, body);
      else await api.post('/api/admin/plans', body);
      toast(t('Plan သိမ်းပြီးပါပြီ'));
      onSaved();
    } catch (e) { toast(e.message, 'error'); }
  };

  return (
    <Modal open={open} onClose={onClose} title={editing ? `${t('Plan ပြင်ဆင်ရန်')} — ${editing.label}` : t('Plan အသစ် ဖန်တီးရန်')} size="lg"
      footer={<div className="row"><button className="btn btn-ghost" onClick={onClose}>{t('ပိတ်မည်')}</button><button className="btn btn-primary" onClick={submit}>{t('သိမ်းမည်')}</button></div>}>
      <div className="grid grid-2">
        <div className="field"><label>{t('Plan အမည်')} *</label><input className="input" value={t(form.label)} onChange={(e) => setForm({ ...form, label: e.target.value })} /></div>
        <div className="field"><label>{t('လစဉ်ကြေး (ကျပ်)')}</label><input className="input mono" type="number" min="0" value={form.price_monthly} onChange={(e) => setForm({ ...form, price_monthly: e.target.value })} /></div>
        <div className="field"><label>{t('Key (slug — ဗလာထားလျှင် အမည်မှ အလိုအလျောက်)')}</label><input className="input mono" value={form.key} onChange={(e) => setForm({ ...form, key: e.target.value })} disabled={!!editing} /></div>
        <div className="field"><label>{t('ဖော်ပြချက်')}</label><input className="input" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></div>
      </div>
      <div className="section-title" style={{ margin: '12px 0 6px' }}>⚙️ {t('အင်္ဂါရပ်များ')}</div>
      <div className="grid grid-2">
        <div className="field">
          <label className="row" style={{ gap: 8, cursor: 'pointer' }}>
            <input type="checkbox" className="checkbox" checked={form.direct_contact} onChange={(e) => setForm({ ...form, direct_contact: e.target.checked })} />
            {t('ဖောက်သည်က တိုက်ရိုက် ဆက်သွယ်နိုင်')}
          </label>
          <div className="hint">{t('ဖွင့်ထားလျှင် ဖုန်း/email ပြပြီး ဖောက်သည်က တိုက်ရိုက် ဆက်သွယ်နိုင်သည် — မဖွင့်လျှင် Company မှတဆင့်သာ')}</div>
        </div>
        <div />
        <div className="field"><label>{t('စာရင်း အများဆုံး (ဗလာ = အကန့်အသတ်မဲ့)')}</label>
          <input className="input mono" type="number" min="0" value={form.listing_limit} onChange={(e) => setForm({ ...form, listing_limit: e.target.value })} placeholder={t('အကန့်အသတ်မဲ့')} />
        </div>
        <div className="field"><label>{t('Featured အများဆုံး (ဗလာ = အကန့်အသတ်မဲ့)')}</label>
          <input className="input mono" type="number" min="0" value={form.featured_limit} onChange={(e) => setForm({ ...form, featured_limit: e.target.value })} placeholder={t('အကန့်အသတ်မဲ့')} />
        </div>
      </div>
      <div className="row" style={{ gap: 18, marginTop: 8, flexWrap: 'wrap' }}>
        <label className="row" style={{ gap: 8, cursor: 'pointer' }}>
          <input type="checkbox" className="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} />
          {t('ဖွင့်ထားရန်')}
        </label>
        <label className="row" style={{ gap: 8, cursor: 'pointer' }}>
          <input type="checkbox" className="checkbox" checked={form.is_default} onChange={(e) => setForm({ ...form, is_default: e.target.checked })} />
          ⭐ {t('မူလ Plan အဖြစ် သတ်မှတ်ရန်')}
        </label>
      </div>
      <div className="hint" style={{ marginTop: 8 }}>💡 {t('မူလ Plan — အကောင့်တွင် Plan မသတ်မှတ်ရသေးပါက / သက်တမ်းကုန်သွားပါက ဤ Plan သို့ အလိုအလျောက် ပြန်ကျမည်')}</div>
    </Modal>
  );
}
// 🔀 Merge — duplicate အကောင့် (email/ဖုန်း ထပ်နေ) ကို target အကောင့်ထံ ဒေတာ ရွှေ့ပြီး ဖျက်သည်
function MergeModal({ user, group, onClose, onDone }) {
  const { t } = useLang();
  const { toast } = useToast();
  const [target, setTarget] = useState('');
  const others = (group || []).filter((g) => g.id !== user.id);
  const doMerge = async () => {
    if (!target) { toast(t('target အကောင့် ရွေးပါ'), 'error'); return; }
    try {
      const r = await api.post(`/api/admin/users/${user.id}/merge`, { into: parseInt(target, 10) });
      toast(`${t('Merge ပြီးပါပြီ')} — ${t('အိမ်ခြံမြေ')} ${r.properties || 0} ${t('ခု ရွှေ့ပြီး ဖျက်လိုက်သည်')}`);
      onDone();
    } catch (e) { toast(e.message, 'error'); }
  };
  return (
    <Modal open onClose={onClose} title={`🔀 ${t('Merge လုပ်မည်')} — ${user.full_name || user.username} @${user.username}`}
      footer={<div className="row"><button className="btn btn-ghost" onClick={onClose}>{t('ပိတ်မည်')}</button><button className="btn btn-danger" disabled={!target} onClick={doMerge}>{t('Merge လုပ်မည်')}</button></div>}>
      <div className="hint" style={{ marginBottom: 10, padding: '8px 10px', border: '1px solid #fecaca', borderRadius: 8, background: '#fef2f2', color: '#b91c1c' }}>
        ⚠️ {t('ဤအကောင့်၏ အိမ်ခြံမြေ/ဒေတာ အားလုံးကို ရွေးထားသော အကောင့်ထံ ရွှေ့ပြီး ဤအကောင့်ကို ဖျက်မည် (ပြန်ပြင်၍ မရ)')}
      </div>
      <div className="field">
        <label>{t('ထားရှိမည့် အကောင့် (merge ရောက်သွားမည့်နေရာ)')}</label>
        <select className="select" value={target} onChange={(e) => setTarget(e.target.value)}>
          <option value="">{t('ရွေးပါ…')}</option>
          {others.map((o) => (
            <option key={o.id} value={o.id}>
              {o.full_name || o.username} @{o.username}{o.plan_label ? ` — ${o.plan_label}` : ''}{o.last_login ? ` · ${t('နောက်ဆုံးဝင်ရောက်')}: ${fmtDateTime(o.last_login)}` : ''}
            </option>
          ))}
        </select>
      </div>
      {!others.length && <div className="hint">{t('ဤအကောင့်နှင့် တူညီသော အခြားအကောင့် မတွေ့ပါ — စာရင်းထဲ မရှိနိုင်ပါ')}</div>}
    </Modal>
  );
}
