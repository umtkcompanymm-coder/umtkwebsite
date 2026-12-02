// 🎨 Brand (Logo · ကုမ္ပဏီ) tab
import { api } from '../../../api.js';
import Modal from '../../../components/Modal.jsx';
import { PageSkeleton } from '../../../components/Skeleton.jsx';
import { isHex, deriveShades } from '../../../lib/theme.js';
import SocialLinks from '../../../components/SocialLinks.jsx';
import SearchableSelect from '../../../components/SearchableSelect.jsx';
import SocialEditor, { COMPANY_SOCIAL_ROWS, CONTACT_ROWS } from '../../../components/SocialEditor.jsx';
import { useLang } from '../../../context/LangContext.jsx';
import { useToast } from '../../../components/Toast.jsx'; // R12 — `toast(...)` ကို သုံးထားပါလျက် ယခင် မ import ရ
import { isFullSettings } from './settingsShared.js';
import { useBrandForm } from './useBrandForm.js';

export function BrandTab() {
  const { t } = useLang();
  const { toast } = useToast();
  const h = useBrandForm();
  const { settings, form, set, save, uploadLogo, saveColors, applyThemeFromLogo, applyLogoColor, applyWatermark, applyLogoBg, applyLogoStyle, fileRef, logoColors, pwOpen, pwBusy, pwErr, pwVal, setPwVal, confirmPwSubmit, confirmPwCancel } = h;
  if (!isFullSettings(settings)) return <PageSkeleton variant="form" />;

  return (
    <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', alignItems: 'start' }}>
      <div className="col" style={{ gap: 16 }}>
        <div className="card card-pad">
          <div className="card-title"><span className="s-icon">🏢</span>{t('ကုမ္ပဏီ အချက်အလက်')}</div>
          <div className="grid grid-2">
            <div className="field"><label>{t('ကုမ္ပဏီအမည်')}</label><input className="input" value={form.company_name || ''} onChange={(e) => set('company_name', e.target.value)} placeholder={t("ဥပမာ — မြစိမ်း အိမ်ခြံမြေ အကျိုးဆောင်")} /></div>
            <div className="field"><label>Tagline</label><input className="input" value={form.tagline || ''} onChange={(e) => set('tagline', e.target.value)} placeholder={t("ဥပမာ — ယုံကြည်စိတ်ချရသော အိမ်ခြံမြေဝန်ဆောင်မှု")} /></div>
          </div>
          {/* About စာသား — သီးသန့် "About စာမျက်နှာ" (sidebar → Website → About စာမျက်နှာ) တွင် စီမံသည် (ဤနေရာတွင် မပါ — နှစ်နေရာ ထပ်နေမှု ရှောင်ရန်) */}
          {/* Brand Hero — Website Home ရှေ့ဆုံးတွင် ကုမ္ပဏီအမည် + logo + tagline ထင်ရှားစွာ ပြရန် */}
          <label className="row" style={{ gap: 10, alignItems: 'center', marginTop: 14, cursor: 'pointer' }}>
            <input type="checkbox" checked={String(form.brand_hero) === '1'}
              onChange={(e) => set('brand_hero', e.target.checked ? '1' : '0')}
              style={{ width: 17, height: 17, accentColor: 'var(--brand)' }} />
            <span style={{ fontWeight: 600 }}>{t('🌟 Website ရှေ့ဆုံးတွင် ကုမ္ပဏီ brand ထင်ရှားစွာ ပြရန်')}</span>
          </label>
          <div className="hint mt-1">{t('ဖွင့်ထားလျှင် Home page ရဲ့ ထိပ်ဆုံးမှာ ကုမ္ပဏီအမည် + လိုဂို + tagline ကို ကြီးကြီးမားမား ပြသမည် (Customer View ဖြင့် ကြည့်၍ စစ်နိုင်သည်)')}</div>
        </div>

        <div className="card card-pad">
          <div className="card-title"><span className="s-icon">📞</span>{t('ဆက်သွယ်ရန် အချက်အလက်')}</div>
          <SocialEditor rows={CONTACT_ROWS} form={form} set={set} />
          <div className="hint mt-2">{t('ဖုန်းနံပါတ် ၃ လုံးအထိ ထည့်နိုင်သည် — ဖြည့်ထားသော နံပါတ်များသာ Website တွင် ပြမည်')}</div>
          <div className="hint mt-2">{t('Website (Customer View) မှာ ဤအချက်အလက်များကို ပြသပေးပါမည် — သိမ်းပြီးတာနဲ့ ချက်ချင်း အကျိုးသက်ရောက်သည်')}</div>
        </div>

        <div className="card card-pad">
          <div className="card-title"><span className="s-icon">🌐</span> {t('ဆိုရှယ်မီဒီယာ')}
            <span className="text-xs muted" style={{ fontWeight: 400, marginLeft: 8 }}>{t('— ဖြည့်ထားသည့် ချန်နယ်များသာ Website တွင် ပြမည်')}</span>
          </div>
          <SocialEditor rows={COMPANY_SOCIAL_ROWS} form={form} set={set} />

          {/* ဆိုရှယ်မီဒီယာ live preview — ရိုက်လိုက်တာနဲ့ Website footer ပုံစံ ချက်ချင်း မြင်ရမည် (သိမ်းစရာမလို) */}
          <div className="social-preview">
            <div className="social-preview-title">👁️ အကြိုကြည့်ရှုမှု — Website footer တွင် ဤအတိုင်း ပေါ်မည်
              <span className="text-xs muted" style={{ fontWeight: 400 }}>{t('(ဖြည့်လိုက်တာနဲ့ ချက်ချင်း ပြောင်းသည်)')}</span>
            </div>
            <div className="social-preview-body">
              <SocialLinks s={form} socialOnly />
              {!form.whatsapp && !form.viber && !form.telegram && !form.facebook && !form.instagram && !form.linkedin && !form.x && !form.tiktok && !form.youtube && !form.website && (
                <div className="text-xs muted">{t('ဘာမှ မထည့်ရသေးပါ — ချန်နယ်တစ်ခုခု ဖြည့်လိုက်တာနဲ့ ဤနေရာတွင် ပေါ်လာမည်')}</div>
              )}
            </div>
          </div>
        </div>

        <div className="card card-pad" style={{ border: '1px dashed var(--border-2)', background: 'var(--surface-2)' }}>
          <div className="row" style={{ gap: 10, justifyContent: 'space-between', flexWrap: 'wrap' }}>
            <div className="text-sm muted">{t('ကုမ္ပဏီ/ဆက်သွယ်ရန် ပြောင်းလဲမှုများကို သိမ်းရန်')}<span className="text-xs">{t('(🔒 စကားဝှက် ပြန်အတည်ပြုရန် လိုအပ်သည်)')}</span></div>
            <button className="btn btn-primary" onClick={() => save({ requirePassword: true })}>{t('💾 သိမ်းမည်')}</button>
          </div>
        </div>
      </div>

      {/* ကုမ္ပဏီ/ဆက်သွယ်ရန် သိမ်းရန် — password အတည်ပြုချက် (အမြဲ မေးသည်) */}
      <Modal open={pwOpen} onClose={confirmPwCancel} title={t("🔒 လုံခြုံရေး အတည်ပြုချန်")} size="sm">
        <div className="col" style={{ gap: 12 }}>
          <p className="text-sm muted">{t('ကုမ္ပဏီ/ဆက်သွယ်ရန် အချက်အလက် ပြောင်းလဲမှုကို သိမ်းရန် —')}<b>{t('သင့်စကားဝှက်')}</b>{t('ကို ပြန်ထည့်ပါ။ (မှတ်တမ်းအတွက် ဤလုပ်ဆောင်ချက်ကို မှတ်တမ်းတင်ပါမည်)')}</p>
          <form onSubmit={confirmPwSubmit}>
            <input className="input mono" type="password" autoFocus placeholder={t("စကားဝှက်")}
              value={pwVal} onChange={(e) => setPwVal(e.target.value)} autoComplete="current-password" />
            {pwErr && <div className="text-sm" style={{ color: 'var(--danger-readable)', marginTop: 8 }}>⚠️ {pwErr}</div>}
            <div className="row" style={{ gap: 8, marginTop: 16, justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-ghost" onClick={confirmPwCancel}>{t('မလုပ်တော့ပါ')}</button>
              <button type="submit" className="btn btn-primary" disabled={pwBusy}>{pwBusy ? t('စစ်နေသည်…') : t('✅ အတည်ပြုပြီး သိမ်းမည်')}</button>
            </div>
          </form>
        </div>
      </Modal>

      <div className="col" style={{ gap: 16 }}>
        <div className="card card-pad">
          <div className="card-title"><span className="s-icon">🎨</span>{t('အမှတ်တံဆိပ် (Logo & အရောင်)')}</div>
          <div className="row mb-3" style={{ gap: 14 }}>
            <div className="login-logo" style={{ margin: 0, boxShadow: 'var(--shadow-sm)', border: '1px solid var(--border)' }}>
              {form.logo ? <img src={form.logo} alt="logo" /> : <img src="/icons/umtk-logo.png" alt="UMTK Real Estate" />}
            </div>
            <div className="col" style={{ alignItems: 'flex-start' }}>
              <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                <button className="btn btn-outline btn-sm" onClick={() => fileRef.current?.click()}>{t('လိုဂို အသစ် တင်ရန်')}</button>
                <button className="btn btn-accent btn-sm" onClick={applyThemeFromLogo} title={t("လိုဂိုထဲက အရောင်တွေကို ဖတ်ပြီး Theme ချိန်ပေးမည်")}>
                  🎨 Logo မှ အရောင်ယူမည်
                </button>
              </div>
              <input ref={fileRef} type="file" hidden accept="image/*" onChange={(e) => e.target.files[0] && uploadLogo(e.target.files[0])} />
              <span className="text-xs muted">{t('PNG/JPG/SVG — သေးသေးလေး သုံးပါ')}</span>
            </div>
          </div>

          {/* Logo မှ ရှာတွေ့သော အရောင်များ — နှိပ်ရုံဖြင့် Theme ချိန်နိုင် */}
          {logoColors && (
            <div className="logo-swatches">
              <div className="logo-swatches-title">{t('🎨 Logo မှ ရှာတွေ့သော အရောင်များ — နှိပ်ရုံဖြင့် Theme ချိန်မည်')}</div>
              <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                <button className="swatch-btn" onClick={() => applyLogoColor(logoColors.primary, 'primary')}
                  title={`အဓိကအရောင်အဖြစ် သုံးမည် — ${logoColors.primary}`}>
                  <span className="swatch" style={{ background: logoColors.primary }} />
                  <span className="swatch-label">{t('အဓိက')}</span>
                  <span className="swatch-hex mono">{logoColors.primary}</span>
                </button>
                <button className="swatch-btn" onClick={() => applyLogoColor(logoColors.accent, 'accent')}
                  title={`အထူးအရောင်အဖြစ် သုံးမည် — ${logoColors.accent}`}>
                  <span className="swatch" style={{ background: logoColors.accent }} />
                  <span className="swatch-label">{t('အထူး')}</span>
                  <span className="swatch-hex mono">{logoColors.accent}</span>
                </button>
                {['100', '600', '700', '800'].map((sh) => {
                  const c = deriveShades(logoColors.primary)[sh];
                  return (
                    <button key={sh} className="swatch-btn" onClick={() => applyLogoColor(c, 'primary')}
                      title={`အဓိက၏ ${sh === '100' ? t('ဖျော့သောအရောင်') : t('ရင့်သောအရောင်')} — ${c}`}>
                      <span className="swatch" style={{ background: c }} />
                      <span className="swatch-label">{sh === '100' ? t('ဖျော့') : sh === '600' ? t('သာမန်') : sh === '700' ? t('ရင့်') : t('အရင့်')}</span>
                      <span className="swatch-hex mono">{c}</span>
                    </button>
                  );
                })}
              </div>
              <div className="hint" style={{ marginTop: 8 }}>{t('Logo တင်ခြင်းက Theme အရောင် မပြောင်းပါ — အရောင်ချိန်းလိုလျှင် ဤ swatch များ သို့မဟုတ် အပေါ်က "🎨 Logo မှ အရောင်ယူမည်" ခလုတ်ကို နှိပ်မှသာ ချိန်းမည်')}</div>
            </div>
          )}

          <div className="field" style={{ marginTop: 14 }}>
            <label>{t('Logo နောက်ခံအရောင် (transparent PNG အတွက်)')}</label>
            <div className="row" style={{ gap: 8 }}>
              <input type="color" value={isHex(form.logo_bg) ? form.logo_bg : '#ffffff'}
                onChange={(e) => applyLogoBg(e.target.value)} style={{ width: 48, height: 36, border: '1px solid var(--border)', borderRadius: 8, cursor: 'pointer' }} aria-label={t('Logo နောက်ခံအရောင်')} />
              <input className="input" value={form.logo_bg || ''} onChange={(e) => applyLogoBg(e.target.value)} placeholder="#ffffff" />
              <button className="btn btn-outline btn-sm" style={{ whiteSpace: 'nowrap' }}
                onClick={() => applyLogoBg('')} title={t("နောက်ခံမထားပါ — ပွင့်လင်းသွားမည်")}>
                Transparent
              </button>
            </div>
            <div className="hint">{t('Logo က background ပွင့်လင်းနေလျှင် ဤအရောင်ကို နောက်ခံထားပေးမည် — Admin, Login, Website, PDF အကုန်သက်ရောက်သည် (ချက်ချင်း ကြိုကြည့်နိုင်ပြီး "သိမ်းမည်" နှိပ်မှ သိမ်းသည်)')}</div>
          </div>

          <div className="grid grid-2">
            <div className="field">
              <label>{t('Logo ပုံသဏ္ဍာန်')}</label>
              <SearchableSelect options={[{ value: 'rounded', label: t('အနားဝိုင်း (Rounded)') }, { value: 'square', label: t('စတုရန်း (Square)') }, { value: 'circle', label: t('စက်ဝိုင်း (Circle)') }]} value={form.logo_shape || 'rounded'} onChange={(v) => applyLogoStyle('logo_shape', v)} placeholder={t("Logo ပုံသဏ္ဍာန်")} />
            </div>
            <div className="field">
              <label>{t('Logo + ကုမ္ပဏီအမည် + Tagline ချိန်ညှိမှု (Alignment)')}</label>               <SearchableSelect options={[{ value: 'left', label: t('ဘယ်ဘက် (Left)') }, { value: 'center', label: t('အလယ် (Center)') }]} value={form.brand_align || 'center'} onChange={(v) => { set('brand_align', v); const c = v === 'center'; document.documentElement.style.setProperty('--brand-align', c ? 'center' : 'flex-start'); document.documentElement.style.setProperty('--brand-align-text', c ? 'center' : 'left'); }} placeholder={t("ချိန်ညှိမှု")} />
              <div className="hint">{t('Sidebar မှာ ကုမ္ပဏီအမှတ်တံဆိပ် (logo + အမည် + tagline) ၏ ချိန်ညှိမှု — font အရွယ် ကြီးလဲ မလွဲအောင် column ပုံစံ ဖြစ်သည် (Login ကတ်ကတော့ အလယ်တည့်တည့် အတိုင်းပဲ)')}</div>
            </div>
            <div className="field">
              <label>{t('Logo အရွယ်အစား:')}<b>{parseFloat(form.logo_size) || 40}px</b></label>
              <input type="range" min="24" max="120" step="2" value={parseFloat(form.logo_size) || 40}
                onChange={(e) => applyLogoStyle('logo_size', e.target.value)} style={{ width: '100%' }} aria-label={t('Logo အရွယ်အစား')} />
            </div>
            <div className="field">
              <label>{t('Logo အတွင်း Padding:')}<b>{Math.max(0, parseFloat(form.logo_padding) || 0)}px</b></label>
              <input type="range" min="0" max="40" step="1" value={Math.max(0, parseFloat(form.logo_padding) || 0)}
                onChange={(e) => applyLogoStyle('logo_padding', e.target.value)} style={{ width: '100%' }} aria-label={t('Logo အတွင်း Padding')} />
            </div>
          </div>
          <div className="hint">{t('ပုံသဏ္ဍာန်/အရွယ်အစား/padding ပြောင်းတာနဲ့ Admin (sidebar + login) ရော Website (အပေါ်ဘား + ဆက်သွယ်ရန်) ရော PDF မှာပါ ချက်ချင်း သက်ရောက်သည် — "သိမ်းမည်" နှိပ်မှ သိမ်းသည်')}</div>
        </div>

        <div className="card card-pad">
          <div className="card-title"><span className="s-icon">💧</span>{t('ဓာတ်ပုံ Watermark')}</div>
          <label className="row" style={{ gap: 8, cursor: 'pointer', alignItems: 'center' }}>
            <input type="checkbox" checked={String(form.photo_watermark ?? '1') !== '0'}
              onChange={(e) => applyWatermark(e.target.checked)} style={{ width: 17, height: 17, accentColor: 'var(--brand)' }} />
            <b>{t('Company Logo watermark — ပုံပြ + Download ချိန်တွင် ထည့်ရန်')}</b>
          </label>
          <div className="hint" style={{ marginTop: 6 }}>{t('တင်ထားသော မူရင်းပုံသည် သန့်ရှင်းနေသည် — Website ပုံပြချိန် ထောင့်မှာ logo ပြ + Download ဆွဲချိန်တွင် ဖိုင်ထဲ ထည့်ပေးမည် (Banner စသည်ဖြင့် logo ဖြတ်မခံရအောင်) · Download အောက်ခြေ contact strip ၏ စာလုံးအရွယ်နှင့် နောက်ခံထူမှုကို အောက်နားက "PDF Watermark" slider များက အတူ ချိန်ပေးသည်')}</div>
          {/* ထောင့် logo watermark ၏ ထူမှု — Download ဖိုင်ထဲ ရိုက်တဲ့ အပေါ်ညာဘက်ထောင့် logo ကို ချိန်သည် */}
          <div className="row" style={{ gap: 18, marginTop: 12, flexWrap: 'wrap', alignItems: 'center' }}>
            <label className="col" style={{ gap: 4, alignItems: 'flex-start' }}>
              <span className="text-sm" style={{ fontWeight: 600 }}>{t('ထောင့် Logo ထူမှု — Download (Opacity)')}</span>
              <div className="row" style={{ gap: 8, alignItems: 'center' }}>
                <input type="range" min="10" max="100" step="1"
                  value={Math.round((parseFloat(form.photo_watermark_opacity) || 100) * 100)}
                  onChange={(e) => {
                    const v = (Number(e.target.value) / 100).toFixed(2);
                    set('photo_watermark_opacity', v);
                    api.put('/api/settings', { photo_watermark_opacity: v }, { skipGuard: true }).catch(() => {});
                  }}
                  style={{ width: 140, accentColor: 'var(--brand)' }} aria-label={t('ထောင့် Logo ထူမှု (Download)')} />
                <span className="mono text-sm">{Math.round((parseFloat(form.photo_watermark_opacity) || 100) * 100)}%</span>
              </div>
            </label>
          </div>
          <div className="hint" style={{ marginTop: 6 }}>{t('📸 Photo download ၏ အပေါ်ညာဘက်ထောင့် logo watermark ထူမှုကို ဤ slider ဖြင့် ချိန်သည် (100% = မူလပုံစံ) — Website ပေါ်က အပေါ်ယံ logo ပြပုံကို မပြောင်းပါ')}</div>
        </div>

        <div className="card card-pad">
          <div className="card-title"><span className="s-icon">📄</span>{t('PDF Watermark')}</div>
          <label className="row" style={{ gap: 8, cursor: 'pointer', alignItems: 'center' }}>
            <input type="checkbox" checked={String(form.pdf_watermark ?? '1') !== '0'}
              onChange={(e) => {
                const v = e.target.checked ? '1' : '0';
                set('pdf_watermark', v);
                api.put('/api/settings', { pdf_watermark: v }, { skipGuard: true }).catch(() => {});
                toast(e.target.checked ? t('📄 PDF watermark ဖွင့်ပြီးပါပြီ') : t('📄 PDF watermark ပိတ်ပြီးပါပြီ'));
              }} style={{ width: 17, height: 17, accentColor: 'var(--brand)' }} />
            <b>{t('PDF ဖိုင်တင်သည့်အခါ Company Logo + Name watermark ထည့်ရန်')}</b>
          </label>
          <div className="hint" style={{ marginTop: 6 }}>{t('PDF ဖိုင်အသစ်တင်တိုင်း စာမျက်နှာတိုင်းတွင် Company Logo + Name watermark ပါသွားမည် — အတုလုပ်ခြင်းကို ကာကွယ်ရန်')}</div>

          {/* Watermark အား — opacity / font size / diagonal သိပ်မှု */}
          <div className="row" style={{ gap: 18, marginTop: 12, flexWrap: 'wrap', alignItems: 'center' }}>
            <label className="col" style={{ gap: 4, alignItems: 'flex-start' }}>
              <span className="text-sm" style={{ fontWeight: 600 }}>{t('အမှတ်အသား ထူမှု (Opacity)')}</span>
              <div className="row" style={{ gap: 8, alignItems: 'center' }}>
                <input type="range" min="5" max="30" step="1"
                  value={Math.round((parseFloat(form.pdf_watermark_opacity) || 14) * 100)}
                  onChange={(e) => {
                    const v = (Number(e.target.value) / 100).toFixed(2);
                    set('pdf_watermark_opacity', v);
                    api.put('/api/settings', { pdf_watermark_opacity: v }, { skipGuard: true }).catch(() => {});
                  }}
                  style={{ width: 140, accentColor: 'var(--brand)' }} />
                <span className="mono text-sm">{Math.round((parseFloat(form.pdf_watermark_opacity) || 14) * 100)}%</span>
              </div>
            </label>
            <label className="col" style={{ gap: 4, alignItems: 'flex-start' }}>
              <span className="text-sm" style={{ fontWeight: 600 }}>{t('စာလုံးအရွယ် (pt)')}</span>
              <input type="number" min="36" max="90"
                value={parseFloat(form.pdf_watermark_font) || 56}
                onChange={(e) => {
                  const v = String(Number(e.target.value) || 56);
                  set('pdf_watermark_font', v);
                  api.put('/api/settings', { pdf_watermark_font: v }, { skipGuard: true }).catch(() => {});
                }}
                style={{ width: 80 }} />
            </label>
            <label className="col" style={{ gap: 4, alignItems: 'flex-start' }}>
              <span className="text-sm" style={{ fontWeight: 600 }}>{t('အကြားအကွာ (pt — သေးလေ သိပ်လေ)')}</span>
              <input type="number" min="80" max="260" step="10"
                value={parseFloat(form.pdf_watermark_spacing) || 140}
                onChange={(e) => {
                  const v = String(Number(e.target.value) || 140);
                  set('pdf_watermark_spacing', v);
                  api.put('/api/settings', { pdf_watermark_spacing: v }, { skipGuard: true }).catch(() => {});
                }}
                style={{ width: 90 }} />
            </label>
          </div>
          <div className="hint" style={{ marginTop: 8 }}>{t('📸 Photo download ၏ အောက်ခြေ contact strip — စာလုံးအရွယ် နှင့် နောက်ခံ band ထူမှု — ကိုလည်း ဤ slider များဖြင့် ချိန်ပေးသည် (56pt + 14% = မူလ ပုံစံ)')}</div>

          {/* 👁 Live နမူနာ ကြိုကြည့် — watermark slider တစ်ခုခု ပြောင်းသည်နှင့် ဤပုံက update ဖြစ်သည်
              (download အစစ်နှင့် တူညီသော server pipeline — /api/public/photo-watermark-preview) */}
          <div style={{ marginTop: 12 }}>
            <div className="row" style={{ gap: 8, alignItems: 'center', marginBottom: 6, flexWrap: 'wrap' }}>
              <span className="text-sm" style={{ fontWeight: 600 }}>{t('👁 နမူနာ ကြိုကြည့်ရန် (Live)')}</span>
              <span className="text-sm muted">{t('ဤ slider များကို ချိန်သည်နှင့် ချက်ချင်း update — Photo Download ဖိုင်ထဲ ရမည့် ပုံစံအတိုင်း')}</span>
            </div>
            <div style={{ position: 'relative', borderRadius: 10, overflow: 'hidden', border: '1px solid var(--border)' }}>
              <img
                src={`/api/public/photo-watermark-preview?v=${encodeURIComponent([String(form.photo_watermark ?? '1'), form.photo_watermark_opacity || '1', form.pdf_watermark_font || '56', form.pdf_watermark_opacity || '0.14', form.logo || ''].join('|'))}`}
                alt={t('နမူနာ watermark ကြိုကြည့်')}
                style={{ width: '100%', height: 'auto', display: 'block', background: '#0f172a' }}
              />
            </div>
          </div>
        </div>

        <div className="card card-pad">
          <div className="card-title"><span className="s-icon">👁️</span>{t('နမူနာ အကြိုကြည့်ရန်')}</div>
          <div style={{ background: 'var(--bg)', borderRadius: 10, padding: 16 }}>
            <div className="badge badge-available">{t('ရောင်းရန်')}</div>
            <div className="mt-2 bold">{t('ဗဟန်းမြို့နယ် မြေကွက် အရောင်း')}</div>
            <div className="text-sm text-2">{t('မြို့နယ်: ဗဟန်း · ဧက ၀.၅')}</div>
            <div className="mt-2" style={{ color: 'var(--brand-600)', fontWeight: 800 }}>{t('၃၅ သိန်း')}</div>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ---------------- Theme (User အလိုက် ကိုယ်ပိုင် Theme + စနစ် Theme) ---------------- */
// Theme tab ကို အားလုံးမြင်ရသည် — User တိုင်း ကိုယ်ပိုင် Theme ချိန်နိုင်ရန်
