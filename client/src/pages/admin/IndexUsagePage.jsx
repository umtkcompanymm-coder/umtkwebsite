import { useCallback, useEffect, useState } from 'react';
import { api, fmtDateTime } from '../../api.js';
import { useLang } from '../../context/LangContext.jsx';
import TableMoreHint from '../../components/TableMoreHint.jsx';

// 📊 Index အသုံးပြုမှု trend — `/api/admin/index-usage` (ဖတ်ရုံ) မှ ဒေတာ။
// ⚠ ဤစာမျက်နှာသည် ဆာဗာပေါ်တွင် `npm run db:index-watch` ကို မ ပြေးဘဲ ကြည့်နိုင်ရန် ဖြစ်သည် —
//    လက်ရှိ pg_stat ကို တိုက်ရိုက် query ၍ cron က သိမ်းထားသည့် snapshot နှင့် နှိုင်းယှဉ်ပြသည်။
const mb = (b) => {
  const n = Number(b) || 0;
  if (n >= 1048576) return `${(n / 1048576).toFixed(1)} MB`;
  return `${Math.round(n / 1024)} kB`;
};

export default function IndexUsagePage() {
  const { t } = useLang();
  const [data, setData] = useState(null);
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const [minGrowth, setMinGrowth] = useState(100);

  const load = useCallback(async () => {
    setBusy(true);
    setErr(null);
    try {
      const res = await api.get(`/api/admin/index-usage?minGrowth=${encodeURIComponent(minGrowth)}`);
      setData(res);
    } catch (e) {
      setErr(e.message || t('စာမျက်နှာ ဖွင့်မရပါ'));
    } finally {
      setBusy(false);
    }
  }, [minGrowth, t]);

  useEffect(() => { load(); }, [load]);

  const s = data?.summary || {};
  const trend = data?.trend || {};
  const hist = data?.history || {};

  const box = (label, value, tone) => (
    <div className="card card-pad" style={{ padding: '12px 14px' }}>
      <div className="text-xs muted">{label}</div>
      <div style={{ fontSize: 22, fontWeight: 700, marginTop: 2, color: tone }}>{value}</div>
    </div>
  );

  return (
    <div className="grid" style={{ gap: 16 }}>
      <div className="card card-pad">
        <div className="row-between" style={{ gap: 12, flexWrap: 'wrap' }}>
          <div>
            <div className="card-title">📊 {t('အညွှန်း အသုံးပြုမှု (လမ်းကြောင်း)')}</div>
            <p className="text-sm muted" style={{ marginTop: 4 }}>
              {t('ဆာဗာပေါ်တွင် script မ ပြေးဘဲ ဤစာမျက်နှာမှ တိုက်ရိုက် ကြည့်နိုင်သည် · cron က သိမ်းထားသည့် snapshot နှင့် နှိုင်းယှဉ်သည်')}
            </p>
          </div>
          <div className="row" style={{ gap: 8, alignItems: 'center' }}>
            <label className="text-xs muted">
              {t('တန်း တိုးမှု သတ်မှတ်ချက်')}{' '}
              <select className="input" value={minGrowth} onChange={(e) => setMinGrowth(Number(e.target.value))}>
                <option value={1}>1</option>
                <option value={100}>100</option>
                <option value={500}>500</option>
                <option value={1000}>1000</option>
              </select>
            </label>
            <button type="button" className="btn btn-outline btn-sm" disabled={busy} onClick={load}>
              {busy ? '…' : `🔄 ${t('ပြန်လည်စစ်မည်')}`}
            </button>
          </div>
        </div>

        {err && <p className="text-sm" role="alert" style={{ marginTop: 8, color: '#b91c1c' }}>⚠️ {err}</p>}

        {data && (
          <>
            <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10, marginTop: 12 }}>
              {box(t('အညွှန်း စုစုပေါင်း'), s.indexes ?? 0)}
              {box(t('ဤကာလ ဖတ်မှု တိုးသည့် အညွှန်း'), s.scanned ?? 0)}
              {box(t('တန်း တိုးလာသော်လည်း ဖတ်မှု 0'), s.growing_unused ?? 0, (s.growing_unused ? '#b45309' : undefined))}
              {box(t('[dup] (အခြား အညွှန်း က ဖုံးထား)'), s.dups ?? 0)}
              {box(`${t('တန်း ≥')} ${data.big_rows} ${t('တွင် မ သုံးရသေး')}`, s.unused_on_big ?? 0)}
              {box(t('စုစုပေါင်း အရွယ်'), mb(s.total_size_b))}
            </div>

            <p className="text-xs muted" style={{ marginTop: 10 }}>
              snapshot — {hist.count || 0} · {t('အစောဆုံး')} {hist.earliest ? fmtDateTime(hist.earliest) : '—'} · {t('နောက်ဆုံး')} {hist.latest ? fmtDateTime(hist.latest) : '—'}
              {' · '}{t('ဖိုင်')} <code>{hist.source || '—'}</code>
            </p>
            {!hist.count && (
              <p className="text-xs" style={{ marginTop: 4, color: '#b45309' }}>
                ⚠️ {t('မှတ်တမ်း snapshot မ ရသေးပါ — cron (သို့) npm run db:index-watch က snapshot သိမ်းပြီးလျှင် လမ်းကြောင်း ပေါ်လာမည်')}
              </p>
            )}
          </>
        )}
      </div>

      {data && (trend.growing_unused || []).length > 0 && (
        <div className="card card-pad" style={{ borderColor: 'rgba(180,83,9,0.5)', background: 'rgba(180,83,9,0.06)' }}>
          <div className="card-title">⚠️ {t('တန်း တိုးလာသော်လည်း ဖတ်မှု 0 ဖြစ်နေသည့် အညွှန်း — ဖျက်ရန် စဉ်းစားပါ')}</div>
          <ul className="text-sm" style={{ marginTop: 8, paddingLeft: 18 }}>
            {trend.growing_unused.map((g) => (
              <li key={g.key}>
                <b>{g.key}</b> — {t('တန်း')} +{g.d_rows} · {mb(g.size_b)} · {t('ဖတ်မှု')} {g.scans}
              </li>
            ))}
          </ul>
          <p className="text-xs muted" style={{ marginTop: 6 }}>
            {t('ဖျက်ခင် — docs/PROJECT-GUIDE.md §၅.၁၁ “index ဖျက်ခြင်း စည်းမျဉ်း” ကို ကြည့်ပါ')}
          </p>
        </div>
      )}

      <div className="card card-pad">
        <div className="card-title">📈 {t('ဖတ်မှု တိုးမှု အများဆုံး အညွှန်း များ')}</div>
        <p className="text-sm muted" style={{ marginTop: 4 }}>
          {trend.baseline
            ? t('နှိုင်းယှဉ်ရန် snapshot မ ရှိသေးပါ — နောက် snapshot ရပြီးလျှင် ဤနေရာတွင် ပြမည်')
            : `${t('ဤကာလ')} ${trend.since ? fmtDateTime(trend.since) : '—'}`}
        </p>
        {!trend.baseline && (
          <div className="table-wrap" style={{ marginTop: 8 }}>
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{t('အညွှန်း')}</th>
                    <th>{t('ဖတ်မှု တိုးမှု')}</th>
                    <th>{t('တန်း တိုးမှု')}</th>
                  </tr>
                </thead>
                <tbody>
                  {(trend.top || []).length ? trend.top.map((r) => (
                    <tr key={r.key}>
                      <td className="text-sm">{r.key}</td>
                      <td className="bold">+{r.d_scans}</td>
                      <td className="text-xs muted">{r.d_rows > 0 ? `+${r.d_rows}` : (r.d_rows ?? '—')}</td>
                    </tr>
                  )) : (
                    <tr><td colSpan={3} className="text-sm muted">{t('ဤကာလအတွင်း ဖတ်မှု တိုးသည့် အညွှန်း မ ရှိပါ')}</td></tr>
                  )}
                </tbody>
              </table>
              <TableMoreHint />
            </div>
          </div>
        )}
      </div>

      {data && (data.tables || []).map((tb) => (
        <div className="card card-pad" key={tb.table}>
          <div className="row-between">
            <div className="card-title">🗂 {tb.table}</div>
            <span className="text-xs muted">{t('တန်း')} {tb.rows} · {tb.indexes.length} {t('အညွှန်း')} · {mb(tb.size_b)}</span>
          </div>
          <div className="table-wrap" style={{ marginTop: 8 }}>
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{t('အညွှန်း')}</th>
                    <th>{t('ဖတ်မှု')}</th>
                    <th>{t('ဖတ်မှု တိုးမှု')}</th>
                    <th>{t('တန်း')}</th>
                    <th>{t('တန်း တိုးမှု')}</th>
                    <th>{t('အရွယ်')}</th>
                    <th>{t('အခြေအနေ')}</th>
                  </tr>
                </thead>
                <tbody>
                  {tb.indexes.map((i) => (
                    <tr key={i.idx}>
                      <td>
                        <div className="text-sm bold">{i.idx}</div>
                        <div className="text-xs muted">{(i.cols || []).join(', ')}{i.predicate ? ` WHERE ${i.predicate}` : ''}</div>
                      </td>
                      <td>{i.scans}</td>
                      <td className={i.d_scans > 0 ? 'bold' : 'text-xs muted'}>{i.d_scans == null ? '—' : (i.d_scans > 0 ? `+${i.d_scans}` : i.d_scans)}</td>
                      <td className="text-xs muted">{i.rows}</td>
                      <td className="text-xs muted">{i.d_rows == null ? '—' : (i.d_rows > 0 ? `+${i.d_rows}` : i.d_rows)}</td>
                      <td className="text-xs muted">{i.size}</td>
                      <td className="text-xs">
                        {i.dup ? `🔁 ${t('ဖုံးထားသည်')}` : i.unused ? `⚠ ${t('မ သုံးရသေး')}` : (i.prim ? '[pkey]' : i.uniq ? '[unique]' : '')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <TableMoreHint />
            </div>
          </div>
        </div>
      ))}

      <div className="card card-pad">
        <div className="card-title">📄 {t('စစ်ဆေးမှု ရလဒ် ဖတ်ရန်')}</div>
        <ul className="text-sm" style={{ marginTop: 8, paddingLeft: 18 }}>
          <li>{t('ဤစာမျက်နှာသည် လက်ရှိ အခြေအနေကို တိုက်ရိုက် ပြသည် — cron (တနင်္လာ 03:20) က snapshot သိမ်းတိုင်း လမ်းကြောင်း အသစ် ဖြစ်လာသည်')}</li>
          <li>{t('log ဖိုင်')} — <code>/var/log/realestate-index-usage.log</code></li>
          <li>{t('သတိပေးချက် ရှာရန်')} — <code>grep "[ALERT]" /var/log/realestate-index-usage.log</code></li>
          <li>{t('လက်ဖြင့် ပြေးရန် (ဆာဗာ)')} — <code>cd /opt/realestate/server &amp;&amp; npm run db:index-watch</code></li>
        </ul>
      </div>
    </div>
  );
}
