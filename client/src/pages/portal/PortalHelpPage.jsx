import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLang } from '../../context/LangContext.jsx';
import { IconSearch, IconHelp, IconBulb, IconDashboard, IconHome, IconPlus, IconDownload, IconMail, IconSettings, IconCard } from '../../components/Icons.jsx';

// ============================================================
// 🏪 Portal Help (လမ်းညွှန်) — ပြင်ပ ကုမ္ပဏီ/အကျိုးဆောင် အသုံးပြုသူများအတွက်
//
// Admin HelpPage (client/src/pages/admin/HelpPage.jsx) ပုံစံအတိုင်း ရေးထားသော်လည်း —
//   • Portal တွင်ရှိသည့် စာမျက်နှာများသာ အဓိက ပါဝင်သည် (server /api/help ၏ admin CHAPTERS မဟုတ်)
//   • DB overrides / PDF လက်စွဲ / တည်းဖြတ်မှု မလို — ရိုးရှင်းသော ဖတ်ရှုရန်သာ စာမျက်နှာ
//   • မြန်မာ မူရင်း စာသားများကို t() ဖြင့် ပတ်ထားသဖြင့် English/中文 ဘာသာပြန် အလိုအလျောက် ရရှိသည်
// ============================================================

const HELP_SECTIONS = [
  {
    key: 'dashboard', icon: <IconDashboard />, label: 'ဒက်ရှ်ဘုတ်',
    desc: 'ကိုယ့်စာရင်းများ၏ အကျဉ်းချုပ် — စာရင်းအရေအတွက် · ကြည့်ရှုမှု · မေးမြန်းချက်များ',
    steps: [
      'ဘယ်ဘက် sidebar မှ "ဒက်ရှ်ဘုတ်" ကို နှိပ်ပါ။',
      'ထိပ်ဆုံး ကတ်များတွင် ကိုယ့်စာရင်း အရေအတွက် · စုစုပေါင်း ကြည့်ရှုမှု · မေးမြန်းချက် အရေအတွက် ပြသည်။',
      '"ကျွန်ုပ်၏ စာရင်းများ" ခလုတ်ဖြင့် စာရင်းစာမျက်နှာသို့ တိုက်ရိုက် သွားနိုင်သည်။',
      'မကြာခဏ ကြည့်ရှုသော စာရင်းများ (Views အများဆုံး) ကို ဇယားဖြင့် ပြသည် — ဖောက်သည် စိတ်ဝင်စားမှု ခန့်မှန်းနိုင်သည်။',
      'နောက်ဆုံး ဝင်ရောက်သော မေးမြန်းချက်များကို အောက်တွင် တိုက်ရိုက် ဖြေဆိုနိုင်သည်။',
    ],
    tips: [
      'Dashboard ကို နေ့စဉ် ကြည့်ခြင်းဖြင့် မေးမြန်းချက် အသစ်များကို လွတ်မကျန် ဖြေဆိုနိုင်သည်။',
    ],
  },
  {
    key: 'properties', icon: <IconHome />, label: 'ကျွန်ုပ်၏ စာရင်းများ',
    desc: 'ကိုယ်ပိုင် အိမ်ခြံမြေ စာရင်းများ — ကြည့်ရန် · ပြင်ရန် · အခြေအနေ ပြောင်းရန် · ဓာတ်ပုံ ထပ်တင်ရန်',
    steps: [
      'ဘယ်ဘက် sidebar မှ "ကျွန်ုပ်၏ စာရင်းများ" ကို နှိပ်ပါ။',
      'စာရင်းတိုင်းတွင် ခေါင်းစဉ် · အခြေအနေ · ကြည့်ရှုမှု · နောက်ဆုံး ပြင်ဆင်မှု ပြသည်။',
      'စာရင်းတစ်ခုကို နှိပ်၍ အသေးစိတ် ကြည့်/ပြင်နိုင်သည် — ပြင်ဆင် ခလုတ်ဖြင့် ပြင်ဆင်ခြင်း၊ ဓာတ်ပုံ ထပ်တင်ခြင်း လုပ်နိုင်သည်။',
      'အခြေအနေ (ရောင်းရန်/ငှားရန်/ရောင်းပြီး...) ကို လျှင်မြန်စွာ ပြောင်းနိုင်သည်။',
      'ရှာဖွေရန် — ထိပ်ဆုံး ရှာဖွေကွက်တွင် ခေါင်းစဉ်/ကုဒ် ရိုက်ရှာပါ။',
    ],
    tips: [
      'စာရင်း limit (sidebar အပေါ်ရှိ "စာရင်းတင်ခြင်း" အကွက်) ပြည့်နေလျှင် အသစ် မထည့်နိုင်တော့ပါ — မလိုတော့သည့် စာရင်းကို ဖျက်ပြီးမှ ထည့်ပါ။',
    ],
  },
  {
    key: 'new-listing', icon: <IconPlus />, label: 'စာရင်းအသစ် တင်ရန်',
    desc: 'အိမ်ခြံမြေ အသစ် တင်ခြင်း — အချက်အလက် · ဓာတ်ပုံ · နေရာ ထည့်သွင်းခြင်း',
    steps: [
      'ဘယ်ဘက် sidebar မှ "စာရင်းအသစ် တင်ရန်" ကို နှိပ်ပါ။',
      'ခေါင်းစဉ် · အမျိုးအစား · ရောင်းရန်/ငှားရန် · ဈေးနှုန်း · မြို့နယ်/ရပ်ကွက် · အကျယ်အဝန်း ဖြည့်ပါ — ✱ (ကြယ်) ပါသည့် အကွက်များ မဖြစ်မနေ လိုအပ်သည်။',
      'ဓာတ်ပုံများ တင်ပါ — ပထမဆုံး ဓာတ်ပုံသည် မူလပုံ (cover) ဖြစ်သည်။',
      'မြေပုံ & နေရာ tab တွင် Google Maps လင့် ချိတ်နိုင်သည် (သို့) မြေပုံပေါ်တွင် marker ချပါ။',
      '"သိမ်းမည်" နှိပ်ပါ — သိမ်းပြီးလျှင် စာရင်းသည် Website ပေါ်တွင် ချက်ချင်း ပေါ်လာသည်။',
    ],
    tips: [
      'ဈေးနှုန်းကို ရွေးထားသော ငွေကြေး/ယူနစ်နှင့် ကိုက်ညီစွာ ထည့်ပါ — သိန်း ဂဏန်းဖြင့် ထည့်လေ့ရှိသည်။',
      'ဓာတ်ပုံ ရှင်းလင်းသော စာရင်းများကို ဖောက်သည်များ ပိုများစွာ ကြည့်တတ်သည်။',
    ],
  },
  {
    key: 'social-import', icon: <IconDownload />, label: 'Post မှ စာရင်း တင်သွင်းရန်',
    desc: 'Facebook / TikTok / Viber ကြော်ငြာ စာသားကို ကူးထည့်၍ စာရင်း အလိုအလျောက် ဖန်တီးခြင်း',
    steps: [
      'ဘယ်ဘက် sidebar မှ "Post မှ စာရင်း တင်သွင်းရန်" ကို နှိပ်ပါ။',
      'ကြော်ငြာ စာသားကို အတိုင်း ကူးယူပြီး အကွက်ထဲ paste လုပ်ပါ။',
      '"စာသား ဖော်ထုတ်မည်" နှိပ်ပါ — ဈေး · အမျိုးအစား · ဧရိယာ · နေရာ · ဖုန်း စသည်ကို အလိုအလျောက် ဖမ်းယူပေးသည်။',
      '"ဖမ်းမိမှု အဆင့်" (တိကျ · ခန့်မှန်း · မသေချာ) ကို ကြည့်ပြီး မသေချာသည့် အကွက်များကို လက်ဖြင့် ပြင်ပါ။',
      '"သိမ်းမည်" နှိပ်ပါ — ပုံမှန် အိမ်ခြံမြေ စာရင်းတစ်ခုအဖြစ် သိမ်းသွားသည်။',
    ],
    tips: [
      'စာသားထဲတွင် ဈေး · အကျယ် · နေရာ အနည်းဆုံး သုံးခု ပါလျှင် ဖမ်းမိမှု ပိုမြင့်သည်။',
      'သိမ်းမီ အကွက်အားလုံးကို တစ်ခါစစ်ပါ — ဖမ်းမိမှု အမြဲ တစ်ရာရာ မဟုတ်ပါ။',
    ],
  },
  {
    key: 'inquiries', icon: <IconMail />, label: 'မေးမြန်းချက်များ',
    desc: 'Website မှ ဖောက်သည်များ၏ မေးမြန်းချက်များ — ဖြေဆိုခြင်း · အခြေအနေ စီမံခြင်း',
    steps: [
      'ဘယ်ဘက် sidebar မှ "မေးမြန်းချက်များ" ကို နှိပ်ပါ။',
      'မေးမြန်းချက် အသစ် ရောက်လျှင် စာရင်းထဲ ပေါ်လာပြီး အမည် · ဖုန်း · မေးထားသည့် စာရင်း · မေးခွန်း ပါဝင်သည်။',
      'ဖုန်းနံပါတ် နှိပ်၍ (သို့) ကူးယူ၍ တိုက်ရိုက် ဆက်သွယ်ပါ။',
      'ပြန်ကြားပြီးသည့် မေးမြန်းချက်ကို အခြေအနေ ပြောင်း၍ စီမံနိုင်သည်။',
    ],
    tips: [
      'မေးမြန်းချက် မြန်မြန် ဖြေဆိုလေ — ဖောက်သည် အရောင်းရ ပိုကောင်းလေဖြစ်သည်။',
    ],
  },
  {
    key: 'profile', icon: <IconSettings />, label: 'ပရိုဖိုင် / ဆက်တင်',
    desc: 'ကိုယ်ရေးအချက်အလက် · ကုမ္ပဏီ Logo · Public Profile စစ်ကြည့်ခြင်း',
    steps: [
      'ဘယ်ဘက် sidebar မှ "ပရိုဖိုင်/ဆက်တင်" ကို နှိပ်ပါ။',
      'အမည်အပြည့်အစုံ · ဖုန်း · အီးမေးလ် · ကုမ္ပဏီအမည် ပြင်နိုင်သည် — ပြင်ပြီးလျှင် "သိမ်းမည်" နှိပ်ပါ။',
      'ကုမ္ပဏီ/အကျိုးဆောင် Logo တင်နိုင်သည် (5MB အထိ) — Website ရှိ ကိုယ့် profile စာမျက်နှာတွင် ပေါ်မည်။',
      '"ကျွန်ုပ်၏ Public Profile" လင့်ဖြင့် ဖောက်သည် မြင်ရသည့် စာမျက်နှာကို စစ်ကြည့်နိုင်သည်။',
    ],
    tips: [
      'Logo သည် Website ပေါ်တွင် တိုက်ရိုက် ပေါ်သဖြင့် ရှင်းလင်းသော ပုံ တင်ပါ။',
    ],
  },
  {
    key: 'plan', icon: <IconCard />, label: 'Plan နှင့် စာရင်း Limit',
    desc: 'Plan အဆင့် · စာရင်းတင်နိုင်သည့် အရေအတွက် · အဆင့်မြှင့်ခြင်း',
    steps: [
      'Sidebar အပေါ်ပိုင်းရှိ "စာရင်းတင်ခြင်း: X / Y" ဖြင့် လက်ရှိ အသုံးပြုမှု/limit ကို သိနိုင်သည်။',
      'ထိပ်ဘားရှိ Plan badge ဖြင့် ကိုယ့် Plan အဆင့် ကြည့်နိုင်သည်။',
      'Free Plan — ဖောက်သည်က Company မှတဆင့်သာ ဆက်သွယ်နိုင်သည်။',
      'Limit ပြည့်နေပါက "အဆင့်မြှင့်ရန် Company ကို ဆက်သွယ်ပါ" ပြသည် — Plan အဆင့်မြှင့်လျှင် စာရင်း ပိုများစွာ တင်နိုင်သည်။',
    ],
    tips: [
      'Limit မပြည့်မီ မလိုတော့သော စာရင်းဟောင်းများကို ရှင်းလင်းထားပါ။',
    ],
  },
];

