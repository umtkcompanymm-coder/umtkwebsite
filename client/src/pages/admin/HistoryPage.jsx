import { useCallback, useEffect, useState } from 'react';
import { api, fmtDateTime } from '../../api.js';
import { useLang } from '../../context/LangContext.jsx';
import Pagination from '../../components/Pagination.jsx';
import { useToast } from '../../components/Toast.jsx';
import { IconSearch } from '../../components/Icons.jsx';
import SearchableSelect from '../../components/SearchableSelect.jsx';
import { useColumnResize, ResizeHandle, ResizeCols } from '../../components/TableResize.jsx';
import TableMoreHint from '../../components/TableMoreHint.jsx';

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
};

// 🔐 M-10 — security events (entity_type='security') — အနီ badge ဖြင့် သီးခြား ပြသည်
// (logSecurityEvent — login_fail · login_inactive · brute_force_lock · csrf_reject · captcha_fail)
const SECURITY_LABELS = {
  login_fail: 'ဝင်ရောက်မှု မအောင်မြင်',
  login_inactive: 'ပိတ်ထားသော အကောင့် ဝင်ရန် ကြိုးစား',
  brute_force_lock: 'Brute-force လော့ခ်',
  csrf_reject: 'CSRF တောင်းဆိုမှု ငြင်း',
  captcha_fail: 'CAPTCHA မအောင်မြင်',
};

