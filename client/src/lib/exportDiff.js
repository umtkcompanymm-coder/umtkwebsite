// ============================================================
//  🎨 QGIS export — layer အရောင် သတ်မှတ်ချက် နှိုင်းယှဉ်ခြင်း (pure · UI/မြေပုံ မလို)
// ------------------------------------------------------------
//  export တစ်ခု တင်မည့်အခါ လက်ရှိ (ယခင် တင်ထားသည့် export) layer များ၏
//  အရောင်/ပုံစံ နှင့် တစ်ခုချင်း နှိုင်းယှဉ်၍ ပြောင်းလဲမှုကို ပြရန် ဒေတာ ထုတ်ပေးသည်။
//  (2026-11-12 တောင်းဆိုချက် — "export တစ်ခုနဲ့ တစ်ခု နှိုင်းယှဉ်ပြပေးတဲ့ စစ်ဆေးချက်")
// ============================================================

/** နှိုင်းယှဉ်မည့် အရောင် သတ်မှတ်ချက် field များ (UI အမည် ပါ) */
export const COLOR_FIELDS = [
  { key: 'fill', label: 'အဖြည့် အရောင်', kind: 'color' },
  { key: 'fillOpacity', label: 'အဖြည့် ဖျော့မှု', kind: 'number' },
  { key: 'fillStyle', label: 'အဖြည့် ပုံစံ', kind: 'text' },
  { key: 'stroke', label: 'ဘောင် အရောင်', kind: 'color' },
  { key: 'weight', label: 'ဘောင် အထူ', kind: 'number' },
  { key: 'labelColor', label: 'စာသား အရောင်', kind: 'color' },
];

/** တန်ဖိုး နှိုင်းယှဉ်ရန် ပုံစံ တူညီအောင် (အရောင် စာလုံး အသေး · ဂဏန်း ၂ ဆက်) */
export function normValue(v, kind) {
  if (kind === 'number') {
    const n = Number(v);
    return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
  }
  if (kind === 'color') return String(v ?? '').trim().toLowerCase();
  return String(v ?? '');
}

/** layer တစ်ခု၏ အရောင် သတိမှတ်ချက် ကွာခြားချက် (ဗလာ = တူသည်) */
export function compareLayerStyles(prevStyle, nextStyle, fields = COLOR_FIELDS) {
  const changes = [];
  for (const f of fields) {
    const a = normValue(prevStyle?.[f.key], f.kind);
    const b = normValue(nextStyle?.[f.key], f.kind);
    if (a !== b) changes.push({ key: f.key, label: f.label, kind: f.kind, from: a, to: b });
  }
  return changes;
}

/**
 * export နှစ်ခု နှိုင်းယှဉ်ချက် — layer id အလိုက် တွဲ၍ အရောင် သတိမှတ်ချက် နှိုင်းယှဉ်သည်။
 * @param {Array<object>} prevSets လက်ရှိ တင်ထားသည့် layer များ (/api/plots)
 * @param {Array<object>} nextSets အကြိုပြ ရလာသည့် layer များ (သွင်းမည့် export)
 * @param {(s:object)=>object} styleOf layer → ပုံစံ တူညီသည့် object (UI ၏ styleOfSet)
 * @returns {{ rows:Array, counts:{same:number, changed:number, added:number, removed:number, changedFields:number} }}
 */
export function compareExports(prevSets, nextSets, styleOf = (s) => s?.style || {}) {
  const prevMap = new Map((prevSets || []).map((s) => [s.id, s]));
  const nextIds = new Set((nextSets || []).map((s) => s.id));
  const rows = [];
  const counts = { same: 0, changed: 0, added: 0, removed: 0, changedFields: 0 };

  for (const n of nextSets || []) {
    const p = prevMap.get(n.id);
    if (!p) {
      counts.added += 1;
      rows.push({ id: n.id, label: n.label || n.id, status: 'added', changes: [] });
      continue;
    }
    const changes = compareLayerStyles(styleOf(p), styleOf(n));
    if (!changes.length) {
      counts.same += 1;
      rows.push({ id: n.id, label: n.label || n.id, status: 'same', changes: [] });
      continue;
    }
    counts.changed += 1;
    counts.changedFields += changes.length;
    rows.push({ id: n.id, label: n.label || n.id, status: 'changed', changes });
  }

  // ယခင် ရှိခဲ့သော်လည်း export အသစ်တွင် မ ပါတော့သည့် layer များ
  for (const p of prevSets || []) {
    if (nextIds.has(p.id)) continue;
    counts.removed += 1;
    rows.push({ id: p.id, label: p.label || p.id, status: 'removed', changes: [] });
  }

  return { rows, counts };
}
