// ============================================================
// Shared Zod schemas — public submission forms (Track B1)
//   Canonical validation used by BOTH the server routes and the
//   client forms so rules never drift. Server = enforcement;
//   client = same rules for instant feedback.
//
// NOTE: keep messages in Burmese — these surface directly as
// field errors / 400 { error } responses.
// ============================================================
import { z } from 'zod';

// Required text — missing/''/null ဖြစ်ရင်တောင် min(1) message (Burmese) ပြန်ရန်
const reqStr = (max, msg) =>
  z.preprocess(
    (v) => (v == null ? '' : v),
    z.string({ error: msg }).trim().min(1, msg).max(max, msg)
  );

// ''/null/undefined → undefined (optional text fields)
const maybeStr = (max, msg) =>
  z
    .string({ error: msg })
    .trim()
    .max(max, msg)
    .optional()
    .or(z.literal(''))
    .transform((v) => (v == null || v === '' ? '' : v));

// Optional numeric field that may arrive as '' / null / string
const maybeNum = z.preprocess(
  (v) => (v === '' || v === null || v === undefined ? null : Number(v)),
  z.number({ error: 'တန်ဖိုး မမှန်ပါ' }).finite().nonnegative().nullish()
);

// ---- Contact / property inquiry ---------------------------------
export const inquirySchema = z
  .object({
    property_id: z.preprocess(
      (v) => (v === '' || v === null || v === undefined ? null : Number(v)),
      z.number({ error: 'အိမ်ခြံမြေ ရွေးချယ်မှု မမှန်ပါ' }).int().positive().nullish()
    ),
    name: reqStr(120, 'အမည် ထည့်ရပါမည်'),
    phone: maybeStr(40, 'ဖုန်းနံပါတ် ရှည်လွန်းပါသည်'),
    email: maybeStr(160, 'အီးမေးလ် ရှည်လွန်းပါသည်').pipe(
      z
        .string()
        .refine((v) => v === '' || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v), {
          message: 'အီးမေးလ် ပုံစံ မမှန်ပါ',
        })
    ),
    message: maybeStr(3000, 'မက်ဆေ့ချ် ရှည်လွန်းပါသည်'),
  })
  .refine((d) => d.phone !== '' || d.email !== '', {
    message: 'ဖုန်းနံပါတ် သို့မဟုတ် အီးမေးလ် ထည့်ရပါမည်',
    path: ['phone'],
  });

// ---- Live Chat (Website — ဝန်ထမ်းနှင့် တိုက်ရိုက် စကားပြော) --------
// ဖောက်သည် စကားပြောခန်း စတင်ရန် — နာမည် + ဖုန်း လိုအပ် (ဝန်ထမ်း ပြန်ဆက်သွယ်နိုင်ရန်)
export const chatStartSchema = z.object({
  name: reqStr(120, 'အမည် ထည့်ရပါမည်'),
  phone: reqStr(40, 'ဖုန်းနံပါတ် ထည့်ရပါမည်'),
  message: maybeStr(2000, 'မက်ဆေ့ချ် ရှည်လွန်းပါသည်'),
});

// စကားပြောခန်း အတွင်း စာတစ်စောင်
export const chatMessageSchema = z.object({
  body: reqStr(2000, 'မက်ဆေ့ချ် ထည့်ရပါမည်'),
});

