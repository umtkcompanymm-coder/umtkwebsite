import { useCallback, useEffect, useRef, useState } from 'react';
import { api, fmtDateTime, setMoneyUnit } from '../../api.js';
import { useToast } from '../../components/Toast.jsx';
import LocationNameTranslator from '../../components/LocationNameTranslator.jsx';
import { useConfirm } from '../../components/ConfirmDialog.jsx';
import Modal from '../../components/Modal.jsx';
import { ROLE_LABELS } from '../../components/Labels.jsx';
import { PageSkeleton } from '../../components/Skeleton.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { can, PERMISSION_GROUPS, PERM_LABELS } from '../../lib/permissions.js';
import { extractColorsFromImage, loadImage, PRESET_THEMES, DEFAULT_THEME, isHex, applyThemeVars, deriveShades } from '../../lib/theme.js';
import { FONT_STACKS, useSettings } from '../../context/SettingsContext.jsx';
import { mergeDropdowns } from '../../components/Labels.jsx';
import { IconPlus, IconEdit, IconTrash, IconShield, IconMail, IconGlobe, IconPin, IconUsers, IconPalette, IconBackup, IconClock } from '../../components/Icons.jsx';
import ListEditor from '../../components/ListEditor.jsx';
import SocialLinks from '../../components/SocialLinks.jsx';
import SearchableSelect from '../../components/SearchableSelect.jsx';
import SocialEditor, { COMPANY_SOCIAL_ROWS, CONTACT_ROWS } from '../../components/SocialEditor.jsx';
import UserAvatar from '../../components/UserAvatar.jsx';
import { useColumnResize, ResizeHandle, ResizeCols } from '../../components/TableResize.jsx';
import { useLang } from '../../context/LangContext.jsx';
import { myanmarOnly } from '../../lib/myanmarText.js';
import { useNavigate, useSearchParams } from 'react-router-dom';
import TableMoreHint from '../../components/TableMoreHint.jsx';

// Full admin settings payload ဖြစ်မဖြစ် — server က admin (token ပါ) အား SMTP/notify_email ကဲ့သို့
// admin-သာ fields အကုန်ပါသော full payload ကိုသာ ပေးသည် (public cache / brand cache တွင် မပါ)
// → settings form ကို full payload ရောက်မှသာ စိုက်ရန် — partial cache မှ စိုက်မိလျှင် SMTP/email
// စသော admin-သာ ဆက်တင်များ ဗလာ ပေါ်နေပြီး သိမ်းလိုက်လျှင် ပျောက်နိုင်သော bug ကာကွယ်ရန်
const isFullSettings = (s) => !!s && typeof s === 'object' && ('smtp_enabled' in s || 'notify_email' in s);

// အမှတ်တံဆိပ် / Theme သည် "စနစ် ဆက်တင်" (/app/settings — SettingsPage) တွင်သာ ရှိသည် —
// Administration တွင် User/Group · Email အသိပေးချက် · Unit စာရင်း · နေရာစာရင်းသာ
// (ကြော်ငြာများ + အသိပညာကို sidebar "Website" အဖွဲ့သို့ ရွှေ့ထားသည် — Announcements.jsx / Knowledge.jsx)
const ADMIN_TABS = [
  { key: 'users', label: 'User များ', icon: <IconShield />, perm: 'users.manage' },
  { key: 'groups', label: 'User အဖွဲ့များ', icon: <IconUsers />, perm: 'groups.manage' },
  { key: 'email', label: 'အီးမေးလ် အသိပေးချက်', icon: <IconMail />, perm: 'settings.manage' },
  { key: 'units', label: 'Unit စာရင်းများ', icon: '📋', perm: 'settings.manage' },
  { key: 'locations', label: 'နေရာစာရင်းများ', icon: <IconPin />, perm: 'locations.manage' },
  { key: 'testimonials', label: 'ဖောက်သည်ချီးကျူးစာများ', icon: '⭐', perm: 'testimonials.manage' },
  { key: 'alerts', label: 'စာရင်းအသစ် အကြောင်းကြားချက်', icon: '🔔', perm: 'settings.manage' },
];

export default function AdminPanel() {
  const { t: tr } = useLang();
  const { user } = useAuth();
  const perms = user?.permissions || [];
  const tabs = ADMIN_TABS.filter((t) => !t.perm || can(perms, t.perm));
  // ?tab=email ကဲ့သို့ deep link (API Keys hub မှ ညွှန်သည်) — ခွင့်မရှိသော/မမှန်သော tab ဖြစ်လျှင် ပထမ tab
  const [searchParams, setSearchParams] = useSearchParams();
  const [tab, setTab] = useState(() => {
    const w = searchParams.get('tab');
    return tabs.some((x) => x.key === w) ? w : (tabs[0]?.key || 'users');
  });
  // tab ပြောင်းတိုင်း ?tab= ကို အမှန်အတိုင်း ထားသည် — refresh လုပ်လျှင် မှန်သော tab ပြန်ရောက်ရန်
  // (deep link /app/admin?tab=email ကဲ့သို့ လင့်များ အလုပ်လုပ်သည်)
  const pickTab = (k) => {
    setTab(k);
    const n = new URLSearchParams(searchParams);
    n.set('tab', k);
    setSearchParams(n, { replace: true });
  };
  return (
    <div>
      <div className="row-between mb-4">
        <div>
          <h1 style={{ marginBottom: 2 }}>{tr('စနစ် စီမံခန့်ခွဲမှု')}</h1>
          <div className="muted text-sm">{tr('User များ / User အဖွဲ့များ ခွင့်ပြုချက် သတ်မှတ်မှု · Email အသိပေးချက် · Unit စာရင်းများ · နေရာစာရင်း')}</div>
        </div>
      </div>
      <div className="tabs">
        {tabs.map((t) => (
          <button key={t.key} className={`tab ${tab === t.key ? 'active' : ''}`} onClick={() => pickTab(t.key)}>{t.icon} {tr(t.label)}</button>
        ))}
      </div>
      {tab === 'users' && <UsersTab />}
      {tab === 'groups' && <GroupsTab />}
      {tab === 'email' && <EmailSettingsTab />}
      {tab === 'units' && <UnitSettingsTab />}
      {tab === 'locations' && <LocationsTab />}
      {tab === 'testimonials' && <TestimonialsTab />}
      {tab === 'alerts' && <AlertsTab />}
    </div>
  );
}

