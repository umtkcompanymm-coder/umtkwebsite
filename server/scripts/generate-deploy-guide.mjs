// ============================================================
//  Deployment / Hosting လမ်းညွှန် — PDF generator
//  Render + Cloud DB + ကိုယ်ပိုင် Domain/Server
//  Run:  cd server && node scripts/generate-deploy-guide.mjs
//  Output: client/public/_deploy-guide.pdf  (> D:\ သို့ ကူးရန်)
// ============================================================
import PDFDocument from 'pdfkit';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(__dirname, '../.env') });

const FONT = path.join(__dirname, 'assets/fonts/Pyidaungsu-2.5.3_Regular.ttf');
const CODE_FONT = 'C:/Windows/Fonts/consola.ttf'; // code block အတွက် (မရှိလျှင် Pyidaungsu သုံးမည်)
const OUT = path.join(__dirname, '../../client/public/_deploy-guide.pdf');

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const MARGIN = 40;
const CONTENT_W = PAGE_W - MARGIN * 2;
const CONTENT_LIMIT = PAGE_H - 90; // footer နှင့် မထိစေရန်

let companyName = '';
try {
  const pg = (await import('pg')).default;
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : false });
  await c.connect();
  const r = await c.query("SELECT value FROM settings WHERE key='company_name'");
  companyName = r.rows[0]?.value || '';
  await c.end();
} catch { /* optional */ }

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
let hasCode = false;
try { doc.registerFont('Code', CODE_FONT); hasCode = true; } catch { doc.registerFont('Code', FONT); }
const F = 'Pyidaungsu';
const C = 'Code';

let y = MARGIN;
const ensure = (h) => { if (y + h > CONTENT_LIMIT) { doc.addPage(); y = MARGIN + 6; } };

function sectionTitle(t, color = '#14532d') {
  ensure(34);
  doc.font(F).fontSize(13).fillColor(color).text(t, MARGIN, y, { width: CONTENT_W });
  y += 4;
  doc.rect(MARGIN, y, 60, 2.5).fill(color);
  y += 14;
}

function subTitle(t) {
  ensure(22);
  doc.font(F).fontSize(10.5).fillColor('#0f172a').text(t, MARGIN, y, { width: CONTENT_W });
  y += 14;
}

function para(t, size = 9, color = '#334155', indent = 0) {
  ensure(20);
  doc.font(F).fontSize(size).fillColor(color).text(t, MARGIN + indent, y, { width: CONTENT_W - indent });
  y += size * 1.75;
}

function table(columns, rows, cellH = 22, fontSize = 8.5) {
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
    columns.forEach((c, i) => { const h = doc.heightOfString(texts[i], { width: c.width - padX * 2, font: F, fontSize }); rowH = Math.max(rowH, h + 8); });
    if (y + rowH > CONTENT_LIMIT) { doc.addPage(); y = MARGIN + 6; drawHeader(); }
    if (ri % 2 === 1) doc.rect(MARGIN, y, CONTENT_W, rowH).fill('#f8fafc');
    columns.forEach((c, i) => doc.font(F).fontSize(fontSize).fillColor('#0f172a').text(texts[i], colX[i] + padX, y + 4, { width: c.width - padX * 2, align: c.align === 'right' ? 'right' : c.align === 'center' ? 'center' : 'left' }));
    y += rowH;
  });
  y += 10;
}

// code block — မီးခိုးရောင် background + mono font
function code(lines, title = '') {
  const lh = 13;
  const padY = 7;
  let w = 0;
  lines.forEach((l) => { w = Math.max(w, doc.widthOfString(l, { font: C, fontSize: 8.5 })); });
  const boxW = Math.min(CONTENT_W, w + 16);
  const boxH = lines.length * lh + padY * 2;
  let boxH_extra = title ? 14 : 0;
  ensure(boxH + boxH_extra + 8);
  if (title) {
    doc.font(F).fontSize(8).fillColor('#64748b').text(title, MARGIN, y, { width: CONTENT_W });
    y += 12;
  }
  const bx = MARGIN + 6;
  doc.save();
  doc.roundedRect(bx - 4, y, boxW + 8, boxH + 8, 6).fill('#f1f5f9');
  doc.restore();
  const needsMy = lines.some((l) => /[က-႟]/.test(l));
  const cf = needsMy ? F : C;
  doc.font(cf).fontSize(8.5).fillColor('#0f172a');
  lines.forEach((l, i) => {
    doc.text(l, bx, y + padY + i * lh, { width: boxW, lineBreak: false });
  });
  y += boxH + 8 + 6;
}

