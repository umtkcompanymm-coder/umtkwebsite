// ============================================================
//  🌐 နေရာနာမည် ဘာသာပြန် — တိုင်း/မြို့နယ်/ရပ်ကွက် (English / 中文)
// ------------------------------------------------------------
//  နာမည်များသည် ဒေတာ (မြန်မာလိုသာ သိမ်း) ဖြစ်သဖြင့် English/中文 ရွေးလျှင်
//  Listing card · Search dropdown · Popular chips အားလုံးတွင် မြန်မာလိုပဲ ကျန်နေခဲ့သည်။
//  ဤအပိုင်းက နာမည်တစ်ခုကို **တစ်ခါ** ဘာသာပြန်လျှင် နေရာတိုင်း သက်ရောက်စေသည်။
//
//  · မူရင်း region/township/ward ကော်လံများ **မထိ** — i18n JSONB ထဲသာ ရေးသည်
//    (ထို့ကြောင့် ရှာဖွေမှု/စစ်ထုတ်မှု တန်ဖိုးများ လုံးဝ မပျက်)
//  · မဖြည့်ထားသည့် နာမည် → site တွင် မြန်မာမူရင်း ပေါ်သည် (ဗလာ မဖြစ်)
// ============================================================
import { useMemo, useState } from 'react';
import { api } from '../api.js';
import { useLang } from '../context/LangContext.jsx';
import { useToast } from './Toast.jsx';
import { IconGlobe } from './Icons.jsx';
import { refreshLocationLabels } from '../lib/locationNames.js';

const FIELD_LABEL = { region: 'တိုင်း/ပြည်နယ်', township: 'မြို့နယ်', ward: 'ရပ်ကွက်/ကျေးရွာ' };

/** tree (AdminPanel → နေရာစာရင်း) မှ ဘာသာပြန်စရာ အတန်းများ ဖြည့်ထုတ်သည် */
function flatten(tree) {
  const rows = [];
  for (const r of tree || []) {
    rows.push({ id: r.id, field: 'region', name: r.region, i18n: r.i18n || {}, depth: 0 });
    for (const tp of r.townships || []) {
      rows.push({ id: tp.id, field: 'township', name: tp.township, i18n: tp.i18n || {}, depth: 1 });
      for (const w of tp.wards || []) {
        rows.push({ id: w.id, field: 'ward', name: w.name, i18n: w.i18n || {}, depth: 2 });
      }
    }
  }
  return rows;
}

export default function LocationNameTranslator({ tree, onSaved }) {
  const { t } = useLang();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState({}); // key `id:field` -> { en, zh }

  const rows = useMemo(() => flatten(tree), [tree]);
  const saved = (row, lang) => (row.i18n && row.i18n[lang] && row.i18n[lang][row.field]) || '';
  const valueOf = (row, lang) => {
    const key = `${row.id}:${row.field}`;
    const d = draft[key];
    return d && d[lang] !== undefined ? d[lang] : saved(row, lang);
  };
  const setValue = (row, lang, v) => {
    const key = `${row.id}:${row.field}`;
    setDraft((m) => ({ ...m, [key]: { ...(m[key] || {}), [lang]: v } }));
  };
  const dirtyCount = Object.keys(draft).length;

  const save = async () => {
    // id အလိုက် အုပ်စုဖွဲ့ — row တစ်ခုတွင် field တစ်ခုတည်း ရှိသည် (region/township/ward)
    const byId = new Map();
    for (const row of rows) {
      const key = `${row.id}:${row.field}`;
      const d = draft[key];
      if (!d) continue;
      const entry = byId.get(row.id) || { id: row.id, i18n: { en: {}, zh: {} } };
      for (const lang of ['en', 'zh']) {
        if (d[lang] === undefined) continue;
        const v = String(d[lang]).trim();
        if (v) entry.i18n[lang][row.field] = v;
      }
      byId.set(row.id, entry);
    }
    const entries = [...byId.values()];
    if (!entries.some((e) => Object.keys(e.i18n.en).length || Object.keys(e.i18n.zh).length)) {
      toast(t('ဘာသာပြန် ရိုက်ထည့်ထားသည် မရှိသေးပါ'), 'warning');
      return;
    }
    setBusy(true);
    try {
      const res = await api.put('/api/locations/i18n', { entries });
      toast(`${t('သိမ်းပြီးပါပြီ')} — ${res.saved || entries.length}`);
      setDraft({});
      // website ရဲ့ နေရာနာမည် cache ကို ဖျက် — reload မလိုဘဲ ဘာသာပြန်အသစ် ပေါ်စေရန်
      refreshLocationLabels();
      // tree ကို ပြန်ဆွဲ — i18n အသစ် ပြရန် (မဟုတ်လျှင် အကွက်များ အလွတ် ပေါ်နေမည်)
      if (typeof onSaved === 'function') await onSaved();
    } catch (e) { toast(e.message, 'error'); }
    finally { setBusy(false); }
  };

  return (
    <div className="card card-pad mb-4">
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <div className="card-title" style={{ marginBottom: 0 }}>
          <span className="s-icon"><IconGlobe aria-hidden="true" /></span>
          {t('နာမည် ဘာသာပြန် (English / 中文)')}
          <span className="text-xs muted" style={{ marginLeft: 8 }}>
            {t('နာမည်တစ်ခု တစ်ခါ ပြန်လျှင် card · dropdown အားလုံးတွင် ပေါ်မည်')}
          </span>
        </div>
        <div className="row" style={{ gap: 8 }}>
          {dirtyCount > 0 && (
            <button className="btn btn-primary btn-sm" onClick={save} disabled={busy}>
              {busy ? t('သိမ်းနေသည်…') : t('သိမ်းမည်')}
            </button>
          )}
          <button className="btn btn-outline btn-sm" onClick={() => setOpen((o) => !o)}>
            {open ? t('ပိတ်မည်') : t('ဖွင့်မည်')}
          </button>
        </div>
      </div>

      {open && (
        rows.length === 0 ? (
          <div className="hint">{t('နေရာစာရင်း မရှိသေးပါ — အပေါ်မှ Sync နှိပ်၍ အိမ်ခြံမြေစာရင်းမှ ဆွဲထုတ်ပါ')}</div>
        ) : (
          <div className="table-wrap" style={{ marginTop: 12, maxHeight: 460, overflow: 'auto' }}>
            <table className="table">
              <thead>
                <tr>
                  <th style={{ minWidth: 220 }}>{t('နာမည် (မြန်မာ)')}</th>
                  <th style={{ minWidth: 200 }}>English</th>
                  <th style={{ minWidth: 200 }}>中文</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={`${row.id}:${row.field}`}>
                    <td>
                      <span className="muted text-xs" style={{ marginRight: 6 }}>{t(FIELD_LABEL[row.field])}</span>
                      <span style={{ paddingLeft: row.depth * 12 }}>{row.name}</span>
                    </td>
                    <td>
                      <input className="input" value={valueOf(row, 'en')} placeholder="English name…"
                        onChange={(e) => setValue(row, 'en', e.target.value)} />
                    </td>
                    <td>
                      <input className="input" value={valueOf(row, 'zh')} placeholder="中文名称…"
                        onChange={(e) => setValue(row, 'zh', e.target.value)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      )}
      {open && dirtyCount > 0 && (
        <div className="hint" style={{ marginTop: 8 }}>
          {`${t('မသိမ်းရသေးသည့် အကွက်')}: ${dirtyCount}`}
        </div>
      )}
    </div>
  );
}
