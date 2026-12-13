// ⚙️ စနစ် ဆက်တင်များ (tab hub — Brand · Theme · System · Marker · Security · API Keys)
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import SearchableSelect from '../../../components/SearchableSelect.jsx';
import { SettingsGate } from './SettingsGate.jsx';
import { isHex } from '../../../lib/theme.js';
import { useLang } from '../../../context/LangContext.jsx';
import { isFullSettings } from './settingsShared.js';
import { useBrandForm } from './useBrandForm.js';
import { BrandTab } from './BrandTab.jsx';
import { ThemeTab } from './ThemeTab.jsx';
import { SecurityTab } from './SecurityTab.jsx';
import { ApiKeysTab } from './ApiKeysTab.jsx';

export const SETTINGS_TABS = [
  { key: 'brand', label: 'အမှတ်တံဆိပ်', icon: '🏢' },
  { key: 'theme', label: 'Theme', icon: '🎨' },
  { key: 'system', label: 'စနစ် ဆက်တင်များ', icon: '⚙️' },
  { key: 'security', label: 'လုံခြုံရေး · OTP', icon: '🔐' },
  { key: 'api', label: 'API Keys (AI)', icon: '🔑' },
  { key: 'markers', label: 'မြေပုံ marker အရောင်များ', icon: '📍' },
];

/* ---------------- 🔐 လုံခြုံရေး · OTP (SecurityTab — /app/settings?tab=security) ---------------- */
// 2026-10-04 — ယခင် ဤ security ဆက်တင်များ (စကားဝှက်အတည်ပြု · OTP/2FA · register OTP · Telegram bot name ·
// OTP via SMS · Trusted IP) ကို "⚙️ စနစ် ဆက်တင်များ" tab ထဲတွင် ငွေကြေး/ဖော်ပုံစံဆက်တင်များနှင့် ရောက်မြန်နေသည်ကို
// သီးသန့် tab သို့ ရွှေ့ပြီး — ၁) SMS/OTP ဆက်တင်ကို ရှာရလွယ်အောင် ၂) သိမ်းရန် ခလုတ်ကို ပြောင်းလဲမှုများအနားတွင် ရှိအောင်။
// (ယခင် "💾 စနစ်ဆက်တင်များ သိမ်းမည်" ခလုတ်သည် ဤ checkbox များအောက်မှ Portal Plan အဆုံးတွင်သာ ရှိသဖြင့် ရှေ့သို့လှမ်း