function arrow(x1, y1, x2, y2, label, lx, ly, color = '#64748b') {
  const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy);
  if (len === 0) return;
  const ux = dx / len, uy = dy / len;
  const tipX = x2 - ux * 3, tipY = y2 - uy * 3;
  doc.save();
  doc.moveTo(x1, y1).lineTo(tipX, tipY).lineWidth(1.1).stroke(color);
  const sx = -uy, sy = ux;
  doc.moveTo(tipX + ux * 8, tipY + uy * 8)
     .lineTo(tipX - ux * 4 + sx * 3.5, tipY - uy * 4 + sy * 3.5)
     .lineTo(tipX - ux * 4 - sx * 3.5, tipY - uy * 4 - sy * 3.5)
     .fill(color);
  doc.restore();
  if (label) doc.font(F).fontSize(7.5).fillColor('#334155').text(label, lx, ly, { width: 120, align: 'center', lineBreak: false });
}

function box(x, yy, w, h, title, sub, fill, border = '#14532d', sub2 = null) {
  doc.roundedRect(x, yy, w, h, 6).fillAndStroke(fill, border);
  doc.font(F).fontSize(9.5).fillColor('#0f172a').text(title, x + 4, yy + 6, { width: w - 8, align: 'center', lineBreak: false });
  if (sub) doc.font(F).fontSize(7.3).fillColor('#475569').text(sub, x + 4, yy + h - 18, { width: w - 8, align: 'center', lineBreak: false });
  if (sub2) doc.font(F).fontSize(7).fillColor('#64748b').text(sub2, x + 4, yy + h - 9, { width: w - 8, align: 'center', lineBreak: false });
}

function bullet(t, n = null) {
  ensure(18);
  doc.font(F).fontSize(9).fillColor('#0f172a').text(`${n ? `${n}. ` : '• '}${t}`, MARGIN + 6, y, { width: CONTENT_W - 12 });
  y += 16;
}

// ============ Page 1 — Cover + Overview ============
doc.font(F).fontSize(22).fillColor('#0f172a').text(companyName || 'အိမ်ခြံမြေ စီမံခန့်ခွဲမှုစနစ်', MARGIN, y, { width: CONTENT_W });
y += 28;
doc.font(F).fontSize(11).fillColor('#475569').text('အင်တာနက်ပေါ်တင်ခြင်း လမ်းညွှန် — Render + Cloud Database + ကိုယ်ပိုင် Domain/Server', MARGIN, y, { width: CONTENT_W });
y += 18;
doc.rect(MARGIN, y, CONTENT_W, 3).fill('#14532d');
y += 14;
doc.font(F).fontSize(8.5).fillColor('#94a3b8').text(
  `ထုတ်ယူချိန်: ${new Date().toLocaleString('en-GB')}   –   ဤလမ်းညွှန်သည် သင့် App (React + Node/Express + PostgreSQL) အတွက် ဖြစ်သည်`,
  MARGIN, y, { width: CONTENT_W });
y += 24;

sectionTitle('၁။ Deployment ပုံစံ ၃ မျိုး နှိုင်းယှဉ်');
table(
  [
    { header: 'ပုံစံ', key: 'opt', width: 118 },
    { header: 'ကုန်ကျစရိတ်', key: 'cost', width: 150 },
    { header: 'ကောင်းကျိုး', key: 'pro', width: 128 },
    { header: 'သတိထားစရာ', key: 'con', width: 119 },
  ],
  [
    { opt: 'A. Render (cloud)', cost: 'Web: free (စက်ရပ်တတ်) / $7+ – Postgres: free / paid', pro: 'လွယ်ကူမြန်ဆန် — server စီမံမလို', con: 'free က ၁၅ မိနစ်မသုံးရင် အိပ်တတ် – disk ပေးရ' },
    { opt: 'B. VPS + ကိုယ်ပိုင် Domain', cost: '~$5–7/လ (Hetzner €4) + domain ~$10/နှစ်', pro: 'အပြည့်အဝ ထိန်းချုပ် – photo/video နေရာအပြည့်', con: 'ကိုယ်တိုင် ပြင်ဆင်ရ — Linux/Nginx နည်းနည်း' },
    { opt: 'C. Supabase/Neon (DB သာ)', cost: 'Free 500MB / 0.5GB', pro: 'DB ကိုပဲ cloud မှာ — App က local/VPS', con: 'ဖိုင်တွေက disk မှာ သိမ်းရဆဲ — DB က ဖိုင်သိုလှောင်မဟုတ်' },
  ],
  24
);
para('အကြံပြုချက် — စမ်းသပ်ရန်: Render (အလွယ်ဆုံး)။ ဆိုင်ဖွင့်ပြီးသား/ဓာတ်ပုံဗီဒီယိုများသည်: VPS + ကိုယ်ပိုင် Domain (အသက်သာဆုံး + အပြည့်အဝ)။');

