import { useCallback, useEffect, useState } from 'react';
import { api, fmtDateTime } from '../../api.js';
import { useLang } from '../../context/LangContext.jsx';
import Pagination from '../../components/Pagination.jsx';
import { useToast } from '../../components/Toast.jsx';
import { IconSearch } from '../../components/Icons.jsx';
import SearchableSelect from '../../components/SearchableSelect.jsx';
import TableMoreHint from '../../components/TableMoreHint.jsx';
import Modal from '../../components/Modal.jsx';
import { printSummary, rangeLabel } from '../../lib/printSummary.js';

// field name → human-readable label (Myanmar)
const FIELD_LABELS = {
  code: 'ကုဒ်', title: 'ခေါင်းစဉ်', type: 'အမျိုးအစား', status: 'အခြေအနေ', purpose: 'ရည်ရွယ်ချက်',
  price: 'ဈေးနှုန်း', rent_price: 'ငှားဈေး', currency: 'ငွေကြေး',
  township: 'မြို့နယ်', region: 'တိုင်း/ဒေသ', ward_village: 'ရပ်ကွက်',
  address: 'လိပ်စာ', description: 'ဖော်ပြချက်',
  bedrooms: 'အိပ်ခန်း', bathrooms: 'ရေချိုးခန်း', floors: 'အထပ်', facing: 'မျက်နှာမူ',
  land_type: 'မြေအမျိုးအစား', doc_type: 'စာရွက်စာတမ်း', area_value: 'ဧရိယာ',
  is_active: 'Website ပေါ်ပြ', owner_name: 'ပိုင်ရှင်', agent_name: 'အကျိုးဆောင်',
  polygon_area_acres: 'မြေပုံဧရိယာ',
};
const fmtVal = (v) => v === true ? '✅ ဖွင့်ထား' : v === false ? '❌ ပိတ်ထား' : v ?? '—';

// activity details ကို ဖတ်ရလွယ်အောင်
function fmtDetails(details) {
  if (!details) return '—';
  if (typeof details !== 'object') return String(details);
  // changed array → "field: old → new"
  if (Array.isArray(details.changed) && details.changed.length) {
    return details.changed.map((c) => {
      const label = FIELD_LABELS[c.field] || c.field;
      return `${label}: ${fmtVal(c.old)} → ${fmtVal(c.new)}`;
    }).join(' · ');
  }
  // keys array → "ပြောင်းခဲ့သည်: ..."
  if (Array.isArray(details.keys) && details.keys.length) return `ပြောင်းခဲ့သည်: ${details.keys.map((k) => FIELD_LABELS[k] || k).join(', ')}`;
  // flat object (code, is_active, etc.) → readable · 'ua' (user-agent 200 chars) က row ကို ဖျက်စားသောကြောင့် ဖျောက် (tooltip title ထဲ အပြည့်အစုံ ရှိနေ)
  const entries = Object.entries(details).filter(([k]) => !['via', 'created', 'errors', 'autoTitled', 'merged', 'into', 'ua'].includes(k));
  if (entries.length && entries.length <= 6) {
    return entries.map(([k, v]) => {
      const label = FIELD_LABELS[k] || k;
      return `${label}: ${fmtVal(v)}`;
    }).join(' · ');
  }
  return JSON.stringify(details);
}

