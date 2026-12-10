// ============================================================
//  🛡️ Help (လမ်းညွှန်) coverage guard — admin စာမျက်နှာ တစ်ခုမှ လမ်းညွှန် လွတ်မကျန်စေရ
//
//  ဘာကာလဲ —
//   ① Sidebar NAV ထဲက /app/... လမ်းကြောင်း တိုင်းသည် Help အပိုင်းတစ်ခုသို့ ရောက်ရမည်
//      (မဟုတ်လျှင် "?" ခလုတ် နှိပ်လျှင် မလိုရာလမ်းညွှန် ပေါ်မည်)
//   ② ① တွင် ရောက်သည့် key သည် HELP_SECTIONS ထဲ တကယ် ရှိရမည်
//      (မဟုတ်လျှင် နှိပ်လိုက်လျှင် မည်သည့် အပိုင်းသို့မှ scroll မရောက်)
//   ③ server CHAPTERS (PDF လက်စွဲ + တည်းဖြတ်နိုင်သည့် အပိုင်း) ၏ key တိုင်း
//      client HELP_SECTIONS တွင်ပါ ရှိရမည် — မဟုတ်လျှင် ထို အပိုင်းသည်
//      PDF တွင်သာ ပါပြီး Help စာမျက်နှာတွင် လုံးဝ မပေါ်ပါ (အသံတိတ် လွတ်ကျသည်)။
//      ဤချက်ကို ယခင် တကယ် လွတ်ကျခဲ့သည် — Follow-up/Wanted/Broadcast/Portal/About
//      အပိုင်းများကို server တွင် ရေးပြီးမှ client တွင် မထည့်မိခြင်း။
//
//  စစ်သည့်နည်း — jsdom render အစား JSX ရင်းမြစ်ကို text အဖြစ် ဖတ်၍ စစ်သည်
//  (CSS/placement guard test များနှင့် တူညီသော နည်း — auth/MSW mock မလိုပါ)။
// ============================================================
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLIENT_SRC = path.join(__dirname, '..');
const HELP_PAGE = path.join(CLIENT_SRC, 'pages', 'admin', 'HelpPage.jsx');
const ADMIN_LAYOUT = path.join(CLIENT_SRC, 'components', 'AdminLayout.jsx');
const SERVER_HELP = path.join(CLIENT_SRC, '..', '..', 'shared', 'help-chapters.js');

const read = (f) => fs.readFileSync(f, 'utf8');

// Help စာသား (steps · tips · warnings) ၏ တစ်ခုတည်း အရင်းအမြစ် — server (PDF/api) နှင့် client နှစ်ခုလုံး ဤဖိုင်ကို ဖတ်သည်
import { CHAPTERS } from '../../../shared/help-chapters.js';

// ---------- ၁။ HELP_SECTIONS key များ (HelpPage.jsx) ----------
const helpSrc = read(HELP_PAGE);
const sectionsStart = helpSrc.indexOf('export const HELP_SECTIONS = [');
if (sectionsStart < 0) throw new Error('HELP_SECTIONS ကို HelpPage.jsx တွင် မတွေ့ပါ');
const sectionsEnd = helpSrc.indexOf('export default function HelpPage');
const sectionsSrc = helpSrc.slice(sectionsStart, sectionsEnd >= 0 ? sectionsEnd : undefined);
const CLIENT_KEYS = [...sectionsSrc.matchAll(/^ {4}key: '([^']+)'/gm)].map((m) => m[1]);

// ---------- ၂။ helpKeyForPath (AdminLayout.jsx) — source မှ တိုက်ရိုက် ပြန်တည်ဆောက် ----------
const layoutSrc = read(ADMIN_LAYOUT);
const fnStart = layoutSrc.indexOf('function helpKeyForPath(');
const fnEnd = layoutSrc.indexOf('\n}', fnStart);
const fnSrc = layoutSrc.slice(fnStart, fnEnd >= 0 ? fnEnd : undefined);
if (fnStart < 0) throw new Error('helpKeyForPath ကို AdminLayout.jsx တွင် မတွေ့ပါ');

// ရှိသမျှ `p.startsWith('/x')` → key | null (အစီအစဉ်အတိုင်း)
const RULES = [...fnSrc.matchAll(/p\.startsWith\('([^']+)'\)\) return (?:'([^']+)'|(null))/g)]
  .map((m) => [m[1], m[3] ? null : m[2]]);

const helpKeyForPath = (pathname) => {
  const p = pathname.replace(/^\/app/, '').replace(/\/$/, '');
  if (p === '' || p === '/dashboard') return 'dashboard';
  for (const [prefix, key] of RULES) if (p.startsWith(prefix)) return key;
  return 'dashboard';
};

// ---------- ၃။ Sidebar NAV လမ်းကြောင်းများ ----------
const NAV_PATHS = [...layoutSrc.matchAll(/to:\s*'(\/app[^']*)'/g)].map((m) => m[1]);

// ---------- ၄။ server CHAPTERS key များ ----------
const SERVER_KEYS = [...read(SERVER_HELP).matchAll(/^ {4}key: '([^']+)'/gm)].map((m) => m[1]);

