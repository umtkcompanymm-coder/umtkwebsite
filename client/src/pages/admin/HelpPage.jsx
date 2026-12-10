import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import useDraftCommit from '../../lib/useDraftCommit.js';
import { api, downloadWithAuth } from '../../api.js';
import { useLang } from '../../context/LangContext.jsx';
import { useToast } from '../../components/Toast.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { can } from '../../lib/permissions.js';
import { sectionAllowed } from '../../../../shared/help-perms.js';
import Modal from '../../components/Modal.jsx';
import PdfPageOptions, { usePdfPrefs, pdfPrefsQuery } from '../../components/PdfPageOptions.jsx';
import {
  IconSearch, IconDownload, IconHelp, IconAlert, IconBulb, IconEdit,
} from '../../components/Icons.jsx';
import { CHAPTERS } from '../../../../shared/help-chapters.js';

// အခန်း စာသား (steps · tips · warnings) ကို server/PDF နှင့် တူညီသော shared/help-chapters.js မှ ယူသည် —
// မြန်မာ မိတ္တူ ၂ ခု မဖြစ်စေရန် (ယခင် helpDetail.js ကို ဖျက်ပြီး ဤနေရာတစ်ခုတည်း ဖြစ်သည်)။
const chapter = (key) => CHAPTERS.find((c) => c.key === key) || { steps: [], tips: [], warnings: [] };

