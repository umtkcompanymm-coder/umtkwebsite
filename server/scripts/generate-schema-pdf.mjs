// ============================================================
//  Database Schema Guide — PDF generator
//  ဇယား ၁၈ ခု ဖွဲ့စည်းပုံ + ချိတ်ဆက်မှု လမ်းညွှန်
//  Run:  cd server && node scripts/generate-schema-pdf.mjs
//  Output: client/public/database-schema-guide.pdf
// ============================================================
import PDFDocument from 'pdfkit';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(__dirname, '../.env') });

const FONT = path.join(__dirname, 'assets/fonts/Pyidaungsu-2.5.3_Regular.ttf');
const OUT = process.env.DIAGRAM_ONLY
  ? path.join(__dirname, '../../client/public/_diagram-check.pdf')
  : path.join(__dirname, '../../client/public/database-schema-guide.pdf');

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const MARGIN = 40;
const CONTENT_W = PAGE_W - MARGIN * 2;

// ---- Optional: company name + logo from live DB (falls back gracefully) ----
let companyName = '';
let logoPath = null;
try {
  const pg = (await import('pg')).default;
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  const r = await c.query("SELECT key, value FROM settings WHERE key IN ('company_name','logo_url')");
  for (const row of r.rows) {
    if (row.key === 'company_name') companyName = row.value;
    if (row.key === 'logo_url') {
      const m = /^\/uploads\/brand\/([^/]+)$/.exec(row.value);
      if (m) {
        const p = path.join(__dirname, 'uploads', 'brand', m[1]);
        if (fs.existsSync(p)) logoPath = p;
      }
    }
  }
  await c.end();
} catch {
  /* DB မလိုပဲ PDF ထွက်နိုင်သည် */
}

// ---------------- Data ----------------
const tables = [
  ['1', 'settings', 'စနစ်ချိန်ညှိချက်များ (Company အမည်/Logo/Theme/Unit/ငွေကြေး)', 'key (PK), value'],
  ['2', 'user_groups', 'ခွင့်ပြုချက် အဖွဲ့များ', 'id, name, permissions[]'],
  ['3', 'users', 'ဝန်ထမ်းအကောင့်များ', 'username, password_hash, role, group_id, permissions[]'],
  ['4', 'activity_logs', 'User လုပ်ဆောင်ချက် မှတ်တမ်း (လုံခြုံရေး)', 'user_id, action, entity_type, details JSONB'],
  ['5', 'properties', 'အိမ်/ခြံ/မြေ စာရင်း (ပင်မဇယား)', 'code, title, type, status, price, polygon JSONB, township, ward_village'],
  ['6', 'property_media', 'အိမ်ခြံမြေ ပုံ/ဗီဒီယို/စာရွက်', 'property_id, kind, filename, is_cover'],
  ['7', 'property_history', 'စာရင်းပြောင်းလဲမှု မှတ်တမ်း (field-level)', 'property_id, field, old_value, new_value, changed_by'],
  ['8', 'clients', 'CRM — ဝယ်သူ/ရောင်းသူ/ငှားသူ', 'name, phone, type, status, budget_*, assigned_to'],
  ['9', 'client_notes', 'Client ဆက်သွယ်မှု မှတ်တမ်း (ဖုန်း/WhatsApp/email)', 'client_id, kind, note'],
  ['10', 'client_media', 'Client တွဲဖိုင်များ (ID/စာချုပ်/ဓာတ်ပုံ)', 'client_id, kind, filename'],
  ['11', 'follow_ups', 'Follow-up အလုပ်များ (သတိပေးချက်)', 'client_id, property_id, due_date, status, assigned_to'],
  ['12', 'transactions', 'အရောင်း/အငှား မှတ်တမ်း (တစ်အိမ်ကို အကြိမ်များစွာ)', 'property_id, client_id, kind, price, commission, deal_date'],
  ['13', 'transaction_media', 'ရောင်းဝယ်မှုတုန်းက စာချုပ်/ပုံ/ဗီဒီယို', 'transaction_id, kind, filename'],
  ['14', 'inquiries', 'Website မှ Customer မေးမြန်းချက်များ', 'property_id, client_id, name, phone, message, status'],
  ['15', 'backups', 'Backup ဖိုင်များ၏ မှတ်တမ်း', 'filename, size, note, created_by'],
  ['16', 'locations', 'မြို့နယ်/ရပ်ကွက် ကြိုထည့်ထားသော စာရင်း', 'region, township, ward (UNIQUE)'],
  ['17', 'announcements', 'Website ကြော်ငြာ/သတင်း (banner + news)', 'title, image, video, placement, sort_order'],
  ['18', 'sales_stats', 'လ/နှစ် + ဒေသအလိုက် ရောင်းအားစာရင်း (Line ဇယားအတွက်)', 'year, month, region, township, count, amount'],
];

