// ============================================================
//  🌐 ဘာသာပြန် လုပ်ငန်းခွင် (Translation workbench) — Admin
// ------------------------------------------------------------
//  ဘာသာပြန် စနစ် ရှိပြီးသားဖြစ်သော်လည်း ဘာသာပြန် မဖြည့်ထားသည့် ဒေတာ (ကြော်ငြာ · အိမ်ခြံမြေ ·
//  အသိပညာ · ထောက်ခံစကား · FAQ · နေရာနာမည် · ဆိုက် ဆက်တင်) သည် English/中文 ရွေးထားလျှင်ပင်
//  မြန်မာလိုပဲ ပြနေသည်။ ယခင်က စာမျက်နှာ ၈ ခုတွင် လိုက်ဖြည့်ရသည် — ဤစာမျက်နှာက **တစ်နေရာတည်း**။
//
//  အရေးကြီးဆုံး စည်းမျဉ်း — မြန်မာမူရင်း ကော်လံများ လုံးဝ မထိ။ ဘာသာပြန်များသည်
//  `i18n` JSONB ထဲသာ ရောက်သဖြင့် မြန်မာ (default) စာမျက်နှာ တစ်လုံးမှ မပြောင်း။
//
//  ✨ AI ခလုတ်သည် **အကြံပြုချက်** သာ ဖြည့်ပေးသည် — Admin က စစ်ပြီး Save နှိပ်မှ သိမ်းသည်
//  (မှားနိုင်သဖြင့် လူကြည့်ရန် လိုသည် · Gemini key မရှိလျှင် လက်ဖြင့် ရိုက်ထည့်နိုင်သည်)။
// ============================================================
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../api.js';
import { useLang } from '../../context/LangContext.jsx';
import { useToast } from '../../components/Toast.jsx';
import { refreshLocationLabels } from '../../lib/locationNames.js';
import { IconGlobe } from '../../components/Icons.jsx';

/** အကွက် အမည်များ (ဇယား တစ်ခုစီမှ `field` → လူဖတ်ရလွယ်သော အမည်) */
const FIELD_LABEL = {
  title: 'ခေါင်းစဉ်',
  description: 'အသေးစိတ်',
  address: 'လိပ်စာ',
  project_status: 'စီမံကိန်း အခြေအနေ',
  building_name: 'အဆောက်အအုံ အမည်',
  message: 'စာ',
  body: 'အကြောင်းအရာ',
  category: 'အမျိုးအစား',
  name: 'အမည်',
  role: 'ရာထူး',
  content: 'အကြောင်းအရာ',
  question: 'မေးခွန်း',
  answer: 'အဖြေ',
  label: 'အမည်',
  value: 'တန်ဖိုး',
  region: 'တိုင်း/ပြည်နယ်',
  township: 'မြို့နယ်',
  ward: 'ရပ်ကွက်/ကျေးရွာ',
};

/**
 * ဇယား အမည်များ — **client တွင် ရေးထားသည်** (server ပေးသည့် label ကို fallback အဖြစ်သာ သုံးသည်)။
 * အကြောင်းရင်း — lang-zh.js guard က "dictionary key တိုင်း client/src တွင် တကယ် ရှိရမည်" ဟု
 * စစ်သဖြင့် server မှ လာသည့် စာသားကို သာ မှီခိုလျှင် 中文 ဘာသာပြန် အလုပ်မလုပ်ပါ။
 */
const TABLE_LABEL = {
  properties: 'အိမ်ခြံမြေ စာရင်း',
  announcements: 'ကြော်ငြာ/သတင်း (Banner)',
  knowledge: 'အသိပညာ ဆောင်းပါး',
  testimonials: 'ထောက်ခံစကား',
  chatbot_faqs: 'Chatbot မေးခွန်း',
  plans: 'အစီအစဉ် (Plans)',
  settings: 'ဆိုက် ဆက်တင် စာသား',
  locations: 'နေရာနာမည် (တိုင်း/မြို့နယ်/ရပ်ကွက်)',
};

/** ရှည်သော စာသား (textarea) နှင့် ခေါင်းစဉ်တို (input) ခွဲခြားရန် */
const LONG_FIELDS = new Set(['description', 'message', 'body', 'content', 'answer', 'address']);