sectionTitle('၂။ မလုပ်မီ လိုအပ်သောအရာများ (Checklist)');
bullet('GitHub အကောင့် (Render က GitHub repo မှ တင်သည်)');
bullet('ကုဒ်ဖိုင်များကို GitHub သို့ မတင်ရသေးလျှင် — "အဆင့် ၂" ပါ git commands ဖြင့် အရင်တင်ပါ');
bullet('server/.env ဖိုင်တွင် DATABASE_URL – JWT_SECRET – DB_SSL များကို နေရာတစ်ခုစီအတွက် ပြင်ရန်');
bullet('ကိုယ်ပိုင် Domain နည်းအတွက် — domain (ဥပမာ myreapp.com) + VPS တစ်လုံး');

// ============ Page 2 — Diagrams ============
ensure(430);
sectionTitle('၃။ ဖွဲ့စည်းပုံ ပုံစံ (Architecture)');
para('ပုံ ၁ — Render ပုံစံ: service တစ်ခုတည်းက Website + API + Uploads အားလုံး ကျွေး၊ DB က cloud Postgres', 8.5);
{
  const dy = y + 8;
  box(45, dy, 110, 60, 'Internet', 'User Browser', '#e2e8f0', '#334155');
  box(240, dy, 150, 78, 'Render — Web Service', 'Website (client) – API – Uploads', '#d1fae5', '#14532d');
  box(455, dy, 90, 60, 'Render Postgres', 'Cloud DB (SSL)', '#dbeafe', '#14532d');
  arrow(155, dy + 30, 240, dy + 30, 'HTTPS', 165, dy + 14);
  arrow(390, dy + 30, 455, dy + 30, 'Internal DB URL', 395, dy + 40);
  // disk
  box(240, dy + 108, 150, 46, 'Persistent Disk', 'uploads (ပုံ/ဗီဒီယို) – backups', '#ffedd5', '#b45309');
  arrow(315, dy + 78, 315, dy + 108, '', 0, 0);
  doc.font(F).fontSize(7.5).fillColor('#334155').text('disk ချိတ်ထား', 300, dy + 88, { width: 60, align: 'center' });
  y = dy + 178;
}
para('ပုံ ၂ — VPS + ကိုယ်ပိုင် Domain: Nginx က လူသုံးတဲ့ port (80/443) ကို လက်ခံပြီး Node API (3001) သို့ လမ်းကြောင်းပေး — DB က တူညီသော VPS ပေါ်တွင်', 8.5);
{
  const dy = y + 8;
  box(45, dy, 110, 54, 'User Browser', 'https://domain.com', '#e2e8f0', '#334155');
  box(45, dy + 96, 110, 54, 'Domain', 'DNS > Server IP', '#fef9c3', '#a16207');
  box(250, dy, 295, 230, 'VPS Server (Ubuntu)', '', '#f8fafc', '#0f172a');
  box(268, dy + 16, 258, 40, 'Nginx  (port 80 / 443 + SSL)', 'static client + proxy', '#d1fae5', '#14532d');
  box(268, dy + 76, 258, 40, 'Node API  (port 3001)', 'Express + pm2', '#dcfce7', '#14532d');
  box(268, dy + 136, 258, 40, 'PostgreSQL', 'port 5432 (local)', '#dbeafe', '#14532d');
  box(268, dy + 196, 258, 26, 'uploads / backups (disk)', '', '#ffedd5', '#b45309');
  arrow(155, dy + 27, 250, dy + 27, 'HTTPS', 165, dy + 10);
  arrow(155, dy + 123, 268, dy + 96 + 20, 'A record > IP', 160, dy + 102);
  arrow(397, dy + 56, 397, dy + 76, 'proxy_pass', 402, dy + 60);
  arrow(397, dy + 116, 397, dy + 136, '', 0, 0);
  arrow(397, dy + 176, 397, dy + 196, '', 0, 0);
  y = dy + 248;
}