// ---------------- စာမျက်နှာအလိုက် လမ်းညွှန် အကြောင်းအရာ ----------------
// key သည် AdminLayout ၏ "?" ခလုတ်မှ လာသော ?page= နှင့် ကိုက်ညီရမည်
export const HELP_SECTIONS = [
  {
    key: 'dashboard', label: 'ဒက်ရှ်ဘုတ်', icon: '📊',
    desc: 'စနစ်တစ်ခုလုံး၏ အကျဉ်းချုပ် — အိမ်ခြံမြေအရေအတွက်၊ ရောင်းရငွေ၊ ငှားရငွေ၊ လတ်တလော မှတ်တမ်းများ',
    steps: chapter('dashboard').steps,
    tips: chapter('dashboard').tips,
    warnings: chapter('dashboard').warnings,
  },
  {
    key: 'properties', label: 'အိမ်ခြံမြေ စာရင်း', icon: '🏠',
    desc: 'အိမ်၊ ခြံ၊ မြေ စာရင်းအားလုံး — ကြည့်ရန်၊ ထည့်ရန်၊ ပြင်ရန်၊ ဖျက်ရန်၊ Excel/PDF အထုတ်အသွင်း',
    steps: chapter('properties').steps,
    tips: chapter('properties').tips,
    warnings: chapter('properties').warnings,
  },
  {
    key: 'map', label: 'မြေပုံ', icon: '🗺️',
    desc: 'မြေပုံပေါ်တွင် အိမ်ခြံမြေ အားလုံး ကြည့်ရန် + ခြံကွက် ကိုယ်တိုင် ဆွဲရန်',
    steps: chapter('map').steps,
    tips: chapter('map').tips,
    warnings: chapter('map').warnings,
  },
  {
    key: 'transactions', label: 'ရောင်း/ငှား မှတ်တမ်း', icon: '💰',
    desc: 'အိမ်ခြံမြေတစ်ခုချင်းစီ၏ ရောင်းဝယ်ငှားရမ်း မှတ်တမ်းအားလုံး',
    steps: chapter('transactions').steps,
    tips: chapter('transactions').tips,
    warnings: chapter('transactions').warnings,
  },
  {
    key: 'agents', label: 'အကျိုးဆောင်များ', icon: '💼',
    desc: 'အကျိုးဆောင် (Agent) စာရင်း — သူတို့၏ အိမ်ခြံမြေများ · ရောင်း/ငှားမှတ်တမ်းများ · Client များကို စုကြည့်ရန် + စာရင်း ထည့်/ပြင်/ဖျက်',
    steps: chapter('agents').steps,
    tips: chapter('agents').tips,
    warnings: chapter('agents').warnings,
  },
  {
    key: 'clients', label: 'Client CRM', icon: '🤝',
    desc: 'ဖောက်သည် စီမံခန့်ခွဲမှု — ဝယ်သူ/ငှားသူ/ပိုင်ရှင်၊ Follow-up ရက်ချိန်း၊ Pipeline',
    steps: chapter('clients').steps,
    tips: chapter('clients').tips,
    warnings: chapter('clients').warnings,
  },
  {
    key: 'followups', label: 'Follow-up', icon: '📋',
    desc: 'ပြန်လည်ဆက်သွယ်ရန် ရက်ချိန်းများ စီမံခန့်ခွဲခြင်း — Client CRM ၏ အစိတ်အပိုင်းဖြစ်ပြီး သီးသန့် ကြည့်နိုင်သည်',
    steps: chapter('followups').steps,
    tips: chapter('followups').tips,
    warnings: chapter('followups').warnings,
  },
  {
    key: 'reports', label: 'အစီရင်ခံစာ', icon: '📈',
    desc: 'Tab ၈ ခု — ခြုံငုံ · အိမ်ခြံမြေ · ရောင်း/ငှား · အကျိုးဆောင် · Client CRM · ကြော်ငြာ/ဈေးကွက် · မေးမြန်းချက် Ops · Timeline — တစ်ခုချင်းစီ PDF/Excel (ရောင်း/ငှားတွင် Email ပါ) ထုတ်ယူနိုင်',
    steps: chapter('reports').steps,
    tips: chapter('reports').tips,
    warnings: chapter('reports').warnings,
  },
  {
    key: 'sales-stats', label: 'ဈေးကွက် စာရင်းများ', icon: '📅',
    desc: 'လွန်ခဲ့သော နှစ်များက ရောင်း/ဝယ်/ငှား စာရင်းများကို နောက်ကြောင်း ပြန်ထည့်ရန်',
    steps: chapter('sales-stats').steps,
    tips: chapter('sales-stats').tips,
    warnings: chapter('sales-stats').warnings,
  },
  {
    key: 'market', label: 'ကြော်ငြာမှတ်တမ်း (Market Watch)', icon: '📣',
    desc: 'အွန်လိုင်းကြော်ငြာများ၏ ဈေးနှုန်းသမိုင်း — မြေကွက်တစ်ခုတည်းကို မတူညီသော အကျိုးဆောင်များ/Website များက ခေါ်ထားသည့် ဈေးနှုန်းများ တစ်နေရာတည်းတွင် နှိုင်းယှဉ်ကြည့်ရန်',
    steps: chapter('market').steps,
    tips: chapter('market').tips,
    warnings: chapter('market').warnings,
  },
  {
    key: 'history', label: 'မှတ်တမ်းများ', icon: '🕘',
    desc: 'ဒေတာ ပြောင်းလဲမှုနှင့် အသုံးပြုသူ လုပ်ဆောင်ချက် မှတ်တမ်းများ',
    steps: chapter('history').steps,
    tips: chapter('history').tips,
    warnings: chapter('history').warnings,
  },
  {
    key: 'admin', label: 'စနစ် စီမံခန့်ခွဲမှု', icon: '🛡️',
    desc: 'Theme · User/ခွင့်ပြုချက် · အမှတ်တံဆိပ် · နေရာစာရင်း · ကြော်ငြာများ — Website မေးမြန်းချက်များကို Sidebar → "Website မေးမြန်းချက်များ" တွင် ကြည့်ရသည်',
    steps: chapter('admin').steps,
    tips: chapter('admin').tips,
    warnings: chapter('admin').warnings,
  },
  {
    key: 'settings', label: 'ဆက်တင် (စနစ်)', icon: '⚙️',
    desc: 'စနစ်အဆင့် ဆက်တင်များ — ငွေကြေး · ကုဒ် Prefix · Website အကျယ် · Glass/Dark · အီးမေးလ် · Unit စာရင်းများ',
    steps: chapter('settings').steps,
    tips: chapter('settings').tips,
    warnings: chapter('settings').warnings,
  },
  {
    key: 'backup', label: 'Backup & ပြန်သွင်း', icon: '💾',
    desc: 'ဒေတာအားလုံး backup ထုတ်ယူခြင်းနှင့် ပြန်လည် တင်သွင်းခြင်း',
    steps: chapter('backup').steps,
    tips: chapter('backup').tips,
    warnings: chapter('backup').warnings,
  },
  {
    key: 'account', label: 'အကောင့် ဆက်တင်', icon: '👤',
    desc: 'ကိုယ်ပိုင် အကောင့် အချက်အလက်များ ပြင်ဆင်ခြင်း + 2FA (နှစ်ဆင့်ဝင်ရောက်မှု ကာကွယ်ရေး)',
    steps: chapter('account').steps,
    tips: chapter('account').tips,
    warnings: chapter('account').warnings,
  },
  {
    key: 'knowledge', label: 'အသိပညာ', icon: '📚',
    desc: 'Website Knowledge page အတွက် ဆောင်းပါးများ — ခေါင်းစဉ်၊ စာသား၊ ကဏ္ဍ၊ ဖိုင်တွဲများ စီမံရန်',
    steps: chapter('knowledge').steps,
    tips: chapter('knowledge').tips,
    warnings: chapter('knowledge').warnings,
  },
  {
    key: 'announcements', label: 'ကြော်ငြာများ', icon: '📣',
    desc: 'Website ပေါ်တွင် ပြမည့် ကြော်ငြာ Banner နှင့် သတင်းများ — နေရာ (placement) ရွေးချယ်နိုင်သည်',
    steps: chapter('announcements').steps,
    tips: chapter('announcements').tips,
    warnings: chapter('announcements').warnings,
  },
  {
    key: 'inquiries', label: 'Website မေးမြန်းချက်များ', icon: '📩',
    desc: 'Website (Customer View) မှ ဖောက်သည်များ ပို့သော မေးမြန်းချက်များ — အသစ်ဝင်လျှင် ခေါင်းလောင်းတွင် အသိပေးသည်',
    steps: chapter('inquiries').steps,
    tips: chapter('inquiries').tips,
    warnings: chapter('inquiries').warnings,
  },
  {
    key: 'chat', label: 'Website Live Chat', icon: '💬',
    desc: 'Website မှ ဖောက်သည်များနှင့် တိုက်ရိုက် စကားပြော — ၃ စက္ကန့်တစ်ချက် အလိုအလျောက် ပြန်စစ်သည်',
    steps: chapter('chat').steps,
    tips: chapter('chat').tips,
    warnings: chapter('chat').warnings,
  },
  {
    key: 'chatbot', label: 'Chatbot FAQ', icon: '🤖',
    desc: 'Website chatbot မှ ပြန်ဖြေမည့် မေးလေ့ရှိသော မေးခွန်းနှင့်အဖြေများကို စီမံရန်',
    steps: chapter('chatbot').steps,
    tips: chapter('chatbot').tips,
    warnings: chapter('chatbot').warnings,
  },
  {
    key: 'ai', label: 'AI လက်ထောက်', icon: '🤖',
    desc: 'ဒေတာကို အခြေခံသော AI လက်ထောက် — တန်ဖိုးခန့်မှန်း · မြန်မာလို ရှာဖွေ · ဈေးကွက် · စနစ်ကျန်းမာရေး',
    steps: chapter('ai').steps,
    tips: chapter('ai').tips,
    warnings: chapter('ai').warnings,
  },
  {
    key: 'login', label: 'အကောင့်ဝင်ခြင်း & လုံခြုံရေး', icon: '🔐',
    desc: 'Login · စကားဝှက် မေ့လျှင် · နှစ်ဆင့် ဝင်ရောက်မှု (2FA) — အကောင့်ဝင်ပုံ အဆင့်ဆင့်',
    steps: chapter('login').steps,
    tips: chapter('login').tips,
    warnings: chapter('login').warnings,
  },
  {
    key: 'website', label: 'Website (Customer View)', icon: '🌐',
    desc: 'ဖောက်သည်များ ကြည့်ရှုသော လူသိရှင်ကြား စာမျက်နှာများ',
    steps: chapter('website').steps,
    tips: chapter('website').tips,
    warnings: chapter('website').warnings,
  },
  {
    key: 'website-flows', label: 'Website → Admin ဒေတာ စီးဆင်းမှု', icon: '🔄',
    desc: 'Website ပေါ်တွင် ဖောက်သည် လုပ်လိုက်သည့် အရာ တစ်ခုချင်းစီ (ဝယ်လိုစာရင်း · မေးမြန်းချက် · Live Chat · သတင်းပို့ · ချီးကျူးစာ · အသိပေးချက် စာရင်းသွင်း) သည် Admin ၏ ဘယ်မီနူးသို့ ရောက်သည်၊ ဘယ်ကနေ ပြန်ဖြေရမည်',
    steps: chapter('website-flows').steps,
    tips: chapter('website-flows').tips,
    warnings: chapter('website-flows').warnings,
  },
  {
    key: 'wanted', label: 'ဝယ်လိုသူ စာရင်းများ (Wanted)', icon: '🙋',
    desc: 'Website မှ Buyer များ တင်သော လိုအပ်ချက် စာရင်းများ — ကိုက်ညီသော စာရင်းနှင့် တွဲ၍ ဆက်သွယ်ရန်',
    steps: chapter('wanted').steps,
    tips: chapter('wanted').tips,
    warnings: chapter('wanted').warnings,
  },
  {
    key: 'property-reports', label: 'စာရင်း သတင်းပို့မှုများ (Report)', icon: '🚩',
    desc: 'Website မှ 🚩 Report ခလုတ်ဖြင့် ဝင်လာသော တိုင်ကြားချက်များ — ဖြေရှင်းခြင်း / scam အတည်ပြုလျှင် စာရင်း ဖျက်ခြင်း',
    steps: chapter('property-reports').steps,
    tips: chapter('property-reports').tips,
    warnings: chapter('property-reports').warnings,
  },
  {
    key: 'broadcasts', label: 'ဝယ်သူ အသိပေးချက်များ (Broadcast)', icon: '📣',
    desc: 'ဝယ်လိုသူ/ငှားလိုသူ အကောင့်များထံ ကြေညာချက် ပို့ခြင်း — သူတို့ website ခေါင်းလောင်း 🔔 ထဲ ရောက်သည်',
    steps: chapter('broadcasts').steps,
    tips: chapter('broadcasts').tips,
    warnings: chapter('broadcasts').warnings,
  },
  {
    key: 'alert-subscribers', label: 'စာရင်းအသစ် အကြောင်းကြားချက် စာရင်းသွင်းသူများ', icon: '🔔',
    desc: 'Website မှ "စာရင်းအသစ် ပေါ်လျှင် အကြောင်းကြားပါ" စာရင်းသွင်းထားသူများ — ကိုက်ညီသော စာရင်းအသစ် တင်တိုင်း အီးမေးလ် အကြောင်းကြားချက် ရသူများ',
    steps: chapter('alert-subscribers').steps,
    tips: chapter('alert-subscribers').tips,
    warnings: chapter('alert-subscribers').warnings,
  },
  {
    key: 'portal-accounts', label: 'Portal အကောင့်များ', icon: '🏢',
    desc: 'ကုမ္ပဏီ/အကျိုးဆောင် Portal အကောင့်များ — Plan · စကားဝှက် · ဖွင့်/ပိတ် · သက်တမ်း စီမံခြင်း',
    steps: chapter('portal-accounts').steps,
    tips: chapter('portal-accounts').tips,
    warnings: chapter('portal-accounts').warnings,
  },
  {
    key: 'social-import', label: 'Post မှ စာရင်း တင်သွင်းရန်', icon: '📥',
    desc: 'Facebook / TikTok / Viber ကြော်ငြာ စာသားကို ကူးထည့်၍ အိမ်ခြံမြေ စာရင်း အလိုအလျောက် ဖန်တီးခြင်း',
    steps: chapter('social-import').steps,
    tips: chapter('social-import').tips,
    warnings: chapter('social-import').warnings,
  },
  {
    key: 'about-page', label: 'About စာမျက်နှာ', icon: 'ℹ️',
    desc: 'Website ၏ About (အကြောင်း) စာမျက်နှာတွင် ပြသမည့် အကြောင်းအရာများ — သိမ်းလိုက်တာနဲ့ ချက်ချင်း သက်ရောက်သည်',
    steps: chapter('about-page').steps,
    tips: chapter('about-page').tips,
    warnings: chapter('about-page').warnings,
  },
  {
    key: 'testimonials', label: 'ဖောက်သည်‌ချီးကျူးစာများ', icon: '⭐',
    desc: 'Website About စာမျက်နှာတွင် ပြသမည့် ဖောက်သည် ချီးကျူးစာများ — အတည်ပြုထားသော စာများသာ အများပြည်သူ မြင်ရသည်',
    steps: chapter('testimonials').steps,
    tips: chapter('testimonials').tips,
    warnings: chapter('testimonials').warnings,
  },
  {
    key: 'language', label: 'ဘာသာစကား ၃ မျိုးနှင့် Data ဘာသာပြန်', icon: '🗣️',
    desc: 'မြန်မာ (မူလ) · English · 中文 — UI စာသားကို ချက်ချင်း ပြောင်းပြီး Data (အိမ်ခြံမြေ ခေါင်းစဉ်/ဖော်ပြချက်) ကို ဘာသာစကား အလိုက် သီးသန့် သိမ်းသည်',
    steps: chapter('language').steps,
    tips: chapter('language').tips,
    warnings: chapter('language').warnings,
  },
  {
    key: 'translations', label: 'ဘာသာပြန် စီမံခန့်ခွဲမှု (Workbench)', icon: '🌐',
    desc: 'ဘာသာပြန် မပြည့်သေးသည့် ဒေတာ အားလုံး (ကြော်ငြာ · အိမ်ခြံမြေ · အသိပညာ · FAQ · နေရာနာမည် · ဆိုက်ဆက်တင်) ကို တစ်နေရာတည်းတွင် English/中文 ဖြည့်ရန်',
    steps: chapter('translations').steps,
    tips: chapter('translations').tips,
    warnings: chapter('translations').warnings,
  },
  {
    key: 'security', label: 'ဆူပါ အက်ဒမင် လုံခြုံရေး (Security)', icon: '🛡️',
    desc: 'IP ပိတ်ခြင်း · လုံခြုံရေး သတိပေးချက် ဆက်တင် · SMTP/API အခြေအနေ — role=\'superadmin\' သာ မြင်ရသည်',
    steps: chapter('security').steps,
    tips: chapter('security').tips,
    warnings: chapter('security').warnings,
  },
  {
    key: 'index-usage', label: 'Index အသုံးပြုမှု', icon: '📊',
    desc: 'Database index များ အသုံးပြုခံရမှု (scan) နှင့် အရွယ်အစား တိုးနှုန်း — server ပေါ် command မ ပြေးဘဲ ကြည့်ရန်',
    steps: chapter('index-usage').steps,
    tips: chapter('index-usage').tips,
    warnings: chapter('index-usage').warnings,
  },
];

