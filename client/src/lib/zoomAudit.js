// ============================================================
//  🔍 Zoom sweep — layer တစ်ခုချင်း **ဘယ် zoom မှာ ပေါ် · ဘယ် zoom မှာ ပျောက်** သည် ကို စစ်သည်
//
//  နောက်ခံ (ပြဿနာ 2026-09-29) — QGIS export သည် layer ၏ scale visibility ကို
//  `minResolution` အဖြစ် ပါလာသဖြင့် အကွက် (plot) layer သည် zoom **ချဲ့**လာစဉ်
//  ပျောက်ခဲ့သည် (ထုတ်လုပ်မှု: DagonSeikkan_0 → z ≤ 17 · NorthDagon_1 → z ≤ 0
//  ဖြစ်၍ z18 တွင် အကွက် ၃၈၆ ကွက် လုံးဝ ပျောက်)။
//
//  ဤ helper က zoom (မူလ 3 → 20) ကို တစ်လှမ်းချင်း လျှောက်၍ —
//    · layer တစ်ခုချင်း ပေါ်/ပျောက် ဇယား (matrix)
//    · ဘယ် zoom မှာ ပျောက်သည် · ဘယ် zoom မှာ ပြန်ပေါ်သည်
//    · 🚫 အကွက် layer သည် **ချဲ့လာစဉ်** ပြန်မပျောက်ရ — ချိုးဖောက်မှု (violations)
//  ကို ထုတ်ပေးသည်။
//
//  အသုံး — CLI `npm run plots:zoom-audit` · test `src/lib/zoomAudit.test.js`
//  (DOM/leaflet မပါ · pure — visibleAt ကို အစားထိုးပေး၍ စည်းမျဉ်း အဟောင်းကိုပါ စမ်းနိုင်သည်)
//
//  ⚠️ စစ်သည့် အခြေအနေသည် **မြေပုံပေါ် တကယ် ပေါ်သလား** ဖြစ်ရမည် — `layerVisibleAtZoom`
//  တစ်ခုတည်း မဟုတ်ဘဲ `visibleSets` ၏ 🏠 Ward ဦးစားပေး (ရပ်ကွက် မြင်ရစဉ် အကွက် မပေါ်)
//  ကိုပါ ထည့်တွက်သည်။ မဟုတ်လျှင် ချုံ့ထားစဉ်တွင် အကွက် ပေါ်နေသည့်ဟန် မှား၍ ပြမည်။
// ============================================================
import { layerVisibleAtZoom, parsePlotsIndex } from './plots.js';

export const AUDIT_FROM = 3;
export const AUDIT_TO = 20;

/** ဆက်တိုက် မြင်ရသည့် zoom အပိုင်းအခြားများ — [{ from, to }] */
export function visibleRanges(zooms, visible) {
  const out = [];
  let start = null;
  for (let i = 0; i < zooms.length; i++) {
    if (visible[i] && start === null) start = zooms[i];
    const last = i === zooms.length - 1;
    if (start !== null && (!visible[i] || last)) {
      out.push({ from: start, to: visible[i] ? zooms[i] : zooms[i - 1] });
      start = null;
    }
  }
  return out;
}

/**
 * zoom အားလုံးကို လျှောက်၍ layer တစ်ခုချင်း၏ ပေါ်/ပျောက် အခြေအနေ + သတိပေးချက် ထုတ်သည်။
 * @param {Array} sets index.json ၏ sets (သို့) parse လုပ်ပြီးသား sets
 * @param {{from?:number,to?:number,visibleAt?:(set:object,zoom:number)=>boolean}} [opts]
 *   visibleAt — မူလ `layerVisibleAtZoom` (layers အလိုက်) · စမ်းသပ်ရန် အစားထိုးနိုင် (စည်းမျဉ်း အဟောင်း စစ်ရန်)
 * @returns {{from:number,to:number,zooms:number[],rows:Array,violations:Array,warnings:Array}}
 */