const fks = [
  ['users', 'group_id', 'user_groups', 'SET NULL — group ဖျက်ရင် user မဖျက်'],
  ['activity_logs', 'user_id', 'users', 'SET NULL — မှတ်တမ်းမပျက်'],
  ['properties', 'created_by, updated_by', 'users', 'SET NULL'],
  ['property_media', 'property_id', 'properties', 'CASCADE — အိမ်ခြံမြေဖျက် → ပုံများပါ ဖျက်'],
  ['property_history', 'property_id', 'properties', 'CASCADE — မှတ်တမ်းပါ ဖျက်'],
  ['clients', 'assigned_to, created_by', 'users', 'SET NULL'],
  ['client_notes', 'client_id', 'clients', 'CASCADE'],
  ['client_media', 'client_id', 'clients', 'CASCADE'],
  ['follow_ups', 'client_id', 'clients', 'CASCADE'],
  ['follow_ups', 'property_id', 'properties', 'SET NULL'],
  ['transactions', 'property_id', 'properties', 'CASCADE — ရောင်းမှတ်တမ်းပါ ဖျက်'],
  ['transactions', 'client_id', 'clients', 'SET NULL'],
  ['transaction_media', 'transaction_id', 'transactions', 'CASCADE'],
  ['inquiries', 'property_id', 'properties', 'SET NULL'],
  ['inquiries', 'client_id', 'clients', 'SET NULL — CRM ချိတ်'],
  ['backups', 'created_by', 'users', 'SET NULL'],
  ['announcements', 'created_by', 'users', 'SET NULL'],
  ['sales_stats', 'created_by', 'users', 'SET NULL'],
];

// ---------------- Document ----------------
const doc = new PDFDocument({ size: 'A4', margin: MARGIN, bufferPages: true });
const chunks = [];
doc.on('data', (c) => chunks.push(c));
doc.on('end', () => {
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, Buffer.concat(chunks));
  console.log('PDF OK ->', OUT, `(${Buffer.concat(chunks).length} bytes)`);
});
doc.on('error', (e) => { console.error('PDF error:', e); process.exit(1); });
doc.registerFont('Pyidaungsu', FONT);
const F = 'Pyidaungsu';

let y = MARGIN;
// Footer ကို bottom margin အတွင်း ထားရန် content ကို PAGE_H - 90 အထိသာ —
// PDFKit ၏ LineWrapper သည် maxY (height - margins.bottom) အောက်ရှိ text ကို မြင်လျှင်
// continueOnNewPage() ဖြင့် မလိုအပ်ဘဲ စာမျက်နှာအသစ်ထပ်ဖန်တီးသောကြောင့်
const CONTENT_LIMIT = PAGE_H - 90;
const ensure = (h) => { if (y + h > CONTENT_LIMIT) { doc.addPage(); y = MARGIN + 6; } };

function sectionTitle(t) {
  ensure(34);
  doc.font(F).fontSize(13).fillColor('#14532d').text(t, MARGIN, y, { width: CONTENT_W });
  y += 4;
  doc.rect(MARGIN, y, 60, 2.5).fill('#14532d');
  y += 14;
}

function table(columns, rows, cellH = 24, fontSize = 8.5) {
  const padX = 5;
  const colX = [];
  let x = MARGIN;
  for (const c of columns) { colX.push(x); x += c.width; }
  const drawHeader = () => {
    doc.rect(MARGIN, y, CONTENT_W, cellH).fill('#14532d');
    doc.font(F).fontSize(fontSize).fillColor('#ffffff');
    columns.forEach((c, i) => doc.text(c.header, colX[i] + padX, y + 7, { width: c.width - padX * 2, align: c.align === 'right' ? 'right' : c.align === 'center' ? 'center' : 'left', lineBreak: false }));
    y += cellH;
  };
  drawHeader();
  rows.forEach((r, ri) => {
    const texts = columns.map((c) => { const v = r[c.key]; return v === null || v === undefined || v === '' ? '—' : String(v); });
    let rowH = cellH - 8;
    columns.forEach((c, i) => {
      const h = doc.heightOfString(texts[i], { width: c.width - padX * 2, font: F, fontSize });
      rowH = Math.max(rowH, h + 8);
    });
    if (y + rowH > CONTENT_LIMIT) { doc.addPage(); y = MARGIN + 6; drawHeader(); }
    if (ri % 2 === 1) doc.rect(MARGIN, y, CONTENT_W, rowH).fill('#f8fafc');
    columns.forEach((c, i) => {
      doc.font(F).fontSize(fontSize).fillColor('#0f172a').text(texts[i], colX[i] + padX, y + 4, { width: c.width - padX * 2, align: c.align === 'right' ? 'right' : c.align === 'center' ? 'center' : 'left' });
    });
    y += rowH;
  });
  y += 12;
}

