// ❤️ စိတ်ကြိုက်စာရင်း (Favorites) — login မလို၊ browser localStorage တွင် သိမ်းသည်
// Website မှာ ဝယ်သူက "သိမ်းထားမည်" နှိပ်ထားသော အိမ်ခြံမြေများ စုထားနိုင်သည်
import { useCallback, useEffect, useState } from 'react';

const KEY = 'umtk_favorites';

function read() {
  try {
    const arr = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(arr) ? arr.map((x) => String(x)) : [];
  } catch { return []; }
}

export function useFavorites() {
  const [ids, setIds] = useState(() => read());

  useEffect(() => {
    try { localStorage.setItem(KEY, JSON.stringify(ids)); } catch { /* ignore */ }
  }, [ids]);

  const has = useCallback((id) => ids.includes(String(id)), [ids]);
  const toggle = useCallback((id) => {
    const s = String(id);
    setIds((cur) => (cur.includes(s) ? cur.filter((x) => x !== s) : [...cur, s]));
  }, []);
  const clear = useCallback(() => setIds([]), []);

  return { ids, has, toggle, clear };
}
