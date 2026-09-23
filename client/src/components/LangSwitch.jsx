// ============================================================
//  🌐 LangSwitch — ဘာသာစကား ရွေးရန် dropdown
//
//  အရင်: ဘာသာစကား ၃ မျိုးကို button ၃ ခု (segmented bar) အဖြစ် အမြဲ ပြခဲ့သည် —
//        topbar/footer တွင် နေရာ ယူပြီး "ဘယ်တစ်ခု ရွေးထားသည်" ဆိုတာကို မျက်စိဖြင့် ရှာရသည်။
//  ယခု: **ရွေးထားသည့် ဘာသာစကား တစ်ခုသာ** ပြ → click လုပ်မှ စာရင်း ပွင့်သည်။
//
//  ⚠️ SSR parity — ဤ component ၏ ပထမဆုံး render သည် **ပိတ်ထား (open=false)** ဖြစ်ရမည်
//     (home shell ကို server က ကြို render လုပ်သည် — `server/src/home-shell-parts.js` ထဲက
//      markup နှင့် တူရမည် · `client/src/lib/homeShellParity.test.js` က စစ်သည်)။
//     ထို့ကြောင့် idle state တွင် localStorage ဖတ်ခြင်း/ပြင်ခြင်း မလုပ်ပါ။
//
//  ♿ a11y — button သည် `aria-haspopup="listbox"` + `aria-expanded`၊ စာရင်းသည်
//     `role="listbox"`/`role="option"` + `aria-selected`။ Escape နှင့် အပြင်ဘက် click က ပိတ်သည်။
// ============================================================
import { useCallback, useEffect, useRef, useState } from 'react';
import { LANGS, useLang } from '../context/LangContext.jsx';
import { IconGlobe } from './Icons.jsx';

/**
 * @param {object} props
 * @param {string} [props.className]  — နေရာအလိုက် style (topbar/footer/menu)
 * @param {boolean} [props.withIcon]  — 🌐 icon ပြမလား (အရင် prerender shell မလိုသည့် နေရာများအတွက်)
 * @param {boolean} [props.menuUp]    — စာရင်းကို အပေါ်ဘက်သို့ ဖွင့်မလား (အောက်ခြေ footer အတွက်)
 */
export default function LangSwitch({ className = '', withIcon = false, menuUp = false }) {
  const { lang, setLang, t } = useLang();
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  const btnRef = useRef(null);
  const current = LANGS.find((l) => l.code === lang) || LANGS[0];

  const close = useCallback((focusButton = false) => {
    setOpen(false);
    if (focusButton) btnRef.current?.focus();
  }, []);

  // ပိတ်ရန် — အပြင်ဘက် click (mousedown) · Escape
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') close(true);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, close]);

  const pick = (code) => {
    setLang(code);
    close(true);
  };

  return (
    <div className={`lang-switch ${className}`.trim()} ref={rootRef}>
      <button
        type="button"
        ref={btnRef}
        className="lang-switch-btn"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={t('ဘာသာစကား')}
        title={t('ဘာသာစကား')}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setOpen(true); }
        }}
      >
        {withIcon && <IconGlobe aria-hidden="true" />}
        {current.label}
        <span className="lang-switch-caret" aria-hidden="true">▾</span>
      </button>

      {open && (
        <div className={`lang-switch-menu ${menuUp ? 'up' : ''}`.trim()} role="listbox" aria-label={t('ဘာသာစကား')}>
          {LANGS.map((l) => (
            <button
              key={l.code}
              type="button"
              role="option"
              aria-selected={l.code === lang}
              className={`lang-switch-item ${l.code === lang ? 'on' : ''}`.trim()}
              onClick={() => pick(l.code)}
            >
              {l.label}
              <span className="lang-switch-tick" aria-hidden="true">{l.code === lang ? '✓' : ''}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