// ============ Page 3 — Part 1: Cloud DB ============
sectionTitle('၄။ Cloud Database ချိတ်နည်း (Render/Supabase/Neon မဆို အတူတူ)');
subTitle('Connection string (URI) ပုံစံ');
code([
  'postgres://USER:PASSWORD@HOST:PORT/DBNAME',
  '           |_________|    |__|  |___|  |_______|',
  '            user+pass     host   port    dbname',
], 'URI ပုံစံ:');
para('Dashboard ရဲ့ "Connection string / URI" မှာ ရပြီးသား format ပါ — copy ယူရုံပါပဲ။');
subTitle('အဆင့်များ');
bullet('Dashboard ကနေ Connection string (URI) ကို copy ယူပါ (Render ဆို Internal URL — အောက်တွင်ကြည့်ပါ)');
bullet('server/.env ဖိုင်ကို ဖွင့်ပြီး အောက်ပါအတိုင်း ပြင်ပါ:');
code([
  'DATABASE_URL=postgres://....(dashboard မှ ကူးထည့်)',
  'DB_SSL=true',
  'JWT_SECRET=ကျပန်းရှည်လျားသော စာလုံးအသစ် (ဥပမာ 32+ လုံး)',
  '',
  '# မှတ်ချက် — အခု App က DB_SSL=true ဆိုလျှင် SSL ဖွင့်ပေးသည်',
  '# (local PostgreSQL ဆိုလျှင် DB_SSL မထည့်ဘဲ ယခင်အတိုင်း)',
], 'server/.env:');
bullet('cd server ပြီးနောက် အောက်ပါအတိုင်း run — ဇယားများနှင့် admin အကောင့် ဆောက်ပေးမည်:');
code([
  'cd server',
  'npm run setup        # ဇယား ၁၈ ခု + admin/admin123',
  'npm run seed         # (optional) နမူနာဒေတာ',
]);
bullet('API ကို restart လုပ်ပါ — ချိတ်ပြီးပါပြီ (browser မှာ စမ်းကြည့်ပါ)');
subTitle('သတိထားစရာ');
bullet('ဓာတ်ပုံ/ဗီဒီယို/backup ဖိုင်များကို DB ထဲ မသိမ်းပါ — server/uploads နှင့် server/backups disk ပေါ်တွင်သာ — cloud ပေါ်တင်ရင် ဖိုင်တွေအတွက် disk ချိတ်ရန် လိုသည် (အောက်တွင်)');
bullet('free DB (Supabase) က ၁ ပတ်မသုံးရင် pause ဖြစ်တတ်သည် — ပြန်နှိုးရသည်');

// ============ Page 4 — Part 2: Render ============
sectionTitle('၅။ Render ပေါ်တင်နည်း (အဆင့်ဆင့်)');
subTitle('၅.၁ — ကုဒ်ကို GitHub သို့ တင်ရန် (ပထမဆုံးအကြိမ်သာ)');
code([
  'cd "/e/AI App/New RE APP"',
  'git init',
  'git add server client .freebuff',
  'git commit -m "initial"',
  'git branch -M main',
  'git remote add origin https://github.com/သင့်name/reapp.git',
  'git push -u origin main',
]);
subTitle('၅.၂ — Render မှာ PostgreSQL ဖွင့်ရန်');
bullet('dashboard.render.com > + New > PostgreSQL > Region ရွေးပါ (သင့်နဲ့ နီးသော — Frankfurt/Singapore)');
bullet('Create ပြီးနောက် database ၏ Info စာမျက်နှာမှ "Internal Database URL" ကို copy ယူပါ');
bullet('အရေးကြီး — နောက် Web Service ကို Region တူတူမှာပဲ ဖွင့်ပါ (internal URL သုံးနိုင်ရန်)');
subTitle('၅.၃ — Web Service ဖွင့်ရန်');
bullet('+ New > Web Service > GitHub repo ချိတ် (authorize လုပ်ပါ) > Deploy');
bullet('အောက်ပါအတိုင်း ဖြည့်ပါ:');
code([
  'Name:        reapp',
  'Region:      (Postgres နှင့် အတူတူ)',
  'Root Dir:    (ဗလာထားပါ)',
  'Runtime:     Node',
  'Build:       cd client && npm install && npm run build && cd ../server && npm install',
  'Start:       node server/src/index.js',
  'Instance:    Free (စမ်းသပ်ရန်) သို့မဟုတ် Paid',
], 'Render Web Service Settings:');
subTitle('၅.၄ — Environment Variables (Env)');
code([
  'DATABASE_URL = (၅.၂ မှ Internal URL)',
  'DB_SSL       = true',
  'JWT_SECRET   = ကျပန်းစာလုံးရှည်',
  'TRUST_PROXY  = 1',
]);
subTitle('၅.၅ — Disk (uploads/backups အတွက်)');
bullet('Web Service > Disks > Add Disk > Mount Path: /opt/render/project/src/server/uploads (ပုံ/ဗီဒီယို)');
bullet('backup ဖိုင်များအတွက် — နေ့စဉ် အလိုအလျောက် backup ထွက်သော server/backups ကို ဒေါင်းလုဒ်လုပ်သိမ်းပါ (သို့) Disk ကို /opt/render/project/src/server မှာ တစ်ခုတည်း ချိတ်ပါ');
subTitle('၅.၆ — ပထမဆုံးအကြိမ် DB setup');
bullet('Deploy ပြီးနောက် Web Service > Shell (သို့) local မှာ external URL နဲ့ — "၄။ Cloud DB ချိတ်နည်း" အတိုင်း npm run setup လုပ်ပါ');
bullet('Admin > အမှတ်တံဆိပ် > site_url ကို https://သင့်app.onrender.com ထားပါ (sitemap/SEO အတွက်)');

