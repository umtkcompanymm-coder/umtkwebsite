// ============================================================
//  📊 Index အသုံးပြုမှု — snapshot တည်ဆောက်ခြင်း နှင့် နှိုင်းယှဉ်ခြင်း (pure · DB မလို)
// ------------------------------------------------------------
//  `scripts/index-usage.mjs` က ယခု တိုင်းတာမှုကို **မှတ်တမ်း** (JSONL) အဖြစ် သိမ်းပြီး
//  ယခင် မှတ်တမ်းနှင့် နှိုင်းယှဉ်ရန် ဤ helper များကို သုံးသည် — ဒေတာ များလာချိန်
//  “index တွေ တကယ် သုံးလာ/မ သုံးလာ” ကို တစ်ကြိမ်ချင်း ကြည့်စရာ မလိုဘဲ သိနိုင်ရန်။
// ============================================================

/** pg_stat_user_indexes row များ → သိမ်းရန် ကျစ်လျစ်သော snapshot */
export function makeSnapshot(rows, { at = new Date().toISOString() } = {}) {
  return {
    at,
    indexes: (rows || []).map((r) => ({
      tbl: r.tbl,
      idx: r.idx,
      scans: Number(r.scans) || 0,
      rows: Number(r.rows) || 0,
      size_b: Number(r.size_b) || 0,
      prim: !!r.prim,
      uniq: !!r.uniq,
    })),
  };
}

/**
 * ယခင် snapshot → ယခု snapshot ကို နှိုင်းယှဉ်သည်။
 *  · `dScans` — ထို ကာလအတွင်း index အသုံးပြုခဲ့သည့် အကြိမ် (server restart ဖြင့် counter
 *    ပြန်စတာကို အနုတ်တန်ဖိုးဖြင့် သိ၍ `reset: true` ဟု မှတ်ပြီး null ထားသည်)
 *  · `dRows` — ဇယား row တိုးလာမှု
 *  · `growingUnused` — **row တိုးလာသော်လည်း scan 0** ဖြစ်နေသည့် index (ဖျက်ရန် စဉ်းစားရန်)
 */
export function diffSnapshots(prev, cur, { minRowGrowth = 100 } = {}) {
  if (!prev || !Array.isArray(prev.indexes) || !cur) {
    return { baseline: true, indexes: [], growingUnused: [], added: [], removed: [] };
  }
  const keyOf = (r) => `${r.tbl}.${r.idx}`;
  const before = new Map(prev.indexes.map((r) => [keyOf(r), r]));
  const indexes = [];
  const growingUnused = [];
  const added = [];
  for (const now of cur.indexes || []) {
    const key = keyOf(now);
    const old = before.get(key);
    if (!old) {
      const entry = { ...now, key, added: true, dScans: null, dRows: null };
      indexes.push(entry);
      added.push(key);
      continue;
    }
    const rawScans = now.scans - old.scans;
    const reset = rawScans < 0;
    const entry = { ...now, key, added: false, dScans: reset ? null : rawScans, dRows: now.rows - old.rows, reset };
    indexes.push(entry);
    if (!reset && !now.prim && !now.uniq && entry.dScans === 0 && entry.dRows >= minRowGrowth) growingUnused.push(entry);
  }
  const seen = new Set(indexes.map((r) => r.key));
  const removed = prev.indexes.map(keyOf).filter((k) => !seen.has(k));
  return { baseline: false, at: cur.at, since: prev.at, indexes, growingUnused, added, removed };
}

/** JSONL မှတ်တမ်း စာသား → snapshot များ (မမှန်သော လိုင်း ကျော်) */
export function parseHistory(text) {
  return String(text || '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => { try { return JSON.parse(line); } catch { return null; } })
    .filter((s) => s && Array.isArray(s.indexes));
}

/** 🚨 [dup] index များကို သတိပေးချက် ပုံစံသို့ — id · ဖုံးထားသူ · အရွယ် */
export function dupsOf(rows) {
  return (rows || [])
    .filter((r) => r && r.dup)
    .map((r) => ({ key: `${r.tbl}.${r.idx}`, covered_by: r.dup, size: r.size || '', rows: Number(r.rows) || 0 }));
}

/**
 * 🚨 သတိပေးချက် စာသား — email/Telegram/log အားလုံးတွင် တူညီစွာ သုံးရန် (pure)။
 * [dup] သည် “အခြား index တစ်ခုက ဖုံးထားသဖြင့် မလိုအပ်” ဟု ဆိုလိုသည် — ဖျက်ရန် ပထမဆုံး ကိုယ်လောင်း။
 */
export function alertText({ dups = [], growingUnused = [], at = new Date().toISOString(), historyFile = '' } = {}) {
  const lines = [
    '📊 UMTK index စစ်ဆေးမှု — သတိပြုရန် တွေ့သည်',
    `အချိန် — ${at}`,
    '',
  ];
  if (dups.length) {
    lines.push(`🔁 [dup] ${dups.length} ခု (အခြား index က ဖုံးထားသည် — ဖျက်ရန် စဉ်းစားပါ):`);
    dups.forEach((d) => lines.push(`  · ${d.key}${d.covered_by ? ` → ${d.covered_by}` : ''}${d.size ? ` (${d.size})` : ''}`));
    lines.push('');
  }
  if (growingUnused.length) {
    lines.push(`⚠ row တိုးလာသော်လည်း scan 0 — ${growingUnused.length} ခု:`);
    growingUnused.forEach((r) => lines.push(`  · ${r.key} (row +${r.dRows})`));
    lines.push('');
  }
  lines.push('ဖျက်ခင် — docs/PROJECT-GUIDE.md §၅.၁၁ “index ဖျက်ခြင်း စည်းမျဉ်း”');
  if (historyFile) lines.push(`မှတ်တမ်း — ${historyFile}`);
  return lines.join(String.fromCharCode(10));
}

/**
 * 🔁 [dup] — ကော်လံများကို အခြား index တစ်ခု၏ ရှေ့ဆုံးကော်လံများ က ဖုံးထားသလား မှတ်သည် (row များကို တိုက်ရိုက် ပြင်သည်)။
 *  · `dup` — ဖုံးထားသည့် index အမည် (မရှိလျှင် null)
 *  · `unused` — scan 0 ဖြစ်ပြီး primary/unique မ ဟုတ်
 *  · `flag` — `dup` (ဦးစား) / `unused` / ''
 */
export function markDuplicates(rows) {
  const list = rows || [];
  // expression index (ဥပမာ `lower(email)`) တွင် indkey=0 ဖြစ်၍ ကော်လံစာရင်း တိုနေမည် — false positive မ ဖြစ်စေရ
  for (const r of list) r.has_expr = (r.cols || []).length < Number(r.nkey);
  const covers = (a, b) =>
    !a.has_expr && !b.has_expr &&
    b.cols.length >= a.cols.length &&
    a.cols.every((col, i) => b.cols[i] === col) &&
    (b.predicate === null || b.predicate === a.predicate) &&
    !(a.uniq && !b.uniq);
  for (const r of list) {
    r.dup = list.find(
      (o) => o !== r && o.tbl === r.tbl && covers(r, o) && !(o.uniq && !r.uniq && o.cols.length === r.cols.length)
    )?.idx || null;
    r.unused = Number(r.scans) === 0 && !r.prim && !r.uniq;
    r.flag = r.dup ? 'dup' : r.unused ? 'unused' : '';
  }
  return list;
}
