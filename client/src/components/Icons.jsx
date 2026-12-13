const I = ({ children, ...rest }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" {...rest}>{children}</svg>
);

export const IconDashboard = () => <I><rect x="3" y="3" width="7" height="9" rx="1" /><rect x="14" y="3" width="7" height="5" rx="1" /><rect x="14" y="12" width="7" height="9" rx="1" /><rect x="3" y="16" width="7" height="5" rx="1" /></I>;
export const IconHome = () => <I><path d="M3 10l9-7 9 7v9a2 2 0 01-2 2h-4v-6h-6v6H5a2 2 0 01-2-2z" /><path d="M9 21v-4a3 3 0 016 0v4" /></I>;
export const IconMap = () => <I><path d="M9 3L3 6v15l6-3 6 3 6-3V3l-6 3-6-3z" /><path d="M9 3v15M15 6v15" /></I>;
export const IconChart = () => <I><path d="M3 3v18h18" /><path d="M7 15l4-5 3 3 5-7" /></I>;
export const IconPie = () => <I><path d="M21.2 15.9A10 10 0 118 2.8" /><path d="M22 12A10 10 0 0012 2v10z" /></I>;
export const IconTrendUp = () => <I><path d="M3 17l6-6 4 4 8-8" /><path d="M14 7h7v7" /></I>;
export const IconUsers = () => <I><path d="M17 21v-2a4 4 0 00-4-4H7a4 4 0 00-4 4v2" /><circle cx="10" cy="7" r="4" /><path d="M21 21v-2a4 4 0 00-3-3.87M16 3.13a4 4 0 010 7.75" /></I>;
export const IconAgent = (p) => <I {...p}><rect x="2" y="7" width="20" height="13" rx="2" /><path d="M16 20V5a2 2 0 00-2-2h-4a2 2 0 00-2 2v15" /><path d="M2 13h20" /></I>;
export const IconUser = (p) => <I {...p}><path d="M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2" /><circle cx="12" cy="7" r="4" /></I>;
export const IconClock = (p) => <I {...p}><circle cx="12" cy="12" r="10" /><path d="M12 6v6l4 2" /></I>;
export const IconHistory = () => <I><path d="M3 12a9 9 0 101.6-5.1L3 9" /><path d="M3 3v6h6" /><path d="M12 8v4l3 2" /></I>;
export const IconShield = (p) => <I {...p}><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /><path d="M9 12l2 2 4-4" /></I>;
export const IconBackup = () => <I><path d="M21 12a9 9 0 11-2.6-6.4" /><path d="M21 3v6h-6" /></I>;
export const IconSearch = () => <I><circle cx="11" cy="11" r="8" /><path d="M21 21l-4.3-4.3" /></I>;
export const IconPlus = () => <I><path d="M12 5v14M5 12h14" /></I>;
export const IconEdit = () => <I><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7" /><path d="M18.5 2.5a2.1 2.1 0 013 3L12 15l-4 1 1-4z" /></I>;
export const IconTrash = () => <I><path d="M3 6h18M8 6V4a2 2 0 012-2h4a2 2 0 012 2v2M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6M10 11v6M14 11v6" /></I>;
export const IconDownload = () => <I><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4M7 10l5 5 5-5M12 15V3" /></I>;
export const IconUpload = () => <I><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4M17 8l-5-5-5 5M12 3v12" /></I>;
export const IconCompare = () => <I><path d="M16 3h5v5M8 21H3v-5M21 3l-7 7M3 21l7-7" /></I>;
export const IconTag = () => <I><path d="M20.6 13.4L12 22 2 12V2h10l8.6 8.6a2 2 0 010 2.8z" /><circle cx="7" cy="7" r="1.5" /></I>;
export const IconMoney = (p) => <I {...p}><rect x="2" y="6" width="20" height="12" rx="2" /><circle cx="12" cy="12" r="3" /><path d="M6 12h.01M18 12h.01" /></I>;
export const IconPin = (p) => <I {...p}><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0118 0z" /><circle cx="12" cy="10" r="3" /></I>;
export const IconMenu = () => <I><path d="M3 6h18M3 12h18M3 18h18" /></I>;
export const IconFilter = () => <I><path d="M22 3H2l8 9.5V19l4 2v-8.5z" /></I>;
export const IconPalette = () => <I><path d="M12 3a9 9 0 100 18h1.5a2 2 0 001.6-3.2 2 2 0 011.6-3.2H19a2 2 0 002-2A9 9 0 0012 3z" /><circle cx="7.5" cy="10.5" r="1" fill="currentColor" /><circle cx="12" cy="7.5" r="1" fill="currentColor" /><circle cx="16.5" cy="10.5" r="1" fill="currentColor" /></I>;
export const IconLink = () => <I><path d="M10 13a5 5 0 007.5.5l3-3a5 5 0 00-7-7l-1.7 1.7" /><path d="M14 11a5 5 0 00-7.5-.5l-3 3a5 5 0 007 7l1.7-1.7" /></I>;
export const IconDoc = (p) => <I {...p}><path d="M2 4h20a1 1 0 011 1v14a1 1 0 01-1 1H2" /><path d="M2 18h6.5a2.5 2.5 0 002.5 2.5c1 0 1.8-.7 2-1.7V8H2z" /><path d="M6 13h10M6 11h10" /></I>;
export const IconPhoto = () => <I><rect x="3" y="3" width="18" height="18" rx="2" /><circle cx="8.5" cy="8.5" r="1.5" /><path d="M21 15l-5-5L5 21" /></I>;
export const IconVideo = () => <I><rect x="2" y="4" width="20" height="16" rx="2" /><path d="M10 9l5 3-5 3z" /></I>;
export const IconPhone = (p) => <I {...p}><path d="M22 16.9v3a2 2 0 01-2.2 2 19.8 19.8 0 01-8.6-3.1 19.5 19.5 0 01-6-6A19.8 19.8 0 012.1 4.2 2 2 0 014.1 2h3a2 2 0 012 1.7c.1 1 .4 2 .7 2.9a2 2 0 01-.5 2.1L8 10a16 16 0 006 6l1.3-1.3a2 2 0 012.1-.5c.9.3 1.9.6 2.9.7a2 2 0 011.7 2z" /></I>;
export const IconMail = (p) => <I {...p}><rect x="2" y="4" width="20" height="16" rx="2" /><path d="M22 6l-10 7L2 6" /></I>;
// 💬 Live Chat — ဝန်ထမ်းနှင့် တိုက်ရိုက် စကားပြော (sidebar · inbox)
export const IconChat = (p) => <I {...p}><path d="M21 11.5a8.4 8.4 0 01-.9 3.8 8.5 8.5 0 01-7.6 4.7 8.4 8.4 0 01-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 01-.9-3.8 8.5 8.5 0 014.7-7.6 8.4 8.4 0 013.8-.9h.5a8.5 8.5 0 018 8z" /></I>;
export const IconCheck = () => <I><path d="M20 6L9 17l-5-5" /></I>;
export const IconX = () => <I><path d="M18 6L6 18M6 6l12 12" /></I>;
export const IconExpand = () => <I><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" /></I>;
export const IconShrink = () => <I><path d="M8 3v5H3M16 21v-5h5M3 8h5V3M21 16h-5v5" /></I>;
export const IconEye = () => <I><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" /><circle cx="12" cy="12" r="3" /></I>;
export const IconLogout = () => <I><path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4M16 17l5-5-5-5M21 12H9" /></I>;
export const IconSettings = (p) => <I {...p}><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 00.3 1.9l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.9-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.2a1.7 1.7 0 00-1-1.5 1.7 1.7 0 00-1.9.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.9 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.2a1.7 1.7 0 001.5-1 1.7 1.7 0 00-.3-1.9l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.9.3h.1a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.2a1.7 1.7 0 001 1.5h.1a1.7 1.7 0 001.9-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.9v.1a1.7 1.7 0 001.5 1h.2a2 2 0 110 4h-.2a1.7 1.7 0 00-1.5 1z" /></I>;
export const IconTrend = () => <I><path d="M3 17l6-6 4 4 8-8" /><path d="M14 7h7v7" /></I>;
export const IconAlert = () => <I><path d="M10.3 3.9L1.8 18a2 2 0 001.7 3h17a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z" /><path d="M12 9v4M12 17h.01" /></I>;
export const IconRuler = (p) => <I {...p}><path d="M3 17l14-14 4 4L7 21z" /><path d="M9 11l2 2M12 8l2 2M6 14l2 2" /></I>;
export const IconNav = (p) => <I {...p}><path d="M12 2L19 21l-7-4-7 4z" /></I>;
export const IconBuilding = (p) => <I {...p}><rect x="4" y="3" width="16" height="18" rx="1" /><path d="M9 21v-3h6v3M8 7h.01M16 7h.01M12 7h.01M8 11h.01M16 11h.01M12 11h.01M8 15h.01M16 15h.01M12 15h.01" /></I>;
export const IconWidth = (p) => <I {...p}><path d="M4 12h16M9 7l-5 5 5 5M15 7l5 5-5 5" /></I>;
export const IconSparkle = (p) => <I {...p}><path d="M12 3l1.8 5.7L19.5 12l-5.7 3.3L12 21l-1.8-5.7L4.5 12l5.7-3.3z" /></I>;
export const IconGlobe = (p) => <I {...p}><circle cx="12" cy="12" r="10" /><path d="M2 12h20M12 2a15.3 15.3 0 014 10 15.3 15.3 0 01-4 10 15.3 15.3 0 01-4-10 15.3 15.3 0 014-10z" /></I>;
export const IconStar = () => <I><path d="M12 2l3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z" /></I>;
export const IconMoon = () => <I><path d="M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8z" /></I>;
export const IconSun = () => <I><circle cx="12" cy="12" r="4.5" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></I>;
export const IconGlass = () => <I><path d="M12 22c-4.4-4.2-8-7.6-8-11.5A8 8 0 0112 3a8 8 0 018 7.5c0 3.9-3.6 7.3-8 11.5z" /><path d="M8.5 11.5c1.5 2 3 3 3.5 3.5" /></I>;
export const IconReset = () => <I><path d="M3 12a9 9 0 109-9 9.7 9.7 0 00-6.7 2.8L3 8" /><path d="M3 3v5h5" /></I>;
export const IconChevronDown = (p) => <I {...p}><path d="M6 9l6 6 6-6" /></I>;
export const IconBed = (p) => <I {...p}><path d="M2 4v16M2 8h18a2 2 0 012 2v10M2 17h20M6 8v9" /></I>;
export const IconBath = (p) => <I {...p}><path d="M4 12h16a2 2 0 011.6 3.2l-1.5 2A2 2 0 0118.5 18H5.5a2 2 0 01-1.6-.8l-1.5-2A2 2 0 014 12z" /><path d="M6 12V5a2 2 0 012-2 2 2 0 012 2v1" /></I>;
export const IconLayers = () => <I><path d="M12 2L2 7l10 5 10-5-10-5z" /><path d="M2 17l10 5 10-5M2 12l10 5 10-5" /></I>;
export const IconHeart = (p) => <I {...p}><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.29 1.51 4.04 3 5.5l7 7Z" /></I>;
// Bot — FAB တွင် ကြည်လင်ပြတ်သားစေရန် strokeWidth ထူ + မျက်လုံး/ပါးစပ် ထင်ရှားအောင် ချိန်ညှိ
export const IconBot = (p) => <I strokeWidth="2.2" {...p}><rect x="3.5" y="8.5" width="17" height="12.5" rx="3.5" /><path d="M12 8.5V5.5M8.5 4h7" /><circle cx="9" cy="14" r="1.15" fill="currentColor" stroke="none" /><circle cx="15" cy="14" r="1.15" fill="currentColor" stroke="none" /><path d="M9.5 17.8h5" /></I>;
export const IconHelp = () => <I><circle cx="12" cy="12" r="10" /><path d="M9.1 9a3 3 0 015.8 1c0 2-3 2.5-3 4.5" /><path d="M12 17.5h.01" /></I>;
export const IconBulb = () => <I><path d="M9 18h6M10 22h4M12 2a7 7 0 00-4 12.7c.6.5 1 1.3 1 2.1V17h6v-.2c0-.8.4-1.6 1-2.1A7 7 0 0012 2z" /></I>;
export const IconBell = () => <I><path d="M18 8a6 6 0 10-12 0c0 7-3 9-3 9h18s-3-2-3-9" /><path d="M13.7 21a2 2 0 01-3.4 0" /></I>;
// စာလိပ်/အီးမေးလ် — inquiry detail (phone/email contact buttons)
export const IconAt = () => <I><circle cx="12" cy="12" r="4" /><path d="M16 8v5a3 3 0 006 0v-1a10 10 0 10-3.9 7.9" /></I>;
// နောက်သို့ — detail page မှ စာရင်းသို့
export const IconArrowLeft = () => <I><path d="M19 12H5M12 19l-7-7 7-7" /></I>;
// အလံ — အလိုရှိစာရင်း (Wanted) / အထူး flag
export const IconFlag = () => <I><path d="M4 22V4a1 1 0 011-1h12.3a1 1 0 01.9 1.4L17 8l1.2 3.6a1 1 0 01-.9 1.4H5" /></I>;
// 🔍+ — Wanted (လိုအပ်ချက် ရှာဖွေ) စာရင်း
export const IconWanted = () => <I><circle cx="11" cy="11" r="8" /><path d="M21 21l-4.3-4.3" /><path d="M11 8v6M8 11h6" /></I>;
// 📣 ပို့မည် — ဝယ်သူ/ငှားသူ များထံ ကြေညာချက် ပို့ခြင်း (CustomerBroadcasts)
export const IconSend = (p) => <I {...p}><path d="M22 2L11 13" /><path d="M22 2l-7 20-4-9-9-4z" /></I>;
// 🖥️ Desktop မြင်ကွင်း — About (Admin) Live Preview device toggle
export const IconMonitor = (p) => <I {...p}><rect x="2" y="3" width="20" height="14" rx="2" /><path d="M8 21h8M12 17v4" /></I>;
// 📱 ဖုန်း မြင်ကွင်း — About (Admin) Live Preview device toggle
export const IconSmartphone = (p) => <I {...p}><rect x="6" y="2" width="12" height="20" rx="2" /><path d="M11 18h2" /></I>;
// 💳 ကဒ်/ပိုက်ဆံ — Portal plan/quota badge (Admin money icon ပုံစံ)
export const IconCard = (p) => <I {...p}><rect x="2" y="5" width="20" height="14" rx="2" /><path d="M2 10h20" /><path d="M6 15h4" /></I>;
// 🏪 အဆောက်အအုံ/ကုမ္ပဏီ — Portal brand/label (Admin building ပုံစံ)
export const IconBuildingAlt = (p) => <I {...p}><rect x="4" y="3" width="16" height="18" rx="1" /><path d="M9 21v-3h6v3M8 7h.01M16 7h.01M12 7h.01M8 11h.01M16 11h.01M12 11h.01M8 15h.01M16 15h.01M12 15h.01" /></I>;
// 🔓 ဖွင့်ရန် — Portal lead unlock (Admin lock-open လမ်း)
export const IconUnlock = (p) => <I {...p}><rect x="3" y="11" width="18" height="10" rx="2" /><path d="M7 11V7a5 5 0 019.9-1" /></I>;
// 🧲 သံလိုက်မိုး/Lead — Portal leads tab
export const IconMagnet = (p) => <I {...p}><path d="M6 3v8a6 6 0 0012 0V3" /><path d="M6 3h4v5H6zM14 3h4v5h-4z" /></I>;
// 📬 Inbox — Portal inquiries empty state
export const IconInbox = (p) => <I {...p}><path d="M22 12h-5l-2 3h-6l-2-3H2" /><path d="M5.5 5.1L2 12v6a2 2 0 002 2h16a2 2 0 002-2v-6l-3.5-6.9A2 2 0 0016.7 4H7.3a2 2 0 00-1.8 1.1z" /></I>;
