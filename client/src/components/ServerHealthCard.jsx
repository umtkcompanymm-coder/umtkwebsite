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
  // 🔁 restart — စာသား ရိုက်အတည်ပြု + health poll
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [err, setErr] = useState('');
  const [restarting, setRestarting] = useState(false);
  const [pollSec, setPollSec] = useState(0);
  const [backOnlineSec, setBackOnlineSec] = useState(null);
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

  // 🔁 ဆာဗာ ပြန်စ — `POST /api/system/restart` (2026-11-20)
  //    response 202 ရပြီးနောက် `/api/health` ကို ၂ စက္ကန့်ခြား poll လုပ်၍
  //    (ကျချိန် တွေ့ → ပြန်တက်ချိန်) ကို ကတ်တွင် ပြသည် (120s အထိ)
  const pollHealth = useCallback(() => {
    const t0 = Date.now();
    let sawDown = false;
    let done = false;
    setRestarting(true);
    setBackOnlineSec(null);
    setPollSec(0);
    const tick = async () => {
      if (!aliveRef.current || done) return;
      const sec = Math.round((Date.now() - t0) / 1000);
      setPollSec(sec);
      try {
        const r = await fetch('/api/health', { cache: 'no-store' });
        if (r.ok) {
          if (sawDown) {
            done = true;
            setBackOnlineSec(sec);
            setRestarting(false);
            load(true);
            return;
          }
        } else {
          sawDown = true;
        }
      } catch {
        sawDown = true;                    // ဆာဗာ ရပ်နေချိန် — ဆက်စောင့်
      }
      if (sec >= 120) {
        done = true;
        setRestarting(false);
        setErr('ဆာဗာ ၂ မိနစ်အတွင်း ပြန်မ တက်လာပါ — ကိုယ်တိုင် စစ်ဆေးပါ');
        return;
      }
      setTimeout(tick, 2000);
    };
    tick();
  }, [load]);

  const doRestart = async () => {
    const text = typed.trim();
    if (text !== 'RESTART') {
      setErr('အတည်ပြုရန် RESTART ဟု ရိုက်ထည့်ပါ');
      return;
    }
    setErr('');
    try {
      await api.post('/api/system/restart', { confirm: text });
      setConfirmOpen(false);
      setTyped('');
      pollHealth();
    } catch (e) {
      setErr(e?.message || 'ပြန်စ၍ မရပါ');
    }
  };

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
          <div className="text-xs muted">{t('အက်ပ် run time (systemd)')}</div>
          <div className="bold text-sm" style={{ margin: '6px 0 4px' }}>
            {fmtDuration(info.app?.service?.uptime_sec ?? info.app?.uptime_sec)}
          </div>
          <div className="text-xs muted">
            process {fmtDuration(info.app?.uptime_sec)} · RSS {fmtBytes(info.app?.rss)}
          </div>
        </div>
        <div style={{ minWidth: 160 }}>
          <div className="text-xs muted">{t('နောက်ဆုံး ပြန်စချိန်')}</div>
          <div className="bold text-sm" style={{ margin: '6px 0 4px' }}>
            {info.app?.service?.last_restart_at
              ? new Date(info.app.service.last_restart_at).toLocaleString()
              : '—'}
          </div>
          <div className="text-xs muted" title={info.app?.service?.name || ''}>
            {info.app?.service
              ? `${info.app.service.name}.service · ${info.app.service.state}`
                + (info.app.service.restarts != null ? ` · NRestarts ${info.app.service.restarts}` : '')
              : t('systemd မ ရှိပါ')}
          </div>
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

      {/* 🔁 ဆာဗာ ပြန်စခြင်း — superadmin သီးသန့် (ကတ် အောက်ခြေ) */}
      <div style={{ marginTop: 14, borderTop: '1px solid var(--border)', paddingTop: 12 }}>
        <div className="row-between" style={{ gap: 8, alignItems: 'center' }}>
          <div style={{ minWidth: 0 }}>
            <div className="text-sm bold">{t('ဆာဗာ ပြန်စမည်')}</div>
            <div className="text-xs muted">
              {restarting
                ? (backOnlineSec != null
                    ? `${t('ပြန်တက်လာပြီ')} · ${backOnlineSec}s`
                    : `${t('ပြန်တက်လာသည်အထိ စောင့်နေသည်')}… ${pollSec}s`)
                : t('app process ကို systemd ဖြင့် ပြန်စမည် — site ~၂၀–၄၀ စက္ကန့် ရပ်မည်')}
            </div>
          </div>
          {!confirmOpen && !restarting && (
            <button
              type="button"
              className="btn btn-sm btn-outline"
              onClick={() => { setConfirmOpen(true); setTyped(''); setErr(''); }}
              disabled={info.restart?.enabled === false}
              title={info.restart?.enabled === false ? t('restart helper မ တပ်ရသေးပါ') : ''}
            >
              {t('ပြန်စမည်')}
            </button>
          )}
        </div>

        {confirmOpen && !restarting && (
          <div style={{ marginTop: 10 }}>
            <div className="text-xs muted" style={{ marginBottom: 6 }}>
              {t('အတည်ပြုရန် RESTART ဟု ရိုက်ထည့်ပါ')}
            </div>
            <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
              <input
                className="input input-sm"
                style={{ maxWidth: 200 }}
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                placeholder="RESTART"
                autoComplete="off"
                spellCheck={false}
              />
              <button type="button" className="btn btn-sm btn-outline" disabled={typed.trim() !== 'RESTART' || busy} onClick={doRestart}>
                {t('အတည်ပြု၍ ပြန်စမည်')}
              </button>
              <button type="button" className="btn btn-sm btn-outline" onClick={() => { setConfirmOpen(false); setErr(''); }}>
                {t('မလုပ်တော့')}
              </button>
            </div>
            {err && <div className="text-xs" style={{ color: '#dc2626', marginTop: 6 }}>{err}</div>}
          </div>
        )}

        {backOnlineSec != null && (
          <div className="text-xs" style={{ color: '#16a34a', marginTop: 8 }}>✓ {t('health 200 — ဆာဗာ ပြန်တက်လာပါပြီ')}</div>
        )}
      </div>
    </div>
  );
}
