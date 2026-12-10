import { createContext, useCallback, useContext, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { T } from '../lib/i18nRuntime.js';

const ToastContext = createContext(null);

let idCounter = 0;

// toast(message, type?, to?) — to ထည့်လိုက်လျှင် နှိပ်ရင် ထိုလမ်းကြောင်းသို့ သွားသည်
// (ဥပမာ: toast('📬 မေးမြန်းချက်အသစ်', 'success', '/app/inquiries'))
export function ToastProvider({ children }) {
  const navigate = useNavigate();
  const [toasts, setToasts] = useState([]);
  // error/warning တူညီသော message ကို ၃၀ စက္ကန့် အတွင်း ထပ်မပြ — banner က ကိုယ်တိုင် ပျောက်သွားပြီးမှ
  // poll/parallel calls က နောက်တစ်ကြိမ် ထပ်ပျက်လျှင် "ခဏခဏ ပေါ်နေသည်" ဟု မထင်ရစေရန်
  // (ဥပမာ ဆာဗာ နိုးနေချိန် အချိန်ကုန် error)
  const recent = useRef(new Map());

  const push = useCallback((message, type = 'success', to) => {
    const id = ++idCounter;
    const now = Date.now();
    if (type === 'error' || type === 'warning') {
      const last = recent.current.get(message);
      if (last && now - last < 30000) return; // မကြာသေးပါ — ထပ်မပြ
      recent.current.set(message, now);
      if (recent.current.size > 100) recent.current.clear(); // memory မကြီးရန်
    }
    // တူညီသော message ပေါ်နေပြီးသားဆိုလျှင် ထပ်မထည့်ပါ — parallel API calls တစ်ပြိုင်နက် ပျက်လျှင်
    // အတူတူ banner များစွာ တွဲပေါ်နေခြင်း မဖြစ်စေရန် (ဥပမာ dashboard ရဲ့ "အချိန်ကုန်" error)
    setToasts((t) => {
      if (t.some((x) => x.message === message && x.type === type)) return t;
      return [...t, { id, message, type, to }];
    });
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4200);
  }, []);

  const remove = (id) => setToasts((t) => t.filter((x) => x.id !== id));

  return (
    <ToastContext.Provider value={{ toast: push, push }}>
      {children}
      <div className="toast-wrap" aria-live="polite" aria-atomic="false">
        {toasts.map((t) => (
          <div
            key={t.id}
            role={t.type === 'error' ? 'alert' : undefined}
            className={`toast toast-${t.type}${t.to ? ' toast-link' : ''}`}
            title={t.to ? T('နှိပ်၍ သွားရန်') : undefined}
            onClick={() => {
              if (t.to) navigate(t.to);
              remove(t.id);
            }}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
              {t.type === 'error'
                ? <><circle cx="12" cy="12" r="10" /><path d="M15 9l-6 6M9 9l6 6" /></>
                : t.type === 'warning'
                  ? <><path d="M10.3 3.9L1.8 18a2 2 0 001.7 3h17a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z" /><path d="M12 9v4M12 17h.01" /></>
                  : <><path d="M22 11.1V12a10 10 0 11-5.9-9.1" /><path d="M22 4L12 14l-3-3" /></>}
            </svg>
            <span>{t.message}</span>
            {t.to && <span className="toast-go">→</span>}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export const useToast = () => useContext(ToastContext);