const LANGS = [
  { code: 'en', label: 'English', placeholder: 'English translation…' },
  { code: 'zh', label: '中文', placeholder: '中文翻译…' },
];

/** AI ခေါ်မှု တစ်ကြိမ်လျှင် အများဆုံး အတန်း (server က ၁၂ ခုအထိ လက်ခံသည်) */
const AI_CHUNK = 10;

const rowKey = (table, id) => `${table}:${id}`;

export default function Translations() {
  const { t } = useLang();
  const { toast } = useToast();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [aiBusy, setAiBusy] = useState(null); // null | 'all' | rowKey
  const [onlyMissing, setOnlyMissing] = useState(true);
  const [table, setTable] = useState('');
  const [q, setQ] = useState('');
  const [draft, setDraft] = useState({}); // `${table}:${id}` -> { en: {field: v}, zh: {…} }

  const load = useCallback(async (missingOnly) => {
    setLoading(true);
    try {
      const res = await api.get(`/api/translations/coverage?only=${missingOnly ? 'missing' : 'all'}`);
      setData(res);
    } catch (e) { toast(e.message, 'error'); }
    finally { setLoading(false); }
  }, [toast]);

  useEffect(() => { load(onlyMissing); }, [load, onlyMissing]);

  const groups = data?.groups || [];
  const group = table ? groups.find((g) => g.table === table) : null;

  /** လက်ရှိ ပြသနေသည့် အတန်းများ (ဇယား ရွေးထားလျှင် ထို ဇယား၊ မဟုတ်လျှင် အားလုံး) */
  const lines = useMemo(() => {
    const src = group ? [group] : groups;
    const needle = q.trim().toLowerCase();
    const out = [];
    for (const g of src) {
      for (const it of g.items) {
        const text = Object.values(it.base).join(' ');
        if (needle && !`${it.ref} ${text}`.toLowerCase().includes(needle)) continue;
        out.push({ ...it, table: g.table, tableLabel: TABLE_LABEL[g.table] || g.label, fields: g.fields });
      }
    }
    return out;
  }, [groups, group, q]);

  const valueOf = (line, lang, field) => {
    const k = rowKey(line.table, line.id);
    const d = draft[k]?.[lang];
    if (d && d[field] !== undefined) return d[field];
    return line.i18n?.[lang]?.[field] || '';
  };
  const setValue = (line, lang, field, v) => {
    const k = rowKey(line.table, line.id);
    setDraft((m) => ({
      ...m,
      [k]: { ...(m[k] || {}), [lang]: { ...(m[k]?.[lang] || {}), [field]: v } },
    }));
  };

  const dirtyCount = useMemo(
    () => Object.values(draft).reduce((n, langs) => n + Object.values(langs).reduce((m, fields) => m + Object.keys(fields).length, 0), 0),
    [draft],
  );

  /** ✨ AI — အတန်း အုပ်စုများကို အကြံပြုချက် တောင်းပြီး ဖောင်ထဲ ဖြည့်သည် (မသိမ်းရသေး) */
  const runAi = async (targets) => {
    if (!targets.length) return;
    setAiBusy(targets.length === lines.length ? 'all' : rowKey(targets[0].table, targets[0].id));
    let filled = 0;
    try {
      for (let i = 0; i < targets.length; i += AI_CHUNK) {
        const chunk = targets.slice(i, i + AI_CHUNK);
        // eslint-disable-next-line no-await-in-loop
        const res = await api.post('/api/translations/ai', {
          items: chunk.map((l) => ({ table: l.table, id: l.id })),
          langs: LANGS.map((l) => l.code),
        });
        if (res?.ai && res.ai.enabled === false) {
          toast(res.note || t('AI မရသေးပါ — လက်ဖြင့် ရိုက်ထည့်ပါ'), 'warning');
          break;
        }
        const suggestions = res?.suggestions || {};
        filled += Object.keys(suggestions).length;
        setDraft((m) => {
          const next = { ...m };
          for (const [key, langs] of Object.entries(suggestions)) {
            const entry = { ...(next[key] || {}) };
            for (const [lang, fields] of Object.entries(langs)) {
              entry[lang] = { ...(entry[lang] || {}), ...fields };
            }
            next[key] = entry;
          }
          return next;
        });
      }
      if (filled) toast(`${t('AI အကြံပြုချက် ဖြည့်ပြီး — စစ်ဆေးပြီးမှ သိမ်းပါ')} (${filled})`);
      else toast(t('AI မှ ဘာသာပြန် မရလာပါ'), 'warning');
    } catch (e) { toast(e.message, 'error'); }
    finally { setAiBusy(null); }
  };

  const save = async () => {
    const entries = [];
    for (const [key, langs] of Object.entries(draft)) {
      const idx = key.indexOf(':');
      const tbl = key.slice(0, idx);
      const rawId = key.slice(idx + 1);
      const id = /^\d+$/.test(rawId) ? parseInt(rawId, 10) : rawId;
      const i18n = {};
      for (const lang of LANGS.map((l) => l.code)) {
        const fields = langs[lang] || {};
        const clean = {};
        for (const [f, v] of Object.entries(fields)) {
          const s = String(v ?? '').trim();
          if (s) clean[f] = s;
        }
        if (Object.keys(clean).length) i18n[lang] = clean;
      }
      if (Object.keys(i18n).length) entries.push({ table: tbl, id, i18n });
    }
    if (!entries.length) { toast(t('ဘာသာပြန် ရိုက်ထည့်ထားသည် မရှိသေးပါ'), 'warning'); return; }
    setSaving(true);
    try {
      const res = await api.put('/api/translations/bulk', { entries });
      toast(`${t('သိမ်းပြီးပါပြီ')} — ${res.saved}`);
      setDraft({});
      // website ရဲ့ နေရာနာမည် cache ရှင်း (reload မလိုဘဲ ဘာသာပြန်အသစ် ပေါ်စေရန်)
      refreshLocationLabels();
      await load(onlyMissing);
    } catch (e) { toast(e.message, 'error'); }
    finally { setSaving(false); }
  };

  return (
    <div>
      <div className="row-between mb-4">
        <div>
          <h1 style={{ marginBottom: 2 }}>
            <span className="s-icon"><IconGlobe aria-hidden="true" /></span>{' '}
            {t('ဘာသာပြန် စီမံခန့်ခွဲမှု (English / 中文)')}
          </h1>
          <div className="hint" style={{ marginTop: 6 }}>
            {t('မြန်မာမူရင်း ဒေတာကို လုံးဝ မထိပါ — ဤနေရာတွင် ဖြည့်သည်များသည် English/中文 ရွေးချယ်ချိန်တွင်သာ ပေါ်သည်')}
          </div>
        </div>
        <div className="row" style={{ gap: 8 }}>
          <button
            className="btn btn-outline btn-sm"
            onClick={() => runAi(lines)}
            disabled={!!aiBusy || !lines.length}
          >
            {aiBusy === 'all' ? t('AI ဘာသာပြန်နေသည်…') : `✨ ${t('AI ဖြင့် အားလုံး ဘာသာပြန်')}`}
          </button>
          <button className="btn btn-primary btn-sm" onClick={save} disabled={saving || !dirtyCount}>
            {saving ? t('သိမ်းနေသည်…') : `${t('သိမ်းမည်')}${dirtyCount ? ` (${dirtyCount})` : ''}`}
          </button>
        </div>
      </div>

      <div className="card card-pad mb-3">
        <div className="filter-bar row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <input
            className="input"
            style={{ maxWidth: 260 }}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t('စာသား ရှာရန်…')}
          />
          <label className="row text-sm" style={{ gap: 6, alignItems: 'center' }}>
            <input type="checkbox" checked={onlyMissing} onChange={(e) => setOnlyMissing(e.target.checked)} />
            {t('ဘာသာပြန် မပြည့်သေးသည်များသာ')}
          </label>
          <span className="text-xs muted">
            {data?.ai?.enabled === false
              ? t('Gemini key မရှိသေးပါ — Admin → ဆက်တင် တွင် ထည့်ပါ (လက်ဖြင့် ရိုက်လည်း ရသည်)')
              : t('✨ AI သည် အကြံပြုချက်သာ — စစ်ဆေးပြီးမှ သိမ်းပါ')}
          </span>
        </div>

        <div className="row mt-2" style={{ gap: 6, flexWrap: 'wrap' }}>
          <button type="button" className={`seg-btn${table ? '' : ' on'}`} onClick={() => setTable('')}>
            {t('အားလုံး')}
            <span className="seg-count" style={{ marginLeft: 6 }}>
              {groups.reduce((n, g) => n + g.items.length, 0)}
            </span>
          </button>
          {groups.map((g) => (
            <button
              type="button"
              key={g.table}
              className={`seg-btn${table === g.table ? ' on' : ''}`}
              onClick={() => setTable(g.table)}
            >
              {t(TABLE_LABEL[g.table] || g.label)}
              <span className="seg-count" style={{ marginLeft: 6 }}>{g.items.length}</span>
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="card card-pad">{t('တင်နေသည်…')}</div>
      ) : !lines.length ? (
        <div className="card card-pad">
          🎉 {onlyMissing
            ? t('ဘာသာပြန် မပြည့်သေးသည့် ဒေတာ မရှိတော့ပါ')
            : t('ဒေတာ မရှိပါ')}
        </div>
      ) : (
        <div className="stack" style={{ gap: 12 }}>
          {lines.map((line) => {
            const k = rowKey(line.table, line.id);
            const aiThis = aiBusy === k;
            return (
              <div className="card card-pad" key={k}>
                <div className="row" style={{ justifyContent: 'space-between', gap: 8, alignItems: 'flex-start' }}>
                  <div style={{ minWidth: 0 }}>
                    <div className="text-xs muted">{t(line.tableLabel)}</div>
                    <div style={{ fontWeight: 600 }}>{line.ref}</div>
                  </div>
                  <button
                    className="btn btn-outline btn-sm"
                    disabled={!!aiBusy}
                    onClick={() => runAi([line])}
                  >
                    {aiThis ? t('ဘာသာပြန်နေသည်…') : `✨ ${t('AI')}`}
                  </button>
                </div>

                {line.fields.map((field) => (
                  <div key={field} style={{ marginTop: 10 }}>
                    <div className="text-xs muted">{t(FIELD_LABEL[field] || field)}</div>
                    <div
                      className="text-sm"
                      style={{
                        whiteSpace: 'pre-wrap',
                        background: 'var(--surface-2, rgba(127,127,127,0.08))',
                        borderRadius: 6,
                        padding: '6px 8px',
                        marginBottom: 6,
                        maxHeight: 120,
                        overflow: 'auto',
                      }}
                    >
                      {line.base[field]}
                    </div>
                    <div className="grid-2" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                      {LANGS.map((lang) => (
                        LONG_FIELDS.has(field) ? (
                          <textarea
                            key={lang.code}
                            className="input"
                            rows={2}
                            placeholder={`${lang.label} — ${lang.placeholder}`}
                            value={valueOf(line, lang.code, field)}
                            onChange={(e) => setValue(line, lang.code, field, e.target.value)}
                          />
                        ) : (
                          <input
                            key={lang.code}
                            className="input"
                            placeholder={`${lang.label} — ${lang.placeholder}`}
                            value={valueOf(line, lang.code, field)}
                            onChange={(e) => setValue(line, lang.code, field, e.target.value)}
                          />
                        )
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      )}

      {dirtyCount > 0 && (
        <div className="card card-pad" style={{ position: 'sticky', bottom: 12, marginTop: 12 }}>
          <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <span className="text-sm">{`${t('မသိမ်းရသေးသည့် အကွက်')}: ${dirtyCount}`}</span>
            <div className="row" style={{ gap: 8 }}>
              <button className="btn btn-outline btn-sm" onClick={() => setDraft({})} disabled={saving}>
                {t('ပြန်ဖျက်မည်')}
              </button>
              <button className="btn btn-primary btn-sm" onClick={save} disabled={saving}>
                {saving ? t('သိမ်းနေသည်…') : t('သိမ်းမည်')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
