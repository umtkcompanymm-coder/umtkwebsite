// Shared branding helper — PDF ဖိုင်များ (Properties PDF / Report PDF) အတွက်
// company / logo / money-unit ဆက်တင်များကို query တစ်ခုတည်းဖြင့် ရယူသည်။
// (အရင်က key တစ်ခုစီ သီးခြား query ၈-၉ ခု ဆင့်ပြေးခဲ့ရာ — Render တွင်
//  DB round-trip တစ်ခုစီ 50–150ms ဖြစ်၍ PDF export နှေးနေခြင်းကို ဖြေရှင်းသည်)
import { query } from '../db.js';

const BRANDING_KEYS = [
  'company_name', 'tagline', 'logo', 'logo_bg', 'logo_shape', 'logo_size', 'logo_padding', 'money_unit',
];

export async function getBranding() {
  const rows = await query(
    `SELECT key, value FROM settings WHERE key = ANY($1::text[])`,
    [BRANDING_KEYS]
  );
  const m = {};
  for (const r of rows.rows) m[r.key] = r.value;
  return {
    companyName: m.company_name || '',
    tagline: m.tagline || '',
    logoUrl: m.logo || '',
    logoBg: m.logo_bg || '',
    logoShape: m.logo_shape || 'rounded',
    logoSize: m.logo_size || '40',
    logoPadding: m.logo_padding || '4',
    moneyUnit: m.money_unit || 'lakh',
  };
}
