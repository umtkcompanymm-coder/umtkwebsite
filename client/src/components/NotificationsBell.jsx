import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate } from 'react-router-dom';
import { api, fmtDateTime, fmtDate } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useLang } from '../context/LangContext.jsx';
import { useToast } from './Toast.jsx';
import { can } from '../lib/permissions.js';
import {
  alertAssign, alertSupported, desktopEnabled, playChime, primeAudio, primeOnFirstGesture,
  requestDesktop, setDesktopPref, setSoundPref, soundEnabled,
} from '../lib/browserAlerts.js';
import { IconBell, IconMail, IconX, IconAlert, IconCheck, IconUser } from './Icons.jsx';
import NotiTabs from './NotiTabs.jsx';

// Client CRM detail က modal (ClientDetailModal) ဖြင့် ဖွင့်သည် — Follow-up item နှိပ်လျှင်
// /app/clients သို့ သွားပြီး state { openClientId } ဖြင့် ထို client ၏ modal ကို အလိုအလျောက် ဖွင့်ရန်
const FOLLOWUP_TO = '/app/clients';
function followupState(f) {
  return f && f.client_id ? { openClientId: f.client_id } : undefined;
}
// အတွင်းက Link/button (ဖောက်သည် / ပြီးပါပြီ) မှ Enter/Space နှိပ်ပါက အတွင်းပိုင်း လုပ်ဆောင်ချက်သာ ဖြစ်စေရန် —
// item တစ်ခုလုံး၏ navigate လုပ်ဆောင်ချက် မသက်ရောက်စေရန် (keyboard user များအတွက်)
const stopKey = (e) => e.stopPropagation();

function today() {
  return new Date().toISOString().slice(0, 10);
}

