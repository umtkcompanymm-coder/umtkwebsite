import { useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useLang } from '../context/LangContext.jsx';
import { useToast } from './Toast.jsx';

// 🔐 စကားဝှက် ပြောင်းရန် ဖိအားပေးခြင်း — အားနည်းသော မူလ password (admin123 ကဲ့သို့) ဖြင့် ဝင်ထားသော
// အကောင့်အတွက် — မပြောင်းမချင်း App အတွင်း ဘာမှ လုပ်လို့မရအောင် ပိတ်ထားသည် (full-screen)
export default function ForcePasswordChange() {
  const { t } = useLang();
  const { user, logout, refreshUser } = useAuth();
  const { toast } = useToast();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (!current) return toast('လက်ရှိ စကားဝှက် ထည့်ပါ', 'warning');
    if (next.length < 8) return toast('စကားဝှက်အသစ်သည် အနည်းဆုံး 8 လုံး ရှိရပါမည်', 'warning');
    if (next !== confirm) return toast('စကားဝှက်အသစ် နှစ်ခု မတူပါ', 'warning');
    if (next === current) return toast('လက်ရှိ စကားဝှက်နှင့် မတူသော အသစ် ထည့်ပါ', 'warning');
    setBusy(true);
    try {
      await api.post('/api/auth/change-password', { current_password: current, new_password: next });
      toast('စကားဝှက် ပြောင်းလဲပြီးပါပြီ — စနစ်ကို ဆက်လက်သုံးနိုင်ပါပြီ');
      setCurrent(''); setNext(''); setConfirm('');
      await refreshUser(); // must_change_password=false ဖြင့် ပြန်ယူ → ဖန်သားပြင် အလိုအလျောက် ဖွင့်သည်
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 20, background: 'linear-gradient(135deg, var(--brand-800, #0f3d21), var(--brand, #14532d))' }}>
      <div className="card card-pad" style={{ width: '100%', maxWidth: 420 }}>
        <div style={{ textAlign: 'center', marginBottom: 14 }}>
          <div style={{ fontSize: 40 }}>🔐</div>
          <h2 style={{ margin: '8px 0 4px' }}>{t('စကားဝှက် ပြောင်းရန် လိုအပ်ပါသည်')}</h2>
          <p className="text-sm muted" style={{ margin: 0 }}>
            {user?.full_name || user?.username} — သင့်အကောင့်သည် အားနည်းသော မူလ စကားဝှက်ဖြင့် ကျန်နေသေးသည်။
            လုံခြုံရေး အကြောင်းပြချက်ဖြင့် စကားဝှက်အသစ် သတ်မှတ်ပြီးမှသာ စနစ်ကို သုံးနိုင်ပါမည်။
          </p>
        </div>
        <form onSubmit={submit} className="col" style={{ gap: 12 }}>
          <div className="field">
            <label>{t('လက်ရှိ စကားဝှက်')}</label>
            <input className="input" type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" placeholder="••••••••" />
          </div>
          <div className="field">
            <label>{t('စကားဝှက်အသစ် (အနည်းဆုံး 8 လုံး)')}</label>
            <input className="input" type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" placeholder={t("အက္ခရာ + ဂဏန်း ရောထားပါ")} />
          </div>
          <div className="field">
            <label>{t('စကားဝှက်အသစ် ပြန်ရိုက်ပါ')}</label>
            <input className="input" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" placeholder={t("ထပ်ရိုက်ပါ")} />
          </div>
          <button className="btn btn-primary" type="submit" disabled={busy} style={{ width: '100%' }}>
            {busy ? t('ပြောင်းနေသည်…') : t('🔑 စကားဝှက် ပြောင်းမည်')}
          </button>
          <button type="button" className="btn btn-ghost" style={{ width: '100%' }} onClick={logout}>{t('ထွက်မည်')}</button>
        </form>
      </div>
    </div>
  );
}
