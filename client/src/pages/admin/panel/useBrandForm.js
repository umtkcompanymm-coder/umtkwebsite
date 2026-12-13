// 🪝 Settings form hook — BrandTab · ThemeTab · SettingsTab · UnitSettingsTab က သုံးသည်
import { useEffect, useRef, useState } from 'react';
import { api, setMoneyUnit } from '../../../api.js';
import { useToast } from '../../../components/Toast.jsx';
import Modal from '../../../components/Modal.jsx';
import { extractColorsFromImage, loadImage, isHex, applyThemeVars } from '../../../lib/theme.js';
import { FONT_STACKS, useSettings } from '../../../context/SettingsContext.jsx';
import { mergeDropdowns } from '../../../components/Labels.jsx';
import { useLang } from '../../../context/LangContext.jsx';
import { isFullSettings } from './settingsShared.js';

export function useBrandForm() {
  const { t } = useLang();
  const { toast } = useToast();
  const { settings, refresh, setPersonalDark, setPersonalGlass } = useSettings();
  const fileRef = useRef(null);
  const [form, setForm] = useState({});
  const [dd, setDd] = useState(null); // dropdown စာရင်းများ (နောက်ဆုံးသိမ်းထားသော)
  // user က form ကို ပြင်ပြီးပြီလား — settings ပြောင်းလဲမှု (initial fetch ပြီးချိန် / refresh ပြီးနောက်)
  // က ရိုက်နေသော တန်ဖိုးကို ပြန်မစိုက်စေရန် (email ထည့်ပြီး သိမ်းလိုက်ပေမည့် ပျောက်နေခြင်း ပြဿနာ root cause)
  const formDirtyRef = useRef(false);
  const [logoColors, setLogoColors] = useState(null); // Logo မှ ရှာတွေ့သော အရောင်များ { primary, accent }
  // ကုမ္ပဏီ/ဆက်သွယ်ရန် သိမ်းရန် password အတည်ပြုချက် (Brand tab — အမြဲ မေးသည်)
  const [pwOpen, setPwOpen] = useState(false);
  const [pwBusy, setPwBusy] = useState(false);
  const [pwErr, setPwErr] = useState('');
  const [pwVal, setPwVal] = useState(''); // password modal input value (uncontrolled မလိုဘဲ state ဖြင့်)
  const pendingSaveRef = useRef(null); // password မှန်ပြီးမှ ဆက်လုပ်ရန် သိမ်းထားသော save options

  useEffect(() => {
    // form ကို full admin payload ရောက်မှသာ စိုက်သည် — public cache / brand cache (admin-သာ
    // fields မပါသော partial) မှ စိုက်မိလျှင် SMTP/email/ဆက်တင်များ ဗလာ ပေါ်ပြီး သိမ်းလျှင် ပျောက်နိုင်သည်
    if (!isFullSettings(settings)) return;
    // user ပြင်ထားသော ဖောင်ကို settings က ပြန်မစိုက်ပါ — fetch/refresh ပြီးချိန်တွင်
    // ရိုက်ထားသော တန်ဖိုး (ဥပမာ Notify Email) ပျောက်သွားပြီး အဟောင်း/ဗလာ ပြန်ဖြစ်နေခြင်း ကာကွယ်ရန်
    if (formDirtyRef.current) return;
    setForm({ ...settings });
    setDd(mergeDropdowns(settings.dropdown_options));
  }, [settings]);

  const set = (k, v) => {
    formDirtyRef.current = true;
    setForm((f) => ({ ...f, [k]: v }));
  };

  // opts.skipGuard = true ဆိုလျှင် password အတည်ပြုချက် မလို — အသွင်အပြင် သိမ်းချက်များ (Theme/ဖောင့်/လိုဂို) အတွက်သာ သုံးသည်
  // opts.requirePassword = true ဆိုလျှင် — အမြဲ password မေးမည် (ကုမ္ပဏီ/ဆက်သွယ်ရန် သိမ်းချက်)
  const save = async (opts = {}) => {
    if (opts.requirePassword) {
      pendingSaveRef.current = opts;
      setPwErr(''); setPwVal('');
      setPwOpen(true);
      return; // password မှန်မှ အောက်က doSave ကို ဆက်ခေါ်သည်
    }
    await doSave(opts);
  };

  const doSave = async (opts = {}) => {
    try {
      // dropdown_options ကို ဤ save မှ ဖယ်ထား — ၎င်းကို saveDropdowns ကသာ ရေးသည်
      // (မဟုတ်ပါက စနစ်ဆက်တင် သိမ်းလိုက်တိုင်း dropdown ပြင်ချက်ဟောင်း ပြန်ပြောင်းသွားနိုင်သည်)
      const body = { ...form };
      delete body.dropdown_options;
      // logo_data/logo_mime ကို logo upload endpoint (/api/settings/logo) ကသာ စီမံသည် —
      // full-form save တိုင်း base64 logo ပြန်မပို့ရန် ဖယ်ထား (payload ကြီးခြင်း ရှောင်)
      delete body.logo_data;
      delete body.logo_mime;
      // skipGuard ကို caller သတ်မှတ်သည့်အတိုင်း လိုက်နာသည် —
      // ကုမ္ပဏီ/ဆက်သွယ်ရန် (password modal ဖြင့် စစ်ပြီးသား) မှ skipGuard:true ·
      // SettingsTab (စနစ်ဆက်တင်) မှ global guard အတိုင်း ကျန်သည်
      const result = await api.put('/api/settings', body, { skipGuard: !!opts.skipGuard });
      const telegramWebhookStatus = result.telegramWebhook || null;
      if (telegramWebhookStatus && !telegramWebhookStatus.ok) {
        toast(`⚠️ Telegram webhook မှတ်ပုံတင်၍ မရပါ: ${result.telegramWebhook.error}`, 'error');
      } else {
        toast(t('ဆက်တင်များ သိမ်းပြီးပါပြီ'));
      }
      refresh();
    } catch (e) { toast(e.message, 'error'); }
  };

  // Brand tab ၏ password modal — ကုမ္ပဏီ/ဆက်သွယ်ရန် သိမ်းရန် အမြဲ အတည်ပြုသည်
  const confirmPwSubmit = async (e) => {
    e?.preventDefault();
    if (!pwVal || pwBusy) return;
    setPwBusy(true); setPwErr('');
    try {
      await api.post('/api/auth/verify-password', { password: pwVal });
      const opts = pendingSaveRef.current || {};
      pendingSaveRef.current = null;
      setPwOpen(false);
      // ဤဘက်တွင် password စစ်ပြီးသားဖြစ်၍ global guard ထပ်မမေးရန် skipGuard:true
      await doSave({ ...opts, skipGuard: true });
    } catch (er) {
      setPwErr(er.message || t('စကားဝှက် မမှန်ပါ'));
      setPwVal('');
    } finally { setPwBusy(false); }
  };

  const confirmPwCancel = () => { setPwOpen(false); pendingSaveRef.current = null; };

  // Test email — ဖောင်ထဲက တန်ဖိုးများဖြင့် စမ်းပို့ (သိမ်းမထားဘဲလဲ ရသည်)
  const testEmail = async () => {
    try {
      const res = await api.post('/api/settings/test-email', { ...form });
      toast(res.message || t('Test email ပို့ပြီးပါပြီ'));
    } catch (e) { toast(e.message, 'error'); }
  };

  const uploadLogo = async (file) => {
    const fd = new FormData();
    fd.append('file', file);
    try {
      // Logo သည် အသွင်အပြင် ဆက်တင်ဖြစ်သောကြောင့် password မလို
      const res = await api.upload('/api/settings/logo', fd, { skipGuard: true });
      setForm((f) => ({ ...f, logo: res.logo }));
      toast(t('လိုဂို တင်ပြီးပါပြီ'));
      // Logo ၏ အရောင်များကို ဖတ်၍ swatch များအဖြစ် ပြသည် — Theme ကို မပြောင်းပါ
      // (အရောင်ချိန်းချင်မှ အောက်က "Logo မှ အရောင်ယူမည်" သို့မဟုတ် swatch ကို နှိပ်ရမည်)
      try {
        const img = await loadImage(res.logo);
        const colors = await extractColorsFromImage(img);
        setLogoColors(colors);
        if (!colors) {
          toast('Logo ထဲမှာ ရောင်စုံ မတွေ့ပါ — အရောင်ချိန်းချင်လျှင် အောက်က အရောင်ချိန်များဖြင့် ကိုယ်တိုင် ချိန်နိုင်သည်', 'warning');
        }
      } catch { /* ပုံဖတ်၍မရပါ — swatch မပြပါ */ }
      refresh();
    } catch (e) { toast(e.message, 'error'); }
  };

  // Theme အရောင်ချိန်ခြင်း (Logo မှ ယူခြင်း / swatch / preset) သည် အသွင်အပြင် ဆက်တင်သာဖြစ်သောကြောင့် password အတည်ပြုချက် မလိုအပ်ပါ
  const saveColors = async (primary, accent, secondary) => {
    const sec = secondary || form.secondary_color || settings?.secondary_color || '#0077b6';
    // functional update သုံး — uploadLogo က သိမ်းထားလိုက်သော logo ကို မဖျက်စေရန်
    // (အရင်က { ...form } က stale ဖြစ်နေသော form ကို ပြန်စိုက်မိ၍ logo ပျောက်နိုင်သည်)
    setForm((f) => ({ ...f, primary_color: primary, accent_color: accent, secondary_color: sec }));
    applyThemeVars(document.documentElement, primary, accent, sec);
    try {
      await api.put('/api/settings', { primary_color: primary, accent_color: accent, secondary_color: sec }, { skipGuard: true });
      toast(t('Theme အရောင် ချိန်းပြီးပါပြီ — App တစ်ခုလုံး ချက်ချင်း ပြောင်းသွားပါပြီ'));
    } catch (e) { toast(e.message, 'error'); }
  };

  // မြေပုံ marker အရောင်များကို သီးသန့် သိမ်း — ကျန်ဆက်တင်များကို မထိပါ (hex စစ်ပြီးမှ)
  const saveMarkerColors = async () => {
    const keys = ['marker_color_sale', 'marker_color_rent', 'marker_color_both'];
    for (const k of keys) {
      const v = form[k];
      if (v && !isHex(v)) { toast('အရောင် ပုံစံမမှန်ပါ — #RRGGBB (ဥပမာ #16a34a) ပုံစံဖြင့် ရိုက်ပါ (' + k + ')', 'error'); return; }
    }
    try {
      const body = {};
      keys.forEach((k) => { body[k] = form[k] || null; });
      await api.put('/api/settings', body);
      toast(t('မြေပုံ marker အရောင်များ သိမ်းပြီးပါပြီ — Admin & Website မြေပုံများ ချက်ချင်း ပြောင်းသွားပါပြီ'));
      refresh();
    } catch (e) { toast(e.message, 'error'); }
  };

  const applyThemeFromLogo = async () => {
    if (!form.logo) { toast('အရင်ဆုံး လိုဂိုတင်ပါ', 'warning'); return; }
    try {
      const img = await loadImage(form.logo);
      const colors = await extractColorsFromImage(img);
      if (!colors) { toast('အရောင်ယူလို့မရပါ — လိုဂိုထဲမှာ ရောင်စုံပါဖို့လိုပါတယ်', 'warning'); return; }
      setLogoColors(colors);
      await saveColors(colors.primary, colors.accent);
    } catch {
      toast('ပုံဖတ်လို့မရပါ', 'error');
    }
  };

  // Logo မှ ရှာတွေ့သော အရောင်တစ်ခုကို Theme အဖြစ် ချိန်ရန် (ကျန် အရောင်ကို မပြောင်း)
  const applyLogoColor = async (hex, role) => {
    const primary = role === 'accent' ? (form.primary_color || '#107c2a') : hex;
    const accent = role === 'accent' ? hex : (form.accent_color || '#ef4444');
    await saveColors(primary, accent);
  };

  const applyPreset = async (t) => {
    await saveColors(t.primary, t.accent, t.secondary);
  };

  const applyFont = async (v) => {
    set('font_family', v);
    document.documentElement.style.setProperty('--app-font', FONT_STACKS[v] || FONT_STACKS.pyidaungsu);
    try {
      // ဖောင့်သည် အသွင်အပြင် ဆက်တင်ဖြစ်သောကြောင့် password မလို
      await api.put('/api/settings', { font_family: v }, { skipGuard: true });
      toast(t('Font ပြောင်းပြီးပါပြီ — Admin ရော Website ရော ချက်ချင်း သက်ရောက်ပါပြီ'));
    } catch (e) { toast(e.message, 'error'); }
  };

  // ငွေပမာဏ ပြသယူနစ် (သိန်း / ကျပ်) — ရွေးတာနဲ့ တစ်စနစ်လုံး ချက်ချင်း သက်ရောက်ပြီး သိမ်းသည်
  const applyMoneyUnit = async (v) => {
    set('money_unit', v);
    setMoneyUnit(v);
    try {
      // ငွေပမာဏ ပြသယူနစ်သည် ဖော်ပြမှု ဆက်တင်ဖြစ်သောကြောင့် password မလို
      await api.put('/api/settings', { money_unit: v }, { skipGuard: true });
      toast(t('ငွေပမာဏ ယူနစ် ပြောင်းပြီးပါပြီ — Dashboard / ဇယား / ကတ်များ အကုန် ချက်ချင်း သက်ရောက်ပါပြီ'));
    } catch (e) { toast(e.message, 'error'); }
  };

  // Logo နောက်ခံအရောင် — ချက်ချင်း ကြိုကြည့်နိုင်ရန် CSS var ပါ ချက်ချင်းပြောင်းပေး
  const applyLogoBg = (v) => {
    set('logo_bg', v);
    document.documentElement.style.setProperty('--logo-bg', v || 'transparent');
  };

  // Logo ပုံသဏ္ဍာန် / အရွယ်အစား / padding — ချက်ချင်း ကြိုကြည့်နိုင်ရန် CSS var များကိုပါ ချက်ချင်းပြောင်းပေး
  const applyLogoStyle = (k, v) => {
    set(k, v);
    const root = document.documentElement;
    if (k === 'logo_shape') {
      root.style.setProperty('--logo-radius', v === 'circle' ? '50%' : v === 'square' ? '0px' : '22%');
    } else if (k === 'logo_size') {
      root.style.setProperty('--logo-size', `${parseFloat(v) || 40}px`);
    } else if (k === 'logo_padding') {
      root.style.setProperty('--logo-padding', `${Math.max(0, parseFloat(v) || 0)}px`);
    }
  };

  // item တစ်ခုခု ထည့်/ဖျက်လိုက်တိုင်း dd အရာဝတ္ထုထဲက စာရင်းတစ်ခုသာ ပြောင်း (ကျန်စာရင်းများ မပျက်စေရန်)
  const setDdList = (k, arr) => setDd((d) => ({ ...d, [k]: arr }));

  // dropdown စာရင်းများကို သိမ်း — JSON အဖြစ် settings ထဲ ထည့်ပြီး ချက်ချင်း သက်ရောက်စေသည်
  const saveDropdowns = async () => {
    try {
      await api.put('/api/settings', { dropdown_options: JSON.stringify(dd) });
      toast(t('Unit စာရင်းများ သိမ်းပြီးပါပြီ — ချက်ချင်း သက်ရောက်ပါပြီ'));
      refresh();
    } catch (e) { toast(e.message, 'error'); }
  };

  // Website အကျယ် — အသွင်အပြင် ဆက်တင်ဖြစ်သောကြောင့် password မလို — ရွေးတာနဲ့ ချက်ချင်း သိမ်း/သက်ရောက်
  const applySiteWidth = async (v) => {
    set('site_width', v);
    try {
      await api.put('/api/settings', { site_width: v }, { skipGuard: true });
      toast(t('Website အကျယ် ပြောင်းပြီးပါပြီ — Website မှာ ချက်ချင်း သက်ရောက်ပါပြီ'));
      refresh();
    } catch (e) { toast(e.message, 'error'); }
  };

  // 🔐 ကိုယ်ရေးအချက်အလက် မူဝါဒ စာမျက်နှာ (/privacy) ဖွင့်/ပိတ် — ချက်ချင်း သိမ်း/သက်ရောက်
  const applyPrivacyPage = async (on) => {
    const v = on ? '1' : '0';
    set('privacy_page_on', v);
    try {
      await api.put('/api/settings', { privacy_page_on: v }, { skipGuard: true });
      toast(on ? 'ကိုယ်ရေးအချက်အလက် မူဝါဒ စာမျက်နှာ ဖွင့်ပြီးပါပြီ — footer လင့် ပြန်ပေါ်ပါမည်' : 'ကိုယ်ရေးအချက်အလက် မူဝါဒ စာမျက်နှာ ပိတ်ပြီးပါပြီ — footer လင့် ဖျောက်ပြီး /privacy သည် မူလစာမျက်နှာသို့ ပြန်ညွှန်မည်');
      refresh();
    } catch (e) { toast(e.message, 'error'); }
  };

  // Water Glass Effect (macOS/iOS ပုံစံ) — အသွင်အပြင်ဆက်တင်ဖြစ်၍ password မလို — ဖွင့်/ပိတ် ချက်ချင်း သက်ရောက်သည်
  const applyGlassEffect = async (on) => {
    const v = on ? '1' : '0';
    set('glass_effect', v);
    // စနစ်ဆက်တင် ပြောင်းလိုက်လျှင် ကိုယ်ပိုင်ရွေးချယ်မှုကို ရှင်း — ပြောင်းမှု မမြင်ရဘဲ နေမည့် အခြေအနေ မဖြစ်စေရန်
    if (setPersonalGlass) setPersonalGlass(null);
    document.documentElement.classList.toggle('glass-mode', on);
    try {
      await api.put('/api/settings', { glass_effect: v }, { skipGuard: true });
      toast(on ? t('✨ Glass Effect ဖွင့်ပြီးပါပြီ — Login / Admin / Website / Modal များတွင် ချက်ချင်း သက်ရောက်ပါပြီ') : t('Glass Effect ပိတ်ပြီးပါပြီ'));
      refresh();
    } catch (e) { toast(e.message, 'error'); }
  };

  // Glass blur အား (px) — သိမ်းချက် (အသွင်အပြင်ဆက်တင်ဖြစ်၍ password မလို)
  const applyGlassBlur = async (v) => {
    set('glass_blur', v);
    document.documentElement.style.setProperty('--glass-blur', `${parseFloat(v) || 12}px`);
    try {
      await api.put('/api/settings', { glass_blur: String(parseFloat(v) || 12) }, { skipGuard: true });
      toast(t('Glass blur အား သိမ်းပြီးပါပြီ — ချက်ချင်း သက်ရောက်ပါပြီ'));
      refresh();
    } catch (e) { toast(e.message, 'error'); }
  };

  // Dark Mode (အမှောင်ပုံစံ) — အသွင်အပြင်ဆက်တင်ဖြစ်၍ password မလို — ဖွင့်/ပိတ် ချက်ချင်း သက်ရောက်သည်
  const applyDarkMode = async (on) => {
    const v = on ? '1' : '0';
    set('dark_mode', v);
    // စနစ်ဆက်တင် ပြောင်းလိုက်လျှင် ကိုယ်ပိုင်ရွေးချယ်မှုကို ရှင်း — ပြောင်းမှု မမြင်ရဘဲ နေမည့် အခြေအနေ မဖြစ်စေရန်
    if (setPersonalDark) setPersonalDark(null);
    document.documentElement.classList.toggle('dark-mode', on);
    try {
      await api.put('/api/settings', { dark_mode: v }, { skipGuard: true });
      toast(on ? t('🌙 Dark Mode ဖွင့်ပြီးပါပြီ — Admin ရော Website ရော ချက်ချင်း သက်ရောက်ပါပြီ') : t('Dark Mode ပိတ်ပြီးပါပြီ — မူလအလင်းပုံစံ ပြန်ဖြစ်ပါပြီ'));
      refresh();
    } catch (e) { toast(e.message, 'error'); }
  };

  // ဓာတ်ပုံ watermark ဖွင့်/ပိတ် — Website ပုံပြချိန် ထောင့်မှာ logo ပြ + Download ချိန်တွင် ဖိုင်ထဲ ထည့်
  // (upload ချိန်တွင် ဖိုင်ထဲ မရိုက်တော့ပါ — မူရင်းပုံ သန့်သန့် သိမ်းသည်)
  const applyWatermark = async (on) => {
    const v = on ? '1' : '0';
    set('photo_watermark', v);
    try {
      await api.put('/api/settings', { photo_watermark: v }, { skipGuard: true });
      toast(on ? t('💧 ဓာတ်ပုံ watermark ဖွင့်ပြီးပါပြီ — ပုံပြချိန်/Download ချိန်တွင် logo ပါမည်') : t('💧 ဓာတ်ပုံ watermark ပိတ်ပြီးပါပြီ — ပုံပြချိန်/Download ချိန်တွင် logo မပါတော့ပါ'));
      refresh();
    } catch (e) { toast(e.message, 'error'); }
  };

  return { settings, form, set, dd, setDdList, save, testEmail, uploadLogo, saveColors, applyThemeFromLogo, applyLogoColor, applyPreset, applyFont, applyMoneyUnit, applySiteWidth, applyPrivacyPage, applyGlassEffect, applyGlassBlur, applyDarkMode, applyWatermark, applyLogoBg, applyLogoStyle, saveDropdowns, saveMarkerColors, fileRef, logoColors, pwOpen, pwBusy, pwErr, pwVal, setPwVal, confirmPwSubmit, confirmPwCancel };
}

