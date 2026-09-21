import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useLang } from '../context/LangContext.jsx';
import { IconBell, IconX } from './Icons.jsx';
import NotiTabs from './NotiTabs.jsx';

// 🔔 CustomerBell — Public website (SiteLayout) အတွက် အသိပေးချက် ခေါင်းလောင်း
// Customer (ဝယ်သူ/ငှားသူ) ဝင်ထားလျှင် — saved-search match notifications ပြသည်
// (Admin bell — NotificationsBell — ကို ပြန်သုံးမည့်အစား public layout နှင့် ကိုက်အောင်
//  ချုံ့ထားသော သီးသန့် component — saved-search section သာ · polling နည်း)
// API — GET /api/saved-searches/notifications · POST /api/saved-searches/notifications/read
export default function CustomerBell() {
  const { t } = useLang();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [items, setItems] = useState([]);
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);
  // အသိပေးချက် filter — 'all' | 'unread' | 'type:<customer_notifications.type>'
  const [filter, setFilter] = useState('all');
  const wrapRef = useRef(null);
  // panel သည် createPortal ဖြင့် document.body သို့ ရောက်သဖြင့် wrapRef ထဲ မပါပါ —
  // ဤ ref မပါလျှင် panel အတွင်း (tab / "ဖတ်ပြီး" ခလုတ်) နှိပ်တိုင်း အပြင်ဘက် နှိပ်သည်ဟု မှတ်၍ ပိတ်သွားမည်
  const panelRef = useRef(null);

  const load = () => {
    api.get('/api/saved-searches/notifications')
      .then((r) => { setItems(r.items || []); setUnread(r.unread || 0); })
      .catch(() => {});
  };

  useEffect(() => {
    if (!user) return;
    load();
    // 🔄 60s polling — page visible ဖြစ်မှသာ (background tab တွင် server မထိခိုက်စေရန်)
    const iv = setInterval(() => { if (!document.hidden) load(); }, 60000);
    const onVis = () => { if (!document.hidden) load(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { clearInterval(iv); document.removeEventListener('visibilitychange', onVis); };
  }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Panel ပြင်ပ နှိပ်လျှင် ပိတ် — panel အတွင်းပိုင်း (tab များ · "ဖတ်ပြီး" ခလုတ် · item များ) နှိပ်လျှင်
  // မပိတ်ရ (မူလက wrapRef သာ စစ်သဖြင့် panel အတွင်း နှိပ်တိုင်း ပိတ်သွားသည်)
  useEffect(() => {
    if (!open) return;
    const close = (e) => {
      if (wrapRef.current?.contains(e.target)) return;
      if (panelRef.current?.contains(e.target)) return;
      setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  if (!user) return null; // အကောင့်ဝင်ထားမှသာ ခေါင်းလောင်း ပေါ်သည်

  const markRead = async () => {
    try { await api.post('/api/saved-searches/notifications/read', {}); load(); } catch { /* silent */ }
  };
  // အသိပေးချက် **တစ်ခုကို** ဖတ်ပြီး အမှတ်အသား — ဖောက်သည် နှိပ်လိုက်ချိန်တွင် (အလိုအလျောက်)
  // optimistic update — ချက်ချင်း မှိန်သွားစေ၍ (ပြန် load ခြင်း၏ နှောင့်နှေးမှုကို မခံစားရ)
  // server မှ မအောင်မြင်လျှင်လည် အမှတ်အသား မှားမနေစေရ — မူလအတိုင်း ပြန်လိုက်သည်
  const markOneRead = (id) => {
    const was = items.find((x) => x.id === id);
    if (!was || was.read_at) return;
    setItems((list) => list.map((x) => (x.id === id ? { ...x, read_at: new Date().toISOString() } : x)));
    setUnread((n) => Math.max(0, n - 1));
    api.post('/api/saved-searches/notifications/read', { ids: [id] })
      .catch(() => setItems((list) => list.map((x) => (x.id === id ? { ...x, read_at: null } : x))));
  };
  const closeDrawer = () => setOpen(false);

  // 🔀 အမျိုးအစား filter tab — admin ခေါင်းလောင်း panel (NotificationsBell) နှင့် တူညီသော ပုံစံ။
  // ဗလာ (dead) tab မပေါ်စေရန် — "အသစ်" tab က မဖတ်ရသေး အရေအတွက် ရှိမှသာ၊ အမျိုးအစား tab များက
  // item ထဲ တကယ် ပါလာသည့် အမျိုးအစား ၂ မျိုးအထက် ရှိမှသာ (ယခု 'new_listing_match' သာ ရှိသဖြင့်
  // မပေါ်) — နောက်တွင် announcement/system များ ဝင်လာလျှင် အလိုအလျောက် ပေါ်လာမည်
  const typeLabel = (type) => {
    if (type === 'new_listing_match') return t('ကိုက်ညီသော စာရင်းများ');
    if (type === 'announcement') return t('ကြေညာချက်');
    return t('အခြား');
  };
  const unreadItems = items.filter((n) => !n.read_at);
  const typeKeys = [...new Set(items.map((n) => n.type || 'system'))];
  const tabs = [{ key: 'all', label: t('အားလုံး'), n: items.length }];
  if (unreadItems.length) tabs.push({ key: 'unread', label: t('အသစ်'), n: unreadItems.length });
  if (typeKeys.length > 1) {
    typeKeys.forEach((ty) => tabs.push({
      key: `type:${ty}`,
      label: typeLabel(ty),
      n: items.filter((n) => (n.type || 'system') === ty).length,
    }));
  }
  // ရွေးထားသည့် filter ပျောက်သွားလျှင် (ဥပမာ "အသစ်" အားလုံး ဖတ်ပြီး ဖြစ်သွားချိန်) "အားလုံး" သို့ ပြန်ကျ
  const active = tabs.some((x) => x.key === filter) ? filter : 'all';
  const shown = active === 'all' ? items
    : active === 'unread' ? unreadItems
      : items.filter((n) => (n.type || 'system') === active.slice(5));

  return (
    <div ref={wrapRef} style={{ position: 'relative', display: 'inline-flex' }}>
      <button type="button" className="cust-bell" aria-label={unread ? `${t('အသိပေးချက်')} ${unread} ${t('ခု')}` : t('အသိပေးချက်')} aria-expanded={open}
        onClick={() => setOpen((o) => !o)}>
        <IconBell />
        {unread > 0 && <span className="cust-bell-badge">{unread > 9 ? '9+' : unread}</span>}
      </button>

      {createPortal(
        <div ref={panelRef} className={`cust-bell-panel ${open ? 'show' : ''}`}>
          <div className="cust-bell-head">
            <div className="cust-bell-head-row">
              <div className="row" style={{ gap: 8 }}>
                <IconBell />
                <span className="bold">{t('အသိပေးချက်များ')}</span>
              </div>
              <div className="row" style={{ gap: 6 }}>
                {unread > 0 && <span className="badge" style={{ background: 'var(--danger)', color: '#fff' }}>{t('အသစ်')} {unread}</span>}
                <button type="button" className="icon-btn" style={{ width: 26, height: 26 }} aria-label={t('ပိတ်မည်')} onClick={closeDrawer}><IconX /></button>
              </div>
            </div>
            {/* Tab strip — admin ခေါင်းလောင်းနှင့် တူညီသော NotiTabs component (ပုံစံ/အပြုအမူ တစ်နေရာတည်း) */}
            <NotiTabs tabs={tabs} active={active} onPick={setFilter} label={t('အသိပေးချက် အမျိုးအစား')} />
          </div>
          <div className="cust-bell-body">
            {!items.length && (
              <div className="text-sm muted" style={{ padding: '14px 12px', lineHeight: 1.7 }}>
                🔔 {t('အကြောင်းကြားချက် မရှိသေးပါ')}<br />
                <span className="text-xs">{t('စာရင်းစာမျက်နှာတွင် filter ရွေးပြီး “ရှာဖွေမှု သိမ်းမည်” နှိပ်ထားလျှင် — ကိုက်ညီသော စာရင်းအသစ် ပေါ်တိုင်း ဤနေရာတွင် ပေါ်လာမည်')}</span>
              </div>
            )}
            {shown.slice(0, 8).map((n) => {
              const pl = n.payload || {};
              // 🏠 saved-search match (စာရင်း) · 📢 admin ကြေညာချက် (broadcast) · 📢 system
              const isMatch = !!pl.property_id;
              // နှိပ်လျှင် ရောက်မည့်နေရာ — စာရင်း (property_id) သို့မဟုတ် ကြေညာချက်၏ လင့်
              // (လင့် မပါလျှင် နှိပ်၍ မရ — ဖတ်ရုံသာ ပြသည်; ဗလာ /properties/ သို့ ရောက်ခြင်း ရှောင်)
              const target = isMatch ? `/properties/${pl.property_id}` : String(pl.link || '');
              const canOpen = !!target;
              const openProp = () => {
                markOneRead(n.id); // ဖတ်လိုက်ကြောင်း မှတ် (unread badge လျော့ရန်)
                closeDrawer();
                if (!canOpen) return;
                // အတွင်းလမ်းကြောင်း → SPA အတွင်း · ပြင်ပ http(s) → tab အသစ်
                if (target.startsWith('/')) navigate(target);
                else window.open(target, '_blank', 'noopener,noreferrer');
              };
              return (
                <div key={n.id} role={canOpen || !n.read_at ? 'button' : undefined} tabIndex={canOpen ? 0 : undefined} className="cust-bell-item" onClick={openProp}
                  onKeyDown={(e) => { if (e.target !== e.currentTarget) return; if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openProp(); } }}
                  style={{ opacity: n.read_at ? 0.75 : 1, cursor: canOpen ? 'pointer' : 'default' }}>
                  <div className="row-between" style={{ gap: 8 }}>
                    <div className="col" style={{ gap: 1, minWidth: 0 }}>
                      <div className="bold text-sm" style={{ lineHeight: 1.4 }}>{isMatch ? '🏠' : '📢'} {pl.title || (isMatch ? t('စာရင်းအသစ်') : t('အသိပေးချက်'))}</div>
                      {isMatch ? (
                        <div className="text-xs muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {pl.search_name ? `🔔 ${pl.search_name}` : t('သိမ်းထားသော ရှာဖွေမှုနှင့် ကိုက်ညီ')}
                        </div>
                      ) : (pl.body ? (
                        // ကြေညာချက်၏ စာသား — အနှစ်ချုပ် မြင်ရန် ၂ တန်းအထိ (ကျန်လျှင် … ဖြတ်)
                        <div className="text-xs muted" style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', lineHeight: 1.5 }}>
                          {pl.body}
                        </div>
                      ) : null)}
                    </div>
                    {!n.read_at && <span className="badge" style={{ background: 'var(--danger)', color: '#fff' }}>{t('အသစ်')}</span>}
                  </div>
                  {canOpen && <div className="text-xs" style={{ color: 'var(--brand-readable)', marginTop: 4 }}>{isMatch ? t('စာရင်းကြည့်ရန်') : t('ကြည့်ရန်')} →</div>}
                </div>
              );
            })}
            {items.length > 0 && unread > 0 && (
              <div style={{ padding: '8px 12px', borderTop: '1px solid var(--border)' }}>
                <button type="button" className="btn-link text-xs" onClick={markRead}>{t('အားလုံး ဖတ်ပြီး အမှတ်အသား')}</button>
              </div>
            )}
          </div>
          <div style={{ padding: '8px 12px', borderTop: '1px solid var(--border)' }}>
            <Link to="/account" className="text-xs" style={{ color: 'var(--text-2)' }} onClick={closeDrawer}>
              👤 {user.full_name || user.username} — {t('ကျွန်ုပ်၏ အကောင့်')}
            </Link>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