export function SettingsTab() {
  const { t } = useLang();
  const h = useBrandForm();
  const { settings, form, set, save, saveMarkerColors, applyMoneyUnit, applySiteWidth, applyPrivacyPage, applyGlassEffect, applyGlassBlur, applyDarkMode } = h;
  // ?tab=api ကဲ့သို့ deep link (API Keys hub မှ အခြား tab သို့ ညွှန်ရန်) — မမှန်လျှင် 'brand'
  const [searchParams, setSearchParams] = useSearchParams();
  const [tab, setTab] = useState(() => {
    const w = searchParams.get('tab');
    return SETTINGS_TABS.some((x) => x.key === w) ? w : 'brand';
  });
  if (!isFullSettings(settings)) return <SettingsGate />;
  // ငွေလဲနှုန်း — settings တွင် JSON string အဖြစ် သိမ်း · ဖောင်ထဲ ပြန်ခွဲပြ (မပြောင်းလျှင် form သိမ်းချိန်တွင် မပျက်စေရန်)
  const rates = (() => { try { return JSON.parse(form.exchange_rates || '{}') || {}; } catch { return {}; } })();
  const setRate = (cur, v) => {
    const r = { ...rates, [cur]: v === '' ? '' : String(Number(v)) };
    set('exchange_rates', JSON.stringify(r));
  };

  // tab ပြောင်းတိုင်း ?tab= ကို အမှန်အတိုင်း ထားသည် — refresh/မျှဝေလင့် တွင် မှန်သော tab ရောက်ရန်
  const switchTab = (k) => {
    setTab(k);
    const n = new URLSearchParams(searchParams);
    n.set('tab', k);
    setSearchParams(n, { replace: true });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div>
      <div className="tabs">
        {SETTINGS_TABS.map((tb) => (
          <button key={tb.key} className={`tab ${tab === tb.key ? 'active' : ''}`} onClick={() => switchTab(tb.key)}>{tb.icon} {t(tb.label)}</button>
        ))}
      </div>

      {/* 🧭 OTP/SMS မှတ်ချက် — tab များ များလာသဖြင့် ရှာရလွယ်မှု လျော့မြောင်းရန် (2026-10-04)။
          "🔐 လုံခြုံရေး · OTP" tab တွင် OTP · Email · SMS · Trusted IP ဆက်တင်များ ရှိသည် — */}
      {tab !== 'security' && (
        <div className="row" style={{ gap: 10, flexWrap: 'wrap', alignItems: 'center', margin: '0 0 14px', padding: '8px 12px', border: '1px dashed var(--border-2)', borderRadius: 10, background: 'var(--surface-2)' }}>
          <span className="text-sm">{t('🔐 OTP · Email · SMS · Trusted IP ဆက်တင်များ ဤတွင် ရှိပါသည်')}</span>
          <button className="btn btn-outline" onClick={() => switchTab('security')}>{t('ဖွင့်ကြည့်ရန်')} →</button>
        </div>
      )}

      {tab === 'security' && <SecurityTab form={form} set={set} save={save} />}
      {tab === 'brand' && <BrandTab />}
      {tab === 'theme' && <ThemeTab />}
      {tab === 'system' && (
      <div className="col" style={{ gap: 22 }}>
      <section>
        <div className="section-title"><span className="s-icon">⚙️</span> {t('စနစ် ဆက်တင်များ')}
          <span className="section-sub">{t('ငွေကြေး၊ ကုဒ် Prefix')}</span>
        </div>
        <div className="card card-pad">
          <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))' }}>
            <div className="field"><label>{t('မူလငွေကြေး')}</label>
              <SearchableSelect options={['MMK', 'USD', 'THB', 'SGD', 'EUR', 'JPY']} value={form.currency || 'MMK'} onChange={(v) => set('currency', v)} placeholder={t("ငွေကြေး")} />
              <div className="hint">{t('အိမ်ခြံမြေအသစ်ဖောင်မှာ ကြိုရွေးထားပေးမည့် ငွေကြေး')}</div>
            </div>
            <div className="field">
              <label>{t('ငွေပမာဏ ပြသယူနစ်')}</label>
              {/* ရွေးနိုင်သည့် ယူနစ် — သိန်း / ကျပ် သာ (သန်း/ကုဋေ ဖြုတ်ပြီး · ဆက်တင်ဟောင်း ဆိုလျှင် သိန်း အဖြစ်) */}
              <SearchableSelect options={[{ value: 'lakh', label: t('သိန်း (100,000 ကျပ်)') }, { value: 'kyat', label: t('ကျပ်') }]} value={form.money_unit === 'kyat' ? 'kyat' : 'lakh'} onChange={applyMoneyUnit} placeholder={t("ယူနစ်")} />
              <div className="hint">{t('ရွေးတာနဲ့ တစ်စနစ်လုံး (Dashboard / ဇယား / ကတ်များ) ချက်ချင်း ပြောင်းသည် — ဥပမာ 1,930,000,000 ကျပ် →')}<b>{t('19,300 သိန်း')}</b></div>
            </div>
            <div className="field">
              <label>{t('အိမ်ခြံမြေ ကုဒ် Prefix')}</label>
              <input className="input mono" value={form.code_prefix || ''} onChange={(e) => set('code_prefix', e.target.value)} placeholder="PR" />
              <div className="hint">{t('အလိုအလျောက်ထုတ်မည့် ကုဒ်ရဲ့ ရှေ့စာလုံး — ဥပမာ PR ဆိုလျှင် PR-0001၊ MGC ဆိုလျှင် MGC-0001။')}<b>{t('သိမ်းလိုက်လျှင် ရှိပြီးသား အိမ်ခြံမြေကုဒ်များပါ အလိုအလျောက် ပြောင်းမည်')}</b>{t('(Excel မှ စိတ်ကြိုက်ကုဒ်များကို မထိ)')}</div>
            </div>
            <div className="field">
              <label>{t('Website အကျယ်')}</label>
              <SearchableSelect options={[{ value: '1200', label: t('1200px (ယခုအတိုင်း)') }, { value: '1400', label: '1400px' }, { value: '1600', label: '1600px' }, { value: 'auto', label: t('အလိုအလျောက် — မျက်နှာပြင်အလိုက် (အများဆုံး 1600px)') }]} value={form.site_width || '1200'} onChange={applySiteWidth} placeholder={t("Website အကျယ်")} />
              <div className="hint">{t('Website (Customer View) အကြောင်းအရာ၏ အကျယ် —')}<b>{t('ရွေးတာနဲ့ ချက်ချင်း သက်ရောက်သည်')}</b>{t('(အသွင်အပြင်ဆက်တင်ဖြစ်၍ password မလို)')}</div>
            </div>
            <div className="field">
              <label>{t('ဈေးကွက်စောင့်ကြည့်မှု — ဈေးနှုန်းပြောင်းလဲမှု သတိပေးချက် (%)')}</label>
              <input className="input" type="number" min="1" max="100" value={form.price_alert_pct || 10}
                onChange={(e) => set('price_alert_pct', e.target.value)} />
              <div className="hint">{t('ကြော်ငြာမှတ်တမ်း (Market Watch) တွင် — ယခင်ကြော်ငြာဈေးနှင့် နှိုင်းယှဉ်၍ ဤ % ထက် ကျော်လွန်ပြောင်းလဲပါက')}<b>{t('▲/▼ သတိပေးချက်')}</b>{t('ပြမည်။ ဥပမာ 10 ထားလျှင် ±10% ပြောင်းလဲမှုကို အလံပြမည်')}</div>
            </div>
            {/* 🔐 ကိုယ်ရေးအချက်အလက် မူဝါဒ (/privacy) ဖွင့်/ပိတ် — ချက်ချင်း သိမ်း/သက်ရောက် (password မလို) */}
            <div className="field">
              <label className="row" style={{ gap: 8, cursor: 'pointer', alignItems: 'center' }}>
                <input type="checkbox" checked={String(form.privacy_page_on) !== '0'}
                  onChange={(e) => applyPrivacyPage(e.target.checked)} style={{ width: 17, height: 17, accentColor: 'var(--brand)' }} />
                <b>🔐 ကိုယ်ရေးအချက်အလက် မူဝါဒ စာမျက်နှာ ပြမည်</b>
              </label>
              <div className="hint">
                ဖွင့်ထားရင် — ဆိုက် footer တွင် “ကိုယ်ရေးအချက်အလက် မူဝါဒ” လင့် ပေါ်ပြီး /privacy ဖတ်နိုင်သည်။
                ပိတ်ထားရင် — လင့် ဖျောက်ပြီး /privacy ဖွင့်လျှင် မူလစာမျက်နှာသို့ ပြန်သွားသည်။ ရွေးတာနဲ့ ချက်ချင်း သက်ရောက်သည်။
              </div>
            </div>
            <div className="field">
              <label>💳 {t('Lead unlock cost — lead တစ်ခု ဖွင့်ရန် credit')}</label>
              <input className="input" type="number" min="0" max="100" step="1" value={form.lead_unlock_cost ?? '1'}
                onChange={(e) => set('lead_unlock_cost', e.target.value)} />
              <div className="hint">{t('Free agent က customer ဆက်သွယ်ရန် အချက်အလက် (lead) ဖွင့်ချိန် ကုန်ကျမည့် credit — 0 ထားလျှင်')}<b>{t('အခမဲ့')}</b>{t('ဖြစ်သည် (default 1)။ credit ချိန်ညှိရန် — အကျိုးဆောင်/Portal → Portal အကောင့်များ တွင် 🪙 ခလုတ် သုံးပါ')}</div>
            </div>
            <div className="field" style={{ gridColumn: '1 / -1' }}>
              <label>💰 {t('ငွေလဲနှုန်း (1 ယူနစ် = ကျပ်) — Exchange Rates')}</label>
              <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
                {['USD', 'THB', 'CNY', 'SGD', 'EUR', 'JPY'].map((c) => (
                  <div key={c} className="field" style={{ minWidth: 110, margin: 0 }}>
                    <label style={{ fontSize: 12 }}>{c}</label>
                    <input className="input mono" type="number" min="0" step="any" value={rates[c] ?? ''}
                      onChange={(e) => setRate(c, e.target.value)} placeholder="0" aria-label={`${c} rate`} />
                  </div>
                ))}
              </div>
              <div className="hint">{t('Website မှ ဈေးစစ်ထုတ်မှု — "ဈေးအများဆုံး (သိန်း)" အကြောင်းကြားချက်နှင့် စာရင်းရှာဖွေမှုများ — ကို USD/THB/CNY/SGD/EUR/JPY ဖြင့် သွင်းထားသော စာရင်းများနှင့် မှန်မှန် နှိုင်းယှဉ်ရန် ဤနှုန်းများ သုံးသည် (ဥပမာ 1 USD = 2,900 ကျပ် → 2900 ထည့်ပါ) — "💾 သိမ်းမည်" နှိပ်မှ သက်ရောက်သည်')}</div>
            </div>
            <div className="field" style={{ gridColumn: '1 / -1' }}>
              <label className="row" style={{ gap: 8, cursor: 'pointer', alignItems: 'center' }}>
                <input type="checkbox" checked={String(form.glass_effect) === '1'}
                  onChange={(e) => applyGlassEffect(e.target.checked)} style={{ width: 17, height: 17, accentColor: 'var(--brand)' }} />
                <b>{t('✨ Water Glass Effect (macOS/iOS ပုံစံ ဖန်သားပြင်)')}</b>
              </label>
              <div className="hint" style={{ marginTop: 6 }}>{t('ဖွင့်ထားပါက —')}<b>{t('Login ကတ်')}</b>{t('ကို ဖန်သားပြင်ပုံစံ၊')}<b>{t('Admin ထိပ်တန်း (topbar)')}</b>{t('နှင့်')}<b>{t('Website အပေါ်ဘား')}</b>{t('ကို ပွင့်လင်းဖန်သား၊')}<b>Modal / Follow-up panel</b>{t('များကို လည်း glass ပြုလုပ်ပေးသည်။')}<b>{t('ရွေးတာနဲ့ ချက်ချင်း သက်ရောက်သည်')}</b>{t('(အသွင်အပြင်ဆက်တင်ဖြစ်၍ password မလို) — နောက်က ပုံတွေ ဖျော့၍ ကြည့်ရလွယ်ရန် blur အား ကို အောက်က slider ဖြင့် ကြိုကြည့်ပြီး "Blur သိမ်းမည်" ဖြင့် သိမ်းနိုင်သည်')}</div>
              <div className="row" style={{ gap: 8, marginTop: 8, alignItems: 'center' }}>
                <input type="range" min="6" max="28" step="1" value={parseFloat(form.glass_blur) || 12}
                  onChange={(e) => { set('glass_blur', e.target.value); document.documentElement.style.setProperty('--glass-blur', `${parseFloat(e.target.value) || 12}px`); }}
                  style={{ flex: 1, maxWidth: 220 }} disabled={String(form.glass_effect) !== '1'} aria-label={t('Blur အား')} />
                <span className="text-sm muted" style={{ whiteSpace: 'nowrap' }}>{t('Blur အား:')}<b>{parseFloat(form.glass_blur) || 12}px</b></span>
                <button className="btn btn-sm btn-outline" disabled={String(form.glass_effect) !== '1'}
                  onClick={() => applyGlassBlur(form.glass_blur)}>{t('Blur သိမ်းမည်')}</button>
              </div>
            </div>
            <div className="field" style={{ gridColumn: '1 / -1' }}>
              <label className="row" style={{ gap: 8, cursor: 'pointer', alignItems: 'center' }}>
                <input type="checkbox" checked={String(form.dark_mode) === '1'}
                  onChange={(e) => applyDarkMode(e.target.checked)} style={{ width: 17, height: 17, accentColor: 'var(--brand)' }} />
                <b>{t('🌙 Dark Mode (အမှောင်ပုံစံ)')}</b>
              </label>
              <div className="hint" style={{ marginTop: 6 }}>{t('ဖွင့်ထားပါက — Admin ရော Website ရော မျက်နှာပြင်တစ်ခုလုံး အမှောင်ပုံစံ ဖြစ်သွားသည်။ Glass Effect ဖွင့်ထားရင် ဖန်သားပြင်အရောင်တွေလဲ အမှောင်ပုံစံနဲ့ လိုက်ဖက်အောင် အလိုအလျောက် ပြောင်းသည်။')}<b>{t('ရွေးတာနဲ့ ချက်ချင်း သက်ရောက်သည်')}</b>{t('(အသွင်အပြင်ဆက်တင်ဖြစ်၍ password မလို)')}</div>
            </div>
          </div>
        </div>
      </section>

      <section>
        <div className="section-title"><span className="s-icon">💳</span> {t('Portal Plan / Monetization')}
          <span className="section-sub">{t('Portal အကောင့်များ (Free/Paid) — စနစ်ပုံစံ နှင့် အကောင့်တစ်ခုချင်းစီ၏ Plan ဆက်စပ်ပုံ')}</span>
        </div>
        <div className="card card-pad">
          <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))' }}>
            <div className="field">
              <label>{t('ငွေကောက်ခံမှုပုံစံ (Monetization Mode)')}</label>
              <SearchableSelect
                options={[
                  { value: 'free', label: `${t('🆓 လုံးဝ အခမဲ့')} — ${t('အားလုံး Paid အတိုင်း')}` },
                  { value: 'trial', label: `${t('🕐 အခမဲ့ကာလ (Trial)')} — ${t('ရက်အထိ အားလုံး Paid')}` },
                  { value: 'paid', label: `${t('💳 လစဉ်ကြေးစနစ် (Paid)')} — ${t('Plan ရှိသူသာ')}` },
                ]}
                value={form.monetization_mode || 'free'}
                onChange={(v) => set('monetization_mode', v)}
                placeholder={t('ပုံစံ ရွေးပါ')}
              />
              <div className="hint">
                {String(form.monetization_mode || 'free') === 'free'
                  ? t('🆓 ဤပုံစံတွင် Plan မချိတ်ရသေးသော (free-plan) အကောင့်များသာ အခမဲ့ — စာရင်း အကန့်အသတ်မဲ့ + ဖောက်သည်က တိုက်ရိုက် ဆက်သွယ်နိုင်။ ⚡ သို့သော် Paid/စိတ်ကြိုက် Plan ချိတ်ထားသော အကောင့်များတွင် ချက်ချင်း သက်ရောက်သည် (soft-launch မှာ paid ရောင်းလို့ရ)')
                  : String(form.monetization_mode || 'free') === 'trial'
                    ? t('ရက်အထိ free-plan အကောင့်များ Paid entitlements ရသည် — Paid/စိတ်ကြိုက် Plan ချိတ်ထားသူများတွင် ချက်ချင်း သက်ရောက်သည် · ရက်ကျော်လွန်ပါက free-plan အကောင့်များလည်း 💳 Plan အတိုင်း ပြန်ခွဲမည်')
                    : t('အကောင့်၏ 💳 Plan အတိုင်း အကုန် သက်ရောက်သည် — Plan ရှိသူသာ Paid entitlements ရသည် · Free = စာရင်း အကန့်အသတ်မဲ့ (လက်ရှိ) + Company မှတဆင့်သာ · Free ကန့်သတ်ချက်ကို Plan မှ ပြင်နိုင်သည်')}
              </div>
            </div>
            {String(form.monetization_mode || 'free') === 'trial' && (
              <div className="field">
                <label>{t('အခမဲ့ကာလ ဆုံးမည့်ရက်')}</label>
                <input className="input" type="date" value={form.monetization_free_until || ''} onChange={(e) => set('monetization_free_until', e.target.value)} />
                {!form.monetization_free_until && <div className="hint">⚠️ {t('ရက် မသတ်မှတ်ပါက trial က မကုန်နိုင်ပါ — အားလုံး အခမဲ့ ဆက်နေမည်')}</div>}
              </div>
            )}
            {(String(form.monetization_mode || 'free') === 'paid' || String(form.monetization_mode || 'free') === 'trial') && (
              <div className="field">
                <label>{t('လစဉ်ကြေး (ပြသရန် — ကျပ်)')}</label>
                <input className="input" type="number" min="0" value={form.plan_price_monthly || ''} onChange={(e) => set('plan_price_monthly', e.target.value)} placeholder="0" />
                <div className="hint">{t('Portal အကောင့်၏ ဆက်တင်များတွင် ပြသရန် — ငွေကောက်ခံခြင်းကို နောက်ပိုင်း payment gateway ဖြင့် ချိတ်ဆက်မည်')}</div>
              </div>
            )}
          </div>
          <div className="card card-pad" style={{ marginTop: 14, background: 'var(--surface-2, #f8fafc)' }}>
            <div className="section-title" style={{ marginBottom: 10 }}><span className="s-icon">🎛️</span> {t('Free Plan Override Settings')}
              <span className="section-sub">{t('Free Plan အသုံးပြုသူများအတွက် ကန့်သတ်ချက်များ ဖွင့်ပေးရန်')}</span>
            </div>
            <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 10 }}>
              <label className="row" style={{ gap: 8, alignItems: 'center', padding: '8px 10px', border: '1px solid var(--border)', borderRadius: 8, background: 'var(--card)' }}>
                <input type="checkbox" checked={String(form.free_plan_unlimited_listings) === '1'} onChange={(e) => set('free_plan_unlimited_listings', e.target.checked ? '1' : '0')} style={{ width: 17, height: 17, accentColor: 'var(--brand)' }} />
                <span>📜 {t('စာရင်းအရေအတွက် ကန့်သတ်မဲ့ (Unlimited Listings)')}</span>
              </label>
              <label className="row" style={{ gap: 8, alignItems: 'center', padding: '8px 10px', border: '1px solid var(--border)', borderRadius: 8, background: 'var(--card)' }}>
                <input type="checkbox" checked={String(form.free_plan_direct_contact) === '1'} onChange={(e) => set('free_plan_direct_contact', e.target.checked ? '1' : '0')} style={{ width: 17, height: 17, accentColor: 'var(--brand)' }} />
                <span>📞 {t('တိုက်ရိုက် ဆက်သွယ်ခွင့် (Direct Contact)')}</span>
              </label>
              <label className="row" style={{ gap: 8, alignItems: 'center', padding: '8px 10px', border: '1px solid var(--border)', borderRadius: 8, background: 'var(--card)' }}>
                <input type="checkbox" checked={String(form.free_plan_featured) === '1'} onChange={(e) => set('free_plan_featured', e.target.checked ? '1' : '0')} style={{ width: 17, height: 17, accentColor: 'var(--brand)' }} />
                <span>⭐ {t('Feature Listing ခွင့်ပြုရန်')}</span>
              </label>
              <label className="row" style={{ gap: 8, alignItems: 'center', padding: '8px 10px', border: '1px solid var(--border)', borderRadius: 8, background: 'var(--card)' }}>
                <input type="checkbox" checked={String(form.free_plan_skip_lead_unlock) === '1'} onChange={(e) => set('free_plan_skip_lead_unlock', e.target.checked ? '1' : '0')} style={{ width: 17, height: 17, accentColor: 'var(--brand)' }} />
                <span>🔓 {t('Lead Unlock ကို bypass လုပ်ရန် (Credit မလိုအပ်)')}</span>
              </label>
            </div>
          </div>
          <div className="hint" style={{ marginTop: 10, padding: '10px 12px', border: '1px solid var(--border)', borderRadius: 8, background: 'var(--surface-2, #f8fafc)' }}>
            {String(form.monetization_mode || 'free') === 'paid'
              ? <span>💡 {t('အကောင့်တစ်ခုချင်းစီ၏ Plan ကို — Portal အကောင့်များ → 💳 Plan ခလုတ်မှ သတ်မှတ်ပါ · Free = စာရင်း အကန့်အသတ်မဲ့ (လက်ရှိ) + Company မှတဆင့်သာ · ⭐ Paid = အကန့်အသတ်မဲ့ + တိုက်ရိုက် ဆက်သွယ်နိုင်')}</span>
              : <span>💡 {t('Plan မချိတ်ရသေးသော (free) အကောင့်များသာ ဤပုံစံအတိုင်း အခမဲ့ — ⚡ Paid/စိတ်ကြိုက် Plan ချိတ်ထားသူများတွင် ချက်ချင်း သက်ရောက်သည် · အကောင့်တစ်ခုချင်းစီ၏ 💳 Plan ကို Portal အကောင့်များ စာမျက်နှာမှ သတ်မှတ်ပါ')}</span>}
          </div>
        </div>
      </section>
      <button className="btn btn-primary btn-block" onClick={save}>{t('💾 စနစ်ဆက်တင်များ သိမ်းမည်')}</button>
      </div>
      )}

      {tab === 'markers' && (
      <div className="col" style={{ gap: 22 }}>
      <section>
        <div className="section-title"><span className="s-icon">📍</span> {t('မြေပုံ marker အရောင်များ')}
          <span className="section-sub">{t('ရောင်း/ငှား/နှစ်မျိုးလုံး — Admin & Website မြေပုံ နှစ်ခုလုံး ချက်ချင်း သက်ရောက်သည်')}</span>
        </div>
        <div className="card card-pad">
          <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))' }}>
            <div className="field">
              <label>{t('🟢 ရောင်းရန် (Sale)')}</label>
              <div className="row" style={{ gap: 8 }}>
                <input type="color" value={isHex(form.marker_color_sale) ? form.marker_color_sale : '#16a34a'}
                  onChange={(e) => set('marker_color_sale', e.target.value)} style={{ width: 48, height: 36, border: '1px solid var(--border)', borderRadius: 8, cursor: 'pointer' }} aria-label={t('🟢 ရောင်းရန် (Sale)')} />
                <input className="input mono" value={form.marker_color_sale || ''} onChange={(e) => set('marker_color_sale', e.target.value)} placeholder="#16a34a" />
              </div>
            </div>
            <div className="field">
              <label>{t('🔵 ငှားရန် (Rent)')}</label>
              <div className="row" style={{ gap: 8 }}>
                <input type="color" value={isHex(form.marker_color_rent) ? form.marker_color_rent : '#2563eb'}
                  onChange={(e) => set('marker_color_rent', e.target.value)} style={{ width: 48, height: 36, border: '1px solid var(--border)', borderRadius: 8, cursor: 'pointer' }} aria-label={t('🔵 ငှားရန် (Rent)')} />
                <input className="input mono" value={form.marker_color_rent || ''} onChange={(e) => set('marker_color_rent', e.target.value)} placeholder="#2563eb" />
              </div>
            </div>
            <div className="field">
              <label>{t('🟣 နှစ်မျိုးလုံး (Both)')}</label>
              <div className="row" style={{ gap: 8 }}>
                <input type="color" value={isHex(form.marker_color_both) ? form.marker_color_both : '#9333ea'}
                  onChange={(e) => set('marker_color_both', e.target.value)} style={{ width: 48, height: 36, border: '1px solid var(--border)', borderRadius: 8, cursor: 'pointer' }} aria-label={t('🟣 နှစ်မျိုးလုံး (Both)')} />
                <input className="input mono" value={form.marker_color_both || ''} onChange={(e) => set('marker_color_both', e.target.value)} placeholder="#9333ea" />
              </div>
            </div>
          </div>
          <div className="row" style={{ gap: 10, justifyContent: 'space-between', flexWrap: 'wrap', marginTop: 6 }}>
            <div className="text-sm muted">{t('သိမ်းပြီးတာနဲ့ မြေပုံ marker များ + Legend + popup ဘေ့ဂျ်များ ချက်ချင်း ပြောင်းသွားပါမည်')}</div>
            <button className="btn btn-primary" onClick={saveMarkerColors}>{t('💾 အရောင်များ သိမ်းမည်')}</button>
          </div>
        </div>
      </section>
      </div>
      )}
      {tab === 'api' && <ApiKeysTab />}

    </div>
  );
}

/* ---------------- 🔑 API Keys / ချိတ်ဆက်မှုများ Hub (SettingsTab → 🔑 API Keys tab) ---------------- */
// တစ်နေရာတည်းမှ — ထည့် · စမ်း · သိမ်း · ရှင်း (Gemini · Telegram · Email/Mail API · MEGA · Maps)
// key အားလုံးသည် settings table တစ်ခုတည်းတွင် (PUT /api/settings) — မူလစာမျက်နှာများနှင့် တူညီသော key
//
// 🔐 လုံခြုံရေး — secret များကို ဖောင်ထဲ မဆွဲမတင်ပါ ("write-only" UI):
//   · သိမ်းထားပြီးသားဆို •••••••• + "သိမ်းပြီး" badge သာ ပြ (browser/DOM ထဲ plaintext မကျန်)
//   · မရိုက်ဘဲ သိမ်းလျှင် ထို key ကို လုံးဝ မပို့ — server က သိမ်းထားပြီးသားကို ထိန်းထားသည်
