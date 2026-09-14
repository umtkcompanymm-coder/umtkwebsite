import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate } from 'react-router-dom';
import { api, fmtDateTime, fmtDate } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useLang } from '../context/LangContext.jsx';
import { useToast } from './Toast.jsx';
import { can } from '../lib/permissions.js';
import { IconBell, IconMail, IconX, IconAlert, IconCheck, IconUser } from './Icons.jsx';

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
  // 🔔 Customer saved-search notifications — login ဝင်ထားသူအားလုံး (staff/admin အပါအဝင် — saved search သိမ်းထားလျှင်)
  const [savedNotifs, setSavedNotifs] = useState([]);
  const [savedUnread, setSavedUnread] = useState(0);

  const loadSaved = () => {
    api.get('/api/saved-searches/notifications')
      .then((r) => { setSavedNotifs(r.items || []); setSavedUnread(r.unread || 0); })
      .catch(() => {});
  };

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

  const reload = () => { loadFollow(); loadInq(); loadSaved(); };

  useEffect(() => { reload(); }, [canFollow, canInq]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    // 🔔 Saved-search notifications — login user ရှိလျှင် ၃၀ စက္ကန့်တိုင်း စစ် (hidden tab တွင် ရပ်)
    if (!user) return;
    let t = null;
    const start = () => { t = setInterval(loadSaved, 30000); };
    const stop = () => { clearInterval(t); t = null; };
    const onVis = () => { if (document.hidden) { stop(); } else { loadSaved(); start(); } };
    if (!document.hidden) start();
    document.addEventListener('visibilitychange', onVis);
    return () => { stop(); document.removeEventListener('visibilitychange', onVis); };
  }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const markSavedRead = async () => {
    try { await api.post('/api/saved-searches/notifications/read', {}); loadSaved(); } catch { /* silent */ }
  };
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

  // Inquiries စာမျက်နှာမှ status ပြောင်း/ဖျက်လိုက်သော အခါ badge ချက်ချင်း ပြန်စစ်ရန်
  useEffect(() => {
    window.addEventListener('inquiries-changed', loadInq);
    return () => window.removeEventListener('inquiries-changed', loadInq);
  }, [canInq]); // eslint-disable-line react-hooks/exhaustive-deps

  // မြေပုံပေါ်တွင် ပုံဆွဲ/ပြင်စဉ် panel ဖွင့်ထားပါက ပိတ်ရန် (panel က မြေပုံထိပ်ကို ဖုံးနေလို့ tap များ မြေပုံသို့ မရောက်နိုင်)
  useEffect(() => {
    const close = () => setOpen(false);
    window.addEventListener('close-notifications', close);
    return () => window.removeEventListener('close-notifications', close);
  }, []);

  const count = followups.length + inquiries.length + savedUnread;
  const overdueCount = followups.filter((i) => i.due_date && i.due_date < today()).length;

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
            <button className="icon-btn" style={{ width: 26, height: 26 }} title={t('ပိတ်မည်')} onClick={closeDrawer}>
              <IconX />
            </button>
          </div>
        </div>

        <div className="followup-panel-body">
          {/* 🔔 Saved-search matches — customer notifications */}
          {user && <div className="noti-sec">
            <div className="noti-sec-head">
              <div className="row" style={{ gap: 6 }}>
                <IconBell />
                <span className="bold">{t('ကိုက်ညီသော စာရင်းများ')}</span>
              </div>
              <div className="row" style={{ gap: 6 }}>
                {savedUnread > 0 && <span className="badge" style={{ background: 'var(--danger)', color: '#fff' }}>{t('အသစ်')} {savedUnread}</span>}
                {savedUnread > 0 && <button type="button" className="noti-more" style={{ background: 'none', border: 'none', cursor: 'pointer' }} onClick={markSavedRead}>{t('အားလုံး ဖတ်ပြီး')}</button>}
              </div>
            </div>
            {!savedNotifs.length && <div className="text-sm muted" style={{ padding: '4px 2px' }}>🏠 {t('ကိုက်ညီမှု မရှိသေးပါ — filter သိမ်းထားလျှင် စာရင်းအသစ် ပေါ်တိုင်း ဤနေရာတွင် ပေါ်မည်')}</div>}
            {savedNotifs.slice(0, 6).map((n) => {
              const pl = n.payload || {};
              const openProp = () => { closeDrawer(); navigate(`/properties/${pl.property_id || ''}`); };
              return (
                <div key={n.id} role="button" tabIndex={0} className="followup-item noti-item-link" onClick={openProp}
                  onKeyDown={(e) => { if (e.target !== e.currentTarget) return; if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openProp(); } }}
                  style={{ cursor: 'pointer', opacity: n.read_at ? 0.75 : 1 }}>
                  <div className="row-between" style={{ gap: 8 }}>
                    <div className="col" style={{ gap: 1, minWidth: 0 }}>
                      <div className="bold text-sm" style={{ lineHeight: 1.4 }}>🏠 {pl.title || t('စာရင်းအသစ်')}</div>
                      <div className="text-xs muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {pl.search_name ? `🔔 ${pl.search_name}` : t('သိမ်းထားသော ရှာဖွေမှုနှင့် ကိုက်ညီ')}
                      </div>
                    </div>
                    {!n.read_at && <span className="badge" style={{ background: 'var(--danger)', color: '#fff' }}>{t('အသစ်')}</span>}
                  </div>
                  <div className="noti-item-go">{t('စာရင်းကြည့်ရန်')} →</div>
                </div>
              );
            })}
          </div>}

          {/* Follow-up section */}
          {canFollow && <div className="noti-sec">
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
            {!followups.length && <div className="text-sm muted" style={{ padding: '4px 2px' }}>🔔 {t('သတိပေးစရာ မရှိပါ')}</div>}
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

          {/* Website မေးမြန်းချက် section */}
          {canInq && <div className="noti-sec">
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
            {!inquiries.length && <div className="text-sm muted" style={{ padding: '4px 2px' }}>📬 {t('မေးမြန်းချက်အသစ် မရှိပါ')}</div>}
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
