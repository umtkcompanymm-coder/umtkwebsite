// ============================================================
//  🖥️ Server health ကတ် — Super Admin Dashboard သီးသန့်
//
//  ပြသသည် — disk သုံးမှု · RAM သုံးမှု · app/server run time · project တည်နေရာ
//  📡 `GET /api/system` (ဆာဗာက 10s cache လုပ်ထားသည်)
//
//  ⚡ Performance —
//    ① poll ၁၅ စက္ကန့် — ဆာဗာ cache (10s) ထက် မမြန်စေရ (အလကား request မပို့)
//    ② tab မမြင်ရချိန် (`document.hidden`) poll ရပ် — နောက်ခံ tab များက ဆာဗာကို မနှောင့်ရ
//    ③ request တစ်ခု ပြေးနေစဉ် ထပ် မပို့ (in-flight guard)
//    ④ unmount ပြီးနောက် ရလဒ် ပြန်မလာစေရန် `alive` flag — state update မလုပ်
// ============================================================
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { useLang } from '../context/LangContext.jsx';
import { fmtBytes, fmtDuration } from '../lib/bytes.js';

const POLL_MS = 15000;

/** သုံးမှု % → အရောင် (75% မှ စ၍ သတိပေး · 90% မှ အနီ) */
function usageColor(pct) {
  if (pct >= 90) return '#dc2626';
  if (pct >= 75) return '#d97706';
  return '#16a34a';
}

function Meter({ label, value, sub, pct }) {
  const v = Math.max(0, Math.min(100, Number(pct) || 0));
  return (
    <div style={{ minWidth: 160 }}>
      <div className="row-between" style={{ gap: 8, alignItems: 'baseline' }}>
        <span className="text-xs muted">{label}</span>
        <span className="bold text-sm">{value}</span>
      </div>
      <div style={{ height: 7, borderRadius: 999, background: 'var(--border)', overflow: 'hidden', margin: '6px 0 4px' }}>
        <div style={{ width: `${v}%`, height: '100%', background: usageColor(v), transition: 'width .3s ease' }} />
      </div>
      <div className="text-xs muted">{sub}</div>
    </div>
  );
}

export default function ServerHealthCard() {
  const { t } = useLang();
  const [info, setInfo] = useState(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const aliveRef = useRef(true);
  const busyRef = useRef(false);

  const load = useCallback(async (force = false) => {
    if (busyRef.current) return;          // in-flight guard — request မထပ်စေရ
    busyRef.current = true;
    setBusy(true);
    try {
      const data = await api.get(`/api/system${force ? '?refresh=1' : ''}`);
      if (!aliveRef.current) return;
      setInfo(data);
      setFailed(false);
    } catch {
      if (!aliveRef.current) return;
      setFailed(true);                     // ခွင့်မရ/ဆာဗာ ကျ — ကတ်ကို ဖျောက်စရာ မလို၊ စာသား ပြ
    } finally {
      if (aliveRef.current) setBusy(false);
      busyRef.current = false;
    }
  }, []);

  useEffect(() => {
    aliveRef.current = true;
    load();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') load();   // နောက်ခံ tab မှာ မခေါ်
    }, POLL_MS);
    // tab ပြန်ပေါ်ချိန် — ချက်ချင်း refresh (စောင့်ဆိုင်းချိန် မလိုအပ်)
    const onVisible = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      aliveRef.current = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [load]);

  if (failed && !info) {
    return (
      <div className="card card-pad mb-4">
        <div className="card-title">{t('🖥️ ဆာဗာ အခြေအနေ')}</div>
        <div className="muted text-sm">{t('ဆာဗာ အခြေအနေ ဖတ်၍ မရပါ')}</div>
      </div>
    );
  }
  if (!info) return null;   // ပထမ ခေါ်မှု မပြီးသေး — ဘာမှ မပြ (layout မခုန်စေရ)

  const disk = info.disk;
  const mem = info.system?.mem || {};
  return (
    <div className="card card-pad mb-4">
      <div className="row-between mb-2" style={{ gap: 8, alignItems: 'center' }}>
        <div>
          <div className="card-title">{t('🖥️ ဆာဗာ အခြေအနေ')}</div>
          <div className="text-xs muted">
            {info.host} · {info.platform} · {info.node}
            {info.system?.cpus ? ` · ${info.system.cpus} vCPU` : ''}
            {Array.isArray(info.system?.load_avg) ? ` · load ${info.system.load_avg.join(' / ')}` : ''}
          </div>
        </div>
        <div className="row" style={{ gap: 8, alignItems: 'center' }}>
          <span className="text-xs muted" title={info.generated_at}>
            {t('နောက်ဆုံး စစ်ချိန်')} {new Date(info.generated_at).toLocaleTimeString()}
          </span>
          <button type="button" className="btn btn-sm btn-outline" onClick={() => load(true)} disabled={busy}>
            {t('ပြန်စစ်မည်')}
          </button>
        </div>
      </div>

      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 16 }}>
        {disk && (
          <Meter
            label={t('ဒစ်ခ် သုံးမှု')}
            pct={disk.used_pct}
            value={`${disk.used_pct}%`}
            sub={`${fmtBytes(disk.used)} / ${fmtBytes(disk.total)} · ${fmtBytes(disk.free)}`}
          />
        )}
        {mem.total > 0 && (
          <Meter
            label={t('RAM သုံးမှု')}
            pct={mem.used_pct}
            value={`${mem.used_pct}%`}
            sub={`${fmtBytes(mem.used)} / ${fmtBytes(mem.total)}`}
          />
        )}
        <div style={{ minWidth: 160 }}>
          <div className="text-xs muted">{t('အက်ပ် run time')}</div>
          <div className="bold text-sm" style={{ margin: '6px 0 4px' }}>{fmtDuration(info.app?.uptime_sec)}</div>
          <div className="text-xs muted">RSS {fmtBytes(info.app?.rss)}</div>
        </div>
        <div style={{ minWidth: 160 }}>
          <div className="text-xs muted">{t('ဆာဗာ run time')}</div>
          <div className="bold text-sm" style={{ margin: '6px 0 4px' }}>{fmtDuration(info.system?.uptime_sec)}</div>
          <div className="text-xs muted">{t('Project တည်နေရာ')}</div>
        </div>
      </div>

      <div className="text-xs muted" style={{ marginTop: 10, fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', wordBreak: 'break-all' }} title={info.project?.cwd}>
        {info.project?.root}
      </div>
    </div>
  );
}