const ACTION_LABELS = {
  login: 'ဝင်ရောက်', create_property: 'အိမ်ခြံမြေ ဖန်တီး', update_property: 'အိမ်ခြံမြေ ပြင်ဆင်',
  delete_property: 'အိမ်ခြံမြေ ဖျက်', import_properties: 'စာရင်း တင်သွင်း',
  create_transaction: 'ရောင်း/ငှား ထည့်', update_transaction: 'ရောင်း/ငှား ပြင်ဆင်', delete_transaction: 'ရောင်း/ငှား ဖျက်',
  create_client: 'Client ထည့်', update_client: 'Client ပြင်ဆင်', delete_client: 'Client ဖျက်',
  create_followup: 'Follow-up ထည့်',
  upload_property_media: 'မီဒီယာ တင်', delete_property_media: 'မီဒီယာ ဖျက်',
  upload_transaction_media: 'မှတ်တမ်းမီဒီယာ တင်', delete_transaction_media: 'မှတ်တမ်းမီဒီယာ ဖျက်',
  create_user: 'အသုံးပြုသူ ဖန်တီး', update_user: 'အသုံးပြုသူ ပြင်ဆင်', delete_user: 'အသုံးပြုသူ ဖျက်',
  reset_password: 'စကားဝှက် ပြန်သတ်မှတ်', change_password: 'စကားဝှက် ပြောင်း',
  update_settings: 'ဆက်တင် ပြောင်း', create_backup: 'Backup ဖန်တီး', restore_backup: 'Backup ပြန်သွင်း',
  // 🔐 security/OTP — breakdown တွင် အတိုကောက် မ ပြရ (SECURITY_LABELS နှင့် တွဲသုံး)
  login_otp: 'OTP ဖြင့် ဝင်ရောက်', login_otp_delivery_failed: 'OTP ပို့မှု မ အောင်မြင်',
  login_otp_blocked: 'OTP မ ပို့နိုင်သဖြင့် ပိတ်', login_otp_bypass_trusted_ip: 'OTP ကျော် (Trusted IP)',
  login_otp_code_reset: 'OTP ကုဒ် ပျက် (၃ ကြိမ် မှား)',
  ip_ban_add: 'IP ပိတ်မှု ထည့်', ip_ban_remove: 'IP ပိတ်မှု ဖြုတ်', ip_ban_blocked: 'IP ပိတ်ခံရ',
};

// 🔐 M-10 — security events (entity_type='security') — အနီ badge ဖြင့် သီးခြား ပြသည်
// (logSecurityEvent — login_fail · login_inactive · brute_force_lock · csrf_reject · captcha_fail)
const SECURITY_LABELS = {
  login_fail: 'ဝင်ရောက်မှု မအောင်မြင်',
  login_inactive: 'ပိတ်ထားသော အကောင့် ဝင်ရန် ကြိုးစား',
  brute_force_lock: 'Brute-force လော့ခ်',
  csrf_reject: 'CSRF တောင်းဆိုမှု ငြင်း',
  captcha_fail: 'CAPTCHA မအောင်မြင်',
  otp_code_reset: 'OTP ကုဒ် ပျက် (၃ ကြိမ် မှား)',
};

