// ============================================================
//  B5 — uploads/ တည်နေရာကို env မှ ဆုံးဖြတ်သည် (instance ၂ ခု shared storage)
//
//  ယခင် ရောဂါ: `uploads/` လမ်းကို `middleware/upload.js` · `index.js` ·
//  `routes/public.js` တွင် **hardcode** ထားခဲ့သည် (`../uploads` · `../../uploads`)။
//  ထို့ကြောင့် `UPLOAD_DIR` env ထားလျှင် (`routes/ai.js` ကသာ ဖတ်ခဲ့သည်) —
//  ဖိုင် တင်သည့်နေရာ · ဖတ်သည့်နေရာ · `/uploads` static နေရာ သုံးခု ကွဲသည်။
//  ဤ test က ① ဖြေရှင်းမှု မှန်ကြောင်း ② ကုဒ် ထဲ hardcode မ ကျန်ကြောင်း စစ်သည်။
// ============================================================
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { resolveUploadDir, resolveTempDir, SERVER_ROOT, UPLOAD_DIR } from '../src/lib/paths.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.join(__dirname, '../src');

test('UPLOAD_DIR မ ထားလျှင် ယခင်အတိုင်း `server/uploads` (ကုဒ် မ ပြောင်း)', () => {
  assert.equal(resolveUploadDir({}, 'C:/whatever'), path.join(SERVER_ROOT, 'uploads'));
  assert.equal(UPLOAD_DIR, resolveUploadDir());
});

test('UPLOAD_DIR (absolute) ကို တိတိကျကျ သုံးသည် — shared volume', () => {
  const target = path.resolve('C:/mnt/shared/uploads');
  assert.equal(resolveUploadDir({ UPLOAD_DIR: target }, 'C:/server'), target);
  // နောက်တွင် slash ပိုလျှင်/space ပါလျှင်လည် ရမည်
  assert.equal(resolveUploadDir({ UPLOAD_DIR: '  ' + target + '  ' }, 'C:/server'), target);
});

test('UPLOAD_DIR (relative) ကို cwd အပေါ် ဆက်တွဲသည်', () => {
  const cwd = path.resolve('C:/deploy/app/server');
  assert.equal(resolveUploadDir({ UPLOAD_DIR: '../shared/uploads' }, cwd), path.resolve(cwd, '../shared/uploads'));
});

test('TEMP_DIR — မ ထားလျှင် fallback (os.tmpdir) အတိုင်း · ထားလျှင် env ကို လိုက်', () => {
  assert.equal(resolveTempDir({}, 'C:/x', 'C:/tmp/umtk-tmp'), 'C:/tmp/umtk-tmp');
  assert.equal(resolveTempDir({ TEMP_DIR: 'C:/data/tmp' }, 'C:/x', 'C:/tmp/umtk-tmp'), path.resolve('C:/data/tmp'));
});

test('ကုဒ် ထဲ `uploads` လမ်း hardcode မ ကျန်ရ (paths.js ကသာ ဆုံးဖြတ်ရမည်)', () => {
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true })
    .flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
  const offenders = [];
  for (const file of walk(SRC)) {
    if (!file.endsWith('.js')) continue;
    const rel = path.relative(SRC, file).replace(/\\/g, '/');
    if (rel === 'lib/paths.js') continue; // တစ်ခုတည်းသော ဆုံးဖြတ်သူ
    const src = fs.readFileSync(file, 'utf8');
    if (/['"](?:\.\.\/)+uploads['"]/.test(src)) offenders.push(`${rel} — uploads လမ်း hardcode`);
  }
  assert.deepEqual(offenders, [], 'uploads လမ်းကို lib/paths.js မှသာ ရယူရမည်');
});

test('index.js · upload.js · public.js · routes/ai/shared.js အားလုံး paths.js ကို သုံးသည် (wiring guard)', () => {
  const files = {
    'index.js': 'src/index.js',
    'middleware/upload.js': 'src/middleware/upload.js',
    // 🧩 R10 — `public.js` ကို `public/` သို့ ခွဲပြီး ⇒ `UPLOAD_DIR` သုံးသည့် ဖိုင် သစ်
    'routes/public/media.js': 'src/routes/public/media.js',
    // 🧩 `routes/ai.js` သည် wrapper ဖြစ်ပြီး UPLOAD_DIR/paths.js ကို `routes/ai/shared.js` က ရယူသည်။
    'routes/ai/shared.js': 'src/routes/ai/shared.js',
    'lib/tempArtifacts.js': 'src/lib/tempArtifacts.js',
  };
  for (const [label, rel] of Object.entries(files)) {
    const src = fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
    // `../../lib/paths.js` (public/media.js) · `../lib/paths.js` (index.js) · `./paths.js` (lib/tempArtifacts.js)
    assert.match(src, /from '(?:\.{1,2}\/)*(?:lib\/)?paths\.js'/, `${label}: lib/paths.js မှ တည်နေရာ ရယူရမည်`);
  }
});
