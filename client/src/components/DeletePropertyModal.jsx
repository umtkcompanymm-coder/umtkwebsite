// ============================================================
//  🗑 အိမ်ခြံမြေ ဖျက်ခြင်း — ၂ ဆင့် အတည်ပြုချက် (Agent Delete Warning + စကားဝှက်)
//  · အရောင်းအဝယ် မှတ်တမ်း ရှိလျှင် server က 409 ဖြင့် ပိတ်ထားသည် — ဤ UI က အရင် ပြ၍
//    "Status ကို မရောင်းတော့ ပြောင်းပါ" လမ်းညွှန်သည် (ဒေတာ ချိတ်ဆက်မှု မ ပြတ်စေရ)
//  · ဖျက်ခွင့် ရှိလျှင် ဘာ ပျက်မည် (ဓာတ်ပုံ/ဗီဒီယို/စာရွက် · မေးမြန်းချက် · ဖိုင်) ကို အတိအကျ ပြ
//  · admin က ကိုယ်ပိုင် စကားဝှက် + အိမ် ကုဒ် · agent က ကိုယ်ပိုင် စကားဝှက် (server က bcrypt စစ်)
// ============================================================
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useLang } from '../context/LangContext.jsx';
import { useToast } from './Toast.jsx';
import Modal from './Modal.jsx';

export default function DeletePropertyModal({
  open,
  onClose,
  onDeleted,
  property,
  endpoint = '/api/properties',
  requireCode = false,
  editHref = '',
}) {
  const { t } = useLang();
  const { toast } = useToast();
  const [impact, setImpact] = useState(null);
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open || !property?.id) return undefined;
    let alive = true;
    setImpact(null); setPassword(''); setCode(''); setError('');
    api.get(`${endpoint}/${property.id}/delete-impact`)
      .then((r) => { if (alive) setImpact(r); })
      .catch((e) => { if (alive) setError(e.message); });
    return () => { alive = false; };
  }, [open, property?.id, endpoint]);

  const blocked = !!impact && impact.can_delete === false;

  const submit = async () => {
    setError('');
    if (!password) { setError(t('ကိုယ်ပိုင် စကားဝှက် (အကောင့် စကားဝှက်)')); return; }
    setBusy(true);
    try {
      const body = requireCode ? { password, code } : { password };
      const res = await api.del(`${endpoint}/${property.id}`, { body: JSON.stringify(body) });
      toast(t('ဖျက်ပြီးပါပြီ'));
      onDeleted?.(res);
      onClose?.();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`⚠️ ${t('အိမ်ခြံမြေ ဖျက်မည့် သတိပေးချက်')}`}
      footer={blocked ? (
        <button type="button" className="btn btn-outline" onClick={onClose}>{t('ပိတ်မည်')}</button>
      ) : (
        <>
          <button type="button" className="btn btn-outline" onClick={onClose}>{t('မဖျက်တော့ပါ')}</button>
          <button type="button" className="btn btn-danger" onClick={submit} disabled={busy || !impact}>
            {busy ? t('စစ်ဆေးနေသည်…') : `🗑 ${t('ဖျက်မည်')}`}
          </button>
        </>
      )}
    >
      <p className="bold">{property?.code ? `${property.code} — ` : ''}{property?.title || ''}</p>
      {!impact && !error && <p className="muted">{t('စစ်ဆေးနေသည်…')}</p>}

      {impact && (
        <>
          <div className="row" style={{ gap: 14, flexWrap: 'wrap', margin: '10px 0' }}>
            <span>📷 {impact.photos}</span>
            <span>🎬 {impact.videos}</span>
            <span>📄 {impact.documents}</span>
            <span className="text-xs muted">{t('ဓာတ်ပုံ/ဗီဒီယို/စာရွက်စာတမ်း')}</span>
          </div>

          {blocked ? (
            <div className="card card-pad" style={{ background: 'var(--danger-50, #fef2f2)', borderColor: '#fecaca' }}>
              <p className="bold" style={{ color: 'var(--danger, #b91c1c)' }}>🚫 {t('အရောင်းအဝယ် မှတ်တမ်း ရှိနေသဖြင့် ဖျက်၍ မရပါ')}</p>
              <p className="text-sm">
                {t('ဤအိမ်တွင် အရောင်းအဝယ်/ရောင်း/ငှား မှတ်တမ်း ရှိနေသည် — ဒေတာ ချိတ်ဆက်မှု မ ပြတ်စေရန် ဖျက်ခွင့် မ ပေးပါ။ Status ကို “မရောင်းတော့ (withdrawn)” ပြောင်းပါ')}
                {' '}({impact.transactions})
              </p>
              {editHref && <Link className="btn btn-sm btn-outline" to={editHref}>{t('စာရင်းကို ပြင်ဆင်ရန်')}</Link>}
            </div>
          ) : (
            <>
              <p className="text-sm" style={{ color: 'var(--danger, #b91c1c)' }}>
                ⚠️ {t('ဖျက်လိုက်လျှင် အောက်ပါ အချက်အလက်များ အတူ ပျက်သွားမည် — ပြန်လုပ်လို့ မရပါ')}
              </p>
              {impact.inquiries > 0 && (
                <p className="text-xs muted">
                  💬 {impact.inquiries} {t('မေးမြန်းချက်')} — {t('ခု — အိမ်နှင့် ချိတ်ဆက်မှု ပြတ်မည် (မေးမြန်းချက် ကိုယ်တိုင် မ ပျက်ပါ)')}
                </p>
              )}
              <div className="field" style={{ marginTop: 10 }}>
                <label>{t('ကိုယ်ပိုင် စကားဝှက် (အကောင့် စကားဝှက်)')}</label>
                <input
                  className="input"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={t('စကားဝှက်')}
                />
              </div>
              {requireCode && (
                <div className="field" style={{ marginTop: 8 }}>
                  <label>{t('အိမ် ကုဒ် အတိအကျ ရိုက်ထည့်ပါ')}</label>
                  <input
                    className="input"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder={property?.code || ''}
                  />
                </div>
              )}
            </>
          )}
        </>
      )}

      {error && <p className="text-sm" style={{ color: 'var(--danger, #b91c1c)', marginTop: 8 }}>{error}</p>}
    </Modal>
  );
}