export function auditZoomRanges(sets, { from = AUDIT_FROM, to = AUDIT_TO, visibleAt = layerVisibleAtZoom } = {}) {
  const list = parsePlotsIndex({ sets }).sets;
  const zooms = [];
  for (let z = from; z <= to; z++) zooms.push(z);

  // zoom တစ်ခုချင်းအတွက် **တကယ် မြင်ရသည့် layer များ** — visibleSets နှင့် တစ်ထပ်တည်း
  // (zoom အပိုင်းအခြား + 🏠 Ward ဦးစားပေး — ရပ်ကွက်/နယ်နိမိတ် မြင်ရလျှင် အကွက် ဖျောက်)
  const shownIdsAt = new Map();
  for (const z of zooms) {
    const pass = list.filter((s) => Boolean(visibleAt(s, z)));
    const wardOn = pass.some((s) => s.kind === 'area');
    const shown = wardOn ? pass.filter((s) => s.kind !== 'plot') : pass;
    shownIdsAt.set(z, new Set(shown.map((s) => s.id)));
  }

  const rows = list.map((s) => {
    const visible = zooms.map((z) => shownIdsAt.get(z).has(s.id));
    const appearsAt = zooms.filter((z, i) => visible[i] && (i === 0 || !visible[i - 1]));
    const disappearsAt = zooms.filter((z, i) => i > 0 && visible[i - 1] && !visible[i]);
    return {
      id: s.id,
      kind: s.kind,
      label: s.label,
      count: s.count,
      minZoom: s.minZoom,
      maxZoom: s.maxZoom,
      visible,
      ranges: visibleRanges(zooms, visible),
      appearsAt,
      disappearsAt,
      everVisible: visible.some(Boolean),
      firstVisible: appearsAt[0] ?? null,
      lastVisible: [...zooms].reverse().find((z, i) => visible[zooms.length - 1 - i]) ?? null,
    };
  });

  const violations = [];
  const warnings = [];
  for (const r of rows) {
    if (r.kind === 'plot') {
      // 🚫 အကွက် — zoom ချဲ့လာစဉ် ပြန်ပျောက်ခြင်း = အမှား (အကွက် ဖတ်ရန် ချဲ့တတ်သည်)
      for (const z of r.disappearsAt) {
        violations.push({
          id: r.id, kind: r.kind, zoom: z, reason: 'hidden_on_zoom_in',
          message: `z${z} မှစ၍ အကွက် ပျောက်သည် (zoom ချဲ့လာစဉ် — မပျောက်ရ)`,
        });
      }
      if (!r.everVisible) {
        warnings.push({ id: r.id, kind: r.kind, reason: 'never_visible', message: `zoom ${from}–${to} အတွင်း လုံးဝ မပေါ်ပါ` });
      }
      // ဒေတာ သတိပေးချက် — အကွက် တွင် maxZoom ကျန်နေလျှင် (ကုဒ်က မလိုက်နာတော့သဖြင့် အကျိုး မရှိ)
      if (r.maxZoom != null) {
        warnings.push({
          id: r.id, kind: r.kind, reason: 'stale_max_zoom',
          message: `maxZoom ${r.maxZoom} သတ်မှတ်ထားဆဲ — အကွက် အတွက် လိုက်နာတော့မည် မဟုတ်ပါ (ဒေတာ ရှင်းလို့ ရ)`,
        });
      }
    } else if (r.disappearsAt.length) {
      warnings.push({
        id: r.id, kind: r.kind, reason: 'area_range',
        message: `z${r.disappearsAt.join(' · z')} တွင် ဖျောက်သည် (ရပ်ကွက်/နယ်နိမိတ် — QGIS range အတိုင်း ပုံမှန်)`,
      });
    }
  }
  return { from, to, zooms, rows, violations, warnings };
}

/** @returns {string} လူဖတ်ရလွယ်သော ဇယား + အကျဉ်းချုပ် (CLI/test အတွက်) */
export function formatAudit(report, { color = true } = {}) {
  const { from, to, zooms, rows, violations, warnings } = report;
  const ON = color ? '●' : 'o';
  const OFF = color ? '·' : '.';
  const dim = (s) => (color ? `\x1b[2m${s}\x1b[0m` : s);
  const red = (s) => (color ? `\x1b[31m${s}\x1b[0m` : s);
  const yellow = (s) => (color ? `\x1b[33m${s}\x1b[0m` : s);
  const green = (s) => (color ? `\x1b[32m${s}\x1b[0m` : s);

  const out = [];
  out.push(`zoom ${from} → ${to}   ${zooms.map((z) => String(z).padStart(2)).join(' ')}`);
  out.push(dim('─'.repeat(28 + zooms.length * 3 + 24)));
  for (const r of rows) {
    const name = `${r.id}${r.kind === 'plot' ? '' : ' (area)'}`;
    const cells = r.visible.map((v) => (v ? ON : OFF).padStart(2)).join(' ');
    const range = r.ranges.length
      ? r.ranges.map((g) => (g.from === g.to ? `z${g.from}` : `z${g.from}–${g.to}`)).join(' · ')
      : 'မမြင်ရ';
    out.push(`${name.padEnd(24)} ${cells}  ${range}`);
  }
  out.push(dim('─'.repeat(28 + zooms.length * 3 + 24)));

  out.push('');
  if (violations.length) {
    out.push(red(`✖ အကွက် zoom ချဲ့လာစဉ် ပျောက်ခြင်း — ${violations.length} ခု`));
    for (const v of violations) out.push(red(`   ✖ ${v.id} — ${v.message}`));
  } else {
    out.push(green('✔ အကွက် layer အားလုံး — zoom ချဲ့လာစဉ် မပျောက်ပါ'));
  }
  if (warnings.length) {
    out.push(yellow(`⚠️ သတိပေးချက် — ${warnings.length} ခု`));
    for (const w of warnings) out.push(yellow(`   ⚠️ ${w.id} — ${w.message}`));
  }
  out.push('');
  out.push('မှတ်ချက် — ● = မြင်ရ · · = မမြင်ရ · (area) = ရပ်ကွက်/နယ်နိမိတ် (zoom ချဲ့လျှင် ဖျောက်ခြင်း ပုံမှန်)');
  return out.join('\n');
}