/* ---------------- Property Alerts (Website မှ စာရင်းသွင်းသူများ) ---------------- */
function AlertsTab() {
  const { t } = useLang();
  const { toast } = useToast();
  const { confirm } = useConfirm();
  const [items, setItems] = useState(null);
  const load = useCallback(async () => {
    try { setItems((await api.get('/api/admin/alerts')).items || []); } catch { setItems([]); }
  }, []);
  useEffect(() => { load(); }, [load]);
  const del = async (id) => {
    if (!(await confirm(t('ဖျက်မည်လား?'), t('ဤအကြောင်းကြားချက် စာရင်းသွင်းမှုကို ဖျက်မည်လား?')))) return;
    await api.delete(`/api/admin/alerts/${id}`);
    toast(t('ဖျက်ပြီးပါပြီ'));
    load();
  };
  if (items === null) return <PageSkeleton />;
  return (
    <div className="card card-pad">
      <div className="row-between" style={{ marginBottom: 10 }}>
        <div className="card-title" style={{ margin: 0 }}>🔔 {t('စာရင်းအသစ် အကြောင်းကြားချက် စာရင်းသွင်းသူများ')} ({items.length})</div>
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
                <button type="button" className="btn btn-sm btn-outline" style={{ color: '#dc2626' }} onClick={() => del(a.id)}>🗑</button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ---------------- Users ---------------- */
function UsersTab() {
  const { t } = useLang();
  const { toast } = useToast();
  const confirm = useConfirm();
  const { user: me } = useAuth();
  const [users, setUsers] = useState([]);
  const [groups, setGroups] = useState([]);
  // ကော်လံအကျယ် ချိန်ညှိခြင်း — localStorage မှတ်မိသည်
  const { colWidths, startResize } = useColumnResize('umtk:users-table');
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState(null);
  const [resetUser, setResetUser] = useState(null);
  const [planUser, setPlanUser] = useState(null); // 💳 Agent plan (paid/free) သတ်မှတ်ရန်

  const load = useCallback(async () => {
    try {
      const u = await api.get('/api/admin/users');
      setUsers(u.items);
    }
    catch (e) { toast(e.message, 'error'); }
    // အဖွဲ့စာရင်း — users.manage သာရှိပြီး groups.manage မရှိသူများအတွက် ချို့ယွင်းမှု မဖြစ်စေရန် သီးခြားခေါ်သည် (မရလျှင် ဗလာဖြင့်ထား)
    api.get('/api/admin/groups').then((g) => setGroups(g.items)).catch(() => setGroups([]));
  }, [toast]);
  useEffect(() => { load(); }, [load]);

  const toggleActive = async (u) => {
    try { await api.put(`/api/admin/users/${u.id}`, { active: !u.active }); toast(u.active ? t('အကောင့် ပိတ်ပြီးပါပြီ') : t('အကောင့် ဖွင့်ပြီးပါပြီ')); load(); }
    catch (e) { toast(e.message, 'error'); }
  };
  const del = async (u) => {
    if (!(await confirm({ title: t('User ဖျက်မည်'), message: `"${u.username}" ကို ဖျက်မည်လား?`, danger: true, okText: t('ဖျက်မည်') }))) return;
    try { await api.del(`/api/admin/users/${u.id}`); toast(t('ဖျက်ပြီးပါပြီ')); load(); }
    catch (e) { toast(e.message, 'error'); }
  };

  return (
    <>
      <div className="row-between mb-4">
        <div>
          <div className="muted text-sm">{t('စနစ်သုံးစွဲသူများ — User တစ်ဦးချင်းစီကို User အဖွဲ့ (group) ချိတ်ပြီး အဖွဲ့၏ ခွင့်ပြုချက်များ ရစေနိုင်သည်၊ သို့မဟုတ် ကိုယ်ပိုင် ခွင့်ပြုချက် (permission) သီးသန့် သတ်မှတ်နိုင်သည်')}</div>
          <div className="text-xs muted" style={{ marginTop: 4 }}>{t('admin role ရှိသူသည် ခွင့်ပြုချက်အားလုံး အလိုအလျောက် ရရှိသည်')}</div>
        </div>
        <button className="btn btn-primary btn-sm" onClick={() => { setEditing(null); setShowForm(true); }}><IconPlus />{t('User အသစ်')}</button>
      </div>
      <div className="hint" style={{ marginBottom: 10 }}>💡 {t('Company/Agent Portal အကောင့်များကို အကျိုးဆောင်/Portal module → အကောင့်စီမံခန့်ခွဲမှု တွင် သီးခြား စီမံပါ — ဤစာရင်းတွင် WebOwner ၏ Admin/Staff အကောင့်များသာ ပါဝင်သည်')}</div>
      <div className="table-wrap">
        <div className="table-scroll">
          <table className="data-table">
            <ResizeCols n={7} colWidths={colWidths} />
            <thead><tr>
              <th style={{ minWidth: colWidths[0] }}>User<ResizeHandle idx={0} onResize={startResize} /></th>
              <th style={{ minWidth: colWidths[1] }}>{t('အခန်းကဏ္ဍ')}<ResizeHandle idx={1} onResize={startResize} /></th>
              <th style={{ minWidth: colWidths[2] }}>{t('User အဖွဲ့')}<ResizeHandle idx={2} onResize={startResize} /></th>
              <th style={{ minWidth: colWidths[3] }}>{t('အီးမေးလ် / ဖုန်း')}<ResizeHandle idx={3} onResize={startResize} /></th>
              <th style={{ minWidth: colWidths[4] }}>{t('နောက်ဆုံးဝင်ရောက်')}<ResizeHandle idx={4} onResize={startResize} /></th>
              <th style={{ minWidth: colWidths[5] }}>{t('အခြေအနေ')}<ResizeHandle idx={5} onResize={startResize} /></th>
              <th style={{ minWidth: colWidths[6] }}>{t('လုပ်ဆောင်ချက်')}<ResizeHandle idx={6} onResize={startResize} /></th>
            </tr></thead>
            <tbody>
              {users.filter((u) => u.role !== 'agent').map((u) => (
                <tr key={u.id}>
                  <td>
                    <div className="row" style={{ gap: 10 }}>
                      <UserAvatar src={u.avatar} name={u.full_name || u.username} size={32} iconSize={15} />
                      <div className="col" style={{ gap: 1 }}>
                        <span className="bold">{u.full_name || u.username}</span>
                        <span className="text-xs muted mono">@{u.username}</span>
                      </div>
                    </div>
                  </td>
                  <td>
                    <div className="col" style={{ gap: 3, alignItems: 'flex-start' }}>
                      <span className={`badge badge-${u.role}`}>{ROLE_LABELS[u.role] || u.role}</span>
                      {u.role === 'agent' && (
                        u.plan_tier === 'paid' && (!u.plan_until || new Date(u.plan_until) > new Date())
                          ? <span className="badge" style={{ background: '#fef3c7', color: '#92400e' }}>⭐ Paid{u.plan_until ? ` · ${String(u.plan_until).slice(0, 10)}` : ''}</span>
                          : <span className="badge" style={{ background: 'var(--surface-2)', color: 'var(--text-2)' }}>Free</span>
                      )}
                    </div>
                  </td>
                  <td>{u.group_name ? <span className="badge" style={{ background: 'var(--brand-50)', color: 'var(--brand-700)' }}>{u.group_name}</span> : <span className="text-xs muted">—</span>}</td>
                  <td className="text-sm">{u.email || '—'}{u.phone ? ` · ${u.phone}` : ''}</td>
                  <td className="text-sm muted">{u.last_login ? fmtDateTime(u.last_login) : '—'}</td>
                  <td><span className={`badge ${u.active ? 'badge-available' : 'badge-cancelled'}`}>{u.active ? t('ဖွင့်ထား') : t('ပိတ်ထား')}</span></td>
                  <td>
                    <div className="row" style={{ gap: 5 }}>
                      {u.role === 'agent' && <button className="btn btn-sm btn-outline" onClick={() => setPlanUser(u)}>💳 Plan</button>}
                      <button className="btn btn-sm btn-outline" onClick={() => setResetUser(u)}>{t('စကားဝှက်ပြန်')}</button>
                      <button className="icon-btn" onClick={() => { setEditing(u); setShowForm(true); }}><IconEdit /></button>
                      <button className="icon-btn danger" onClick={() => del(u)} disabled={me?.id === u.id}><IconTrash /></button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <TableMoreHint />
        </div>
      </div>

      <UserFormModal open={showForm} onClose={() => setShowForm(false)} editing={editing} groups={groups} onSaved={() => { setShowForm(false); load(); }} />
      <ResetModal user={resetUser} onClose={() => setResetUser(null)} />
      <PlanModal user={planUser} onClose={() => setPlanUser(null)} onSaved={() => { setPlanUser(null); load(); }} />
    </>
  );
}

// Monetization — Agent အကောင့်၏ လစဉ်ကြေးအစီအစဉ်ကို Admin မှ သတ်မှတ်ရန်
// (ငွေပေးချေမှု gateway မချိတ်ရသေးခင်အထိ — paid ဖြစ်ရန် ဤနေရာမှ သတ်မှတ်ပေးသည်)
export function PlanModal({ user, onClose, onSaved }) {
  const { t } = useLang();
  const { toast } = useToast();
  const [plans, setPlans] = useState([]);
  const [form, setForm] = useState({ plan_id: '', plan_until: '', listing_limit: '' });
  // ⚙️ စနစ်အဆင့် monetization ပုံစံ (free/trial/paid) — Plan သတ်မှတ်ချက်နှင့် ဆက်စပ်မှုကို ပြရန်
  const [mcfg, setMcfg] = useState(null);
  useEffect(() => {
    if (user) {
      const until = user.plan_until ? String(user.plan_until).slice(0, 10) : '';
      // listing_limit — 999999 (default) = Plan အတိုင်း auto · အခြားဂဏန်း = ကိုယ်တိုင် သတ်မှတ်
      const manual = user.listing_limit !== undefined && user.listing_limit !== null && Number(user.listing_limit) !== 999999 ? String(user.listing_limit) : '';
      setForm({ plan_id: user.plan_id ? String(user.plan_id) : '', plan_until: until, listing_limit: manual });
      api.get('/api/admin/plans').then((r) => setPlans(r.items || [])).catch(() => setPlans([]));
      api.get('/api/settings').then((r) => {
        const s = r.settings || {};
        setMcfg({ mode: s.monetization_mode || 'free', free_until: s.monetization_free_until || '' });
      }).catch(() => setMcfg(null));
    }
  }, [user]);
  if (!user) return null;
  // စနစ်ပုံစံ free / trial ကာလအတွင်း — free-plan (ချိတ်မထားသော) အကောင့်များသာ အခမဲ့ (unlimited)
  // (server monetization.js အတိုင်း — Plan ချိတ်ထားသူများတွင် ချက်ချင်း သက်ရောက်သည်)
  const sysGrantsAllPaid = !!mcfg && (mcfg.mode === 'free'
    || (mcfg.mode === 'trial' && (!mcfg.free_until || new Date() < new Date(mcfg.free_until))));
  const selPlan = plans.find((p) => String(p.id) === String(form.plan_id)) || null;
  // ရွေးထားသော Plan သည် paid/custom ဆိုလျှင် mode မရွေး ချက်ချင်း သက်ရောက်သည် —
  // free-plan ရွေးထားပြီး mode=free ဖြစ်မှသာ "သက်ရောက်မှု မရှိ" သတိပေးချက် ပြသည်
  const selIsPaid = !!selPlan && (selPlan.key !== 'free' || selPlan.features?.direct_contact === true);
  const planNoEffect = sysGrantsAllPaid && !selIsPaid;
  const submit = async () => {
    try {
      await api.put(`/api/admin/users/${user.id}`, {
        plan_id: form.plan_id ? parseInt(form.plan_id, 10) : null,
        plan_until: form.plan_until || null,
        listing_limit: form.listing_limit === '' ? 999999 : parseInt(form.listing_limit, 10),
      });
      toast(t('Plan သိမ်းပြီးပါပြီ'));
      onSaved();
    } catch (e) { toast(e.message, 'error'); }
  };
  const fmtPlanLimit = (v) => (v === Infinity || v === null || v === undefined || v === '' ? t('အကန့်အသတ်မဲ့') : v);
  return (
    <Modal open={!!user} onClose={onClose} title={`💳 Plan — ${user.full_name || user.username}`}
      footer={<div className="row"><button className="btn btn-ghost" onClick={onClose}>{t('ပိတ်မည်')}</button><button className="btn btn-primary" onClick={submit}>{t('သိမ်းမည်')}</button></div>}>
      <div className="field">
        <label>{t('Plan အဆင့်')}</label>
        <select className="select" value={form.plan_id} onChange={(e) => setForm({ ...form, plan_id: e.target.value })}>
          {(plans || []).map((p) => (
            <option key={p.id} value={p.id}>{t(p.label)}{Number(p.price_monthly) > 0 ? ` — ${p.price_monthly}` : ''}{p.is_default ? ` (${t('မူလ')})` : ''}</option>
          ))}
        </select>
        <div className="hint" style={{ marginTop: 8 }}>
          {selPlan
            ? `${selPlan.label} — ${selPlan.features?.direct_contact ? t('ဖောက်သည်က တိုက်ရိုက် ဆက်သွယ်နိုင်') : t('Company မှတဆင့်သာ ဆက်သွယ်နိုင်')} · ${t('စာရင်း')}: ${fmtPlanLimit(selPlan.features?.listing_limit)} · ${t('Featured')}: ${fmtPlanLimit(selPlan.features?.featured_limit)}`
            : t('Plan မရှိသေးပါ — 💳 Plan များ စီမံရန် မှ ဖန်တီးပါ')}
        </div>
      </div>
      <div className="field">
        <label>{t('သက်တမ်း ဆုံးမည့်ရက် (ဗလာထားလျှင် အကန့်အသတ်မဲ့)')}</label>
        <input className="input" type="date" value={form.plan_until} onChange={(e) => setForm({ ...form, plan_until: e.target.value })} />
        <div className="row" style={{ gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
          {[{ label: t('၁ လ'), months: 1 }, { label: t('၃ လ'), months: 3 }, { label: t('၆ လ'), months: 6 }, { label: t('၁ နှစ်'), months: 12 }].map((pr) => {
            const d = new Date();
            d.setMonth(d.getMonth() + pr.months);
            const val = d.toISOString().slice(0, 10);
            const active = form.plan_until === val;
            return (
              <button key={pr.months} type="button" className={`pill${active ? ' active' : ''}`}
                onClick={() => setForm({ ...form, plan_until: val })}
                title={`${pr.label} → ${val}`}>
                ⏱ {t(pr.label)}
              </button>
            );
          })}
          {form.plan_until && (
            <button type="button" className="pill" onClick={() => setForm({ ...form, plan_until: '' })}>✕ {t('ရှင်းမည်')}</button>
          )}
        </div>
        <div className="hint" style={{ marginTop: 6 }}>{t('အမြန်ရွေးချယ်မှုများ — ခလုတ်နှိပ်ရုံဖြင့် ယနေ့မှ လ/နှစ် အကြာ ရက်စွဲ သတ်မှတ်သည် · ပြက္ခဒိန်မှ လိုသလို ပြန်ပြင်လို့လည်း ရသည်')}</div>
      </div>
      <div className="field">
        <label>{t('စာရင်း Limit (ကိုယ်တိုင်)')}</label>
        <div className="row" style={{ gap: 8, alignItems: 'center' }}>
          <input className="input mono" type="number" min="0" style={{ maxWidth: 130 }} value={form.listing_limit}
            onChange={(e) => setForm({ ...form, listing_limit: e.target.value })} placeholder={t('Plan အတိုင်း')} aria-label={t('စာရင်း Limit')} />
          <span className="text-sm muted">
            {form.listing_limit === ''
              ? t('Plan အတိုင်း (Free=၃ · ⭐Paid=အကန့်အသတ်မဲ့)')
              : t('ကိုယ်တိုင် သတ်မှတ်ထားသည်')}
          </span>
        </div>
        <div className="hint">{t('ဗလာထားပါက Plan အတိုင်း (Free=၃ · Paid=အကန့်အသတ်မဲ့) — ဂဏန်းထည့်ပါက ထိုအကောင့်အတွက် အများဆုံး တက်ကြွစာရင်း အရေအတွက် သတ်မှတ်သည် (Plan ကို ကျော်လွှားနိုင်)')}</div>
      </div>
      {mcfg && (
        <div className="hint" style={{ marginTop: 8, padding: '8px 10px', border: '1px solid var(--border)', borderRadius: 8, background: 'var(--surface-2, #f8fafc)' }}>
          <div>
            ⚙️ {t('စနစ် ငွေကောက်ခံမှုပုံစံ')}:{' '}
            <b>{mcfg.mode === 'paid' ? t('လစဉ်ကြေးစနစ် (Paid)') : mcfg.mode === 'trial'
              ? `${t('အခမဲ့ကာလ')}${mcfg.free_until ? ` — ${String(mcfg.free_until).slice(0, 10)} အထိ` : ''}`
              : t('လုံးဝ အခမဲ့')}</b>
          </div>
          {planNoEffect ? (
            <div style={{ marginTop: 6, color: '#b45309' }}>
              ⚠️ {t('Free mode တွင် free-plan အကောင့်များ အကန့်အသတ်မဲ့ (unlimited) — ဤ Plan (Free) ကို လောလောဆယ် သက်ရောက်မှု မရှိပါ · "လစဉ်ကြေးစနစ်" သို့ ပြောင်းမှသာ ကန့်သတ်ချက်များ သက်ရောက်မည်')}
            </div>
          ) : (
            <div style={{ marginTop: 6, color: '#166534' }}>
              ✅ {t('ဤ Plan သည် ချက်ချင်း သက်ရောက်သည် — mode မရွေး ထိုအကောင့်တွင် enforce ပါမည်')}
            </div>
          )}
        </div>
      )}
      <div className="hint">{t('ဤရက်ကျော်လွန်ပါက agent သည် Free သို့ ပြန်ကျပြီး မေးမြန်းချက်များကို Company မှတဆင့်သာ လက်ခံရတော့မည် — သက်တမ်းတိုးရန် ဤနေရာမှ ရက်အသစ် သတ်မှတ်ပါ')}</div>
    </Modal>
  );
}

export function UserFormModal({ open, onClose, editing, groups, onSaved }) {
  const { t } = useLang();
  const { toast } = useToast();
  const [form, setForm] = useState({ username: '', full_name: '', email: '', phone: '', role: 'staff', group_id: '', permissions: [], active: true, password: '' });
  useEffect(() => {
    if (open) setForm(editing
      ? { username: editing.username || '', full_name: editing.full_name || '', email: editing.email || '', phone: editing.phone || '', role: editing.role || 'staff', group_id: editing.group_id || '', permissions: editing.permissions || [], active: !!editing.active, password: '' }
      : { username: '', full_name: '', email: '', phone: '', role: 'staff', group_id: '', permissions: [], active: true, password: '' });
  }, [open, editing]);

  const togglePerm = (key) => setForm((f) => ({ ...f, permissions: f.permissions.includes(key) ? f.permissions.filter((p) => p !== key) : [...f.permissions, key] }));

  const submit = async () => {
    if (!form.username.trim()) { toast(t('Username ထည့်ပါ'), 'warning'); return; }
    if (!editing && form.password.length < 6) { toast(t('စကားဝှက် အနည်းဆုံး 6 လုံး'), 'warning'); return; }
    try {
      const body = { full_name: form.full_name, email: form.email, phone: form.phone, role: form.role, group_id: form.group_id || null, permissions: form.permissions, active: form.active };
      if (editing) await api.put(`/api/admin/users/${editing.id}`, body);
      else await api.post('/api/admin/users', { ...body, username: form.username, password: form.password });
      toast(editing ? t('ပြင်ဆင်ပြီးပါပြီ') : t('User ဖန်တီးပြီးပါပြီ'));
      onSaved();
    } catch (e) { toast(e.message, 'error'); }
  };

  return (
    <Modal open={open} onClose={onClose} title={editing ? t('User ပြင်ဆင်ရန်') : t('User အသစ်')} size="lg"
      footer={<div className="row"><button className="btn btn-ghost" onClick={onClose}>{t('ပိတ်မည်')}</button><button className="btn btn-primary" onClick={submit}>{t('သိမ်းမည်')}</button></div>}>
      <div className="grid grid-2">
        <div className="field"><label>Username *</label><input className="input" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} disabled={!!editing} /></div>
        <div className="field"><label>{t('အမည်အပြည့်အစုံ')}</label><input className="input" value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} /></div>
        <div className="field"><label>{t('အီးမေးလ်')}</label><input className="input" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></div>
        <div className="field"><label>{t('ဖုန်း')}</label><input className="input" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></div>
        <div className="field"><label>{t('အခန်းကဏ္ဍ')}</label>
          <SearchableSelect options={Object.entries(ROLE_LABELS).map(([k, v]) => ({ value: k, label: v }))} value={form.role} onChange={(v) => setForm({ ...form, role: v })} placeholder={t("အခန်းကဏ္ဍ")} />
        </div>
        <div className="field"><label>{t('User အဖွဲ့')}<span className="text-xs muted">{t('(အဖွဲ့၏ ခွင့်ပြုချက်များ ရရှိမည်)')}</span></label>
          <SearchableSelect options={groups.map((g) => ({ value: String(g.id), label: `${g.name}${g.description ? ` — ${g.description}` : ''}` }))} value={form.group_id} onChange={(v) => setForm({ ...form, group_id: v })} emptyLabel={t("(အဖွဲ့ မချိတ်ပါ)")} placeholder={t("User အဖွဲ့")} />
        </div>
        <div className="field"><label>{t('စကားဝှက်')} {editing ? t('(ပြောင်းရန် မလိုပါက ချန်ထားပါ)') : '*'}</label><input className="input" type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></div>
      </div>
      <div className="perm-editor" style={{ marginTop: 6 }}>
        <div className="perm-editor-title">{t('ကိုယ်ပိုင် ခွင့်ပြုချက်များ')}
          <span className="text-xs muted">{t('(အဖွဲ့၏ ခွင့်ပြုချက်နှင့် ပေါင်းစပ်ပြီး အသုံးပြုမည် — admin role အတွက် မလိုအပ်ပါ)')}</span>
        </div>
        <PermissionsEditor perms={form.permissions} onToggle={togglePerm} />
      </div>
      <label className="row" style={{ gap: 8, cursor: 'pointer', marginTop: 8 }}>
        <input type="checkbox" className="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} />
        {t('အကောင့် ဖွင့်ထားရန်')}
      </label>
    </Modal>
  );
}

/* ---------------- ခွင့်ပြုချက် checkbox စာရင်း (User & Group နှစ်ခုလုံး သုံးသည်) ---------------- */
function PermissionsEditor({ perms, onToggle, groupKey = null, onGroupAll = null }) {
  const { t } = useLang();
  const groups = groupKey ? PERMISSION_GROUPS.filter((g) => g.key === groupKey) : PERMISSION_GROUPS;
  return (
    <>
      {groups.map((g) => (
        <div key={g.key} className="perm-group">
          <div className="perm-group-label">
            <span>{t(g.label)}</span>
            {onGroupAll && (
              <span className="row" style={{ gap: 6 }}>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => onGroupAll(g, true)}>{t('အကုန်ဖွင့်')}</button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => onGroupAll(g, false)}>{t('အကုန်ပိတ်')}</button>
              </span>
            )}
          </div>
          <div className="perm-grid">
            {g.perms.map((p) => (
              <label key={p.key} className={`perm-chip${p.adminOnly ? ' perm-admin-only' : ''}`}
                title={p.adminOnly ? t('ဖျက်ခြင်းကို Admin သာ လုပ်နိုင်သည် — ဝန်ထမ်း အကောင့်များအတွက် အလုပ်မလုပ်ပါ') : undefined}>
                <input type="checkbox" checked={perms.includes(p.key)} onChange={() => onToggle(p.key)} disabled={!!p.adminOnly} />
                <span>{t(p.label)}</span>
                {p.adminOnly && <em className="admin-only-tag">{t('Admin သာ')}</em>}
              </label>
            ))}
          </div>
        </div>
      ))}
    </>
  );
}

/* ---------------- User အဖွဲ့များ (User Groups) ---------------- */
function GroupsTab() {
  const { t } = useLang();
  const { toast } = useToast();
  const confirm = useConfirm();
  const [groups, setGroups] = useState([]);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState(null);

  const load = useCallback(async () => {
    try { const res = await api.get('/api/admin/groups'); setGroups(res.items); }
    catch (e) { toast(e.message, 'error'); }
  }, [toast]);
  useEffect(() => { load(); }, [load]);

  const del = async (g) => {
    if (!(await confirm({ title: t('User အဖွဲ့ ဖျက်မည်'), message: `"${g.name}" အဖွဲ့ကို ဖျက်မည်လား?\n(အဖွဲ့ဝင် User များသည် အဖွဲ့မဲ့ ဖြစ်သွားမည်)`, danger: true, okText: t('ဖျက်မည်') }))) return;
    try { await api.del(`/api/admin/groups/${g.id}`); toast(t('ဖျက်ပြီးပါပြီ')); load(); }
    catch (e) { toast(e.message, 'error'); }
  };

  return (
    <>
      <div className="row-between mb-4">
        <div>
          <div className="muted text-sm">{t('User အဖွဲ့များ — အဖွဲ့တစ်ခုချင်းစီကို ခွင့်ပြုချက် (permission) အစုအဝေး သတ်မှတ်နိုင်သည်။ User ကို အဖွဲ့နှင့် ချိတ်လိုက်လျှင် အဖွဲ့၏ ခွင့်ပြုချက်များ အားလုံး ရရှိမည်')}</div>
          <div className="text-xs muted" style={{ marginTop: 4 }}>{t('အဖွဲ့ ပြောင်းလဲမှုသည် အဖွဲ့ဝင် User များထံ ချက်ချင်း သက်ရောက်သည်')}</div>
        </div>
        <button className="btn btn-primary btn-sm" onClick={() => { setEditing(null); setShowForm(true); }}><IconPlus />{t('အဖွဲ့အသစ်')}</button>
      </div>
      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))', gap: 14 }}>
        {groups.map((g) => (
          <div key={g.id} className="card card-pad">
            <div className="row-between" style={{ gap: 8 }}>
              <div className="col" style={{ gap: 2, minWidth: 0 }}>
                <div className="bold" style={{ fontSize: 15 }}>{g.name}</div>
                {g.description && <div className="text-xs muted">{g.description}</div>}
              </div>
              <div className="row" style={{ gap: 5 }}>
                <button className="icon-btn" title={t("ပြင်မည်")} onClick={() => { setEditing(g); setShowForm(true); }}><IconEdit /></button>
                <button className="icon-btn danger" title={t("ဖျက်မည်")} onClick={() => del(g)}><IconTrash /></button>
              </div>
            </div>
            <div className="text-xs muted mt-2">
              <IconUsers /> {g.user_count} user · ခွင့်ပြုချက် {g.permissions?.length || 0} {t('ခု')}
            </div>
            <div className="row" style={{ gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
              {(g.permissions || []).slice(0, 7).map((p) => (
                <span key={p} className="badge" style={{ background: 'var(--brand-50)', color: 'var(--brand-700)', fontSize: 11 }}>{PERM_LABELS[p] || p}</span>
              ))}
              {(g.permissions || []).length > 7 && <span className="badge" style={{ fontSize: 11 }}>+{(g.permissions || []).length - 7}</span>}
              {!(g.permissions || []).length && <span className="text-xs muted">{t('ခွင့်ပြုချက် မသတ်မှတ်ရသေးပါ')}</span>}
            </div>
          </div>
        ))}
      </div>
      {!groups.length && (
        <div className="card card-pad empty">
          <IconUsers /><h3>{t('User အဖွဲ့ မရှိသေးပါ')}</h3>
          <p className="text-sm muted">{t('"အဖွဲ့အသစ်" ဖြင့် စတင်ပါ — ဥပမာ "အကျိုးဆောင်"၊ "စာရင်းစောင့်"၊ "ကြည့်ရန်သာ"')}</p>
        </div>
      )}
      <GroupFormModal open={showForm} onClose={() => setShowForm(false)} editing={editing} onSaved={() => { setShowForm(false); load(); }} />
    </>
  );
}

function GroupFormModal({ open, onClose, editing, onSaved }) {
  const { t } = useLang();
  const { toast } = useToast();
  const [form, setForm] = useState({ name: '', description: '', permissions: [] });
  useEffect(() => {
    if (open) setForm(editing
      ? { name: editing.name, description: editing.description || '', permissions: editing.permissions || [] }
      : { name: '', description: '', permissions: [] });
  }, [open, editing]);

  const togglePerm = (key) => setForm((f) => ({ ...f, permissions: f.permissions.includes(key) ? f.permissions.filter((p) => p !== key) : [...f.permissions, key] }));
  // ဖျက်ခြင်းဆိုင်ရာ ခွင့်ပြုချက်များ (adminOnly) ကို "အကုန်ဖွင့်" တွင် မထည့် — server ကလဲ admin မဟုတ်သူအတွက် ငြင်းထားသည်
  const setAll = (g, on) => {
    const grantable = g.perms.filter((p) => !p.adminOnly);
    setForm((f) => ({
      ...f,
      permissions: on
        ? [...new Set([...f.permissions, ...grantable.map((p) => p.key)])]
        : f.permissions.filter((p) => !g.perms.some((x) => x.key === p)),
    }));
  };

  const submit = async () => {
    if (!form.name.trim()) { toast('အဖွဲ့အမည် ထည့်ပါ', 'warning'); return; }
    try {
      if (editing) await api.put(`/api/admin/groups/${editing.id}`, { name: form.name, description: form.description, permissions: form.permissions });
      else await api.post('/api/admin/groups', form);
      toast(editing ? t('ပြင်ဆင်ပြီးပါပြီ') : t('အဖွဲ့ ဖန်တီးပြီးပါပြီ'));
      onSaved();
    } catch (e) { toast(e.message, 'error'); }
  };

  return (
    <Modal open={open} onClose={onClose} title={editing ? t('User အဖွဲ့ ပြင်ဆင်ရန်') : t('User အဖွဲ့ အသစ်')} size="lg"
      footer={<div className="row"><button className="btn btn-ghost" onClick={onClose}>{t('ပိတ်မည်')}</button><button className="btn btn-primary" onClick={submit}>{t('သိမ်းမည်')}</button></div>}>
      <div className="grid grid-2">
        <div className="field"><label>{t('အဖွဲ့အမည် *')}</label><input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder={t("ဥပမာ — အကျိုးဆောင်")} /></div>
        <div className="field"><label>{t('ဖော်ပြချက်')}</label><input className="input" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder={t("ဥပမာ — အိမ်ခြံမြေ စာရင်းသွင်းခြင်းနှင့် CRM အသုံးပြုသူများ")} /></div>
      </div>
      <div className="perm-editor" style={{ marginTop: 6 }}>
        <div className="perm-editor-title">{t('အဖွဲ့၏ ခွင့်ပြုချက်များ')}<span className="text-xs muted">{t('(အဖွဲ့ဝင် User အားလုံး ဤခွင့်ပြုချက်များ ရရှိမည်)')}</span></div>
        <PermissionsEditor perms={form.permissions} onToggle={togglePerm} onGroupAll={setAll} />
      </div>
      <div className="hint" style={{ marginTop: 10 }}>{t('သိမ်းလိုက်လျှင် အဖွဲ့ဝင် User များ၏ ခွင့်ပြုချက်များသို့ ချက်ချင်း သက်ရောက်မည် — အဖွဲ့ကို ပြောင်းလဲပြီးသည့်နောက် ဆက်သွားရန် "သိမ်းမည်" နှိပ်ပါ')}</div>
    </Modal>
  );
}

export function ResetModal({ user, onClose }) {
  const { t } = useLang();
  const { toast } = useToast();
  const [pw, setPw] = useState('');
  if (!user) return null;
  const submit = async () => {
    if (pw.length < 6) { toast(t('အနည်းဆုံး 6 လုံး'), 'warning'); return; }
    try { await api.post(`/api/admin/users/${user.id}/reset-password`, { password: pw }); toast(t('စကားဝှက် ပြန်သတ်မှတ်ပြီးပါပြီ')); onClose(); }
    catch (e) { toast(e.message, 'error'); }
  };
  return (      <Modal open onClose={onClose} title={`"${user.username}" ${t('စကားဝှက် ပြန်သတ်မှတ်ရန်')}`} size="sm"
      footer={<div className="row"><button className="btn btn-ghost" onClick={onClose}>{t('ပိတ်မည်')}</button><button className="btn btn-primary" onClick={submit}>{t('သတ်မှတ်မည်')}</button></div>}>
      <div className="field"><label>{t('စကားဝှက်အသစ်')}</label><input className="input" type="password" value={pw} onChange={(e) => setPw(e.target.value)} /></div>
    </Modal>
  );
}

/* ---------------- Brand (Logo & Company) / Settings (Units & Dropdowns) ---------------- */
// BrandTab နဲ့ SettingsTab နှစ်ခုလုံး အတူတူ form/actions ကို သုံးကြသည်
// ⚠️ OTP မရနိုင်သော အကောင့်များ — Admin သတိပေးချက်
// otp_enabled ဖွင့်ထားချိန်တွင် code ပို့စရာ လမ်း မရှိသော အကောင့်များသည် OTP မမေးဘဲ (စကားဝှက်ဖြင့်သာ) ဝင်ခွင့်ရသည် —
// ဒါကို ဖုံးထားမနေဘဲ ဤနေရာတွင် စာရင်းနှင့်တကွ ပြသည် (မူလက user ဘက်တွင် 400 dead-end error ဖြင့်သာ သိနိုင်ခဲ့သည်)
function OtpChannelWarning({ enabled }) {
  const { t } = useLang();
  const [info, setInfo] = useState(null);
  const [showList, setShowList] = useState(false);
  useEffect(() => {
    if (!enabled) { setInfo(null); return; }
    let alive = true;
    api.get('/api/admin/otp-channel-audit')
      .then((d) => { if (alive) setInfo(d); })
      .catch(() => { if (alive) setInfo(null); });
    return () => { alive = false; };
  }, [enabled]);
  if (!enabled || !info || !info.at_risk_count) return null;
  const ch = info.channels || {};
  const noChannel = (info.at_risk || []).filter((u) => u.skip_reason === 'no_delivery_channel');
  const roleExempt = (info.at_risk || []).filter((u) => String(u.skip_reason).startsWith('role:'));
  return (
    <div style={{ gridColumn: '1 / -1', marginTop: 10, background: '#fef3c7', color: '#92400e', border: '1px solid #fcd34d', borderRadius: 10, padding: '10px 14px' }}>
      <b>⚠️ {t('OTP မမေးဘဲ ဝင်ခွင့်ရသော အကောင့်')} — {info.at_risk_count} {t('ခု')}</b>
      <div className="hint" style={{ marginTop: 6, color: 'inherit' }}>
        {t('လမ်းကြောင်း အခြေအနေ')}: Email {ch.email ? '✅' : '✕'} · SMS {ch.sms ? '✅' : '✕'} · Telegram {ch.telegram ? '✅' : '✕'}
        {' · '}
        {noChannel.length > 0 && <>{t('code ပို့နိုင်သော လမ်း မရှိသော အကောင့်')} <b>{noChannel.length}</b>{t(' ခု — email/ဖုန်း ထည့်ပေးပါ (သို့) Email/SMS ဆက်တင် ဖွင့်ပါ')}</>}
        {noChannel.length > 0 && roleExempt.length > 0 && ' · '}
        {roleExempt.length > 0 && <>{t('ကုမ္ပဏီ/အကျိုးဆောင် + ဝယ်သူ/ငှားသူ')} <b>{roleExempt.length}</b>{t(' ခု — ရည်ရွယ်ချက်အတိုင်း OTP မမေးသည်')}</>}
      </div>
      <button className="btn btn-outline" style={{ marginTop: 8 }} onClick={() => setShowList((v) => !v)}>
        {showList ? t('စာရင်း ပိတ်မည်') : t('စာရင်း ကြည့်မည်')}
      </button>
      {showList && (
        <div className="table-wrap" style={{ marginTop: 10, maxHeight: 260, overflow: 'auto' }}>
          <table className="table">
            <thead>
              <tr><th>{t('အမည်')}</th><th>{t('အမျိုးအစား')}</th><th>Email / {t('ဖုန်း')}</th><th>{t('အကြောင်းရင်း')}</th></tr>
            </thead>
            <tbody>
              {info.at_risk.map((u) => (
                <tr key={u.id}>
                  <td>{u.full_name || u.username}<div className="text-xs muted">{u.username}</div></td>
                  <td><span className="badge" style={{ background: 'var(--surface-2)' }}>{u.role}</span></td>
                  <td className="text-xs">{u.email || '—'}<br />{u.phone || '—'}</td>
                  <td className="text-xs">{u.skip_reason === 'no_delivery_channel' ? t('code ပို့နိုင်သော လမ်း မရှိပါ') : t('role အရ OTP မမေးပါ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function useBrandForm() {
  const { t } = useLang();
  const { toast } = useToast();
  const { settings, refresh, setPersonalDark, setPersonalGlass } = useSettings();
  const fileRef = useRef(null);
  const [form, setForm] = useState({});
  const [dd, setDd] = useState(null); // dropdown စာရင်းများ (နောက်ဆုံးသိမ်းထားသော)
  // user က form ကို ပြင်ပြီးပြီလား — settings ပြောင်းလဲမှု (initial fetch ပြီးချိန် / refresh ပြီးနောက်)
  // က ရိုက်နေသော တန်ဖိုးကို ပြန်မစိုက်စေရန် (email ထည့်ပြီး သိမ်းလိုက်ပေမည့် ပျောက်နေခြင်း ပြဿနာ root cause)
  const formDirtyRef = useRef(false);
  const [logoColors, setLogoColors] = useState(null); // Logo မှ ရှာတွေ့သော အရောင်များ { primary, accent }
  // ကုမ္ပဏီ/ဆက်သွယ်ရန် သိမ်းရန် password အတည်ပြုချက် (Brand tab — အမြဲ မေးသည်)
  const [pwOpen, setPwOpen] = useState(false);
  const [pwBusy, setPwBusy] = useState(false);
  const [pwErr, setPwErr] = useState('');
  const [pwVal, setPwVal] = useState(''); // password modal input value (uncontrolled မလိုဘဲ state ဖြင့်)
  const pendingSaveRef = useRef(null); // password မှန်ပြီးမှ ဆက်လုပ်ရန် သိမ်းထားသော save options

  useEffect(() => {
    // form ကို full admin payload ရောက်မှသာ စိုက်သည် — public cache / brand cache (admin-သာ
    // fields မပါသော partial) မှ စိုက်မိလျှင် SMTP/email/ဆက်တင်များ ဗလာ ပေါ်ပြီး သိမ်းလျှင် ပျောက်နိုင်သည်
    if (!isFullSettings(settings)) return;
    // user ပြင်ထားသော ဖောင်ကို settings က ပြန်မစိုက်ပါ — fetch/refresh ပြီးချိန်တွင်
    // ရိုက်ထားသော တန်ဖိုး (ဥပမာ Notify Email) ပျောက်သွားပြီး အဟောင်း/ဗလာ ပြန်ဖြစ်နေခြင်း ကာကွယ်ရန်
    if (formDirtyRef.current) return;
    setForm({ ...settings });
    setDd(mergeDropdowns(settings.dropdown_options));
  }, [settings]);

  const set = (k, v) => {
    formDirtyRef.current = true;
    setForm((f) => ({ ...f, [k]: v }));
  };

  // opts.skipGuard = true ဆိုလျှင် password အတည်ပြုချက် မလို — အသွင်အပြင် သိမ်းချက်များ (Theme/ဖောင့်/လိုဂို) အတွက်သာ သုံးသည်
  // opts.requirePassword = true ဆိုလျှင် — အမြဲ password မေးမည် (ကုမ္ပဏီ/ဆက်သွယ်ရန် သိမ်းချက်)
  const save = async (opts = {}) => {
    if (opts.requirePassword) {
      pendingSaveRef.current = opts;
      setPwErr(''); setPwVal('');
      setPwOpen(true);
      return; // password မှန်မှ အောက်က doSave ကို ဆက်ခေါ်သည်
    }
    await doSave(opts);
  };

  const doSave = async (opts = {}) => {
    try {
      // dropdown_options ကို ဤ save မှ ဖယ်ထား — ၎င်းကို saveDropdowns ကသာ ရေးသည်
      // (မဟုတ်ပါက စနစ်ဆက်တင် သိမ်းလိုက်တိုင်း dropdown ပြင်ချက်ဟောင်း ပြန်ပြောင်းသွားနိုင်သည်)
      const body = { ...form };
      delete body.dropdown_options;
      // logo_data/logo_mime ကို logo upload endpoint (/api/settings/logo) ကသာ စီမံသည် —
      // full-form save တိုင်း base64 logo ပြန်မပို့ရန် ဖယ်ထား (payload ကြီးခြင်း ရှောင်)
      delete body.logo_data;
      delete body.logo_mime;
      // skipGuard ကို caller သတ်မှတ်သည့်အတိုင်း လိုက်နာသည် —
      // ကုမ္ပဏီ/ဆက်သွယ်ရန် (password modal ဖြင့် စစ်ပြီးသား) မှ skipGuard:true ·
      // SettingsTab (စနစ်ဆက်တင်) မှ global guard အတိုင်း ကျန်သည်
      const result = await api.put('/api/settings', body, { skipGuard: !!opts.skipGuard });
      const telegramWebhookStatus = result.telegramWebhook || null;
      if (telegramWebhookStatus && !telegramWebhookStatus.ok) {
        toast(`⚠️ Telegram webhook မှတ်ပုံတင်၍ မရပါ: ${result.telegramWebhook.error}`, 'error');
      } else {
        toast(t('ဆက်တင်များ သိမ်းပြီးပါပြီ'));
      }
      refresh();
    } catch (e) { toast(e.message, 'error'); }
  };

  // Brand tab ၏ password modal — ကုမ္ပဏီ/ဆက်သွယ်ရန် သိမ်းရန် အမြဲ အတည်ပြုသည်
  const confirmPwSubmit = async (e) => {
    e?.preventDefault();
    if (!pwVal || pwBusy) return;
    setPwBusy(true); setPwErr('');
    try {
      await api.post('/api/auth/verify-password', { password: pwVal });
      const opts = pendingSaveRef.current || {};
      pendingSaveRef.current = null;
      setPwOpen(false);
      // ဤဘက်တွင် password စစ်ပြီးသားဖြစ်၍ global guard ထပ်မမေးရန် skipGuard:true
      await doSave({ ...opts, skipGuard: true });
    } catch (er) {
      setPwErr(er.message || t('စကားဝှက် မမှန်ပါ'));
      setPwVal('');
    } finally { setPwBusy(false); }
  };

  const confirmPwCancel = () => { setPwOpen(false); pendingSaveRef.current = null; };

  // Test email — ဖောင်ထဲက တန်ဖိုးများဖြင့် စမ်းပို့ (သိမ်းမထားဘဲလဲ ရသည်)
  const testEmail = async () => {
    try {
      const res = await api.post('/api/settings/test-email', { ...form });
      toast(res.message || t('Test email ပို့ပြီးပါပြီ'));
    } catch (e) { toast(e.message, 'error'); }
  };

  const uploadLogo = async (file) => {
    const fd = new FormData();
    fd.append('file', file);
    try {
      // Logo သည် အသွင်အပြင် ဆက်တင်ဖြစ်သောကြောင့် password မလို
      const res = await api.upload('/api/settings/logo', fd, { skipGuard: true });
      setForm((f) => ({ ...f, logo: res.logo }));
      toast(t('လိုဂို တင်ပြီးပါပြီ'));
      // Logo ၏ အရောင်များကို ဖတ်၍ swatch များအဖြစ် ပြသည် — Theme ကို မပြောင်းပါ
      // (အရောင်ချိန်းချင်မှ အောက်က "Logo မှ အရောင်ယူမည်" သို့မဟုတ် swatch ကို နှိပ်ရမည်)
      try {
        const img = await loadImage(res.logo);
        const colors = await extractColorsFromImage(img);
        setLogoColors(colors);
        if (!colors) {
          toast('Logo ထဲမှာ ရောင်စုံ မတွေ့ပါ — အရောင်ချိန်းချင်လျှင် အောက်က အရောင်ချိန်များဖြင့် ကိုယ်တိုင် ချိန်နိုင်သည်', 'warning');
        }
      } catch { /* ပုံဖတ်၍မရပါ — swatch မပြပါ */ }
      refresh();
    } catch (e) { toast(e.message, 'error'); }
  };

  // Theme အရောင်ချိန်ခြင်း (Logo မှ ယူခြင်း / swatch / preset) သည် အသွင်အပြင် ဆက်တင်သာဖြစ်သောကြောင့် password အတည်ပြုချက် မလိုအပ်ပါ
  const saveColors = async (primary, accent) => {
    // functional update သုံး — uploadLogo က သိမ်းထားလိုက်သော logo ကို မဖျက်စေရန်
    // (အရင်က { ...form } က stale ဖြစ်နေသော form ကို ပြန်စိုက်မိ၍ logo ပျောက်နိုင်သည်)
    setForm((f) => ({ ...f, primary_color: primary, accent_color: accent }));
    applyThemeVars(document.documentElement, primary, accent);
    try {
      await api.put('/api/settings', { primary_color: primary, accent_color: accent }, { skipGuard: true });
      toast(t('Theme အရောင် ချိန်းပြီးပါပြီ — App တစ်ခုလုံး ချက်ချင်း ပြောင်းသွားပါပြီ'));
    } catch (e) { toast(e.message, 'error'); }
  };

  // မြေပုံ marker အရောင်များကို သီးသန့် သိမ်း — ကျန်ဆက်တင်များကို မထိပါ (hex စစ်ပြီးမှ)
  const saveMarkerColors = async () => {
    const keys = ['marker_color_sale', 'marker_color_rent', 'marker_color_both'];
    for (const k of keys) {
      const v = form[k];
      if (v && !isHex(v)) { toast('အရောင် ပုံစံမမှန်ပါ — #RRGGBB (ဥပမာ #16a34a) ပုံစံဖြင့် ရိုက်ပါ (' + k + ')', 'error'); return; }
    }
    try {
      const body = {};
      keys.forEach((k) => { body[k] = form[k] || null; });
      await api.put('/api/settings', body);
      toast(t('မြေပုံ marker အရောင်များ သိမ်းပြီးပါပြီ — Admin & Website မြေပုံများ ချက်ချင်း ပြောင်းသွားပါပြီ'));
      refresh();
    } catch (e) { toast(e.message, 'error'); }
  };

  const applyThemeFromLogo = async () => {
    if (!form.logo) { toast('အရင်ဆုံး လိုဂိုတင်ပါ', 'warning'); return; }
    try {
      const img = await loadImage(form.logo);
      const colors = await extractColorsFromImage(img);
      if (!colors) { toast('အရောင်ယူလို့မရပါ — လိုဂိုထဲမှာ ရောင်စုံပါဖို့လိုပါတယ်', 'warning'); return; }
      setLogoColors(colors);
      await saveColors(colors.primary, colors.accent);
    } catch {
      toast('ပုံဖတ်လို့မရပါ', 'error');
    }
  };

  // Logo မှ ရှာတွေ့သော အရောင်တစ်ခုကို Theme အဖြစ် ချိန်ရန် (ကျန် အရောင်ကို မပြောင်း)
  const applyLogoColor = async (hex, role) => {
    const primary = role === 'accent' ? (form.primary_color || '#007a2d') : hex;
    const accent = role === 'accent' ? hex : (form.accent_color || '#ef4444');
    await saveColors(primary, accent);
  };

  const applyPreset = async (t) => {
    await saveColors(t.primary, t.accent);
  };

  const applyFont = async (v) => {
    set('font_family', v);
    document.documentElement.style.setProperty('--app-font', FONT_STACKS[v] || FONT_STACKS.pyidaungsu);
    try {
      // ဖောင့်သည် အသွင်အပြင် ဆက်တင်ဖြစ်သောကြောင့် password မလို
      await api.put('/api/settings', { font_family: v }, { skipGuard: true });
      toast(t('Font ပြောင်းပြီးပါပြီ — Admin ရော Website ရော ချက်ချင်း သက်ရောက်ပါပြီ'));
    } catch (e) { toast(e.message, 'error'); }
  };

  // ငွေပမာဏ ပြသယူနစ် (သိန်း/သန်း/ကုဋေ) — ရွေးတာနဲ့ တစ်စနစ်လုံး ချက်ချင်း သက်ရောက်ပြီး သိမ်းသည်
  const applyMoneyUnit = async (v) => {
    set('money_unit', v);
    setMoneyUnit(v);
    try {
      // ငွေပမာဏ ပြသယူနစ်သည် ဖော်ပြမှု ဆက်တင်ဖြစ်သောကြောင့် password မလို
      await api.put('/api/settings', { money_unit: v }, { skipGuard: true });
      toast(t('ငွေပမာဏ ယူနစ် ပြောင်းပြီးပါပြီ — Dashboard / ဇယား / ကတ်များ အကုန် ချက်ချင်း သက်ရောက်ပါပြီ'));
    } catch (e) { toast(e.message, 'error'); }
  };

  // Logo နောက်ခံအရောင် — ချက်ချင်း ကြိုကြည့်နိုင်ရန် CSS var ပါ ချက်ချင်းပြောင်းပေး
  const applyLogoBg = (v) => {
    set('logo_bg', v);
    document.documentElement.style.setProperty('--logo-bg', v || 'transparent');
  };

  // Logo ပုံသဏ္ဍာန် / အရွယ်အစား / padding — ချက်ချင်း ကြိုကြည့်နိုင်ရန် CSS var များကိုပါ ချက်ချင်းပြောင်းပေး
  const applyLogoStyle = (k, v) => {
    set(k, v);
    const root = document.documentElement;
    if (k === 'logo_shape') {
      root.style.setProperty('--logo-radius', v === 'circle' ? '50%' : v === 'square' ? '0px' : '22%');
    } else if (k === 'logo_size') {
      root.style.setProperty('--logo-size', `${parseFloat(v) || 40}px`);
    } else if (k === 'logo_padding') {
      root.style.setProperty('--logo-padding', `${Math.max(0, parseFloat(v) || 0)}px`);
    }
  };

  // item တစ်ခုခု ထည့်/ဖျက်လိုက်တိုင်း dd အရာဝတ္ထုထဲက စာရင်းတစ်ခုသာ ပြောင်း (ကျန်စာရင်းများ မပျက်စေရန်)
  const setDdList = (k, arr) => setDd((d) => ({ ...d, [k]: arr }));

  // dropdown စာရင်းများကို သိမ်း — JSON အဖြစ် settings ထဲ ထည့်ပြီး ချက်ချင်း သက်ရောက်စေသည်
  const saveDropdowns = async () => {
    try {
      await api.put('/api/settings', { dropdown_options: JSON.stringify(dd) });
      toast(t('Unit စာရင်းများ သိမ်းပြီးပါပြီ — ချက်ချင်း သက်ရောက်ပါပြီ'));
      refresh();
    } catch (e) { toast(e.message, 'error'); }
  };

  // Website အကျယ် — အသွင်အပြင် ဆက်တင်ဖြစ်သောကြောင့် password မလို — ရွေးတာနဲ့ ချက်ချင်း သိမ်း/သက်ရောက်
  const applySiteWidth = async (v) => {
    set('site_width', v);
    try {
      await api.put('/api/settings', { site_width: v }, { skipGuard: true });
      toast(t('Website အကျယ် ပြောင်းပြီးပါပြီ — Website မှာ ချက်ချင်း သက်ရောက်ပါပြီ'));
      refresh();
    } catch (e) { toast(e.message, 'error'); }
  };

  // Water Glass Effect (macOS/iOS ပုံစံ) — အသွင်အပြင်ဆက်တင်ဖြစ်၍ password မလို — ဖွင့်/ပိတ် ချက်ချင်း သက်ရောက်သည်
  const applyGlassEffect = async (on) => {
    const v = on ? '1' : '0';
    set('glass_effect', v);
    // စနစ်ဆက်တင် ပြောင်းလိုက်လျှင် ကိုယ်ပိုင်ရွေးချယ်မှုကို ရှင်း — ပြောင်းမှု မမြင်ရဘဲ နေမည့် အခြေအနေ မဖြစ်စေရန်
    if (setPersonalGlass) setPersonalGlass(null);
    document.documentElement.classList.toggle('glass-mode', on);
    try {
      await api.put('/api/settings', { glass_effect: v }, { skipGuard: true });
      toast(on ? t('✨ Glass Effect ဖွင့်ပြီးပါပြီ — Login / Admin / Website / Modal များတွင် ချက်ချင်း သက်ရောက်ပါပြီ') : t('Glass Effect ပိတ်ပြီးပါပြီ'));
      refresh();
    } catch (e) { toast(e.message, 'error'); }
  };

  // Glass blur အား (px) — သိမ်းချက် (အသွင်အပြင်ဆက်တင်ဖြစ်၍ password မလို)
  const applyGlassBlur = async (v) => {
    set('glass_blur', v);
    document.documentElement.style.setProperty('--glass-blur', `${parseFloat(v) || 12}px`);
    try {
      await api.put('/api/settings', { glass_blur: String(parseFloat(v) || 12) }, { skipGuard: true });
      toast(t('Glass blur အား သိမ်းပြီးပါပြီ — ချက်ချင်း သက်ရောက်ပါပြီ'));
      refresh();
    } catch (e) { toast(e.message, 'error'); }
  };

  // Dark Mode (အမှောင်ပုံစံ) — အသွင်အပြင်ဆက်တင်ဖြစ်၍ password မလို — ဖွင့်/ပိတ် ချက်ချင်း သက်ရောက်သည်
  const applyDarkMode = async (on) => {
    const v = on ? '1' : '0';
    set('dark_mode', v);
    // စနစ်ဆက်တင် ပြောင်းလိုက်လျှင် ကိုယ်ပိုင်ရွေးချယ်မှုကို ရှင်း — ပြောင်းမှု မမြင်ရဘဲ နေမည့် အခြေအနေ မဖြစ်စေရန်
    if (setPersonalDark) setPersonalDark(null);
    document.documentElement.classList.toggle('dark-mode', on);
    try {
      await api.put('/api/settings', { dark_mode: v }, { skipGuard: true });
      toast(on ? t('🌙 Dark Mode ဖွင့်ပြီးပါပြီ — Admin ရော Website ရော ချက်ချင်း သက်ရောက်ပါပြီ') : t('Dark Mode ပိတ်ပြီးပါပြီ — မူလအလင်းပုံစံ ပြန်ဖြစ်ပါပြီ'));
      refresh();
    } catch (e) { toast(e.message, 'error'); }
  };

  // ဓာတ်ပုံ watermark ဖွင့်/ပိတ် — Website ပုံပြချိန် ထောင့်မှာ logo ပြ + Download ချိန်တွင် ဖိုင်ထဲ ထည့်
  // (upload ချိန်တွင် ဖိုင်ထဲ မရိုက်တော့ပါ — မူရင်းပုံ သန့်သန့် သိမ်းသည်)
  const applyWatermark = async (on) => {
    const v = on ? '1' : '0';
    set('photo_watermark', v);
    try {
      await api.put('/api/settings', { photo_watermark: v }, { skipGuard: true });
      toast(on ? t('💧 ဓာတ်ပုံ watermark ဖွင့်ပြီးပါပြီ — ပုံပြချိန်/Download ချိန်တွင် logo ပါမည်') : t('💧 ဓာတ်ပုံ watermark ပိတ်ပြီးပါပြီ — ပုံပြချိန်/Download ချိန်တွင် logo မပါတော့ပါ'));
      refresh();
    } catch (e) { toast(e.message, 'error'); }
  };

  return { settings, form, set, dd, setDdList, save, testEmail, uploadLogo, saveColors, applyThemeFromLogo, applyLogoColor, applyPreset, applyFont, applyMoneyUnit, applySiteWidth, applyGlassEffect, applyGlassBlur, applyDarkMode, applyWatermark, applyLogoBg, applyLogoStyle, saveDropdowns, saveMarkerColors, fileRef, logoColors, pwOpen, pwBusy, pwErr, pwVal, setPwVal, confirmPwSubmit, confirmPwCancel };
}

/* ---------------- အမှတ်တံဆိပ် (Logo & Company အချက်အလက်) ---------------- */
function BrandTab() {
  const { t } = useLang();
  const h = useBrandForm();
  const { settings, form, set, save, uploadLogo, saveColors, applyThemeFromLogo, applyLogoColor, applyWatermark, applyLogoBg, applyLogoStyle, fileRef, logoColors, pwOpen, pwBusy, pwErr, pwVal, setPwVal, confirmPwSubmit, confirmPwCancel } = h;
  if (!isFullSettings(settings)) return <PageSkeleton variant="form" />;

  return (
    <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', alignItems: 'start' }}>
      <div className="col" style={{ gap: 16 }}>
        <div className="card card-pad">
          <div className="card-title"><span className="s-icon">🏢</span>{t('ကုမ္ပဏီ အချက်အလက်')}</div>
          <div className="grid grid-2">
            <div className="field"><label>{t('ကုမ္ပဏီအမည်')}</label><input className="input" value={form.company_name || ''} onChange={(e) => set('company_name', e.target.value)} placeholder={t("ဥပမာ — မြစိမ်း အိမ်ခြံမြေ အကျိုးဆောင်")} /></div>
            <div className="field"><label>Tagline</label><input className="input" value={form.tagline || ''} onChange={(e) => set('tagline', e.target.value)} placeholder={t("ဥပမာ — ယုံကြည်စိတ်ချရသော အိမ်ခြံမြေဝန်ဆောင်မှု")} /></div>
          </div>
          {/* About စာသား — သီးသန့် "About စာမျက်နှာ" (sidebar → Website → About စာမျက်နှာ) တွင် စီမံသည် (ဤနေရာတွင် မပါ — နှစ်နေရာ ထပ်နေမှု ရှောင်ရန်) */}
          {/* Brand Hero — Website Home ရှေ့ဆုံးတွင် ကုမ္ပဏီအမည် + logo + tagline ထင်ရှားစွာ ပြရန် */}
          <label className="row" style={{ gap: 10, alignItems: 'center', marginTop: 14, cursor: 'pointer' }}>
            <input type="checkbox" checked={String(form.brand_hero) === '1'}
              onChange={(e) => set('brand_hero', e.target.checked ? '1' : '0')}
              style={{ width: 17, height: 17, accentColor: 'var(--brand)' }} />
            <span style={{ fontWeight: 600 }}>{t('🌟 Website ရှေ့ဆုံးတွင် ကုမ္ပဏီ brand ထင်ရှားစွာ ပြရန်')}</span>
          </label>
          <div className="hint mt-1">{t('ဖွင့်ထားလျှင် Home page ရဲ့ ထိပ်ဆုံးမှာ ကုမ္ပဏီအမည် + လိုဂို + tagline ကို ကြီးကြီးမားမား ပြသမည် (Customer View ဖြင့် ကြည့်၍ စစ်နိုင်သည်)')}</div>
        </div>

        <div className="card card-pad">
          <div className="card-title"><span className="s-icon">📞</span>{t('ဆက်သွယ်ရန် အချက်အလက်')}</div>
          <SocialEditor rows={CONTACT_ROWS} form={form} set={set} />
          <div className="hint mt-2">{t('ဖုန်းနံပါတ် ၃ လုံးအထိ ထည့်နိုင်သည် — ဖြည့်ထားသော နံပါတ်များသာ Website တွင် ပြမည်')}</div>
          <div className="hint mt-2">{t('Website (Customer View) မှာ ဤအချက်အလက်များကို ပြသပေးပါမည် — သိမ်းပြီးတာနဲ့ ချက်ချင်း အကျိုးသက်ရောက်သည်')}</div>
        </div>

        <div className="card card-pad">
          <div className="card-title"><span className="s-icon">🌐</span> {t('ဆိုရှယ်မီဒီယာ')}
            <span className="text-xs muted" style={{ fontWeight: 400, marginLeft: 8 }}>{t('— ဖြည့်ထားသည့် ချန်နယ်များသာ Website တွင် ပြမည်')}</span>
          </div>
          <SocialEditor rows={COMPANY_SOCIAL_ROWS} form={form} set={set} />

          {/* ဆိုရှယ်မီဒီယာ live preview — ရိုက်လိုက်တာနဲ့ Website footer ပုံစံ ချက်ချင်း မြင်ရမည် (သိမ်းစရာမလို) */}
          <div className="social-preview">
            <div className="social-preview-title">👁️ အကြိုကြည့်ရှုမှု — Website footer တွင် ဤအတိုင်း ပေါ်မည်
              <span className="text-xs muted" style={{ fontWeight: 400 }}>{t('(ဖြည့်လိုက်တာနဲ့ ချက်ချင်း ပြောင်းသည်)')}</span>
            </div>
            <div className="social-preview-body">
              <SocialLinks s={form} socialOnly />
              {!form.whatsapp && !form.viber && !form.telegram && !form.facebook && !form.instagram && !form.linkedin && !form.x && !form.tiktok && !form.youtube && !form.website && (
                <div className="text-xs muted">{t('ဘာမှ မထည့်ရသေးပါ — ချန်နယ်တစ်ခုခု ဖြည့်လိုက်တာနဲ့ ဤနေရာတွင် ပေါ်လာမည်')}</div>
              )}
            </div>
          </div>
        </div>

        <div className="card card-pad" style={{ border: '1px dashed var(--border-2)', background: 'var(--surface-2)' }}>
          <div className="row" style={{ gap: 10, justifyContent: 'space-between', flexWrap: 'wrap' }}>
            <div className="text-sm muted">{t('ကုမ္ပဏီ/ဆက်သွယ်ရန် ပြောင်းလဲမှုများကို သိမ်းရန်')}<span className="text-xs">{t('(🔒 စကားဝှက် ပြန်အတည်ပြုရန် လိုအပ်သည်)')}</span></div>
            <button className="btn btn-primary" onClick={() => save({ requirePassword: true })}>{t('💾 သိမ်းမည်')}</button>
          </div>
        </div>
      </div>

      {/* ကုမ္ပဏီ/ဆက်သွယ်ရန် သိမ်းရန် — password အတည်ပြုချက် (အမြဲ မေးသည်) */}
      <Modal open={pwOpen} onClose={confirmPwCancel} title={t("🔒 လုံခြုံရေး အတည်ပြုချန်")} size="sm">
        <div className="col" style={{ gap: 12 }}>
          <p className="text-sm muted">{t('ကုမ္ပဏီ/ဆက်သွယ်ရန် အချက်အလက် ပြောင်းလဲမှုကို သိမ်းရန် —')}<b>{t('သင့်စကားဝှက်')}</b>{t('ကို ပြန်ထည့်ပါ။ (မှတ်တမ်းအတွက် ဤလုပ်ဆောင်ချက်ကို မှတ်တမ်းတင်ပါမည်)')}</p>
          <form onSubmit={confirmPwSubmit}>
            <input className="input mono" type="password" autoFocus placeholder={t("စကားဝှက်")}
              value={pwVal} onChange={(e) => setPwVal(e.target.value)} autoComplete="current-password" />
            {pwErr && <div className="text-sm" style={{ color: 'var(--danger-readable)', marginTop: 8 }}>⚠️ {pwErr}</div>}
            <div className="row" style={{ gap: 8, marginTop: 16, justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-ghost" onClick={confirmPwCancel}>{t('မလုပ်တော့ပါ')}</button>
              <button type="submit" className="btn btn-primary" disabled={pwBusy}>{pwBusy ? t('စစ်နေသည်…') : t('✅ အတည်ပြုပြီး သိမ်းမည်')}</button>
            </div>
          </form>
        </div>
      </Modal>

      <div className="col" style={{ gap: 16 }}>
        <div className="card card-pad">
          <div className="card-title"><span className="s-icon">🎨</span>{t('အမှတ်တံဆိပ် (Logo & အရောင်)')}</div>
          <div className="row mb-3" style={{ gap: 14 }}>
            <div className="login-logo" style={{ margin: 0, boxShadow: 'var(--shadow-sm)', border: '1px solid var(--border)' }}>
              {form.logo ? <img src={form.logo} alt="logo" /> : <img src="/icons/umtk-logo.png" alt="UMTK Real Estate" />}
            </div>
            <div className="col" style={{ alignItems: 'flex-start' }}>
              <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                <button className="btn btn-outline btn-sm" onClick={() => fileRef.current?.click()}>{t('လိုဂို အသစ် တင်ရန်')}</button>
                <button className="btn btn-accent btn-sm" onClick={applyThemeFromLogo} title={t("လိုဂိုထဲက အရောင်တွေကို ဖတ်ပြီး Theme ချိန်ပေးမည်")}>
                  🎨 Logo မှ အရောင်ယူမည်
                </button>
              </div>
              <input ref={fileRef} type="file" hidden accept="image/*" onChange={(e) => e.target.files[0] && uploadLogo(e.target.files[0])} />
              <span className="text-xs muted">{t('PNG/JPG/SVG — သေးသေးလေး သုံးပါ')}</span>
            </div>
          </div>

          {/* Logo မှ ရှာတွေ့သော အရောင်များ — နှိပ်ရုံဖြင့် Theme ချိန်နိုင် */}
          {logoColors && (
            <div className="logo-swatches">
              <div className="logo-swatches-title">{t('🎨 Logo မှ ရှာတွေ့သော အရောင်များ — နှိပ်ရုံဖြင့် Theme ချိန်မည်')}</div>
              <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                <button className="swatch-btn" onClick={() => applyLogoColor(logoColors.primary, 'primary')}
                  title={`အဓိကအရောင်အဖြစ် သုံးမည် — ${logoColors.primary}`}>
                  <span className="swatch" style={{ background: logoColors.primary }} />
                  <span className="swatch-label">{t('အဓိက')}</span>
                  <span className="swatch-hex mono">{logoColors.primary}</span>
                </button>
                <button className="swatch-btn" onClick={() => applyLogoColor(logoColors.accent, 'accent')}
                  title={`အထူးအရောင်အဖြစ် သုံးမည် — ${logoColors.accent}`}>
                  <span className="swatch" style={{ background: logoColors.accent }} />
                  <span className="swatch-label">{t('အထူး')}</span>
                  <span className="swatch-hex mono">{logoColors.accent}</span>
                </button>
                {['100', '600', '700', '800'].map((sh) => {
                  const c = deriveShades(logoColors.primary)[sh];
                  return (
                    <button key={sh} className="swatch-btn" onClick={() => applyLogoColor(c, 'primary')}
                      title={`အဓိက၏ ${sh === '100' ? t('ဖျော့သောအရောင်') : t('ရင့်သောအရောင်')} — ${c}`}>
                      <span className="swatch" style={{ background: c }} />
                      <span className="swatch-label">{sh === '100' ? t('ဖျော့') : sh === '600' ? t('သာမန်') : sh === '700' ? t('ရင့်') : t('အရင့်')}</span>
                      <span className="swatch-hex mono">{c}</span>
                    </button>
                  );
                })}
              </div>
              <div className="hint" style={{ marginTop: 8 }}>{t('Logo တင်ခြင်းက Theme အရောင် မပြောင်းပါ — အရောင်ချိန်းလိုလျှင် ဤ swatch များ သို့မဟုတ် အပေါ်က "🎨 Logo မှ အရောင်ယူမည်" ခလုတ်ကို နှိပ်မှသာ ချိန်းမည်')}</div>
            </div>
          )}

          <div className="field" style={{ marginTop: 14 }}>
            <label>{t('Logo နောက်ခံအရောင် (transparent PNG အတွက်)')}</label>
            <div className="row" style={{ gap: 8 }}>
              <input type="color" value={isHex(form.logo_bg) ? form.logo_bg : '#ffffff'}
                onChange={(e) => applyLogoBg(e.target.value)} style={{ width: 48, height: 36, border: '1px solid var(--border)', borderRadius: 8, cursor: 'pointer' }} aria-label={t('Logo နောက်ခံအရောင်')} />
              <input className="input" value={form.logo_bg || ''} onChange={(e) => applyLogoBg(e.target.value)} placeholder="#ffffff" />
              <button className="btn btn-outline btn-sm" style={{ whiteSpace: 'nowrap' }}
                onClick={() => applyLogoBg('')} title={t("နောက်ခံမထားပါ — ပွင့်လင်းသွားမည်")}>
                Transparent
              </button>
            </div>
            <div className="hint">{t('Logo က background ပွင့်လင်းနေလျှင် ဤအရောင်ကို နောက်ခံထားပေးမည် — Admin, Login, Website, PDF အကုန်သက်ရောက်သည် (ချက်ချင်း ကြိုကြည့်နိုင်ပြီး "သိမ်းမည်" နှိပ်မှ သိမ်းသည်)')}</div>
          </div>

          <div className="grid grid-2">
            <div className="field">
              <label>{t('Logo ပုံသဏ္ဍာန်')}</label>
              <SearchableSelect options={[{ value: 'rounded', label: t('အနားဝိုင်း (Rounded)') }, { value: 'square', label: t('စတုရန်း (Square)') }, { value: 'circle', label: t('စက်ဝိုင်း (Circle)') }]} value={form.logo_shape || 'rounded'} onChange={(v) => applyLogoStyle('logo_shape', v)} placeholder={t("Logo ပုံသဏ္ဍာန်")} />
            </div>
            <div className="field">
              <label>{t('Logo + ကုမ္ပဏီအမည် + Tagline ချိန်ညှိမှု (Alignment)')}</label>               <SearchableSelect options={[{ value: 'left', label: t('ဘယ်ဘက် (Left)') }, { value: 'center', label: t('အလယ် (Center)') }]} value={form.brand_align || 'center'} onChange={(v) => { set('brand_align', v); const c = v === 'center'; document.documentElement.style.setProperty('--brand-align', c ? 'center' : 'flex-start'); document.documentElement.style.setProperty('--brand-align-text', c ? 'center' : 'left'); }} placeholder={t("ချိန်ညှိမှု")} />
              <div className="hint">{t('Sidebar မှာ ကုမ္ပဏီအမှတ်တံဆိပ် (logo + အမည် + tagline) ၏ ချိန်ညှိမှု — font အရွယ် ကြီးလဲ မလွဲအောင် column ပုံစံ ဖြစ်သည် (Login ကတ်ကတော့ အလယ်တည့်တည့် အတိုင်းပဲ)')}</div>
            </div>
            <div className="field">
              <label>{t('Logo အရွယ်အစား:')}<b>{parseFloat(form.logo_size) || 40}px</b></label>
              <input type="range" min="24" max="120" step="2" value={parseFloat(form.logo_size) || 40}
                onChange={(e) => applyLogoStyle('logo_size', e.target.value)} style={{ width: '100%' }} aria-label={t('Logo အရွယ်အစား')} />
            </div>
            <div className="field">
              <label>{t('Logo အတွင်း Padding:')}<b>{Math.max(0, parseFloat(form.logo_padding) || 0)}px</b></label>
              <input type="range" min="0" max="40" step="1" value={Math.max(0, parseFloat(form.logo_padding) || 0)}
                onChange={(e) => applyLogoStyle('logo_padding', e.target.value)} style={{ width: '100%' }} aria-label={t('Logo အတွင်း Padding')} />
            </div>
          </div>
          <div className="hint">{t('ပုံသဏ္ဍာန်/အရွယ်အစား/padding ပြောင်းတာနဲ့ Admin (sidebar + login) ရော Website (အပေါ်ဘား + ဆက်သွယ်ရန်) ရော PDF မှာပါ ချက်ချင်း သက်ရောက်သည် — "သိမ်းမည်" နှိပ်မှ သိမ်းသည်')}</div>
        </div>

        <div className="card card-pad">
          <div className="card-title"><span className="s-icon">💧</span>{t('ဓာတ်ပုံ Watermark')}</div>
          <label className="row" style={{ gap: 8, cursor: 'pointer', alignItems: 'center' }}>
            <input type="checkbox" checked={String(form.photo_watermark ?? '1') !== '0'}
              onChange={(e) => applyWatermark(e.target.checked)} style={{ width: 17, height: 17, accentColor: 'var(--brand)' }} />
            <b>{t('Company Logo watermark — ပုံပြ + Download ချိန်တွင် ထည့်ရန်')}</b>
          </label>
          <div className="hint" style={{ marginTop: 6 }}>{t('တင်ထားသော မူရင်းပုံသည် သန့်ရှင်းနေသည် — Website ပုံပြချိန် ထောင့်မှာ logo ပြ + Download ဆွဲချိန်တွင် ဖိုင်ထဲ ထည့်ပေးမည် (Banner စသည်ဖြင့် logo ဖြတ်မခံရအောင်) · Download အောက်ခြေ contact strip ၏ စာလုံးအရွယ်နှင့် နောက်ခံထူမှုကို အောက်နားက "PDF Watermark" slider များက အတူ ချိန်ပေးသည်')}</div>
          {/* ထောင့် logo watermark ၏ ထူမှု — Download ဖိုင်ထဲ ရိုက်တဲ့ အပေါ်ညာဘက်ထောင့် logo ကို ချိန်သည် */}
          <div className="row" style={{ gap: 18, marginTop: 12, flexWrap: 'wrap', alignItems: 'center' }}>
            <label className="col" style={{ gap: 4, alignItems: 'flex-start' }}>
              <span className="text-sm" style={{ fontWeight: 600 }}>{t('ထောင့် Logo ထူမှု — Download (Opacity)')}</span>
              <div className="row" style={{ gap: 8, alignItems: 'center' }}>
                <input type="range" min="10" max="100" step="1"
                  value={Math.round((parseFloat(form.photo_watermark_opacity) || 100) * 100)}
                  onChange={(e) => {
                    const v = (Number(e.target.value) / 100).toFixed(2);
                    set('photo_watermark_opacity', v);
                    api.put('/api/settings', { photo_watermark_opacity: v }, { skipGuard: true }).catch(() => {});
                  }}
                  style={{ width: 140, accentColor: 'var(--brand)' }} aria-label={t('ထောင့် Logo ထူမှု (Download)')} />
                <span className="mono text-sm">{Math.round((parseFloat(form.photo_watermark_opacity) || 100) * 100)}%</span>
              </div>
            </label>
          </div>
          <div className="hint" style={{ marginTop: 6 }}>{t('📸 Photo download ၏ အပေါ်ညာဘက်ထောင့် logo watermark ထူမှုကို ဤ slider ဖြင့် ချိန်သည် (100% = မူလပုံစံ) — Website ပေါ်က အပေါ်ယံ logo ပြပုံကို မပြောင်းပါ')}</div>
        </div>

        <div className="card card-pad">
          <div className="card-title"><span className="s-icon">📄</span>{t('PDF Watermark')}</div>
          <label className="row" style={{ gap: 8, cursor: 'pointer', alignItems: 'center' }}>
            <input type="checkbox" checked={String(form.pdf_watermark ?? '1') !== '0'}
              onChange={(e) => {
                const v = e.target.checked ? '1' : '0';
                set('pdf_watermark', v);
                api.put('/api/settings', { pdf_watermark: v }, { skipGuard: true }).catch(() => {});
                toast(e.target.checked ? t('📄 PDF watermark ဖွင့်ပြီးပါပြီ') : t('📄 PDF watermark ပိတ်ပြီးပါပြီ'));
              }} style={{ width: 17, height: 17, accentColor: 'var(--brand)' }} />
            <b>{t('PDF ဖိုင်တင်သည့်အခါ Company Logo + Name watermark ထည့်ရန်')}</b>
          </label>
          <div className="hint" style={{ marginTop: 6 }}>{t('PDF ဖိုင်အသစ်တင်တိုင်း စာမျက်နှာတိုင်းတွင် Company Logo + Name watermark ပါသွားမည် — အတုလုပ်ခြင်းကို ကာကွယ်ရန်')}</div>

          {/* Watermark အား — opacity / font size / diagonal သိပ်မှု */}
          <div className="row" style={{ gap: 18, marginTop: 12, flexWrap: 'wrap', alignItems: 'center' }}>
            <label className="col" style={{ gap: 4, alignItems: 'flex-start' }}>
              <span className="text-sm" style={{ fontWeight: 600 }}>{t('အမှတ်အသား ထူမှု (Opacity)')}</span>
              <div className="row" style={{ gap: 8, alignItems: 'center' }}>
                <input type="range" min="5" max="30" step="1"
                  value={Math.round((parseFloat(form.pdf_watermark_opacity) || 14) * 100)}
                  onChange={(e) => {
                    const v = (Number(e.target.value) / 100).toFixed(2);
                    set('pdf_watermark_opacity', v);
                    api.put('/api/settings', { pdf_watermark_opacity: v }, { skipGuard: true }).catch(() => {});
                  }}
                  style={{ width: 140, accentColor: 'var(--brand)' }} />
                <span className="mono text-sm">{Math.round((parseFloat(form.pdf_watermark_opacity) || 14) * 100)}%</span>
              </div>
            </label>
            <label className="col" style={{ gap: 4, alignItems: 'flex-start' }}>
              <span className="text-sm" style={{ fontWeight: 600 }}>{t('စာလုံးအရွယ် (pt)')}</span>
              <input type="number" min="36" max="90"
                value={parseFloat(form.pdf_watermark_font) || 56}
                onChange={(e) => {
                  const v = String(Number(e.target.value) || 56);
                  set('pdf_watermark_font', v);
                  api.put('/api/settings', { pdf_watermark_font: v }, { skipGuard: true }).catch(() => {});
                }}
                style={{ width: 80 }} />
            </label>
            <label className="col" style={{ gap: 4, alignItems: 'flex-start' }}>
              <span className="text-sm" style={{ fontWeight: 600 }}>{t('အကြားအကွာ (pt — သေးလေ သိပ်လေ)')}</span>
              <input type="number" min="80" max="260" step="10"
                value={parseFloat(form.pdf_watermark_spacing) || 140}
                onChange={(e) => {
                  const v = String(Number(e.target.value) || 140);
                  set('pdf_watermark_spacing', v);
                  api.put('/api/settings', { pdf_watermark_spacing: v }, { skipGuard: true }).catch(() => {});
                }}
                style={{ width: 90 }} />
            </label>
          </div>
          <div className="hint" style={{ marginTop: 8 }}>{t('📸 Photo download ၏ အောက်ခြေ contact strip — စာလုံးအရွယ် နှင့် နောက်ခံ band ထူမှု — ကိုလည်း ဤ slider များဖြင့် ချိန်ပေးသည် (56pt + 14% = မူလ ပုံစံ)')}</div>

          {/* 👁 Live နမူနာ ကြိုကြည့် — watermark slider တစ်ခုခု ပြောင်းသည်နှင့် ဤပုံက update ဖြစ်သည်
              (download အစစ်နှင့် တူညီသော server pipeline — /api/public/photo-watermark-preview) */}
          <div style={{ marginTop: 12 }}>
            <div className="row" style={{ gap: 8, alignItems: 'center', marginBottom: 6, flexWrap: 'wrap' }}>
              <span className="text-sm" style={{ fontWeight: 600 }}>{t('👁 နမူနာ ကြိုကြည့်ရန် (Live)')}</span>
              <span className="text-sm muted">{t('ဤ slider များကို ချိန်သည်နှင့် ချက်ချင်း update — Photo Download ဖိုင်ထဲ ရမည့် ပုံစံအတိုင်း')}</span>
            </div>
            <div style={{ position: 'relative', borderRadius: 10, overflow: 'hidden', border: '1px solid var(--border)' }}>
              <img
                src={`/api/public/photo-watermark-preview?v=${encodeURIComponent([String(form.photo_watermark ?? '1'), form.photo_watermark_opacity || '1', form.pdf_watermark_font || '56', form.pdf_watermark_opacity || '0.14', form.logo || ''].join('|'))}`}
                alt={t('နမူနာ watermark ကြိုကြည့်')}
                style={{ width: '100%', height: 'auto', display: 'block', background: '#0f172a' }}
              />
            </div>
          </div>
        </div>

        <div className="card card-pad">
          <div className="card-title"><span className="s-icon">👁️</span>{t('နမူနာ အကြိုကြည့်ရန်')}</div>
          <div style={{ background: 'var(--bg)', borderRadius: 10, padding: 16 }}>
            <div className="badge badge-available">{t('ရောင်းရန်')}</div>
            <div className="mt-2 bold">{t('ဗဟန်းမြို့နယ် မြေကွက် အရောင်း')}</div>
            <div className="text-sm text-2">{t('မြို့နယ်: ဗဟန်း · ဧက ၀.၅')}</div>
            <div className="mt-2" style={{ color: 'var(--brand-600)', fontWeight: 800 }}>{t('၃၅ သိန်း')}</div>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ---------------- Theme (User အလိုက် ကိုယ်ပိုင် Theme + စနစ် Theme) ---------------- */
// Theme tab ကို အားလုံးမြင်ရသည် — User တိုင်း ကိုယ်ပိုင် Theme ချိန်နိုင်ရန်
// (ကိုယ်ပိုင် Theme ကို browser localStorage တွင် scope အလိုက် သိမ်းသည် — SettingsContext personalTheme)
function ThemeTab() {
  const { t } = useLang();
  const h = useBrandForm();
  const { settings, form, set, save, applyPreset, applyFont } = h;
  const { user } = useAuth();
  const perms = user?.permissions || [];
  const { personalTheme, setPersonalTheme } = useSettings();
  const canSystem = can(perms, 'settings.manage') || user?.role === 'admin';
  // ကိုယ်ပိုင် Theme editor ကို ပုံမှန် ချုံ့ထားသည် — User ကိုယ်တိုင် ချိန်ချင်မှ ဖွင့်ပြသည် (ဤ tab ရိုးရှင်းစေရန်)
  const [showMy, setShowMy] = useState(false);
  if (!isFullSettings(settings)) return <PageSkeleton variant="form" />;

  // ကိုယ်ပိုင် Theme — localStorage မှ ရှိလျှင် ထို၊ မရှိလျှင် စနစ်ဆက်တင်ကို ပြသည်
  const myPrimary = personalTheme?.primary || settings.primary_color || '#007a2d';
  const myAccent = personalTheme?.accent || settings.accent_color || '#ef4444';

  // ကိုယ်ပိုင် Theme ချိန် — ချက်ချင်း သက်ရောက် + localStorage တွင် သိမ်း (password မလို)
  const applyMyTheme = (primary, accent) => {
    setPersonalTheme({ primary, accent });
    applyThemeVars(document.documentElement, primary, accent);
  };
  const resetMyTheme = () => {
    setPersonalTheme(null);
    applyThemeVars(document.documentElement, settings.primary_color, settings.accent_color);
  };

  return (
    <div className="col" style={{ gap: 16 }}>
      <div className="card card-pad">
        <div className="card-title"><span className="s-icon">🎨</span> {t('ကျွန်ုပ်၏ ကိုယ်ပိုင် Theme')}
          <span className="text-xs muted" style={{ fontWeight: 400, marginLeft: 8 }}>
            {t('— ဤအသုံးပြုသူအတွက်သာ (အခြားသူများကို မထိပါ)')}</span>
        </div>

        {!showMy ? (
          <>
            <div className="row" style={{ gap: 10, flexWrap: 'wrap', alignItems: 'center', marginTop: 4 }}>
              <span className="badge" style={personalTheme
                ? { background: 'rgba(22,163,74,.12)', color: '#16a34a' }
                : { background: 'var(--bg-2)', color: 'var(--text-2)' }}>
                {personalTheme ? t('🟢 ကိုယ်ပိုင် Theme ဖွင့်ထားသည်') : t('⚪ စနစ် (Admin) Theme အတိုင်း လိုက်နေသည်')}
              </span>
              {personalTheme && (
                <span title={`${myPrimary} / ${myAccent}`} style={{ display: 'inline-flex', borderRadius: 999, overflow: 'hidden', border: '1px solid var(--border)' }}>
                  <span style={{ width: 16, height: 16, background: myPrimary, display: 'inline-block' }} />
                  <span style={{ width: 16, height: 16, background: myAccent, display: 'inline-block' }} />
                </span>
              )}
            </div>
            <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
              <button className="btn btn-primary btn-sm" onClick={() => setShowMy(true)}>{t('🎨 ကိုယ်ပိုင် Theme ချိန်မည်')}</button>
              {personalTheme && (
                <button className="btn btn-outline btn-sm" onClick={resetMyTheme}>{t('🔄 စနစ် Theme ပြန်သုံးမည်')}</button>
              )}
            </div>
            <div className="hint" style={{ marginTop: 10 }}>{t('ကိုယ်ပိုင် Theme ချိန်လိုမှ ခလုတ်နှိပ်ပြီး ချိန်ပါ — မချိန်ထားပါက စနစ် (Admin) Theme အတိုင်း လိုက်နေမည်')}</div>
          </>
        ) : (
          <>
            <div className="hint" style={{ marginBottom: 10 }}>
              {t('သင့်ကိုယ်ပိုင် Theme အရောင်ကို ချိန်နိုင်သည် — ချိန်တာနဲ့ ချက်ချင်း သက်ရောက်ပြီး သင့်အကောင့်တွင် သိမ်းသည်။')}
              {personalTheme ? t(' 🟢 ကိုယ်ပိုင် Theme ဖွင့်ထားသည်') : t(' ⚪ စနစ် (Admin) Theme အတိုင်း လိုက်နေသည်')}
            </div>
            <div className="field">
              <label>{t('အဆင်သင့် Theme အရောင်များ (တစ်ချက်နှိပ်ရုံဖြင့် ချက်ချင်း ပြောင်းမည်)')}</label>
              <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginTop: 6 }}>
                {PRESET_THEMES.map((th) => (
                  <button key={th.name} className="pill" style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}
                    onClick={() => applyMyTheme(th.primary, th.accent)} title={`${th.name} — ${th.primary} / ${th.accent}`}>
                    <span style={{ display: 'inline-flex', borderRadius: 999, overflow: 'hidden', border: '1px solid var(--border)' }}>
                      <span style={{ width: 12, height: 12, background: th.primary, display: 'inline-block' }} />
                      <span style={{ width: 12, height: 12, background: th.accent, display: 'inline-block' }} />
                    </span>
                    {t(th.name)}
                  </button>
                ))}
                <button className="pill" style={{ display: 'inline-flex', alignItems: 'center', gap: 7, border: '1px dashed var(--border-2)', color: 'var(--text-2)' }}
                  onClick={resetMyTheme} title={t("စနစ် (Admin) Theme အတိုင်း ပြန်လိုက်မည်")}>{t('🔄 စနစ် Theme ပြန်သုံးမည်')}</button>
              </div>
            </div>
            <div className="grid grid-2" style={{ marginTop: 10 }}>
              <div className="field">
                <label>{t('အဓိကအရောင် (My)')}</label>
                <div className="row" style={{ gap: 8 }}>
                  <input type="color" value={isHex(myPrimary) ? myPrimary : '#007a2d'}
                    onChange={(e) => applyMyTheme(e.target.value, myAccent)} style={{ width: 48, height: 36, border: '1px solid var(--border)', borderRadius: 8, cursor: 'pointer' }} aria-label={t('အဓိကအရောင် (My)')} />
                  <input className="input" value={myPrimary} onChange={(e) => applyMyTheme(e.target.value, myAccent)} placeholder="#14532d" />
                </div>
              </div>
              <div className="field">
                <label>{t('အထူးအရောင် (Accent — My)')}</label>
                <div className="row" style={{ gap: 8 }}>
                  <input type="color" value={isHex(myAccent) ? myAccent : '#ef4444'}
                    onChange={(e) => applyMyTheme(myPrimary, e.target.value)} style={{ width: 48, height: 36, border: '1px solid var(--border)', borderRadius: 8, cursor: 'pointer' }} aria-label={t('အထူးအရောင် (Accent — My)')} />
                  <input className="input" value={myAccent} onChange={(e) => applyMyTheme(myPrimary, e.target.value)} placeholder="#0ea5e9" />
                </div>
              </div>
            </div>
            <div className="hint" style={{ marginTop: 8 }}>{t('Dark Mode / Glass Effect ကို အောက်က ကိုယ်ပိုင်ခလုတ် (🌙) ဖြင့်လဲ ပြောင်းနိုင်သည် — ဒါတွေလဲ User အလိုက် သီးခြားသိမ်းသည်')}</div>
            <div className="row" style={{ marginTop: 10 }}>
              <button className="btn btn-ghost btn-sm" onClick={() => setShowMy(false)}>{t('✅ ပြီးပါပြီ')}</button>
            </div>
          </>
        )}
      </div>

      {canSystem && (
        <div className="card card-pad">
          <div className="card-title"><span className="s-icon">🌍</span> {t('စနစ် Theme (အားလုံးအတွက် မူလ)')}
            <span className="text-xs muted" style={{ fontWeight: 400, marginLeft: 8 }}>{t('— Admin သာ')}</span>
          </div>
          <div className="hint" style={{ marginBottom: 10 }}>{t('ဤနေရာတွင် ချိန်သော အရောင်သည် ကိုယ်ပိုင် Theme မချိန်ထားသူအားလုံးအတွက် မူလ ဖြစ်သည်')}</div>
          <div className="field">
            <label>{t('အဆင်သင့် Theme အရောင်များ (စနစ်)')}</label>
            <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginTop: 6 }}>
              {PRESET_THEMES.map((th) => (
                <button key={th.name} className="pill" style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}
                  onClick={() => applyPreset(th)} title={`${th.name} — ${th.primary} / ${th.accent}`}>
                  <span style={{ display: 'inline-flex', borderRadius: 999, overflow: 'hidden', border: '1px solid var(--border)' }}>
                    <span style={{ width: 12, height: 12, background: th.primary, display: 'inline-block' }} />
                    <span style={{ width: 12, height: 12, background: th.accent, display: 'inline-block' }} />
                  </span>
                  {t(th.name)}
                </button>
              ))}
              <button className="pill" style={{ display: 'inline-flex', alignItems: 'center', gap: 7, border: '1px dashed var(--border-2)', color: 'var(--text-2)' }}
                onClick={() => applyPreset({ name: t('မူလ'), primary: DEFAULT_THEME.primary, accent: DEFAULT_THEME.accent })}
                title={`${t('App ၏ မူလအရောင် (စိမ်း) ပြန်ထားမည်')} — ${DEFAULT_THEME.primary} / ${DEFAULT_THEME.accent}`}>
                <span style={{ display: 'inline-flex', borderRadius: 999, overflow: 'hidden', border: '1px solid var(--border)' }}>
                  <span style={{ width: 12, height: 12, background: DEFAULT_THEME.primary, display: 'inline-block' }} />
                  <span style={{ width: 12, height: 12, background: DEFAULT_THEME.accent, display: 'inline-block' }} />
                </span>
                {t('🔄 မူလအရောင် ပြန်ထားမည်')}
              </button>
            </div>
          </div>
          <div className="grid grid-2" style={{ marginTop: 10 }}>
            <div className="field">
              <label>{t('အဓိကအရောင် (စနစ်)')}</label>
              <div className="row" style={{ gap: 8 }}>
                <input type="color" value={isHex(form.primary_color) ? form.primary_color : '#007a2d'}
                  onChange={(e) => set('primary_color', e.target.value)} style={{ width: 48, height: 36, border: '1px solid var(--border)', borderRadius: 8, cursor: 'pointer' }} aria-label={t('အဓိကအရောင် (စနစ်)')} />
                <input className="input" value={form.primary_color || ''} onChange={(e) => set('primary_color', e.target.value)} placeholder="#007a2d" />
              </div>
            </div>
            <div className="field">
              <label>{t('အထူးအရောင် (Accent — စနစ်)')}</label>
              <div className="row" style={{ gap: 8 }}>
                <input type="color" value={isHex(form.accent_color) ? form.accent_color : '#ef4444'}
                  onChange={(e) => set('accent_color', e.target.value)} style={{ width: 48, height: 36, border: '1px solid var(--border)', borderRadius: 8, cursor: 'pointer' }} aria-label={t('အထူးအရောင် (Accent — စနစ်)')} />
                <input className="input" value={form.accent_color || ''} onChange={(e) => set('accent_color', e.target.value)} placeholder="#0ea5e9" />
              </div>
            </div>
          </div>
          <div className="grid grid-2" style={{ marginTop: 10 }}>
            <div className="field">
              <label>Font Family</label>
              <SearchableSelect options={[{ value: 'pyidaungsu', label: t('Pyidaungsu (မြန်မာဖောင့်)') }, { value: 'system', label: t('System Default (စနစ်ဖောင့်)') }]} value={form.font_family || 'pyidaungsu'} onChange={applyFont} placeholder="Font Family" />
              <div className="hint">{t('ရွေးချယ်တာနဲ့ Admin ရော Website ရော ချက်ချင်း သက်ရောက်သည်')}</div>
            </div>
            <div className="field">
              <label>{t('စာလုံးအရွယ်အစား (Font Scale):')}<b>{form.font_scale || 1}x</b></label>
              <input type="range" min="0.8" max="1.4" step="0.05" value={parseFloat(form.font_scale) || 1}
                onChange={(e) => set('font_scale', e.target.value)} style={{ width: '100%' }} aria-label={t('စာလုံးအရွယ်အစား (Font Scale)')} />
              <div className="hint">{t('စာလုံးအရွယ်အစားကို အချိုးကျ ချိန်ညှိပေးသည် — "သိမ်းမည်" နှိပ်ပြီး သက်ရောက်သည်')}</div>
            </div>
          </div>
          <button className="btn btn-primary btn-block" style={{ marginTop: 10 }} onClick={() => save({ skipGuard: true })}>{t('💾 စနစ် Theme သိမ်းမည်')}</button>
        </div>
      )}
    </div>
  );
}

/* ---------------- ဆက်တင် (၁. အမှတ်တံဆိပ် / ၂. Theme / ၃. စနစ်ဆက်တင် / ၄. Unit စာရင်းများ — သီးသန့်ခွဲထား) ---------------- */
// Settings tab ကို သီးသန့် "စနစ်" စာမျက်နှာ (SettingsPage.jsx) တွင် ပြသည်
// (useBrandForm hook ကို BrandTab နဲ့ မျှဝေသုံးသောကြောင့် ဤဖိုင်တွင်ပင် ထားသည်)
// Email အသိပေးချက် + Unit စာရင်းများကို Administration (/app/admin — AdminPanel) သို့ ရွေ့ထားသည် —
// စနစ်တွင် အမှတ်တံဆိပ် · Theme · စနစ်ဆက်တင် · Marker အရောင် သာ ကျန်သည်
const SETTINGS_TABS = [
  { key: 'brand', label: 'အမှတ်တံဆိပ်', icon: '🏢' },
  { key: 'theme', label: 'Theme', icon: '🎨' },
  { key: 'system', label: 'စနစ် ဆက်တင်များ', icon: '⚙️' },
  { key: 'api', label: 'API Keys (AI)', icon: '🔑' },
  { key: 'markers', label: 'မြေပုံ marker အရောင်များ', icon: '📍' },
];

export function SettingsTab() {
  const { t } = useLang();
  const h = useBrandForm();
  const { settings, form, set, save, saveMarkerColors, applyMoneyUnit, applySiteWidth, applyGlassEffect, applyGlassBlur, applyDarkMode } = h;
  // ?tab=api ကဲ့သို့ deep link (API Keys hub မှ အခြား tab သို့ ညွှန်ရန်) — မမှန်လျှင် 'brand'
  const [searchParams, setSearchParams] = useSearchParams();
  const [tab, setTab] = useState(() => {
    const w = searchParams.get('tab');
    return SETTINGS_TABS.some((x) => x.key === w) ? w : 'brand';
  });
  if (!isFullSettings(settings)) return <PageSkeleton variant="form" />;
  // ငွေလဲနှုန်း — settings တွင် JSON string အဖြစ် သိမ်း · ဖောင်ထဲ ပြန်ခွဲပြ (မပြောင်းလျှင် form သိမ်းချိန်တွင် မပျက်စေရန်)
  const rates = (() => { try { return JSON.parse(form.exchange_rates || '{}') || {}; } catch { return {}; } })();
  const setRate = (cur, v) => {
    const r = { ...rates, [cur]: v === '' ? '' : String(Number(v)) };
    set('exchange_rates', JSON.stringify(r));
  };

  // tab ပြောင်းတိုင်း ?tab= ကို အမှန်အတိုင်း ထားသည် — refresh/မျှဝေလင့် တွင် မှန်သော tab ရောက်ရန်
  const switchTab = (k) => {
    setTab(k);
    const n = new URLSearchParams(searchParams);
    n.set('tab', k);
    setSearchParams(n, { replace: true });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div>
      <div className="tabs">
        {SETTINGS_TABS.map((tb) => (
          <button key={tb.key} className={`tab ${tab === tb.key ? 'active' : ''}`} onClick={() => switchTab(tb.key)}>{tb.icon} {t(tb.label)}</button>
        ))}
      </div>

      {tab === 'brand' && <BrandTab />}
      {tab === 'theme' && <ThemeTab />}
      {tab === 'system' && (
      <div className="col" style={{ gap: 22 }}>
      <section>
        <div className="section-title"><span className="s-icon">⚙️</span> {t('စနစ် ဆက်တင်များ')}
          <span className="section-sub">{t('ငွေကြေး၊ ကုဒ် Prefix')}</span>
        </div>
        <div className="card card-pad">
          <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))' }}>
            <div className="field"><label>{t('မူလငွေကြေး')}</label>
              <SearchableSelect options={['MMK', 'USD', 'THB', 'SGD', 'EUR', 'JPY']} value={form.currency || 'MMK'} onChange={(v) => set('currency', v)} placeholder={t("ငွေကြေး")} />
              <div className="hint">{t('အိမ်ခြံမြေအသစ်ဖောင်မှာ ကြိုရွေးထားပေးမည့် ငွေကြေး')}</div>
            </div>
            <div className="field">
              <label>{t('ငွေပမာဏ ပြသယူနစ်')}</label>
              <SearchableSelect options={[{ value: 'lakh', label: t('သိန်း (100,000 ကျပ်)') }, { value: 'million', label: t('သန်း (1,000,000 ကျပ် = သိန်း ၁၀)') }, { value: 'crore', label: t('ကုဋေ (10,000,000 ကျပ် = သိန်း ၁၀၀)') }]} value={form.money_unit || 'lakh'} onChange={applyMoneyUnit} placeholder={t("ယူနစ်")} />
              <div className="hint">{t('ရွေးတာနဲ့ တစ်စနစ်လုံး (Dashboard / ဇယား / ကတ်များ) ချက်ချင်း ပြောင်းသည် — ဥပမာ 1,930,000,000 ကျပ် →')}<b>{t('19,300 သိန်း')}</b> / <b>{t('1,930 သန်း')}</b> / <b>{t('193 ကုဋေ')}</b></div>
            </div>
            <div className="field">
              <label>{t('အိမ်ခြံမြေ ကုဒ် Prefix')}</label>
              <input className="input mono" value={form.code_prefix || ''} onChange={(e) => set('code_prefix', e.target.value)} placeholder="PR" />
              <div className="hint">{t('အလိုအလျောက်ထုတ်မည့် ကုဒ်ရဲ့ ရှေ့စာလုံး — ဥပမာ PR ဆိုလျှင် PR-0001၊ MGC ဆိုလျှင် MGC-0001။')}<b>{t('သိမ်းလိုက်လျှင် ရှိပြီးသား အိမ်ခြံမြေကုဒ်များပါ အလိုအလျောက် ပြောင်းမည်')}</b>{t('(Excel မှ စိတ်ကြိုက်ကုဒ်များကို မထိ)')}</div>
            </div>
            <div className="field">
              <label>{t('Website အကျယ်')}</label>
              <SearchableSelect options={[{ value: '1200', label: t('1200px (ယခုအတိုင်း)') }, { value: '1400', label: '1400px' }, { value: '1600', label: '1600px' }, { value: 'auto', label: t('အလိုအလျောက် — မျက်နှာပြင်အလိုက် (အများဆုံး 1600px)') }]} value={form.site_width || '1200'} onChange={applySiteWidth} placeholder={t("Website အကျယ်")} />
              <div className="hint">{t('Website (Customer View) အကြောင်းအရာ၏ အကျယ် —')}<b>{t('ရွေးတာနဲ့ ချက်ချင်း သက်ရောက်သည်')}</b>{t('(အသွင်အပြင်ဆက်တင်ဖြစ်၍ password မလို)')}</div>
            </div>
            <div className="field">
              <label>{t('ဈေးကွက်စောင့်ကြည့်မှု — ဈေးနှုန်းပြောင်းလဲမှု သတိပေးချက် (%)')}</label>
              <input className="input" type="number" min="1" max="100" value={form.price_alert_pct || 10}
                onChange={(e) => set('price_alert_pct', e.target.value)} />
              <div className="hint">{t('ကြော်ငြာမှတ်တမ်း (Market Watch) တွင် — ယခင်ကြော်ငြာဈေးနှင့် နှိုင်းယှဉ်၍ ဤ % ထက် ကျော်လွန်ပြောင်းလဲပါက')}<b>{t('▲/▼ သတိပေးချက်')}</b>{t('ပြမည်။ ဥပမာ 10 ထားလျှင် ±10% ပြောင်းလဲမှုကို အလံပြမည်')}</div>
            </div>
            <div className="field">
              <label>💳 {t('Lead unlock cost — lead တစ်ခု ဖွင့်ရန် credit')}</label>
              <input className="input" type="number" min="0" max="100" step="1" value={form.lead_unlock_cost ?? '1'}
                onChange={(e) => set('lead_unlock_cost', e.target.value)} />
              <div className="hint">{t('Free agent က customer ဆက်သွယ်ရန် အချက်အလက် (lead) ဖွင့်ချိန် ကုန်ကျမည့် credit — 0 ထားလျှင်')}<b>{t('အခမဲ့')}</b>{t('ဖြစ်သည် (default 1)။ credit ချိန်ညှိရန် — အကျိုးဆောင်/Portal → Portal အကောင့်များ တွင် 🪙 ခလုတ် သုံးပါ')}</div>
            </div>
            <div className="field" style={{ gridColumn: '1 / -1' }}>
              <label>💰 {t('ငွေလဲနှုန်း (1 ယူနစ် = ကျပ်) — Exchange Rates')}</label>
              <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
                {['USD', 'THB', 'CNY', 'SGD', 'EUR', 'JPY'].map((c) => (
                  <div key={c} className="field" style={{ minWidth: 110, margin: 0 }}>
                    <label style={{ fontSize: 12 }}>{c}</label>
                    <input className="input mono" type="number" min="0" step="any" value={rates[c] ?? ''}
                      onChange={(e) => setRate(c, e.target.value)} placeholder="0" aria-label={`${c} rate`} />
                  </div>
                ))}
              </div>
              <div className="hint">{t('Website မှ ဈေးစစ်ထုတ်မှု — "ဈေးအများဆုံး (သိန်း)" အကြောင်းကြားချက်နှင့် စာရင်းရှာဖွေမှုများ — ကို USD/THB/CNY/SGD/EUR/JPY ဖြင့် သွင်းထားသော စာရင်းများနှင့် မှန်မှန် နှိုင်းယှဉ်ရန် ဤနှုန်းများ သုံးသည် (ဥပမာ 1 USD = 2,900 ကျပ် → 2900 ထည့်ပါ) — "💾 သိမ်းမည်" နှိပ်မှ သက်ရောက်သည်')}</div>
            </div>
            <div className="field" style={{ gridColumn: '1 / -1' }}>
              <label className="row" style={{ gap: 8, cursor: 'pointer', alignItems: 'center' }}>
                <input type="checkbox" checked={String(form.glass_effect) === '1'}
                  onChange={(e) => applyGlassEffect(e.target.checked)} style={{ width: 17, height: 17, accentColor: 'var(--brand)' }} />
                <b>{t('✨ Water Glass Effect (macOS/iOS ပုံစံ ဖန်သားပြင်)')}</b>
              </label>
              <div className="hint" style={{ marginTop: 6 }}>{t('ဖွင့်ထားပါက —')}<b>{t('Login ကတ်')}</b>{t('ကို ဖန်သားပြင်ပုံစံ၊')}<b>{t('Admin ထိပ်တန်း (topbar)')}</b>{t('နှင့်')}<b>{t('Website အပေါ်ဘား')}</b>{t('ကို ပွင့်လင်းဖန်သား၊')}<b>Modal / Follow-up panel</b>{t('များကို လည်း glass ပြုလုပ်ပေးသည်။')}<b>{t('ရွေးတာနဲ့ ချက်ချင်း သက်ရောက်သည်')}</b>{t('(အသွင်အပြင်ဆက်တင်ဖြစ်၍ password မလို) — နောက်က ပုံတွေ ဖျော့၍ ကြည့်ရလွယ်ရန် blur အား ကို အောက်က slider ဖြင့် ကြိုကြည့်ပြီး "Blur သိမ်းမည်" ဖြင့် သိမ်းနိုင်သည်')}</div>
              <div className="row" style={{ gap: 8, marginTop: 8, alignItems: 'center' }}>
                <input type="range" min="6" max="28" step="1" value={parseFloat(form.glass_blur) || 12}
                  onChange={(e) => { set('glass_blur', e.target.value); document.documentElement.style.setProperty('--glass-blur', `${parseFloat(e.target.value) || 12}px`); }}
                  style={{ flex: 1, maxWidth: 220 }} disabled={String(form.glass_effect) !== '1'} aria-label={t('Blur အား')} />
                <span className="text-sm muted" style={{ whiteSpace: 'nowrap' }}>{t('Blur အား:')}<b>{parseFloat(form.glass_blur) || 12}px</b></span>
                <button className="btn btn-sm btn-outline" disabled={String(form.glass_effect) !== '1'}
                  onClick={() => applyGlassBlur(form.glass_blur)}>{t('Blur သိမ်းမည်')}</button>
              </div>
            </div>
            <div className="field" style={{ gridColumn: '1 / -1' }}>
              <label className="row" style={{ gap: 8, cursor: 'pointer', alignItems: 'center' }}>
                <input type="checkbox" checked={String(form.dark_mode) === '1'}
                  onChange={(e) => applyDarkMode(e.target.checked)} style={{ width: 17, height: 17, accentColor: 'var(--brand)' }} />
                <b>{t('🌙 Dark Mode (အမှောင်ပုံစံ)')}</b>
              </label>
              <div className="hint" style={{ marginTop: 6 }}>{t('ဖွင့်ထားပါက — Admin ရော Website ရော မျက်နှာပြင်တစ်ခုလုံး အမှောင်ပုံစံ ဖြစ်သွားသည်။ Glass Effect ဖွင့်ထားရင် ဖန်သားပြင်အရောင်တွေလဲ အမှောင်ပုံစံနဲ့ လိုက်ဖက်အောင် အလိုအလျောက် ပြောင်းသည်။')}<b>{t('ရွေးတာနဲ့ ချက်ချင်း သက်ရောက်သည်')}</b>{t('(အသွင်အပြင်ဆက်တင်ဖြစ်၍ password မလို)')}</div>
            </div>
            <div className="field" style={{ gridColumn: '1 / -1' }}>
              <label className="row" style={{ gap: 8, cursor: 'pointer', alignItems: 'center' }}>
                <input type="checkbox" checked={form.require_password_on_save === '1'} onChange={(e) => set('require_password_on_save', e.target.checked ? '1' : '0')} style={{ width: 17, height: 17, accentColor: 'var(--brand)' }} />
                <b>{t('🔒 ဒေတာပြောင်းလဲမှုတိုင်း စကားဝှက် အတည်ပြုရန်')}</b>
              </label>
              <div className="hint" style={{ marginTop: 6 }}>{t('ဖွင့်ထားပါက — ဝန်ထမ်းတစ်ဦးဦး ဒေတာ ထည့်/ပြင်/ဖျက် လုပ်တိုင်း မိမိစကားဝှက် ပြန်ရိုက်ရမည်။ လုပ်ဆောင်ချက် အားလုံးကို မှတ်တမ်း (မှတ်တမ်းများ) တွင် မှတ်တမ်းတင်ပါမည်')}</div>
            </div>
            <div className="field" style={{ gridColumn: '1 / -1' }}>
              <label className="row" style={{ gap: 8, cursor: 'pointer', alignItems: 'center' }}>
                <input type="checkbox" checked={form.otp_enabled === '1'} onChange={(e) => set('otp_enabled', e.target.checked ? '1' : '0')} style={{ width: 17, height: 17, accentColor: 'var(--brand)' }} />
                <b>{t('🔐 ဝင်ရောက်မှု OTP / 2FA (Email Code)')}</b>
              </label>
              <div className="hint" style={{ marginTop: 6 }}>{t('ဖွင့်ထားပါက — စကားဝှက်ဖြင့် ဝင်ပြီးနောက် ၎င်းတို့၏ email (သို့) SMS သို့ ပို့ပေးသော 6 လုံးကုဒ်ကို ထပ်ထည့်ရမည် (အကောင့် တိုင်း မဟုတ် — ဤအချက်များသာ)။ 🏪 ကုမ္ပဏီ/အကျိုးဆောင် (agent) နှင့် ဝယ်သူ/ငှားသူ (customer) အကောင့်များ — OTP လုံးဝ မမေးပါ (website မှ ဝင်သည်)။ 🛡️ Admin/Manager/Staff/Viewer — code ပို့နိုင်သော လမ်း (Email · SMS · Telegram · Authenticator) မရှိလျှင် OTP မမေးဘဲ ဝင်ခွင့်ပြုသည် (မှတ်တမ်းတွင် login_otp_skipped ဖြင့် မှတ်ထား) — ထို့ကြောင့် 2FA ကို အမှန်တကယ် အလုပ်လုပ်စေလိုလျှင် Admin ဆက်တင်တွင် အီးမေးလ်/SMS ကို အရင် ဖွင့်ထားပါ။ အရေးေပါ် ပြန်ပိတ်ရန် (server ထဲမှ) npm run otp:off')}</div>
              <OtpChannelWarning enabled={form.otp_enabled === '1'} />
            </div>
            <div className="field" style={{ gridColumn: '1 / -1' }}>
              <label className="row" style={{ gap: 8, cursor: 'pointer', alignItems: 'center' }}>
                <input type="checkbox" checked={form.register_otp_enabled === '1'} onChange={(e) => set('register_otp_enabled', e.target.checked ? '1' : '0')} style={{ width: 17, height: 17, accentColor: 'var(--brand)' }} />
                <b>{t('📝 အကောင့်အသစ်ဖွင့်ချိန် OTP (Email Code)')}</b>
              </label>
              <div className="hint" style={{ marginTop: 6 }}>{t('ဖွင့်ထားပါက — အကောင့်အသစ် **၂ မျိုးလုံး** (ကုမ္ပဏီ/အကျိုးဆောင် · ဝယ်သူ/ငှားသူ) ဖွင့်လိုက်လျှင် SMS (သို့) email သို့ ပို့ပေးသော 6 လုံးကုဒ် အတည်ပြုပြီးမှသာ session ရမည်။ ⚠️ code ပို့ရန် နည်းလမ်း (SMS/Email) မရှိလျှင် အကောင့်ဖွင့်ခွင့် လုံးဝ မပြုတော့ပါ — အီးမေးလ်/SMS ဆက်တင် အရင် ဖွင့်ထားရန် လိုသည် (မဟုတ်လျှင် ဖုန်းသီးသန့် အကောင့်ဖွင့်သူများ ငြင်းခံရမည်)')}</div>
            </div>
            {form.otp_enabled === '1' && (
              <div className="field" style={{ gridColumn: '1 / -1' }}>
                <label>🤖 Telegram Bot Name (optional — OTP ပို့ရန်)</label>
                <input className="input" value={form.telegram_bot_name || ''} onChange={(e) => set('telegram_bot_name', e.target.value)} placeholder="@YourBotName" style={{ maxWidth: 300 }} />
                <div className="hint">{t('Telegram Bot @username — ဝန်ထမ်းများကို Telegram ဖြင့် OTP code ပို့ရန် Bot token ကို အောက်က "💬 Telegram အသိပေးချက်" အပိုင်းတွင် ထည့်ပါ (tg_token) — ထိုအခါ webhook ကို အလိုအလျောက် မှတ်ပုံတင်ပေးသည်')}</div>

              </div>
            )}
            {form.otp_enabled === '1' && (
              <div className="field" style={{ gridColumn: '1 / -1' }}>
                <label className="row" style={{ gap: 8, cursor: 'pointer', alignItems: 'center' }}>
                  <input type="checkbox" checked={form.otp_sms_enabled === '1'} onChange={(e) => set('otp_sms_enabled', e.target.checked ? '1' : '0')} style={{ width: 17, height: 17, accentColor: 'var(--brand)' }} />
                  <b>{t('📱 OTP via SMS (ဖုန်းနံပါတ်)')}</b>
                </label>
                <div className="hint" style={{ marginTop: 6 }}>{t('ဖွင့်ထားပါက — user ၏ 2FA က sms ရွေးထားလျှင် login OTP ကို SMS ဖြင့် ပို့သည် · register OTP ဖွင့်ထားလျှင်လည်း SMS သို့ ပို့သည်။ Provider ချိတ်ရန် server .env တွင် SMS_HTTP_URL (+ SMS_API_KEY · SMS_SENDER) — မချိတ်ရသေး dev/test အတွက် SMS_DEV_CONSOLE=1 ထားလျှင် code ကို server log တွင် ပြသည်။ အသေးစိတ် — docs/PHONE-OTP-PLAN.md')}</div>
              </div>
            )}
          </div>
        </div>
      </section>

      <section>
        <div className="section-title"><span className="s-icon">💳</span> {t('Portal Plan / Monetization')}
          <span className="section-sub">{t('Portal အကောင့်များ (Free/Paid) — စနစ်ပုံစံ နှင့် အကောင့်တစ်ခုချင်းစီ၏ Plan ဆက်စပ်ပုံ')}</span>
        </div>
        <div className="card card-pad">
          <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))' }}>
            <div className="field">
              <label>{t('ငွေကောက်ခံမှုပုံစံ (Monetization Mode)')}</label>
              <SearchableSelect
                options={[
                  { value: 'free', label: `${t('🆓 လုံးဝ အခမဲ့')} — ${t('အားလုံး Paid အတိုင်း')}` },
                  { value: 'trial', label: `${t('🕐 အခမဲ့ကာလ (Trial)')} — ${t('ရက်အထိ အားလုံး Paid')}` },
                  { value: 'paid', label: `${t('💳 လစဉ်ကြေးစနစ် (Paid)')} — ${t('Plan ရှိသူသာ')}` },
                ]}
                value={form.monetization_mode || 'free'}
                onChange={(v) => set('monetization_mode', v)}
                placeholder={t('ပုံစံ ရွေးပါ')}
              />
              <div className="hint">
                {String(form.monetization_mode || 'free') === 'free'
                  ? t('🆓 ဤပုံစံတွင် Plan မချိတ်ရသေးသော (free-plan) အကောင့်များသာ အခမဲ့ — စာရင်း အကန့်အသတ်မဲ့ + ဖောက်သည်က တိုက်ရိုက် ဆက်သွယ်နိုင်။ ⚡ သို့သော် Paid/စိတ်ကြိုက် Plan ချိတ်ထားသော အကောင့်များတွင် ချက်ချင်း သက်ရောက်သည် (soft-launch မှာ paid ရောင်းလို့ရ)')
                  : String(form.monetization_mode || 'free') === 'trial'
                    ? t('ရက်အထိ free-plan အကောင့်များ Paid entitlements ရသည် — Paid/စိတ်ကြိုက် Plan ချိတ်ထားသူများတွင် ချက်ချင်း သက်ရောက်သည် · ရက်ကျော်လွန်ပါက free-plan အကောင့်များလည်း 💳 Plan အတိုင်း ပြန်ခွဲမည်')
                    : t('အကောင့်၏ 💳 Plan အတိုင်း အကုန် သက်ရောက်သည် — Plan ရှိသူသာ Paid entitlements ရသည် · Free = စာရင်း ၃ ခုအထိ + Company မှတဆင့်သာ')}
              </div>
            </div>
            {String(form.monetization_mode || 'free') === 'trial' && (
              <div className="field">
                <label>{t('အခမဲ့ကာလ ဆုံးမည့်ရက်')}</label>
                <input className="input" type="date" value={form.monetization_free_until || ''} onChange={(e) => set('monetization_free_until', e.target.value)} />
                {!form.monetization_free_until && <div className="hint">⚠️ {t('ရက် မသတ်မှတ်ပါက trial က မကုန်နိုင်ပါ — အားလုံး အခမဲ့ ဆက်နေမည်')}</div>}
              </div>
            )}
            {(String(form.monetization_mode || 'free') === 'paid' || String(form.monetization_mode || 'free') === 'trial') && (
              <div className="field">
                <label>{t('လစဉ်ကြေး (ပြသရန် — ကျပ်)')}</label>
                <input className="input" type="number" min="0" value={form.plan_price_monthly || ''} onChange={(e) => set('plan_price_monthly', e.target.value)} placeholder="0" />
                <div className="hint">{t('Portal အကောင့်၏ ဆက်တင်များတွင် ပြသရန် — ငွေကောက်ခံခြင်းကို နောက်ပိုင်း payment gateway ဖြင့် ချိတ်ဆက်မည်')}</div>
              </div>
            )}
          </div>
          <div className="hint" style={{ marginTop: 10, padding: '10px 12px', border: '1px solid var(--border)', borderRadius: 8, background: 'var(--surface-2, #f8fafc)' }}>
            {String(form.monetization_mode || 'free') === 'paid'
              ? <span>💡 {t('အကောင့်တစ်ခုချင်းစီ၏ Plan ကို — Portal အကောင့်များ → 💳 Plan ခလုတ်မှ သတ်မှတ်ပါ · Free = စာရင်း ၃ ခုအထိ + Company မှတဆင့်သာ · ⭐ Paid = အကန့်အသတ်မဲ့ + တိုက်ရိုက် ဆက်သွယ်နိုင်')}</span>
              : <span>💡 {t('Plan မချိတ်ရသေးသော (free) အကောင့်များသာ ဤပုံစံအတိုင်း အခမဲ့ — ⚡ Paid/စိတ်ကြိုက် Plan ချိတ်ထားသူများတွင် ချက်ချင်း သက်ရောက်သည် · အကောင့်တစ်ခုချင်းစီ၏ 💳 Plan ကို Portal အကောင့်များ စာမျက်နှာမှ သတ်မှတ်ပါ')}</span>}
          </div>
        </div>
      </section>
      <button className="btn btn-primary btn-block" onClick={save}>{t('💾 စနစ်ဆက်တင်များ သိမ်းမည်')}</button>
      </div>
      )}

      {tab === 'markers' && (
      <div className="col" style={{ gap: 22 }}>
      <section>
        <div className="section-title"><span className="s-icon">📍</span> {t('မြေပုံ marker အရောင်များ')}
          <span className="section-sub">{t('ရောင်း/ငှား/နှစ်မျိုးလုံး — Admin & Website မြေပုံ နှစ်ခုလုံး ချက်ချင်း သက်ရောက်သည်')}</span>
        </div>
        <div className="card card-pad">
          <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))' }}>
            <div className="field">
              <label>{t('🟢 ရောင်းရန် (Sale)')}</label>
              <div className="row" style={{ gap: 8 }}>
                <input type="color" value={isHex(form.marker_color_sale) ? form.marker_color_sale : '#16a34a'}
                  onChange={(e) => set('marker_color_sale', e.target.value)} style={{ width: 48, height: 36, border: '1px solid var(--border)', borderRadius: 8, cursor: 'pointer' }} aria-label={t('🟢 ရောင်းရန် (Sale)')} />
                <input className="input mono" value={form.marker_color_sale || ''} onChange={(e) => set('marker_color_sale', e.target.value)} placeholder="#16a34a" />
              </div>
            </div>
            <div className="field">
              <label>{t('🔵 ငှားရန် (Rent)')}</label>
              <div className="row" style={{ gap: 8 }}>
                <input type="color" value={isHex(form.marker_color_rent) ? form.marker_color_rent : '#2563eb'}
                  onChange={(e) => set('marker_color_rent', e.target.value)} style={{ width: 48, height: 36, border: '1px solid var(--border)', borderRadius: 8, cursor: 'pointer' }} aria-label={t('🔵 ငှားရန် (Rent)')} />
                <input className="input mono" value={form.marker_color_rent || ''} onChange={(e) => set('marker_color_rent', e.target.value)} placeholder="#2563eb" />
              </div>
            </div>
            <div className="field">
              <label>{t('🟣 နှစ်မျိုးလုံး (Both)')}</label>
              <div className="row" style={{ gap: 8 }}>
                <input type="color" value={isHex(form.marker_color_both) ? form.marker_color_both : '#9333ea'}
                  onChange={(e) => set('marker_color_both', e.target.value)} style={{ width: 48, height: 36, border: '1px solid var(--border)', borderRadius: 8, cursor: 'pointer' }} aria-label={t('🟣 နှစ်မျိုးလုံး (Both)')} />
                <input className="input mono" value={form.marker_color_both || ''} onChange={(e) => set('marker_color_both', e.target.value)} placeholder="#9333ea" />
              </div>
            </div>
          </div>
          <div className="row" style={{ gap: 10, justifyContent: 'space-between', flexWrap: 'wrap', marginTop: 6 }}>
            <div className="text-sm muted">{t('သိမ်းပြီးတာနဲ့ မြေပုံ marker များ + Legend + popup ဘေ့ဂျ်များ ချက်ချင်း ပြောင်းသွားပါမည်')}</div>
            <button className="btn btn-primary" onClick={saveMarkerColors}>{t('💾 အရောင်များ သိမ်းမည်')}</button>
          </div>
        </div>
      </section>
      </div>
      )}
      {tab === 'api' && <ApiKeysTab />}

    </div>
  );
}

/* ---------------- 🔑 API Keys / ချိတ်ဆက်မှုများ Hub (SettingsTab → 🔑 API Keys tab) ---------------- */
// တစ်နေရာတည်းမှ — ထည့် · စမ်း · သိမ်း · ရှင်း (Gemini · Telegram · Email/Mail API · MEGA · Maps)
// key အားလုံးသည် settings table တစ်ခုတည်းတွင် (PUT /api/settings) — မူလစာမျက်နှာများနှင့် တူညီသော key
//
// 🔐 လုံခြုံရေး — secret များကို ဖောင်ထဲ မဆွဲမတင်ပါ ("write-only" UI):
//   · သိမ်းထားပြီးသားဆို •••••••• + "သိမ်းပြီး" badge သာ ပြ (browser/DOM ထဲ plaintext မကျန်)
//   · မရိုက်ဘဲ သိမ်းလျှင် ထို key ကို လုံးဝ မပို့ — server က သိမ်းထားပြီးသားကို ထိန်းထားသည်
//   · "ဖျက်မည်" နှိပ်မှသာ __CLEAR__ sentinel ပို့၍ ရှင်းသည် (ဗလာ = မထိ)
const HUB_SECRETS = ['gemini_api_key', 'tg_token', 'smtp_pass', 'mail_api_key', 'mega_password', 'google_maps_api_key'];
const HUB_CLEAR = '__CLEAR__';

export function ApiKeysTab() {
  const { t } = useLang();
  const { toast } = useToast();
  const navigate = useNavigate();
  const { settings, refresh } = useSettings();
  // ⚠️ server ကဲ့သို့ — secret များကို admin (role='admin') ကိုသာ ပြန်ပေးသည်။
  // settings.manage ရှိသော admin-မဟုတ်သူ (manager) အတွက် value များ ဗလာ ပြန်လာမည် — ထိုအခါ
  // badge ကို "မသတ်မှတ်ရသေး" ဟု မှားမပြရ (🔒 Admin သာ မြင်ရ) ဟု ပြသည်
  const { user } = useAuth();
  const seer = user?.role === 'admin';
  const [open, setOpen] = useState('gemini');
  const [busy, setBusy] = useState('');
  // ဖောင်တန်ဖိုးများ — secret များ အတွက် ရိုက်ထားသည့် တန်ဖိုးသာ (သိမ်းထားပြီးသား တန်ဖိုး မပါ)
  const [vals, setVals] = useState({});
  const [typed, setTyped] = useState({}); // secret တစ်ခုကို လက်ရှိ ရိုက်ထားသည်/မထား
  if (!isFullSettings(settings)) return <PageSkeleton variant="form" />;

  const stored = (k) => String(settings?.[k] ?? '').trim();
  // non-secret အကွက်များ — settings မှ ကြိုဖြည့် · secret များ — ရိုက်ထားသည့် တန်ဖိုးသာ
  const val = (f) => (vals[f.k] !== undefined ? vals[f.k] : (f.secret ? '' : stored(f.k)));
  const onChangeField = (f, v) => {
    setVals((s) => ({ ...s, [f.k]: v }));
    if (f.secret) setTyped((s) => ({ ...s, [f.k]: true }));
  };

  // ဤ integration အတွက် ပို့မည့် body — secret မရိုက်လျှင် ထို key ကို လုံးဝ မပါစေ (သိမ်းထားပြီးသား မထိစေရ)
  // ရိုက်ပြီး ပြန်ဖျက်လိုက်သူ (ဗလာ) ကို "မပြောင်း" ဟု ယူသည် — ရှင်းလိုလျှင် "🗑 ရှင်းမည်" ကို သီးသန့် နှိပ်ရမည်
  const groupBody = (g) => {
    const body = {};
    for (const f of g.fields) {
      if (f.secret) {
        if (!typed[f.k]) continue;
        const v = String(vals[f.k] ?? '').trim();
        if (v === '') continue;
        body[f.k] = v;
      } else {
        body[f.k] = String(val(f)).trim();
      }
    }
    return body;
  };

  // သိမ်းထားပြီးသား secret ကို ရှင်းခြင်း (__CLEAR__ sentinel) — ဗလာ ပို့ခြင်းနှင့် မတူ
  const clearSecret = async (g, f) => {
    if (!window.confirm(t('သိမ်းထားပြီးသား တန်ဖိုးကို ရှင်းမည်လား?') + '\n' + f.label)) return;
    setBusy('save:' + g.key);
    try {
      await api.put('/api/settings', { [f.k]: HUB_CLEAR }, { skipGuard: true });
      toast(t('ရှင်းပြီးပါပြီ — ဤဆက်တင် ပြန်လည် သတ်မှတ်ရန် လိုအပ်ပါသည်'));
      setTyped((s) => { const n = { ...s }; delete n[f.k]; return n; });
      setVals((s) => { const n = { ...s }; delete n[f.k]; return n; });
      refresh();
    } catch (e) { toast(e.message, 'error'); }
    finally { setBusy(''); }
  };

  const saveGroup = async (g) => {
    const body = groupBody(g);
    const hasSecret = Object.keys(body).some((k) => HUB_SECRETS.includes(k));
    if (!Object.keys(body).length) { toast(t('ပြောင်းလဲမှု မရှိပါ — တန်ဖိုး ရိုက်ပြီးမှ သိမ်းပါ'), 'warning'); return; }
    if (hasSecret && !window.confirm(t('Secret (key/password) ပြောင်းလဲမှုကို သိမ်းမည်လား?'))) return;
    setBusy('save:' + g.key);
    try {
      const res = await api.put('/api/settings', body, { skipGuard: true });
      const warn = res?.telegramWebhook && !res.telegramWebhook.ok ? ` — ⚠️ Telegram webhook: ${res.telegramWebhook.error}` : '';
      toast(t('✅ သိမ်းပြီးပါပြီ — restart မလိုဘဲ ချက်ချင်း သက်ရောက်သည်') + warn, warn ? 'warning' : 'success');
      // ရိုက်ထားသော secret များကို ရှင်းလိုက် (သိမ်းပြီးသားဆို badge က ပြမည်)
      setTyped((s) => { const n = { ...s }; for (const f of g.fields) if (f.secret) delete n[f.k]; return n; });
      setVals((s) => { const n = { ...s }; for (const f of g.fields) if (f.secret) delete n[f.k]; return n; });
      refresh();
    } catch (e) { toast(e.message, 'error'); }
    finally { setBusy(''); }
  };

  const testGroup = async (g) => {
    if (!g.test) return;
    setBusy('test:' + g.key);
    try {
      let res = null;
      if (g.test === 'gemini') {
        res = await api.post('/api/settings/test-gemini', {
          gemini_api_key: typed.gemini_api_key ? String(vals.gemini_api_key || '').trim() : undefined,
          gemini_model: String(val({ k: 'gemini_model', secret: false }) || '').trim() || undefined,
        });
      } else if (g.test === 'telegram') {
        res = await api.post('/api/settings/test-telegram', {
          tg_token: typed.tg_token ? String(vals.tg_token || '').trim() : undefined,
          tg_chat_id: String(val({ k: 'tg_chat_id', secret: false }) || '').trim(),
        });
      } else if (g.test === 'email') {
        const b = {};
        for (const f of g.fields) {
          if (f.secret) { if (typed[f.k]) b[f.k] = String(vals[f.k] || '').trim(); }
          else b[f.k] = String(val(f) || '').trim();
        }
        res = await api.post('/api/settings/test-email', b); // server က သိမ်းထားပြီးသား secret နှင့် ပေါင်းစမ်းသည်
      } else if (g.test === 'mega') {
        res = await api.post('/api/settings/test-mega', {
          mega_email: String(val({ k: 'mega_email', secret: false }) || '').trim(),
          mega_password: typed.mega_password ? String(vals.mega_password || '').trim() : undefined,
        });
      }
      toast(res?.message || t('✅ စမ်းသပ်မှု အောင်မြင်ပါပြီ'));
    } catch (e) { toast(e.message, 'error'); }
    finally { setBusy(''); }
  };

  const fieldInput = (f) => {
    if (f.select) {
      return <SearchableSelect options={f.select} value={val(f)} onChange={(v) => onChangeField(f, v)} placeholder={t(f.label)} />;
    }
    if (f.secret) {
      const has = !!stored(f.k);
      return (
        <input type="password" className="input mono" value={vals[f.k] || ''} onChange={(e) => onChangeField(f, e.target.value)}
          placeholder={has ? '•••••••• (သိမ်းပြီး — ပြောင်းလိုမှ ရိုက်ပါ)' : (f.placeholder || '••••••••')} autoComplete="new-password" />
      );
    }
    return <input className="input mono" value={val(f)} onChange={(e) => onChangeField(f, e.target.value)} placeholder={f.placeholder || ''} />;
  };

  // Row တစ်ခုချင်း — ဖွင့်လျှင် အကွက်များ + စမ်း/သိမ်း/အပြည့်အစုံ link
  const row = (g) => {
    const isOpen = open === g.key;
    const ready = !!stored(g.secretKey);
    const TestIcon = { gemini: '🤖', telegram: '💬', email: '📧', mega: '☁️' }[g.test] || '🔌';
    return (
      <div key={g.key} style={{ border: '1px solid var(--border)', borderRadius: 10, overflow: 'hidden' }}>
        <button type="button" onClick={() => setOpen(isOpen ? '' : g.key)} className="row-between"
          style={{ width: '100%', gap: 10, padding: '10px 12px', background: 'transparent', border: 'none', cursor: 'pointer', textAlign: 'left' }}>
          <div className="col" style={{ gap: 2, minWidth: 0, flex: 1 }}>
            <span className="text-sm bold">{g.icon} {g.name}
              {!seer
                ? <span className="badge" style={{ marginLeft: 8 }}>{t('🔒 Admin သာ မြင်ရ')}</span>
                : ready
                  ? <span className="badge badge-available" style={{ marginLeft: 8 }}>{t('✅ သတ်မှတ်ပြီး')}</span>
                  : <span className="badge badge-withdrawn" style={{ marginLeft: 8 }}>{t('⚠️ မသတ်မှတ်ရသေး')}</span>}
            </span>
            <span className="text-xs muted">{g.use}</span>
          </div>
          <span className="text-xs muted" style={{ whiteSpace: 'nowrap' }}>{isOpen ? t('ပိတ် ↑') : t('ဖွင့် ▾')}</span>
        </button>
        {isOpen && (
          <div style={{ padding: '4px 12px 12px', borderTop: '1px solid var(--border)' }}>
            {g.note && <div className="text-xs" style={{ margin: '10px 0', padding: '8px 10px', border: '1px dashed var(--border-2)', borderRadius: 8, background: 'var(--surface)' }}>{g.note}</div>}
            <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', marginTop: 10 }}>
              {g.fields.map((f) => (
                <div className="field" key={f.k}>
                  <label>{t(f.label)}{f.secret && stored(f.k) ? <span className="text-xs muted"> — {t('သိမ်းထားပြီး')}</span> : null}</label>
                  <div className="row" style={{ gap: 8 }}>
                    {fieldInput(f)}
                    {f.secret && stored(f.k) && !typed[f.k] && (
                      <button className="btn btn-outline" type="button" disabled={busy === 'save:' + g.key}
                        title={t('သိမ်းထားပြီးသား တန်ဖိုးကို ရှင်းမည်')} onClick={() => clearSecret(g, f)}>🗑</button>
                    )}
                  </div>
                  {f.hint && <div className="hint">{t(f.hint)}</div>}
                </div>
              ))}
            </div>
            <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
              {g.test && (
                <button className="btn btn-outline" disabled={busy === 'test:' + g.key} onClick={() => testGroup(g)}>
                  {busy === 'test:' + g.key ? t('စမ်းနေသည်…') : `${TestIcon} ${t('စမ်းသပ်မည်')}`}
                </button>
              )}
              <button className="btn btn-primary" disabled={busy === 'save:' + g.key || !typedSecretAny(g)} onClick={() => saveGroup(g)}>
                {busy === 'save:' + g.key ? t('သိမ်းနေသည်…') : '💾 ' + t('သိမ်းမည်')}
              </button>
              {g.link && (
                <button className="btn btn-outline" onClick={() => navigate(g.link.to)}>📍 {g.link.label}</button>
              )}
            </div>
          </div>
        )}
      </div>
    );
  };

  // အနည်းဆုံး တစ်ကွက် ပြောင်းထားမှ သိမ်း/ဖျက် ခလုတ် အလုပ်လုပ်စေရန်
  function typedSecretAny(g) {
    return g.fields.some((f) => (f.secret ? typed[f.k] : String(val(f)) !== stored(f.k)));
  }

  const GROUPS = [
    {
      key: 'gemini', icon: '🤖', name: 'AI — Gemini', secretKey: 'gemini_api_key', test: 'gemini',
      use: t('Script Studio · FB/TikTok Script · AI ဖော်ပြချက် · Smart Search'),
      fields: [
        { k: 'gemini_api_key', label: 'Gemini API Key', secret: true, placeholder: 'AIza…', hint: t('aistudio.google.com/apikey တွင် အခမဲ့ ရယူနိုင်သည် · server/.env → GEMINI_API_KEY လည်း အလုပ်လုပ်သည် (ဤနေရာက ဦးစားပေး)') },
        { k: 'gemini_model', label: 'Model', select: [{ value: 'gemini-2.5-flash', label: 'gemini-2.5-flash (အမြန် — မူလ)' }, { value: 'gemini-2.5-flash-lite', label: 'gemini-2.5-flash-lite (အသေး/ဈေးသက်သာ)' }, { value: 'gemini-2.5-pro', label: 'gemini-2.5-pro (ပိုတိကျ)' }], hint: t('env GEMINI_MODEL မရှိလျှင် ဤတန်ဖိုး သုံးမည်') },
      ],
    },
    {
      key: 'telegram', icon: '💬', name: t('Telegram Bot'), secretKey: 'tg_token', test: 'telegram',
      use: t('OTP code · မေးမြန်းချက် အသိပေးချက် · Cloud Backup ကို Telegram သို့ ပို့ရန်'),
      fields: [
        { k: 'tg_token', label: t('Bot Token'), secret: true, placeholder: '123456789:AA…', hint: t('@BotFather → /newbot · သိမ်းလိုက်သည်နှင့် webhook + bot အမည် အလိုအလျောက် မှတ်ပုံတင်ပေးမည်') },
        { k: 'tg_chat_id', label: 'Chat ID', placeholder: '-1001234567890', hint: t('OTP/အသိပေးချက် ရမည့် chat သို့ channel အမှတ် — မသိလျှင် @userinfobot သို့ /start ပို့ပါ') },
      ],
      link: { to: '/app/admin?tab=email', label: t('အီးမေးလ် tab → Telegram အပိုင်း') },
    },
    {
      key: 'email', icon: '📧', name: t('Email (SMTP / Mail API)'), secretKey: 'mail_api_key', test: 'email',
      use: t('Customer မေးမြန်းချက်အသစ် email အသိပေးချက် · OTP'),
      fields: [
        { k: 'mail_api', label: t('ပို့ပေးနည်း'), select: [{ value: '', label: 'Gmail/SMTP (smtp.gmail.com)' }, { value: 'brevo', label: 'Brevo API ⭐ (SMTP ပိတ်ထားသော hosting အတွက် — အခမဲ့ 300 စောင်/နေ့)' }, { value: 'sendgrid', label: 'SendGrid API' }, { value: 'resend', label: 'Resend API' }], hint: t('Mail API ရွေးလျှင် HTTPS ဖြင့် ပို့သည် (SMTP ထက် ဦးစားပေး)') },
        { k: 'mail_api_key', label: 'Mail API Key', secret: true, placeholder: 'API key…', hint: t('Brevo → SMTP & API → API Keys · SendGrid/Resend → API Keys') },
        { k: 'mail_from_email', label: t('ပို့မည့် လိပ်စာ (From Email)'), placeholder: 'info@company.com', hint: t('API provider တွင် အတည်ပြုထားသော လိပ်စာ — ဗလာလျှင် SMTP User သုံး') },
        { k: 'smtp_host', label: 'SMTP Host', placeholder: 'smtp.gmail.com' },
        { k: 'smtp_port', label: 'SMTP Port', placeholder: '587' },
        { k: 'smtp_user', label: t('ပို့မည့် လိပ်စာ (SMTP User)'), placeholder: 'umtk.realestate@gmail.com' },
        { k: 'smtp_pass', label: t('SMTP App Password'), secret: true, placeholder: 'abcd efgh ijkl mnop', hint: t('Gmail → App Password (space ပါလျှင်လည်း အလိုအလျောက် ဖြုတ်ပေးသည်) · အသိပေးချက် ဖွင့်/ပိတ်နှင့် လက်ခံမည့် email ကို ဤ tab တွင် သတ်မှတ်သည်') },
      ],
      link: { to: '/app/admin?tab=email', label: t('အပြည့်အစုံ (ဖွင့်/ပိတ် · လက်ခံမည့် email)') },
    },
    {
      key: 'mega', icon: '☁️', name: 'MEGA (Cloud Backup)', secretKey: 'mega_password', test: 'mega',
      use: t('backup ဖိုင်ကို MEGA သို့ အလိုအလျောက် တင်ရန်'),
      fields: [
        { k: 'mega_email', label: 'MEGA Email', placeholder: 'name@example.com' },
        { k: 'mega_password', label: 'MEGA Password', secret: true, placeholder: '••••••••' },
      ],
      note: t('MEGA အပိုင်း အပြည့်အစုံ (ဖွင့်/ပိတ် · folder · အလိုအလျောက် backup အချိန်) ကို "Backup & Restore" စာမျက်နှာတွင် ဆက်လက် သတ်မှတ်နိုင်သည် — key များမှာ တူညီသည်'),
      link: { to: '/app/backup', label: t('Backup & Restore →') },
    },
    {
      // 📍 ကို emoji ဖြင့် — 🗺️ (U+1F5FA) သည် font တချို့တွင် glyph မရှိဘဲ အမဲကွက် ဖြစ်နေသည်
      key: 'maps', icon: '📍', name: t('Google Maps API Key'), secretKey: 'google_maps_api_key', test: null,
      use: t('မြေပုံ key များအတွက် နေရာ — လက်ရှိ မြေပုံများတွင် အသုံးမပြုသေးပါ'),
      fields: [{ k: 'google_maps_api_key', label: 'Google Maps API Key', secret: true, placeholder: 'AIza…' }],
      note: t('⚠️ လက်ရှိ မြေပုံများသည် key မလိုသော OpenStreetMap / CARTO / Esri tiles ဖြင့် ပြသသည် — ဤ key ကို ယခု အသုံးမပြုသေးပါ (သိမ်းထားနိုင်သည် · စာဝှက်ပြီး သိမ်းမည်)'),
    },
  ];

  return (
    <div className="col" style={{ gap: 22 }}>
      <section>
        <div className="section-title"><span className="s-icon">🔑</span> {t('API Keys / ချိတ်ဆက်မှုများ')}
          <span className="section-sub">{t('System မှ သုံးသော key/password အားလုံး — ဤတစ်နေရာတည်းမှ ထည့် · စမ်း · သိမ်းနိုင်သည်')}</span>
        </div>
        <div className="card card-pad">
          <div className="text-xs muted" style={{ marginBottom: 10, lineHeight: 1.8 }}>
            🔐 {t('လုံခြုံရေး — သိမ်းထားပြီးသား key/password များကို ဤစာမျက်နှာတွင် ပြန်မပြပါ (•••••••• သာ)။ မရိုက်ဘဲ သိမ်းလျှင် ရှိပြီးသား တန်ဖိုးကို မထိပါ · "ဖျက်မည်" ကသာ ရှင်းသည်။ သိမ်းပြီးတာနှင့် server restart မလိုဘဲ ချက်ချင်း သက်ရောက်သည်။')}
            {!seer && <div style={{ marginTop: 6 }}>ℹ️ {t('သင်သည် Admin မဟုတ်သဖြင့် သိမ်းထားပြီးသား key/password များကို server က မပြသပါ — badge ကို "🔒 Admin သာ မြင်ရ" ဟု ပြထားသည် (ရိုက်ထည့်၍ သိမ်းနိုင်ပါသည်)')}</div>}
          </div>
          <div className="col" style={{ gap: 8 }}>{GROUPS.map(row)}</div>
        </div>
      </section>
      <div className="text-xs muted" style={{ lineHeight: 1.8, padding: '8px 12px', border: '1px dashed var(--border-2)', borderRadius: 8, background: 'var(--surface)' }}>
        💡 {t('key မရှိလျှင်လည်း AI/အီးမေးလ်/backup မဟုတ်သော အင်္ဂါရပ်အားလုံး ပုံမှန် အလုပ်လုပ်သည်')}
      </div>
    </div>
  );
}

/* ---------------- Email အသိပေးချက် (Administration → email tab) — စနစ် (SettingsTab) မှ ရွေ့လာသည် ---------------- */
function EmailSettingsTab() {
  const { t } = useLang();
  const h = useBrandForm();
  const { settings, form, set, save, testEmail } = h;
  if (!isFullSettings(settings)) return <PageSkeleton variant="form" />;
  return (
      <div className="col" style={{ gap: 22 }}>
      <section>
        <div className="section-title"><span className="s-icon">📧</span> {t('အီးမေးလ် အသိပေးချက်')}
          <span className="section-sub">{t('Customer မေးမြန်းချက်အသစ်ဝင်တိုင်း သင့် email သို့ ပို့ပေးမည်')}</span>
        </div>
        <div className="card card-pad">
          <label className="row" style={{ gap: 8, cursor: 'pointer', alignItems: 'center', marginBottom: 12 }}>
            <input type="checkbox" checked={form.smtp_enabled === '1'} onChange={(e) => set('smtp_enabled', e.target.checked ? '1' : '0')} style={{ width: 17, height: 17, accentColor: 'var(--brand)' }} />
            <b>{t('အီးမေးလ်အသိပေးချက် ဖွင့်မည်')}</b>
            <span className="text-xs muted">{t('— မေးမြန်းချက်အသစ်ဝင်လျှင် အောက်ပါ လိပ်စာသို့ email ရောက်မည်')}</span>
          </label>
          <div className="field" style={{ maxWidth: 520, marginBottom: 12 }}>
            <label>{t('ပို့ပေးနည်း')}</label>
            <SearchableSelect options={[{ value: '', label: 'Gmail/SMTP (smtp.gmail.com)' }, { value: 'brevo', label: t('Brevo API — Render ကဲ့သို့ SMTP ပိတ်ထားသော hosting အတွက် ⭐ (အခမဲ့ 300 စောင်/နေ့)') }, { value: 'sendgrid', label: 'SendGrid API' }, { value: 'resend', label: 'Resend API' }]} value={form.mail_api || ''} onChange={(v) => set('mail_api', v)} placeholder={t("ပို့ပေးနည်း")} />
            <div className="hint">{t('Render ပေါ်တွင် Gmail SMTP က ပိတ်ထားတတ်သည် — ရွေးပြီး API Key ထည့်လျှင် HTTPS ဖြင့် ပို့သည် (SMTP ထက် ဦးစားပေး)')}</div>
          </div>
          <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))' }}>
            {(form.mail_api || '') !== '' && (<>
              <div className="field">
                <label>Mail API Key</label>
                <input type="password" className="input mono" value={form.mail_api_key || ''} onChange={(e) => set('mail_api_key', e.target.value)} placeholder="API key…" autoComplete="new-password" />
                <div className="hint">{t('Brevo → SMTP & API → API Keys · SendGrid → API Keys · Resend → API Keys (မပြောင်းလိုပါက ဗလာထားပါ)')}</div>
              </div>
              <div className="field">
                <label>{t('ပို့မည့် လိပ်စာ (From Email)')}</label>
                <input className="input" value={form.mail_from_email || ''} onChange={(e) => set('mail_from_email', e.target.value)} placeholder="info@company.com" />
                <div className="hint">{t('API provider တွင် အတည်ပြုထားသော လိပ်စာ ဖြစ်ရန် လိုသည် — ဗလာလျှင် SMTP User သုံး')}</div>
              </div>
              <div className="field">
                <label>{t('ပို့မည့် အမည် (From Name)')}</label>
                <input className="input" value={form.mail_from_name || ''} onChange={(e) => set('mail_from_name', e.target.value)} placeholder="UMTK Real Estate" />
                <div className="hint">{t('ဗလာလျှင် Sender အမည် သုံး')}</div>
              </div>
            </>)}
            <div className="field">
              <label>SMTP Host</label>
              <input className="input mono" value={form.smtp_host || ''} onChange={(e) => set('smtp_host', e.target.value)} placeholder="smtp.gmail.com" />
              <div className="hint">{t('Gmail အတွက် smtp.gmail.com (SMTP mode အတွက်သာ — အခြားဆာဗာများ မူလအတိုင်း ထားနိုင်သည်)')}</div>
            </div>
            <div className="field">
              <label>SMTP Port</label>
              <input className="input mono" value={form.smtp_port || ''} onChange={(e) => set('smtp_port', e.target.value)} placeholder="587" />
              <div className="hint">{t('Gmail: 587 (သို့မဟုတ် SSL ဆိုလျှင် 465)')}</div>
            </div>
            <div className="field">
              <label>{t('ပို့မည့် Gmail လိပ်စာ (SMTP User)')}</label>
              <input className="input" value={form.smtp_user || ''} onChange={(e) => set('smtp_user', e.target.value)} placeholder="umtk.realestate@gmail.com" />
              <div className="hint">{t('ပို့မည့် Gmail အကောင့် အပြည့်အစုံ')}</div>
            </div>
            <div className="field">
              <label>App Password</label>
              <input type="password" className="input mono" value={form.smtp_pass || ''} onChange={(e) => set('smtp_pass', e.target.value)} placeholder="••••••••••••••••" autoComplete="new-password" />
              <div className="hint">{t('Gmail စကားဝှက် မဟုတ်ပါ — App Password (16 လုံး) သာ။ မပြောင်းလိုပါက ဗလာထားပါ')}</div>
            </div>
            <div className="field">
              <label>{t('Sender အမည်/လိပ်စာ (Optional)')}</label>
              <input className="input" value={form.smtp_from || ''} onChange={(e) => set('smtp_from', e.target.value)} placeholder="UMTK Real Estate" />
              <div className="hint">{t('ဗလာထားလျှင် smtp_user ကိုပင် သုံးမည်')}</div>
            </div>
            <div className="field">
              <label>{t('မေးမြန်းချက်ရောက်မည့် လိပ်စာ (Notify Email)')}</label>
              <input className="input" value={form.notify_email || ''} onChange={(e) => set('notify_email', e.target.value)} placeholder="owner@gmail.com" />
              <div className="hint">{t('ဗလာထားလျှင် smtp_user သို့ ရောက်မည်')}</div>
            </div>
          </div>

          <div style={{ marginTop: 18, borderTop: '1px solid var(--border-2)', paddingTop: 14 }}>
            <div className="section-title" style={{ marginBottom: 8 }}><span className="s-icon">💬</span> {t('Telegram အသိပေးချက်')}
              <span className="section-sub">{t('မေးမြန်းချက်အသစ်ဝင်တိုင်း သင့် Telegram ဖုန်းထဲသို့ တိုက်ရိုက် ရောက်မည် (အမြန်ဆုံး)')}</span>
            </div>
            <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))' }}>
              <div className="field">
                <label>{t('Bot Token (Telegram)')}</label>
                <input type="password" className="input mono" value={form.tg_token || ''} onChange={(e) => set('tg_token', e.target.value)} placeholder="123456:ABC-DEF…" autoComplete="new-password" />
                <div className="hint">{t('BotFather (@BotFather) မှ bot အသစ်ဆောက်ပြီး token ယူပါ — OTP/Backup နှင့် အတူ သုံးမည်')}</div>
              </div>
              <div className="field">
                <label>{t('Telegram Chat ID')}</label>
                <input className="input mono" value={form.notify_telegram_chat || ''} onChange={(e) => set('notify_telegram_chat', e.target.value)} placeholder="-1001234567890 (သို့) 123456789" />
                <div className="hint">{t('ဖုန်းထဲ ရောက်စေမည့် chat — ဘယ်လိုရှာမလဲ? အောက်ပါ အဆင့်များ ကြည့်ပါ')}</div>
              </div>
            </div>
            <details style={{ marginTop: 8, border: '1px solid var(--border)', borderRadius: 10, padding: '10px 14px', background: 'var(--surface-2)' }}>
              <summary style={{ cursor: 'pointer', fontWeight: 600, fontSize: '.92em' }}>{t('🤖 Telegram Chat ID ဘယ်လိုရှာမလဲ? (အဆင့် ၅ ခု)')}</summary>
              <ol style={{ margin: '10px 0 4px', paddingLeft: 20, fontSize: '.88em', lineHeight: 1.9 }}>
                <li><b>Telegram</b>{t(' အက်ပ်ထဲ ဝင်ပြီး')} <b>@BotFather</b>{t('ကို ရှာပါ →')} <b>/newbot</b>{t('နှိပ်ပြီး bot နာမည် ပေးပါ →')} <b>token</b>{t('ရပါမည် — အပေါ်က Bot Token ထဲ ထည့်ပါ')}</li>
                <li>{t('သင့် bot အသစ်ကို ဖွင့်ပြီး')} <b>Start</b>{t('နှိပ်ပါ (message တစ်ခု ပို့ပေးပါ)')}</li>
                <li>Browser မှာ <b>https://api.telegram.org/bot&lt;TOKEN&gt;/getUpdates</b>{t(' ဖွင့်ပါ (TOKEN နေရာမှာ သင့် token ထည့်)')}</li>
                <li>{t('အဖြေထဲက')} <b>{'"chat": { "id": -1001234567890 }'}</b>{t(' ကို ရှာပါ — ထို')} <b>id</b>{t('က သင့် Chat ID ပါ')}</li>
                <li>{t('ထို')} <b>Chat ID</b>{t('ကို အပေါ်က အကွက်ထဲ ထည့်ပြီး သိမ်းပါ — စမ်းရန် "သိမ်းမည်" နှိပ်ပြီး စုံစမ်းမှု တစ်ခု ပို့ကြည့်ပါ')}</li>
              </ol>
            </details>
          </div>

          <details style={{ marginTop: 10, border: '1px solid var(--border)', borderRadius: 10, padding: '10px 14px', background: 'var(--surface-2)' }}>
            <summary style={{ cursor: 'pointer', fontWeight: 600, fontSize: '.92em' }}>{t('🔑 Gmail App Password ဘယ်လိုထုတ်မလဲ? (အဆင့် ၆ ခု)')}</summary>
            <ol style={{ margin: '10px 0 4px', paddingLeft: 20, fontSize: '.88em', lineHeight: 1.9 }}>
              <li><b>myaccount.google.com</b>{t('ကို browser မှာ ဖွင့်ပြီး ပို့မည့် Gmail နဲ့ ဝင်ပါ')}</li>
              <li>{t('ဘယ်ဘက် menu မှ')}<b>{t('Security (လုံခြုံရေး)')}</b>{t('ကို နှိပ်ပါ')}</li>
              <li><b>{t('2-Step Verification (အဆင့် ၂ ဆင့် အတည်ပြုခြင်း)')}</b>{t('ကို')}<b>{t('အရင်ဖွင့်ထားရပါမည်')}</b>{t('— App Password ထုတ်လို့ရဖို့ မဖြစ်မနေ လိုအပ်သည်')}</li>
              <li>{t('ထိုစာမျက်နှာထဲမှာ')}<b>App passwords</b>{t('ဆိုတာကို ရှာပြီး ဝင်ပါ')}</li>
              <li>App: <b>Mail</b>{t('ရွေးပါ · Device:')}<b>Other</b>{t('ရွေးပြီး "UMTK" လို နာမည်ထည့်ပါ →')}<b>Generate</b>{t('နှိပ်ပါ')}</li>
              <li>{t('ရလာတဲ့')}<b>{t('16 လုံး (စာလုံး ၄ အုပ်စု)')}</b>{t('ကို ကော်ပီကူးပြီး အပေါ်က')}<b>App Password</b>{t('အကွက်ထဲ ထည့်ပါ')}</li>
            </ol>
            <div className="text-xs muted" style={{ marginTop: 6 }}>{t('💡 သတိ — App Password ကို တစ်ခါပဲ ပြပါသည်။ ပျောက်သွားလျှင် အသစ်ထုတ်လို့ရပါသည်။')}</div>
          </details>

          <div className="text-xs muted" style={{ marginTop: 10, lineHeight: 1.8, padding: '8px 12px', border: '1px dashed var(--border-2)', borderRadius: 8, background: 'var(--surface)' }}>
            ⚠️ <b>{t('Test email မှာ timeout / ဆိုင်းနေလျှင်:')}</b> Render (နှင့် cloud hosting အများစု) မှ SMTP port များ (587/465) ကို ပိတ်ထားသည် — Gmail ဖြစ်ဖြစ် ဘယ် SMTP ဖြစ်ဖြစ် မရနိုင်ပါ။
            ✅ ဖြေရှင်းနည်း: အပေါ်က <b>{t('ပို့ပေးနည်း → Brevo API')}</b>{t('ရွေးပါ —')}<b>brevo.com</b>{t('တွင် အခမဲ့ အကောင့်ဖွင့်ပြီး')}<b>SMTP & API → API Keys</b> မှ key ယူကာ အပေါ်မှာ ထည့်ပါ (၁ မိနစ်ခန့်) — HTTPS ဖြင့် ပို့သောကြောင့် Render ပေါ်တွင် အလုပ်လုပ်သည် (နေ့စဉ် ၃၀၀ စောင် အခမဲ့၊ ကဒ်မလို)
          </div>
          <div className="row" style={{ gap: 10, justifyContent: 'space-between', flexWrap: 'wrap', marginTop: 12 }}>              <div className="text-sm muted">{t('ဖြည့်ပြီးပါက အရင် "Test email စမ်းပို့ပါ" ဖြင့် စစ်ပါ — ပြီးမှ "သိမ်းမည်" နှိပ်ပါ')}</div>
            <div className="row email-actions" style={{ gap: 8 }}>
              <button className="btn btn-outline" onClick={testEmail}><IconMail />{t('Test email စမ်းပို့ပါ')}</button>
              <button className="btn btn-primary" onClick={save}>{t('💾 အီးမေးလ်ဆက်တင်များ သိမ်းမည်')}</button>
            </div>
          </div>
        </div>
      </section>
      </div>
  );
}