// ---- Wanted (ဝယ်လိုသူ စာရင်း) ------------------------------------
export const wantedSchema = z
  .object({
    name: reqStr(120, 'အမည် ထည့်ရပါမည်'),
    phone: maybeStr(40, 'ဖုန်းနံပါတ် ရှည်လွန်းပါသည်'),
    email: maybeStr(160, 'အီးမေးလ် ရှည်လွန်းပါသည်').pipe(
      z
        .string()
        .refine((v) => v === '' || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v), {
          message: 'အီးမေးလ် ပုံစံ မမှန်ပါ',
        })
    ),
    property_type: maybeStr(120, 'အမျိုးအစား ရှည်လွန်းပါသည်'),
    // မရှိ / မမှန် နှစ်မျိုးလုံး → sale (ယခင် handler ရဲ့ fallback အတိုင်း)
    purpose: z.enum(['sale', 'rent', 'both']).catch('sale'),
    region: maybeStr(120, 'တိုင်း/ဒေသ ရှည်လွန်းပါသည်'),
    township: maybeStr(120, 'မြို့နယ် ရှည်လွန်းပါသည်'),
    budget_min: maybeNum,
    budget_max: maybeNum,
    currency: z
      .string({ error: 'ငွေကြေး မမှန်ပါ' })
      .trim()
      .max(5, 'ငွေကြေး မမှန်ပါ')
      .optional()
      .transform((v) => (v ? v.toUpperCase() : 'MMK')),
    notes: maybeStr(3000, 'မှတ်ချက် ရှည်လွန်းပါသည်'),
  })
  .refine((d) => d.phone !== '' || d.email !== '', {
    message: 'ဖုန်းနံပါတ် သို့မဟုတ် အီးမေးလ် ထည့်ရပါမည်',
    path: ['phone'],
  });

// ---- Property alert subscription ---------------------------------
export const alertSchema = z
  .object({
    email: maybeStr(160, 'အီးမေးလ် ရှည်လွန်းပါသည်').pipe(
      z
        .string()
        .refine((v) => v === '' || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v), {
          message: 'အီးမေးလ် ပုံစံ မမှန်ပါ',
        })
    ),
    phone: maybeStr(40, 'ဖုန်းနံပါတ် ရှည်လွန်းပါသည်'),
    township: maybeStr(120, 'မြို့နယ် ရှည်လွန်းပါသည်'),
    region: maybeStr(120, 'တိုင်း/ဒေသ ရှည်လွန်းပါသည်'),
    purpose: maybeStr(30, 'ရည်ရွယ်ချက် မမှန်ပါ'),
    type: maybeStr(80, 'အမျိုးအစား ရှည်လွန်းပါသည်'),
    max_price_lakh: maybeNum,
  })
  .refine((d) => d.phone !== '' || d.email !== '', {
    message: 'အီးမေးလ် သို့မဟုတ် ဖုန်းနံပါတ် ထည့်ရပါမည်',
    path: ['email'],
  });

// ---- Testimonial (ချီးကျူးစာ) ------------------------------------
export const testimonialSchema = z.object({
  name: reqStr(120, 'အမည် ထည့်ပါ'),
  role: maybeStr(120, 'ရာထူး/နေရာ ရှည်လွန်းပါသည်'),
  content: reqStr(2000, 'ချီးကျူးစာ ထည့်ပါ'),
  rating: z.coerce
    .number({ error: 'အဆင့် သတ်မှတ်ချက် မမှန်ပါ' })
    .int()
    .min(1)
    .max(5)
    .default(5),
});

// ---- Listing report (🚩 scam/spam သတင်းပို့) ------------------------
export const reportSchema = z.object({
  reason: reqStr(100, 'အကြောင်းရင်း ရွေးပါ'),
  details: maybeStr(2000, 'အသေးစိတ် ရှည်လွန်းပါသည်'),
  name: maybeStr(100, 'အမည် ရှည်လွန်းပါသည်'),
  phone: maybeStr(50, 'ဖုန်းနံပါတ် ရှည်လွန်းပါသည်'),
});

// ---- helpers ------------------------------------------------------
// Returns { value } on success or { error: firstMessage } for 400 responses.
export function parseOr400(schema, body) {
  const result = schema.safeParse(body || {});
  if (result.success) return { value: result.data };
  const first = result.error.issues[0];
  return { error: first && first.message ? first.message : 'ဒေတာ မမှန်ကန်ပါ' };
}
