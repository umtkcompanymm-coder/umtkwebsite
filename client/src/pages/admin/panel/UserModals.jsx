// 👤 User/Plan modal များ — UsersTab · GroupsTab · PortalAccounts (PlanModal/ResetModal) က သုံးသည်
import { useEffect, useState } from 'react';
import { api } from '../../../api.js';
import { useToast } from '../../../components/Toast.jsx';
import Modal from '../../../components/Modal.jsx';
import { ROLE_LABELS } from '../../../components/Labels.jsx';
import SearchableSelect from '../../../components/SearchableSelect.jsx';
import { PERMISSION_GROUPS } from '../../../lib/permissions.js';
import { useLang } from '../../../context/LangContext.jsx';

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
              ? t('Plan အတိုင်း (Free=အကန့်အသတ်မဲ့ · ⭐Paid=အကန့်အသတ်မဲ့)')
              : t('ကိုယ်တိုင် သတ်မှတ်ထားသည်')}
          </span>
        </div>
        <div className="hint">{t('ဗလာထားပါက Plan အတိုင်း (Free=အကန့်အသတ်မဲ့ · Paid=အကန့်အသတ်မဲ့) — ဂဏန်းထည့်ပါက ထိုအကောင့်အတွက် အများဆုံး တက်ကြွစာရင်း အရေအတွက် သတ်မှတ်သည် (Plan ကို ကျော်လွှားနိုင်သည်)')}</div>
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
export function PermissionsEditor({ perms, onToggle, groupKey = null, onGroupAll = null }) {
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

/* ---------------- 📱 SMS provider status (server env ချိတ်မှု) ---------------- */
// "📱 OTP via SMS" checkbox တစ်ခုတည်း ဖွင့်ထားလည်း SMS code ပို့မည် မဟုတ်သေး — provider (server .env
// SMS_HTTP_URL / SMS_DEV_CONSOLE) မချိတ်ရသေးဆိုလျှင် server က fail-closed ဖြစ်ပြီး email သို့ ပြန်ကျသည်။
// ဒါကြောင့် admin က "ဖွင့်ပြီးပြီ ပေမယ့် SMS မရောက်တာ" ဟု မမြင်အောင် — status ကို ဤနေရာတွင် ပါ ပြသည်။
