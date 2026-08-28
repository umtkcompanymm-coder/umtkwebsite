import { createContext, useCallback, useContext, useRef, useState } from 'react';
import { useLang } from '../context/LangContext.jsx';
import Modal from './Modal.jsx';

const ConfirmContext = createContext(null);

// In-app confirmation dialog — browser window.confirm() ၏ အစားထိုး (Browser Popup မရှိ)
// သုံးပုံ: const confirm = useConfirm();
//       if (!(await confirm({ title, message, okText, danger }))) return;
export function ConfirmProvider({ children }) {
  const { t } = useLang();
  const [state, setState] = useState(null); // { title, message, okText, cancelText, danger, resolve }
  const resolveRef = useRef(null);

  const confirm = useCallback((opts = {}) => new Promise((resolve) => {
    resolveRef.current = resolve;
    setState({
      title: opts.title || t('အတည်ပြုရန်'),
      message: opts.message || '',
      okText: opts.okText || t('ဟုတ်ကဲ့'),
      cancelText: opts.cancelText || t('မလုပ်တော့ပါ'),
      danger: !!opts.danger,
      resolve,
    });
  }), []);

  const close = useCallback((val) => {
    const r = resolveRef.current;
    resolveRef.current = null;
    setState(null);
    if (r) r(val);
  }, []);

  return (
    <ConfirmContext.Provider value={{ confirm }}>
      {children}
      {state && (
        <Modal open onClose={() => close(false)} title={state.title} size="sm">
          <p className="text-sm" style={{ whiteSpace: 'pre-line', margin: '0 0 16px', lineHeight: 1.7 }}>{state.message}</p>
          <div className="row" style={{ gap: 8, justifyContent: 'flex-end' }}>
            <button type="button" className="btn btn-ghost" onClick={() => close(false)} autoFocus>
              {state.cancelText}
            </button>
            <button
              type="button"
              className={`btn ${state.danger ? 'btn-danger' : 'btn-primary'}`}
              onClick={() => close(true)}
            >
              {state.okText}
            </button>
          </div>
        </Modal>
      )}
    </ConfirmContext.Provider>
  );
}

export const useConfirm = () => useContext(ConfirmContext).confirm;
