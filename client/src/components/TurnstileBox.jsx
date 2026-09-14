// ============================================================
// 🔐 M-11 — Cloudflare Turnstile widget (public register forms)
// ============================================================
// Login.jsx (agent register) · AccountPage.jsx (customer register)
// များတွင် အသုံးပြုသည်။ Server ၏ GET /api/auth/captcha-config မှ
// { enabled, siteKey } ကို ဖတ်ပြီး — ပိတ်ထားလျှင် ဘာမှ မပြ (backward
// compatible — TURNSTILE keys မချိတ်ရသေးသော deploy များ ယခင်အတိုင်း)။
//
// Widget mode — 'invisible' (managed-lite): လူဖြစ်ကြောင်း သံသယ နည်းသည့်အခါ
// checkbox ပင် မပေါ်ဘဲ အလိုအလျောက် ဖြတ်သည် · သံသယ ရှိလျှင် Cloudflare က
// ကိုယ့်ဘာသာ checkbox ပြသည်။ token ရှိ/မရှိကို hidden input တစ်ခုတည်းဖြင့်
// စစ်သည် (uncontrolled form submit လုပ်ဆောင်ချက်များ မပျက်စေရန်)။
//
// Cloudflare test keys (server/.env.example တွင်လည်း ရှင်းထားသည်):
//   site 1x00000000000000000000AA — အမြဲ pass · 2x00000000000000000000AB — အမြဲ block
// ============================================================
import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { useLang } from '../context/LangContext.jsx';

// script tag တစ်ခုတည်း render လုပ်ရန် (form နှစ်ခုစလုံး တစ်ပြိုင်နက် ဖွင့်ထားလျှင်)
let scriptPromise = null;
function loadTurnstile() {
  if (window.turnstile) return Promise.resolve();
  if (scriptPromise) return scriptPromise;
  scriptPromise = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    s.async = true;
    s.defer = true;
    s.onload = resolve;
    s.onerror = () => { scriptPromise = null; reject(new Error('Turnstile script failed to load')); };
    document.head.appendChild(s);
  });
  return scriptPromise;
}

export default function TurnstileBox({ onToken }) {
  const { t } = useLang();
  const [cfg, setCfg] = useState(null); // { enabled, siteKey } — null = စစ်နေသေး
  const [state, setState] = useState('loading'); // loading | ready | error | blocked
  const holder = useRef(null); // widget ထည့်သွင်းမည့် div
  const widgetId = useRef(null);
  const inputRef = useRef(null);

  // config တစ်ကြိမ် ဖတ်သည် (gate ပိတ်ထားလျှင် component တစ်ခုလုံး null ပြန်သည်)
  useEffect(() => {
    let cancelled = false;
    api.get('/api/auth/captcha-config')
      .then((r) => { if (!cancelled) setCfg(r || { enabled: false, siteKey: '' }); })
      .catch(() => { if (!cancelled) setCfg({ enabled: false, siteKey: '' }); });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!cfg?.enabled || !cfg.siteKey) return undefined;
    let cancelled = false;
    setState('loading');
    loadTurnstile()
      .then(() => {
        if (cancelled || !holder.current) return;
        widgetId.current = window.turnstile.render(holder.current, {
          sitekey: cfg.siteKey,
          // invisible-style UX — လူဖြစ်ကြောင်း သံသယ နည်းပါက UI မပြ အလိုအလျောက် ဖြတ်သည်
          appearance: 'interaction-only',
          callback: (token) => {
            setState('ready');
            if (inputRef.current) inputRef.current.value = token;
            onToken?.(token);
          },
          'expired-callback': () => {
            setState('ready'); // widget ပြန် run နိုင် — token ကား ကုန်ပြီ
            if (inputRef.current) inputRef.current.value = '';
            onToken?.('');
          },
          'error-callback': () => {
            // network/adblock fail — server က fail-closed ဖြစ်၍ ပြန်စမ်းခိုင်းသည်
            setState('error');
            if (inputRef.current) inputRef.current.value = '';
            onToken?.('');
          },
        });
      })
      .catch(() => { if (!cancelled) setState('error'); });
    return () => {
      cancelled = true;
      try { if (widgetId.current) window.turnstile.remove(widgetId.current); } catch { /* already gone */ }
      widgetId.current = null;
    };
  }, [cfg?.enabled, cfg?.siteKey, onToken]);

  // 🔓 gate ပိတ်ထားလျှင် (TURNSTILE keys မချိတ်ရသေး) — ဘာမှ မပြ၊ submit လုံးဝ မတား
  if (!cfg) return <div className="ts-loading muted text-sm" style={{ minHeight: 24 }}>…</div>;
  if (!cfg.enabled) return null;

  return (
    <div className="turnstile-box" style={{ margin: '10px 0' }}>
      {/* server က form body ထဲ 'cf-turnstile-response' အမည်ဖြင့် ဖတ်သည် — hidden input
          တစ်ခုတည်းဖြင့် uncontrolled submit လုပ်သော form နှစ်ခုစလုံး အလုပ်လုပ်စေသည် */}
      <input ref={inputRef} type="hidden" name="cf-turnstile-response" />
      {state === 'error' && (
        <div className="ts-error text-sm" style={{ color: 'var(--danger-readable, #ef4444)', marginBottom: 6 }}>
          ⚠️ {t('လူဖြစ်ကြောင်း အတည်ပြုမှု ချိတ်ဆက်မှု ပြဿနာ — စာမျက်နှာကို ပြန်ဖွင့်ပါ')}
        </div>
      )}
      {state === 'blocked' && (
        <div className="ts-error text-sm" style={{ color: 'var(--danger-readable, #ef4444)', marginBottom: 6 }}>
          ⚠️ {t('လူဖြစ်ကြောင်း အတည်ပြုမှု မအောင်မြင်ပါ — ထပ်စမ်းပါ')}
        </div>
      )}
      <div ref={holder} />
    </div>
  );
}
