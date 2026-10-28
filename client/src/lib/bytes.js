// ============================================================
//  📏 အရွယ်အစား / ကြာချိန် ဖော်ပြချက် (Server health ကတ်)
//
//  (dupRegistry: `fmtMB` ကို MediaUploader · QgisImportPanel တွင် မိတ္တူ ရှိသည် —
//   ဤဖိုင်သည် ယင်းတို့ကို မထိ၊ *အသစ်* နေရာအတွက် မျှဝေ helper သာ。
//   နောင် ထို ၂ ခုကို ဤဖိုင်သို့ ရွှေ့လျှင် dedup ပြီးမြောက်မည်။)
// ============================================================

const UNITS = ['B', 'KB', 'MB', 'GB', 'TB'];

/**
 * byte → လူဖတ်နိုင်သော စာသား ("1.4 GB")။
 * မမှန်သော တန်ဖိုး (null/NaN/အနုတ်) အတွက် "—" ပြ (UI မကျိုးစေရ)။
 */
export function fmtBytes(n, digits = 1) {
  const v = Number(n);
  if (!Number.isFinite(v) || v < 0) return '—';
  if (v < 1024) return `${Math.round(v)} B`;
  let x = v;
  let i = 0;
  while (x >= 1024 && i < UNITS.length - 1) {
    x /= 1024;
    i += 1;
  }
  return `${x.toFixed(digits)} ${UNITS[i]}`;
}

/**
 * စက္ကန့် → ကျစ်လျစ်သော ကြာချိန် ("12d 4h" · "3h 20m" · "45s")။
 * ဘာသာပြန် မလိုသော သင်္ကေတ ပုံစံ (d/h/m/s) — i18n key မလိုအပ်。
 */
export function fmtDuration(sec) {
  const v = Math.max(0, Math.floor(Number(sec) || 0));
  const d = Math.floor(v / 86400);
  const h = Math.floor((v % 86400) / 3600);
  const m = Math.floor((v % 3600) / 60);
  const s = v % 60;
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}