export default function PortalHelpPage() {
  const { t } = useLang();
  const [q, setQ] = useState('');

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return HELP_SECTIONS;
    return HELP_SECTIONS.filter((sec) =>
      sec.label.toLowerCase().includes(s) ||
      sec.desc.toLowerCase().includes(s) ||
      sec.steps.some((st) => st.toLowerCase().includes(s)) ||
      sec.tips.some((ti) => ti.toLowerCase().includes(s))
    );
  }, [q]);

  return (
    <div className="help-page">
      <div className="row-between mb-4" style={{ alignItems: 'flex-start', gap: 12 }}>
        <div>
          <h1 style={{ marginBottom: 2 }}>{t('လမ်းညွှန် (Help)')}</h1>
          <div className="muted text-sm">
            {t('Portal အသုံးပြုပုံ အဆင့်ဆင့် — စာရင်းတင်ခြင်း · မေးမြန်းချက် ဖြေဆိုခြင်း · ပရိုဖိုင် စီမံခြင်း')}
          </div>
        </div>
      </div>

      <div className="help-layout">
        {/* ဘယ်ဘက် — အပိုင်းစာရင်း */}
        <aside className="help-nav card">
          <div className="help-nav-title"><IconHelp /> {t('အပိုင်းများ')}</div>
          <div className="search-box" style={{ marginBottom: 10 }}>
            <IconSearch />
            <input className="input input-sm" placeholder={t('ရှာဖွေရန်…')} value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <div className="help-nav-list">
            {filtered.map((s) => (
              <a key={s.key} href={`#portal-help-${s.key}`} className="help-nav-item">
                <span className="help-nav-icon">{s.icon}</span>
                <span>{t(s.label)}</span>
              </a>
            ))}
            {!filtered.length && <div className="help-empty muted text-sm">{t('ရှာမတွေ့ပါ')}</div>}
          </div>
        </aside>

        {/* ညာဘက် — အကြောင်းအရာ */}
        <div className="help-content col">
          {filtered.map((s) => (
            <section key={s.key} id={`portal-help-${s.key}`} className="card card-pad help-section">
              <div className="help-sec-head">
                <span className="help-sec-icon">{s.icon}</span>
                <div>
                  <h3 style={{ marginBottom: 2 }}>{t(s.label)}</h3>
                  <div className="muted text-sm">{t(s.desc)}</div>
                </div>
              </div>

              <div className="help-steps">
                {s.steps.map((st, i) => (
                  <div key={i} className="help-step">
                    <span className="help-step-n">{i + 1}</span>
                    <span>{t(st)}</span>
                  </div>
                ))}
              </div>

              {s.tips.map((ti, i) => (
                <div key={`tip-${i}`} className="help-note help-tip">
                  <IconBulb /> <span>{t(ti)}</span>
                </div>
              ))}
            </section>
          ))}
          {!filtered.length && (
            <div className="card card-pad muted">
              {t('ရှာမတွေ့ပါ')} — <Link to="/portal">{t('Dashboard သို့ ပြန်သွားရန်')}</Link>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
