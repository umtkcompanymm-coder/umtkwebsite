import { useCallback, useEffect, useState } from 'react';
import { api, downloadWithAuth, fmtDateTime } from '../../api.js';
import { useToast } from '../../components/Toast.jsx';
import { useConfirm } from '../../components/ConfirmDialog.jsx';
import { IconBackup, IconDownload, IconTrash, IconUpload } from '../../components/Icons.jsx';
import SearchableSelect from '../../components/SearchableSelect.jsx';
import { useLang } from '../../context/LangContext.jsx';
import { useAuth } from '../../context/AuthContext.jsx';

// Zero Settings scope စာရင်း — server ရဲ့ RESET_SCOPES နှင့် ကိုက်ညီရမည်
const RESET_ORDER = ['properties', 'transactions', 'clients', 'sales_stats', 'inquiries', 'ads', 'users', 'settings', 'logs'];
// 'ဒေတာအားလုံး' master checkbox — အောက်ပါ ဒေတာ scope ၅ ခုကို တစ်ချက်နှိပ်ဖြင့် တစ်ပြိုင်နက် ရွေး/ဖြုတ်
const DATA_SCOPES = ['properties', 'transactions', 'clients', 'sales_stats', 'inquiries'];

const TABS = [
  { key: 'backup', label: '📤 Backup' },
  { key: 'cloud', label: '☁️ Cloud Backup' },
  { key: 'restore', label: '📥 Restore' },
  { key: 'reset', label: '🗑️ Zero Settings' },
];