export default function HistoryPage() {
  const { t } = useLang();
  const { toast } = useToast();
  const [tab, setTab] = useState('activity');
  const [activity, setActivity] = useState({ items: [], total: 0 });
  const [changes, setChanges] = useState({ items: [], total: 0 });
  const [filters, setFilters] = useState({ q: '', entity: '' });
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  // 🔐 M-10 — security events သီးသန့် ကြည့်ရန် quick filter (server က entity=security filter ပါပြီးသား)
  const [securityOnly, setSecurityOnly] = useState(false);
  // ကော်လံအကျယ် ချိန်ညှိခြင်း — localStorage မှတ်မိသည် (tab တစ်ခုစီ သီးခြား)
  const activityR = useColumnResize('umtk:activity-table-col-widths');
  const changesR = useColumnResize('umtk:changes-table-col-widths');

  const loadActivity = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page, per_page: 25 });
      if (filters.q) params.set('q', filters.q);
      // securityOnly ဖွင့်ထားလျှင် entity dropdown ကို ကျော်၍ security events သီးသန့် fetch
      const entity = securityOnly ? 'security' : filters.entity;
      if (entity) params.set('entity', entity);
      const res = await api.get(`/api/admin/activity?${params}`);
      setActivity(res);
    } catch (e) { toast(e.message, 'error'); } finally { setLoading(false); }
  }, [page, filters, securityOnly, toast]);

  const loadChanges = useCallback(async () => {
    const res = await api.get(`/api/admin/property-history?page=${page}&per_page=25`);
    setChanges(res);
  }, [page]);

  useEffect(() => {
    if (tab === 'activity') loadActivity();
    else loadChanges();
  }, [tab, loadActivity, loadChanges]);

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
        <button className={`tab ${tab === 'changes' ? 'active' : ''}`} onClick={() => { setTab('changes'); setPage(1); }}>{t('အိမ်ခြံမြေ ပြောင်းလဲမှုများ')} ({changes.total})</button>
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
          <div className="table-wrap">
            <Pagination page={page} perPage={25} total={activity.total} onPage={setPage} />
            <div className="table-scroll">
              <table className="data-table">
                <ResizeCols n={5} colWidths={activityR.colWidths} />
                <thead><tr>
                  <th style={{ minWidth: activityR.colWidths[0] }}>{t('အချိန်')}<ResizeHandle idx={0} onResize={activityR.startResize} /></th>
                  <th style={{ minWidth: activityR.colWidths[1] }}>User<ResizeHandle idx={1} onResize={activityR.startResize} /></th>
                  <th style={{ minWidth: activityR.colWidths[2] }}>{t('လုပ်ဆောင်ချက်')}<ResizeHandle idx={2} onResize={activityR.startResize} /></th>
                  <th style={{ minWidth: activityR.colWidths[3] }}>Entity<ResizeHandle idx={3} onResize={activityR.startResize} /></th>
                  <th style={{ minWidth: activityR.colWidths[4] }}>{t('အသေးစိတ်')}<ResizeHandle idx={4} onResize={activityR.startResize} /></th>
                </tr></thead>
                <tbody>
                  {activity.items.map((a) => (
                    <tr key={a.id} className={a.entity_type === 'security' ? 'row-security' : ''}>
                      <td style={{ whiteSpace: 'nowrap' }}>{fmtDateTime(a.created_at)}</td>
                      <td className="bold">{a.username || '—'}</td>
                      <td>{a.entity_type === 'security'
                        ? <span className="badge badge-security">🛡️ {t(SECURITY_LABELS[a.action]) || a.action}</span>
                        : <span className="badge badge-staff">{t(ACTION_LABELS[a.action]) || a.action}</span>}</td>
                      <td className="text-sm muted">{a.entity_type} {a.entity_id ? `#${a.entity_id}` : ''}</td>
                      <td className="text-sm" style={{ maxWidth: 380 }}>
                        {a.details ? <span style={{ fontSize: 12 }} title={typeof a.details === 'object' ? JSON.stringify(a.details) : String(a.details)}>{fmtDetails(a.details)}</span> : '—'}
                      </td>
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
        <div className="table-wrap">
          <Pagination page={page} perPage={25} total={changes.total} onPage={setPage} />
          <div className="table-scroll">
            <table className="data-table">
              <ResizeCols n={6} colWidths={changesR.colWidths} />
              <thead><tr>
                <th style={{ minWidth: changesR.colWidths[0] }}>{t('အချိန်')}<ResizeHandle idx={0} onResize={changesR.startResize} /></th>
                <th style={{ minWidth: changesR.colWidths[1] }}>{t('အိမ်ခြံမြေ')}<ResizeHandle idx={1} onResize={changesR.startResize} /></th>
                <th style={{ minWidth: changesR.colWidths[2] }}>{t('ပြောင်းလဲသော ကွက်')}<ResizeHandle idx={2} onResize={changesR.startResize} /></th>
                <th style={{ minWidth: changesR.colWidths[3] }}>{t('အဟောင်း')}<ResizeHandle idx={3} onResize={changesR.startResize} /></th>
                <th style={{ minWidth: changesR.colWidths[4] }}>{t('အသစ်')}<ResizeHandle idx={4} onResize={changesR.startResize} /></th>
                <th style={{ minWidth: changesR.colWidths[5] }}>User<ResizeHandle idx={5} onResize={changesR.startResize} /></th>
              </tr></thead>
              <tbody>
                {changes.items.map((c) => (
                  <tr key={c.id}>
                    <td style={{ whiteSpace: 'nowrap' }}>{fmtDateTime(c.changed_at)}</td>
                    <td><span className="mono text-sm">{c.property_code}</span> <span className="text-sm">{c.property_title}</span></td>
                    <td><span className="badge badge-pending">{c.field}</span></td>
                    <td className="text-sm" style={{ color: 'var(--danger-readable)', maxWidth: 220, wordBreak: 'break-word' }}>{formatVal(c.field, c.old_value)}</td>
                    <td className="text-sm bold" style={{ color: 'var(--success-readable)', maxWidth: 220, wordBreak: 'break-word' }}>{formatVal(c.field, c.new_value)}</td>
                    <td>{c.username || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <TableMoreHint />
          </div>
          {!changes.items.length && <div className="empty">{t('ပြောင်းလဲမှု မရှိသေးပါ')}</div>}
        </div>
      )}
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
