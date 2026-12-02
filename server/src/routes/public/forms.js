// 🧩 public — FORMS — wanted · testimonial · inquiry · alerts
// ⚠️ route order ကို မ ပြောင်းရ (sub-path နှင့် `:id` တိုက်မိမှု)
import { Router } from 'express';
import { q1 } from '../../db.js';
import { optionalUser } from '../../middleware/auth.js';
import { sendInquiryEmail, sendInquiryTelegram } from '../../lib/mail.js';
import { createAlert, unsubscribeAlert } from '../../lib/propertyAlerts.js';
import { getMonetizationConfig, isEffectivelyPaid } from '../../lib/monetization.js';
import { inquirySchema, wantedSchema, alertSchema, testimonialSchema, parseOr400 } from '../../../../shared/schemas.js';
import { alertLimit, consumeUnsubCsrfToken, inquiryLimit, issueUnsubCsrfToken, testimonialLimit, unsubscribePageHtml, wantedLimit } from './shared.js';
const router = Router();
router.post('/wanted', wantedLimit, async (req, res) => {
  const parsed = parseOr400(wantedSchema, req.body);
  if (parsed.error) return res.status(400).json({ error: parsed.error });
  const b = parsed.value;
  const row = await q1(
    // 🔐 H-1 — `RETURNING *` မသုံး (ကော်လံ အသစ် ထည့်လျှင် default အားဖြင့် ပြင်ပ မယိုစေရ)
    `INSERT INTO wanted_listings (name, phone, email, property_type, purpose, region, township,
       budget_min, budget_max, currency, notes)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
     RETURNING id, client_id, name, phone, email, property_type, purpose, region, township,
       budget_min, budget_max, currency, notes, status, created_at`,
    [b.name, b.phone, b.email, b.property_type, b.purpose, b.region, b.township,
     b.budget_min ?? null, b.budget_max ?? null, b.currency, b.notes]
  );

  // CRM — တင်သူကို Client အဖြစ် အလိုအလျောက် မှတ်တမ်းတင်ခြင်း (lead_source = website · type က purpose အတိုင်း)
  try {
    let clientId = null;
    const phone = (b.phone || '').trim();
    const email = (b.email || '').trim();
    if (phone || email) {
      const existing = await q1(
        `SELECT id FROM clients WHERE (phone <> '' AND phone = $1) OR (email <> '' AND email = $2) LIMIT 1`,
        [phone, email]
      );
      if (existing) {
        clientId = existing.id;
      } else {
        const type = b.purpose === 'rent' ? 'renter' : b.purpose === 'both' ? 'both' : 'buyer';
        const created = await q1(
          `INSERT INTO clients (name, phone, email, type, status, lead_source, notes, created_by)
           VALUES ($1,$2,$3,$4,'new','website',$5,NULL) RETURNING id`,
          [b.name, phone, email, type,
           `Website မှ ဝယ်လိုသည့်စာရင်း — ${b.property_type || ''} ${b.notes || ''}`.trim().slice(0, 500)]
        );
        clientId = created.id;
      }
      await q1('UPDATE wanted_listings SET client_id = $1 WHERE id = $2', [clientId, row.id]);
      row.client_id = clientId;
    }
  } catch (e) {
    // Client ချိတ်ဆက်မှု မအောင်လျှင် တင်ထားသော စာရင်း မပျက်စေရ — log သာ ထားသည်
    console.error('wanted->client link failed:', e.message);
  }

  res.status(201).json({ ok: true, wanted: row, message: 'ဝယ်လိုသည့် စာရင်း တင်ပြီးပါပြီ — အကျိုးဆောင် အဖွဲ့က မကြာမီ ဆက်သွယ်ပါမည်' });
});