// ထိပ်ဆုံး 🔔 သတိပေးချက် — Follow-up (နောက်ကျ/ယနေ့ကျရောက်) + Website မေးမြန်းချက် (အသစ်) ကို
// bell တစ်လုံးတည်းတွင် section ၂ ခုဖြင့် ပြသည်။ badge က စုစုပေါင်း အရေအတွက်ကို ပြသည်။
// - Inquiries စာမျက်နှာမှ status ပြောင်း/ဖျက်လျှင် 'inquiries-changed' event ဖြင့် ချက်ချင်း ပြန်စစ်သည်
// - Login ဝင်ပြီးနောက် သတိပေးစရာ ရှိလျှင် တစ်ကြိမ် auto ပေါ်သည်
export default function NotificationsBell() {
  const { t } = useLang();
  const { user } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const perms = user?.permissions || [];
  const [followups, setFollowups] = useState([]);
  const [inquiries, setInquiries] = useState([]);
  const [open, setOpen] = useState(false);
  // အသိပေးချက် အမျိုးအစား filter — 'all' | 'followup' | 'inquiry'
  const [filter, setFilter] = useState('all');
  const knownIds = useRef(new Set());
  const seeded = useRef(false);

  // Auto-show ကို browser session (tab) တစ်ခုအတွင်း တစ်ကြိမ်သာ ပြုလုပ်ရန် — page reload/remount ဖြစ်တိုင်း
  // ပြန်ပေါ်နေမည့်အစား ပိတ်ထားလျှင် ပိတ်ထားသည့်အတိုင်း နေစေရန် sessionStorage ဖြင့် မှတ်ထားသည်။
  // user id ကို key တွင် ထည့်ထားသောကြောင့် အသုံးပြုသူတစ်ဦးစီအတွက် သီးခြားတစ်ကြိမ်စီ ပေါ်နိုင်သည်။
  const shownKey = `notifications-auto-shown-${user?.id || ''}`;
  const [autoShown, setAutoShown] = useState(() => {
    try { return sessionStorage.getItem(shownKey) === '1'; } catch { return false; }
  });
  const markShown = () => {
    setAutoShown(true);
    try { sessionStorage.setItem(shownKey, '1'); } catch {}
  };
  const closeDrawer = () => { setOpen(false); markShown(); };

  const canFollow = can(perms, 'clients.view');
  const canInq = can(perms, 'inquiries.manage');
  // 👤 ကျွန်ုပ်ထံ ခွဲထားသည့် မေးမြန်းချက်များ (assign ပြုလုပ်သူ အတွက် အထူး အသိပေးချက်) —
  // inquiries.manage ရှိသူများအတွက် အလုပ်လုပ်သည် (staff အား ခွင့်ပြုချက် ပေးထားလျှင် ပါ မြင်ရ)
  const [assignedMe, setAssignedMe] = useState([]);
  // 🔊/🖥️ ခွဲဝေခံရချိန် အသိပေးချက် ဆက်တင် — device/browser အလိုက် localStorage တွင် မှတ်ထားသည်
  const [soundOn, setSoundOn] = useState(() => soundEnabled());
  const [deskOn, setDeskOn] = useState(() => desktopEnabled());
  // 🔀 Follow-up နှင့် မေးမြန်းချက် ကို တစ်မျိုးတည်း ရွေး၍ ကြည့်နိုင်ရန် tab — စာရင်း ရှည်လာချိန်
  // section ၂ ခု အပေါ်အောက် ရောယှက်နေသလို မထင်ရစေရန် ("အားလုံး" ဖြင့် မူလအတိုင်းလည်း ကြည့်နိုင်)။
  // ခွင့်ပြုချက် တစ်မျိုးတည်းသာ ရှိလျှင် ရွေးစရာ မရှိ၍ tab strip ကို မပြပါ။
  const hasTabs = canFollow && canInq;
  const showFollowSec = canFollow && filter !== 'inquiry' && filter !== 'assigned';
  const showInqSec = canInq && filter !== 'followup' && filter !== 'assigned';
  // 👤 assigned section — item ရှိမှ "အားလုံး" တွင် ပြသည် (ဗလာ section က admin များကို မနှောင့်ယှက်စေရန်) ·
  // tab ကို တိုက်ရိုက် ရွေးထားလျှင်မူ ဗလာ အခြေအနေပါ ပြသည်
  const showAssignedSec = canInq && filter !== 'followup' && filter !== 'inquiry' && (filter === 'assigned' || assignedMe.length > 0);
  // ℹ️ သိမ်းထားသော ရှာဖွေမှု (saved search) နှင့် ကိုက်ညီသည့် စာရင်း အသိပေးချက်များကို ဤ admin bell တွင်
  // မပြပါ — ဝယ်သူ/ငှားသူ website (SiteLayout) ရဲ့ CustomerBell တွင် သာ ပြသည် (saved search ကို website
  // မှသာ သိမ်းနိုင်သည်)။ ဤနေရာတွင် ပြပါက admin/staff တွက် "ကိုက်ညီမှု မရှိသေးပါ" ဗလာ section သာ
  // အမြဲ ပေါ်နေပြီး endpoint ကိုပါ ၃၀ စက္ကန့်တိုင်း မလိုအပ်ဘဲ ခေါ်နေရသည်။

  const loadFollow = () => {
    if (!canFollow) return;
    api.get('/api/clients/follow-ups/due?limit=50')
      .then((r) => setFollowups(r.items || []))
      .catch(() => {});
  };
  const loadInq = () => {
    if (!canInq) return;
    api.get('/api/admin/inquiries?status=new&per_page=20')
      .then((r) => {
        const list = r.items || [];
        // ပထမအကြိမ် load — ရှိပြီးသား id များကို မှတ်သည် (toast မတက်ရန်)
        if (!seeded.current) {
          seeded.current = true;
          list.forEach((i) => knownIds.current.add(i.id));
          setInquiries(list);
          return;
        }
        const fresh = list.filter((i) => !knownIds.current.has(i.id));
        if (fresh.length > 0) {
          fresh.forEach((i) => knownIds.current.add(i.id));
          toast(`${t('📬 Website မေးမြန်းချက် အသစ်')} ${fresh.length} ${t('ခု ရောက်ရှိပါပြီ')} — ${fresh[0].name}`, 'success', '/app/inquiries');
        }
        setInquiries(list);
      })
      .catch(() => {});
  };

  // 👤 ကျွန်ုပ်ထံ ခွဲထားမှု — အသစ် ခွဲခံရလျှင် (id အသစ်) ချက်ချင်း ထူးခြားသော toast ပေါ်စေသည်
  const seededMe = useRef(false);
  const knownMe = useRef(new Set());
  const loadAssignedMe = () => {
    if (!canInq) return;
    api.get('/api/admin/inquiries/assigned-to-me')
      .then((r) => {
        const list = r.items || [];
        if (!seededMe.current) {
          seededMe.current = true;
          list.forEach((i) => knownMe.current.add(i.id));
          setAssignedMe(list);
          return;
        }
        const fresh = list.filter((i) => !knownMe.current.has(i.id));
        if (fresh.length > 0) {
          fresh.forEach((i) => knownMe.current.add(i.id));
          // 🎯 အထူး အသိပေးချက် — Admin/Manager က ကိုယ့်ထံ လွှဲပြောင်းလိုက်ပြီ
          toast(`👤 ${t('ကိုယ့်ထံ လွှဲပြောင်းထားသော မေးမြန်းချက် အသစ်')} — ${fresh[0].name || fresh[0].property_code || ''}`, 'success', `/app/inquiries/${fresh[0].id}`);
          // 🔊 + 🖥️ — မျက်နှာပြင် မကြည့်နေလည်း သိရစေရန် အသံ နှင့် Desktop notification
          // (နှစ်မျိုးလုံး မဖွင့်ထားလျှင် alertAssign က ဘာမှ မလုပ်ပါ)
          alertAssign({
            title: `👤 ${t('ကိုယ့်ထံ လွှဲပြောင်းထားသော မေးမြန်းချက် အသစ်')}`,
            body: [fresh[0].name, fresh[0].phone || fresh[0].email, fresh[0].property_code].filter(Boolean).join(' · '),
            onClick: () => navigate(`/app/inquiries/${fresh[0].id}`),
          });
        }
        setAssignedMe(list);
      })
      .catch(() => {});
  };

  const reload = () => { loadFollow(); loadInq(); loadAssignedMe(); };

  useEffect(() => { reload(); }, [canFollow, canInq]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!canFollow && !canInq) return;
    // F-4 — hidden tab တွင် polling ရပ် (network ဖြုန်းမှု ရှောင်ရန်) — ပြန်မြင်လျှင် ချက်ချင်း စစ်ပြီး ဆက်လည်ပတ်
    let t = null;
    const start = () => { t = setInterval(reload, 30000); }; // ၃၀ စက္ကန့်တိုင်း စစ်
    const stop = () => { clearInterval(t); t = null; };
    const onVis = () => {
      if (document.hidden) { stop(); } else { reload(); start(); }
    };
    if (!document.hidden) start();
    document.addEventListener('visibilitychange', onVis);
    return () => { stop(); document.removeEventListener('visibilitychange', onVis); };
  }, [canFollow, canInq]); // eslint-disable-line react-hooks/exhaustive-deps

  // Inquiries စာမျက်နှာမှ status ပြောင်း/ဖျက်/ခွဲဝေလိုက်သော အခါ badge ချက်ချင်း ပြန်စစ်ရန်
  useEffect(() => {
    window.addEventListener('inquiries-changed', reload);
    return () => window.removeEventListener('inquiries-changed', reload);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  // မြေပုံပေါ်တွင် ပုံဆွဲ/ပြင်စဉ် panel ဖွင့်ထားပါက ပိတ်ရန် (panel က မြေပုံထိပ်ကို ဖုံးနေလို့ tap များ မြေပုံသို့ မရောက်နိုင်)
  useEffect(() => {
    const close = () => setOpen(false);
    window.addEventListener('close-notifications', close);
    return () => window.removeEventListener('close-notifications', close);
  }, []);

  // 🔇 Browser policy — user gesture မရှိသေးလျှင် AudioContext သည် suspended ဖြစ်နေသဖြင့်
  // ပထမဆုံး နှိပ်/ရိုက်မှု အတွင်းမှာပင် resume လုပ်ထားသည် (မဟုတ်လျှင် ခွဲဝေမှု ရောက်ချိန် အသံ မထွက်)
  useEffect(() => primeOnFirstGesture(), []);

  const count = followups.length + inquiries.length + assignedMe.length;
  const overdueCount = followups.filter((i) => i.due_date && i.due_date < today()).length;
  // tab များ၏ အမည် + အရေအတွက် (ဘယ်အမျိုးအစားက ဘယ်လောက် ရှိသည်ကို တစ်ချက်ကြည့်ရုံဖြင့် သိနိုင်ရန်)
  const filterTabs = [
    { key: 'all', label: t('အားလုံး'), n: count },
    { key: 'followup', label: 'Follow-up', n: followups.length },
    { key: 'inquiry', label: t('မေးမြန်းချက်'), n: inquiries.length },
    { key: 'assigned', label: '👤 ' + t('ကျွန်ုပ်ထံ ခွဲထား'), n: assignedMe.length },
  ];

  // Login ပြီးနောက် session တစ်ခုအတွင်း တစ်ကြိမ်သာ အလိုအလျောက် ပေါ်စေသည် — ပိတ်ပြီးသားဆိုလျှင်
  // reload လုပ်တိုင်း ပြန်မပေါ်တော့ပါ (autoShown ကို sessionStorage ဖြင့် မှတ်ထားသည်)
  useEffect(() => {
    if (!count || autoShown) return;
    const t = setTimeout(() => {
      markShown();
      setOpen(true);
    }, 1000);
    return () => clearTimeout(t);
  }, [count, autoShown]); // eslint-disable-line react-hooks/exhaustive-deps

  // 🔊/🖥️ toggle — အသံ ဖွင့်လျှင် နမူနာ chime တစ်ချက် ဖွင့်ပြသည် (အသံ မှန်/မမှန် ချက်ချင်း သိရန်)။
  // Desktop မှာမူ permission ကို user gesture ဖြင့် ဤနေရာတွင်သာ တောင်းသည် (အလိုအလျောက် မတောင်းပါ)။
  const toggleSound = () => {
    const next = !soundOn;
    setSoundPref(next);
    setSoundOn(next);
    if (next) { primeAudio(); playChime(); }
  };
  const toggleDesktop = async () => {
    if (deskOn) { setDesktopPref(false); setDeskOn(false); return; }
    if (!alertSupported()) { toast(t('ဤ browser တွင် Desktop အသိပေးချက် မရနိုင်ပါ'), 'error'); return; }
    const p = await requestDesktop();
    if (p === 'granted') {
      setDesktopPref(true);
      setDeskOn(true);
      toast(`🖥️ ${t('Desktop အသိပေးချက် ဖွင့်ပြီးပါပြီ')}`, 'success');
    } else {
      setDesktopPref(false);
      setDeskOn(false);
      toast(t('Browser က Notification ခွင့်မပြုထားပါ — Address bar ရှိ 🔒 ကို နှိပ်၍ ဖွင့်ပေးပါ'), 'error');
    }
  };

  // ✅ ခွဲဝေခံရသူ ကိုယ်တိုင် “လက်ခံပြီး” ဟု အတည်ပြုခြင်း — bell ထဲမှ တိုက်ရိုက်
  // (ခေါင်းလောင်း item တစ်ခုလုံးသည် Link ဖြစ်သဖြင့် navigate မဖြစ်စေရန် preventDefault လိုသည်)
  const acceptAssigned = async (e, item) => {
    e.preventDefault();
    e.stopPropagation();
    try {
      await api.post(`/api/admin/inquiries/${item.id}/accept`, {});
      toast(`✅ ${t('လက်ခံပြီးပါပြီ')} — ${item.name || ''}`, 'success', `/app/inquiries/${item.id}`);
      reload();
      // ✅/⏳ ကော်လံသည် မေးမြန်းချက်စာရင်း (ဇယား) တွင်လည်း ရှိသဖြင့် — bell ထဲမှ အတည်ပြုလိုက်လျှင်
      // ဇယားကို ချက်ချင်း ပြန်စစ်စေရန် event လွှတ်သည် (စာမျက်နှာ လက်ဖြင့် reload လုပ်စရာ မလို)
      window.dispatchEvent(new Event('inquiries-changed'));
    } catch (err) { toast(err.message, 'error'); }
  };

  const markDone = async (f) => {
    try {
      await api.put(`/api/clients/follow-ups/${f.id}`, { status: 'done' });
      toast(`${t('ပြီးပါပြီ')} ✓ "${f.title}"`);
      loadFollow();
    } catch (e) { toast(e.message, 'error'); }
  };

  if (!canFollow && !canInq && !user) return null;

  return (
    <>
      <button
        className={`icon-btn followup-bell ${open ? 'active' : ''}`}
        title={count ? `${t('အသိပေးချက်')} ${count} ${t('ခု')}` : t('အသိပေးချက်')}
        aria-label={count ? `${t('အသိပေးချက်')} ${count} ${t('ခု')}` : t('အသိပေးချက်')}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <IconBell />
        {count > 0 && <span className={`followup-badge ${overdueCount > 0 ? 'danger' : ''}`}>{count}</span>}
      </button>

      {/* Panel ကို document.body (portal) တွင် render — .admin-topbar ရဲ့ အပြင်ဘက်မှာ ထားသောကြောင့်
          topbar-scoped CSS (ဥပမာ @media ထဲက .admin-topbar .btn-outline) မသက်ရောက်တော့ပါ */}
      {createPortal(<div className={`followup-panel noti-panel ${open ? 'show' : ''}`}>
        <div className="followup-panel-head">
          <div className="row" style={{ gap: 8 }}>
            <IconBell />
            <span className="bold">{t('အသိပေးချက်များ')}</span>
          </div>
          <div className="row" style={{ gap: 4 }}>
            {count > 0 && <span className="badge" style={{ background: 'var(--danger)', color: '#fff' }}>{count}</span>}
            <button className="icon-btn" aria-label={t('ပိတ်မည်')} style={{ width: 26, height: 26 }} title={t('ပိတ်မည်')} onClick={closeDrawer}>
              <IconX />
            </button>
          </div>
        </div>

        {/* အမျိုးအစား filter — panel ထဲက စာရင်းရှည်လာချိန် (သို့) section ၂ ခု ရောယှက်နေသလို
            ထင်လာချိန် တစ်မျိုးတည်း ရွေးကြည့်နိုင်ရန် (body အပြင်ဘက်တွင် ထား၍ scroll လုပ်လည်း မလွင့်) */}
        {hasTabs && (
          <NotiTabs tabs={filterTabs} active={filter} onPick={setFilter} label={t('အသိပေးချက် အမျိုးအစား')} />
        )}

        <div className="followup-panel-body">
          {/* 🔊🖥️ ခွဲဝေခံရချိန် အသိပေးချက် ဆက်တင် — ဤ device တွင် အသံ/Desktop ဖွင့်/ပိတ် */}
          <div className="noti-alert-prefs">
            <span className="noti-alert-prefs-title" title={t('မေးမြန်းချက် ခွဲဝေခံရချိန် အသံ နှင့် Desktop အသိပေးချက် ထွက်မည်')}>
              🔔 {t('ခွဲထားမှု အသိပေးချက်')}
            </span>
            <span className="spacer" />
            <button
              type="button"
              className={`noti-pref-btn${soundOn ? ' on' : ''}`}
              aria-pressed={soundOn}
              aria-label={t('အသံ ဖွင့်/ပိတ်')}
              title={t('အသံ ဖွင့်/ပိတ်')}
              onClick={toggleSound}
            >{soundOn ? '🔊' : '🔇'}</button>
            <button
              type="button"
              className={`noti-pref-btn${deskOn ? ' on' : ''}`}
              aria-pressed={deskOn}
              aria-label={t('🖥️ Desktop အသိပေးချက်')}
              title={t('🖥️ Desktop အသိပေးချက်')}
              onClick={toggleDesktop}
            >🖥️</button>
          </div>
          {/* 🔔 Saved-search (ကိုက်ညီသော စာရင်းများ) section ကို ဤနေရာမှ ဖယ်ထားသည် —
              ဝယ်သူ/ငှားသူအတွက် CustomerBell (website) တွင် သာ ပြသည် */}

          {/* Follow-up section */}
          {showFollowSec && <div className="noti-sec">
            <div className="noti-sec-head">
              <div className="row" style={{ gap: 6 }}>
                <IconAlert />
                <span className="bold">Follow-up</span>
              </div>
              <div className="row" style={{ gap: 6 }}>
                {followups.length > 0 && (
                  <span className={`badge ${overdueCount > 0 ? 'badge-overdue' : ''}`}>
                    {overdueCount > 0 ? `${t('နောက်ကျ')} ${overdueCount}` : `${followups.length} ${t('ခု')}`}
                  </span>
                )}
                <Link to="/app/clients" onClick={closeDrawer} className="noti-more">{t('အားလုံး')} →</Link>
              </div>
            </div>
            {!followups.length && (
              <div className="noti-empty">
                <span className="noti-empty-ico" aria-hidden="true">🔔</span>
                {t('သတိပေးစရာ မရှိပါ')}
              </div>
            )}
            {followups.map((f) => {
              const isOverdue = f.due_date && f.due_date < today();
              // တစ်ခုချင်းစီ နှိပ်လျှင် Client CRM သို့ သွားပြီး ထို client ၏ အသေးစိတ် modal ဖွင့်သည်
              const openClient = () => {
                closeDrawer();
                navigate(FOLLOWUP_TO, { state: followupState(f) });
              };
              return (
                <div key={f.id} role="button" tabIndex={0} className="followup-item noti-item-link"
                  onClick={openClient}
                  onKeyDown={(e) => { if (e.target !== e.currentTarget) return; if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openClient(); } }}
                  style={{ cursor: 'pointer' }}>
                  <div className="row-between" style={{ gap: 8 }}>
                    <div className="col" style={{ gap: 1, minWidth: 0 }}>
                      <div className="bold text-sm" style={{ lineHeight: 1.4 }}>{f.title}</div>
                      <div className="text-xs muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {f.client_name || '—'}
                        {f.property_title ? ` · ${f.property_title}` : ''}
                      </div>
                    </div>
                    <span className={`badge ${isOverdue ? 'badge-overdue' : 'badge-pending'}`}>
                      {isOverdue ? `${t('နောက်ကျ')} ${fmtDate(f.due_date)}` : `${t('ဒီနေ့')} (${fmtDate(f.due_date)})`}
                    </span>
                  </div>
                  <div className="row mt-2" style={{ gap: 6, flexWrap: 'wrap' }} onClick={(e) => e.stopPropagation()} onKeyDown={stopKey}>
                    <span className="text-xs muted">👤 {f.assigned_name || t('မချိတ်ရသေး')}</span>
                    <span className="spacer" />
                    {f.client_id && <Link className="btn btn-sm btn-outline" to={FOLLOWUP_TO} state={followupState(f)} onClick={closeDrawer}><IconUser /> {t('ဖောက်သည်')}</Link>}
                    <button className="btn btn-sm btn-primary" onClick={() => markDone(f)}><IconCheck /> {t('ပြီးပါပြီ')}</button>
                  </div>
                  <div className="noti-item-go">{t('Client အသေးစိတ်')} →</div>
                </div>
              );
            })}
          </div>}

          {/* 👤 ကျွန်ုပ်ထံ ခွဲထားသည့် မေးမြန်းချက် — assign ပြုလုပ်ခံရသူ အတွက် အထူး section */}
          {showAssignedSec && <div className="noti-sec">
            <div className="noti-sec-head">
              <div className="row" style={{ gap: 6 }}>
                <IconUser />
                <span className="bold">👤 {t('ကျွန်ုပ်ထံ ခွဲထားသည်')}</span>
              </div>
              <div className="row" style={{ gap: 6 }}>
                {assignedMe.length > 0 && <span className="badge" style={{ background: 'var(--brand, #0e7a3d)', color: '#fff' }}>{assignedMe.length} {t('ခု')}</span>}
                <Link to="/app/inquiries" onClick={closeDrawer} className="noti-more">{t('အားလုံး')} →</Link>
              </div>
            </div>
            {!assignedMe.length && (
              <div className="noti-empty">
                <span className="noti-empty-ico" aria-hidden="true">👤</span>
                {t('ကိုယ့်ထံ ခွဲထားသည့် မေးမြန်းချက် မရှိပါ')}
              </div>
            )}
            {assignedMe.slice(0, 6).map((i) => (
              <Link key={i.id} to={`/app/inquiries/${i.id}`} onClick={closeDrawer} className="followup-item noti-item-link" style={{ textDecoration: 'none', color: 'inherit', display: 'block' }}>
                <div className="row-between" style={{ gap: 8 }}>
                  <div className="col" style={{ gap: 1, minWidth: 0 }}>
                    <div className="bold text-sm" style={{ lineHeight: 1.4 }}>👤 {i.name}</div>
                    <div className="text-xs muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {i.phone || i.email || '—'}
                      {i.property_code ? ` · ${i.property_code}` : ''}
                    </div>
                  </div>
                  <span className="text-xs muted" style={{ whiteSpace: 'nowrap' }}>{fmtDateTime(i.assigned_at || i.created_at)}</span>
                </div>
                {/* 🧑‍💼 ဘယ်သူ ခွဲပေးလိုက်လဲ (028) + ✅ လက်ခံပြီး/မလက်ခံရသေး — admin လည်း
                    ဤနေရာမှ တာဝန်ခံ တကယ် လက်ခံမိမမိ ချက်ချင်း သိနိုင်ရန် */}
                <div className="row" style={{ gap: 6, flexWrap: 'wrap', alignItems: 'center', marginTop: 4 }}>
                  {i.assigned_by_name && <span className="text-xs muted">🧑‍💼 {t('ခွဲပေးသူ')}: {i.assigned_by_name}</span>}
                  {i.accepted_at
                    ? <span className="badge" style={{ background: 'rgba(22,163,74,0.15)', color: '#16a34a' }}>✅ {t('လက်ခံပြီး')}</span>
                    : <span className="badge badge-pending">⏳ {t('မလက်ခံရသေး')}</span>}
                </div>
                {i.message && <div className="text-sm mt-2" style={{ color: 'var(--text-2)', lineHeight: 1.5 }}>{i.message.slice(0, 140)}{i.message.length > 140 ? '…' : ''}</div>}
                {/* ✅ လက်ခံပြီး — detail စာမျက်နှာ ဖွင့်ရ မလိုဘဲ 🔔 ထဲမှ တိုက်ရိုက် အတည်ပြုနိုင်ရန် */}
                {!i.accepted_at && (
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    style={{ marginTop: 6 }}
                    onClick={(e) => acceptAssigned(e, i)}
                  >✅ {t('လက်ခံပြီး အတည်ပြုမည်')}</button>
                )}
                <div className="noti-item-go">{t('အသေးစိတ်ကြည့်ရန်')} →</div>
              </Link>
            ))}
          </div>}

          {/* Website မေးမြန်းချက် section */}
          {showInqSec && <div className="noti-sec">
            <div className="noti-sec-head">
              <div className="row" style={{ gap: 6 }}>
                <IconMail />
                <span className="bold">{t('Website မေးမြန်းချက်')}</span>
              </div>
              <div className="row" style={{ gap: 6 }}>
                {inquiries.length > 0 && <span className="badge" style={{ background: 'var(--danger)', color: '#fff' }}>{t('အသစ်')} {inquiries.length}</span>}
                <Link to="/app/inquiries" onClick={closeDrawer} className="noti-more">{t('အားလုံး')} →</Link>
              </div>
            </div>
            {!inquiries.length && (
              <div className="noti-empty">
                <span className="noti-empty-ico" aria-hidden="true">📬</span>
                {t('မေးမြန်းချက်အသစ် မရှိပါ')}
              </div>
            )}
            {inquiries.slice(0, 6).map((i) => (
              // တစ်ခုချင်းစီ နှိပ်လျှင် အဲဒီ မေးမြန်းချက်၏ အသေးစိတ်စာမျက်နှာ (/app/inquiries/:id) သို့ သွားသည်
              <Link key={i.id} to={`/app/inquiries/${i.id}`} onClick={closeDrawer} className="followup-item noti-item-link" style={{ textDecoration: 'none', color: 'inherit', display: 'block' }}>
                <div className="row-between" style={{ gap: 8 }}>
                  <div className="col" style={{ gap: 1, minWidth: 0 }}>
                    <div className="bold text-sm" style={{ lineHeight: 1.4 }}>{i.name}</div>
                    <div className="text-xs muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {i.phone || i.email || '—'}
                      {i.property_code ? ` · ${i.property_code}` : ''}
                    </div>
                  </div>
                  <span className="text-xs muted" style={{ whiteSpace: 'nowrap' }}>{fmtDateTime(i.created_at)}</span>
                </div>
                {i.message && <div className="text-sm mt-2" style={{ color: 'var(--text-2)', lineHeight: 1.5 }}>{i.message.slice(0, 140)}{i.message.length > 140 ? '…' : ''}</div>}
                <div className="noti-item-go">{t('အသေးစိတ်ကြည့်ရန်')} →</div>
              </Link>
            ))}
          </div>}
        </div>

        <div className="followup-panel-foot">
          <Link to="/app/clients" onClick={closeDrawer}>Client CRM →</Link>
          <span className="spacer" />
          <Link to="/app/inquiries" onClick={closeDrawer}>{t('မေးမြန်းချက်များ အားလုံး')} →</Link>
        </div>
      </div>, document.body)}
    </>
  );
}
