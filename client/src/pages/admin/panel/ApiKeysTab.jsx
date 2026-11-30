// 🔑 API Keys / ချိတ်ဆက်မှုများ hub
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../../api.js';
import { useToast } from '../../../components/Toast.jsx';
import { useConfirm } from '../../../components/ConfirmDialog.jsx';
import { PageSkeleton } from '../../../components/Skeleton.jsx';
import { useAuth } from '../../../context/AuthContext.jsx';
import { useSettings } from '../../../context/SettingsContext.jsx';
import SearchableSelect from '../../../components/SearchableSelect.jsx';
import { useLang } from '../../../context/LangContext.jsx';
import { isAdminRole } from '../../../../../shared/roles.js';
import { isFullSettings } from './settingsShared.js';

const HUB_SECRETS = ['gemini_api_key', 'groq_api_key', 'openrouter_api_key', 'tg_token', 'smtp_pass', 'mail_api_key', 'mega_password', 'google_maps_api_key'];
const HUB_CLEAR = '__CLEAR__';

export function ApiKeysTab() {
  const { t } = useLang();
  const { toast } = useToast();
  const confirm = useConfirm();
  const navigate = useNavigate();
  const { settings, refresh } = useSettings();
  // ⚠️ server ကဲ့သို့ — secret များကို admin (role='admin') ကိုသာ ပြန်ပေးသည်။
  // settings.manage ရှိသော admin-မဟုတ်သူ (manager) အတွက် value များ ဗလာ ပြန်လာမည် — ထိုအခါ
  // badge ကို "မသတ်မှတ်ရသေး" ဟု မှားမပြရ (🔒 Admin သာ မြင်ရ) ဟု ပြသည်
  const { user } = useAuth();
  // 🔐 `admin` တစ်ခုတည်း မဟုတ်ဘဲ superadmin လည်း secrets မြင်ရသည် (server က isAdminRole ဖြင့် ပေးသည်)
  const seer = isAdminRole(user?.role);
  // 🔐 Telegram bot token ကို Super Admin သာ ပြောင်းနိုင်သည် (server က PUT တွင် တိတ်ဆိတ်စွာ ဖယ်သည်)
  const isSuperadmin = user?.role === 'superadmin';
  const [open, setOpen] = useState('gemini');
  const [busy, setBusy] = useState('');
  // ဖောင်တန်ဖိုးများ — secret များ အတွက် ရိုက်ထားသည့် တန်ဖိုးသာ (သိမ်းထားပြီးသား တန်ဖိုး မပါ)
  const [vals, setVals] = useState({});
  const [typed, setTyped] = useState({}); // secret တစ်ခုကို လက်ရှိ ရိုက်ထားသည်/မထား
  if (!isFullSettings(settings)) return <PageSkeleton variant="form" />;

  const stored = (k) => String(settings?.[k] ?? '').trim();
  // 🔐 သိမ်းထားပြီး/မပြီး — Telegram token ကို server က plaintext မပေးတော့သဖြင့် `tg_token_set` flag ဖြင့် စစ်သည်
  // (သာမန် admin အတွက် `tg_token` သည် '' ဖြစ်သဖြင့် `stored()` ဖြင့် badge မှား ဖြစ်မည်)
  const hasStored = (k) => (k === 'tg_token' ? String(settings?.tg_token_set ?? '') === '1' : !!stored(k));
  // non-secret အကွက်များ — settings မှ ကြိုဖြည့် · secret များ — ရိုက်ထားသည့် တန်ဖိုးသာ
  const val = (f) => (vals[f.k] !== undefined ? vals[f.k] : (f.secret ? '' : stored(f.k)));
  const onChangeField = (f, v) => {
    setVals((s) => ({ ...s, [f.k]: v }));
    if (f.secret) setTyped((s) => ({ ...s, [f.k]: true }));
  };

  // ဤ integration အတွက် ပို့မည့် body — secret မရိုက်လျှင် ထို key ကို လုံးဝ မပါစေ (သိမ်းထားပြီးသား မထိစေရ)
  // ရိုက်ပြီး ပြန်ဖျက်လိုက်သူ (ဗလာ) ကို "မပြောင်း" ဟု ယူသည် — ရှင်းလိုလျှင် "🗑 ရှင်းမည်" ကို သီးသန့် နှိပ်ရမည်
  const groupBody = (g) => {
    const body = {};
    for (const f of g.fields) {
      if (f.secret) {
        if (!typed[f.k]) continue;
        const v = String(vals[f.k] ?? '').trim();
        if (v === '') continue;
        body[f.k] = v;
      } else {
        body[f.k] = String(val(f)).trim();
      }
    }
    return body;
  };

  // သိမ်းထားပြီးသား secret ကို ရှင်းခြင်း (__CLEAR__ sentinel) — ဗလာ ပို့ခြင်းနှင့် မတူ
  const clearSecret = async (g, f) => {
    if (!(await confirm({ title: t('သိမ်းထားပြီးသား တန်ဖိုးကို ရှင်းမည်လား?'), message: `${f.label}\n${t('ဖျက်ပြီးလျှင် ဤဆက်တင်ကို ပြန်သတ်မှတ်ရမည်')}`, danger: true, okText: t('ရှင်းမည်') }))) return;
    setBusy('save:' + g.key);
    try {
      await api.put('/api/settings', { [f.k]: HUB_CLEAR }, { skipGuard: true });
      toast(t('ရှင်းပြီးပါပြီ — ဤဆက်တင် ပြန်လည် သတ်မှတ်ရန် လိုအပ်ပါသည်'));
      setTyped((s) => { const n = { ...s }; delete n[f.k]; return n; });
      setVals((s) => { const n = { ...s }; delete n[f.k]; return n; });
      refresh();
    } catch (e) { toast(e.message, 'error'); }
    finally { setBusy(''); }
  };

  const saveGroup = async (g) => {
    const body = groupBody(g);
    const hasSecret = Object.keys(body).some((k) => HUB_SECRETS.includes(k));
    if (!Object.keys(body).length) { toast(t('ပြောင်းလဲမှု မရှိပါ — တန်ဖိုး ရိုက်ပြီးမှ သိမ်းပါ'), 'warning'); return; }
    if (hasSecret && !(await confirm({ title: t('Secret (key/password) ပြောင်းလဲမှုကို သိမ်းမည်လား?'), message: t('သိမ်းပြီးလျှင် ချက်ချင်း သက်ရောက်သည် — မှန်ကန်ကြောင်း အတည်ပြုပါ'), okText: t('သိမ်းမည်') }))) return;
    setBusy('save:' + g.key);
    try {
      const res = await api.put('/api/settings', body, { skipGuard: true });
      const warn = res?.telegramWebhook && !res.telegramWebhook.ok ? ` — ⚠️ Telegram webhook: ${res.telegramWebhook.error}` : '';
      toast(t('✅ သိမ်းပြီးပါပြီ — restart မလိုဘဲ ချက်ချင်း သက်ရောက်သည်') + warn, warn ? 'warning' : 'success');
      // ရိုက်ထားသော secret များကို ရှင်းလိုက် (သိမ်းပြီးသားဆို badge က ပြမည်)
      setTyped((s) => { const n = { ...s }; for (const f of g.fields) if (f.secret) delete n[f.k]; return n; });
      setVals((s) => { const n = { ...s }; for (const f of g.fields) if (f.secret) delete n[f.k]; return n; });
      refresh();
    } catch (e) { toast(e.message, 'error'); }
    finally { setBusy(''); }
  };

  const testGroup = async (g) => {
    if (!g.test) return;
    setBusy('test:' + g.key);
    try {
      let res = null;
      if (g.test === 'ai') {
        // 🤖 provider တစ်ခုချင်း — server (testProvider) က ပေးပို့ထားသော key/model ဖြင့် စမ်းသည်
        const b = { provider: g.key };
        for (const f of g.fields) {
          if (f.secret) { if (typed[f.k]) b.api_key = String(vals[f.k] || '').trim(); }
          else b.model = String(val(f) || '').trim() || undefined;
        }
        res = await api.post('/api/settings/test-ai-provider', b);
      } else if (g.test === 'gemini') {
        res = await api.post('/api/settings/test-gemini', {
          gemini_api_key: typed.gemini_api_key ? String(vals.gemini_api_key || '').trim() : undefined,
          gemini_model: String(val({ k: 'gemini_model', secret: false }) || '').trim() || undefined,
        });
      } else if (g.test === 'telegram') {
        res = await api.post('/api/settings/test-telegram', {
          tg_token: typed.tg_token ? String(vals.tg_token || '').trim() : undefined,
          tg_chat_id: String(val({ k: 'tg_chat_id', secret: false }) || '').trim(),
        });
      } else if (g.test === 'email') {
        const b = {};
        for (const f of g.fields) {
          if (f.secret) { if (typed[f.k]) b[f.k] = String(vals[f.k] || '').trim(); }
          else b[f.k] = String(val(f) || '').trim();
        }
        res = await api.post('/api/settings/test-email', b); // server က သိမ်းထားပြီးသား secret နှင့် ပေါင်းစမ်းသည်
      } else if (g.test === 'mega') {
        res = await api.post('/api/settings/test-mega', {
          mega_email: String(val({ k: 'mega_email', secret: false }) || '').trim(),
          mega_password: typed.mega_password ? String(vals.mega_password || '').trim() : undefined,
        });
      }
      toast(res?.message || t('✅ စမ်းသပ်မှု အောင်မြင်ပါပြီ'));
    } catch (e) { toast(e.message, 'error'); }
    finally { setBusy(''); }
  };

  const fieldInput = (f) => {
    if (f.select) {
      return <SearchableSelect options={f.select} value={val(f)} onChange={(v) => onChangeField(f, v)} placeholder={t(f.label)} />;
    }
    if (f.secret) {
      const has = hasStored(f.k);
      // 🔐 Super Admin သာ ပြောင်းနိုင်သည့် field (ယခု — Telegram bot token) — အခြားသူအတွက် ပိတ်ထား
      const locked = f.superadminOnly && !isSuperadmin;
      return (
        <input type="password" className="input mono" value={vals[f.k] || ''} onChange={(e) => onChangeField(f, e.target.value)}
          disabled={locked}
          placeholder={locked ? t('Super Admin သာ ပြောင်းနိုင်သည်') : has ? '•••••••• (သိမ်းပြီး — ပြောင်းလိုမှ ရိုက်ပါ)' : (f.placeholder || '••••••••')} autoComplete="new-password" />
      );
    }
    return <input className="input mono" value={val(f)} onChange={(e) => onChangeField(f, e.target.value)} placeholder={f.placeholder || ''} />;
  };

  // Row တစ်ခုချင်း — ဖွင့်လျှင် အကွက်များ + စမ်း/သိမ်း/အပြည့်အစုံ link
  const row = (g) => {
    const isOpen = open === g.key;
    // badge — integration အလိုက် "သတ်မှတ်ပြီး/မသတ်မှတ်ရသေး"။ အချို့ group (ဥပမာ Email) သည်
    // secret တစ်ခုတည်း မဟုတ်ဘဲ ရွေးထားသည့် ပို့ပေးနည်း (SMTP ⇄ Mail API) အလိုက် တွက်ရသည်
    // (2026-09-29 ပြဿနာ: Gmail/SMTP သာ ထည့်ထားသူကို `mail_api_key` ဗလာဖြင့် "မသတ်မှတ်ရသေး" ဟု မှားပြခဲ့သည်)
    const ready = typeof g.ready === 'function' ? g.ready(stored) : !!stored(g.secretKey);
    const TestIcon = { gemini: '🤖', ai: '🔀', telegram: '💬', email: '📧', mega: '☁️' }[g.test] || '🔌';
    return (
      <div key={g.key} style={{ border: '1px solid var(--border)', borderRadius: 10, overflow: 'hidden' }}>
        <button type="button" onClick={() => setOpen(isOpen ? '' : g.key)} className="row-between"
          style={{ width: '100%', gap: 10, padding: '10px 12px', background: 'transparent', border: 'none', cursor: 'pointer', textAlign: 'left' }}>
          <div className="col" style={{ gap: 2, minWidth: 0, flex: 1 }}>
            <span className="text-sm bold">{g.icon} {g.name}
              {!seer
                ? <span className="badge" style={{ marginLeft: 8 }}>{t('🔒 Admin သာ မြင်ရ')}</span>
                : ready
                  ? <span className="badge badge-available" style={{ marginLeft: 8 }}>{t('✅ သတ်မှတ်ပြီး')}</span>
                  : <span className="badge badge-withdrawn" style={{ marginLeft: 8 }}>{t('⚠️ မသတ်မှတ်ရသေး')}</span>}
            </span>
            <span className="text-xs muted">{g.use}</span>
          </div>
          <span className="text-xs muted" style={{ whiteSpace: 'nowrap' }}>{isOpen ? t('ပိတ် ↑') : t('ဖွင့် ▾')}</span>
        </button>
        {isOpen && (
          <div style={{ padding: '4px 12px 12px', borderTop: '1px solid var(--border)' }}>
            {g.note && <div className="text-xs" style={{ margin: '10px 0', padding: '8px 10px', border: '1px dashed var(--border-2)', borderRadius: 8, background: 'var(--surface)' }}>{g.note}</div>}
            {/* 🔧 အင်္ဂါရပ် ဖွင့်/ပိတ် — checkbox ဖြင့် ချက်ချင်း သိမ်း (PUT တစ်ခုချင်း) */}
            {g.toggles && (
              <div className="col" style={{ gap: 6, marginTop: 10 }}>
                <div className="text-xs muted">🔧 {t('အင်္ဂါရပ်များ ဖွင့်/ပိတ် — tick ဖြုတ်/ထည့်လျှင် ချက်ချင်း သက်ရောက်သည်')}</div>
                {g.toggles.map((tg) => (
                  <label key={tg.k} className="row" style={{ gap: 8, alignItems: 'center', cursor: 'pointer', border: '1px solid var(--border)', borderRadius: 8, padding: '8px 10px', background: 'var(--surface-2)' }}>
                    <input type="checkbox" checked={stored(tg.k) === '1'} disabled={busy === 'tgl:' + tg.k}
                      onChange={(e) => tgl(g, tg, e.target.checked)} style={{ width: 16, height: 16, accentColor: 'var(--brand)', cursor: 'pointer', flexShrink: 0 }} />
                    <span className="text-sm" style={{ flex: 1, minWidth: 0 }}><b>{t(tg.label)}</b>{tg.hint ? <span className="text-xs muted"> — {t(tg.hint)}</span> : null}</span>
                    {busy === 'tgl:' + tg.k && <span className="text-xs muted">{t('သိမ်းနေသည်…')}</span>}
                  </label>
                ))}
              </div>
            )}
            <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', marginTop: 10 }}>
              {g.fields.map((f) => (
                <div className="field" key={f.k}>
                  <label>{t(f.label)}{f.secret && hasStored(f.k) ? <span className="text-xs muted"> — {t('သိမ်းထားပြီး')}</span> : null}</label>
                  <div className="row" style={{ gap: 8 }}>
                    {fieldInput(f)}
                    {f.secret && hasStored(f.k) && !typed[f.k] && !(f.superadminOnly && !isSuperadmin) && (
                      <button className="btn btn-outline" type="button" disabled={busy === 'save:' + g.key}
                        title={t('သိမ်းထားပြီးသား တန်ဖိုးကို ရှင်းမည်')} onClick={() => clearSecret(g, f)}>🗑</button>
                    )}
                  </div>
                  {f.hint && <div className="hint">{t(f.hint)}</div>}
                  {/* 🔐 သာမန် admin သည် token ကို မမြင်ရ/မပြောင်းနိုင် — အကြောင်းရင်း ရှင်းပြရန် */}
                  {f.superadminOnly && !isSuperadmin && (
                    <div className="hint">🔒 {t('Super Admin သာ ပြောင်းနိုင်သည်')}</div>
                  )}
                </div>
              ))}
            </div>
            <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
              {g.test && (
                <button className="btn btn-outline" disabled={busy === 'test:' + g.key} onClick={() => testGroup(g)}>
                  {busy === 'test:' + g.key ? t('စမ်းနေသည်…') : `${TestIcon} ${t('စမ်းသပ်မည်')}`}
                </button>
              )}
              <button className="btn btn-primary" disabled={busy === 'save:' + g.key || !typedSecretAny(g)} onClick={() => saveGroup(g)}>
                {busy === 'save:' + g.key ? t('သိမ်းနေသည်…') : '💾 ' + t('သိမ်းမည်')}
              </button>
              {g.link && (
                <button className="btn btn-outline" onClick={() => navigate(g.link.to)}>📍 {g.link.label}</button>
              )}
            </div>
          </div>
        )}
      </div>
    );
  };

  // အင်္ဂါရပ် ဖွင့်/ပိတ် — checkbox တစ်ခုချင်း ချက်ချင်း သိမ်း (integration တစ်ခုစီ အတွက် ခလုတ် သပ်သပ် မနှိပ်ရတော့ပါ)
  const tgl = async (g, tg, on) => {
    setBusy('tgl:' + tg.k);
    try {
      await api.put('/api/settings', { [tg.k]: on ? '1' : '0' }, { skipGuard: true });
      toast(`${t('✅ သိမ်းပြီးပါပြီ — restart မလိုဘဲ ချက်ချင်း သက်ရောက်သည်')}`);
      refresh();
    } catch (e) { toast(e.message, 'error'); }
    finally { setBusy(''); }
  };

  // အနည်းဆုံး တစ်ကွက် ပြောင်းထားမှ သိမ်း/ဖျက် ခလုတ် အလုပ်လုပ်စေရန်
  function typedSecretAny(g) {
    return g.fields.some((f) => (f.secret ? typed[f.k] : String(val(f)) !== stored(f.k)));
  }

  const GROUPS = [
    {
      // 🤖 Provider အစဉ် (failover) — အရှေ့က provider က အမှန်တကယ်ဖြစ်ပြီး မရသေး/မခေါ်နိုင်လျှင် နောက်တစ်ခုသို့ အလိုအလျောက်
      key: 'chain', icon: '🔀', name: t('AI — Provider အစဉ် (failover)'),
      // secret မဟုတ် — server က default ပေးထားသဖြင့် key ပါလျှင်သာ "သတ်မှတ်ပြီး" ပြမည်
      ready: (s) => !!s('ai_provider_chain'),
      use: t('Website AI Chatbot နဲ့ Admin AI feature များ — key မရှိသောအဆင့်တိုင်း နောက်တစ်ခုသို့ အလိုအလျောက်ရွှေ့'),
      fields: [
        {
          k: 'ai_provider_chain', label: t('အစဉ်'), select: [
            { value: 'groq,openrouter', label: 'Groq → OpenRouter (အကြံပြု)' },
            { value: 'groq,openrouter,gemini', label: 'Groq → OpenRouter → Gemini' },
            { value: 'openrouter,groq', label: 'OpenRouter → Groq' },
            { value: 'groq', label: 'Groq တစ်ခုတည်း' },
            { value: 'openrouter', label: 'OpenRouter တစ်ခုတည်း' },
            { value: 'gemini', label: 'Gemini တစ်ခုတည်း (⚠️ ဒီ network ကနေ မခေါ်နိုင်)' },
          ], hint: t('env AI_PROVIDER_CHAIN မရှိလျှင် ဤတန်ဖိုး သုံးမည်'),
        },
      ],
    },
    {
      // ⚡ Groq — free tier ၁,၀၀၀ ခေါ်/နေ့ · အမြန်ဆုံး (chat widget အတွက် အကောင်းဆုံး)
      key: 'groq', icon: '⚡', name: 'AI — Groq (free · အမြန်)', secretKey: 'groq_api_key', test: 'ai',
      use: t('Website AI Chatbot · Script Studio · FB/TikTok Script · AI ဖော်ပြချက်'),
      fields: [
        { k: 'groq_api_key', label: 'Groq API Key', secret: true, placeholder: 'gsk_…', hint: t('console.groq.com/keys — အခမဲ့ key · နေ့စဉ် ၁,၀၀၀ ခေါ် · server/.env → GROQ_API_KEY လည်း အလုပ်လုပ်သည် (ဤနေရာက ဦးစားပေး)') },
        { k: 'groq_model', label: t('Model'), placeholder: 'llama-3.3-70b-versatile', hint: t('ဗလာထားလျှင် အပေါ်က default သုံးမည် · အခြား model စာရင်း — console.groq.com/docs/models') },
      ],
    },
    {
      // 🌐 OpenRouter — free model ၂၀ မျိုး · provider ၂၀၀+ (Groq quota ကျသွားသောအခါ failover)
      key: 'openrouter', icon: '🌐', name: 'AI — OpenRouter (free models)', secretKey: 'openrouter_api_key', test: 'ai',
      use: t('Groq မရ/ကျသွားသောအခါ အလိုအလျောက် ရွှေ့သည်'),
      fields: [
        { k: 'openrouter_api_key', label: 'OpenRouter API Key', secret: true, placeholder: 'sk-or-v1-…', hint: t('openrouter.ai/keys — card မလို · server/.env → OPENROUTER_API_KEY လည်း အလုပ်လုပ်သည်') },
        { k: 'openrouter_model', label: t('Model'), placeholder: 'nvidia/nemotron-3-super-120b-a12b:free', hint: t('ဗလာထားလျှင် အပေါ်က default (free) သုံးမည် · စာရင်း — openrouter.ai/models (":free")') },
      ],
    },
    {
      key: 'gemini', icon: '🤖', name: 'AI — Gemini', secretKey: 'gemini_api_key', test: 'gemini',
      use: t('Script Studio · FB/TikTok Script · AI ဖော်ပြချက် · Smart Search · ⚠️ ဒီ network ကနေ မခေါ်နိုင် — Groq/OpenRouter သုံးပါ'),
      fields: [
        { k: 'gemini_api_key', label: 'Gemini API Key', secret: true, placeholder: 'AIza…', hint: t('aistudio.google.com/apikey တွင် အခမဲ့ ရယူနိုင်သည် · server/.env → GEMINI_API_KEY လည်း အလုပ်လုပ်သည် (ဤနေရာက ဦးစားပေး)') },
        { k: 'gemini_model', label: 'Model', select: [{ value: 'gemini-3.8-flash', label: 'gemini-3.8-flash (အမြန် — မူလ)' }, { value: 'gemini-flash-latest', label: 'gemini-flash-latest (alias — နောက်ဆုံးသော model အလိုအလျောက်ရောက်မှု)' }, { value: 'gemini-3.8-pro', label: 'gemini-3.8-pro (ပိုတိကျ · ကုန်ကျများ)' }], hint: t('⚠️ gemini-2.5-flash ကို Google က ပိတ်ပြီးပါပြီ (no longer available) · env GEMINI_MODEL မရှိလျှင် ဤတန်ဖိုး သုံးမည် · ⚠️ မြန်မာ/တရုတ် network ကနေ API ကို မခေါ်နိုင်ပါ') },
      ],
    },
    {
      key: 'telegram', icon: '💬', name: t('Telegram Bot'), secretKey: 'tg_token', test: 'telegram',
      // 🔐 `tg_token` ကို server က plaintext မပေးတော့ပါ — `tg_token_set` flag ဖြင့် badge တွက်သည်
      ready: (s) => s('tg_token_set') === '1' || !!s('tg_token'),
      use: t('OTP code · မေးမြန်းချက် အကြောင်းကြားချက် · Cloud Backup — တစ်နေရာတည်းမှ ဖွင့်/ပိတ်'),
      fields: [
        { k: 'tg_token', label: t('Bot Token'), secret: true, superadminOnly: true, placeholder: '123456789:AA…', hint: t('@BotFather → /newbot · သိမ်းလိုက်သည်နှင့် webhook + bot အမည် အလိုအလျောက် မှတ်ပုံတင်ပေးမည်') },
        { k: 'tg_chat_id', label: t('Backup Chat ID (Cloud)'), placeholder: '-1001234567890', hint: t('Backup ပို့မည့် channel — Cloud Backup ကိုသာ သုံးသည်') },
        { k: 'notify_telegram_chat', label: t('အကြောင်းကြားချက် Chat ID'), placeholder: '123456789', hint: t('မေးမြန်းချက်အသစ် အကြောင်းကြားချက် ရမည့် chat — bot ကို chat ထဲ အဒမင်ထည့်ထားရမည်') },
      ],
      toggles: [
        { k: 'tg_enabled', label: 'Cloud Backup (Telegram)', hint: 'backup ဖိုင်ကို အထက်က Backup Chat ID သို့ အလိုအလျောက် ပို့မည်' },
        { k: 'notify_telegram_enabled', label: 'အကြောင်းကြားချက် (မေးမြန်းချက်အသစ်)', hint: 'မေးမြန်းချက်အသစ်ဝင်တိုင်း အထက်က အကြောင်းကြားချက် Chat ID သို့ ပို့မည်' },
        { k: 'otp_method_enabled', label: 'OTP (Telegram)', hint: 'ဝန်ထမ်း/အကျိုးဆောင် အကောင့်ဝင် code ကို Telegram ဖြင့် ပို့နိုင်သည် — user က otp_method=telegram ရွေးထားရမည် (Chat ID က users table တွင် /start ဖြင့် ချိတ်သည်)' },
      ],
    },
    {
      key: 'email', icon: '📧', name: t('Email (SMTP / Mail API)'), test: 'email',
      // Mail API ရွေးထားလျှင် mail_api_key လိုသည် · Gmail/SMTP ဖြစ်လျှင် App Password + SMTP user လိုသည်
      ready: (s) => (s('mail_api') ? !!s('mail_api_key') : Boolean(s('smtp_pass') && s('smtp_user'))),
      use: t('Customer မေးမြန်းချက် အကြောင်းကြားချက် · OTP · စကားဝှက်မေ့ ပြန်ရယူရန် — တစ်နေရာတည်း'),
      fields: [
        { k: 'mail_api', label: t('ပို့ပေးနည်း'), select: [{ value: '', label: 'Gmail/SMTP (smtp.gmail.com)' }, { value: 'brevo', label: 'Brevo API ⭐ (SMTP ပိတ်ထားသော hosting အတွက် — အခမဲ့ 300 စောင်/နေ့)' }, { value: 'sendgrid', label: 'SendGrid API' }, { value: 'resend', label: 'Resend API' }], hint: t('Mail API ရွေးလျှင် HTTPS ဖြင့် ပို့သည် (SMTP ထက် ဦးစားပေး)') },
        { k: 'mail_api_key', label: 'Mail API Key', secret: true, placeholder: 'API key…', hint: t('Brevo → SMTP & API → API Keys · SendGrid/Resend → API Keys') },
        { k: 'mail_from_email', label: t('ပို့မည့် လိပ်စာ (From Email)'), placeholder: 'info@company.com', hint: t('API provider တွင် အတည်ပြုထားသော လိပ်စာ — ဗလာလျှင် SMTP User သုံး') },
        { k: 'smtp_host', label: 'SMTP Host', placeholder: 'smtp.gmail.com' },
        { k: 'smtp_port', label: 'SMTP Port', placeholder: '587' },
        { k: 'smtp_user', label: t('ပို့မည့် လိပ်စာ (SMTP User)'), placeholder: 'umtk.realestate@gmail.com' },
        { k: 'smtp_pass', label: t('SMTP App Password'), secret: true, placeholder: 'abcd efgh ijkl mnop', hint: t('Gmail → App Password (space ပါလျှင်လည်း အလိုအလျောက် ဖြုတ်ပေးသည်) · အကြောင်းကြားချက် ဖွင့်/ပိတ်နှင့် လက်ခံမည့် email ကို အောက်တွင် ဖွင့်/ပိတ်နိုင်သည်') },
        { k: 'notify_email', label: t('မေးမြန်းချက်ရောက်မည့် လိပ်စာ (Notify Email)'), placeholder: 'owner@gmail.com', hint: t('ဗလာထားလျှင် smtp_user သို့ ရောက်မည်') },
      ],
      toggles: [
        { k: 'smtp_enabled', label: 'Email အကြောင်းကြားချက် ဖွင့်မည်', hint: 'မေးမြန်းချက်အသစ်ဝင်လျှင် Notify Email သို့ ပို့မည် — OTP/စကားဝှက်မေ့မှုများသည် ဤ toggle နှင့် မဆိုင် (credential ရှိလျှင် အလိုအလျောက် အလုပ်လုပ်သည်)' },
      ],
    },
    {
      key: 'mega', icon: '☁️', name: 'MEGA (Cloud Backup)', secretKey: 'mega_password', test: 'mega',
      use: t('backup ဖိုင်ကို MEGA သို့ အလိုအလျောက် တင်ရန်'),
      fields: [
        { k: 'mega_email', label: 'MEGA Email', placeholder: 'name@example.com' },
        { k: 'mega_password', label: 'MEGA Password', secret: true, placeholder: '••••••••' },
        { k: 'mega_folder', label: t('Folder (MEGA ထဲမှာ)'), placeholder: 'umtk-backups' },
      ],
      toggles: [
        { k: 'mega_enabled', label: 'MEGA Backup ဖွင့်မည်', hint: 'backup ဖန်တီးတိုင်း ဤ account ထဲ အလိုအလျောက် တင်မည်' },
      ],
      note: t('⏰ အလိုအလျောက် backup အချိန် (နာရီ) နှင့် အချိန်မတီး ပို့မှုကို "Backup & Restore" စာမျက်နှာတွင် ဆက်လက် သတ်မှတ်နိုင်သည်'),
      link: { to: '/app/backup', label: t('Backup & Restore →') },
    },
    {
      // 📍 ကို emoji ဖြင့် — 🗺️ (U+1F5FA) သည် font တချို့တွင် glyph မရှိဘဲ အမဲကွက် ဖြစ်နေသည်
      key: 'maps', icon: '📍', name: t('Google Maps API Key'), secretKey: 'google_maps_api_key', test: null,
      use: t('မြေပုံ key များအတွက် နေရာ — လက်ရှိ မြေပုံများတွင် အသုံးမပြုသေးပါ'),
      fields: [{ k: 'google_maps_api_key', label: 'Google Maps API Key', secret: true, placeholder: 'AIza…' }],
      note: t('⚠️ လက်ရှိ မြေပုံများသည် key မလိုသော OpenStreetMap / CARTO / Esri tiles ဖြင့် ပြသသည် — ဤ key ကို ယခု အသုံးမပြုသေးပါ (သိမ်းထားနိုင်သည် · စာဝှက်ပြီး သိမ်းမည်)'),
    },
  ];

  return (
    <div className="col" style={{ gap: 22 }}>
      <section>
        <div className="section-title"><span className="s-icon">🔑</span> {t('API Keys / ချိတ်ဆက်မှုများ')}
          <span className="section-sub">{t('System မှ သုံးသော key/password အားလုံး — ဤတစ်နေရာတည်းမှ ထည့် · စမ်း · သိမ်းနိုင်သည်')}</span>
        </div>
        <div className="card card-pad">
          <div className="text-xs muted" style={{ marginBottom: 10, lineHeight: 1.8 }}>
            🔐 {t('လုံခြုံရေး — သိမ်းထားပြီးသား key/password များကို ဤစာမျက်နှာတွင် ပြန်မပြပါ (•••••••• သာ)။ မရိုက်ဘဲ သိမ်းလျှင် ရှိပြီးသား တန်ဖိုးကို မထိပါ · "ဖျက်မည်" ကသာ ရှင်းသည်။ သိမ်းပြီးတာနှင့် server restart မလိုဘဲ ချက်ချင်း သက်ရောက်သည်။')}
            {!seer && <div style={{ marginTop: 6 }}>ℹ️ {t('သင်သည် Admin မဟုတ်သဖြင့် သိမ်းထားပြီးသား key/password များကို server က မပြသပါ — badge ကို "🔒 Admin သာ မြင်ရ" ဟု ပြထားသည် (ရိုက်ထည့်၍ သိမ်းနိုင်ပါသည်)')}</div>}
          </div>
          <div className="col" style={{ gap: 8 }}>{GROUPS.map(row)}</div>
        </div>
      </section>
      <div className="text-xs muted" style={{ lineHeight: 1.8, padding: '8px 12px', border: '1px dashed var(--border-2)', borderRadius: 8, background: 'var(--surface)' }}>
        💡 {t('key မရှိလျှင်လည်း AI/အီးမေးလ်/backup မဟုတ်သော အင်္ဂါရပ်အားလုံး ပုံမှန် အလုပ်လုပ်သည်')}
      </div>
    </div>
  );
}