router.post('/testimonials', testimonialLimit, async (req, res) => {
  const b = req.body || {};
  // Honeypot — bot များက ဝှက်ထားသော field ကို ဖြည့်တတ်သည် → အောင်မြင်သယောင် ပြန်ပြ၍ မသိမ်းပါ
  if (b.hp || b.website) return res.status(201).json({ ok: true });
  const parsed = parseOr400(testimonialSchema, b);
  if (parsed.error) return res.status(400).json({ error: parsed.error });
  const { name, role, content, rating } = parsed.value;
  const row = await q1(
    `INSERT INTO testimonials (name, role, content, rating, approved, sort_order, created_by)
     VALUES ($1,$2,$3,$4,false,0,NULL) RETURNING id`,
    [name.slice(0, 120), role.slice(0, 120), content.slice(0, 2000), rating]
  );
  res.status(201).json({ ok: true, id: row.id, message: 'ချီးကျူးစာ ပေးပို့ပြီးပါပြီ — အတည်ပြုပြီးမှ ပြသပါမည်' });
});


// ---------------- INQUIRY ----------------
router.post('/inquiries', inquiryLimit, optionalUser, async (req, res) => {
  const parsed = parseOr400(inquirySchema, req.body);
  if (parsed.error) return res.status(400).json({ error: parsed.error });
  const b = parsed.value;
  // 📨 မေးမြန်းချက်ကို ဘယ်သူ စီမံမလဲ (routed_to) — portal agent ၏ စာရင်းပေါ်က မေးမြန်းချက်သည်
  // direct contact (paid) ရရှိသော agent ၏ inbox ထဲသာ တိုက်ရိုက် ဝင်သည် —
  // Free agent (Company မှတဆင့်သာ) စာရင်းမှ မေးမြန်းချက်ကို admin (company) က စီမံသည်။
  // ပိုင်ရှင် မသတ်မှတ်နိုင် / မတွေ့လျှင် → 'company' ဖြင့်သာ ထား (မေးမြန်းချက် မပျက်စေရ)
  let routedTo = 'company';
  if (b.property_id) {
    try {
      const cfg = await getMonetizationConfig();
      const owner = await q1(
        `SELECT u.plan_tier, u.plan_until, u.plan_id, u.direct_contact, u.featured_limit, u.plan_price_monthly FROM users u
         JOIN properties p ON p.owner_user_id = u.id
         WHERE p.id = $1 AND u.role = 'agent' AND u.active = true`,
        [b.property_id]
      );
      if (owner && await isEffectivelyPaid(owner, cfg)) routedTo = 'agent';
    } catch (e) {
      console.error('inquiry routing failed:', e.message);
    }
  }
  // Track C1 — အကောင့်ဝင်ထားသော customer ဆိုလျှင် user_id ချိတ် (/account မှ inquiry history ပြန်ကြည့်နိုင်)
  const row = await q1(
    // 🔐 H-1 — `RETURNING *` မသုံး · `routed_to`/`client_id` ကို အောက်တွင် အသုံးပြုသဖြင့် ပါဝင်ရမည်
    `INSERT INTO inquiries (property_id, name, phone, email, message, user_id, routed_to)
     VALUES ($1,$2,$3,$4,$5,$6,$7)
     RETURNING id, property_id, client_id, name, phone, email, message, status, routed_to, created_at`,
    [b.property_id ?? null, b.name, b.phone, b.email, b.message, req.user?.id ?? null, routedTo]
  );

  // CRM — မေးမြန်းလာသူကို Client အဖြစ် အလိုအလျောက် မှတ်တမ်းတင်ခြင်း (lead_source = website)
  // ဖုန်း/အီးမေးလ် တူညီသူ ရှိပြီးသားဆိုလျှင် ထို Client ဆီသို့ ချိတ်ဆက်ပေးသည် (ပွားမလာအောင်)
  try {
    let clientId = null;
    const phone = (b.phone || '').trim();
    const email = (b.email || '').trim();
    if (phone || email) {
      const existing = await q1(
        `SELECT id FROM clients WHERE (phone <> '' AND phone = $1) OR (email <> '' AND email = $2) LIMIT 1`,
        [phone, email]
      );
      if (existing) {
        clientId = existing.id;
      } else {
        const created = await q1(
          `INSERT INTO clients (name, phone, email, type, status, lead_source, notes, created_by)
           VALUES ($1,$2,$3,'buyer','new','website',$4,NULL) RETURNING id`,
          [b.name, phone, email,
           `Website မှ မေးမြန်းချက် — ${b.message || ''}`.slice(0, 500)]
        );
        clientId = created.id;
      }
      await q1('UPDATE inquiries SET client_id = $1 WHERE id = $2', [clientId, row.id]);
      row.client_id = clientId;
    }
  } catch (e) {
    // Client ချိတ်ဆက်မှု မအောင်လျှင် မေးမြန်းချက် မပျက်စေရ — log သာ ထားသည်
    console.error('inquiry->client link failed:', e.message);
  }

  res.status(201).json({ ok: true, inquiry: row });

  // SMTP ဖွင့်ထားလျှင် — မေးမြန်းချက်အသစ် ဝင်ကြောင်း စီမံခန့်ခွဲသူထံ email (fire-and-forget — မေးမြန်းချက်သိမ်းခြင်းကို မထိခိုက်စေရ)
  try {
    let prop = null;
    if (row.property_id) {
      const p = await q1('SELECT title, code FROM properties WHERE id = $1', [row.property_id]);
      if (p) prop = p;
    }
    sendInquiryEmail(row, prop).catch((e) => console.error('inquiry email failed:', e.message));
    // Telegram Bot ဖွင့်ထားလျှင် — ပိုင်ရှင် ဖုန်းထဲသို့ပါ တိုက်ရိုက် အကြောင်းကြားသည်
    sendInquiryTelegram(row, prop).catch((e) => console.error('inquiry telegram failed:', e.message));
  } catch (e) {
    console.error('inquiry email setup failed:', e.message);
  }
});