/* ---------------- Unit စာရင်းများ (Administration → units tab) — စနစ် (SettingsTab) မှ ရွေ့လာသည် ---------------- */
function UnitSettingsTab() {
  const { t } = useLang();
  const h = useBrandForm();
  const { settings, dd, setDdList, saveDropdowns } = h;
  if (!isFullSettings(settings)) return <PageSkeleton variant="form" />;
  return (
      <div className="col" style={{ gap: 22 }}>
      <section>
        <div className="section-title"><span className="s-icon">📋</span> {t('Unit စာရင်းများ')}
          <span className="section-sub">{t('Dropdown/ရွေးစရာများ — Data List')}</span>
        </div>
        <div className="card card-pad">
          <p className="text-sm muted mb-3">{t('item အသစ်ကို ရိုက်ပြီး "ထည့်မည်" နှိပ်ပါ (သို့မဟုတ် Enter နှိပ်ပါ)၊ ဖျက်ရန် chip ပေါ်က × ကို နှိပ်ပါ။ သိမ်းပြီးတာနဲ့ အိမ်ခြံမြေဖောင်နှင့် စာရင်းများမှာ ချက်ချင်း သက်ရောက်သည်')}</p>
          {dd && (
            <div className="grid grid-2">
              <div className="field">
                <label>{t('ဧရိယာ ယူနစ်များ (Unit)')}</label>
                <ListEditor value={dd.area_units || []} onChange={(arr) => setDdList('area_units', arr)} placeholder={t("ဥပမာ — sqft")} />
                <div className="hint">{t('ဧက/စတုရန်းပေ/စတုရန်းမီတာ/ပေစတုရန်း — ယူနစ်နာမည် (key) ကို မပြောင်းပါနှင့်')}</div>
              </div>
              <div className="field">
                <label>{t('ငွေကြေးများ (Currency)')}</label>
                <ListEditor value={dd.currencies || []} onChange={(arr) => setDdList('currencies', arr)} placeholder={t("ဥပမာ — USD")} />
                <div className="hint">{t('MMK, USD, THB, SGD, EUR, JPY — နိုင်ငံတကာ ကုဒ် (code) ကို သုံးပါ')}</div>
              </div>
              <div className="field">
                <label>{t('အိမ်ခြံမြေ အမျိုးအစားများ')}</label>
                <ListEditor value={dd.property_types || []} onChange={(arr) => setDdList('property_types', arr)} placeholder={t("ဥပမာ — villa:ဗီလာ")} />
                <div className="hint">{t('key:label ပုံစံ သုံးနိုင်သည် — ဥပမာ villa:ဗီလာ')}</div>
              </div>
              <div className="field">
                <label>{t('မျက်နှာမူများ')}</label>
                <ListEditor value={dd.facings || []} onChange={(arr) => setDdList('facings', arr)} placeholder={t("ဥပမာ — တောင်")} />
              </div>
              <div className="field">
                <label>{t('မြေအမျိုးအစားများ')}</label>
                <ListEditor value={dd.land_types || []} onChange={(arr) => setDdList('land_types', arr)} placeholder={t("ဥပမာ — လယ်မြေ")} />
              </div>
              <div className="field">
                <label>{t('စာရွက်စာတမ်း အမျိုးအစားများ')}</label>
                <ListEditor value={dd.doc_types || []} onChange={(arr) => setDdList('doc_types', arr)} placeholder={t("ဥပမာ — ဂရန်")} />
              </div>
              <div className="field">
                <label>{t('အင်္ဂါရပ်များ (Features)')}</label>
                <ListEditor value={dd.features || []} onChange={(arr) => setDdList('features', arr)} placeholder={t("ဥပမာ — ကားပါကင်")} />
              </div>
              <div className="field">
                <label>{t('အခြေအနေ / ရည်ရွယ်ချက် (သတိထားပါ)')}</label>
                <div className="text-xs muted mb-1">{t('အခြေအနေ')}: {(dd.statuses || []).join(', ')} · {t('ရည်ရွယ်ချက်')}: {(dd.purposes || []).join(', ')}</div>
                <div className="text-xs" style={{ color: 'var(--warning-readable)' }}>{t('⚠️ အခြေအနေနှင့် ရည်ရွယ်ချက် စာရင်းကို ပြောင်းလဲပါက ဒေတာတည်ဆောက်ပုံနှင့် မကိုက်နိုင် — မလိုအပ်ပါက မပြောင်းပါနှင့်')}</div>
              </div>
            </div>
          )}
          <div className="row" style={{ gap: 10, justifyContent: 'flex-end', marginTop: 8, flexWrap: 'wrap' }}>
            <div className="text-sm muted" style={{ marginRight: 'auto' }}>{t('Unit စာရင်းများကို ပြင်ပြီးမှသာ ဤခလုတ်ဖြင့် သိမ်းပါ')}</div>
            <button className="btn btn-primary" onClick={saveDropdowns}>{t('💾 Unit စာရင်းများ သိမ်းမည်')}</button>
          </div>
        </div>
      </section>
      </div>
  );
}