// ============ Page 5 — Part 3: VPS + Domain ============
sectionTitle('၆။ ကိုယ်ပိုင် Domain + Server (VPS) နည်း');
subTitle('၆.၁ — Server နှင့် Domain ဝယ်ရန်');
bullet('VPS — Hetzner (CX22, ~€4/လ) သို့မဟုတ် သင့်ကြိုက်ရာ — Ubuntu 24.04 ရွေးပါ');
bullet('Domain — Namecheap/Cloudflare မှ ဝယ်ပါ (ဥပမာ myreapp.com)');
subTitle('၆.၂ — DNS: Domain ကို Server နှင့် ချိတ်ရန်');
code([
  'A  record   myreapp.com    >   1.2.3.4   (သင့် VPS IP)',
  'A  record   www           >   1.2.3.4',
]);
subTitle('၆.၃ — Server ပေါ် ဆော့ဖ်ဝဲများ တင်ရန် (SSH)');
code([
  'ssh root@1.2.3.4',
  'apt update && apt upgrade -y',
  'apt install -y nginx postgresql postgresql-contrib certbot python3-certbot-nginx',
  'curl -fsSL https://deb.nodesource.com/setup_20.x | bash -',
  'apt install -y nodejs',
  'npm install -g pm2',
]);
subTitle('၆.၄ — Database ဆောက်ရန်');
code([
  'sudo -u postgres psql',
  "CREATE USER reapp WITH PASSWORD 'ခိုင်မာသောစကားဝှက်';",
  'CREATE DATABASE realestate OWNER reapp;',
  '\\q',
]);
subTitle('၆.၅ — Project ယူ၍ setup လုပ်ရန်');
code([
  'git clone https://github.com/သင့်name/reapp.git /var/www/reapp',
  'cd /var/www/reapp/server && npm install',
  '# server/.env ကို ပြင်ပါ:',
  'DATABASE_URL=postgres://reapp:စကားဝှက်@localhost:5432/realestate',
  'JWT_SECRET=ကျပန်းစာလုံးရှည်',
  'npm run setup',
  'cd ../client && npm install && npm run build',
]);
subTitle('၆.၆ — Nginx ပြင်ဆင်ရန်');
code([
  'cat > /etc/nginx/sites-available/reapp << EOF',
  'server {',
  '  listen 80;',
  '  server_name myreapp.com www.myreapp.com;',
  '  root /var/www/reapp/client/dist;',
  '  index index.html;',
  '  location /api/ { proxy_pass http://127.0.0.1:3001; proxy_set_header Host $host; proxy_set_header X-Forwarded-For $remote_addr; }',
  '  location /uploads/ { proxy_pass http://127.0.0.1:3001; }',
  '  location / { try_files $uri /index.html; }',
  '}',
  'EOF',
  'ln -s /etc/nginx/sites-available/reapp /etc/nginx/sites-enabled/',
  'nginx -t && systemctl reload nginx',
]);
subTitle('၆.၇ — SSL + Server စောင့်ရှောက်မှု');
code([
  'certbot --nginx -d myreapp.com -d www.myreapp.com   # SSL (Let\'s Encrypt)',
  'cd /var/www/reapp/server && pm2 start src/index.js --name reapp',
  'pm2 save && pm2 startup                              # reboot လျှင်ပါ ပြန်စမည်',
  'ufw allow OpenSSH && ufw allow 80/tcp && ufw allow 443/tcp && ufw enable',
  '# port 3001 ကို ပြင်ပမှ မဖွင့်ပါ — Nginx ကပဲ လမ်းပေးသည်',
]);
para('ပြီးပါပြီ — https://myreapp.com မှာ သင့် App အလုပ်လုပ်နေပါပြီ။');

