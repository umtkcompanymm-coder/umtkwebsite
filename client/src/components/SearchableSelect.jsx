import { createPortal } from 'react-dom';
import { useEffect, useRef, useState } from 'react';
import { useLang } from '../context/LangContext.jsx';
import { T } from '../lib/i18nRuntime.js';
import { IconChevronDown } from './Icons.jsx';

// Searchable Select — ရိုက်ရှာလို့ရသော ရွေးစာရင်း (Keyboard navigation ပါဝင်သည်)
// native <select> တွင် ရှည်သော option စာသားများ ဖြတ်တောက်ခံရခြင်း (စာကွယ်နေခြင်း) မဖြစ်စေရန် —
// custom menu ဖြင့် option စာသား အပြည့် ပြသည် (Market Watch / Property Form စသည်တို့တွင် သုံးသည်)
// menu ကို portal (document.body) မှ fixed နေရာချထားသည် — overflow:hidden ရှိသော မိဘ (ဥပမာ site hero)
// ကြောင့် menu ဖြတ်တောက်ခံရခြင်း မရှိစေရန်
// Keyboard: trigger ပေါ် Enter/Space/↓ ဖွင့်ရန် · menu ထဲ ↓/↑/Home/End ရွှေ့ရန် · Enter ရွေးရန် · Esc ပိတ်ရန်
// options: string[] သို့မဟုတ် { value, label }[]
// emptyLabel — "အားလုံး"/"— ရွေးပါ —" ကဲ့သို့ ဗလာ option (မလိုပါက ထားခဲ့ပါ)
// addLabel + onAdd — "➕ အသစ်ထည့်မည်…" ကဲ့သို့ menu အောက်ဆုံး ခလုတ်
//
// ⌨️ Tab — menu က portal (document.body အောက်ဆုံး) ဖြစ်နေသဖြင့် browser ၏ default Tab အစီအစဉ်က
//    menu ထဲက option ခလုတ်များဆီ ရောက်သွားသည် (option များလျှင် Tab အကြိမ်များစွာ နှိပ်ရ —
//    ဖောင်တစ်ကွက်မှ တစ်ကွက်သို့ သွားလို့မရသလို ခံစားရသည်)။
//    ထို့ကြောင့် option များကို tabIndex=-1 ထား (↑/↓/Enter ဖြင့် ရွေးသည်) ပြီး Tab နှိပ်လျှင်
//    menu ပိတ်၍ trigger ၏ နောက် (Shift ဆိုလျှင် အရှေ့) ကွက်သို့ ကိုယ်တိုင် ဆက်ပို့သည်။
const TABBABLE_SEL = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
function focusNextFrom(from, backwards = false) {
  if (!from || !from.ownerDocument) return;
  const doc = from.ownerDocument;
  const all = [...doc.querySelectorAll(TABBABLE_SEL)].filter((el) => !el.closest('.ss-menu') && el !== doc.body);
  const i = all.indexOf(from);
  if (i < 0) return;
  const next = all[i + (backwards ? -1 : 1)];
  if (next) next.focus();
}
export default function SearchableSelect({
  options = [], value = '', onChange,
  placeholder = '— ရွေးပါ —',
  emptyLabel = '',
  addLabel = '',
  onAdd,
  style,
  disabled,
}) {
  const { t } = useLang();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [pos, setPos] = useState(null);
  // hi = ကီးဘုတ်ဖြင့် အလင်းပြ ရွေးထားသော item အညွှန်း (menu အတွင်း Arrow/Enter သုံးရန်)
  const [hi, setHi] = useState(0);
  // Enter နှိပ်၍ အသစ် ရိုက်ထည့်ပြီးသည် — ခေတ္တ စာသား (trigger တွင် ပြရန် — server မှ စာရင်းထဲ ရောက်မှ ပုံမှန်ပြန်)
  const [justAdded, setJustAdded] = useState('');
  const ref = useRef(null);
  const menuRef = useRef(null);
  const triggerRef = useRef(null);
  // open ကို document handler (stale closure မဖြစ်စေရန်) မှ ဖတ်ရန် ref
  const openRef = useRef(false);
  openRef.current = open;

  // ♿ ပိတ်လျှင် focus ကို trigger သို့ ပြန်ပို့ — menu (portal) unmount ဖြစ်ပြီး focus BODY သို့ လွတ်ကျခြင်းကို တား (WCAG 2.4.3)
  //    Tab နှိပ်သည့် လမ်းကြောင်းတွင် close() ပြီးနောက် focusNextFrom က ဆက်ရွှေ့ပေးသောကြောင့် မထိခိုက်ပါ
  // ⚠️ focus ကို တကယ် ရွှေ့သင့်ချိန်သာ ရွှေ့ပါ — trigger/menu အပြင်ကို pointer ဖြင့် နှိပ်ချိန် focus() က
  //    trigger (စာမျက်နှာ အပေါ်ပိုင်း filter) သို့ ဆွဲတင်သွားသဖြင့် map/မြင်ကွင်း အောက်ပိုင်းကို နှိပ်တိုင်း
  //    စာမျက်နှာ အပေါ်သို့ ပြန်ရောက်ပြီး scroll ပျောက်တတ်သည် (2026-12-10 တိုင်ချက်)။ ထို့ကြောင့်:
  //    · explicit close လုပ်ချိန် (Enter/Escape/select/tab) — focus ပြန်ပို့/ဆက်ရွှေ့မှု (မူလ အပြုအမူ)
  //    · အပြင်ဘက် mousedown ဖြင့် ပိတ်ချိန် — focus ကို မထိရ (pointer ရည်ရွယ်ချက်/scoll ကို မနှောက်ယှက်ရ)
  const close = (focusTrigger = true) => { setOpen(false); if (focusTrigger) triggerRef.current?.focus(); };

  // အသစ်ထည့်မည် — စာရိုက်ပြီး Enter နှိပ်ရုံနှင့် တိုက်ရိုက် သိမ်းသည် (add-box နှစ်ဆင့် မပြတော့ပါ —
  // save ပြီးရင် server စာရင်းထဲ ပါသွားမည် · justAdded က မြင်ရစေရန် ခေတ္တ ပြထားသည်)
  // ⚠️ onAdd က false ပြန်လျှင် — မိဘက လက်မခံသည့် အမည် (ဥပမာ မြန်မာစာ မဟုတ်သော စာလုံး)
  // ထိုအခါ justAdded ကို မ သတ်မှတ်ရ — သတ်မှတ်လျှင် မသိမ်းသော အမည် trigger တွင် ပေါ်နေမည်
  const addNew = (name) => {
    if (!onAdd || !name) return;
    const accepted = onAdd(name);
    if (accepted !== false) setJustAdded(name);
    close();
  };

  // ➕ "အသစ်ထည့်မည်" row ကို နှိပ်/ရွေးလျှင် — menu အောက်ဆုံး row · ကီးဘုတ် Enter (add row ပေါ်)
  //  · ရိုက်ထားသား စာသား ရှိလျှင် → ထိုစာသားကို အသစ်အဖြစ် တိုက်ရိုက် သိမ်း
  //    (ရှိပြီးသား တန်ဖိုးနှင့် အတိအကျ တူလျှင် — အသစ် မထည့်တော့ဘဲ ထိုတန်ဖိုးကို ရွေး)
  //  · စာသား မရိုက်ရသေးလျှင် → onAdd() ကို argument မပါဘဲ ခေါ် — မိဘက ရိုက်ထည့်ရန် box/form
  //    ဖွင့်ပေးမည် (AdminPanel နေရာစာရင်း · PropertyDetail client form ပုံစံ)
  // ⚠️ ဤ row မှ addNew() ကို argument မပါဘဲ ခေါ်မိလျှင် အမည် မရလို့ အသစ် လုံးဝ မထည့်နိုင်တော့ပါ
  const addFromQuery = () => {
    const qTrimmed = q.trim();
    if (!qTrimmed) { if (onAdd) onAdd(); close(); return; }
    const exact = opts.find((o) => String(o.label).trim().toLowerCase() === qTrimmed.toLowerCase());
    if (exact) { onChange(exact.value); close(); return; }
    addNew(qTrimmed);
  };

  const opts = options.map((o) => (o && typeof o === 'object' ? o : { value: String(o), label: String(o) }));
  // value နှိုင်းယှဉ်ရာတွင် String-coerce — id (number) ကဲ့သို့ မတူညီသော type များလည်း ကိုက်ညီစေရန်
  const sv = String(value ?? '');
  const current = opts.find((o) => String(o.value) === sv);
  const ql = q.trim().toLowerCase();
  const filtered = ql ? opts.filter((o) => String(o.label).toLowerCase().includes(ql)) : opts;
  // menu အတွင်း ရွေးလို့ရသော item စာရင်း — [emptyLabel?] → [filtered options...] → [addLabel?]
  const items = [
    ...(emptyLabel ? [{ kind: 'empty' }] : []),
    ...filtered.map((o) => ({ kind: 'opt', o })),
    ...(addLabel ? [{ kind: 'add' }] : []),
  ];
  const hiSafe = Math.min(hi, Math.max(items.length - 1, 0));

  const selectAt = (i) => {
    const it = items[i];
    if (!it) return;
    if (it.kind === 'empty') onChange('');
    else if (it.kind === 'opt') onChange(it.o.value);
    else if (it.kind === 'add') { addFromQuery(); return; }
    close();
  };

  const toggle = () => {
    if (open) { close(); return; }
    setQ('');
    // လက်ရှိ ရွေးထားသော တန်ဖိုးဆီ အလင်းပြပေးရန် (Enter နှိပ်လျှင် ထိုတန်ဖိုး ပြန်ရွေးမည်)
    const curIdx = items.findIndex((it) => it.kind === 'opt' && String(it.o.value) === sv);
    setHi(curIdx >= 0 ? curIdx : (emptyLabel ? 1 : 0));
    setOpen(true);
  };

  useEffect(() => {
    // menu သည် portal ထဲ ရောက်နေသောကြောင့် outside-click စစ်ရာတွင် menu ကိုပါ ထည့်စဉ်းစားသည်
    // ⚠️ အပြင်ဘက် mousedown တွင် focus မရွှေ့ပါ (close(false)) — မြေပုံကို နှိပ်တိုင်း အပေါ်သို့ ပြန် မရောက်စေရန်
    // ⚠️ menu ပွင့်နေချိန်သာ လုပ်ပါ — မပွင့်ဘဲ close() ခေါ်လျှင် စာမျက်နှာပေါ်ရှိ Select အားလုံးက
    //    focus/scroll ကို နှောင့်ယှက်ပြီး (ဥပမာ မြေပုံ နှိပ်တိုင်း) အပေါ်သို့ ပြန်ခုန်စေသည်
    const onDoc = (e) => {
      if (!openRef.current) return;
      if (ref.current && (ref.current.contains(e.target) || menuRef.current?.contains(e.target))) return;
      close(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);

  // menu နေရာချ — trigger အောက်တွင် fixed ချသည် (viewport ၏ အောက်နားနီးလျှင် အပေါ်သို့ ကပ်သည်)
  useEffect(() => {
    if (!open) return;
    const place = () => {
      const r = ref.current?.getBoundingClientRect();
      if (!r) return;
      const top = Math.min(r.bottom + 4, Math.max(4, window.innerHeight - 280));
      setPos({ top, left: r.left, width: r.width });
    };
    place();
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  }, [open]);

  // menu အတွင်း ကီးဘုတ် — ↓/↑/Home/End/Enter/Escape/Tab
  const onMenuKey = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    // Tab — menu ပိတ်ပြီး ဖောင်ထဲက နောက် ကွက်သို့ ဆက်သွား (dropdown ထဲ ပိတ်မနေစေရ)
    else if (e.key === 'Tab') { e.preventDefault(); close(); focusNextFrom(triggerRef.current, e.shiftKey); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setHi((h) => Math.min(h + 1, items.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)); }
    else if (e.key === 'Home') { e.preventDefault(); setHi(0); }
    else if (e.key === 'End') { e.preventDefault(); setHi(items.length - 1); }
    else if (e.key === 'Enter') {
      e.preventDefault();
      // ရှာမတွေ့ပါက — ရိုက်ထားသော စာကို အသစ်အဖြစ် တစ်ခါတည်း သိမ်း (Enter နှိပ်ရုံနှင့်)
      // add row ပေါ် အလင်းပြထားလျှင်လည်း (↓ ဖြင့် ရောက်သည်) အသစ်ထည့်ခြင်းကို ဦးစားပေးသည် —
      // ထို့ကြောင့် တူညီသော စာလုံး ပါသော တန်ဖိုးများ ရှိသည့်တိုင် အသစ် ထည့်လို့ရသည်
      const qTrimmed = q.trim();
      if (addLabel && qTrimmed && filtered.length === 0) addFromQuery();
      else if (items[hiSafe]?.kind === 'add') addFromQuery();
      else selectAt(hiSafe);
    }
  };

  // trigger ပေါ် ကီးဘုတ် — Enter/Space/↓ ဖွင့်ရန်
  const onTriggerKey = (e) => {
    if (disabled) return;
    if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') { e.preventDefault(); toggle(); }
    else if (e.key === 'Escape') close();
  };

  // menu သည် open && pos မှသာ mount ဖြစ်သော်လည်း JSX ကို render တိုင်း ဆောက်နေသောကြောင့်
  // pos null ဖြစ်နေချိန်တွင် .top ဖတ်မိ၍ မကျစေရန် optional chaining သုံးသည်
  const menu = (
    <div className="ss-menu" ref={menuRef} role="listbox" aria-label={t(placeholder)}
      style={{ position: 'fixed', top: pos?.top, left: pos?.left, width: pos?.width }}>
      <input autoFocus className="input ss-search" value={q} onChange={(e) => { setQ(e.target.value); setHi(emptyLabel ? 1 : 0); }}
        placeholder={t("ရိုက်၍ ရှာပါ…")} aria-label={t("ရိုက်၍ ရှာပါ…")} onKeyDown={onMenuKey} />
      <div className="ss-list">
        {items.map((it, i) => {
          if (it.kind === 'empty') {
            return (
              <button key="__empty__" type="button" role="option" aria-selected={!value} tabIndex={-1}
                className={`ss-opt ${!value ? 'active' : ''} ${i === hiSafe ? 'hi' : ''}`}
                onClick={() => selectAt(i)} onMouseEnter={() => setHi(i)}>{emptyLabel}</button>
            );
          }
          if (it.kind === 'add') {
            // ရိုက်ထားသော စာနှင့် တိုက်ဆိုင်ရင် — ထိုစာကို တိုက်ရိုက် သိမ်းရန် ပြသည် (Enter နှိပ်ရုံနှင့်)
            const qTrimmed = q.trim();
            const directLabel = qTrimmed && !filtered.some((o) => String(o.label).trim().toLowerCase() === qTrimmed.toLowerCase())
              ? `➕ "${qTrimmed}" ${T('ကို အသစ် ထည့်မည်')}`
              : addLabel;
            return (
              <button key="__add__" type="button" tabIndex={-1} className={`ss-opt ss-add ${i === hiSafe ? 'hi' : ''}`}
                onClick={addFromQuery}
                onMouseEnter={() => setHi(i)}>{directLabel}</button>
            );
          }
          return (
            <button key={it.o.value} type="button" role="option" aria-selected={String(it.o.value) === sv} tabIndex={-1}
              className={`ss-opt ${String(it.o.value) === sv ? 'active' : ''} ${i === hiSafe ? 'hi' : ''}`}
              onClick={() => selectAt(i)} onMouseEnter={() => setHi(i)}>{it.o.label}</button>
          );
        })}
        {filtered.length === 0 && !addLabel && <div className="ss-empty">{t('မတွေ့ပါ')}</div>}
      </div>
    </div>
  );

  return (
    <div className="searchable-select" ref={ref} style={style}>
      <div className={`ss-trigger ${open ? 'open' : ''} ${disabled ? 'disabled' : ''}`} role="button" tabIndex={disabled ? -1 : 0} ref={triggerRef}
        aria-haspopup="listbox" aria-expanded={open}
        onClick={() => { if (!disabled) toggle(); }}
        onKeyDown={onTriggerKey}>
        <span className={`ss-value ${current || value || justAdded ? '' : 'muted'}`}>{current ? t(current.label) : (justAdded || value) || t(placeholder)}</span>
        <IconChevronDown />
      </div>
      {open && pos && createPortal(menu, document.body)}
    </div>
  );
}
