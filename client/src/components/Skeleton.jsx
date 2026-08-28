// ============================================================
// Skeleton loaders — spinner အစား စာမျက်နှာပုံသဏ္ဍာန်အတိုင်း
// ဖျော့တဖျော့ (shimmer) ပြသော loading အစိတ်အပိုင်းများ
// ============================================================

// အခြေခံ shimmer block
export default function Skeleton({ w = '100%', h = 14, r = 6, className = '', style }) {
  return (
    <div
      className={`sk ${className}`}
      style={{ width: w, height: h, borderRadius: r, ...style }}
      aria-hidden="true"
    />
  );
}

// စာကြောင်း ၂–၄ တန်း (paragraph ပုံစံ)
export function SkLines({ count = 3, lastW = '55%', h = 13, style }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 9, ...style }} aria-hidden="true">
      {Array.from({ length: count }).map((_, i) => (
        <Skeleton key={i} h={h} w={i === count - 1 ? lastW : '100%'} />
      ))}
    </div>
  );
}

// စာတန်းတစ်ကြောင်း + အတိုတစ်ကြောင်း
export function SkTitle({ w = '38%' }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }} aria-hidden="true">
      <Skeleton h={18} w={w} />
      <Skeleton h={11} w="62%" />
    </div>
  );
}

// Property ကတ်ပုံစံ (ပုံ + စာကြောင်းများ) — website listing / admin cards
export function SkCard({ lines = 3 }) {
  return (
    <div className="sk-card" aria-hidden="true">
      <Skeleton h={150} r={0} />
      <div style={{ padding: 13, display: 'flex', flexDirection: 'column', gap: 9 }}>
        <Skeleton h={15} w="72%" />
        <Skeleton h={12} w="88%" />
        <Skeleton h={12} w="48%" />
        <Skeleton h={17} w="34%" />
      </div>
    </div>
  );
}

// Card grid (website listing ကဲ့သို့) — count ကို ကိုယ်တိုင်ရွေး
export function SkGrid({ count = 6, cols = 3, minW = 240 }) {
  return (
    <div
      style={{
        display: 'grid',
        gap: 18,
        gridTemplateColumns: `repeat(auto-fill, minmax(${minW}px, 1fr))`,
      }}
      aria-hidden="true"
    >
      {Array.from({ length: count }).map((_, i) => (
        <SkCard key={i} />
      ))}
    </div>
  );
}

// ဇယား (table) — ခေါင်းစီး + အတန်းများ
export function SkTableRows({ rows = 6, cols = 7 }) {
  return (
    <div className="sk-table" style={{ '--sk-cols': cols }} aria-hidden="true">
      <div className="sk-tr sk-head">
        {Array.from({ length: cols }).map((_, i) => (
          <Skeleton key={i} h={13} w={i === 0 ? '46%' : '74%'} />
        ))}
      </div>
      {Array.from({ length: rows }).map((_, r) => (
        <div className="sk-tr" key={r}>
          {Array.from({ length: cols }).map((_, i) => (
            <Skeleton key={i} h={13} w={i === 0 ? '46%' : r % 3 === 0 ? '58%' : '74%'} />
          ))}
        </div>
      ))}
    </div>
  );
}

// Stat ကတ် ၄ ခု (Dashboard ထိပ်ပိုင်း)
export function SkStatCards({ count = 4 }) {
  return (
    <div className="sk-stats" aria-hidden="true">
      {Array.from({ length: count }).map((_, i) => (
        <div className="sk-stat" key={i}>
          <Skeleton h={12} w="52%" />
          <Skeleton h={26} w="38%" />
          <Skeleton h={11} w="70%" />
        </div>
      ))}
    </div>
  );
}

// Chart / ဇယားကွက် (bar chart ပုံစံ)
export function SkChart({ bars = 10, h = 220 }) {
  return (
    <div className="sk-chart" style={{ height: h }} aria-hidden="true">
      {Array.from({ length: bars }).map((_, i) => (
        <Skeleton key={i} h={`${28 + ((i * 37) % 55)}%`} w={14} r={4} />
      ))}
    </div>
  );
}

// မြေပုံ placeholder
export function SkMap({ h = 340 }) {
  return <Skeleton h={h} r={12} />;
}

// ============================================================
// စာမျက်နှာပုံစံအလိုက် loader — Suspense/route ပြောင်းချိန် သုံးရန်
// ============================================================
export function PageSkeleton({ variant = 'generic' }) {
  if (variant === 'dashboard') {
    return (
      <div className="sk-page" aria-hidden="true">
        <SkTitle w="24%" />
        <SkStatCards />
        <div className="sk-row">
          <div className="sk-panel" style={{ flex: 2 }}>
            <Skeleton h={16} w="34%" />
            <SkChart />
          </div>
          <div className="sk-panel" style={{ flex: 1 }}>
            <Skeleton h={16} w="44%" />
            <SkLines count={5} />
          </div>
        </div>
        <div className="sk-panel">
          <Skeleton h={16} w="28%" />
          <SkTableRows rows={4} cols={5} />
        </div>
      </div>
    );
  }

  if (variant === 'listing') {
    return (
      <div className="sk-page" aria-hidden="true">
        <SkTitle w="20%" />
        <SkGrid count={6} />
      </div>
    );
  }

  if (variant === 'table') {
    return (
      <div className="sk-page" aria-hidden="true">
        <SkTitle w="22%" />
        <div className="sk-row" style={{ gap: 10 }}>
          <Skeleton h={38} w={180} r={9} />
          <Skeleton h={38} w={240} r={9} />
        </div>
        <SkTableRows rows={6} cols={8} />
      </div>
    );
  }

  if (variant === 'detail') {
    return (
      <div className="sk-page" aria-hidden="true">
        <div className="sk-row">
          <div style={{ flex: 2 }}>
            <Skeleton h={300} r={12} />
            <div style={{ marginTop: 16 }}>
              <SkLines count={4} />
            </div>
          </div>
          <div style={{ flex: 1 }}>
            <div className="sk-panel">
              <Skeleton h={16} w="46%" />
              <SkLines count={3} />
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (variant === 'form') {
    return (
      <div className="sk-page" aria-hidden="true">
        <SkTitle w="26%" />
        <div className="sk-panel">
          <div className="sk-form-grid">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                <Skeleton h={11} w="34%" />
                <Skeleton h={38} />
              </div>
            ))}
          </div>
          <div style={{ marginTop: 18 }}>
            <SkLines count={4} />
          </div>
        </div>
      </div>
    );
  }

  if (variant === 'map') {
    return (
      <div className="sk-page" aria-hidden="true">
        <SkTitle w="22%" />
        <SkMap h={420} />
      </div>
    );
  }

  // generic — ခေါင်းစဉ် + panel ၂ ခု
  return (
    <div className="sk-page" aria-hidden="true">
      <SkTitle w="24%" />
      <div className="sk-panel">
        <SkLines count={4} />
      </div>
      <div className="sk-panel">
        <SkLines count={6} />
      </div>
    </div>
  );
}