// ============ Page 6 — Troubleshooting + Checklist ============
sectionTitle('၇။ အဖြစ်များသော အမှားများနှင့် ဖြေရှင်းနည်း');
table(
  [
    { header: 'အမှား', key: 'err', width: 150 },
    { header: 'အကြောင်းရင်း', key: 'why', width: 190 },
    { header: 'ဖြေရှင်းနည်း', key: 'fix', width: 175 },
  ],
  [
    { err: 'ECONNREFUSED', why: 'DB နဲ့ service region မတူ / IP allow list', fix: 'region တူအောင်ထား – DB Networking ကို 0.0.0.0/0 သို့မဟုတ် သင့် IP ထည့်' },
    { err: 'password authentication failed', why: 'DATABASE_URL ထဲ pass မှား', fix: 'Dashboard မှ URI အသစ် copy – .env သိမ်းပြီး restart' },
    { err: 'No SNI information found', why: 'external URL ကို IP နဲ့ ချိတ်မိ', fix: 'hostname အပြည့်ပါသော URL ကိုပဲ သုံးပါ' },
    { err: 'SSL error / self-signed', why: 'DB_SSL မဖွင့်ရသေး', fix: 'server/.env တွင် DB_SSL=true' },
    { err: '429 Too Many Requests', why: 'rate-limit (proxy နောက်မှာ real IP မရ)', fix: 'TRUST_PROXY=1 ထည့်ပါ' },
    { err: 'ပုံ upload ပြီးလျှင် 404', why: 'uploads က disk မှာ မရှိ (ephemeral)', fix: 'Render disk mount ချိတ်ပါ – VPS ဆို path ကိုက်ကြည့်ပါ' },
    { err: 'sitemap က localhost ပြ', why: 'site_url မသတ်မှတ်ရသေး', fix: 'Admin > အမှတ်တံဆိပ် > site_url' },
    { err: 'free instance အိပ်တတ်', why: 'Render free tier policy', fix: 'paid instance (သို့) UptimeRobot စသဖြင့် ping လုပ်ပါ' },
  ],
  24
);
sectionTitle('၈။ အသက်ဝင်စေရန် (Go-live) Check-list');
bullet('server/.env — DATABASE_URL – DB_SSL=true (cloud) – JWT_SECRET အသစ်');
bullet('npm run setup အောင်ပြီး browser မှာ login ရပြီ');
bullet('site_url ကို သင့် domain ထား – uploads disk ချိတ်ပြီး ပုံတင်စမ်း');
bullet('Backup — နေ့စဉ် အလိုအလျောက်ထွက်သော backup ကို ဒေါင်းလုဒ်သိမ်းရန် သတိပေးစနစ်');
bullet('Admin စကားဝှက် admin123 ကို ပြောင်းထားပါ');
para('ဤလမ်းညွှန်ပါ စျေးနှုန်း/policy များသည် အချိန်နှင့်အမျှ ပြောင်းနိုင်သည် — dashboard များတွင် လက်ရှိစျေးနှုန်း ပြန်စစ်ပါ။', 8, '#64748b');

// footer
const pages = doc.bufferedPageRange();
for (let i = 0; i < pages.count; i++) {
  doc.switchToPage(i);
  doc.font(F).fontSize(8).fillColor('#94a3b8');
  const fText = `${companyName || 'အိမ်ခြံမြေ စီမံခန့်ခွဲမှုစနစ်'}  –  အင်တာနက်ပေါ်တင်ခြင်း လမ်းညွှန်  –  စာမျက်နှာ ${i + 1} / ${pages.count}`;
  const fh = doc.heightOfString(fText, { width: CONTENT_W, font: F, fontSize: 8 });
  doc.text(fText, MARGIN, PAGE_H - MARGIN - fh - 6, { width: CONTENT_W, align: 'center' });
}
doc.end();
