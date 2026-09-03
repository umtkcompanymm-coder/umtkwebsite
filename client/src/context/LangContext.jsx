import { createContext, useContext, useEffect, useState, useCallback } from 'react';

const LangContext = createContext(null);

// mm → en dictionary (website customer view UI strings — ဒေတာ (နာမည်/မြို့နယ် စသည်) ကိုမူ မပြောင်းပါ)
// ⚡ Eager subset — website (public) မှာ သုံးသော ဘာသာပြန်များသာ ပထမဆုံး bundle ထဲ ပါသည်
// (English ပြောင်းမှသာ လိုအပ် — မြန်မာ default အတွက် critical JS ~200KB သက်သာသည်)
// ကျန် 1600+ admin strings များကို lang-en.js (lazy chunk) မှ English ဖွင့်လျှင် ဆွဲသည်
const EN_SITE = {
  'သင်လိုချင်သော အိမ်၊ ခြံ၊ မြေ — ဤနေရာတွင် ရှာဖွေပါ': 'Find the home, compound & land you want — right here',
  'မြို့နယ်၊ ခေါင်းစဉ် ရှာရန်…': 'Search township, title…',
  'အိမ်': 'House',
  'မြေကွက်': 'Land',
  'ကွန်ဒို': 'Condo',
  'ခြံ/လယ်မြေ': 'Farm / Estate',
  'ဆိုင်': 'Shop',
  'ရုံး': 'Office',
  'အမျိုးအစားအားလုံး': 'All types',
  'အမျိုးအစား': 'Type',
  'ရောင်းရန်': 'For Sale',
  'ငှားရန်': 'For Rent',
  'ရောင်း/ငှား အားလုံး': 'Sale / Rent all',
  'ရည်ရွယ်ချက်': 'Purpose',
  'တိုင်း/ပြည်နယ်အားလုံး': 'All regions',
  'တိုင်း/ပြည်နယ်': 'Region',
  'မြို့နယ်အားလုံး': 'All townships',
  'မြို့နယ်': 'Township',
  'ရပ်ကွက်အားလုံး': 'All wards',
  'ရပ်ကွက်/ကျေးရွာ': 'Ward / Village',
  'ရှာမည်': 'Search',
  'လူကြိုက်များသော:': 'Popular:',
  'နောက်ဆုံး ထည့်သွင်းထားသော အိမ်ခြံမြေများ': 'Latest Properties',
  'လက်ရှိရရှိနိုင်သော အိမ်ခြံမြေများထဲမှ နောက်ဆုံးစာရင်းများ': 'The newest listings currently available',
  'အိမ်ခြံမြေ မရှိသေးပါ': 'No properties yet',
  'မကြာမီ ထပ်ထည့်ပါမည်': 'More coming soon',
  'အားလုံးကြည့်ရန် →': 'View all →',
  '📈 ဒေသ ရွေးပြီး မြို့နယ်/ဒေသများကို Line ဇယားနဲ့ ယှဉ်ကြည့်ရန်': '📈 Compare townships / regions with a line chart',
  'ခုနှစ်အတွင်း လစဉ် အရောင်း/ငှား အရေအတွက် — ဒေသ ရွေးပြီး မြို့နယ်/ဒေသအလိုက် ယှဉ်ကြည့်နိုင်သည်': 'monthly sale/rent counts this year — compare by township / region',
  'ဒေသ အားလုံး': 'All regions',
  'ဒေသ': 'Region',
  'အရေအတွက်': 'Count',
  'ရောင်း/ငှား': 'Sale / Rent',
  'မြေပုံပေါ်တွင် ကြည့်ရှုနိုင်': 'View on map',
  'အိမ်ခြံမြေတိုင်း၏ နေရာအတိအကျကို မြေပုံပေါ်တွင် ကြည့်ရှုနိုင်သည်': 'See the exact location of every property on the map',
  'တိကျသော ဧရိယာ': 'Accurate area',
  'ခြံကွက်တိုင်း၏ ဧက၊ စတုရန်းပေကို တိကျစွာ တွက်ချက်ထားသည်': 'Acres & square feet calculated accurately for every plot',
  'ဓာတ်ပုံ & ဗီဒီယို': 'Photos & videos',
  'အိမ်ခြံမြေ၏ အသေးစိတ် မှတ်တမ်းများ ကြည့်ရှုနိုင်သည်': 'Browse detailed records, photos & videos',
  'ယုံကြည်စိတ်ချရ': 'Trusted service',
  'အတွေ့အကြုံရှိ အကျိုးဆောင် အဖွဲ့မှ ဝန်ဆောင်မှုပေးသည်': 'Served by an experienced real estate team',
  'မြေပုံကြည့်ရန် →': 'View on map →',
  '📣 သတင်းနှင့် ကြေညာချက်များ': '📣 News & Announcements',
  'ကုမ္ပဏီ၏ သတင်းများနှင့် အသိပေးချက်များ': 'Company news and notices',
  'ခု — ဤနေရာတွင် ပြသသည်': 'shown here',
  'သင့်အိမ်ခြံမြေ ရောင်းရန်/ငှားရန် ရှိပါသလား?': 'Have a property to sell or rent?',
  'ဆက်သွယ်ရန်': 'Contact',
  'ကြည့်ရန် →': 'View →',
  'ရှေ့ကတစ်ခု': 'Previous',
  'နောက်တစ်ခု': 'Next',
  'အိမ်ခြံမြေစာရင်း': 'Property Listings',
  'ရရှိနိုင်သော အိမ်ခြံမြေ': 'Available properties',
  'ခု': '',
  'ရှာရန်… (မြို့နယ်/ရပ်ကွက် အပါအဝင်)': 'Search… (incl. township & ward)',
  'ရောင်း/ငှားအားလုံး': 'Sale / Rent all',
  'မြေအမျိုးအစားအားလုံး': 'All land types',
  'မြေအမျိုးအစား': 'Land type',
  'စာရွက်စာတမ်းအားလုံး (ဂရံ)': 'All document types',
  'စာရွက်စာတမ်း': 'Document type',
  'အသစ်ဆုံး': 'Newest',
  'ဈေးနည်းဆုံး': 'Price low',
  'ဈေးအများဆုံး (sort)': 'Price high',
  'စီရန်': 'Sort',
  'ဈေးအနည်းဆုံး': 'Min price',
  'ဈေးအများဆုံး (max)': 'Max price',
  'နောက်ထပ်ကြည့်ရန်': 'Load more',
  'အိမ်ခြံမြေ မတွေ့ပါ': 'No properties found',
  'စစ်ထုတ်မှုများ ပြောင်းကြည့်ပါ': 'Try changing the filters',
  '🗺️ မြေပုံပေါ်တွင် ကြည့်ရန်': '🗺️ View on map',
  'ဤနေရာတွင် ဖော်ပြထားသော ကြော်ငြာ/အကြောင်းအရာများ': 'Content & ads shown here',
  'အကြောင်းအရာ မရှိသေးပါ': 'No content yet',
  'ပင်မစာမျက်နှာ သို့ →': 'Back to Home →',
  'အမည် ထည့်ပါ': 'Please enter your name',
  'ဖုန်း သို့မဟုတ် အီးမေးလ် ထည့်ပါ': 'Please enter your phone or email',
  'ပေးပို့ပြီးပါပြီ — မကြာမီ ဆက်သွယ်ပါမည်': 'Sent — we will contact you soon',
  'ကို ဆက်သွယ်ရန်': 'Contact',
  'မက်ဆေ့ချ် ပေးပို့ရန်': 'Send a message',
  'အမည် *': 'Name *',
  'ဖုန်း': 'Phone',
  'အီးမေးလ်': 'Email',
  'မက်ဆေ့ချ်': 'Message',
  'ပေးပို့နေသည်…': 'Sending…',
  'ပေးပို့မည်': 'Send message',
  'ကုမ္ပဏီ အချက်အလက်': 'Company Information',
  'ကုမ္ပဏီ': 'Company',
  'အကြောင်း': 'About',
  'ဆက်သွယ်ရန် အချက်အလက် မထည့်ရသေးပါ — Admin → Administration → အမှတ်တံဆိပ် & ဆက်တင် မှာ ထည့်နိုင်သည်': 'No contact details set yet — add them in Admin → Administration → Brand & Settings',
  'ပင်မ': 'Home',
  'ဝင်ရန်': 'Login',
  'အိမ်ခြံမြေများ': 'Properties',
  'မီနူး': 'Menu',
  'ဘာသာစကား': 'Language',
  'လင့်များ': 'Links',
  'ဆိုရှယ်မီဒီယာ': 'Social Media',
  'အိမ်ခြံမြေ': 'Property',
  'အိမ်ခြံမြေစီမံခန့်ခွဲမှုစနစ်': 'Real Estate Management System',
  'ပေးပို့ပြီးပါပြီ — မကြာမီ ပြန်လည် ဆက်သွယ်ပါမည်': 'Sent — we will contact you soon',
  'နေရာမဖော်ပြရသေး': 'Location not specified',
  'ဈေးနှုန်း': 'Price',
  'ဧရိယာ': 'Area',
  'ကြည့်ရှုမှု': 'Views',
  'ကြိမ်': 'times',
  'အိပ်ခန်း': 'Bedrooms',
  'ရေချိုးခန်း': 'Bathrooms',
  'အထပ်': 'Floors',
  'မျက်နှာမူ': 'Facing',
  'မြေပုံဧရိယာ': 'Map area',
  'လမ်းကြောင်းပြ (Navigate)': 'Navigate',
  'ဧက': 'acres',
  'ဖော်ပြချက်': 'Description',
  'မြေပုံပေါ်တွင် ကြည့်ရန်': 'View on map',
  'ဓာတ်ပုံ/ဗီဒီယို/စာရွက်စာတမ်း': 'Photos / Videos / Documents',
  'ဓာတ်ပုံ': 'Photo',
  'ချဲ့ကြည့်ရန်': 'Zoom in',
  'ဗီဒီယို': 'Video',
  'ဖိုင်': 'file',
  'ကြည့်ရန်': 'View',
  'ဒေါင်းလုဒ်': 'Download',
  'စိတ်ဝင်စားပါသလား?': 'Interested?',
  'ဤအိမ်ခြံမြေအကြောင်း အသေးစိတ် သိလိုပါက ဖောင်ဖြည့်၍ ပေးပို့ပါ — မကြာမီ ဆက်သွယ်ပါမည်။': 'Want to know more about this property? Fill in the form and send it — we will contact you soon.',
  'ဖုန်းနံပါတ်': 'Phone number',
  '📱 ချက်ချင်း မေးမြန်းရန်': '📱 Quick Enquiry',
  'အိမ်ခြံမြေနာမည်ပါပြီး — ခလုတ်နှိပ်လိုက်ရုံဖြင့် ဖုန်းအက်ပ်တွင် ဖွင့်ပေးပါမည်': 'Your property name is included — one tap opens it in the app',
  'ဆင်တူသော အိမ်ခြံမြေများ': 'Similar Properties',
  'Email ပို့ပြီးပါပြီ — inbox ကို စစ်ပါ': 'Email sent — check your inbox',
  'အသုံးပြုသူအမည်': 'Username',
  'စကားဝှက်': 'Password',
  'ဝင်ရောက်နေသည်…': 'Signing in…',
  'ဝင်မည်': 'Sign in',
  '🔑 စကားဝှက် မေ့နေပါသလား?': '🔑 Forgot your password?',
  '🔐 ဖုန်းထဲက Authenticator App မှ Code (6 လုံး) သို့မဟုတ် Backup Code': '🔐 Code (6 digits) from Authenticator App or a Backup Code',
  '🔐 Email သို့ ပို့ထားသော Code (6 လုံး)': '🔐 Code sent to your email (6 digits)',
  'စစ်နေသည်…': 'Verifying…',
  '✅ အတည်ပြုမည်': '✅ Verify',
  '← ပြန်ဝင်ရန်': '← Back to sign in',
  'အကောင့်၏ Email': 'Account email',
  'ပို့နေသည်…': 'Sending…',
  '📧 Reset Link ပို့မည်': '📧 Send reset link',
  '← ဝင်ရန်': '← Sign in',
  'စကားဝှက် အနည်းဆုံး 8 လုံး ထည့်ပါ': 'Password must be at least 8 characters',
  'စကားဝှက် နှစ်ခု မတူပါ': 'Passwords do not match',
  'ပြန်လည်သတ်မှတ်၍မရပါ': 'Could not reset password',
  '🔑 စကားဝှက် ပြန်လည်သတ်မှတ်ရန်': '🔑 Reset Password',
  'Link မမှန်ကန်ပါ — စာရင်းမှတ်တမ်းမှ ပြန်လည်တောင်းခံပါ။': 'Invalid link — request a new one from the login page.',
  '✅ စကားဝှက် ပြောင်းလဲပြီးပါပြီ — ယခု ဝင်နိုင်ပါပြီ။': '✅ Password changed — you can now sign in.',
  '→ ဝင်ရန်': '→ Sign in',
  'စကားဝှက် အသစ်': 'New Password',
  'အနည်းဆုံး 6 လုံး': 'At least 6 characters',
  'စကားဝှက် အသစ် (ထပ်ရိုက်)': 'New Password (repeat)',
  'ထပ်ရိုက်ပါ': 'Repeat it',
  'လုပ်ဆောင်နေသည်…': 'Working…',
  '🔑 စကားဝှက် ပြောင်းမည်': '🔑 Change Password',
  '← ဝင်ရန် ပြန်သွားမည်': '← Back to sign in',
  'WhatsApp ဖြင့် ချက်ချင်း မေးမြန်းရန်': 'Ask now on WhatsApp',
  'အသေးစိတ်ကြည့်ရန် →': 'View details →',
  'မတွေ့ပါ': 'Not found',
  'မြေပုံပေါ်နေရာရွေးရန်': 'Pick location on map',
  'Dark Mode — ကိုယ်ပိုင်ရွေးချယ်မှု ဖွင့်ထား (နှိပ်၍ ပိတ်မည်)': 'Dark Mode — your personal choice is ON (click to turn off)',
  'Dark Mode — စနစ်ဆက်တင်အတိုင်း ဖွင့်ထား (နှိပ်၍ ကိုယ်ပိုင် ပိတ်မည်)': 'Dark Mode — ON per system settings (click to override OFF)',
  'Dark Mode — ကိုယ်ပိုင်ရွေးချယ်မှု ပိတ်ထား (နှိပ်၍ ဖွင့်မည်)': 'Dark Mode — your personal choice is OFF (click to turn on)',
  'Dark Mode — စနစ်ဆက်တင်အတိုင်း ပိတ်ထား (နှိပ်၍ ကိုယ်ပိုင် ဖွင့်မည်)': 'Dark Mode — OFF per system settings (click to override ON)',
};

