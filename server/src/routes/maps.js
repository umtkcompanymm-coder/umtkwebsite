import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';

// ============================================================
//  Google Maps လင့် ဖြေရှင်းခြင်း — redirect ကို လိုက်၍ နောက်ဆုံး URL ပြန်ပေးသည်
//  ဘာကြောင့်လဲ: maps.app.goo.gl / goo.gl ကဲ့သို့ အတိုလင့်များတွင် ကိုဩဒိနိတ် မပါဘဲ
//  redirect သာ ပါသည် — ကိုဩဒိနိတ် ထုတ်ရန် နောက်ဆုံး URL သို့ လိုက်ရသည်။
//  (browser မှ cross-origin redirect ကို ဖတ်၍မရ — server မှ ဖြေရှင်းပေးရသည်)
//
//  လုံခြုံရေး (SSRF ကာကွယ်):
//   · Google ဒိုမိန်းများသာ ခွင့်ပြုသည် (goo.gl / g.co / google.com / googleapis.com)
//   · redirect တိုင်း ဒိုမိန်းပြန်စစ်သည် · ခွင့်မပြုသော ဒိုမိန်းသို့ သွားလျှင် ရပ်သည်
//   · body ကို ဘယ်တော့မှ ပြန်မပေး — နောက်ဆုံး URL သာ ပြန်သည်
// ============================================================

const router = Router();
router.use(requireAuth);

const MAX_HOPS = 10;
const TIMEOUT_MS = 10000;

// ခွင့်ပြုထားသော Google ဒိုမိန်း စစ်ဆေးချက် (subdomain အပါအဝင်)
function isAllowedHost(hostname) {
  const h = String(hostname || '').toLowerCase();
  return h === 'google.com' || h.endsWith('.google.com')
    || h === 'goo.gl' || h.endsWith('.goo.gl')
    || h === 'g.co' || h.endsWith('.g.co')
    || h === 'googleapis.com' || h.endsWith('.googleapis.com');
}

// GET /api/maps/resolve?url=<Google Maps လင့်> → { url: <နောက်ဆုံး URL> }
router.get('/resolve', async (req, res) => {
  const raw = String(req.query.url || '').trim();
  if (!raw) return res.status(400).json({ error: 'လင့် ထည့်ပါ' });

  let current;
  try { current = new URL(raw); } catch { return res.status(400).json({ error: 'မှားယွင်းသော လင့်' }); }
  if (!/^https?:$/.test(current.protocol) || !isAllowedHost(current.hostname)) {
    return res.status(400).json({ error: 'Google Maps လင့်သာ သုံးနိုင်သည်' });
  }

  try {
    for (let i = 0; i < MAX_HOPS; i++) {
      const resp = await fetch(current, {
        redirect: 'manual',
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; RealEstateApp/1.0)' },
      });
      const loc = resp.headers.get('location');
      if (!loc) return res.json({ url: current.toString() });

      let next;
      try { next = new URL(loc, current); } catch { return res.json({ url: current.toString() }); }
      if (!/^https?:$/.test(next.protocol) || !isAllowedHost(next.hostname)) {
        return res.status(400).json({ error: 'လင့် ပြန်လည်ညွှန်းမှု ခွင့်မပြုပါ' });
      }
      current = next;
    }
    return res.json({ url: current.toString() });
  } catch {
    return res.status(502).json({ error: 'လင့် ဖြေရှင်း၍ မရပါ — အင်တာနက် စစ်ပါ' });
  }
});

export default router;
