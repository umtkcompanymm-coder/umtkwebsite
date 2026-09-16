import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useLang } from '../context/LangContext.jsx';
import { IconBell, IconX } from './Icons.jsx';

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
  const wrapRef = useRef(null);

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

  // Panel ပြင်ပ နှိပ်လျှင် ပိတ်
  useEffect(() => {
    if (!open) return;
    const close = (e) => { if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  if (!user) return null; // အကောင့်ဝင်ထားမှသာ ခေါင်းလောင်း ပေါ်သည်

  const markRead = async () => {
    try { await api.post('/api/saved-searches/notifications/read', {}); load(); } catch { /* silent */ }
  };
  const closeDrawer = () => setOpen(false);

  return (
    <div ref={wrapRef} style={{ position: 'relative', display: 'inline-flex' }}>
      <button type="button" className="cust-bell" aria-label={unread ? `${t('အသိပေးချက်')} ${unread} ${t('ခု')}` : t('အသိပေးချက်')} aria-expanded={open}
        onClick={() => setOpen((o) => !o)}>
        <IconBell />
        {unread > 0 && <span className="cust-bell-badge">{unread > 9 ? '9+' : unread}</span>}
      </button>

      {createPortal(
        <div className={`cust-bell-panel ${open ? 'show' : ''}`}>
          <div className="cust-bell-head">
            <div className="row" style={{ gap: 8 }}>
              <IconBell />
              <span className="bold">{t('အသိပေးချက်များ')}</span>
            </div>
            <div className="row" style={{ gap: 6 }}>
              {unread > 0 && <span className="badge" style={{ background: 'var(--danger)', color: '#fff' }}>{t('အသစ်')} {unread}</span>}
              <button type="button" className="icon-btn" style={{ width: 26, height: 26 }} aria-label={t('ပိတ်မည်')} onClick={closeDrawer}><IconX /></button>
            </div>
          </div>
          <div className="cust-bell-body">
            {!items.length && (
              <div className="text-sm muted" style={{ padding: '14px 12px', lineHeight: 1.7 }}>
                🔔 {t('အကြောင်းကြားချက် မရှိသေးပါ')}<br />
                <span className="text-xs">{t('စာရင်းစာမျက်နှာတွင် filter ရွေးပြီး “ရှာဖွေမှု သိမ်းမည်” နှိပ်ထားလျှင် — ကိုက်ညီသော စာရင်းအသစ် ပေါ်တိုင်း ဤနေရာတွင် ပေါ်လာမည်')}</span>
              </div>
            )}
            {items.slice(0, 8).map((n) => {
              const pl = n.payload || {};
              const openProp = () => { closeDrawer(); navigate(`/properties/${pl.property_id || ''}`); };
              return (
                <div key={n.id} role="button" tabIndex={0} className="cust-bell-item" onClick={openProp}
                  onKeyDown={(e) => { if (e.target !== e.currentTarget) return; if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openProp(); } }}
                  style={{ opacity: n.read_at ? 0.75 : 1 }}>
                  <div className="row-between" style={{ gap: 8 }}>
                    <div className="col" style={{ gap: 1, minWidth: 0 }}>
                      <div className="bold text-sm" style={{ lineHeight: 1.4 }}>🏠 {pl.title || t('စာရင်းအသစ်')}</div>
                      <div className="text-xs muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {pl.search_name ? `🔔 ${pl.search_name}` : t('သိမ်းထားသော ရှာဖွေမှုနှင့် ကိုက်ညီ')}
                      </div>
                    </div>
                    {!n.read_at && <span className="badge" style={{ background: 'var(--danger)', color: '#fff' }}>{t('အသစ်')}</span>}
                  </div>
                  <div className="text-xs" style={{ color: 'var(--brand-readable)', marginTop: 4 }}>{t('စာရင်းကြည့်ရန်')} →</div>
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
