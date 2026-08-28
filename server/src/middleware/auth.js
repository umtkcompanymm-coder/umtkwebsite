import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import { q1 } from '../db.js';
import { parseCookies, SESSION_COOKIE, clearSessionCookie } from '../lib/cookies.js';

// JWT_SECRET အားနည်း/မပါလျှင် server က စတင်မည်မဟုတ် (fail-fast) —
// public-known fallback secret ဖြင့် token အတု ထုတ်ခံရခြင်း ကာကွယ်ရန်
const WEAK_SECRETS = new Set(['dev-secret-change-me', 're-app-local-secret-change-me', 'change-me', 'secret', '']);

export function requireStrongSecret() {
  const s = process.env.JWT_SECRET || '';
  if (WEAK_SECRETS.has(s) || s.length < 32) {
    console.error(
      '❌ JWT_SECRET ကို အားကောင်းသော random value (အနည်းဆုံး 32 လုံး) သတ်မှတ်ရန် လိုအပ်သည် —\n' +
      '   server/.env တွင် ဥပမာ:  JWT_SECRET=' + crypto.randomBytes(32).toString('hex') + '\n' +
      '   (Render dashboard → Environment → JWT_SECRET ကိုလည်း စစ်ပါ)'
    );
    process.exit(1);
  }
}

// SECRET ကို module-load ချိန်တွင် ဖတ်မထားဘဲ လိုအပ်မှသာ env မှ ဖတ်သည် —
// (ESM import hoisting ကြောင့် dotenv.config() မလုပ်ရသေးချိန် SECRET='' ဖြစ်နေသည့် order မှားမှု ရှောင်)
export function getSecret() {
  return process.env.JWT_SECRET || '';
}

export function signToken(user) {
  return jwt.sign(
    // jti — session row (user_sessions.token_jti) နှင့် ကိုက်ညီစေရန် token တစ်ခုစီတွင် ထူးခြားသော id
    // ("My Devices" — ဤ token က ဘယ် session လဲ ခွဲခြားနိုင်ရန် · logout မှာလည်း မှန်ကန်စွာ ဖျက်နိုင်ရန်)
    { id: user.id, username: user.username, role: user.role, full_name: user.full_name, jti: crypto.randomBytes(16).toString('hex') },
    getSecret(),
    { expiresIn: '7d' }
  );
}

// token ရယူခြင်း — httpOnly session cookie (re_session) မှ ဦးစွာ၊ မရလျှင်
// Authorization: Bearer မှ (script/API client/test များအတွက် ဆက်ထောက်ပံ့သည်)
export function getTokenFromReq(req) {
  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer ')) return header.slice(7);
  return parseCookies(req.headers.cookie || '')[SESSION_COOKIE] || null;
}

// requireAuth — token အတည်ပြုရုံသာမက DB မှ user ကို ပြန်စစ်သည် —
// (1) ပိတ်ထားသော (deactivated) အကောင့်က token သက်တမ်းကုန်သည်အထိ မသုံးနိုင်စေရန်
// (2) role/active ပြောင်းလဲမှုများကို ချက်ချင်း သက်ရောက်စေရန် (stale token ဖြင့် ခွင့်မပြုတော့)
export async function requireAuth(req, res, next) {
  const token = getTokenFromReq(req);
  if (!token) {
    // မမှန်ကန်သော session — cookie ကို ရှင်းပေးသည် (client ဘက်တွင် ပြန်လည်ဖွင့်ရန်)
    clearSessionCookie(res, req);
    return res.status(401).json({ error: 'Authentication required' });
  }
  let payload;
  try {
    payload = jwt.verify(token, getSecret());
  } catch {
    // သက်တမ်းကုန်/မမှန်သော session — cookie ကို ရှင်းပြီး login ပြန်ခိုင်းသည်
    clearSessionCookie(res, req);
    return res.status(401).json({ error: 'Session expired, please login again' });
  }
  try {
    const user = await q1('SELECT id, username, role, full_name, active FROM users WHERE id = $1', [payload.id]);
    if (!user || !user.active) {
      return res.status(401).json({ error: 'အကောင့် ပိတ်ထားပါသည် — စနစ်စီမံခန့်ခွဲသူကို ဆက်သွယ်ပါ' });
    }
    // DB မှ လတ်တလော role/name ကို သုံး — token ထဲက ဟောင်းနေသော role ကို မယုံတော့
    // jti — လက်ရှိ session (user_sessions) ကို ခွဲခြားရန် ("My Devices" / logout)
    req.user = { id: user.id, username: user.username, role: user.role, full_name: user.full_name, jti: payload.jti || '' };
    next();
  } catch (e) {
    return res.status(500).json({ error: 'Server error during authentication' });
  }
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Authentication required' });
    if (roles.includes(req.user.role)) return next();
    return res.status(403).json({ error: 'Permission denied' });
  };
}

// Public Marketplace — ပြင်ပ Agent/Company အကောင့် သာ ဝင်ခွင့်ရသော portal API များအတွက်
// (admin/manager/staff က /api/agent ကို မသုံးနိုင် — သူတို့သည် /app + permissions ကိုသာ သုံးသည်)
export function requireAgent(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Authentication required' });
  if (req.user.role === 'agent') return next();
  return res.status(403).json({ error: 'Agent အကောင့်ဖြင့်သာ ဝင်နိုင်ပါသည်' });
}