export default function BackupPage() {
  const { t } = useLang();
  const { toast } = useToast();
  const confirm = useConfirm();
  // 🔐 Telegram bot token ကို Super Admin သာ ပြောင်းနိုင်သည် · သိမ်းထား/မထား ကို `tg_token_set` flag ဖြင့်သာ သိသည်
  // (server က token ကို plaintext မပေးတော့ပါ — input ထဲ ဘယ်တော့မှ မဖြည့်တော့)
  const { user } = useAuth();
  const isSuperadmin = user?.role === 'superadmin';
  const [tab, setTab] = useState('backup');
  const [backups, setBackups] = useState([]);
  const [note, setNote] = useState('');
  // PC သို့ download လုပ်ထားသော backup မှတ်တမ်း — localStorage (server မသိမ်းတော့သောကြောင့် စာရင်း မလွတ်စေရန်)
  const HISTORY_KEY = 'umtk_backup_history';
  const [dlHistory, setDlHistory] = useState(() => {
    try { const v = JSON.parse(localStorage.getItem('umtk_backup_history') || '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
  });
  const addHistory = (item) => {
    const next = [item, ...dlHistory].slice(0, 10);
    setDlHistory(next);
    try { localStorage.setItem('umtk_backup_history', JSON.stringify(next)); } catch {}
  };
  const clearHistory = () => { setDlHistory([]); try { localStorage.removeItem('umtk_backup_history'); } catch {} };
  const saveZipPw = async () => {
    if (!zipPwInput) return;
    setZipPwBusy(true);
    try {
      const res = await api.post('/api/backup/zip-password', { password: zipPwInput });
      toast(res.message || t('Backup ZIP password သတ်မှတ်ပြီးပါပြီ'));
      setZipPwSet(true);
      setZipPwInput('');
    } catch (e) { toast(e.message, 'error'); }
    finally { setZipPwBusy(false); }
  };
  const [busy, setBusy] = useState(false);
  const [restoreFile, setRestoreFile] = useState(null);
  const [confirmRestore, setConfirmRestore] = useState(false);
  const [restoreTarget, setRestoreTarget] = useState(null); // backup row → တိုက်ရိုက် restore (ဖိုင်ရွေးစရာမလို)
  const [ackRowRestore, setAckRowRestore] = useState(false);
  // Package D two-step restore confirmation (token is kept in memory only)
  const [restoreConfirmToken, setRestoreConfirmToken] = useState(null);
  const [restoreConfirmText, setRestoreConfirmText] = useState('');

  // Zero Settings
  const [preview, setPreview] = useState(null); // { data: {label, desc, count}, ... }
  const [selected, setSelected] = useState({}); // scope → true
  const [confirmReset, setConfirmReset] = useState(false);
  const [ackReset, setAckReset] = useState(false);

  // Cloud Backup (Telegram / MEGA) ဆက်တင်
  const [cloud, setCloud] = useState({ tg_enabled: '0', tg_token: '', tg_chat_id: '', mega_enabled: '0', mega_email: '', mega_password: '', mega_folder: 'umtk-backups', cloud_auto_enabled: '0', cloud_auto_hours: '24' });
  const [tgTokenSet, setTgTokenSet] = useState(false); // သိမ်းထားပြီးသား token ရှိ/မရှိ (mask မဟုတ်ဘဲ flag)
  const [cloudStatus, setCloudStatus] = useState(null); // { telegram: {ok,at,error}, mega: {...} }
  const [botInfo, setBotInfo] = useState(null); // { ok, username, name, bot_id, error? } — သိမ်းထားသော token မှ bot @username
  const [savingCloud, setSavingCloud] = useState(false);
  const [testingCloud, setTestingCloud] = useState(null); // 'telegram' | 'mega' | null
  const [sendingCloud, setSendingCloud] = useState(false);
  // 🔐 Backup ZIP password (admin စကားဝှက်) အခြေအနေ
  const [zipPwSet, setZipPwSet] = useState(false);
  const [zipPwInput, setZipPwInput] = useState('');
  const [zipPwBusy, setZipPwBusy] = useState(false);

  const parseCloudStatus = (raw) => {
    try { return JSON.parse(raw || '{}'); } catch { return {}; }
  };

  const load = useCallback(async () => {
    try {
      const [b, p, s, z] = await Promise.all([api.get('/api/backup'), api.get('/api/backup/reset-preview'), api.get('/api/settings'), api.get('/api/backup/zip-password-status')]);
      setZipPwSet(!!z.set);
      setBackups(b.items);
      setPreview(p.scopes);
      setTgTokenSet(String(s.settings?.tg_token_set ?? '') === '1' || !!s.settings?.tg_token);
      setCloud({
        tg_enabled: String(s.settings?.tg_enabled ?? '0'),
        tg_token: '',
        tg_chat_id: s.settings?.tg_chat_id || '',
        mega_enabled: String(s.settings?.mega_enabled ?? '0'),
        mega_email: s.settings?.mega_email || '',
        mega_password: s.settings?.mega_password || '',
        mega_folder: s.settings?.mega_folder || 'umtk-backups',
        cloud_auto_enabled: String(s.settings?.cloud_auto_enabled ?? '0'),
        cloud_auto_hours: String(s.settings?.cloud_auto_hours ?? '24'),
      });
      setCloudStatus(parseCloudStatus(s.settings?.cloud_status));
      // သိမ်းထားသော token ရှိလျှင် bot @username ကို ယူ (bot ကို channel ထဲ မှန်မှန် ထည့်နိုင်ရန်)
      if (s.settings?.tg_token || String(s.settings?.tg_token_set ?? '') === '1') {
        api.get('/api/backup/telegram-bot-info')
          .then((r) => setBotInfo(r))
          .catch(() => setBotInfo({ ok: false, error: 'unreachable' }));
      } else {
        setBotInfo(null);
      }
    } catch (e) { toast(e.message, 'error'); }
  }, [toast]);

  useEffect(() => { load(); }, [load]);

  const create = async () => {
    setBusy(true);
    try {
      // Cloud-first — server က ဖွင့်ထားသော cloud (Telegram/MEGA) သို့ ပို့ပြီး Full Backup (ZIP — ဒေတာ + ပုံ/ဖိုင်အစစ်) ကို PC သို့ တိုက်ရိုက် download ပြန်ပို့သည် (server မသိမ်း)
      // ⏱️ 50 MB ကျော် backup ကို Telegram သို့ အပိုင်း ခွဲပို့သဖြင့် (အပိုင်း ၁၆ ခု ဆိုလျှင်) မိနစ် များစွာ ကြာနိုင် —
      // client timeout ကို ၆၀ မိနစ် ထား (nginx proxy timeout ကိုပါ deploy config တွင် ၁ နာရီ ထားသည်)
      const res = await api.post('/api/backup/create-download', { note }, { timeout: 60 * 60 * 1000 });
      const blob = await res.blob();
      const cd = res.headers.get('content-disposition') || '';
      const m = cd.match(/filename="?([^\";]+)"?/);
      const filename = (m && m[1]) || `full-backup_${new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19)}.zip`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      addHistory({ filename, created_at: new Date().toISOString(), size: blob.size, note });
      toast(`${t('Backup ဖန်တီးပြီး')} "${filename}" ${t('— PC သို့ download ပြီး Telegram သို့ ပို့ပြီးပါပြီ')} (${t('Server မသိမ်း')})`);
      setNote('');
      setTab('backup');
      load();
    } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); }
  };

  const clearRestoreConfirmation = useCallback(() => {
    setRestoreConfirmToken(null);
    setRestoreConfirmText('');
  }, []);

  const resetUploadRestore = useCallback(() => {
    setConfirmRestore(false);
    setRestoreFile(null);
    clearRestoreConfirmation();
  }, [clearRestoreConfirmation]);

  const handleRestoreError = useCallback((e) => {
    const status = e?.status;
    const message = e?.message || t('Restore မအောင်ပါ');
    toast(message, 'error');
    if (status === 400 || status === 403 || status === 404 || status === 410) {
      clearRestoreConfirmation();
    }
  }, [clearRestoreConfirmation, t, toast]);

  const prepareUploadRestore = async () => {
    if (!restoreFile || busy) return;
    const fd = new FormData();
    fd.append('file', restoreFile);
    setBusy(true);
    try {
      const res = await api.upload('/api/backup/restore', fd);
      // Backward-compatible path if the backend does not require confirmation.
      toast(res.message || t('Restore ပြီးပါပြီ'));
      resetUploadRestore();
      load();
    } catch (e) {
      const token = e?.data?.confirmationToken;
      if (e?.status === 409 && token) {
        setRestoreConfirmToken(token);
      } else {
        handleRestoreError(e);
      }
    } finally { setBusy(false); }
  };

  const confirmUploadRestore = async () => {
    if (!restoreConfirmToken || restoreConfirmText !== 'RESTORE' || busy) return;
    setBusy(true);
    try {
      const res = await api.post('/api/backup/restore/confirm', {
        confirmationToken: restoreConfirmToken,
        confirmationText: restoreConfirmText,
      });
      toast(res.message || t('Restore ပြီးပါပြီ'));
      resetUploadRestore();
      load();
    } catch (e) {
      handleRestoreError(e);
    } finally { setBusy(false); }
  };

  const doRestore = prepareUploadRestore;

  // ---- Row Restore — backup စာရင်းထဲက ဖိုင်ကို တိုက်ရိုက် ပြန်သွင်းခြင်း (ဖိုင်ရွေးစရာမလို) ----
  const prepareRowRestore = async () => {
    if (!restoreTarget || !ackRowRestore || busy) return;
    setBusy(true);
    try {
      const res = await api.post(`/api/backup/${restoreTarget.id}/restore`);
      // Backward-compatible path if the backend does not require confirmation.
      toast(res.message || t('Restore ပြီးပါပြီ'));
      setRestoreTarget(null);
      setAckRowRestore(false);
      clearRestoreConfirmation();
      load();
      setTimeout(() => toast(t('ဒေတာပြန်သွင်းပြီးပါပြီ — အချို့ဆက်တင်များ ပြောင်းလဲနိုင်ပါသည်။ Login ပြန်ဝင်ပါ')), 600);
    } catch (e) {
      const token = e?.data?.confirmationToken;
      if (e?.status === 409 && token) {
        setRestoreConfirmToken(token);
      } else {
        handleRestoreError(e);
      }
    } finally { setBusy(false); }
  };

  const confirmRowRestore = async () => {
    if (!restoreTarget || !restoreConfirmToken || restoreConfirmText !== 'RESTORE' || busy) return;
    setBusy(true);
    try {
      const res = await api.post(`/api/backup/${restoreTarget.id}/restore/confirm`, {
        confirmationToken: restoreConfirmToken,
        confirmationText: restoreConfirmText,
      });
      toast(res.message || t('Restore ပြီးပါပြီ'));
      setRestoreTarget(null);
      setAckRowRestore(false);
      clearRestoreConfirmation();
      load();
      setTimeout(() => toast(t('ဒေတာပြန်သွင်းပြီးပါပြီ — အချို့ဆက်တင်များ ပြောင်းလဲနိုင်ပါသည်။ Login ပြန်ဝင်ပါ')), 600);
    } catch (e) {
      handleRestoreError(e);
    } finally { setBusy(false); }
  };

  const doRowRestore = prepareRowRestore;

  const del = async (b) => {
    if (!(await confirm({ title: t('Backup ဖျက်မည်'), message: `"${b.filename}" ကို ဖျက်မည်လား?`, danger: true, okText: t('ဖျက်မည်') }))) return;
    try { await api.del(`/api/backup/${b.id}`); toast(t('ဖျက်ပြီးပါပြီ')); load(); }
    catch (e) { toast(e.message, 'error'); }
  };

  // ---- Zero Settings ----
  const selectedScopes = RESET_ORDER.filter((k) => selected[k]);
  const selectedCount = selectedScopes.reduce((n, k) => n + Number(preview?.[k]?.count || 0), 0);

  const doReset = async () => {
    if (!selectedScopes.length) return;
    setBusy(true);
    try {
      const res = await api.post('/api/backup/reset', { scopes: selectedScopes });
      toast(res.message || t('သုညပြန်ချပြီးပါပြီ'));
      setSelected({});
      setConfirmReset(false);
      setAckReset(false);
      load();
      // user / settings ရှင်းထားလျှင် စာမျက်နှာပြန်စရန် အကြံပြု
      if (selectedScopes.includes('users') || selectedScopes.includes('settings')) {
        setTimeout(() => toast(t('User/ဆက်တင်များ ပြောင်းလဲထားပါသည် — Login ပြန်ဝင်ရန် လိုအပ်နိုင်သည်')), 600);
      }
    } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); }
  };

  const toggleScope = (k) => setSelected((s) => ({ ...s, [k]: !s[k] }));

  // ---- 'ဒေတာအားလုံး' master checkbox ----
  const allDataSelected = DATA_SCOPES.every((k) => selected[k]);
  const dataTotal = DATA_SCOPES.reduce((n, k) => n + Number(preview?.[k]?.count || 0), 0);
  const toggleAllData = () =>
    setSelected((s) => {
      const next = { ...s };
      for (const k of DATA_SCOPES) next[k] = !allDataSelected;
      return next;
    });

  const saveCloud = async () => {
    setSavingCloud(true);
    try {
      // 🔐 ရိုက်ထည့်ထားသော token သာ ပို့မည် (ဗလာ/မျက်နှာဖုံး = "မပြောင်း" — server က သိမ်းထားသည့် တန်ဖိုး ထိန်းထားသည်)
      const body = { ...cloud };
      const tok = String(body.tg_token || '').trim();
      if (!tok || tok.includes('•') || !isSuperadmin) delete body.tg_token;
      await api.put('/api/settings', body);
      toast('☁️ Cloud Backup ဆက်တင် သိမ်းပြီးပါပြီ');
      load();
    } catch (e) { toast(e.message, 'error'); } finally { setSavingCloud(false); }
  };

  const testCloud = async (service) => {
    setTestingCloud(service);
    try {
      // သိမ်းထားသေးသော ဖောင်ထဲက တန်ဖိုးများဖြင့် စမ်းသည် (server က ဆက်တင်နှင့် ပေါင်းပေးသည်)
      // 🔐 မျက်နှာဖုံး/ဗလာ token ကို မပို့ — server က သိမ်းထားသည့် တန်ဖိုးဖြင့် စမ်းသည်
      const body = { service, ...cloud };
      const tok = String(body.tg_token || '').trim();
      if (!tok || tok.includes('•') || !isSuperadmin) delete body.tg_token;
      const res = await api.post('/api/backup/test-cloud', body);
      toast(res.message || 'OK');
    } catch (e) { toast(e.message, 'error'); } finally { setTestingCloud(null); }
  };

  const sendCloudNow = async () => {
    setSendingCloud(true);
    try {
      const res = await api.post('/api/backup/create-cloud');
      toast(res.message || '☁️ Cloud backup ပို့ပြီးပါပြီ');
      load();
    } catch (e) { toast(e.message, 'error'); } finally { setSendingCloud(false); }
  };

  const cloudStatusBadge = (svc) => {
    const st = cloudStatus?.[svc];
    if (!st) return null;
    return st.ok
      ? <span className="badge badge-available">✅ {fmtDateTime(st.at)}{Number(st.parts) > 1 ? ` · ${t('အပိုင်း')} ${st.parts}` : ''}</span>
      : <span className="badge badge-cancelled" title={st.error || ''}>❌ {st.error ? st.error.slice(0, 80) : 'မအောင်ပါ'} · {fmtDateTime(st.at)}</span>;
  };

  // Telegram error များတွင် အကြောင်းရင်းရှင်းသော အကြံပြုချက် ပြရန် — 'chat not found' ဆိုလျှင် bot ကို channel ထဲ admin ထည့်ထားရမည်
  const tgChatHint = () => {
    const st = cloudStatus?.telegram;
    const err = String(st?.error || '').toLowerCase();
    const chatId = String(cloud.tg_chat_id || '').trim();
    if (st && !st.ok && (err.includes('chat not found') || err.includes('chat_id') || err.includes('chat id'))) {
      return (
        <div className="text-xs" style={{ marginTop: 8, padding: '8px 10px', borderRadius: 8, background: 'color-mix(in srgb, var(--danger) 8%, transparent)', border: '1px solid color-mix(in srgb, var(--danger) 30%, transparent)', color: 'var(--text)' }}>
          <b>⚠️ {t('Bot ကို channel ထဲ admin ထည့်ထားပါ')}</b> — {t('Telegram က bot ကို ဤ Chat ID တွင် မတွေ့ပါ။')} {t('ဖြေရှင်းနည်း:')}
          <ol style={{ margin: '4px 0 0 18px', padding: 0 }}>
            <li>{t('Channel ထဲ Edit → Administrators → Add Admin → သင့် bot ရွေး → “Post Messages” permission ဖွင့်ပါ')}</li>
            <li>{t('Chat ID မှန် မမှန် စစ်ပါ — Channel/supergroup ID သည် -100 ဖြင့် စ၍ ၁၃ လုံး ဖြစ်ရမည် (ဥပမာ -1001234567890)')}</li>
            <li>{t('ပြီးမှ “Telegram စမ်းမည်” ကို ထပ်နှိပ်ပါ')}</li>
          </ol>
          {!chatId.startsWith('-100') && chatId && (
            <div style={{ marginTop: 6 }}>ℹ️ {t('လက်ရှိ Chat ID')}: <code>{chatId}</code> — {t('channel/supergroup ID က -100 ဖြင့် စရမည် ဖြစ်သည်')}</div>
          )}
        </div>
      );
    }
    return null;
  };

  return (
    <div>
      <div className="row-between mb-4">
        <div>
          <h1 style={{ marginBottom: 2 }}>{t('Backup & ပြန်သွင်း')}</h1>
          <div className="muted text-sm">{t('ဒေတာအားလုံး (အိမ်ခြံမြေ၊ Client၊ မှတ်တမ်း၊ ဆက်တင်) + ပုံ/ဗီဒီယို/ဖိုင်အစစ်များ — ZIP အရန်ကူးခြင်းနှင့် ပြန်လည်သွင်းခြင်း · Server မသိမ်း')}</div>
        </div>
        <button className="btn btn-primary" onClick={create} disabled={busy}>
          <IconBackup /> {busy ? t('ဖန်တီးနေသည်…') : t('Backup အသစ် ဖန်တီးမည်')}
        </button>
      </div>

      {/* Tab bar */}
      <div className="row" style={{ gap: 8, marginBottom: 16, flexWrap: 'wrap' }}>
        {TABS.map((tb) => (
          <button key={tb.key} type="button" className={`btn btn-sm ${tab === tb.key ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setTab(tb.key)}>
            {t(tb.label)}
          </button>
        ))}
      </div>

      {/* ---------- Tab 1: Backup (စာရင်း + ဖန်တီး + cloud အခြေအနေ) ---------- */}
      {tab === 'backup' && (
        <div className="col" style={{ gap: 16 }}>
          <div className="card card-pad">
            <div className="row-between">
              <div className="card-title" style={{ margin: 0 }}>Backup စာရင်း ({backups.length + dlHistory.length})</div>
              {dlHistory.length > 0 && (
                <button className="btn btn-sm btn-ghost" onClick={clearHistory}>{t('Download မှတ်တမ်း ရှင်းမည်')}</button>
              )}
            </div>
            <div className="col">
              {backups.map((b) => (
                <div key={b.id} className="row-between" style={{ border: '1px solid var(--border)', borderRadius: 10, padding: '10px 14px' }}>
                  <div className="col" style={{ gap: 2 }}>
                    <span className="bold mono text-sm">{b.filename}</span>
                    <span className="text-xs muted">
                      {fmtDateTime(b.created_at)} · {(b.size / 1024).toFixed(1)} KB{b.note ? ` · ${b.note}` : ''} · {b.creator_name || ''}
                    </span>
                  </div>
                  <div className="row" style={{ gap: 6 }}>
                    <button className="btn btn-sm btn-outline" onClick={() => downloadWithAuth(`/api/backup/${b.id}/download`, b.filename)}><IconDownload />{t('ဒေါင်းလုဒ်')}</button>
                    <button className="btn btn-sm btn-danger" onClick={() => { setRestoreTarget(b); setAckRowRestore(false); }}><IconUpload /> Restore</button>
                    <button className="icon-btn danger" onClick={() => del(b)} aria-label={t('ဖျက်မည်')} title={t('ဖျက်မည်')}><IconTrash /></button>
                  </div>
                </div>
              ))}
              {dlHistory.map((h, i) => (
                <div key={`h-${i}`} className="row-between" style={{ border: '1px solid var(--border)', borderRadius: 10, padding: '10px 14px' }}>
                  <div className="col" style={{ gap: 2 }}>
                    <span className="bold mono text-sm">{h.filename}</span>
                    <span className="text-xs muted">
                      {fmtDateTime(h.created_at)} · {(h.size / 1024).toFixed(1)} KB{h.note ? ` · ${h.note}` : ''} · {t('PC + Telegram သို့ သိမ်းပြီး')} ✅
                    </span>
                  </div>
                  <span className="badge badge-available">{t('PC မှာ ရှိသည်')}</span>
                </div>
              ))}
              {!backups.length && !dlHistory.length && (
                <div className="empty">{t('Backup မရှိသေးပါ — "Backup ဖန်တီးမည်" နှိပ်ပါက Full Backup (ZIP — ဒေတာ + ပုံ/ဖိုင်အစစ်) ကို PC သို့ တိုက်ရိုက် download ရပြီး Telegram/MEGA သို့ ပို့ပါသည် (Server မသိမ်း)')}</div>
              )}
            </div>
          </div>

          <div className="card card-pad">
            <div className="card-title">{t('Backup မှတ်စု (Optional)')}</div>
            <div className="row" style={{ gap: 8 }}>
              <input className="input" style={{ flex: 1 }} placeholder={t("ဥပမာ — လစဉ် အရန်ကူးခြင်း")} value={note} onChange={(e) => setNote(e.target.value)} />
              <button className="btn btn-primary" onClick={create} disabled={busy}><IconBackup />{t('Backup ဖန်တီးမည်')}</button>
            </div>
            <div className="text-sm mt-2" style={{ color: 'var(--info-readable)', border: '1px dashed var(--info)', borderRadius: 8, padding: '8px 12px' }}>
              <div>🔐 {t('Backup ZIP ဖိုင်များကို admin ၏ စကားဝှက်ဖြင့် AES ကာကွယ်ထားသည် — admin စကားဝှက် ပြောင်းလျှင် အသစ်အတိုင်း အလိုအလျောက် လိုက်ပါမည်')}</div>
              <div className="row" style={{ gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                {zipPwSet
                  ? <span className="badge badge-available">✅ {t('ZIP password သတ်မှတ်ပြီးပါပြီ')}</span>
                  : <span className="badge badge-cancelled">⚠️ {t('ZIP password မသတ်မှတ်ရသေးပါ')}</span>}
                {!zipPwSet && (
                  <>
                    <input type="password" className="input" style={{ maxWidth: 240 }} placeholder={t('admin စကားဝှက် ရိုက်ထည့်ပါ')} value={zipPwInput} onChange={(e) => setZipPwInput(e.target.value)} />
                    <button className="btn btn-sm btn-outline" onClick={saveZipPw} disabled={zipPwBusy || !zipPwInput}>
                      {zipPwBusy ? t('သိမ်းနေသည်…') : t('သတ်မှတ်မည်')}
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="card card-pad" style={{ borderColor: 'var(--info)' }}>
            <div className="row-between" style={{ gap: 10, flexWrap: 'wrap' }}>
              <div className="card-title" style={{ margin: 0 }}>{t('☁️ Cloud Backup အခြေအနေ')}</div>
              <button className="btn btn-sm btn-outline" onClick={() => setTab('cloud')}>☁️ {t('ဆက်တင်သို့ သွားရန်')}</button>
            </div>
            <div className="row" style={{ gap: 14, flexWrap: 'wrap', marginTop: 8 }}>
              <span className="text-sm">📨 Telegram: {cloud.tg_enabled === '1' ? (cloudStatusBadge('telegram') || <span className="badge badge-available">✅ {t('ဖွင့်ထားသည်')}</span>) : <span className="muted">{t('ပိတ်ထားသည်')}</span>}</span>
              <span className="text-sm">📁 MEGA: {cloud.mega_enabled === '1' ? (cloudStatusBadge('mega') || <span className="badge badge-available">✅ {t('ဖွင့်ထားသည်')}</span>) : <span className="muted">{t('ပိတ်ထားသည်')}</span>}</span>
              <span className="text-sm">⏰ {t('Auto Backup')}: {cloud.cloud_auto_enabled === '1' ? <span className="badge badge-available">✅ {t('ဖွင့်ထားသည်')} ({cloud.cloud_auto_hours}h)</span> : <span className="muted">{t('ပိတ်ထားသည်')}</span>}</span>
            </div>
          </div>
        </div>
      )}

      {/* ---------- Tab 2: Cloud Backup ဆက်တင် ---------- */}
      {tab === 'cloud' && (
        <div className="card card-pad" style={{ borderColor: 'var(--info)', maxWidth: 720 }}>
          <div className="card-title" style={{ color: 'var(--info-readable)' }}>☁️ Cloud Backup — Telegram / MEGA</div>
          <p className="text-sm muted">{t('Backup ဖန်တီးမည် နှိပ်ပါက ဖိုင်ကို PC သို့ တိုက်ရိုက် download ရပြီး ဖွင့်ထားသော cloud (Telegram/MEGA) သို့ ပို့ပါမည် — Server တွင် မသိမ်းပါ · Cloud Auto Backup ဖွင့်ထားလျှင် နာရီအလိုက် cloud ကိုသာ အလိုအလျောက် ပို့ပါမည်')}</p>

          <div style={{ border: '1px solid var(--border)', borderRadius: 10, padding: '12px 14px', marginTop: 6 }}>
            <label className="row" style={{ gap: 8, alignItems: 'center', cursor: 'pointer' }}>
              <input type="checkbox" checked={cloud.tg_enabled === '1'}
                onChange={(e) => setCloud((c) => ({ ...c, tg_enabled: e.target.checked ? '1' : '0' }))}
                style={{ width: 17, height: 17, accentColor: 'var(--brand)', cursor: 'pointer' }} />
              <b className="text-sm">📨 Telegram {cloud.tg_enabled === '1' ? t('ဖွင့်ထားသည်') : t('ပိတ်ထားသည်')}</b>
              <span className="text-xs muted" style={{ marginLeft: 4 }}>{t('ဤ token ကို Telegram OTP နှင့် အတူတူ အသုံးပြုသည်')}</span>
              {botInfo && botInfo.ok && (
                <span className="text-xs" style={{ marginLeft: 4, color: 'var(--brand-readable)' }}>
                  {/* ⚠️ server က `@` ပါ ပို့လာလျှင်ပါ `@@` မဖြစ်စေရန် — ဤနေရာတွင် တစ်ချက် normalize */}
                  🤖 @{String(botInfo.username || '').replace(/^@+/, '')}{botInfo.name ? ` (${botInfo.name})` : ''} — {t('channel ထဲ ထည့်ရမည့် bot')}
                </span>
              )}
              {botInfo && botInfo.ok === false && (
                <span className="text-xs" style={{ marginLeft: 4, color: 'var(--danger-readable)' }}>
                  ⚠️ {botInfo.error === 'invalid-token' ? t('သိမ်းထားသော token မမှန်ပါ — BotFather မှ အသစ်စစ်ပါ') : botInfo.message || t('Bot အချက်အလက် ရယူ၍ မရပါ')}
                </span>
              )}
            </label>
            <div className="grid grid-2" style={{ marginTop: 8 }}>
              <div className="field" style={{ marginBottom: 0 }}>
                <label className="text-xs muted">Bot Token (BotFather မှ — OTP နှင့် တူညီသော token)</label>
                <input className="input" type="password" value={cloud.tg_token}
                  disabled={!isSuperadmin}
                  placeholder={!isSuperadmin ? t('Super Admin သာ ပြောင်းနိုင်သည်') : tgTokenSet ? '•••••••• (သိမ်းပြီး — ပြောင်းလိုမှ ရိုက်ပါ)' : '123456:ABC-...'}
                  onChange={(e) => setCloud((c) => ({ ...c, tg_token: e.target.value }))} />
                {!isSuperadmin && <div className="hint">🔒 {t('Super Admin သာ ပြောင်းနိုင်သည်')}</div>}
              </div>
              <div className="field" style={{ marginBottom: 0 }}>
                <label className="text-xs muted">Channel / Chat ID</label>
                <input className="input" value={cloud.tg_chat_id} placeholder="-1001234567890"
                  onChange={(e) => setCloud((c) => ({ ...c, tg_chat_id: e.target.value }))} />
              </div>
            </div>
            <div className="row mt-2" style={{ gap: 8 }}>
              <button className="btn btn-sm btn-outline" disabled={testingCloud === 'telegram'} onClick={() => testCloud('telegram')}>
                {testingCloud === 'telegram' ? 'စမ်းနေသည်…' : '🔌 Telegram စမ်းမည် (test message ပို့)'}
              </button>
              {cloudStatusBadge('telegram')}
            </div>
            {/* ✂️ Bot API က 50 MB သာ လက်ခံသဖြင့် ကြီးသော backup များကို အပိုင်း ခွဲပို့သည် */}
            <div className="hint">{t('50 MB ကျော် ဖိုင်များကို 49 MB စီ အပိုင်းခွဲ၍ အစီအစဉ် လိုက် ပို့သည် — ပြန်ပေါင်းရန် ညွှန်ကြားချက် စာကို channel ထဲ အလိုအလျောက် ပို့ပေးသည်')}</div>
            {tgChatHint()}
          </div>

          <div style={{ border: '1px solid var(--border)', borderRadius: 10, padding: '12px 14px', marginTop: 10 }}>
            <label className="row" style={{ gap: 8, alignItems: 'center', cursor: 'pointer' }}>
              <input type="checkbox" checked={cloud.mega_enabled === '1'}
                onChange={(e) => setCloud((c) => ({ ...c, mega_enabled: e.target.checked ? '1' : '0' }))}
                style={{ width: 17, height: 17, accentColor: 'var(--brand)', cursor: 'pointer' }} />
              <b className="text-sm">📁 MEGA {cloud.mega_enabled === '1' ? t('ဖွင့်ထားသည်') : t('ပိတ်ထားသည်')}</b>
            </label>
            <div className="grid grid-2" style={{ marginTop: 8 }}>
              <div className="field" style={{ marginBottom: 0 }}>
                <label className="text-xs muted">MEGA Email</label>
                <input className="input" value={cloud.mega_email} placeholder="name@example.com"
                  onChange={(e) => setCloud((c) => ({ ...c, mega_email: e.target.value }))} />
              </div>
              <div className="field" style={{ marginBottom: 0 }}>
                <label className="text-xs muted">MEGA Password</label>
                <input className="input" type="password" value={cloud.mega_password} placeholder="••••••••"
                  onChange={(e) => setCloud((c) => ({ ...c, mega_password: e.target.value }))} />
              </div>
              <div className="field" style={{ marginBottom: 0, marginTop: 8 }}>
                <label className="text-xs muted">Folder (MEGA ထဲမှာ)</label>
                <input className="input" value={cloud.mega_folder} placeholder="umtk-backups"
                  onChange={(e) => setCloud((c) => ({ ...c, mega_folder: e.target.value }))} />
              </div>
            </div>
            <div className="row mt-2" style={{ gap: 8 }}>
              <button className="btn btn-sm btn-outline" disabled={testingCloud === 'mega'} onClick={() => testCloud('mega')}>
                {testingCloud === 'mega' ? 'စမ်းနေသည်…' : '🔌 MEGA စမ်းမည် (ချိတ်ဆက်မှု စစ်)'}
              </button>
              {cloudStatusBadge('mega')}
            </div>
          </div>

          <div style={{ border: '1px dashed var(--border-2)', borderRadius: 10, padding: '12px 14px', marginTop: 10, background: 'var(--surface-2)' }}>
            <label className="row" style={{ gap: 8, alignItems: 'center', cursor: 'pointer' }}>
              <input type="checkbox" checked={cloud.cloud_auto_enabled === '1'}
                onChange={(e) => setCloud((c) => ({ ...c, cloud_auto_enabled: e.target.checked ? '1' : '0' }))}
                style={{ width: 17, height: 17, accentColor: 'var(--brand)', cursor: 'pointer' }} />
              <b className="text-sm">⏰ Cloud Auto Backup — {cloud.cloud_auto_enabled === '1' ? t('ဖွင့်ထားသည် (cloud ကိုသာ)') : t('ပိတ်ထားသည်')}</b>
            </label>
            <div className="row mt-2" style={{ gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
              <div className="field" style={{ flex: '1 1 160px', minWidth: 140, marginBottom: 0 }}>
                <label className="text-xs muted">{t('ကြားကာလ (နာရီ)')}</label>
                <SearchableSelect disabled={cloud.cloud_auto_enabled !== '1'} options={['1', '6', '12', '24', '48', '72', '168'].map((h) => ({ value: h, label: h === '24' ? t('နေ့စဉ် (24)') : h === '168' ? t('အပတ်စဉ် (168)') : `နာရီ ${h}` }))} value={cloud.cloud_auto_hours} onChange={(v) => setCloud((c) => ({ ...c, cloud_auto_hours: v }))} placeholder={t("ကြားကာလ")} />
              </div>
              <button className="btn btn-sm btn-outline" disabled={sendingCloud} onClick={sendCloudNow}>
                {sendingCloud ? 'ပို့နေသည်…' : '☁️ အခုပဲ Cloud Backup ပို့မည် (စမ်းရန်)'}
              </button>
            </div>
            <div className="text-xs muted mt-2">{t('Server စတင်ပြီး ၅ မိနစ်အကြာတွင် ပထမဆုံးအကြိမ် — local ဖိုင်မသိမ်းဘဲ ဖွင့်ထားသော cloud သို့သာ ပို့ပါမည်')}</div>
          </div>

          <div className="row mt-3" style={{ gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <button className="btn btn-primary" onClick={saveCloud} disabled={savingCloud}>
              {savingCloud ? t('သိမ်းနေသည်…') : '💾 ☁️ Cloud Backup ဆက်တင် သိမ်းမည်'}
            </button>
            <span className="text-xs muted">{t('သိမ်းပြီးမှ Backup အသစ် ဖန်တီးလျှင် ဖွင့်ထားသော service များသို့ ချက်ချင်း ပို့ပါမည်')}</span>
          </div>
        </div>
      )}

      {/* ---------- Tab 3: Restore + pg_dump ---------- */}
      {tab === 'restore' && (
        <div className="col" style={{ gap: 16 }}>
          <div className="card card-pad" style={{ borderColor: 'var(--warning)', maxWidth: 720 }}>
            <div className="card-title" style={{ color: 'var(--warning-readable)' }}>{t('Restore ပြန်လည်သွင်းရန် ⚠️')}</div>
            <p className="text-sm muted">{t('သတိထားပါ — Restore လုပ်ပါက လက်ရှိဒေတာအားလုံး အစားထိုးသွားမည်။ Backup JSON (သို့) Full ZIP ဖိုင်ကို ရွေးပါ။')}</p>
            <div className="text-xs muted" style={{ marginBottom: 8 }}>🔐 {t('Encrypted ZIP ဖြစ်ပါက admin စကားဝှက်ဖြင့် စနစ်က အလိုအလျောက် ဖွင့်ပေးမည်')}</div>
            <input type="file" accept=".json,.zip" aria-label={t('Restore အတွက် .json/.zip ဖိုင်ရွေးရန်')} onChange={(e) => { setRestoreFile(e.target.files[0] || null); setConfirmRestore(false); clearRestoreConfirmation(); }} />
            {restoreFile && !confirmRestore && (
              <button className="btn btn-danger btn-block mt-3" onClick={() => { setConfirmRestore(true); clearRestoreConfirmation(); }}>
                {t('Restore လုပ်ရန် နှိပ်ပါ — အစားထိုးမည် ဟု အတည်ပြုရန်')}
              </button>
            )}
            {restoreFile && confirmRestore && (
              <div className="mt-3">
                <div className="text-sm bold mb-2" style={{ color: 'var(--danger-readable)' }}>{t('အတည်ပြုခြင်း — လက်ရှိဒေတာအားလုံး အစားထိုးမည်။ ဆက်လုပ်မည်လား?')} ({restoreFile.name})</div>
                <div className="text-xs muted" style={{ marginBottom: 8 }}>{t('ဤလုပ်ဆောင်ချက်သည် လက်ရှိ database ဒေတာများကို backup အတိုင်း အစားထိုးမည်။')}</div>
                {!restoreConfirmToken ? (
                  <div className="row">
                    <button className="btn btn-danger" onClick={prepareUploadRestore} disabled={busy}><IconUpload />{busy ? t('စစ်ဆေးနေသည်…') : t('Restore စတင်မည်')}</button>
                    <button className="btn btn-ghost" disabled={busy} onClick={resetUploadRestore}>{t('မလုပ်တော့ပါ')}</button>
                  </div>
                ) : (
                  <div className="col" style={{ gap: 10 }}>
                    <div className="danger-box" style={{ background: 'rgba(220,38,38,.08)', border: '1px solid var(--danger)', borderRadius: 10, padding: '10px 14px' }}>
                      <div className="text-sm bold" style={{ color: 'var(--danger-readable)' }}>{t('နောက်ဆုံး အတည်ပြုချက် လိုအပ်သည်')}</div>
                      <div className="text-xs muted" style={{ marginTop: 6 }}>{t('ဆက်လုပ်ရန် RESTORE ဟု အတိအကျ ရိုက်ထည့်ပါ။ Token သက်တမ်းကုန်ပါက Restore ကို အစမှ ပြန်စပါ။')}</div>
                    </div>
                    <label className="field" style={{ marginBottom: 0 }}>
                      <span className="text-xs muted">{t('အတည်ပြုစာသား')}</span>
                      <input
                        className="input"
                        value={restoreConfirmText}
                        onChange={(e) => setRestoreConfirmText(e.target.value)}
                        placeholder="RESTORE"
                        autoComplete="off"
                        spellCheck={false}
                        disabled={busy}
                      />
                    </label>
                    <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                      <button className="btn btn-danger" onClick={confirmUploadRestore} disabled={busy || restoreConfirmText !== 'RESTORE'}>
                        {busy ? t('ပြန်သွင်းနေသည်…') : <><IconUpload />{t('ဟုတ်ကဲ့၊ Restore လုပ်မည်')}</>}
                      </button>
                      <button className="btn btn-ghost" disabled={busy} onClick={resetUploadRestore}>{t('မလုပ်တော့ပါ')}</button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="card card-pad" style={{ maxWidth: 720 }}>
            <div className="card-title">{t('နည်းပညာပိုင်း pg_dump (အဆင့်မြင့်)')}</div>
            <p className="text-sm muted">{t('အပြည့်စုံဆုံး database-level backup အတွက် pgAdmin သို့မဟုတ် command line တွင်:')}</p>
            <pre className="mono text-sm" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 8, padding: 10, overflowX: 'auto', margin: 0 }}>
{`"C:\\Program Files\\PostgreSQL\\18\\bin\\pg_dump.exe" -U postgres -h localhost -F c -f realestate.backup realestate`}
            </pre>
            <p className="text-sm muted mt-2">{t('Restore ရန်: pg_restore သုံးပါ — အသေးစိတ်ကို README တွင်ကြည့်ပါ')}</p>
          </div>
        </div>
      )}

      {/* ---------- Tab 4: Zero Settings ---------- */}
      {tab === 'reset' && (
        <div className="card card-pad" style={{ borderColor: 'var(--danger)', maxWidth: 720 }}>
          <div className="card-title" style={{ color: 'var(--danger-readable)' }}>{t('🗑️ Zero Settings — ဒေတာသုညပြန်ချခြင်း')}</div>
          <p className="text-sm muted">{t('ရွေးထားသော အကြောင်းအရာများကို ပြန်မရနိုင်အောင် ဖျက်ပစ်မည်။')}<b>{t('သေချာလျှင် အရင်ဆုံး Backup ဖန်တီးထားပါ။')}</b></p>
          <div className="col" style={{ gap: 8, marginTop: 6 }}>
            <label className="reset-scope" style={{ display: 'flex', gap: 10, alignItems: 'center', border: `1.5px solid ${allDataSelected ? 'var(--danger)' : 'var(--border)'}`, borderRadius: 10, padding: '9px 12px', cursor: 'pointer', background: allDataSelected ? 'rgba(220,38,38,.08)' : 'var(--surface-2)' }}>
              <input type="checkbox" checked={allDataSelected} onChange={toggleAllData} style={{ width: 16, height: 16, accentColor: 'var(--danger)' }} />
              <span style={{ flex: 1 }}>
                <span style={{ display: 'block', fontWeight: 700, fontSize: '.95em' }}>{t('☑️ ဒေတာအားလုံး')}<span className="text-xs" style={{ color: allDataSelected ? 'var(--danger-readable)' : 'var(--text-3)', fontWeight: 700 }}>({dataTotal} ခု)</span></span>
                <span className="text-xs muted">{allDataSelected ? t('ဒေတာ ၅ ခုလုံး ရွေးထားသည် — ထပ်နှိပ်လျှင် အကုန်ဖြုတ်မည်') : t('အိမ်ခြံမြေ · အရောင်း/ငှားမှတ်တမ်း · Client CRM · ဈေးကွက်စာရင်း · မေးမြန်းချက် — တစ်ချက်နှိပ်ဖြင့် ၅ ခုလုံး ရွေးမည်')}</span>
              </span>
            </label>
            {RESET_ORDER.map((k) => {
              const sc = preview?.[k];
              if (!sc) return null;
              const on = !!selected[k];
              return (
                <label key={k} className="reset-scope" style={{ display: 'flex', gap: 10, alignItems: 'flex-start', border: `1.5px solid ${on ? 'var(--danger)' : 'var(--border)'}`, borderRadius: 10, padding: '9px 12px', cursor: 'pointer', transition: 'all .15s ease', background: on ? 'rgba(220,38,38,.05)' : 'var(--surface)' }}>
                  <input type="checkbox" checked={on} onChange={() => toggleScope(k)} style={{ marginTop: 3, width: 16, height: 16, accentColor: 'var(--danger)' }} />
                  <span style={{ flex: 1 }}>
                    <span style={{ display: 'block', fontWeight: 600, fontSize: '.92em' }}>{t(sc.label)} <span className="text-xs" style={{ color: on ? 'var(--danger-readable)' : 'var(--text-3)', fontWeight: 700 }}>({sc.count})</span></span>
                    <span className="text-xs muted">{sc.desc}</span>
                  </span>
                </label>
              );
            })}
            {!preview && <div className="text-xs muted">{t('အရေအတွက် စစ်နေသည်…')}</div>}
          </div>
          <button className="btn btn-danger btn-block mt-3" disabled={!selectedScopes.length || busy} onClick={() => { setAckReset(false); setConfirmReset(true); }}>
            🗑️ ရွေးထားသော အကြောင်းအရာများ သုညပြန်ချမည် {selectedCount ? `(${selectedCount} ခု)` : ''}
          </button>
          <div className="text-xs muted mt-2">{t('အချိန်တိုင်း အတည်ပြုချက် ၂ ဆင့် မေးပါမည် — မှားဖျက်မိမှာ စိုးရိမ်စရာမရှိပါ')}</div>
        </div>
      )}

      {/* ---- Row Restore အတည်ပြု Modal (စာရင်းထဲက backup ကို တိုက်ရိုက် ပြန်သွင်း) ---- */}
      {restoreTarget && (
        <div className="modal-backdrop" onClick={() => { setRestoreTarget(null); setAckRowRestore(false); clearRestoreConfirmation(); }}>
          <div className="modal" style={{ maxWidth: 480 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <span style={{ color: 'var(--danger-readable)', fontSize: 22 }}>⚠️</span>
              <h3>{t('Restore ပြန်လည်သွင်းရန် — အတည်ပြုခြင်း')}</h3>
            </div>
            <div className="modal-body">
              <div className="danger-box" style={{ background: 'rgba(220,38,38,.08)', border: '1px solid var(--danger)', borderRadius: 10, padding: '10px 14px' }}>
                <b className="mono text-sm">{restoreTarget.filename}</b>
                <div className="text-sm muted" style={{ marginTop: 6 }}>
                  {fmtDateTime(restoreTarget.created_at)} · {(restoreTarget.size / 1024).toFixed(1)} KB
                  {restoreTarget.note ? ` · ${restoreTarget.note}` : ''} · {restoreTarget.creator_name || ''}
                </div>
                <div className="text-xs muted" style={{ marginTop: 8 }}>
                  ဤ Backup ဖြင့် <b style={{ color: 'var(--danger-readable)' }}>{t('လက်ရှိဒေတာအားလုံး အစားထိုး')}</b> သွားမည်။ ဖိုင်ရွေးစရာမလိုဘဲ တိုက်ရိုက် ပြန်သွင်းမည်။
                </div>
              </div>
              {!restoreConfirmToken ? (
                <>
                  <label className="row" style={{ gap: 8, marginTop: 12, cursor: 'pointer', alignItems: 'flex-start' }}>
                    <input type="checkbox" checked={ackRowRestore} onChange={(e) => setAckRowRestore(e.target.checked)} style={{ marginTop: 3, width: 16, height: 16, accentColor: 'var(--danger)' }} />
                    <span className="text-sm">{t('ကျွန်တော် နားလည်ပါသည် — လက်ရှိဒေတာအားလုံး ဤ Backup ဖြင့် အစားထိုးမည်')}</span>
                  </label>
                </>
              ) : (
                <div className="col" style={{ gap: 10, marginTop: 12 }}>
                  <div className="danger-box" style={{ background: 'rgba(220,38,38,.08)', border: '1px solid var(--danger)', borderRadius: 10, padding: '10px 14px' }}>
                    <div className="text-sm bold" style={{ color: 'var(--danger-readable)' }}>{t('နောက်ဆုံး အတည်ပြုချက် လိုအပ်သည်')}</div>
                    <div className="text-xs muted" style={{ marginTop: 6 }}>{t('ဆက်လုပ်ရန် RESTORE ဟု အတိအကျ ရိုက်ထည့်ပါ။ Token သက်တမ်းကုန်ပါက Restore ကို အစမှ ပြန်စပါ။')}</div>
                  </div>
                  <label className="field" style={{ marginBottom: 0 }}>
                    <span className="text-xs muted">{t('အတည်ပြုစာသား')}</span>
                    <input
                      className="input"
                      value={restoreConfirmText}
                      onChange={(e) => setRestoreConfirmText(e.target.value)}
                      placeholder="RESTORE"
                      autoComplete="off"
                      spellCheck={false}
                      disabled={busy}
                    />
                  </label>
                </div>
              )}
            </div>
            <div className="modal-foot row" style={{ gap: 8, justifyContent: 'flex-end' }}>
              <button className="btn btn-ghost" disabled={busy} onClick={() => { setRestoreTarget(null); setAckRowRestore(false); clearRestoreConfirmation(); }}>{t('မလုပ်တော့ပါ')}</button>
              {!restoreConfirmToken ? (
                <button className="btn btn-danger" disabled={!ackRowRestore || busy} onClick={prepareRowRestore}>
                  {busy ? t('စစ်ဆေးနေသည်…') : <><IconUpload />{t('ဟုတ်ကဲ့၊ Restore လုပ်မည်')}</>}
                </button>
              ) : (
                <button className="btn btn-danger" disabled={busy || restoreConfirmText !== 'RESTORE'} onClick={confirmRowRestore}>
                  {busy ? t('ပြန်သွင်းနေသည်…') : <><IconUpload />{t('ဟုတ်ကဲ့၊ Restore လုပ်မည်')}</>}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ---- Zero Settings အတည်ပြု Modal ---- */}
      {confirmReset && (
        <div className="modal-backdrop" onClick={() => setConfirmReset(false)}>
          <div className="modal" style={{ maxWidth: 460 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <span style={{ color: 'var(--danger-readable)', fontSize: 22 }}>⚠️</span>
              <h3>{t('သုညပြန်ချခြင်း အတည်ပြုရန်')}</h3>
            </div>
            <div className="modal-body">
              <div className="danger-box" style={{ background: 'rgba(220,38,38,.08)', border: '1px solid var(--danger)', borderRadius: 10, padding: '10px 14px' }}>
                <b style={{ color: 'var(--danger-readable)' }}>{t('ဖျက်ပစ်မည့်အရာများ')} ({selectedCount} {t('ခု')}):</b>
                <ul style={{ margin: '8px 0 0', paddingLeft: 18, fontSize: '.9em' }}>
                  {selectedScopes.map((k) => (
                    <li key={k}>{preview?.[k]?.label} — <b>{preview?.[k]?.count || 0}</b>{t('ခု')}</li>
                  ))}
                </ul>
                <div className="text-xs muted" style={{ marginTop: 8 }}>{t('ဤလုပ်ဆောင်ချက်ကို')}<b>{t('ပြန်၍မရနိုင်ပါ')}</b>{t('။ သေချာလျှင် အရင် Backup ဖန်တီးထားပါ။')}</div>
              </div>
              <label className="row" style={{ gap: 8, marginTop: 12, cursor: 'pointer', alignItems: 'flex-start' }}>
                <input type="checkbox" checked={ackReset} onChange={(e) => setAckReset(e.target.checked)} style={{ marginTop: 3, width: 16, height: 16, accentColor: 'var(--danger)' }} />
                <span className="text-sm">{t('ကျွန်တော် နားလည်ပါသည် — အထက်ပါ အကြောင်းအရာများကို ပြန်မရနိုင်အောင် ဖျက်ပစ်မည်')}</span>
              </label>
            </div>
            <div className="modal-foot row" style={{ gap: 8, justifyContent: 'flex-end' }}>
              <button className="btn btn-ghost" onClick={() => { setConfirmReset(false); setAckReset(false); }}>{t('မလုပ်တော့ပါ')}</button>
              <button className="btn btn-danger" disabled={!ackReset || busy} onClick={doReset}>
                {busy ? t('လုပ်ဆောင်နေသည်…') : t('🗑️ ဟုတ်ကဲ့၊ သုညပြန်ချမည်')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