router.post('/alerts', alertLimit, async (req, res) => {
  const parsed = parseOr400(alertSchema, req.body);
  if (parsed.error) return res.status(400).json({ error: parsed.error });
  const b = parsed.value;
  const row = await createAlert({
    email: b.email, phone: b.phone,
    township: b.township, region: b.region, purpose: b.purpose, type: b.type,
    maxPriceLakh: b.max_price_lakh,
  });
  res.status(201).json({ ok: true, id: row.id, message: 'စာရင်းသွင်းပြီးပါပြီ — ကိုက်ညီသော စာရင်းအသစ် ပေါ်တိုင်း အကြောင်းကြားပါမည်' });
});


// step 1 — GET: ဘာမှ မပြောင်းလဲစေဘဲ confirmation page ပြသည် (link တွင် token ပါသဖြင့် scanner-safe)
router.get('/alerts/unsubscribe', async (req, res) => {
  const token = String(req.query.token || '').trim();
  if (!token) return res.status(400).json({ error: 'token မရှိပါ' });
  const row = await q1(`SELECT id FROM property_alerts WHERE token = $1 AND active = true`, [token]);
  const csrf = issueUnsubCsrfToken();
  const html = row
    ? unsubscribePageHtml({ token, csrf })
    : unsubscribePageHtml({ error: 'ဒီ link ကို ရှာမတွ့ပါ (သို့မဟုတ် အသုံးပြုပြီးသွားပါပြီ)' });
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.status(row ? 200 : 404).send(html);
});


// step 2 — POST: တကယ့် ပြောင်းလဲမှု — one-time CSRF + token မှန်မှသာ (express.urlencoded လိုအပ်သည်)
router.post('/alerts/unsubscribe', async (req, res) => {
  const token = String(req.body?.token || '').trim();
  if (!token) return res.status(400).json({ error: 'token မရှိပါ' });
  if (!consumeUnsubCsrfToken(req.body?.xcsrf)) {
    return res.status(403).json({ error: 'စာမျက်နှာ သက်တမ်းကုန်နေပါသည် — email ထဲမှ link ကို ပြန်ဖွင့်ပါ' });
  }
  await unsubscribeAlert(token);
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.send(unsubscribePageHtml({ done: true }));
});

export default router;