function arrow(x1, y1, x2, y2, label, lx, ly) {
  const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy);
  const ux = dx / len, uy = dy / len;
  const tipX = x2 - ux * 3, tipY = y2 - uy * 3;
  doc.save();
  doc.moveTo(x1, y1).lineTo(tipX, tipY).lineWidth(1).stroke('#64748b');
  const sx = -uy, sy = ux;
  doc.moveTo(tipX + ux * 8, tipY + uy * 8)
     .lineTo(tipX - ux * 4 + sx * 3.5, tipY - uy * 4 + sy * 3.5)
     .lineTo(tipX - ux * 4 - sx * 3.5, tipY - uy * 4 - sy * 3.5)
     .fill('#64748b');
  doc.restore();
  if (label) doc.font(F).fontSize(7.5).fillColor('#334155').text(label, lx, ly, { width: 110, align: 'center', lineBreak: false });
}

// ---------------- Header (page 1) ----------------
if (logoPath) {
  try {
    const logoBox = 46, pad = 4;
    const img = doc.openImage(logoPath);
    const boxX = MARGIN, boxY = y - 6;
    doc.save();
    doc.roundedRect(boxX, boxY, logoBox, logoBox, 6).clip();
    const inner = logoBox - pad * 2;
    const scale = Math.max(inner / img.width, inner / img.height);
    const dw = img.width * scale, dh = img.height * scale;
    doc.image(logoPath, boxX + pad + (inner - dw) / 2, boxY + pad + (inner - dh) / 2, { width: dw, height: dh });
    doc.restore();
    doc.roundedRect(boxX, boxY, logoBox, logoBox, 6).lineWidth(1).stroke('#cbd5e1');
    y += logoBox + 14;
  } catch { /* logo ဖတ်မရရင် ကျော် */ }
}

doc.font(F).fontSize(22).fillColor('#0f172a').text(companyName || 'အိမ်ခြံမြေ စီမံခန့်ခွဲမှုစနစ်', MARGIN, y, { width: CONTENT_W });
y += 28;
doc.font(F).fontSize(11).fillColor('#475569').text('ဒေတာဘေ့စ် ဖွဲ့စည်းပုံ လမ်းညွှန် — PostgreSQL Schema (ဇယား ၁၈ ခု)', MARGIN, y, { width: CONTENT_W });
y += 18;
doc.rect(MARGIN, y, CONTENT_W, 3).fill('#14532d');
y += 14;
doc.font(F).fontSize(8.5).fillColor('#94a3b8').text(
  `ထုတ်ယူချိန်: ${new Date().toLocaleString('en-GB')}   ·   Database: PostgreSQL   ·   ဇယားစုစုပေါင်း: ၁၈`,
  MARGIN, y, { width: CONTENT_W });
y += 24;

