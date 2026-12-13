// 🖌️ Theme (အရောင် · ဖောင့်) tab
import { useState } from 'react';
import { SettingsGate } from './SettingsGate.jsx';
import { useAuth } from '../../../context/AuthContext.jsx';
import { can } from '../../../lib/permissions.js';
import { PRESET_THEMES, DEFAULT_THEME, isHex, applyThemeVars } from '../../../lib/theme.js';
import { useSettings } from '../../../context/SettingsContext.jsx';
import SearchableSelect from '../../../components/SearchableSelect.jsx';
import { useLang } from '../../../context/LangContext.jsx';
import { isFullSettings } from './settingsShared.js';
import { useBrandForm } from './useBrandForm.js';

export function ThemeTab() {
  const { t } = useLang();
  const h = useBrandForm();
  const { settings, form, set, save, applyPreset, applyFont } = h;
  const { user } = useAuth();
  const perms = user?.permissions || [];
  const { personalTheme, setPersonalTheme } = useSettings();
  const canSystem = can(perms, 'settings.manage') || user?.role === 'admin';
  // ကိုယ်ပိုင် Theme editor ကို ပုံမှန် ချုံ့ထားသည် — User ကိုယ်တိုင် ချိန်ချင်မှ ဖွင့်ပြသည် (ဤ tab ရိုးရှင်းစေရန်)
  const [showMy, setShowMy] = useState(false);
  if (!isFullSettings(settings)) return <SettingsGate />;

  // ကိုယ်ပိုင် Theme — localStorage မှ ရှိလျှင် ထို၊ မရှိလျှင် စနစ်ဆက်တင်ကို ပြသည်
  const myPrimary = personalTheme?.primary || settings.primary_color || '#107c2a';
  const myAccent = personalTheme?.accent || settings.accent_color || '#ef4444';
  const mySecondary = personalTheme?.secondary || settings.secondary_color || '#0077b6';

  // ကိုယ်ပိုင် Theme ချိန် — ချက်ချင်း သက်ရောက် + localStorage တွင် သိမ်း (password မလို)
  const applyMyTheme = (primary, accent, secondary) => {
    const sec = secondary || mySecondary;
    setPersonalTheme({ primary, accent, secondary: sec });
    applyThemeVars(document.documentElement, primary, accent, sec);
  };
  const resetMyTheme = () => {
    setPersonalTheme(null);
    applyThemeVars(document.documentElement, settings.primary_color, settings.accent_color, settings.secondary_color);
  };

  return (
    <div className="col" style={{ gap: 16 }}>
      <div className="card card-pad">
        <div className="card-title"><span className="s-icon">🎨</span> {t('ကျွန်ုပ်၏ ကိုယ်ပိုင် Theme')}
          <span className="text-xs muted" style={{ fontWeight: 400, marginLeft: 8 }}>
            {t('— ဤအသုံးပြုသူအတွက်သာ (အခြားသူများကို မထိပါ)')}</span>
        </div>

        {!showMy ? (
          <>
            <div className="row" style={{ gap: 10, flexWrap: 'wrap', alignItems: 'center', marginTop: 4 }}>
              <span className="badge" style={personalTheme
                ? { background: 'rgba(22,163,74,.12)', color: '#16a34a' }
                : { background: 'var(--bg-2)', color: 'var(--text-2)' }}>
                {personalTheme ? t('🟢 ကိုယ်ပိုင် Theme ဖွင့်ထားသည်') : t('⚪ စနစ် (Admin) Theme အတိုင်း လိုက်နေသည်')}
              </span>
              {personalTheme && (
                <span title={`${myPrimary} / ${mySecondary} / ${myAccent}`} style={{ display: 'inline-flex', borderRadius: 999, overflow: 'hidden', border: '1px solid var(--border)' }}>
                  <span style={{ width: 16, height: 16, background: myPrimary, display: 'inline-block' }} />
                  <span style={{ width: 16, height: 16, background: mySecondary, display: 'inline-block' }} />
                  <span style={{ width: 16, height: 16, background: myAccent, display: 'inline-block' }} />
                </span>
              )}
            </div>
            <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
              <button className="btn btn-primary btn-sm" onClick={() => setShowMy(true)}>{t('🎨 ကိုယ်ပိုင် Theme ချိန်မည်')}</button>
              {personalTheme && (
                <button className="btn btn-outline btn-sm" onClick={resetMyTheme}>{t('🔄 စနစ် Theme ပြန်သုံးမည်')}</button>
              )}
            </div>
            <div className="hint" style={{ marginTop: 10 }}>{t('ကိုယ်ပိုင် Theme ချိန်လိုမှ ခလုတ်နှိပ်ပြီး ချိန်ပါ — မချိန်ထားပါက စနစ် (Admin) Theme အတိုင်း လိုက်နေမည်')}</div>
          </>
        ) : (
          <>
            <div className="hint" style={{ marginBottom: 10 }}>
              {t('သင့်ကိုယ်ပိုင် Theme အရောင်ကို ချိန်နိုင်သည် — ချိန်တာနဲ့ ချက်ချင်း သက်ရောက်ပြီး သင့်အကောင့်တွင် သိမ်းသည်။')}
              {personalTheme ? t(' 🟢 ကိုယ်ပိုင် Theme ဖွင့်ထားသည်') : t(' ⚪ စနစ် (Admin) Theme အတိုင်း လိုက်နေသည်')}
            </div>
            <div className="field">
              <label>{t('အဆင်သင့် Theme အရောင်များ (တစ်ချက်နှိပ်ရုံဖြင့် ချက်ချင်း ပြောင်းမည်)')}</label>
              <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginTop: 6 }}>
                {PRESET_THEMES.map((th) => (
                  <button key={th.name} className="pill" style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}
                    onClick={() => applyMyTheme(th.primary, th.accent, th.secondary)} title={`${th.name} — ${th.primary} / ${th.secondary || '#0077b6'} / ${th.accent}`}>
                    <span style={{ display: 'inline-flex', borderRadius: 999, overflow: 'hidden', border: '1px solid var(--border)' }}>
                      <span style={{ width: 12, height: 12, background: th.primary, display: 'inline-block' }} />
                      <span style={{ width: 12, height: 12, background: th.secondary || '#0077b6', display: 'inline-block' }} />
                      <span style={{ width: 12, height: 12, background: th.accent, display: 'inline-block' }} />
                    </span>
                    {t(th.name)}
                  </button>
                ))}
                <button className="pill" style={{ display: 'inline-flex', alignItems: 'center', gap: 7, border: '1px dashed var(--border-2)', color: 'var(--text-2)' }}
                  onClick={resetMyTheme} title={t("စနစ် (Admin) Theme အတိုင်း ပြန်လိုက်မည်")}>{t('🔄 စနစ် Theme ပြန်သုံးမည်')}</button>
              </div>
            </div>
            <div className="grid grid-2" style={{ marginTop: 10 }}>
              <div className="field">
                <label>{t('အဓိကအရောင် (My)')}</label>
                <div className="row" style={{ gap: 8 }}>
                  <input type="color" value={isHex(myPrimary) ? myPrimary : '#107c2a'}
                    onChange={(e) => applyMyTheme(e.target.value, myAccent, mySecondary)} style={{ width: 48, height: 36, border: '1px solid var(--border)', borderRadius: 8, cursor: 'pointer' }} aria-label={t('အဓိကအရောင် (My)')} />
                  <input className="input" value={myPrimary} onChange={(e) => applyMyTheme(e.target.value, myAccent, mySecondary)} placeholder="#14532d" />
                </div>
              </div>
              <div className="field">
                <label>{t('အထူးအရောင် (Accent — My)')}</label>
                <div className="row" style={{ gap: 8 }}>
                  <input type="color" value={isHex(myAccent) ? myAccent : '#ef4444'}
                    onChange={(e) => applyMyTheme(myPrimary, e.target.value, mySecondary)} style={{ width: 48, height: 36, border: '1px solid var(--border)', borderRadius: 8, cursor: 'pointer' }} aria-label={t('အထူးအရောင် (Accent — My)')} />
                  <input className="input" value={myAccent} onChange={(e) => applyMyTheme(myPrimary, e.target.value, mySecondary)} placeholder="#0ea5e9" />
                </div>
              </div>
            </div>
            <div className="grid grid-2" style={{ marginTop: 10 }}>
              <div className="field">
                <label>{t('ဒုတိယအဓိကအရောင် (အပြာ — My)')}</label>
                <div className="row" style={{ gap: 8 }}>
                  <input type="color" value={isHex(mySecondary) ? mySecondary : '#0077b6'}
                    onChange={(e) => applyMyTheme(myPrimary, myAccent, e.target.value)} style={{ width: 48, height: 36, border: '1px solid var(--border)', borderRadius: 8, cursor: 'pointer' }} aria-label={t('ဒုတိယအဓိကအရောင် (အပြာ — My)')} />
                  <input className="input" value={mySecondary} onChange={(e) => applyMyTheme(myPrimary, myAccent, e.target.value)} placeholder="#0077b6" />
                </div>
              </div>
            </div>
            <div className="hint" style={{ marginTop: 8 }}>{t('Dark Mode / Glass Effect ကို အောက်က ကိုယ်ပိုင်ခလုတ် (🌙) ဖြင့်လဲ ပြောင်းနိုင်သည် — ဒါတွေလဲ User အလိုက် သီးခြားသိမ်းသည်')}</div>
            <div className="row" style={{ marginTop: 10 }}>
              <button className="btn btn-ghost btn-sm" onClick={() => setShowMy(false)}>{t('✅ ပြီးပါပြီ')}</button>
            </div>
          </>
        )}
      </div>

      {canSystem && (
        <div className="card card-pad">
          <div className="card-title"><span className="s-icon">🌍</span> {t('စနစ် Theme (အားလုံးအတွက် မူလ)')}
            <span className="text-xs muted" style={{ fontWeight: 400, marginLeft: 8 }}>{t('— Admin သာ')}</span>
          </div>
          <div className="hint" style={{ marginBottom: 10 }}>{t('ဤနေရာတွင် ချိန်သော အရောင်သည် ကိုယ်ပိုင် Theme မချိန်ထားသူအားလုံးအတွက် မူလ ဖြစ်သည်')}</div>
          <div className="field">
            <label>{t('အဆင်သင့် Theme အရောင်များ (စနစ်)')}</label>
            <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginTop: 6 }}>
              {PRESET_THEMES.map((th) => (
                <button key={th.name} className="pill" style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}
                  onClick={() => applyPreset(th)} title={`${th.name} — ${th.primary} / ${th.secondary || '#0077b6'} / ${th.accent}`}>
                  <span style={{ display: 'inline-flex', borderRadius: 999, overflow: 'hidden', border: '1px solid var(--border)' }}>
                    <span style={{ width: 12, height: 12, background: th.primary, display: 'inline-block' }} />
                    <span style={{ width: 12, height: 12, background: th.secondary || '#0077b6', display: 'inline-block' }} />
                    <span style={{ width: 12, height: 12, background: th.accent, display: 'inline-block' }} />
                  </span>
                  {t(th.name)}
                </button>
              ))}
              <button className="pill" style={{ display: 'inline-flex', alignItems: 'center', gap: 7, border: '1px dashed var(--border-2)', color: 'var(--text-2)' }}
                onClick={() => applyPreset({ name: t('မူလ'), primary: DEFAULT_THEME.primary, accent: DEFAULT_THEME.accent, secondary: DEFAULT_THEME.secondary })}
                title={`${t('App ၏ မူလအရောင် (စိမ်း) ပြန်ထားမည်')} — ${DEFAULT_THEME.primary} / ${DEFAULT_THEME.accent}`}>
                <span style={{ display: 'inline-flex', borderRadius: 999, overflow: 'hidden', border: '1px solid var(--border)' }}>
                  <span style={{ width: 12, height: 12, background: DEFAULT_THEME.primary, display: 'inline-block' }} />
                  <span style={{ width: 12, height: 12, background: DEFAULT_THEME.accent, display: 'inline-block' }} />
                </span>
                {t('🔄 မူလအရောင် ပြန်ထားမည်')}
              </button>
            </div>
          </div>
          <div className="grid grid-2" style={{ marginTop: 10 }}>
            <div className="field">
              <label>{t('အဓိကအရောင် (စနစ်)')}</label>
              <div className="row" style={{ gap: 8 }}>
                <input type="color" value={isHex(form.primary_color) ? form.primary_color : '#107c2a'}
                  onChange={(e) => set('primary_color', e.target.value)} style={{ width: 48, height: 36, border: '1px solid var(--border)', borderRadius: 8, cursor: 'pointer' }} aria-label={t('အဓိကအရောင် (စနစ်)')} />
                <input className="input" value={form.primary_color || ''} onChange={(e) => set('primary_color', e.target.value)} placeholder="#007a2d" />
              </div>
            </div>
            <div className="field">
              <label>{t('အထူးအရောင် (Accent — စနစ်)')}</label>
              <div className="row" style={{ gap: 8 }}>
                <input type="color" value={isHex(form.accent_color) ? form.accent_color : '#ef4444'}
                  onChange={(e) => set('accent_color', e.target.value)} style={{ width: 48, height: 36, border: '1px solid var(--border)', borderRadius: 8, cursor: 'pointer' }} aria-label={t('အထူးအရောင် (Accent — စနစ်)')} />
                <input className="input" value={form.accent_color || ''} onChange={(e) => set('accent_color', e.target.value)} placeholder="#0ea5e9" />
              </div>
            </div>
          </div>
          <div className="grid grid-2" style={{ marginTop: 10 }}>
            <div className="field">
              <label>{t('ဒုတိယအဓိကအရောင် (အပြာ — စနစ်)')}</label>
              <div className="row" style={{ gap: 8 }}>
                <input type="color" value={isHex(form.secondary_color) ? form.secondary_color : '#0077b6'}
                  onChange={(e) => set('secondary_color', e.target.value)} style={{ width: 48, height: 36, border: '1px solid var(--border)', borderRadius: 8, cursor: 'pointer' }} aria-label={t('ဒုတိယအဓိကအရောင် (အပြာ — စနစ်)')} />
                <input className="input" value={form.secondary_color || ''} onChange={(e) => set('secondary_color', e.target.value)} placeholder="#0077b6" />
              </div>
              <div className="hint">{t('Second Primary အရောင် — Theme တွင် သိမ်းထားပြီး --brand2 အနေဖြင့် သုံးနိုင်သည်')}</div>
            </div>
            <div className="field">
              <label>Font Family</label>
              <SearchableSelect options={[{ value: 'pyidaungsu', label: t('Pyidaungsu (မြန်မာဖောင့်)') }, { value: 'system', label: t('System Default (စနစ်ဖောင့်)') }]} value={form.font_family || 'pyidaungsu'} onChange={applyFont} placeholder="Font Family" />
              <div className="hint">{t('ရွေးချယ်တာနဲ့ Admin ရော Website ရော ချက်ချင်း သက်ရောက်သည်')}</div>
            </div>
            <div className="field">
              <label>{t('စာလုံးအရွယ်အစား (Font Scale):')}<b>{form.font_scale || 1}x</b></label>
              <input type="range" min="0.8" max="1.4" step="0.05" value={parseFloat(form.font_scale) || 1}
                onChange={(e) => set('font_scale', e.target.value)} style={{ width: '100%' }} aria-label={t('စာလုံးအရွယ်အစား (Font Scale)')} />
              <div className="hint">{t('စာလုံးအရွယ်အစားကို အချိုးကျ ချိန်ညှိပေးသည် — "သိမ်းမည်" နှိပ်ပြီး သက်ရောက်သည်')}</div>
            </div>
          </div>
          <button className="btn btn-primary btn-block" style={{ marginTop: 10 }} onClick={() => save({ skipGuard: true })}>{t('💾 စနစ် Theme သိမ်းမည်')}</button>
        </div>
      )}
    </div>
  );
}

/* ---------------- ဆက်တင် (၁. အမှတ်တံဆိပ် / ၂. Theme / ၃. စနစ်ဆက်တင် / ၄. Unit စာရင်းများ — သီးသန့်ခွဲထား) ---------------- */
// Settings tab ကို သီးသန့် "စနစ်" စာမျက်နှာ (SettingsPage.jsx) တွင် ပြသည်
// (useBrandForm hook ကို BrandTab နဲ့ မျှဝေသုံးသောကြောင့် ဤဖိုင်တွင်ပင် ထားသည်)
// Email အသိပေးချက် + Unit စာရင်းများကို Administration (/app/admin — AdminPanel) သို့ ရွေ့ထားသည် —