/* ---------------- နေရာစာရင်းများ (မြို့နယ်/ရပ်ကွက် — စီမံထားသော စာရင်း) ---------------- */
function LocationsTab() {
  const { t } = useLang();
  const { toast } = useToast();
  const confirm = useConfirm();
  const [tree, setTree] = useState([]);
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({ region: '', township: '', ward: '' });
  const [busy, setBusy] = useState(false);
  const [syncing, setSyncing] = useState(false);
  // "➕ အသစ်ထည့်မည်" ရွေးထားသော အကွက် ('region' | 'township' | 'ward')
  const [adding, setAdding] = useState(null);
  // add-new ရိုက်ထည့်ထားသော အမည်များ — field တစ်ခုချင်းစီ သီးခြား သိမ်းသည်
  // (ယခင်က တစ်ခုတည်း မျှဝေသုံးသောကြောင့် — မြို့နယ် add-new ဖွင့်လိုက်လျှင် တိုင်း ရိုက်ထားသော အမည် ပျက်သွားသည်)
  const [newNames, setNewNames] = useState({ region: '', township: '', ward: '' });
  const setNewName = (field, v) => setNewNames((m) => ({ ...m, [field]: myanmarOnly(v) }));
  const clearNewName = (field) => setNewNames((m) => ({ ...m, [field]: '' }));

  const load = useCallback(async () => {
    try { const res = await api.get('/api/locations'); setTree(res.tree || []); }
    catch (e) { toast(e.message, 'error'); }
  }, [toast]);
  useEffect(() => { load(); }, [load]);

  const add = async () => {
    // add-new ရိုက်ထည့်ထားသော အမည် (ရှိလျှင်) ကို ဦးစားပေး — field တိုင်း သီးခြား ထားထားသည်
    // (မြို့နယ် add-new ဖွင့်ပြီးနောက်မှာလည်း တိုင်း ရိုက်ထားသော အမည် မပျက်)
    const region = (newNames.region || form.region).trim();
    const township = (newNames.township || form.township).trim();
    const ward = (newNames.ward || form.ward).trim();
    if (!region && !township) { toast('တိုင်း/ပြည်နယ် သို့မဟုတ် မြို့နယ် အနည်းဆုံး တစ်ခု ထည့်ပါ', 'warning'); return; }
    setBusy(true);
    try {
      await api.post('/api/locations', { region, township, ward });
      toast(t('ထည့်ပြီးပါပြီ'));
      setForm({ region: '', township: '', ward: '' });
      setAdding(null);
      setNewNames({ region: '', township: '', ward: '' });
      setShowAdd(false);
      load();
    } catch (e) { toast(e.message, 'error'); }
    finally { setBusy(false); }
  };

  // Sync — အိမ်ခြံမြေဒေတာထဲ ရှိနေသော တိုင်း/မြို့နယ်/ရပ်ကွက်များကို ဤစာရင်းထဲ တစ်ခါတည်း ထည့်ပေးသည်
  const sync = async () => {
    setSyncing(true);
    try {
      const res = await api.post('/api/locations/sync');
      const existing = (res.total || 0) - (res.inserted || 0);
      toast(res.inserted
        ? `Sync ပြီးပါပြီ — ${res.inserted} ခု အသစ်ထည့်လိုက်ပါပြီ${existing > 0 ? ` (${existing} ခုက ရှိပြီးသား)` : ''}`
        : t('Sync ပြီးပါပြီ — ထည့်စရာ အသစ် မရှိပါ (အားလုံး ရှိပြီးသား ဖြစ်နေပါပြီ)'));
      load();
    } catch (e) { toast(e.message, 'error'); }
    finally { setSyncing(false); }
  };

  const del = async (what, label) => {
    if (!(await confirm({ title: t('နေရာစာရင်း ဖျက်မည်'), message: `"${label}" ကို ဖျက်မည်လား?`, danger: true, okText: t('ဖျက်မည်') }))) return;
    try {
      await api.del(`/api/locations?${what}`);
      toast(t('ဖျက်ပြီးပါပြီ'));
      load();
    } catch (e) { toast(e.message, 'error'); }
  };

  const count = tree.reduce((n, r) => n + r.townships.length + r.townships.reduce((m, t) => m + t.wards.length, 0), 0);

  // cascade — တိုင်း ရွေးထားလျှင် ထိုတိုင်း၏ မြို့နယ်များ · မြို့နယ် ရွေးထားလျှင် ထိုမြို့နယ်၏ ရပ်ကွက်များ
  const regionOptions = tree.map((r) => r.region);
  const townshipOptions = form.region
    ? (tree.find((r) => r.region === form.region)?.townships || []).map((t) => t.township)
    : tree.flatMap((r) => r.townships.map((t) => t.township));
  const wardOptions = form.township
    ? (tree.flatMap((r) => r.townships).find((t) => t.township === form.township)?.wards || []).map((w) => w.name)
    : tree.flatMap((r) => r.townships.flatMap((t) => t.wards.map((w) => w.name)));

  return (
    <>
      <div className="row-between mb-4" style={{ flexWrap: 'wrap', gap: 10 }}>
        <div>
          <div className="muted text-sm">{t('မြို့နယ်/ရပ်ကွက် စာရင်းကို ကြိုထည့်ထားနိုင်သည် — အိမ်ခြံမြေဖောင်တွင် ရှိပြီးသား စာရင်းမှ ရွေးရပါမည် (တိုင်း/ပြည်နယ် + မြို့နယ် + ရပ်ကွက်/ကျေးရွာ)')}</div>
          <div className="text-xs muted" style={{ marginTop: 4 }}>{t('စုစုပေါင်း')}: {tree.length} {t('တိုင်း/ပြည်နယ်')} · {count} {t('မြို့နယ်/ရပ်ကွက်')}</div>
          <div className="hint" style={{ marginTop: 6, marginBottom: 0 }}>{t('🔄 Sync — အိမ်ခြံမြေစာရင်းများတွင် ရှိနေသော တိုင်း/မြို့နယ်/ရပ်ကွက်များကို ဤစာရင်းထဲ လိုအပ်သလို တစ်ခါတည်း ထည့်ပေးမည်')}</div>
        </div>
        <div className="row" style={{ gap: 8 }}>
          <button className="btn btn-outline btn-sm" onClick={sync} disabled={syncing}>
            {syncing ? t('ထည့်နေသည်…') : <><IconBackup />{t('Sync — အိမ်ခြံမြေစာရင်းမှ ထည့်မည်')}</>}
          </button>
          <button className="btn btn-primary btn-sm" onClick={() => setShowAdd((s) => !s)}>
            {showAdd ? t('ပိတ်မည်') : <><IconPlus />{t('အသစ်ထည့်ရန်')}</>}
          </button>
        </div>
      </div>

      {showAdd && (
        <div className="card card-pad mb-4">
          <div className="card-title"><span className="s-icon">📍</span>{t('နေရာအသစ် ထည့်ရန်')}</div>
          <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
            <div className="field">
              <label>{t('တိုင်း/ပြည်နယ်')}</label>
              <SearchableSelect
                options={regionOptions}
                value={newNames.region || form.region}
                onChange={(v) => { setAdding(null); clearNewName('region'); setForm({ ...form, region: v }); }}
                emptyLabel={t("— ရွေးပါ —")}
                addLabel={t("➕ တိုင်း/ပြည်နယ်သစ် ထည့်မည်…")}
                onAdd={(q) => { setAdding('region'); setForm({ ...form, region: '' }); if (q) setNewName('region', q); }}
              />
              {adding === 'region' && (
                <div className="field" style={{ padding: '10px 12px', border: '1px dashed var(--border)', borderRadius: 8 }}>
                  <div className="muted text-xs mb-1">{t('🆕 တိုင်း/ပြည်နယ်သစ် — အမည် ထည့်လျှင် သိမ်းလိုက်သည်နှင့် စနစ်စာရင်းတွင် ပါသွားမည်')}</div>
                  <input className="input" value={newNames.region} onChange={(e) => setNewName('region', e.target.value)} placeholder={t("ဥပမာ — ရန်ကုန်")} autoFocus />
                  <div className="hint" style={{ marginBottom: 0 }}>{t('မြန်မာစာဖြင့်သာ ထည့်ပါ')}</div>
                </div>
              )}
            </div>
            <div className="field">
              <label>{t('မြို့နယ်')}</label>
              <SearchableSelect
                options={townshipOptions}
                value={newNames.township || form.township}
                onChange={(v) => { setAdding(null); clearNewName('township'); setForm({ ...form, township: v }); }}
                emptyLabel={t("— ရွေးပါ —")}
                addLabel={t("➕ မြို့နယ်သစ် ထည့်မည်…")}
                onAdd={(q) => { setAdding('township'); setForm({ ...form, township: '' }); if (q) setNewName('township', q); }}
              />
              {adding === 'township' && (
                <div className="field" style={{ padding: '10px 12px', border: '1px dashed var(--border)', borderRadius: 8 }}>
                  <div className="muted text-xs mb-1">{t('🆕 မြို့နယ်သစ် — အမည် ထည့်လျှင် သိမ်းလိုက်သည်နှင့် စနစ်စာရင်းတွင် ပါသွားမည်')}</div>
                  <input className="input" value={newNames.township} onChange={(e) => setNewName('township', e.target.value)} placeholder={t("ဥပမာ — ဗဟန်း")} autoFocus />
                  <div className="hint" style={{ marginBottom: 0 }}>{t('မြန်မာစာဖြင့်သာ ထည့်ပါ')}</div>
                </div>
              )}
            </div>
            <div className="field">
              <label>{t('ရပ်ကွက်/ကျေးရွာ')}<span className="text-xs muted">{t('(မထည့်လည်း ရသည်)')}</span></label>
              <SearchableSelect
                options={wardOptions}
                value={newNames.ward || form.ward}
                onChange={(v) => { setAdding(null); clearNewName('ward'); setForm({ ...form, ward: v }); }}
                emptyLabel={t("— ရွေးပါ —")}
                addLabel={t("➕ ရပ်ကွက်/ကျေးရွာသစ် ထည့်မည်…")}
                onAdd={(q) => { setAdding('ward'); setForm({ ...form, ward: '' }); if (q) setNewName('ward', q); }}
              />
              {adding === 'ward' && (
                <div className="field" style={{ padding: '10px 12px', border: '1px dashed var(--border)', borderRadius: 8 }}>
                  <div className="muted text-xs mb-1">{t('🆕 ရပ်ကွက်/ကျေးရွာသစ် — အမည် ထည့်လျှင် သိမ်းလိုက်သည်နှင့် စနစ်စာရင်းတွင် ပါသွားမည်')}</div>
                  <input className="input" value={newNames.ward} onChange={(e) => setNewName('ward', e.target.value)} placeholder={t("ဥပမာ — အမှတ်(၁)ရပ်ကွက်")} autoFocus />
                  <div className="hint" style={{ marginBottom: 0 }}>{t('မြန်မာစာဖြင့်သာ ထည့်ပါ')}</div>
                </div>
              )}
            </div>
          </div>
          <div className="row" style={{ justifyContent: 'flex-end', gap: 8 }}>
            <button className="btn btn-primary" onClick={add} disabled={busy}>{busy ? t('ထည့်နေသည်…') : t('ထည့်မည်')}</button>
          </div>
          <div className="hint">{t('ရှိပြီးသား တိုင်း/မြို့နယ်/ရပ်ကွက်မှ ရွေးနိုင်သည် — အသစ်ဖြစ်လျှင် dropdown ထဲက "➕ အသစ်ထည့်မည်…" ကို ရွေးပြီး အမည် ရိုက်ပါ (သိမ်းလိုက်သည်နှင့် ဤစာရင်းတွင် ပါသွားမည်)')}</div>
        </div>
      )}

      {/* 🌐 နေရာနာမည် ဘာသာပြန် — နာမည်တစ်ခု တစ်ခါ ပြန်လျှင် card · dropdown တွင်ြ ပေါ်သည် */}
      <LocationNameTranslator tree={tree} onSaved={load} />

      <div className="card card-pad">
        {!tree.length && <div className="empty"><IconPin /><h3>{t('နေရာစာရင်း မရှိသေးပါ')}</h3><p className="text-sm muted">{t('"အသစ်ထည့်ရန်" ဖြင့် စတင်ထည့်ပါ')}</p></div>}
        {tree.map((r) => (
          <div key={r.region} className="loc-group">
            <div className="loc-region">
              <span className="loc-caret">🗺️</span>
              <b>{r.region}</b>
              <span className="text-xs muted">({r.townships.length} မြို့နယ်)</span>
              <div className="spacer" />
              <button className="icon-btn danger" title={t("တိုင်း/ပြည်နယ်တစ်ခုလုံး ဖျက်မည်")} onClick={() => del(`region=${encodeURIComponent(r.region)}`, r.region)}><IconTrash /></button>
            </div>
            <div className="loc-townships">
              {r.townships.map((ts) => (
                <div key={ts.township} className="loc-township">
                  <div className="loc-township-row">
                    <span className="loc-caret">🏘️</span>
                    <b>{ts.township}</b>
                    {!!ts.wards.length && <span className="text-xs muted">({ts.wards.length} ရပ်ကွက်)</span>}
                    <div className="spacer" />
                    <button className="icon-btn danger" title={t("မြို့နယ်တစ်ခုလုံး ဖျက်မည်")} onClick={() => del(`township=${encodeURIComponent(ts.township)}&region=${encodeURIComponent(r.region)}`, ts.township)}><IconTrash /></button>
                  </div>
                  {!!ts.wards.length && (
                    <div className="loc-wards">
                      {ts.wards.map((w) => (
                        <span key={w.id} className="loc-ward">
                          {w.name}
                          <button className="loc-ward-x" title={t("ဖျက်မည်")} onClick={() => del(`id=${w.id}`, w.name)}>×</button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
/* ---------------- Testimonials (ဖောက်သည်ချီးကျူးစာများ) ---------------- */
function TestimonialsTab() {
  const { t } = useLang();
  const { toast } = useToast();
  const confirm = useConfirm();
  const [items, setItems] = useState([]);
  const [busy, setBusy] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [agents, setAgents] = useState([]);
  const [form, setForm] = useState({ id: null, name: '', role: '', content: '', rating: 5, approved: true, sort_order: 0, agent_id: '' });

  const load = useCallback(async () => {
    try {
      const [tr, ar] = await Promise.all([api.get('/api/testimonials'), api.get('/api/agents?all=1').catch(() => ({ items: [] }))]);
      setItems(tr.items || []);
      setAgents(ar.items || []);
    }
    catch (e) { toast(e.message, 'error'); }
  }, [toast]);
  useEffect(() => { load(); }, [load]);

  const openAdd = () => {
    setForm({ id: null, name: '', role: '', content: '', rating: 5, approved: true, sort_order: 0, agent_id: '' });
    setShowAdd(true);
  };
  const openEdit = (it) => {
    setForm({ id: it.id, name: it.name, role: it.role || '', content: it.content, rating: it.rating, approved: it.approved, sort_order: it.sort_order, agent_id: it.agent_id || '' });
    setShowAdd(true);
  };

  const save = async () => {
    if (!form.name.trim()) { toast(t('အမည် ထည့်ပါ'), 'warning'); return; }
    if (!form.content.trim()) { toast(t('ချီးကျူးစာ ထည့်ပါ'), 'warning'); return; }
    setBusy(true);
    try {
      if (form.id) await api.put(`/api/testimonials/${form.id}`, form);
      else await api.post('/api/testimonials', form);
      toast(form.id ? t('သိမ်းပြီးပါပြီ') : t('ထည့်ပြီးပါပြီ'));
      setShowAdd(false);
      load();
    } catch (e) { toast(e.message, 'error'); }
    finally { setBusy(false); }
  };

  const toggleApprove = async (it) => {
    try {
      await api.put(`/api/testimonials/${it.id}`, { approved: !it.approved });
      toast(it.approved ? t('ဝှက်ထားပါပြီ (About မှာ မပြတော့ပါ)') : t('ပြသခွင့် ပေးပြီးပါပြီ (About မှာ ပြနေမည်)'));
      load();
    } catch (e) { toast(e.message, 'error'); }
  };

  const del = async (it) => {
    if (!(await confirm({ title: t('ချီးကျူးစာ ဖျက်မည်'), message: `"${it.name}" ၏ ချီးကျူးစာကို ဖျက်မည်လား?`, danger: true, okText: t('ဖျက်မည်') }))) return;
    try { await api.del(`/api/testimonials/${it.id}`); toast(t('ဖျက်ပြီးပါပြီ')); load(); }
    catch (e) { toast(e.message, 'error'); }
  };

  const stars = (n) => '★'.repeat(n) + '☆'.repeat(5 - n);
  const pendingCount = items.filter((i) => !i.approved).length;

  return (
    <>
      <div className="row-between mb-4" style={{ flexWrap: 'wrap', gap: 10 }}>
        <div>
          <div className="muted text-sm">{t('ဖောက်သည်များ၏ ချီးကျူးစာများကို ထည့်ပြီး About စာမျက်နှာတွင် ပြနိုင်သည် — အတည်ပြုထားသော (approved) စာများသာ အများပြည်သူ မြင်ရသည်')}</div>
          <div className="text-xs muted" style={{ marginTop: 4, display: 'flex', alignItems: 'center', gap: 8 }}>
            {t('စုစုပေါင်း')}: {items.length}
            {pendingCount > 0 && (
              <span className="pending-badge" title={t('Website မှ ရေးပို့ထားသော အတည်မပြုရသေးသည့် ချီးကျူးစာများ')}>{t('အတည်မပြုရသေးသော')}: {pendingCount}</span>
            )}
          </div>
        </div>
        <button className="btn btn-primary btn-sm" onClick={openAdd}><IconPlus />{t('အသစ်ထည့်ရန်')}</button>
      </div>

      {showAdd && (
        <div className="card card-pad mb-4">
          <div className="card-title">{form.id ? t('တည်းဖြတ်ရန်') : t('အသစ်ထည့်ရန်')}</div>
          <div className="grid grid-2" style={{ marginTop: 10 }}>
            <div className="field"><label>{t('အမည် *')}</label><input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
            <div className="field"><label>{t('အခန်းကဏ္ဍ (ဥပမာ — အိမ်ဝယ်ယူသူ / ငှားရမ်းသူ)')}</label><input className="input" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} /></div>
            <div className="field"><label>{t('အဆင့်သတ်မှတ်ချက်')} (1–5)</label><input className="input" type="number" min="1" max="5" value={form.rating} onChange={(e) => setForm({ ...form, rating: parseInt(e.target.value, 10) || 5 })} /></div>
            <div className="field"><label>{t('အကျိုးဆောင် (ရွေးချယ်နိုင်)')}</label>
              <SearchableSelect options={agents.map((a) => ({ value: String(a.id), label: a.name }))} value={form.agent_id ? String(form.agent_id) : ''} onChange={(v) => setForm({ ...form, agent_id: v })} emptyLabel={t('— မရွေးပါ —')} placeholder={t('— မရွေးပါ —')} />
            </div>
            <div className="field"><label>{t('စီစဉ်မှု (နံပါတ်ကြီးက ရှေ့)')}</label><input className="input" type="number" value={form.sort_order} onChange={(e) => setForm({ ...form, sort_order: parseInt(e.target.value, 10) || 0 })} /></div>
          </div>
          <div className="field"><label>{t('ချီးကျူးစာ *')}</label><textarea className="textarea" rows="4" value={form.content} onChange={(e) => setForm({ ...form, content: e.target.value })} /></div>
          <label className="row" style={{ gap: 8, margin: '10px 0' }}>
            <input type="checkbox" checked={form.approved} onChange={(e) => setForm({ ...form, approved: e.target.checked })} />
            {t('About စာမျက်နှာတွင် ပြသရန် (အတည်ပြု)')}
          </label>
          <div className="row" style={{ gap: 8 }}>
            <button className="btn btn-primary btn-sm" onClick={save} disabled={busy}>{busy ? t('သိမ်းနေသည်…') : t('သိမ်းမည်')}</button>
            <button className="btn btn-outline btn-sm" onClick={() => setShowAdd(false)}>{t('ပိတ်မည်')}</button>
          </div>
        </div>
      )}

      <div className="table-wrap">
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>{t('အမည်')}</th>
                <th>{t('အခန်းကဏ္ဍ')}</th>
                <th>{t('အကျိုးဆောင်')}</th>
                <th>{t('ချီးကျူးစာ')}</th>
                <th style={{ width: 90 }}>{t('အဆင့်')}</th>
                <th style={{ width: 100 }}>{t('အခြေအနေ')}</th>
                <th style={{ width: 90 }}>{t('စီစဉ်မှု')}</th>
                <th style={{ width: 150 }}>{t('လုပ်ဆောင်ချက်')}</th>
              </tr>
            </thead>
            <tbody>
              {items.map((it) => (
                <tr key={it.id} style={{ opacity: it.approved ? 1 : 0.55 }}>
                  <td className="bold">{it.name}</td>
                  <td className="muted">{it.role || '—'}</td>
                  <td className="muted">{it.agent_name || '—'}</td>
                  <td style={{ maxWidth: 340 }}>{it.content}</td>
                  <td><span className="text-sm" style={{ color: '#d97706' }}>{stars(it.rating)}</span></td>
                  <td>{it.approved ? <span className="badge badge-ok">{t('ပြနေသည်')}</span> : <span className="badge">{t('ဝှက်ထား')}</span>}</td>
                  <td className="muted">{it.sort_order}</td>
                  <td>
                    <div className="row" style={{ gap: 6 }}>
                      <button className="btn btn-outline btn-xs" onClick={() => toggleApprove(it)} title={t('ပြ/မပြ')}>{it.approved ? '🙈' : '👁️'}</button>
                      <button className="btn btn-outline btn-xs" onClick={() => openEdit(it)} title={t('တည်းဖြတ်ရန်')}><IconEdit /></button>
                      <button className="btn btn-outline btn-xs danger" onClick={() => del(it)} title={t('ဖျက်မည်')}><IconTrash /></button>
                    </div>
                  </td>
                </tr>
              ))}
              {!items.length && (
                <tr><td colSpan="8" className="muted center">{t('ချီးကျူးစာ မရှိသေးပါ — အသစ်ထည့်ရန် ခလုတ်ကို နှိပ်ပါ')}</td></tr>
              )}
            </tbody>
          </table>
          <TableMoreHint />
        </div>
      </div>
    </>
  );
}