// ---------------- Section 1: Overview ----------------
if (!process.env.DIAGRAM_ONLY) {
sectionTitle('၁။ ဇယားအားလုံး ခြုံငုံကြည့်ရှုမှု');
table(
  [
    { header: '#', key: 'n', width: 26, align: 'center' },
    { header: 'ဇယားအမည်', key: 'name', width: 96 },
    { header: 'ရည်ရွယ်ချက်', key: 'purpose', width: 206 },
    { header: 'အရေးကြီး ကော်လံများ', key: 'cols', width: 187 },
  ],
  tables.map(([n, name, purpose, cols]) => ({ n, name, purpose, cols })),
  22
);

// ---------------- Section 2: Relationship diagram ----------------
ensure(470);
sectionTitle('၂။ ဇယားအချင်းချင်း ချိတ်ဆက်ပုံ (Relationship Diagram)');
{
  const dy = y;
  const boxes = [
    { t: 'users', s: 'User အကောင့်', x: 227, yy: dy, w: 140, h: 46, c: '#dcfce7' },
    { t: 'properties', s: 'အိမ်/ခြံ/မြေ (ပင်မ)', x: 70, yy: dy + 95, w: 175, h: 48, c: '#d1fae5' },
    { t: 'clients', s: 'CRM Client', x: 350, yy: dy + 95, w: 175, h: 48, c: '#dbeafe' },
    { t: 'property_media', s: 'ပုံ/ဗီဒီယို/စာရွက်', x: 50, yy: dy + 215, w: 90, h: 40, c: '#f0fdf4' },
    { t: 'property_history', s: 'ပြောင်းလဲမှုမှတ်တမ်း', x: 155, yy: dy + 215, w: 90, h: 40, c: '#f0fdf4' },
    { t: 'transactions', s: 'ရောင်း/ငှားမှတ်တမ်း', x: 50, yy: dy + 300, w: 195, h: 48, c: '#ffedd5' },
    { t: 'transaction_media', s: 'စာချုပ်/ပုံများ', x: 50, yy: dy + 385, w: 195, h: 40, c: '#fff7ed' },
    { t: 'client_notes', s: 'ဆက်သွယ်မှုမှတ်တမ်း', x: 350, yy: dy + 215, w: 90, h: 40, c: '#eff6ff' },
    { t: 'client_media', s: 'တွဲဖိုင်များ', x: 455, yy: dy + 215, w: 90, h: 40, c: '#eff6ff' },
    { t: 'follow_ups', s: 'Follow-up အလုပ်များ', x: 350, yy: dy + 285, w: 195, h: 40, c: '#eff6ff' },
  ];
  boxes.forEach((b) => {
    doc.roundedRect(b.x, b.yy, b.w, b.h, 6).fillAndStroke(b.c, '#14532d');
    doc.font(F).fontSize(9.5).fillColor('#0f172a').text(b.t, b.x, b.yy + 6, { width: b.w, align: 'center', lineBreak: false });
    doc.font(F).fontSize(7.5).fillColor('#475569').text(b.s, b.x, b.yy + b.h - 14, { width: b.w, align: 'center', lineBreak: false });
  });
  const arrows = [
    { x1: 270, y1: dy + 46, x2: 150, y2: dy + 95, l: 'created_by / updated_by', lx: 120, ly: dy + 58 },
    { x1: 325, y1: dy + 46, x2: 448, y2: dy + 95, l: 'assigned_to / created_by', lx: 355, ly: dy + 58 },
    { x1: 95, y1: dy + 143, x2: 95, y2: dy + 215, l: '1-N · CASCADE', lx: 40, ly: dy + 165 },
    { x1: 200, y1: dy + 143, x2: 200, y2: dy + 215, l: '1-N · CASCADE', lx: 150, ly: dy + 165 },
    { x1: 147.5, y1: dy + 143, x2: 147.5, y2: dy + 300, l: '1-N · CASCADE', lx: 88, ly: dy + 222 },
    { x1: 147.5, y1: dy + 348, x2: 147.5, y2: dy + 385, l: 'CASCADE', lx: 108, ly: dy + 358 },
    { x1: 395, y1: dy + 143, x2: 395, y2: dy + 215, l: 'CASCADE', lx: 400, ly: dy + 165 },
    { x1: 500, y1: dy + 143, x2: 500, y2: dy + 215, l: 'CASCADE', lx: 505, ly: dy + 165 },
    { x1: 447.5, y1: dy + 143, x2: 447.5, y2: dy + 285, l: 'CASCADE', lx: 452, ly: dy + 200 },
  ];
  arrows.forEach((a) => arrow(a.x1, a.y1, a.x2, a.y2, a.l, a.lx, a.ly));
  y = dy + 445;
}
doc.font(F).fontSize(8.5).fillColor('#475569').text(
  'မှတ်ချက် — inquiries (၁၄): property_id → properties · client_id → clients (Website မေးမြန်းမှုနဲ့ CRM ချိတ်)။',
  MARGIN, y, { width: CONTENT_W });
y += 13;
doc.font(F).fontSize(8.5).fillColor('#475569').text(
  'သီးခြားဇယားများ — settings · locations · backups · sales_stats · announcements (created_by → users သာ ချိတ်သည်)။',
  MARGIN, y, { width: CONTENT_W });
y += 18;

}
// ---------------- Section 3: Foreign Keys ----------------
if (!process.env.DIAGRAM_ONLY) {
sectionTitle('၃။ Foreign Key ချိတ်ဆက်မှု အသေးစိတ်');
table(
  [
    { header: 'ဇယား', key: 't', width: 105 },
    { header: 'Foreign Key', key: 'fk', width: 115 },
    { header: 'ချိတ်ဆက်ရာ', key: 'ref', width: 100 },
    { header: 'ဖျက်လိုက်ရင် (ON DELETE)', key: 'del', width: 195 },
  ],
  fks.map(([t, fk, ref, del]) => ({ t, fk, ref, del })),
  24
);

}
// ---------------- Section 4: Business flow ----------------
if (!process.env.DIAGRAM_ONLY) {
sectionTitle('၄။ လုပ်ငန်းစဉ် ဒေတာစီးဆင်းပုံ (Business Flow)');
const flowLines = [
  ['Website Customer မေးမြန်းချက်', true],
  ['   inquiries (၁၄) ထဲ ဝင်ပြီး client_id ရှိလျှင် CRM clients (၈) ထဲ အလိုအလျောက် ချိတ်သည်', false],
  ['Admin ဝန်ထမ်း', true],
  ['   properties (၅) ထည့်လျှင် — property_media (၆) ပုံများ · property_history (၇) ပြောင်းလဲမှုတိုင်း မှတ်တမ်း', false],
  ['   clients (၈) — client_notes (၉) · client_media (၁၀) · follow_ups (၁၁)', false],
  ['   ရောင်း/ငှားပြီးလျှင် — transactions (၁၂) (တစ်အိမ်ကို အကြိမ်များစွာ) · transaction_media (၁၃) စာချုပ်/ပုံ', false],
  ['ဇယားများ၏ အခန်းကဏ္ဍ', true],
  ['   settings (၁) — စနစ်တစ်ခုလုံး၏ အပြင်အဆင် (key-value)', false],
  ['   locations (၁၆) — dropdown စာရင်း (properties.township / ward_village မှာ ရွေးထည့်)', false],
  ['   sales_stats (၁၈) — Line ဇယားအတွက် သီးသန့်ဒေတာ (နှစ်ဟောင်းစာရင်း လက်နဲ့ထည့်လို့ရ)', false],
];
flowLines.forEach(([txt, bold]) => {
  ensure(18);
  doc.font(F).fontSize(bold ? 10 : 9).fillColor(bold ? '#14532d' : '#334155').text(txt, MARGIN, y, { width: CONTENT_W });
  y += bold ? 18 : 15;
});
y += 6;

}
// ---------------- Section 5: Notes ----------------
if (!process.env.DIAGRAM_ONLY) {
sectionTitle('၅။ မှတ်သားစရာ အထူးအချက်များ');
const notes = [
  'properties က "အမေ" ဇယား — ဇယား ၆ ခုက ချိတ်သည် (property_media, property_history, transactions, inquiries, follow_ups)',
  'transactions က အကြိမ်များစွာ ခွင့်ပြုသည် — အိမ်တစ်အိမ်ကို ရောင်းလဲ/ငှားလဲ မှတ်တမ်းများစွာ ထားနိုင်',
  'property_history က field-level မှတ်တမ်း — ဘယ်ကော်လံက ဘယ်ကနေ ဘယ်ကို၊ ဘယ်သူပြောင်းလဲ (old/new JSONB)',
  'CASCADE vs SET NULL — ကလေးဒေတာ (ပုံ/မှတ်တမ်း) က ပင်မနဲ့အတူ ဖျက်; လူဒေတာ (user/client) က ဖျက်ရင်လဲ သမိုင်းကျန်ခဲ့',
  'sales_stats က transactions နဲ့ auto-sync မလုပ် — Line ဇယားအတွက် နှစ်ဟောင်းစာရင်း လက်နဲ့ထည့်လို့ရ',
  'inquiries → clients ချိတ်ဆက် — Website ကမေးမြန်းလာတာနဲ့ CRM ထဲ Client အသစ်/ရှိသူကို အလိုအလျောက်ချိတ်',
];
notes.forEach((n, i) => {
  ensure(24);
  doc.font(F).fontSize(9).fillColor('#0f172a').text(`${i + 1}. ${n}`, MARGIN, y, { width: CONTENT_W - 14 });
  y += 22;
});
}

// ---------------- Footer + page numbers (buildPdf နှင့် တူသော ပုံစံ) ----------------
const pages = doc.bufferedPageRange();
for (let i = 0; i < pages.count; i++) {
  doc.switchToPage(i);
  doc.font(F).fontSize(8).fillColor('#94a3b8');
  const fText = `${companyName || 'အိမ်ခြံမြေ စီမံခန့်ခွဲမှုစနစ်'}  ·  ဒေတာဘေ့စ် ဖွဲ့စည်းပုံ လမ်းညွှန်  ·  စာမျက်နှာ ${i + 1} / ${pages.count}`;
  const fh = doc.heightOfString(fText, { width: CONTENT_W, font: F, fontSize: 8 });
  const fY = PAGE_H - MARGIN - fh - 6; // bottom margin အတွင်း — ghost page မဖြစ်စေရန်
  doc.text(fText, MARGIN, fY, { width: CONTENT_W, align: 'center' });
}

doc.end();