export default function HistoryPage() {
  const { t } = useLang();
  const { toast } = useToast();
  const [tab, setTab] = useState('activity');

  // ---- User လုပ်ဆောင်ချက်များ — **User တစ်ဦး = row တစ်ခု** (action တစ်ခုချင်း မ ဟုတ်) ----
  const [activity, setActivity] = useState({ items: [], total: 0 });
  const [filters, setFilters] = useState({ q: '', entity: '' });
  const [securityOnly, setSecurityOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  // 🔎 User row နှိပ်လျှင် Details — လုပ်ဆောင်ချက်များ + ရက်/လ/နှစ် အကျဉ်းချုပ်
  const [userDetail, setUserDetail] = useState(null);
  const [userActions, setUserActions] = useState({ items: [], total: 0 });
  const [userSummary, setUserSummary] = useState(null);
  // 🗓️ အကျဉ်းချုပ်/ပုံနှိပ် ကာလ — **ဘယ်ရက်ကနေ ဘယ်ရက်အထိ** (ရက်/လ/နှစ် granularity မ ဟုတ်)
  const [userRange, setUserRange] = useState({ from: '', to: '' });
  const [detailLoading, setDetailLoading] = useState(false);

  // ---- အိမ်ခြံမြေ ပြောင်းလဲမှုများ — **တစ်ကြိမ် သိမ်း = row တစ်ခု** (field တစ်ခုချင်း မ ဟုတ်) ----
  const [changes, setChanges] = useState({ items: [], total: 0 });
  const [changesQ, setChangesQ] = useState('');
  const [changesPage, setChangesPage] = useState(1);
  const [changesLoading, setChangesLoading] = useState(false);
  const [changeDetail, setChangeDetail] = useState(null);
  // 🗓️ အိမ်ခြံမြေ မှတ်တမ်း/ပုံနှိပ် ကာလ — **ဘယ်ရက်ကနေ ဘယ်ရက်အထိ**
  const [changesRange, setChangesRange] = useState({ from: '', to: '' });
  const [printing, setPrinting] = useState(false);

  const loadActivity = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page, per_page: 25, group: 'user' });
      if (filters.q) params.set('q', filters.q);
      // securityOnly ဖွင့်ထားလျှင် entity dropdown ကို ကျော်၍ security events သီးသန့် fetch
      const entity = securityOnly ? 'security' : filters.entity;
      if (entity) params.set('entity', entity);
      const res = await api.get(`/api/admin/activity?${params}`);
      setActivity(res);
    } catch (e) { toast(e.message, 'error'); } finally { setLoading(false); }
  }, [page, filters, securityOnly, toast]);

  const loadChanges = useCallback(async () => {
    setChangesLoading(true);
    try {
      const params = new URLSearchParams({ page: changesPage, per_page: 25, group: 'session' });
      if (changesQ) params.set('q', changesQ);
      if (changesRange.from) params.set('from', changesRange.from);
      if (changesRange.to) params.set('to', changesRange.to);
      const res = await api.get(`/api/admin/property-history?${params}`);
      setChanges(res);
    } catch (e) { toast(e.message, 'error'); } finally { setChangesLoading(false); }
  }, [changesPage, changesQ, changesRange, toast]);

  useEffect(() => {
    if (tab === 'activity') loadActivity();
    else loadChanges();
  }, [tab, loadActivity, loadChanges]);

  // 🔎 User Details — လုပ်ဆောင်ချက်များ + အကျဉ်းချုပ် (ရွေးထားသည့် ရက်/လ/နှစ်)
  const openUser = async (u) => {
    setUserDetail(u);
    setUserActions({ items: [], total: 0 });
    setUserSummary(null);
    setDetailLoading(true);
    try {
      // username ဖြင့်သာ — user_id ကွဲသော်လည်း တူညီသည့် အကောင့်နာမည် = တစ်ဦး (server က group=user ကို username ဖြင့် စုသည်)
      const p = new URLSearchParams({ per_page: 200, username: u.username || '' });
      const sp = new URLSearchParams({ username: u.username || '', granularity: 'day' });
      if (userRange.from) { p.set('from', userRange.from); sp.set('from', userRange.from); }
      if (userRange.to) { p.set('to', userRange.to); sp.set('to', userRange.to); }
      const [a, s] = await Promise.all([
        api.get(`/api/admin/activity?${p}`),
        api.get(`/api/admin/activity/summary?${sp}`),
      ]);
      setUserActions(a);
      setUserSummary(s);
    } catch (e) { toast(e.message, 'error'); } finally { setDetailLoading(false); }
  };

  // 🗓️ ကာလ (မှ → ထိ) ပြောင်းလျှင် — အကျဉ်းချုပ်နှင့် လုပ်ဆောင်ချက် စာရင်း နှစ်ခုလုံးကို
  // ထို ကာလ အတွင်းသာ ပြန်ယူသည် (ဇယား နှင့် ပုံနှိပ်ချက် တစ်ထပ်တည်း ဖြစ်စေရ)
  const changeUserRange = async (key, value) => {
    const next = { ...userRange, [key]: value };
    setUserRange(next);
    if (!userDetail) return;
    setDetailLoading(true);
    try {
      const lp = new URLSearchParams({ per_page: 200, username: userDetail.username || '' });
      const sp = new URLSearchParams({ username: userDetail.username || '', granularity: 'day' });
      if (next.from) { lp.set('from', next.from); sp.set('from', next.from); }
      if (next.to) { lp.set('to', next.to); sp.set('to', next.to); }
      const [a, s] = await Promise.all([
        api.get(`/api/admin/activity?${lp}`),
        api.get(`/api/admin/activity/summary?${sp}`),
      ]);
      setUserActions(a);
      setUserSummary(s);
    } catch (e) { toast(e.message, 'error'); } finally { setDetailLoading(false); }
  };

  const actionsText = (actions) => Object.entries(actions || {})
    .sort((a, b) => b[1] - a[1])
    .map(([a, n]) => `${t(ACTION_LABELS[a] || SECURITY_LABELS[a]) || a}: ${n}`)
    .join(' · ');

  const printUser = () => {
    if (!userSummary) return;
    const total = (userSummary.rows || []).reduce((a, r) => a + Number(r.total || 0), 0);
    const ok = printSummary({
      title: `${userSummary.username || userDetail?.username || ''} — ${t('လုပ်ဆောင်ချက် အကျဉ်းချုပ်')}`,
      subtitle: `${t('ကာလ')}: ${rangeLabel(userRange.from, userRange.to, t('အားလုံး'))}`,
      headers: [t('ကာလ'), t('စုစုပေါင်း'), t('လုပ်ဆောင်ချက်များ')],
      // အသစ်ဆုံး အရင်ဆိုသည့် API အစီအစဉ်ကို ပုံနှိပ်ရာတွင် ဟောင်း → သစ် ဖြစ်စေရန် ပြောင်းသည်
      rows: [...(userSummary.rows || [])].reverse().map((r) => [r.period, r.total, actionsText(r.actions)]),
      footer: `${t('စုစုပေါင်း')}: ${total} ${t('ခု')}`,
    });
    if (!ok) toast(t('Popup ပိတ်ထားသဖြင့် ပုံနှိပ် မရပါ — Popup ခွင့်ပြုပြီး ပြန်စမ်းပါ'), 'warning');
  };

  // 🖨️ အိမ်ခြံမြေ ပြောင်းလဲမှု အကျဉ်းချုပ် — ရွေးထားသည့် **ရက်စွဲ အပိုင်းအခြား** အတွင်း
  const printChanges = async () => {
    setPrinting(true);
    try {
      const p = new URLSearchParams({ granularity: 'day' });
      if (changesQ) p.set('q', changesQ);
      if (changesRange.from) p.set('from', changesRange.from);
      if (changesRange.to) p.set('to', changesRange.to);
      const s = await api.get(`/api/admin/property-history/summary?${p}`);
      const sessions = (s.rows || []).reduce((a, r) => a + Number(r.sessions || 0), 0);
      const fields = (s.rows || []).reduce((a, r) => a + Number(r.fields || 0), 0);
      const ok = printSummary({
        title: t('အိမ်ခြံမြေ ပြောင်းလဲမှု အကျဉ်းချုပ်'),
        subtitle: `${t('ကာလ')}: ${rangeLabel(changesRange.from, changesRange.to, t('အားလုံး'))}`,
        headers: [t('ကာလ'), t('ပြင်ဆင်မှု အကြိမ်'), t('ပြောင်းလဲသော ကွက်')],
        rows: [...(s.rows || [])].reverse().map((r) => [r.period, r.sessions, r.fields]),
        footer: `${t('စုစုပေါင်း')}: ${sessions} ${t('ကြိမ်')} · ${fields} ${t('ကွက်')}`,
      });
      if (!ok) toast(t('Popup ပိတ်ထားသဖြင့် ပုံနှိပ် မရပါ — Popup ခွင့်ပြုပြီး ပြန်စမ်းပါ'), 'warning');
    } catch (e) { toast(e.message, 'error'); } finally { setPrinting(false); }
  };

  return (
    <div>
      <div className="row-between mb-4">
        <div>
          <h1 style={{ marginBottom: 2 }}>{t('မှတ်တမ်းများ')}</h1>
          <div className="muted text-sm">{t('User လုပ်ဆောင်ချက်မှတ်တမ်း + အိမ်ခြံမြေ အချက်အလက် ပြောင်းလဲမှုမှတ်တမ်း')}</div>
        </div>
      </div>

      <div className="tabs">
        <button className={`tab ${tab === 'activity' ? 'active' : ''}`} onClick={() => { setTab('activity'); setPage(1); }}>{t('User လုပ်ဆောင်ချက်များ')} ({activity.total})</button>
        <button className={`tab ${tab === 'changes' ? 'active' : ''}`} onClick={() => { setTab('changes'); setChangesPage(1); }}>{t('အိမ်ခြံမြေ ပြောင်းလဲမှုများ')} ({changes.total})</button>
      </div>

      {tab === 'activity' && (
        <>
          <div className="filter-bar mb-4">
            <div className="search-box" style={{ flex: '2 1 220px' }}>
              <IconSearch />
              <input className="input" placeholder={t('User / လုပ်ဆောင်ချက် ရှာရန်…')} value={filters.q} onChange={(e) => { setFilters({ ...filters, q: e.target.value }); setPage(1); }} />
            </div>
            <button type="button" className={`btn ${securityOnly ? 'btn-danger-outline' : 'btn-outline'}`} onClick={() => { setSecurityOnly(!securityOnly); setPage(1); }} title={t('login fail · brute-force lock · CSRF reject · CAPTCHA fail များ ကြည့်ရန်')}>
              🛡️ {t('လုံခြုံရေး အဖြစ်အပျက်များ')}{securityOnly ? ` (${activity.total})` : ''}
            </button>
            <SearchableSelect options={[{ value: 'property', label: t('အိမ်ခြံမြေ') }, { value: 'transaction', label: t('ရောင်း/ငှား') }, { value: 'client', label: 'Client' }, { value: 'user', label: 'User' }, { value: 'backup', label: 'Backup' }]} value={filters.entity} onChange={(v) => { setFilters({ ...filters, entity: v }); setSecurityOnly(false); setPage(1); }} emptyLabel={t('Entity အားလုံး')} placeholder="Entity" />
          </div>
          <div className="muted text-sm mb-2">{t('User တစ်ဦးချင်း အလိုက် စုစည်းထားသည် — row ကို နှိပ်လျှင် လုပ်ဆောင်ချက် အသေးစိတ် ပြမည်')}</div>
          <div className="table-wrap">
            <Pagination page={page} perPage={25} total={activity.total} onPage={setPage} />
            <div className="table-scroll">
              <table className="data-table">
                <thead><tr>
                  <th>User</th>
                  <th>{t('စုစုပေါင်း')}</th>
                  <th>{t('လုပ်ဆောင်ချက် အမျိုးအစား')}</th>
                  <th>{t('နောက်ဆုံး လုပ်ဆောင်ချိန်')}</th>
                  <th />
                </tr></thead>
                <tbody>
                  {activity.items.map((u) => (
                    <tr key={u.user_id ?? u.username} style={{ cursor: 'pointer' }} onClick={() => openUser(u)}>
                      <td className="bold"><button type="button" className="btn-link" aria-label={`${t('အသေးစိတ် ကြည့်ရန်')}: ${u.username || ''}`} onClick={(e) => { e.stopPropagation(); openUser(u); }}>{u.username || '—'}</button></td>
                      <td>{u.total} {t('ခု')}</td>
                      <td className="text-sm muted" style={{ maxWidth: 420 }}>{actionsText(u.breakdown) || '—'}</td>
                      <td style={{ whiteSpace: 'nowrap' }}>{u.last_at ? fmtDateTime(u.last_at) : '—'}</td>
                      <td className="text-sm" style={{ whiteSpace: 'nowrap' }}><button type="button" className="btn-link" aria-label={`${t('အသေးစိတ် ကြည့်ရန်')}: ${u.username || ''}`} onClick={(e) => { e.stopPropagation(); openUser(u); }}>{t('အသေးစိတ်')} →</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <TableMoreHint />
            </div>
            {!loading && !activity.items.length && <div className="empty">{t('မှတ်တမ်း မရှိသေးပါ')}</div>}
          </div>
        </>
      )}

      {tab === 'changes' && (
        <>
          <div className="filter-bar mb-4">
            <div className="search-box" style={{ flex: '2 1 220px' }}>
              <IconSearch />
              <input className="input" placeholder={t('ကုဒ် / ခေါင်းစဉ် / User ရှာရန်…')} value={changesQ} onChange={(e) => { setChangesQ(e.target.value); setChangesPage(1); }} />
            </div>
            <label className="text-sm muted">{t('မှ')}</label>
            <input className="input input-sm" type="date" value={changesRange.from} aria-label={t('မှ')} onChange={(e) => { setChangesRange({ ...changesRange, from: e.target.value }); setChangesPage(1); }} />
            <label className="text-sm muted">{t('ထိ')}</label>
            <input className="input input-sm" type="date" value={changesRange.to} aria-label={t('ထိ')} onChange={(e) => { setChangesRange({ ...changesRange, to: e.target.value }); setChangesPage(1); }} />
            <button type="button" className="btn btn-outline" disabled={printing} onClick={printChanges}>🖨️ {printing ? t('ပြင်ဆင်နေသည်…') : t('အကျဉ်းချုပ် ပုံနှိပ်')}</button>
          </div>
          <div className="muted text-sm mb-2">{t('တစ်ကြိမ် သိမ်းလိုက်သည့် ပြင်ဆင်မှုကို row တစ်ခုအဖြစ် စုစည်းထားသည် — row ကို နှိပ်လျှင် ဘယ်ကွက်မှ ဘယ်ကွက်သို့ ပြောင်းသည်ကို ပြမည်')}</div>
          <div className="table-wrap">
            <Pagination page={changesPage} perPage={25} total={changes.total} onPage={setChangesPage} />
            <div className="table-scroll">
              <table className="data-table">
                <thead><tr>
                  <th>{t('အချိန်')}</th>
                  <th>{t('အိမ်ခြံမြေ')}</th>
                  <th>{t('ပြောင်းလဲသော ကွက်')}</th>
                  <th>{t('ပြင်ဆင်သူ')}</th>
                  <th />
                </tr></thead>
                <tbody>
                  {changes.items.map((c) => (
                    <tr key={`${c.property_id}-${c.changed_at}-${c.username}`} style={{ cursor: 'pointer' }} onClick={() => setChangeDetail(c)}>
                      <td style={{ whiteSpace: 'nowrap' }}>{fmtDateTime(c.changed_at)}</td>
                      <td><span className="mono text-sm">{c.property_code || '—'}</span> <span className="text-sm">{c.property_title || ''}</span></td>
                      <td className="text-sm">
                        <span className="badge badge-pending">{c.field_count} {t('ကွက်')}</span>{' '}
                        <span className="muted">{(c.changes || []).map((x) => FIELD_LABELS[x.field] || x.field).slice(0, 4).join(', ')}{(c.changes || []).length > 4 ? ' …' : ''}</span>
                      </td>
                      <td>{c.username || '—'}</td>
                      <td className="text-sm" style={{ whiteSpace: 'nowrap' }}><button type="button" className="btn-link" aria-label={`${t('အသေးစိတ် ကြည့်ရန်')}: ${c.property_code || ''} ${c.property_title || ''}`} onClick={(e) => { e.stopPropagation(); setChangeDetail(c); }}>{t('အသေးစိတ်')} →</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <TableMoreHint />
            </div>
            {!changesLoading && !changes.items.length && <div className="empty">{t('ပြောင်းလဲမှု မရှိသေးပါ')}</div>}
          </div>
        </>
      )}

      {/* 🔎 User Details — လုပ်ဆောင်ချက်များ + ရက်/လ/နှစ် အကျဉ်းချုပ် + Print */}
      <Modal open={!!userDetail} onClose={() => setUserDetail(null)} size="lg"
        title={userDetail ? `${userDetail.username || '—'} — ${t('လုပ်ဆောင်ချက် အကျဉ်းချုပ်')}` : ''}
        footer={<>
          <button className="btn btn-outline" onClick={() => setUserDetail(null)}>{t('ပိတ်မည်')}</button>
          <button className="btn btn-primary" disabled={!userSummary} onClick={printUser}>🖨️ {t('ပုံနှိပ်ရန်')}</button>
        </>}>
        {userDetail && (
          <>
            <div className="row-between mb-2" style={{ gap: 8, flexWrap: 'wrap' }}>
              <div className="muted text-sm">
                {/* ရွေးထားသည့် ကာလ အတွင်း စုစုပေါင်း (ကာလ မ ရွေးလျှင် အားလုံး) */}
                {t('စုစုပေါင်း')}: {userActions.total} · {t('နောက်ဆုံး')}: {(userActions.items[0]?.created_at || userDetail.last_at) ? fmtDateTime(userActions.items[0]?.created_at || userDetail.last_at) : '—'}
                {userActions.total > userActions.items.length ? ` · ${t('အသေးစိတ်')} ${userActions.items.length}/${userActions.total}` : ''}
              </div>
              <div className="row" style={{ gap: 6, alignItems: 'center' }}>
                <label className="text-sm muted">{t('မှ')}</label>
                <input className="input input-sm" type="date" value={userRange.from} aria-label={t('မှ')} onChange={(e) => changeUserRange('from', e.target.value)} />
                <label className="text-sm muted">{t('ထိ')}</label>
                <input className="input input-sm" type="date" value={userRange.to} aria-label={t('ထိ')} onChange={(e) => changeUserRange('to', e.target.value)} />
              </div>
            </div>

            <div className="section-title" style={{ marginTop: 4 }}>{t('ကာလအလိုက် အကျဉ်းချုပ်')}</div>
            {detailLoading ? <div className="muted text-sm">{t('ခေတ္တစောင့်ပါ…')}</div> : (
              <div style={{ maxHeight: '32vh', overflow: 'auto' }}>
                <table className="data-table">
                  <thead><tr>
                    <th>{t('ကာလ')}</th>
                    <th>{t('စုစုပေါင်း')}</th>
                    <th>{t('လုပ်ဆောင်ချက်များ')}</th>
                  </tr></thead>
                  <tbody>
                    {(userSummary?.rows || []).map((r) => (
                      <tr key={r.period}>
                        <td className="mono">{r.period}</td>
                        <td>{r.total}</td>
                        <td className="text-sm muted">{actionsText(r.actions)}</td>
                      </tr>
                    ))}
                    {!(userSummary?.rows || []).length && <tr><td colSpan={3}>{t('မှတ်တမ်း မရှိသေးပါ')}</td></tr>}
                  </tbody>
                </table>
              </div>
            )}

            <div className="section-title" style={{ marginTop: 14 }}>{t('လုပ်ဆောင်ချက် အသေးစိတ်')}</div>
            <div style={{ maxHeight: '36vh', overflow: 'auto' }}>
              <table className="data-table">
                <thead><tr>
                  <th>{t('အချိန်')}</th>
                  <th>{t('လုပ်ဆောင်ချက်')}</th>
                  <th>{t('အသေးစိတ်')}</th>
                </tr></thead>
                <tbody>
                  {(userActions.items || []).map((a) => (
                    <tr key={a.id} className={a.entity_type === 'security' ? 'row-security' : ''}>
                      <td style={{ whiteSpace: 'nowrap' }}>{fmtDateTime(a.created_at)}</td>
                      <td>
                        {a.entity_type === 'security'
                          ? <span className="badge badge-security">🛡️ {t(SECURITY_LABELS[a.action]) || a.action}</span>
                          : <span className="badge badge-staff">{t(ACTION_LABELS[a.action]) || a.action}</span>}
                        <span className="muted text-sm"> {a.entity_type}{a.entity_id ? ` #${a.entity_id}` : ''}</span>
                      </td>
                      {/* ⚠️ details တွင် ကွက်လပ် မပါသော JSON (ဥပမာ `{"ip":"::1","ua":"curl/8.22.0"}`) ပါလာတတ်သည် —
                          မ ကွဲပါက ဇယား အကျယ် ၇၆၆px အထိ ကျယ်သွား၍ modal ထဲ ဘေး ဆွဲရွှေ့ရ (ညာဘက် ဗလာ) ဖြစ်သည်။
                          ထို့ကြောင့် စာလုံးတိုင် ကွဲထွက်ခွင့် ပြုသည်။ */}
                      <td className="text-sm" style={{ maxWidth: 380, wordBreak: 'break-word', overflowWrap: 'anywhere' }}>
                        {a.details ? <span style={{ fontSize: 12 }} title={typeof a.details === 'object' ? JSON.stringify(a.details) : String(a.details)}>{fmtDetails(a.details)}</span> : '—'}
                      </td>
                    </tr>
                  ))}
                  {!(userActions.items || []).length && <tr><td colSpan={3}>{t('မှတ်တမ်း မရှိသေးပါ')}</td></tr>}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Modal>

      {/* 🔎 အိမ်ခြံမြေ ပြင်ဆင်မှု Details — ဘယ်ကွက်မှ ဘယ်ကွက်သို့ ပြောင်းသည် */}
      <Modal open={!!changeDetail} onClose={() => setChangeDetail(null)} size="lg"
        title={changeDetail ? `${changeDetail.property_code || '—'} — ${t('ပြင်ဆင်မှု အသေးစိတ်')}` : ''}
        footer={<button className="btn btn-outline" onClick={() => setChangeDetail(null)}>{t('ပိတ်မည်')}</button>}>
        {changeDetail && (
          <>
            <div className="muted text-sm mb-2">
              {changeDetail.property_code ? `${changeDetail.property_code} · ` : ''}{changeDetail.property_title || ''}
              {' · '}{fmtDateTime(changeDetail.changed_at)}{changeDetail.username ? ` · ${changeDetail.username}` : ''}
            </div>
            <div style={{ maxHeight: '60vh', overflow: 'auto' }}>
              <table className="data-table">
                <thead><tr>
                  <th>{t('ပြောင်းလဲသော ကွက်')}</th>
                  <th>{t('အဟောင်း')}</th>
                  <th>{t('အသစ်')}</th>
                </tr></thead>
                <tbody>
                  {(changeDetail.changes || []).map((x) => (
                    <tr key={x.field}>
                      <td><span className="badge badge-pending">{FIELD_LABELS[x.field] || x.field}</span></td>
                      <td className="text-sm" style={{ color: 'var(--danger-readable)', maxWidth: 220, wordBreak: 'break-word' }}>{formatVal(x.field, x.old_value)}</td>
                      <td className="text-sm bold" style={{ color: 'var(--success-readable)', maxWidth: 220, wordBreak: 'break-word' }}>{formatVal(x.field, x.new_value)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Modal>
    </div>
  );
}

function formatVal(field, v) {
  if (v === null || v === undefined || v === '') return '(empty)';
  if (typeof v === 'object') {
    if (field === 'polygon') return 'မြေပုံခြံကွက် ပြောင်းလဲခဲ့';
    if (field === 'features' && !Array.isArray(v)) return Object.entries(v).filter(([, x]) => x).map(([k]) => k).join(', ') || '(none)';
    if (field === 'tags' && Array.isArray(v)) return v.join(', ');
    return JSON.stringify(v);
  }
  if (field === 'price' || field === 'rent_price') return Number(v).toLocaleString();
  return String(v);
}
