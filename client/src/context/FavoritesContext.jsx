// ❤️ စိတ်ကြိုက်စာရင်း (Favorites) — Track C1
// · Login မဝင်ရသေးလျှင် — browser localStorage (umtk_favorites) တွင် သိမ်းသည် (ယခင် အပြုအမူ)
// · Customer/Agent/Staff login ဝင်ထားလျှင် — server (customer_favorites) တွင် သိမ်းသည် —
//   device အားလုံးတွင် အတူတူ ပေါ်သည် · login ဝင်လိုက်ချိန်တွင် localStorage စာရင်းကို
//   server နှင့် အလိုအလျောက် ပေါင်းသည် (merge) · logout ဖြစ်လျှင် localStorage သို့ ပြန်ထည့်သည်
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from './AuthContext.jsx';
import { api } from '../api.js';

const KEY = 'umtk_favorites';
const FavoritesContext = createContext(null);

function readLocal() {
  try {
    const arr = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(arr) ? arr.map((x) => String(x)) : [];
  } catch { return []; }
}

// Provider မရှိဘဲ useFavorites() သုံးသော နေရာ (tests / standalone) — localStorage mode သက်သက်
// ⚠️ R12 (2026-12-01) — `enabled` ကို ထည့်သည်: `useFavorites()` က ဤ hook ကို **အမြဲ** ခေါ်ရ
// (React Hook ကို condition ဖြင့် မ ခေါ်ရ စည်းမျဉ်း — `react-hooks/rules-of-hooks`)။
// Provider ရှိလျှင် (enabled=false) localStorage ဖတ်/ရေး မ လုပ်ဘဲ ဗလာ state သာ ထားသည် ⇒
// PropCard ကဲ့သို့ component များစွာ ရှိသည့်နေရာတွင် အလုပ် မပို။
function useLocalFavorites(enabled = true) {
  const [ids, setIds] = useState(() => (enabled ? readLocal() : []));

  useEffect(() => {
    if (!enabled) return;
    try { localStorage.setItem(KEY, JSON.stringify(ids)); } catch { /* ignore */ }
  }, [ids, enabled]);

  const has = useCallback((id) => ids.includes(String(id)), [ids]);
  const toggle = useCallback((id) => {
    const s = String(id);
    setIds((cur) => (cur.includes(s) ? cur.filter((x) => x !== s) : [...cur, s]));
  }, []);
  const clear = useCallback(() => setIds([]), []);

  return { ids, has, toggle, clear, synced: true };
}

export function FavoritesProvider({ children }) {
  const { user } = useAuth();
  const userId = user?.id || null;
  const [ids, setIds] = useState(() => (userId ? [] : readLocal()));
  const [synced, setSynced] = useState(!userId);
  const userIdRef = useRef(userId);
  userIdRef.current = userId;

  // login/logout ပြောင်းလျှင် — server စာရင်း ဖတ် (login ဆိုလျှင် localStorage ကို merge လုပ်ပြီး)
  useEffect(() => {
    if (!userId) {
      setIds(readLocal());
      setSynced(true);
      return;
    }
    let cancelled = false;
    setSynced(false);
    (async () => {
      try {
        const local = readLocal().map(Number).filter((n) => Number.isInteger(n) && n > 0);
        // ပေါင်းစရာ (anonymous ဘဝက localStorage စာရင်း) မရှိလျှင် merge ကို မ ခေါ်ပါ —
        // admin/staff အကောင့်တွင် ထို endpoint က 401 ပြန်သဖြင့် Chrome က console error
        // အဖြစ် မှတ်တမ်းတင်ပြီး Lighthouse best-practices (errors-in-console) ကျသည် (/app · 2026-12-08)။
        // ဤအခြေအနေတွင် ဖတ်ရန်သာ လိုသဖြင့် GET ကို သုံးသည်။
        const res = local.length
          ? await api.post('/api/favorites/merge', { ids: local })
          : await api.get('/api/favorites');
        if (cancelled) return;
        setIds(res.ids.map(String));
        // merge အောင်ပြီးလျှင် localStorage မလို — server က source of truth
        try { localStorage.removeItem(KEY); } catch { /* ignore */ }
      } catch {
        if (!cancelled) setIds([]);
      } finally {
        if (!cancelled) setSynced(true);
      }
    })();
    return () => { cancelled = true; };
  }, [userId]);

  // logout (userId null) — လက်ရှိ ids ကို localStorage ထဲ ပြန်သိမ်း (ဆုံးရှုံးမသွားရ)
  useEffect(() => {
    if (userId) return;
    try { localStorage.setItem(KEY, JSON.stringify(ids)); } catch { /* ignore */ }
  }, [ids, userId]);

  const has = useCallback((id) => ids.includes(String(id)), [ids]);

  const toggle = useCallback((id) => {
    const s = String(id);
    setIds((cur) => {
      const next = cur.includes(s) ? cur.filter((x) => x !== s) : [...cur, s];
      // server mode — optimistic + fire-and-forget (လွဲခဲ့လျှင် reload မှာ ပြန်ညီ)
      if (userIdRef.current) {
        if (next.includes(s)) {
          api.post('/api/favorites', { property_id: s }).catch(() => {});
        } else {
          api.del(`/api/favorites/${encodeURIComponent(s)}`).catch(() => {});
        }
      }
      return next;
    });
  }, []);

  const clear = useCallback(() => {
    setIds([]);
    if (userIdRef.current) api.del('/api/favorites').catch(() => {});
  }, []);

  // 🔁 value memoize (2026-11-20) — toggle/clear/has က useCallback ဖြစ်ပြီးသား၊ ids/synced ပြောင်းမှ အသစ်ဖြစ်သည်
  const value = useMemo(() => ({ ids, has, toggle, clear, synced }), [ids, has, toggle, clear, synced]);

  return (
    <FavoritesContext.Provider value={value}>
      {children}
    </FavoritesContext.Provider>
  );
}

export function useFavorites() {
  const ctx = useContext(FavoritesContext);
  // hook ကို အမြဲ ခေါ်သည် (order မပြောင်းရ) — provider ရှိလျှင် local က အလုပ် မ လုပ်
  const local = useLocalFavorites(!ctx);
  return ctx || local;
}