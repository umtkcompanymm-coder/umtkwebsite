import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  // Session သည် httpOnly cookie (re_session) ပေါ်တွင် တည်သည် — JS မှ ဖတ်၍မရသောကြောင့်
  // app စတင်တိုင်း /api/auth/me ဖြင့် cookie session ကို စစ်သည် (session မရှိလျှင် server က 200 { user: null } ပြန်)
  useEffect(() => {
    const load = async () => {
      try {
        const res = await api.get('/api/auth/me');
        setUser(res.user);
      } catch {
        setUser(null); // cookie မရှိ/သက်တမ်းကုန် — login ပြရန်
      }
      setLoading(false);
    };
    load();
    const onReauth = () => setUser(null);
    window.addEventListener('reauth', onReauth);
    return () => window.removeEventListener('reauth', onReauth);
  }, []);

  // 🔁 callback အားလုံးကို useCallback ဖြင့် တည်ငြိမ်ထားသည် (2026-11-20 · runtime coupling fix) —
  // မဟုတ်လျှင် render တိုင်း function အသစ် ⇒ provider value အသစ် ⇒ consumer ၃၃ ခု (useAuth) ပြန် render ဖြစ်သည်။
  // ဤ function များသည် setter (stable) နှင့် api module ကိုသာ မှီသဖြင့် deps အလွတ် ဖြစ်သည်။
  const login = useCallback(async (username, password) => {
    const res = await api.post('/api/auth/login', { username, password });
    // 🔐 စကားဝှက် အစ/အဆုံးတွင် space ပါနေသဖြင့် padding ဖယ်သည့် ဗားရှင်း ဖြင့် ဝင်ခွင့် ရခဲ့လျှင်
    // (server က အောင်မြင်စေသည်) — ဝင်ပြီးချိန်တွင် သတိပေးချက် ပြရန် flag သိမ်းသည်
    if (res.password_padded) {
      try { sessionStorage.setItem('pw_padded_notice', '1'); } catch { /* private mode */ }
    }
    if (res.otp_required) {
      // 🔑 ကျန် ကြိုးစားခွင့် (3/3) ကို Login screen က ကြိုတင် ပြနိုင်ရန် server တန်ဖိုးများ ပါ ပို့
      return {
        otp_required: true, username: res.username, method: res.method || 'email',
        alt_methods: res.alt_methods || [], dev_code: res.dev_code || '',
        otp_attempts_left: res.otp_attempts_left, otp_max_attempts: res.otp_max_attempts,
        password_padded: !!res.password_padded,
      };
    }
    setUser(res.user);
    return res.user;
  }, []);

  // OTP/2FA — email code အတည်ပြုပြီး session cookie ရယူ (remember=true — ကိရိယာ 30 ရက် မှတ်မည်)
  // method — Login screen တွင် ရွေးထားသော channel ('email' | 'sms' | 'telegram' | 'authenticator')
  // (Authenticator သို့ switch လုပ်ထားလျှင် server က TOTP ဖြင့် စစ်နိုင်ရန်)
  const completeOtp = useCallback(async (username, code, remember = true, method = '') => {
    const res = await api.post('/api/auth/verify-otp', { username, code, remember, ...(method ? { method } : {}) });
    setUser(res.user);
    return res.user;
  }, []);

  // Logout — httpOnly cookie ကို client JS မှ မဖျက်နိုင်သောကြောင့် server ကိုခိုင်းသည်
  const logout = useCallback(async () => {
    try { await api.post('/api/auth/logout'); } catch { /* session မရှိလျှင် ဒုက္ခမရှိ */ }
    setUser(null);
  }, []);

  // ပရိုဖိုင် ပြောင်းပြီးနောက် user အချက်အလက် အသစ်ပြန်ယူ
  const refreshUser = useCallback(async () => {
    try {
      const res = await api.get('/api/auth/me');
      setUser(res.user);
      return res.user;
    } catch { return null; }
  }, []);

  const value = useMemo(
    () => ({ user, loading, login, completeOtp, logout, refreshUser }),
    [user, loading, login, completeOtp, logout, refreshUser],
  );

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