export function LangProvider({ children }) {
  const [lang, setLang] = useState(() => {
    try { return localStorage.getItem('site_lang') || 'my'; } catch { return 'my'; }
  });
  // full dictionary (admin strings အပါအဝင်) — English ပြောင်းမှသာ lazy ဆွဲ
  const [enFull, setEnFull] = useState(null);
  useEffect(() => {
    if (lang === 'en' && !enFull) {
      import('./lang-en.js').then((m) => setEnFull(m.default)).catch(() => {});
    }
  }, [lang]);

  useEffect(() => {
    try { localStorage.setItem('site_lang', lang); } catch {}
    document.documentElement.lang = lang === 'en' ? 'en' : 'my';
  }, [lang]);

  const t = useCallback((text) => {
    if (lang !== 'en') return text;
    if (typeof text !== 'string') return text;
    // hasOwnProperty — ဘာသာပြန်တန်ဖိုး ဗလာ ('ခု' → '') ဖြစ်လျှင်ပင် မူလစာသား ပြန်မလာစေရန်
    const d = enFull || EN_SITE;
    return Object.prototype.hasOwnProperty.call(d, text) ? d[text] : text;
  }, [lang, enFull]);

  return <LangContext.Provider value={{ lang, setLang, t }}>{children}</LangContext.Provider>;
}

export function useLang() {
  return useContext(LangContext) || { lang: 'my', setLang: () => {}, t: (x) => x };
}