describe('Help လမ်းညွှန် — လွတ်ကျမှု ကာကွယ်ချက်', () => {
  it('scanner ကိုယ်တိုင် အလုပ်လုပ်ကြောင်း စစ် (key/nav/rule များ ဖတ်မိရမည်)', () => {
    expect(CLIENT_KEYS.length).toBeGreaterThan(20);
    expect(NAV_PATHS.length).toBeGreaterThan(10);
    expect(RULES.length).toBeGreaterThan(15);
    expect(SERVER_KEYS.length).toBeGreaterThan(20);
    expect(CLIENT_KEYS).toContain('dashboard');
    expect(NAV_PATHS).toContain('/app/properties');
  });

  it('Admin လမ်းကြောင်း တိုင်း Help အပိုင်း တစ်ခုသို့ ရောက်ရမည်', () => {
    const missing = NAV_PATHS.filter((p) => !helpKeyForPath(p));
    expect(missing, `Help အပိုင်း ချိတ်မထားသည့် လမ်းကြောင်းများ: ${missing.join(', ')}`).toEqual([]);
  });

  it('ရောက်သည့် Help key တိုင်း HELP_SECTIONS ထဲ တကယ် ရှိရမည်', () => {
    const unreachable = NAV_PATHS
      .map((p) => `${p} → ${helpKeyForPath(p)}`)
      .filter((pair) => !CLIENT_KEYS.includes(pair.split(' → ')[1]));
    expect(unreachable, 'ထို key များသည် HELP_SECTIONS တွင် မရှိပါ — "?" နှိပ်လျှင် ဘာမှ မပြပါ').toEqual([]);
  });

  it('အထူး စာမျက်နှာများသည် ကိုယ်ပိုင် အပိုင်းသို့ ရောက်ရမည် (အထွေထွေ section မဟုတ်)', () => {
    // ဤ လမ်းကြောင်းများသည် ယခင် 'dashboard' / 'announcements' သို့ မှားရောက်ခဲ့သည်
    expect(helpKeyForPath('/app/wanted')).toBe('wanted');
    expect(helpKeyForPath('/app/property-reports')).toBe('property-reports');
    expect(helpKeyForPath('/app/social-import')).toBe('social-import');
    expect(helpKeyForPath('/app/portal-accounts')).toBe('portal-accounts');
    expect(helpKeyForPath('/app/about-page')).toBe('about-page');
    expect(helpKeyForPath('/app/broadcasts')).toBe('broadcasts');
    expect(helpKeyForPath('/app/sales-stats')).toBe('sales-stats');
    expect(helpKeyForPath('/app')).toBe('dashboard');
    // Help စာမျက်နှာ ကိုယ်တိုင်တွင် "?" ခလုတ် မလို
    expect(helpKeyForPath('/app/help')).toBe(null);
  });

  it('server လမ်းညွှန် အပိုင်း (CHAPTERS) တိုင်း client HELP_SECTIONS တွင် ပါရမည်', () => {
    const missing = SERVER_KEYS.filter((k) => !CLIENT_KEYS.includes(k));
    expect(
      missing,
      `server တွင် ရှိပြီး HelpPage.jsx (HELP_SECTIONS) တွင် မရှိသည့် အပိုင်းများ: ${missing.join(', ')}`
    ).toEqual([]);
  });

  it('server shared CHAPTERS တွင် ရှိပြီး client HELP_SECTIONS တွင် မပါသည့် အပိုင်း မရှိရ (တစ်ခုတည်း အရင်းအမြစ် ဖြစ်ရမည်)', () => {
    const onlyServer = SERVER_KEYS.filter((k) => !CLIENT_KEYS.includes(k));
    expect(onlyServer, `Help စာမျက်နှာတွင် မ​ပေါ်သည့် အခန်းများ: ${onlyServer.join(', ')}`).toEqual([]);
  });

  it('client HELP_SECTIONS key တိုင်းတွင် shared CHAPTERS ၏ steps ရှိရမည် (ဗလာ card မ​ဖြစ်စေရ)', () => {
    const byKey = new Map(CHAPTERS.map((c) => [c.key, c]));
    const bad = CLIENT_KEYS.filter((k) => {
      const c = byKey.get(k);
      return !c || !Array.isArray(c.steps) || c.steps.length === 0;
    });
    expect(bad, `shared/help-chapters.js တွင် steps မ​ရှိသည့် အပိုင်းများ: ${bad.join(', ')}`).toEqual([]);
  });

  it('Help key များ ထပ်နေခြင်း မရှိရ (အပိုင်း နှစ်ခု တူညီသည့် key)', () => {
    expect(CLIENT_KEYS.filter((k, i) => CLIENT_KEYS.indexOf(k) !== i)).toEqual([]);
  });

  it('Help အပိုင်း တိုင်းတွင် label · icon · steps ရှိရမည် (ဗလာ card မဖြစ်စေရ)', () => {
    const blocks = sectionsSrc.split(/^ {4}key: /m).slice(1);
    const bad = blocks
      .filter((b) => !/label: '/.test(b) || !/icon: '/.test(b) || !/steps: chapter\('/.test(b))
      .map((b) => (b.match(/^'([^']+)'/) || [, '?'])[1]);
    expect(bad, `label/icon/steps မပြည့်စုံသည့် အပိုင်းများ: ${bad.join(', ')}`).toEqual([]);
  });
});
