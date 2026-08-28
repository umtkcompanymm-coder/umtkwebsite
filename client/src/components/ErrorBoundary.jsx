import { Component } from 'react';

// lazy chunk များ load မအောင်ခြင်း / runtime error များအတွက် — ဘာမှမပြတော့ဘဲ လွတ်နေမည့်အစား
// ပြန်လည်စမ်းရန် ခလုတ်ပါသော အမှားစာမျက်နှာ ပြသည် (Tab ဖွင့်ထားကြာလျှင် network ပြတ်တတ်သည်)
//
// chunk-load error (deploy ပြီးနောက် chunk နာမည်များ ပြောင်းသွား၍ tab အဟောင်းက နာမည်ဟောင်း ဆွဲရင် 404)
// ဖြစ်လျှင် — error screen မပြဘဲ တစ်ကြိမ် auto-reload လုပ်သည် (အသစ် index.html → chunk အသစ် → အလိုအလျောက် ပြန်ကောင်း)။
// Loop မဖြစ်ရန် sessionStorage ဖြင့် တစ်ကြိမ်သာ လုပ်သည် — ပြန်ဖြစ်လျှင် ခလုတ်ပါသော screen ပြသည်။
// chunk-load error ဖြစ်/မဖြစ် စစ်သည် — export (unit test အတွက်)
export function isChunkLoadError(err) {
  const msg = String((err && err.message) || err || '');
  return /Loading chunk|dynamically imported module|ChunkLoadError|error loading dynamically/i.test(msg);
}

export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error) {
    try {
      console.error('[ErrorBoundary]', error);
      if (isChunkLoadError(error)) {
        try {
          if (!sessionStorage.getItem('eb-auto-reloaded')) {
            sessionStorage.setItem('eb-auto-reloaded', '1');
            window.location.reload();
          }
        } catch { /* sessionStorage မရလျှင် screen သို့ ပြသည် */ }
      }
    } catch { /* ignore */ }
  }

  handleRetry = () => {
    // chunk ပြန်ဆွဲရန် — cache ရှင်းပြီး စာမျက်နှာ ပြန်ဖွင့်
    this.setState({ error: null });
    if ('caches' in window) {
      caches.keys().then((keys) => keys.forEach((k) => caches.delete(k))).catch(() => null);
    }
    window.location.reload();
  };

  render() {
    if (!this.state.error) return this.props.children;
    const isChunk = isChunkLoadError(this.state.error);
    const msg = String((this.state.error && this.state.error.message) || '');
    return (
      <div className="page-loader" style={{ minHeight: '45vh' }}>
        <div className="card card-pad empty" style={{ maxWidth: 420, textAlign: 'center' }}>
          <div style={{ fontSize: 40 }}>📡</div>
          <h3>{isChunk ? 'စာမျက်နှာ အသစ်ပြန်ဖွင့်ရန် လိုပါသည်' : 'စာမျက်နှာ ဖွင့်၍မရပါ'}</h3>
          <p className="text-sm muted" style={{ lineHeight: 1.6 }}>
            {isChunk ? (
              <>App ကို အပ်ဒိတ် လုပ်ထားပြီးဖြစ်သည် — အောက်က ခလုတ်နှိပ်ပါက အသစ်ဆုံး ဗားရှင်းဖြင့် ပြန်ဖွင့်ပါမည်။</>
            ) : (
              <>အင်တာနက် ဆက်သွယ်မှု ပြဿနာ (သို့) ဝန်ဆောင်မှုအား ထပ်မံချိတ်ဆက်နေခြင်းကြောင့် ဖြစ်နိုင်ပါသည်။<br />
              Tab ဖွင့်ထားကြာပါက အောက်က ခလုတ်နှိပ်ပြီး ပြန်လည်စတင်နိုင်ပါသည်။</>
            )}
          </p>
          {!isChunk && msg && (
            <div className="text-xs muted" style={{ marginTop: 6, wordBreak: 'break-word', opacity: 0.6 }}>{msg.slice(0, 200)}</div>
          )}
          <div className="row" style={{ justifyContent: 'center', gap: 10 }}>
            <button className="btn btn-primary" onClick={this.handleRetry}>🔄 {isChunk ? 'အသစ်ပြန်ဖွင့်ရန်' : 'ပြန်လည်စစ်ဆေးရန်'}</button>
            <button className="btn btn-ghost" onClick={() => window.location.href = '/'}>ပင်မစာမျက်နှာ</button>
          </div>
        </div>
      </div>
    );
  }
}
