// 📍 နေရာစာရင်းများ (တိုင်း/ခရိုင်/မြို့နယ်) tab
import { useCallback, useEffect, useState } from 'react';
import { api } from '../../../api.js';
import { useToast } from '../../../components/Toast.jsx';
import LocationNameTranslator from '../../../components/LocationNameTranslator.jsx';
import { useConfirm } from '../../../components/ConfirmDialog.jsx';
import { IconPlus, IconTrash, IconPin, IconBackup } from '../../../components/Icons.jsx';
import SearchableSelect from '../../../components/SearchableSelect.jsx';
import { useLang } from '../../../context/LangContext.jsx';
import { myanmarOnly } from '../../../lib/myanmarText.js';

export function LocationsTab() {
  const { t } = useLang();
  const { toast } = useToast();
  const confirm = useConfirm();
  const [tree, setTree] = useState([]);
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({ region: '', township: '', ward: '' });
  const [busy, setBusy] = useState(false);
  const [syncing, setSyncing] = useState(false);
  // "➕ အသစ်ထည့်မည်" ရွေးထားသော အကွက် ('region' | 'township' | 'ward')
  const [adding, setAdding] = useState(null);
  // add-new ရိုက်ထည့်ထားသော အမည်များ — field တစ်ခုချင်းစီ သီးခြား သိမ်းသည်
  // (ယခင်က တစ်ခုတည်း မျှဝေသုံးသောကြောင့် — မြို့နယ် add-new ဖွင့်လိုက်လျှင် တိုင်း ရိုက်ထားသော အမည် ပျက်သွားသည်)
  const [newNames, setNewNames] = useState({ region: '', township: '', ward: '' });
  const setNewName = (field, v) => setNewNames((m) => ({ ...m, [field]: myanmarOnly(v) }));
  const clearNewName = (field) => setNewNames((m) => ({ ...m, [field]: '' }));

  const load = useCallback(async () => {
    try { const res = await api.get('/api/locations'); setTree(res.tree || []); }
    catch (e) { toast(e.message, 'error'); }
  }, [toast]);
  useEffect(() => { load(); }, [load]);

  const add = async () => {
    // add-new ရိုက်ထည့်ထားသော အမည် (ရှိလျှင်) ကို ဦးစားပေး — field တိုင်း သီးခြား ထားထားသည်
    // (မြို့နယ် add-new ဖွင့်ပြီးနောက်မှာလည်း တိုင်း ရိုက်ထားသော အမည် မပျက်)
    const region = (newNames.region || form.region).trim();
    const township = (newNames.township || form.township).trim();
    const ward = (newNames.ward || form.ward).trim();
    if (!region && !township) { toast('တိုင်း/ပြည်နယ် သို့မဟုတ် မြို့နယ် အနည်းဆုံး တစ်ခု ထည့်ပါ', 'warning'); return; }
    setBusy(true);
    try {
      await api.post('/api/locations', { region, township, ward });
      toast(t('ထည့်ပြီးပါပြီ'));
      setForm({ region: '', township: '', ward: '' });
      setAdding(null);
      setNewNames({ region: '', township: '', ward: '' });
      setShowAdd(false);
      load();
    } catch (e) { toast(e.message, 'error'); }
    finally { setBusy(false); }
  };

  // Sync — အိမ်ခြံမြေဒေတာထဲ ရှိနေသော တိုင်း/မြို့နယ်/ရပ်ကွက်များကို ဤစာရင်းထဲ တစ်ခါတည်း ထည့်ပေးသည်
  const sync = async () => {
    setSyncing(true);
    try {
      const res = await api.post('/api/locations/sync');
      const existing = (res.total || 0) - (res.inserted || 0);
      toast(res.inserted
        ? `Sync ပြီးပါပြီ — ${res.inserted} ခု အသစ်ထည့်လိုက်ပါပြီ${existing > 0 ? ` (${existing} ခုက ရှိပြီးသား)` : ''}`
        : t('Sync ပြီးပါပြီ — ထည့်စရာ အသစ် မရှိပါ (အားလုံး ရှိပြီးသား ဖြစ်နေပါပြီ)'));
      load();
    } catch (e) { toast(e.message, 'error'); }
    finally { setSyncing(false); }
  };

  const del = async (what, label) => {
    if (!(await confirm({ title: t('နေရာစာရင်း ဖျက်မည်'), message: `"${label}" ကို ဖျက်မည်လား?`, danger: true, okText: t('ဖျက်မည်') }))) return;
    try {
      await api.del(`/api/locations?${what}`);
      toast(t('ဖျက်ပြီးပါပြီ'));
      load();
    } catch (e) { toast(e.message, 'error'); }
  };

  const count = tree.reduce((n, r) => n + r.townships.length + r.townships.reduce((m, t) => m + t.wards.length, 0), 0);

  // cascade — တိုင်း ရွေးထားလျှင် ထိုတိုင်း၏ မြို့နယ်များ · မြို့နယ် ရွေးထားလျှင် ထိုမြို့နယ်၏ ရပ်ကွက်များ
  const regionOptions = tree.map((r) => r.region);
  const townshipOptions = form.region
    ? (tree.find((r) => r.region === form.region)?.townships || []).map((t) => t.township)
    : tree.flatMap((r) => r.townships.map((t) => t.township));
  const wardOptions = form.township
    ? (tree.flatMap((r) => r.townships).find((t) => t.township === form.township)?.wards || []).map((w) => w.name)
    : tree.flatMap((r) => r.townships.flatMap((t) => t.wards.map((w) => w.name)));

  return (
    <>
      <div className="row-between mb-4" style={{ flexWrap: 'wrap', gap: 10 }}>
        <div>
          <div className="muted text-sm">{t('မြို့နယ်/ရပ်ကွက် စာရင်းကို ကြိုထည့်ထားနိုင်သည် — အိမ်ခြံမြေဖောင်တွင် ရှိပြီးသား စာရင်းမှ ရွေးရပါမည် (တိုင်း/ပြည်နယ် + မြို့နယ် + ရပ်ကွက်/ကျေးရွာ)')}</div>
          <div className="text-xs muted" style={{ marginTop: 4 }}>{t('စုစုပေါင်း')}: {tree.length} {t('တိုင်း/ပြည်နယ်')} · {count} {t('မြို့နယ်/ရပ်ကွက်')}</div>
          <div className="hint" style={{ marginTop: 6, marginBottom: 0 }}>{t('🔄 Sync — အိမ်ခြံမြေစာရင်းများတွင် ရှိနေသော တိုင်း/မြို့နယ်/ရပ်ကွက်များကို ဤစာရင်းထဲ လိုအပ်သလို တစ်ခါတည်း ထည့်ပေးမည်')}</div>
        </div>
        <div className="row" style={{ gap: 8 }}>
          <button className="btn btn-outline btn-sm" onClick={sync} disabled={syncing}>
            {syncing ? t('ထည့်နေသည်…') : <><IconBackup />{t('Sync — အိမ်ခြံမြေစာရင်းမှ ထည့်မည်')}</>}
          </button>
          <button className="btn btn-primary btn-sm" onClick={() => setShowAdd((s) => !s)}>
            {showAdd ? t('ပိတ်မည်') : <><IconPlus />{t('အသစ်ထည့်ရန်')}</>}
          </button>
        </div>
      </div>

      {showAdd && (
        <div className="card card-pad mb-4">
          <div className="card-title"><span className="s-icon">📍</span>{t('နေရာအသစ် ထည့်ရန်')}</div>
          <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
            <div className="field">
              <label>{t('တိုင်း/ပြည်နယ်')}</label>
              <SearchableSelect
                options={regionOptions}
                value={newNames.region || form.region}
                onChange={(v) => { setAdding(null); clearNewName('region'); setForm({ ...form, region: v }); }}
                emptyLabel={t("— ရွေးပါ —")}
                addLabel={t("➕ တိုင်း/ပြည်နယ်သစ် ထည့်မည်…")}
                onAdd={(q) => { setAdding('region'); setForm({ ...form, region: '' }); if (q) setNewName('region', q); }}
              />
              {adding === 'region' && (
                <div className="field" style={{ padding: '10px 12px', border: '1px dashed var(--border)', borderRadius: 8 }}>
                  <div className="muted text-xs mb-1">{t('🆕 တိုင်း/ပြည်နယ်သစ် — အမည် ထည့်လျှင် သိမ်းလိုက်သည်နှင့် စနစ်စာရင်းတွင် ပါသွားမည်')}</div>
                  <input className="input" value={newNames.region} onChange={(e) => setNewName('region', e.target.value)} placeholder={t("ဥပမာ — ရန်ကုန်")} autoFocus />
                  <div className="hint" style={{ marginBottom: 0 }}>{t('မြန်မာစာဖြင့်သာ ထည့်ပါ')}</div>
                </div>
              )}
            </div>
            <div className="field">
              <label>{t('မြို့နယ်')}</label>
              <SearchableSelect
                options={townshipOptions}
                value={newNames.township || form.township}
                onChange={(v) => { setAdding(null); clearNewName('township'); setForm({ ...form, township: v }); }}
                emptyLabel={t("— ရွေးပါ —")}
                addLabel={t("➕ မြို့နယ်သစ် ထည့်မည်…")}
                onAdd={(q) => { setAdding('township'); setForm({ ...form, township: '' }); if (q) setNewName('township', q); }}
              />
              {adding === 'township' && (
                <div className="field" style={{ padding: '10px 12px', border: '1px dashed var(--border)', borderRadius: 8 }}>
                  <div className="muted text-xs mb-1">{t('🆕 မြို့နယ်သစ် — အမည် ထည့်လျှင် သိမ်းလိုက်သည်နှင့် စနစ်စာရင်းတွင် ပါသွားမည်')}</div>
                  <input className="input" value={newNames.township} onChange={(e) => setNewName('township', e.target.value)} placeholder={t("ဥပမာ — ဗဟန်း")} autoFocus />
                  <div className="hint" style={{ marginBottom: 0 }}>{t('မြန်မာစာဖြင့်သာ ထည့်ပါ')}</div>
                </div>
              )}
            </div>
            <div className="field">
              <label>{t('ရပ်ကွက်/ကျေးရွာ')}<span className="text-xs muted">{t('(မထည့်လည်း ရသည်)')}</span></label>
              <SearchableSelect
                options={wardOptions}
                value={newNames.ward || form.ward}
                onChange={(v) => { setAdding(null); clearNewName('ward'); setForm({ ...form, ward: v }); }}
                emptyLabel={t("— ရွေးပါ —")}
                addLabel={t("➕ ရပ်ကွက်/ကျေးရွာသစ် ထည့်မည်…")}
                onAdd={(q) => { setAdding('ward'); setForm({ ...form, ward: '' }); if (q) setNewName('ward', q); }}
              />
              {adding === 'ward' && (
                <div className="field" style={{ padding: '10px 12px', border: '1px dashed var(--border)', borderRadius: 8 }}>
                  <div className="muted text-xs mb-1">{t('🆕 ရပ်ကွက်/ကျေးရွာသစ် — အမည် ထည့်လျှင် သိမ်းလိုက်သည်နှင့် စနစ်စာရင်းတွင် ပါသွားမည်')}</div>
                  <input className="input" value={newNames.ward} onChange={(e) => setNewName('ward', e.target.value)} placeholder={t("ဥပမာ — အမှတ်(၁)ရပ်ကွက်")} autoFocus />
                  <div className="hint" style={{ marginBottom: 0 }}>{t('မြန်မာစာဖြင့်သာ ထည့်ပါ')}</div>
                </div>
              )}
            </div>
          </div>
          <div className="row" style={{ justifyContent: 'flex-end', gap: 8 }}>
            <button className="btn btn-primary" onClick={add} disabled={busy}>{busy ? t('ထည့်နေသည်…') : t('ထည့်မည်')}</button>
          </div>
          <div className="hint">{t('ရှိပြီးသား တိုင်း/မြို့နယ်/ရပ်ကွက်မှ ရွေးနိုင်သည် — အသစ်ဖြစ်လျှင် dropdown ထဲက "➕ အသစ်ထည့်မည်…" ကို ရွေးပြီး အမည် ရိုက်ပါ (သိမ်းလိုက်သည်နှင့် ဤစာရင်းတွင် ပါသွားမည်)')}</div>
        </div>
      )}

      {/* 🌐 နေရာနာမည် ဘာသာပြန် — နာမည်တစ်ခု တစ်ခါ ပြန်လျှင် card · dropdown တွင်ြ ပေါ်သည် */}
      <LocationNameTranslator tree={tree} onSaved={load} />

      <div className="card card-pad">
        {!tree.length && <div className="empty"><IconPin /><h3>{t('နေရာစာရင်း မရှိသေးပါ')}</h3><p className="text-sm muted">{t('"အသစ်ထည့်ရန်" ဖြင့် စတင်ထည့်ပါ')}</p></div>}
        {tree.map((r) => (
          <div key={r.region} className="loc-group">
            <div className="loc-region">
              <span className="loc-caret">🗺️</span>
              <b>{r.region}</b>
              <span className="text-xs muted">({r.townships.length} မြို့နယ်)</span>
              <div className="spacer" />
              <button className="icon-btn danger" aria-label={t("တိုင်း/ပြည်နယ်တစ်ခုလုံး ဖျက်မည်")} title={t("တိုင်း/ပြည်နယ်တစ်ခုလုံး ဖျက်မည်")} onClick={() => del(`region=${encodeURIComponent(r.region)}`, r.region)}><IconTrash /></button>
            </div>
            <div className="loc-townships">
              {r.townships.map((ts) => (
                <div key={ts.township} className="loc-township">
                  <div className="loc-township-row">
                    <span className="loc-caret">🏘️</span>
                    <b>{ts.township}</b>
                    {!!ts.wards.length && <span className="text-xs muted">({ts.wards.length} ရပ်ကွက်)</span>}
                    <div className="spacer" />
                    <button className="icon-btn danger" aria-label={t("မြို့နယ်တစ်ခုလုံး ဖျက်မည်")} title={t("မြို့နယ်တစ်ခုလုံး ဖျက်မည်")} onClick={() => del(`township=${encodeURIComponent(ts.township)}&region=${encodeURIComponent(r.region)}`, ts.township)}><IconTrash /></button>
                  </div>
                  {!!ts.wards.length && (
                    <div className="loc-wards">
                      {ts.wards.map((w) => (
                        <span key={w.id} className="loc-ward">
                          {w.name}
                          <button className="loc-ward-x" title={t("ဖျက်မည်")} onClick={() => del(`id=${w.id}`, w.name)}>×</button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