// စာမျက်နှာ → Permission မြေပုံကို shared/help-perms.js တွင် ထားသည် — server
// (GET /api/help · PDF manual) ကပါ ထို ဖိုင်ကို သုံး၍ တူညီစွာ စစ်ထုတ်သည်။
export default function HelpPage() {
  const { t: tr } = useLang();

  const { toast } = useToast();
  const { user } = useAuth();
  const [params] = useSearchParams();
  // Server (DB) မှ ရောက်လာသော chapters — edit လုပ်ထားသော အကြောင်းအရာ အတွက်
  // (မရောက်သေး/မရလျှင် အောက်က local HELP_SECTIONS ကို သုံးသည်)
  const [serverSections, setServerSections] = useState(null);
  const [editing, setEditing] = useState(null); // editing section (Edit modal)
  const [editForm, setEditForm] = useState({ intro: '', steps: '', tips: '', warnings: '' });
  const [saving, setSaving] = useState(false);

  // Sections — server overrides (DB) ကို ဦးစားပေး၊ မရှိလျှင် local defaults
  const sections = useMemo(() => {
    if (!serverSections) return HELP_SECTIONS;
    return HELP_SECTIONS.map((s) => {
      const sv = serverSections.find((x) => x.key === s.key);
      if (!sv) return s;
      return {
        ...s,
        desc: sv.intro || s.desc,
        steps: Array.isArray(sv.steps) && sv.steps.length ? sv.steps : s.steps,
        tips: Array.isArray(sv.tips) && sv.tips.length ? sv.tips : s.tips,
        warnings: Array.isArray(sv.warnings) && sv.warnings.length ? sv.warnings : s.warnings,
      };
    });
  }, [serverSections]);

  // Server မှ chapters ယူသည်
  useEffect(() => {
    let on = true;
    api.get('/api/help')
      .then((res) => { if (on && res.items) setServerSections(res.items); })
      .catch(() => {}); // မရလျှင် local defaults ဆက်သုံး
    return () => { on = false; };
  }, []);
  // ရှာဖွေကွက် — IME-safe draft (မြန်မာစာ ရိုက်နေစဉ် မပြတ်စေရန် 500ms debounce commit)
  const [qVal, setQVal] = useState(''); // committed value — filtered က ဤအတိုင်း စစ်သည်
  const [q, setQ] = useDraftCommit(qVal, setQVal);
  const [active, setActive] = useState(null);
  const sectionRefs = useRef({});

  // ခွင့်ပြုချက် စစ်ထုတ်မှု — user မရောက်သေးလျှင် အားလုံး ပြထားပြီး ရောက်လာမှ စစ်သည်
  // (မဟုတ်လျှင် စာမျက်နှာ ဖွင့်ချိန်တွင် လမ်းညွှန် အားလုံး တစ်ချက် ပေါ်/ပျောက် flash ဖြစ်မည်)
  const visibleSections = useMemo(
    () => sections.filter((s) => (user ? sectionAllowed(user.permissions, s.key) : true)),
    [sections, user]
  );

  const filtered = useMemo(() => {
    const t = qVal.trim().toLowerCase();
    if (!t) return visibleSections;
    return visibleSections.filter((s) =>
      s.label.toLowerCase().includes(t) ||
      s.desc.toLowerCase().includes(t) ||
      s.steps.some((st) => st.toLowerCase().includes(t)) ||
      s.tips.some((ti) => ti.toLowerCase().includes(t)) ||
      s.warnings.some((w) => w.toLowerCase().includes(t))
    );
  }, [qVal, visibleSections]);

  // "?" ခလုတ်မှ ?page=key လာလျှင် — ထို section သို့ scroll + highlight
  useEffect(() => {
    const p = params.get('page');
    if (p && visibleSections.some((s) => s.key === p)) {
      setActive(p);
      trackView(p);
      setTimeout(() => {
        const el = sectionRefs.current[p];
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 120);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params, sections]);

  const scrollTo = (key) => {
    setActive(key);
    trackView(key);
    const el = sectionRefs.current[key];
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const canEdit = can(user?.permissions, 'settings.manage');

  // 📊 Help အခန်း ဖွင့်မှု analytics — အခန်းတစ်ခုစီ ပထမအကြိမ် ဖွင့်မှုကိုသာ မှတ်သည်
  // (fire-and-forget — POST guard မစစ် · မအောင်မြင်လျှင်လည်း Help အသုံးပြုမှု မထိခိုက်)
  const trackedRef = useRef({});
  const trackView = (key) => {
    if (trackedRef.current[key]) return;
    trackedRef.current[key] = true;
    api.post('/api/help/track', { section: key }, { skipGuard: true }).catch(() => {});
  };

  // 📊 Stats — settings.manage ခွင့်ရှိလျှင်သာ ဆွဲသည် (အခန်းအလိုက် view + top users)
  const [stats, setStats] = useState(null);
  const [showStats, setShowStats] = useState(false);
  useEffect(() => {
    if (!canEdit) return;
    api.get('/api/help/stats')
      .then((r) => setStats(r))
      .catch(() => {}); // မရလျှင် panel ပြမည် မဟုတ် — တိတ်တဆိတ် ကျော်
  }, [canEdit]);

  // 📄 PDF လက်စွဲ မထုတ်မီ စာမျက်နှာ အရွယ်အစား/အပြင်အဆင် ရွေးသည်
  const [pdfPage, setPdfPage] = usePdfPrefs();
  const [showPdfOpts, setShowPdfOpts] = useState(false);
  const downloadPdf = async () => {
    setShowPdfOpts(false);
    toast(tr('PDF ထုတ်နေသည် — ပထမအကြိမ် တစ်မိနစ်ခန့် ကြာနိုင်သည်…'));
    try {
      await downloadWithAuth(`/api/help/manual?${pdfPrefsQuery(pdfPage)}`, 'User-Manual.pdf');
      toast(tr('PDF လက်စွဲ ဒေါင်းလုဒ် စတင်ပါပြီ'));
    } catch (e) {
      toast(e.message || tr('ဒေါင်းလုဒ် မအောင်မြင်ပါ'), 'error');
    }
  };

  // Edit — section တစ်ခုကို တည်းဖြတ်ရန် (admin — settings.manage)
  const openEdit = (s) => {
    setEditing(s);
    setEditForm({
      intro: s.desc || '',
      steps: (s.steps || []).join('\n'),
      tips: (s.tips || []).join('\n'),
      warnings: (s.warnings || []).join('\n'),
    });
  };

  const saveEdit = async () => {
    if (!editing) return;
    setSaving(true);
    try {
      await api.put(`/api/help/${editing.key}`, {
        intro: editForm.intro.trim(),
        steps: editForm.steps.split('\n').map((s) => s.trim()).filter(Boolean),
        tips: editForm.tips.split('\n').map((s) => s.trim()).filter(Boolean),
        warnings: editForm.warnings.split('\n').map((s) => s.trim()).filter(Boolean),
      });
      toast(tr('သိမ်းပြီးပါပြီ — PDF လက်စွဲတွင်လည်း ပါဝင်မည်'));
      setEditing(null);
      const res = await api.get('/api/help');
      if (res.items) setServerSections(res.items);
    } catch (e) {
      toast(e.message, 'error');
    }
    finally { setSaving(false); }
  };

  return (
    <div className="help-page">
      {/* 📄 PDF စာမျက်နှာ ဆက်တင် (လက်စွဲ ထုတ်ရန်) */}
      <Modal open={showPdfOpts} onClose={() => setShowPdfOpts(false)} title={tr('PDF စာမျက်နှာ ဆက်တင်')}
        footer={<>
          <button className="btn btn-outline" onClick={() => setShowPdfOpts(false)}>{tr('မလုပ်တော့ပါ')}</button>
          <button className="btn btn-primary" onClick={downloadPdf}>{tr('PDF ထုတ်မည်')}</button>
        </>}>
        <PdfPageOptions value={pdfPage} onChange={setPdfPage} />
      </Modal>

      <div className="row-between mb-4" style={{ alignItems: 'flex-start', gap: 12 }}>
        <div>
          <h1 style={{ marginBottom: 2 }}>{tr('လမ်းညွှန် (Help)')}</h1>
          <div className="muted text-sm">{tr('စာမျက်နှာတစ်ခုချင်းစီအတွက် အသုံးပြုနည်း အဆင့်ဆင့် — ဘယ်စာမျက်နှာမှာဖြစ်ဖြစ် ထိပ်ဆုံးက "?" ခလုတ်နှိပ်ရင် သက်ဆိုင်ရာ အပိုင်းကို တိုက်ရိုက် ရောက်ပါတယ်')}</div>
        </div>
        <div style={{ display: 'flex', gap: 8, flex: 'none' }}>
          {canEdit && (
            <button className="btn btn-outline" onClick={() => setShowStats((v) => !v)}>
              📊 {tr('ဖွင့်မှု စာရင်း')}{stats ? ` (${stats.bySection.reduce((n, r) => n + r.views, 0)})` : ''}
            </button>
          )}
          <button className="btn btn-primary" onClick={() => setShowPdfOpts(true)}>
            <IconDownload /> {tr('PDF လက်စွဲ ဒေါင်းလုဒ်')}
          </button>
        </div>
      </div>

      {/* 📊 Help ဖွင့်မှု စာရင်း — settings.manage ရှိသူများအတွက် */}
      {showStats && canEdit && (
        <div className="card card-pad mb-4">
          <div className="help-sec-head">
            <span className="help-sec-icon">📊</span>
            <div>
              <h3 style={{ marginBottom: 2 }}>{tr('Help အခန်း ဖွင့်မှု စာရင်း')}{stats ? ` — ${tr('နောက်ဆုံး')} ${stats.days} ${tr('ရက်')}` : ''}</h3>
              <div className="muted text-sm">{tr('အခန်းတစ်ခုချင်းစီကို ဘယ် user များ အများဆုံး ဖွင့်ကြောင်း — Help အကြောင်းအရာ တိုးတက်ရန် အသုံးပြုပါ')}</div>
            </div>
          </div>
          {!stats ? (
            <div className="muted text-sm">{tr('စာရင်း ဆွဲနေသည်…')}</div>
          ) : stats.bySection.length === 0 ? (
            <div className="muted text-sm">{tr('မှတ်တမ်း မရှိသေးပါ')}</div>
          ) : (
            <div className="help-stats-grid">
              <div>
                <div className="help-block-title">📈 {tr('အခန်းအလိုက် ဖွင့်မှု')}</div>
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr><th>{tr('အခန်း')}</th><th>{tr('ဖွင့်မှု')}</th><th>{tr('user')}</th></tr>
                    </thead>
                    <tbody>
                      {stats.bySection.map((r) => {
                        const sec = HELP_SECTIONS.find((s) => s.key === r.section_key);
                        return (
                          <tr key={r.section_key}>
                            <td>{sec ? `${sec.icon} ${sec.label}` : r.section_key}</td>
                            <td><strong>{r.views}</strong></td>
                            <td>{r.users}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
              <div>
                <div className="help-block-title">👑 {tr('အများဆုံး ဖွင့်သူများ')}</div>
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr><th>{tr('အသုံးပြုသူ')}</th><th>{tr('ဖွင့်မှု')}</th></tr>
                    </thead>
                    <tbody>
                      {stats.topUsers.map((u) => (
                        <tr key={u.user_id}>
                          <td>{u.full_name || u.username} <span className="muted text-xs">({u.role})</span></td>
                          <td><strong>{u.views}</strong></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      <div className="help-layout">
        {/* ဘယ်ဘက် — စာမျက်နှာစာရင်း */}
        <aside className="help-nav card">
          <div className="help-nav-title"><IconHelp /> {tr('စာမျက်နှာများ')}</div>
          {/* ခွင့်ပြုချက် အလိုက် စစ်ထုတ်ထားကြောင်း ရှင်းလင်းချက် (မ ရှိလျှင် "ဘာလို့ မ ပြလဲ" မေးစရာ ဖြစ်လာသည်) */}
          <div className="muted text-xs" style={{ marginBottom: 8 }}>
            🔐 {tr('သင့်အကောင့် ခွင့်ပြုချက် ရှိသည့် လုပ်ဆောင်ချက်များ၏ လမ်းညွှန်ကိုသာ ပြထားသည်')}
          </div>
          <div className="search-box" style={{ marginBottom: 10 }}>
            <IconSearch />
            <input className="input input-sm" placeholder={tr('ရှာဖွေရန်…')} value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <div className="help-nav-list">
            {filtered.map((s) => (
              <button
                key={s.key}
                className={`help-nav-item ${active === s.key ? 'active' : ''}`}
                onClick={() => scrollTo(s.key)}
              >
                <span className="help-nav-icon">{s.icon}</span>
                <span>{tr(s.label)}</span>
              </button>
            ))}
            {!filtered.length && <div className="help-empty muted text-sm">{tr('ရှာမတွေ့ပါ')}</div>}
          </div>
        </aside>

        {/* ညာဘက် — အကြောင်းအရာ */}
        <div className="help-content col">
          {filtered.map((s) => (
            <section
              key={s.key}
              id={`help-${s.key}`}
              ref={(el) => { sectionRefs.current[s.key] = el; }}
              className={`card card-pad help-section ${active === s.key ? 'flash' : ''}`}
            >
              <div className="help-sec-head">
                <span className="help-sec-icon">{s.icon}</span>
                <div>
                  <h3 style={{ marginBottom: 2 }}>{tr(s.label)}</h3>
                  <div className="muted text-sm">{tr(s.desc)}</div>
                </div>
                {canEdit && (
                  <button className="btn btn-outline btn-xs" style={{ marginLeft: 'auto', flex: 'none' }} onClick={() => openEdit(s)}>
                    <IconEdit /> {tr('တည်းဖြတ်ရန်')}
                  </button>
                )}
              </div>

              <div className="help-steps">
                {s.steps.map((st, i) => (
                  <div key={i} className="help-step">
                    <span className="help-step-n">{i + 1}</span>
                    <span>{tr(st)}</span>
                  </div>
                ))}
              </div>

              {s.tips.map((t, i) => (
                <div key={`tip-${i}`} className="help-note help-tip">
                  <IconBulb /> <span>{tr(t)}</span>
                </div>
              ))}
              {s.warnings.map((w, i) => (
                <div key={`warn-${i}`} className="help-note help-warn">
                  <IconAlert /> <span>{tr(w)}</span>
                </div>
              ))}
            </section>
          ))}
        </div>
      </div>

      {/* Edit modal — Help အကြောင်းအရာ တည်းဖြတ်ရန် (PDF လက်စွဲတွင်လည်း ပါသည်) */}
      {editing && (
        <Modal open onClose={() => setEditing(null)} title={`${editing.icon} ${tr('တည်းဖြတ်ရန်')} — ${editing.label}`} wide>
          <div className="col" style={{ gap: 12 }}>
            <div className="field">
              <label>{tr('အကျဉ်းချုပ် (intro)')}</label>
              <textarea className="textarea" rows="3" value={editForm.intro} onChange={(e) => setEditForm({ ...editForm, intro: e.target.value })} />
            </div>
            <div className="field">
              <label>{tr('အဆင့်များ — တစ်ကြောင်းတစ်ဆင့်')}</label>
              <textarea className="textarea" rows="8" value={editForm.steps} onChange={(e) => setEditForm({ ...editForm, steps: e.target.value })} />
            </div>
            <div className="field">
              <label>💡 {tr('အကြံပြုချက်များ — တစ်ကြောင်းတစ်ခု')}</label>
              <textarea className="textarea" rows="4" value={editForm.tips} onChange={(e) => setEditForm({ ...editForm, tips: e.target.value })} />
            </div>
            <div className="field">
              <label>⚠️ {tr('သတိပေးချက်များ — တစ်ကြောင်းတစ်ခု')}</label>
              <textarea className="textarea" rows="3" value={editForm.warnings} onChange={(e) => setEditForm({ ...editForm, warnings: e.target.value })} />
            </div>
            <div className="row" style={{ gap: 8, marginTop: 4 }}>
              <button className="btn btn-primary" onClick={saveEdit} disabled={saving}>{saving ? tr('သိမ်းနေသည်…') : tr('သိမ်းမည်')}</button>
              <button className="btn btn-outline" onClick={() => setEditing(null)}>{tr('ပိတ်မည်')}</button>
            </div>
            <div className="muted text-xs">{tr('သိမ်းလိုက်ပါက Help စာမျက်နှာနှင့် PDF လက်စွဲ နှစ်ခုလုံးတွင် သက်ရောက်သည်')}</div>
          </div>
        </Modal>
      )}
    </div>
  );
}
