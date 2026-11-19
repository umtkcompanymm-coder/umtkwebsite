// QgisImportPanel — Admin UI guard tests (api ကို mock လုပ်သည် · server/DB မလို)
// ကာသည့် အချက်:
//  · layer ချိန်ညှိရန် panel တွင် **layer ၏ တကယ့် ကော်လံများ** + အကျယ် (Size) ၃ မျိုး ပေါ်သည်
//  · QGIS ၏ rgba() fill ကို hex + ဖျော့မှု (alpha) အဖြစ် ခွဲပြသည် — မခွဲလျှင် ကော်လံ တစ်ခုတည်း
//    ချိန်ရုံဖြင့် ဖျော့မှု ပျောက်၍ (1 ဖြစ်သွား၍) အကွက် တောင်းတင်း ဖြစ်မည်
//  · ရွေးထားသည့် ကော်လံများ → PATCH body.labelFields · အလုံး ဖြုတ်လျှင် null (import အတိုင်း ပြန်)
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, cleanup, fireEvent, createEvent, act, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LangProvider } from '../context/LangContext.jsx';
import { ConfirmProvider } from './ConfirmDialog.jsx';

vi.mock('../api.js', () => ({
  api: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), del: vi.fn(), upload: vi.fn(), uploadProgress: vi.fn(), uploadFields: vi.fn() },
  fmtDateTime: () => '2026-09-24 12:00',
}));

const { api } = await import('../api.js');
const { default: QgisImportPanel, buildBulkBody, bulkFromScopeStyle, partsFromDrop, filterParts, styleOfSet, STYLE_PRESETS, LABEL_WEIGHT_OPTIONS } = await import('./QgisImportPanel.jsx');
const { LABEL_WEIGHTS, labelWeightOf, selectStyleOf, SELECT_STYLE_KEYS, SELECT_STYLE_DEFAULT } = await import('../lib/plots.js');
const { setRetryDelaysForTest } = await import('../lib/resumableImport.js');
setRetryDelaysForTest([0, 0]); // 🧪 retry ကို စက္ကန့်များစွာ မစောင့်ရ

const layerSet = {
  id: 'dagonseikkangrid-1',
  kind: 'plot',
  label: 'Dagon Seikkan Grid 1',
  count: 386,
  labelField: 'Plot_No',
  labelFields: null,
  fields: [
    { key: 'Plot_No', sample: '773' },
    { key: 'Ward', sample: '59 Ward' },
  ],
  minZoom: 16,
  maxZoom: 19,
  hash: 'abc123',
  // QGIS က fill ကို အပြည့် (alpha 1) ထားတတ်သည် — ဤတန်ဖိုးကို ကနဦး ဖျော့မှုအဖြစ် ဖတ်ရမည်
  style: { fill: 'rgba(0,255,6,1.0)', stroke: 'rgba(21,150,21,1.0)', weight: 1, labelColor: '#323232', labelPx: 13.3 },
  source: { export: 'qgis2web_2026_09_24' },
  updatedAt: '2026-09-24T05:00:00.000Z',
};

const opaqueWard = {
  ...layerSet,
  id: 'wards-2-area',
  kind: 'area',
  label: 'Wards_2',
  labelField: 'Ward',
  fields: [{ key: 'Ward', sample: '59 Ward' }],
  style: { ...layerSet.style, fill: 'rgba(27,155,255,0.6666666666666666)', labelPx: 133.3 },
};

const renderPanel = () => render(
  <LangProvider>
    <ConfirmProvider>
      <QgisImportPanel />
    </ConfirmProvider>
  </LangProvider>,
);

/** import မှတ်တမ်း — rollback ရနိုင်သေးသည့် snapshot · ပြန်ပြီးသား snapshot */
const importLog = {
  id: 7,
  username: 'admin',
  exportRoot: 'qgis2web_2026_09_27-10_00_00',
  layerIds: ['wards-2-area', 'dagonseikkangrid-1'],
  layerCount: 2,
  plotCount: 386,
  snapshotLayers: 1,
  snapshotPlots: 100,
  snapshotAt: '2026-09-27T03:30:00.000Z',
  hasSnapshot: true,
  restoredAt: null,
};
const importLogUsed = { ...importLog, id: 6, hasSnapshot: false, restoredAt: '2026-09-27T04:00:00.000Z' };

/** layer တစ်ခုချင်း ချိန်ညှိသည့် ဖောင်း (label/checkbox နာမည်များ အုပ်စု ဖောင်းနှင့် တူသဖြင့် ခွဲရန်) */  const editForm = () => within(screen.getByText(/Layer ချိန်ညှိရန်/).closest('.qgis-edit-inline'));
/** 🎨 အုပ်စု တစ်ပြိုင်နက် ချိန်သည့် ကတ် */
const bulkCard = () => within(screen.getByText('အားလုံးကို တစ်နေရာတည်းမှ ချိန်ညှိရန်').closest('.card'));
/** drop zone (aria-label ဖြင့် ရှာရလွယ်) — 2026-10-07 မှ စ၍ zip/drag-drop သည် အဓိက လမ်းဖြစ်သဖြင့်
 *  drop zone ကိုယ်တိုင် role="button" မဟုတ်တော့ဘဲ (အတွင်း၌ တကယ့် ခလုတ်များ ရှိသည်) role="group" ဖြစ်သည် */
const dropzone = () => screen.getByRole('group', { name: /ဆွဲထည့်ရန် နေရာ/ });
/** 📂 ဖိုဒါ ရွေးချယ်မှု — အရန် (သေးငယ်သည့်) စာသားခလုတ် */
const folderPick = () => screen.getByRole('button', { name: /ဖိုဒါ ရွေးရန်/ });

/** drop event တုပ် — entry stub များကို DataTransferItemList အဖြစ် wrap */
const dropEvent = (entries) => createEvent.drop(dropzone(), {
  dataTransfer: { items: entries.map((entry) => ({ webkitGetAsEntry: () => entry })) },
});

/** webkitGetAsEntry stub — entry.file(cb, err) callback ပုံစံ */
const fileEntry = (name, file) => ({
  isFile: true, isDirectory: false, name,
  file: (cb) => cb(file),
});
const dirEntry = (name, children) => ({
  isFile: false, isDirectory: true, name,
  createReader: () => {
    let done = false;
    return { readEntries: (ok) => { if (done) return ok([]); done = true; ok(children); } };
  },
});

// ============================================================
//  📡 session API တု — 2026-10-07 မှ စ၍ QGIS တင်သွင်းမှုသည် **အပိုင်းလိုက် (resumable)** လမ်းကြောင်းဖြင့်
//  တင်သဖြင့် စမ်းသပ်မှုများသည် ထို endpoint များကို တုရမည် —
//   · POST /api/plots/import/session          → session ({ id, parts, received: [] })
//   · POST /api/plots/import/session/:id/part/:index  (api.uploadFields) → အပိုင်း သိမ်း
//   · POST /api/plots/import/session/:id/commit       → အကြိုပြ (dry=1) / တကယ် သွင်း
//   · GET  /api/plots/import/session/:id      → ပြန်စချိန်တွင် တင်ပြီးသား အပိုင်းများ
// ============================================================
let previewPayload;   // dry=1 commit က ပြန်မည့် အကြိုပြ
let commitCalls;      // commit များ၏ body (styleFrom/zoomFrom/dry စစ်ရန်)
let partCalls;        // အပိုင်း တင်မှုများ ({ index, fields, path })
let failParts;        // ဤ အပိုင်း အညွှန်းများတွင် ကွန်နက်ရှင် ပြတ်သည့် ပုံစံ (network error)
let liveSessions;     // session id → session view (GET အတွက်)

const makeSession = (body) => {
  const parts = (body?.parts || []).map((p, i) => ({ index: i, name: p.name, size: p.size, received: false }));
  const view = {
    id: `sess-${liveSessions.size + 1}`,
    kind: body?.kind || 'zip',
    name: body?.name || '',
    hash: body?.hash || '',
    parts,
    received: [],
    receivedCount: 0,
    partCount: parts.length,
    receivedBytes: 0,
    totalBytes: parts.reduce((n, p) => n + p.size, 0),
    complete: false,
  };
  liveSessions.set(view.id, view);
  return view;
};

/** 📡 session API များကို တု — စမ်းသပ်မှု တိုင်း (beforeEach) တွင် api.post/get/uploadFields များ ပြန်လည် ချိတ်သည် */
const mockSessionApi = () => {
  api.post.mockImplementation((path, body) => {
    if (path === '/api/plots/import/session') return Promise.resolve({ ok: true, session: makeSession(body) });
    const commit = /\/import\/session\/([^/]+)\/commit$/.exec(path);
    if (commit) {
      const sess = liveSessions.get(commit[1]);
      // တကယ် သွင်းခြင်း (dry မပါ) — session ကို server က ဖျက်သည်
      if (String(body?.dry || '') !== '1') liveSessions.delete(commit[1]);
      commitCalls.push({ path, id: commit[1], body, session: sess });
      return Promise.resolve(previewPayload);
    }
    return Promise.resolve({ ok: true }); // အခြား POST (rollback စသည်)
  });
  api.uploadFields.mockImplementation((path, fields) => {
    const m = /\/part\/(\d+)$/.exec(path);
    const index = m ? Number(m[1]) : 0;
    partCalls.push({ path, fields, index });
    if (failParts.has(index)) {
      return Promise.reject(Object.assign(new Error('အင်တာနက် ချိတ်ဆက်မှု ပြဿနာရှိသည်'), { network: true }));
    }
    // server ကဲ့သို့ — လက်ခံသည့် အပိုင်းကို session တွင် မှတ်ထား (resume စမ်းသပ်ရန် လိုသည်)
    const sess = liveSessions.get(/\/session\/([^/]+)\/part\//.exec(path)?.[1]);
    if (sess && !sess.received.includes(index)) { sess.received.push(index); sess.receivedCount += 1; }
    return Promise.resolve({ ok: true, session: sess || {} });
  });
  api.del.mockResolvedValue({ ok: true, closed: true });
};

beforeEach(() => {
  previewPayload = { export: 'exp', sets: [], plots: 0, warnings: [] };
  commitCalls = [];
  partCalls = [];
  failParts = new Set();
  liveSessions = new Map();
  mockSessionApi();
  api.get.mockImplementation((path) => {
    if (path === '/api/plots/import-log') return Promise.resolve({ items: [importLog, importLogUsed] });
    const sess = /\/import\/session\/([^/]+)$/.exec(path);
    if (sess) return Promise.resolve({ ok: true, session: liveSessions.get(sess[1]) || null });
    return Promise.resolve({ sets: [layerSet, opaqueWard] });
  });
  api.patch.mockResolvedValue({ ok: true, set: { id: layerSet.id, labelFields: ['Plot_No', '__area_sqft'] } });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); localStorage.removeItem('umtk.qgisImportSession'); });

describe('QgisImportPanel — layer ချိန်ညှိရန် (label ကော်လံ · အရောင် · zoom)', () => {
  it('layer စာရင်း — လက်ရှိ label ကော်လံကို မြန်မာ အမည်ဖြင့် ပြသည် (အကျယ် key အပါ)', async () => {
    api.get.mockResolvedValue({ sets: [{ ...layerSet, labelFields: ['Plot_No', '__area_sqft'] }, opaqueWard] });
    renderPanel();
    expect(await screen.findByText('Dagon Seikkan Grid 1')).toBeTruthy();
    // `__area_sqft` ကဲ့သိုု အတုအယောက် key ကို အသုံးပြုသူသိ စာသားဖြင့် ပြရမည်
    expect(screen.getByText('🏷 Plot_No — အကွက်အမှတ် · အကျယ် (စတုရန်းပေ)')).toBeTruthy();
    expect(screen.getByText('🏷 Ward — ရပ်ကွက်')).toBeTruthy();
    expect(screen.getByText('#00ff06')).toBeTruthy(); // rgba အရှည်ကြီး မဟုတ်ဘဲ hex
  });

  it('အရောင် ဇယား — rgba ကို hex + ဖျော့မှု % အဖြစ် ဖတ်လွယ်စွာ ပြသည်', async () => {
    renderPanel();
    await screen.findByText('Dagon Seikkan Grid 1');
    expect(screen.getByText('#1b9bff · 67%')).toBeTruthy(); // Ward — rgba(27,155,255,0.666)
  });

  it('ချိန်ညှိရန် နှိပ်လျှင် — layer ၏ ကော်လံများ + အကျယ် (Size) ၃ မျိုး + zoom အကန့်များ ပေါ်သည်', async () => {
    const user = userEvent.setup();
    renderPanel();
    await user.click((await screen.findAllByRole('button', { name: 'ချိန်ညှိရန်' }))[0]);

    const form = editForm(); // ⚠️ အုပ်စု ကတ်တွင်လည်း checkbox များ ရှိသဖြင့် ဖောင်းအတွင်းမှ ယူသည်
    const boxes = form.getAllByRole('checkbox');
    expect(boxes.length).toBe(5); // Plot_No · Ward · အကျယ် ၃ မျိုး
    expect(boxes[0].checked).toBe(true); // import ချိန် ကော်လံ (Plot_No)
    expect(boxes[1].checked).toBe(false);
    // အကျယ် မရွေးရသေး — နမူနာ စာသား (preview) က Plot No သာ
    expect(screen.getByText('773')).toBeTruthy();
    expect(form.getByLabelText(/Zoom အနိမ့်ဆုံး/).value).toBe('16');
    expect(form.getByLabelText(/Zoom အမြင့်ဆုံး/).value).toBe('19');
    // 🖋 နံပါတ် အထူ — ဤ layer တွင် မသတ်မှတ်ရသေး → 'မူလ (အတိုင်း)' (= CSS ၏ လက်ရှိ အတိုင်း)
    const weight = form.getByLabelText(/နံပါတ် အထူ/);
    expect(weight.value).toBe('');
    expect([...weight.options].map((o) => o.textContent)).toContain('အထူဆုံး');
  });

  it('QGIS ၏ rgba alpha — ဖျော့မှု အဖြစ် ခွဲပြသည် (Ward fill 0.66 → 67%)', async () => {
    const user = userEvent.setup();
    renderPanel();
    const btns = await screen.findAllByRole('button', { name: 'ချိန်ညှိရန်' });
    await user.click(btns[1]); // Wards (rgba …0.6666)
    const form = editForm();
    expect(form.getByLabelText(/ဖျော့မှု/).value).toBe('0.6666666666666666');
    expect(screen.getByText(/ဖျော့မှု.*67%/)).toBeTruthy();
    expect(form.getByLabelText(/အကွက် အရောင်/).value).toBe('#1b9bff');
  });

  it('ကော်လံ ရွေးပြီး သိမ်းလျှင် labelFields (Plot No + အကျယ် · စတုရန်းပေ) ပို့သည်', async () => {
    const user = userEvent.setup();
    renderPanel();
    await user.click((await screen.findAllByRole('button', { name: 'ချိန်ညှိရန်' }))[0]);

    await user.click(editForm().getAllByRole('checkbox')[2]); // အကျယ် (စတုရန်းပေ)
    await user.click(screen.getByRole('button', { name: 'သိမ်းမည်' }));

    await waitFor(() => expect(api.patch).toHaveBeenCalled());
    const [path, body] = api.patch.mock.calls[0];
    expect(path).toBe('/api/plots/dagonseikkangrid-1/style');
    expect(body.labelFields).toEqual(['Plot_No', '__area_sqft']);
    // အရောင်/zoom အကန့်များ ပါဝင်ရမည် (ချိန်မထားလျှင် QGIS တန်ဖိုးအတိုင်း)
    expect(body.fill).toBe('#00ff06');
    expect(body.fillOpacity).toBe(1);
    expect(body.minZoom).toBe(16);
    expect(body.maxZoom).toBe(19);
    // 🎨 ရွေးချယ်မှု အရောင် — layer တွင် မသတ်မှတ်ထားလျှင် ပုံသေ အနီ ပို့သည် (ရှာရင် ဘောင်ခတ်ရန်)
    expect(body.selectColor).toBe('#ea4335');
  });

  it('🎨 ရွေးချယ်မှု အရောင် ချိန်၍ သိမ်းလျှင် selectColor ပို့သည် (QGIS export ထဲ မပါသဖြင့် app ဘက်မှ)', async () => {
    const user = userEvent.setup();
    renderPanel();
    await user.click((await screen.findAllByRole('button', { name: 'ချိန်ညှိရန်' }))[0]);
    // ဖောင် ထဲ ထို အရောင် ရွေးသည့် input ရှိရမည်
    const picker = editForm().getByLabelText(/ရွေးချယ်မှု အရောင်/);
    fireEvent.change(picker, { target: { value: '#00ffff' } });
    await user.click(screen.getByRole('button', { name: 'သိမ်းမည်' }));

    await waitFor(() => expect(api.patch).toHaveBeenCalled());
    const [path, body] = api.patch.mock.calls[0];
    expect(path).toBe('/api/plots/dagonseikkangrid-1/style');
    expect(body.selectColor).toBe('#00ffff');
    expect(body.fill).toBe('#00ff06'); // အခြား style များ မပျက်ရ
  });

  it('ကော်လံ အားလုံး ဖြုတ်လျှင် labelFields = null (import ချိန် ကော်လံ တစ်ခုတည်း ပြန်ပြ)', async () => {
    const user = userEvent.setup();
    renderPanel();
    await user.click((await screen.findAllByRole('button', { name: 'ချိန်ညှိရန်' }))[0]);
    await user.click(editForm().getAllByRole('checkbox')[0]); // Plot_No ဖြုတ်
    await user.click(screen.getByRole('button', { name: 'သိမ်းမည်' }));

    await waitFor(() => expect(api.patch).toHaveBeenCalled());
    expect(api.patch.mock.calls[0][1].labelFields).toBe(null);
  });

  it('ဖျော့မှု slider ချိန်လျှင် fillOpacity အတိအကျ ပို့သည် (ဂြိုဟ်တု မြင်ရန်)', async () => {
    const user = userEvent.setup();
    renderPanel();
    await user.click((await screen.findAllByRole('button', { name: 'ချိန်ညှိရန်' }))[0]);
    const slider = editForm().getByLabelText(/ဖျော့မှု/);
    // range input — jsdom တွင် keyboard arrow က အလုပ်မလုပ်သဖြင့် change event ဖြင့်
    fireEvent.change(slider, { target: { value: '0.35' } });
    expect(screen.getByText(/ဖျော့မှု.*35%/)).toBeTruthy(); // slider သည် ချက်ချင်း အကြိုပြ ပြောင်း
    await user.click(screen.getByRole('button', { name: 'သိမ်းမည်' }));
    await waitFor(() => expect(api.patch).toHaveBeenCalled());
    expect(api.patch.mock.calls[0][1].fillOpacity).toBeCloseTo(0.35, 5);
  });
});

// ============================================================
//  🎨 အုပ်စု တစ်ပြိုင်နက် — layer အားလုံး / အကွက် သာ / ရပ်ကွက် သာ
//  (layer တစ်ခုချင်း ဖွင့်၍ ချိန်ရသည့် အလုပ်ကို layer ၁၀ ခုအတွက် ၁၀ ကြိမ် လုပ်စရာ မလို)
// ============================================================
describe('QgisImportPanel — 🎨 အုပ်စု ချိန်ညှိမှု (bulk)', () => {
  it('buildBulkBody — "ထိ" မထားသည့် field များကို မပို့ (လက်ရှိ တန်ဖိုး ကျန်ရစ်ရန်)', () => {
    expect(buildBulkBody({ scope: 'all' })).toEqual({ scope: 'all' });
    expect(buildBulkBody({ scope: 'plot', fill: '#22c55e', fillOn: true, stroke: '#000000', strokeOn: false }))
      .toEqual({ scope: 'plot', fill: '#22c55e' });
    // ဖျော့မှု 0–100% → 0..1 · halo အထူ 0 → အရောင် ဖျက် (= နားလိုက် ပိတ်)
    expect(buildBulkBody({ scope: 'area', fillOpacity: 45, fillOpacityOn: true, haloWidth: 0, haloOn: true, haloColor: '#ffffff' }))
      .toEqual({ scope: 'area', fillOpacity: 0.45, haloWidth: 0, haloColor: '' });
    // အဖြည့် ပုံစံ — '' = မထိ · 'solid' = ပို့ (server က pattern ကို ဖျက်)
    expect(buildBulkBody({ scope: 'all', fillStyle: '' }).fillStyle).toBeUndefined();
    expect(buildBulkBody({ scope: 'all', fillStyle: 'solid' }).fillStyle).toBe('solid');
  });

  // 🎨 ရွေးချယ်မှု အရောင် — ရှာဖွေရေး (MapSearchBox) တွင် အကွက်ကို ဘောင်ခတ်သည့် အရောင်
  // (QGIS export ထဲ မပါသဖြင့် app ဘက်မှ — ဤ panel မှ — ချိန်ရသည်)
  it('🎨 selectColor — "ထိ" ထားမှ ပို့ · styleOfSet/bulk က လက်ရှိ တန်ဖိုး ယူသည်', () => {
    expect(buildBulkBody({ scope: 'all', selectColor: '#00ffff', selectColorOn: false }).selectColor).toBeUndefined();
    expect(buildBulkBody({ scope: 'area', selectColor: '#00ffff', selectColorOn: true }))
      .toEqual({ scope: 'area', selectColor: '#00ffff' });

    // styleOfSet — layer ၏ တန်ဖိုး · မရှိလျှင် ပုံသေ အနီ (input[type=color] အတွက် #rrggbb)
    expect(styleOfSet({ style: { selectColor: '#123456' } }).selectColor).toBe('#123456');
    expect(styleOfSet({ style: { selectColor: 'rgba(0,255,255,0.5)' } }).selectColor).toBe('#00ffff');
    expect(styleOfSet({ style: {} }).selectColor).toBe('#ea4335');
    expect(styleOfSet({}).selectColor).toBe('#ea4335');

    // အုပ်စု ဖောင် — scope ရွေးလျှင် လက်ရှိ တန်ဖိုးများ ဖြည့်ထားရမည် (ထပ် ရွေးစရာ မလို)
    expect(bulkFromScopeStyle('plot', [{ kind: 'plot', style: { selectColor: '#00ffff' } }]).selectColor).toBe('#00ffff');
  });

  // 🖋 နံပါတ် အထူ (font-weight) — QGIS export ထဲ မပါသဖြင့် app ဘက်မှ ချိန်သည်
  // (2026-10-08 တောင်းဆိုချက်) · '' = မူလ (CSS `.plot-label` 600 / `.plot-label-area` 800)
  it('🖋 labelWeight — "ထိ" ထားမှ ပို့ · မူလ ရွေးလျှင် null (= ဖျက် · CSS မူလ ပြန်ရောက်)', () => {
    expect(buildBulkBody({ scope: 'all', labelWeight: 700, labelWeightOn: false }).labelWeight).toBeUndefined();
    expect(buildBulkBody({ scope: 'plot', labelWeight: 700, labelWeightOn: true }))
      .toEqual({ scope: 'plot', labelWeight: 700 });
    expect(buildBulkBody({ scope: 'all', labelWeight: '', labelWeightOn: true })).toEqual({ scope: 'all', labelWeight: null });

    // styleOfSet — layer ၏ တန်ဖိုး · မရှိလျှင် '' (select တွင် မူလ ရွေးထားသည့် အတိုင်း)
    expect(styleOfSet({ style: { labelWeight: 700 } }).labelWeight).toBe(700);
    expect(styleOfSet({ style: {} }).labelWeight).toBe('');
    expect(styleOfSet({}).labelWeight).toBe('');
    expect(styleOfSet({ style: { labelWeight: 'bold' } }).labelWeight).toBe(''); // ကျပန်း → မရ

    // အုပ်စု ဖောင် — scope ရွေးလျှင် လက်ရှိ တန်ဖိုး ဖြည့်ထားရမည်
    expect(bulkFromScopeStyle('plot', [{ kind: 'plot', style: { labelWeight: 800 } }]).labelWeight).toBe(800);

    // UI တွင် ရွေးနိုင်သည့် အဆင့်များသည် parse/server တို့ လက်ခံသည့် စာရင်း အတွင်းသာ ဖြစ်ရမည်
    // ('' = မူလ — မပို့ပါ)
    for (const o of LABEL_WEIGHT_OPTIONS) {
      if (o.value === '') continue;
      expect(LABEL_WEIGHTS.includes(Number(o.value)), `UI option ${o.value} သည် LABEL_WEIGHTS ထဲ မရှိ`).toBe(true);
      expect(labelWeightOf(o.value)).toBe(Number(o.value));
    }
  });

  it('checkbox မထားဘဲ နှိပ်လျှင် သတိပေး — server သို့ မပို့', async () => {
    const user = userEvent.setup();
    renderPanel();
    await screen.findByText('Dagon Seikkan Grid 1');
    await user.click(screen.getByRole('button', { name: 'အားလုံး ချိန်ညှိမည်' }));
    expect(screen.getByText('အနည်းဆုံး တစ်ခု ရွေးပါ')).toBeTruthy();
    expect(api.patch).not.toHaveBeenCalled();
  });

  it('အကွက် layer များ သာ · အရောင် + အဖြည့် ပုံစံ ချိန် → PATCH /api/plots/style (scope ပါ)', async () => {
    const user = userEvent.setup();
    renderPanel();
    await screen.findByText('Dagon Seikkan Grid 1');
    fireEvent.change(screen.getByLabelText(/သက်ရောက်မည့် layer/), { target: { value: 'plot' } });
    await user.click(bulkCard().getByLabelText(/အကွက် အရောင်/)); // "ထိ" checkbox
    fireEvent.change(bulkCard().getByLabelText(/အဖြည့် ပုံစံ/), { target: { value: 'd3' } });
    await user.click(screen.getByRole('button', { name: 'အားလုံး ချိန်ညှိမည်' }));

    await waitFor(() => expect(api.patch).toHaveBeenCalled());
    const [path, body] = api.patch.mock.calls[0];
    expect(path).toBe('/api/plots/style');
    // 🎨 ဖောင် သည် ပုံသေ #22c55e မဟုတ်ဘဲ **ရွေးထားသည့် အကွက် layer ၏ လက်ရှိ အရောင်** (#00ff06)
    expect(body).toEqual({ scope: 'plot', fill: '#00ff06', fillStyle: 'd3' });
  });

  it('scope ရွေးလိုက်တိုင်း — ထို layer များ၏ လက်ရှိ အရောင်/ဖျော့မှု/နယ်နိမိတ် ကို ဖောင် ထဲ ဖြည့်သည်', async () => {
    renderPanel();
    await screen.findByText('Dagon Seikkan Grid 1');
    // ⚠️ label သည် "ထိ" checkbox ကို ပါ wrap ထားသဖြင့် input အမျိုးအစားဖြင့် ခွဲယူသည်
    const fill = () => bulkCard().getByLabelText(/အကွက် အရောင်/, { selector: 'input[type="color"]' });
    // default scope = အားလုံး → ပထမ layer (အကွက်) ၏ တန်ဖိုး
    expect(fill().value).toBe('#00ff06');
    // အားလုံး = အကွက် + ရပ်ကွက် (အရောင် မတူ) → တန်ဖိုး မတူသည်ဟု သတိပေး
    expect(bulkCard().getByText(/လက်ရှိ တန်ဖိုး မတူပါ/)).toBeTruthy();
    // 🟦 ရပ်ကွက် သာ ရွေးလျှင် — Ward layer ၏ အပြာ + ဖျော့မှု ပြောင်း (တစ်မျိုးတည်း => တန်ဖိုး တူ)
    fireEvent.change(screen.getByLabelText(/သက်ရောက်မည့် layer/), { target: { value: 'area' } });
    expect(fill().value).toBe('#1b9bff');
    expect(bulkCard().getByLabelText(/ဖျော့မှု/, { selector: 'input[type="range"]' }).value).toBe('67'); // rgba …0.6666 → 67%
    expect(bulkCard().getByText(/လက်ရှိ တန်ဖိုးများ ဖြည့်ထားသည်/)).toBeTruthy();
    // 🟥 အကွက် သာ — ပြန်လည် အကွက် အရောင် ဖြစ်သည် (scope ရွေးတိုင်း ဖောင် သည် ထို layer အတိုင်း)
    fireEvent.change(screen.getByLabelText(/သက်ရောက်မည့် layer/), { target: { value: 'plot' } });
    expect(fill().value).toBe('#00ff06');
  });

  it('bulkFromScopeStyle — scope အလိုက် လက်ရှိ တန်ဖိုး + မတူသည့် field များကို မှတ်သည်', () => {
    const sets = [
      { id: 'a', kind: 'plot', label: 'A', style: { fill: '#ff0000', fillOpacity: 0.66, stroke: '#ffffff', weight: 1 } },
      { id: 'b', kind: 'area', label: 'B', style: { fill: 'rgba(27,155,255,0.5)', stroke: '#0b5fa5', weight: 2 } },
    ];
    const plot = bulkFromScopeStyle('plot', sets);
    expect(plot.fill).toBe('#ff0000');
    expect(plot.fillOpacity).toBe(66);
    expect(plot.mixed).toEqual([]); // အကွက် layer တစ်ခုတည်း
    const area = bulkFromScopeStyle('area', sets);
    expect(area.fill).toBe('#1b9bff'); // rgba → hex
    expect(area.fillOpacity).toBe(50); // rgba alpha
    const all = bulkFromScopeStyle('all', sets);
    expect(all.fill).toBe('#ff0000'); // ပထမ layer ကို ပြ
    expect(all.mixed).toContain('fill');
    expect(all.mixed).toContain('stroke');
    expect(all.mixed).not.toContain('labelPx'); // နှစ်ခုလုံး default (13) => မတူပါ
    expect(bulkFromScopeStyle('plot', [])).toBe(null);
  });

  it('"ချိန်ညှိရန်" နှိပ်လျှင် — ထို layer ၏ **အောက်တွင် တိုက်ရိုက်** ဖောင် ပေါ်သည် (သီးသန့် ကတ် မဟုတ်)', async () => {
    const user = userEvent.setup();
    renderPanel();
    const rows = await screen.findAllByRole('row');
    const target = rows.find((r) => r.textContent.includes('Dagon Seikkan Grid 1'));
    await user.click(within(target).getByRole('button', { name: 'ချိန်ညှိရန်' }));
    const inline = document.querySelector('.qgis-edit-inline');
    const editRow = inline.closest('tr');
    // ဖောင် သည် နှိပ်လိုက်သည့် layer ၏ row နောက် **ချက်ချင်း** ရှိသည်
    expect(editRow.previousElementSibling.textContent).toContain('Dagon Seikkan Grid 1');
    // ဖောင် သည် ဇယား အတွင်း (layer စာရင်း ကတ်) တွင် ရှိသည် — စာမျက်နှာ အောက် ကတ် မဟုတ်
    expect(editRow.closest('table')).toBeTruthy();
    expect(editForm().getByText(/Layer ချိန်ညှိရန်/)).toBeTruthy();
    expect(target.className).toContain('qgis-row-editing');
    expect(within(target).getByRole('button', { name: 'ချိန်ညှိရန်' }).getAttribute('aria-expanded')).toBe('true');
    // ထပ်နှိပ် (toggle) → ဖောင် ပြန်ပိတ် ("မလုပ်တော့ပါ" ကို ရှာရ မလို)
    await user.click(within(target).getByRole('button', { name: 'ချိန်ညှိရန်' }));
    expect(document.querySelector('.qgis-edit-inline')).toBe(null);
  });

  // ============================================================
  //  🟦🟥 Ward (ရပ်ကွက်) နှင့် အကွက် ခွဲထားခြင်း
  //  ပြဿနာ — scope "layer အားလုံး" ဖြင့် အနီ ချိန်လျှင် ရပ်ကွက် layer များပါ အနီ
  //  ဖြစ်သွား၍ Ward နှင့် အကွက် ခွဲမရတော့ပါ — ထို့ကြောင့် (၁) scope ကို 🟥/🟦 ခွဲပြ
  //  (၂) တကယ် သက်ရောက်မည့် layer အမည် ပြ (၃) scope=all + အရောင် ထိလျှင် သတိပေး
  //  (၄) တစ်ချက် နှိပ်၍ ခွဲထားသည့် preset (အကွက် = အနီ solid · ရပ်ကွက် = အပြာ မျဉ်းစောင်း)
  // ============================================================
  it('scope select တွင် 🟥 အကွက် / 🟦 ရပ်ကွက် ခွဲပြ · သက်ရောက်မည့် layer အမည်များ ပြသည်', async () => {
    renderPanel();
    await screen.findByText('Dagon Seikkan Grid 1');
    const opts = [...screen.getByLabelText(/သက်ရောက်မည့် layer/).querySelectorAll('option')].map((o) => o.textContent);
    expect(opts[0]).toContain('🟥 အကွက် layer များ (1)');
    expect(opts[1]).toContain('🟦 ရပ်ကွက် (Ward) layer များ (1)');
    expect(opts[2]).toContain('layer အားလုံး (2)');
    // default scope = အားလုံး → layer နှစ်ခုလုံး အမည် ပေါ်သည် (ဘယ်ဟာ ပြောင်းမည် ရှင်းရန်)
    const hint = bulkCard().getByText(/သက်ရောက်မည့်:/);
    expect(hint.textContent).toContain('🟥 Dagon Seikkan Grid 1');
    expect(hint.textContent).toContain('🟦 Wards_2');
    // scope ကို အကွက် သာ ပြောင်းလျှင် ရပ်ကွက် အမည် ပျောက်
    fireEvent.change(screen.getByLabelText(/သက်ရောက်မည့် layer/), { target: { value: 'plot' } });
    expect(bulkCard().getByText(/သက်ရောက်မည့်:/).textContent).not.toContain('Wards_2');
  });

  it('scope = layer အားလုံး + အရောင် ထိသည် → ရပ်ကွက်ပါ ပြောင်းမည် သတိပေးချက် ပေါ်/ပျောက်', async () => {
    const user = userEvent.setup();
    renderPanel();
    await screen.findByText('Dagon Seikkan Grid 1');
    expect(screen.queryByText(/ဤအရောင်\/ပုံစံသည် ရပ်ကွက်/)).toBeNull();
    await user.click(bulkCard().getByLabelText(/အကွက် အရောင်/)); // "ထိ" checkbox
    expect(screen.getByText(/ဤအရောင်\/ပုံစံသည် ရပ်ကွက်/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/သက်ရောက်မည့် layer/), { target: { value: 'plot' } });
    expect(screen.queryByText(/ဤအရောင်\/ပုံစံသည် ရပ်ကွက်/)).toBeNull();
  });

  it('🟦 ရပ်ကွက် preset → scope area + အပြာ solid ဖျော့ (hatch မသုံး — အကွက်ဘောင်လို မမြင်ရရန်)', async () => {
    const user = userEvent.setup();
    renderPanel();
    await screen.findByText('Dagon Seikkan Grid 1');
    await user.click(screen.getByRole('button', { name: /ရပ်ကွက် — အပြာ/ }));
    await waitFor(() => expect(api.patch).toHaveBeenCalled());
    const [path, body] = api.patch.mock.calls[0];    expect(path).toBe('/api/plots/style');
    expect(body).toEqual({ scope: 'area', ...STYLE_PRESETS.area });
    // hatch/dense သုံးလျှင် Ward အတွင်း အကွက်ဘောင် လို block များ မြင်ရသဖြင့် solid သာ
    expect(body.fillStyle).toBe('solid');
    expect(body.fill).toBe('#1b9bff');
    // 🌍 ဂြိုဟ်တု မြေပုံပေါ်တွင် စမ်းကြည့်၍ ညှိထားသည့် ဖျော့မှု/နယ်နိမိတ် —
    // ဖျော့မှု 30% (ဂြိုဟ်တု အသေးစိတ် မြင်ရဆဲ) · အလင်း အပြာ #0ea5e9 · ထူ 3
    expect(body.fillOpacity).toBe(0.3);
    expect(body.stroke).toBe('#0ea5e9');
    expect(body.weight).toBe(3);
    // အနက် ရောင် အပြာ (#0b5fa5) သည် ဂြိုဟ်တု၏ တောင်/အရိပ် ပေါ်တွင် မမြင်ရသလောက် ဖြစ်ခဲ့သည်
    expect(body.stroke).not.toBe('#0b5fa5');
    await waitFor(() => expect(screen.getByText(/ရပ်ကွက် \(Ward\) — ခွဲထားသည့် ပုံစံ ပြန်သတ်မှတ်ပြီး/)).toBeTruthy());
  });

  it('🟥 အကွက် preset → scope plot + အနီ solid', async () => {
    const user = userEvent.setup();
    renderPanel();
    await screen.findByText('Dagon Seikkan Grid 1');
    await user.click(screen.getByRole('button', { name: /အကွက် — အနီ/ }));
    await waitFor(() => expect(api.patch).toHaveBeenCalled());
    const [path, body] = api.patch.mock.calls[0];
    expect(path).toBe('/api/plots/style');
    expect(body).toEqual({ scope: 'plot', ...STYLE_PRESETS.plot });
    expect(body.fill).toBe('#ff0000');
    expect(body.fillStyle).toBe('solid');
  });

  it('layer စာရင်း ရှိမှသာ အုပ်စု ကတ် ပေါ်သည် (layer မရှိလျှင် မပေါ်)', async () => {
    api.get.mockResolvedValue({ sets: [] });
    renderPanel();
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    expect(screen.queryByText('အားလုံးကို တစ်နေရာတည်းမှ ချိန်ညှိရန်')).toBeNull();
  });
});

// ============================================================
//  🖱 Drag & drop — ဖိုဒါ/zip ကို ဆွဲထည့်ခြင်း (OS permission dialog မပေါ်ရန်)
//  webkitdirectory picker သည် Chrome တွင် "Upload 54 files to this site?" မေးသဖြင့်
//  folder drop ကို အဓိက လမ်းကြောင်း အဖြစ် ထည့်သည် — prompt လုံးဝ မပေါ်။
// ============================================================
describe('QgisImportPanel — partsFromDrop (entry traversal)', () => {
  it('ဖိုဒါ drop — recursive ဖတ်၍ parts (field=files · relative path အပါ) ပြန်သည်', async () => {
    const layersJs = new File(['x'], 'layers.js');
    const w2Js = new File(['y'], 'Wards_2.js');
    const items = [dirEntry('qgis2web_2026_09_25', [fileEntry('index.html', layersJs), dirEntry('layers', [fileEntry('Wards_2.js', w2Js)])])]
      .map((entry) => ({ webkitGetAsEntry: () => entry }));
    const parts = await partsFromDrop(items);
    expect(parts).toEqual([
      ['files', layersJs, 'qgis2web_2026_09_25/index.html'],
      ['files', w2Js, 'qgis2web_2026_09_25/layers/Wards_2.js'],
    ]);
  });

  it('zip ဖိုင် တစ်ခုတည်း drop — field `file` (zip path) ဖြစ်သည်', async () => {
    const zip = new File(['z'], 'export.zip');
    const parts = await partsFromDrop([{ webkitGetAsEntry: () => fileEntry('export.zip', zip) }]);
    expect(parts).toEqual([['files', zip, 'export.zip']]);
  });

  it('entry မပေးသည့် browser — getAsFile ဖြင့် ကုစား (webkitRelativePath အပါ)', async () => {
    const f = new File(['a'], 'data.json');
    Object.defineProperty(f, 'webkitRelativePath', { value: 'exp/data.json' });
    const parts = await partsFromDrop([{ webkitGetAsEntry: undefined, getAsFile: () => f }]);
    expect(parts).toEqual([['files', f, 'exp/data.json']]);
  });
});

describe('QgisImportPanel — filterParts (လိုသည့် ဖိုင်များသာ)', () => {
  const P = (path, name = path.split('/').pop()) => ['files', new File(['x'], name), path];

  it('layers/data/styles + index.html + qgis2web.css ကိုသာ ထား — ပုံ/webfont ချန်', () => {
    const keep = [
      P('exp/layers/layers.js'),
      P('exp/layers/Wards_2.js'),
      P('exp/data/Dagon_0.geojson'),
      P('exp/styles/pref.js'),
      P('exp/index.html'),
      P('exp/css/qgis2web.css'),
    ];
    expect(keep.length).toBeGreaterThan(0);
    const drop = [P('exp/images/marker.png'), P('exp/webfonts/fa.woff2'), P('exp/js/OL.x'), P('exp/readme.txt')];
    expect(filterParts([...keep, ...drop]).map((p) => p[2])).toEqual(keep.map((p) => p[2]));
  });

  it('စံ ဖိုဒါ မတွေ့လျှင် geojson/json ရိုးရိုး (js/css/img ဖိုဒါ အပြင်) ကို အစား ယူသည်', () => {
    const parts = [P('exp/plot_A.geojson'), P('exp/plot_B.json'), P('exp/js/OL.js'), P('exp/images/m.png')];
    expect(filterParts(parts).map((p) => p[1].name)).toEqual(['plot_A.geojson', 'plot_B.json']);
  });

  it('လိုသည့် ဖိုင် မရှိလျှင် ဗလာ — component က သတိပေး စာသား ပြမည်', () => {
    expect(filterParts([P('exp/images/m.png')])).toEqual([]);
  });
});

describe('QgisImportPanel — 🗺 import မှတ်တမ်း + rollback', () => {
  it('မှတ်တမ်း card — အချိန်/တင်သူ/export/layer အရေအတွက် ပြသည်', async () => {
    renderPanel();
    await screen.findByText('Dagon Seikkan Grid 1');
    expect(screen.getByText('Import မှတ်တမ်း — ပြန်ရနိုင်သည့် snapshot များ')).toBeTruthy();
    expect(screen.getAllByText('admin').length).toBe(2); // မှတ်တမ်း ၂ ကြောင်းလုံး — admin က တင်
    expect(screen.getAllByText('qgis2web_2026_09_27-10_00_00').length).toBe(2);
    // layer ids — စာရင်း ၂ ကြောင်းလုံး ပါ (join(' · '))
    expect(screen.getAllByText(/wards-2-area · dagonseikkangrid-1/).length).toBe(2);
    // rollback ရနိုင်သေးသည့် row တွင် ခလုတ် · ပြန်ပြီးသား row တွင် "snapshot ကုန်ပြီ"
    expect(screen.getByRole('button', { name: /ပြန်ရန်/ })).toBeTruthy();
    expect(screen.getByText('snapshot ကုန်ပြီ')).toBeTruthy();
  });

  it('rollback ခလုတ် — confirm (ပြန်ရမည့် အရေအတွက် အပါ) → POST → စာရင်း refresh', async () => {
    api.post.mockResolvedValue({ ok: true, restored: 1, to: 7 });
    const user = userEvent.setup();
    renderPanel();
    await screen.findByText('Dagon Seikkan Grid 1');
    await user.click(screen.getByRole('button', { name: /ပြန်ရန်/ }));
    // confirm dialog — message ထဲ ပြန်ရမည့် အရေအတွက် + single-use သတိပေးချက်
    expect(await screen.findByText('Import မတိုင်မီ အခြေအနေ ပြန်ရန်')).toBeTruthy();
    // message သည် <p> တစ်ခုလုံး ထဲ ရှိ — ပြန်ရမည့် အရေအတွက် + single-use သတိပေးချက် အပါ
    const msg = document.body.textContent;
    expect(msg).toMatch(/ပြန်ရမည့် 1 layer · 100 အကွက်/);
    expect(msg).toMatch(/တစ်ခါသုံးသာ/);
    await user.click(screen.getByRole('button', { name: 'ပြန်မည်' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/plots/import-log/7/rollback', {}));
    // ပြီးလျှင် စာရင်း ပြန်ဖတ် (import-log GET ထပ်ခေါ်)
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/api/plots/import-log'));
  });

  it('🗑 Import မှတ်တမ်း တစ်ခုချင်း ဖျက် — DELETE ပို့ · စာရင်း ပြန်ဖတ်', async () => {
    const user = userEvent.setup();
    renderPanel();
    await screen.findByText('Dagon Seikkan Grid 1');
    const delBtns = await screen.findAllByRole('button', { name: /🗑/ });
    expect(delBtns.length).toBe(2); // မှတ်တမ်း ၂ ခု — တစ်ခုချင်း ဖျက်နိုင်
    await user.click(delBtns[0]);
    expect(await screen.findByText('Import မှတ်တမ်း ဖျက်ရန်')).toBeTruthy();
    expect(document.body.textContent).toMatch(/snapshot ပါ ပျက်သွားမည်/);
    await user.click(screen.getByRole('button', { name: 'ဖျက်မည်' }));
    await waitFor(() => expect(api.del).toHaveBeenCalledWith('/api/plots/import-log/7'));
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/api/plots/import-log'));
  });

  it('ဖျက်ခြင်း ငြင်းလျှင် DELETE မ ပို့', async () => {
    const user = userEvent.setup();
    renderPanel();
    await screen.findByText('Dagon Seikkan Grid 1');
    const delBtns = await screen.findAllByRole('button', { name: /🗑/ });
    await user.click(delBtns[1]); // ဒုတိယ မှတ်တမ်း (id 6)
    await screen.findByText('Import မှတ်တမ်း ဖျက်ရန်');
    await user.click(screen.getByRole('button', { name: 'မလုပ်တော့ပါ' }));
    expect(api.del).not.toHaveBeenCalled();
  });

  it('rollback ငြင်းလျှင် POST မပို့', async () => {
    const user = userEvent.setup();
    renderPanel();
    await screen.findByText('Dagon Seikkan Grid 1');
    await user.click(screen.getByRole('button', { name: /ပြန်ရန်/ }));
    await screen.findByText('Import မတိုင်မီ အခြေအနေ ပြန်ရန်');
    await user.click(screen.getByRole('button', { name: 'မလုပ်တော့ပါ' }));
    expect(api.post).not.toHaveBeenCalled();
  });
});

describe('QgisImportPanel — 🖱 drop zone UX', () => {
  it('drop zone ပေါ်သည် — ခွင့်ပြုချက် မလို စာသား အပါ (modern hint)', async () => {
    renderPanel();
    await screen.findByText('Dagon Seikkan Grid 1');
    expect(dropzone()).toBeTruthy();
    expect(screen.getByText('ဆွဲထည့်လျှင် ခွင့်ပြုချက် မေးမည် မဟုတ်ပါ · zip ဖိုင်ဖြင့် အမြန်ဆုံး · လိုအပ်သော ဖိုင်များသာ တင်သွင်းမည်')).toBeTruthy();
  });

  it('📦 zip/drag-drop သည် အဓိက — drop zone အတွင်း btn-primary btn-lg ခလုတ် · ဖိုဒါ ခလုတ်က သေးငယ် (2026-10-07)', async () => {
    renderPanel();
    await screen.findByText('Dagon Seikkan Grid 1');
    // ၁။ zip ခလုတ်သည် drop zone **အတွင်း**၌ ကြီးမားသည့် primary ခလုတ်
    const zipBtn = screen.getByRole('button', { name: /zip ဖိုင် တင်ရန်/ });
    expect(dropzone().contains(zipBtn)).toBe(true);
    expect(zipBtn.className).toContain('btn-primary');
    expect(zipBtn.className).toContain('btn-lg');
    expect(zipBtn.className).toContain('qgis-dropzone-pick');
    // ၂။ ဖိုဒါ ခလုတ်သည် drop zone အပြင်ဘက်၌ သေးငယ်သည့် စာသားခလုတ် (btn-* မဟုတ် · btn-sm ထက်ပါ သေး)
    const dirBtn = folderPick();
    expect(dropzone().contains(dirBtn)).toBe(false);
    expect(dirBtn.className).toBe('qgis-folder-mini');
    expect(dirBtn.closest('.qgis-folder-line')).toBeTruthy();
    // ၃။ အညွှန်း စာသားက zip ကို ဦးစားပေး ဖော်ပြသည်
    expect(screen.getByText(/zip ဖိုင်ဖြင့် ဆွဲထည့်ခြင်းက အတိုဆုံး လမ်း/)).toBeTruthy();
  });

  it('drop zone နေရာ ကို နှိပ်လျှင် zip picker ဖွင့် · အတွင်း ခလုတ် နှိပ်လျှင် တစ်ခါသာ (bubble မပြန်)', async () => {
    renderPanel();
    await screen.findByText('Dagon Seikkan Grid 1');
    const zipInput = document.querySelector('input[type="file"][accept=".zip"]');
    const spy = vi.spyOn(zipInput, 'click');
    await userEvent.setup().click(dropzone());
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockClear();
    await userEvent.setup().click(screen.getByRole('button', { name: /zip ဖိုင် တင်ရန်/ }));
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('ဖိုဒါ drop → စစ်ထုတ်ပြီး ဖိုင်များဖြင့် preview (dry=1) — session manifest အား relative path အတိုင်း', async () => {
    renderPanel();
    await screen.findByText('Dagon Seikkan Grid 1');
    const layersJs = new File(['x'], 'layers.js');
    const img = new File(['i'], 'm.png');
    fireEvent(dropzone(), dropEvent([dirEntry('exp', [
      dirEntry('layers', [fileEntry('layers.js', layersJs)]),
      fileEntry('m.png', img),
    ])]));
    await waitFor(() => expect(commitCalls.length).toBe(1));
    const manifest = api.post.mock.calls.find((c) => c[0] === '/api/plots/import/session')[1];
    expect(manifest.kind).toBe('files');
    expect(manifest.parts.length).toBe(1); // ပုံ (m.png) စစ်ထုတ်ပြီး — ဖိုင် တစ်ခုသာ
    // အပိုင်း တင်ချိန် filename သည် relative path (server က ဖိုဒါ ဖွဲ့စည်းပုံ ဖတ်ရန် လို)
    expect(partCalls[0].fields.files.map((f) => f.name)).toEqual(['exp/layers/layers.js']);
    expect(commitCalls[0].body.dry).toBe('1'); // အကြိုပြ သာ — DB မထိ
  });

  it('zip တစ်ခုတည်း drop → 4MB အပိုင်းများ (`chunk`) ဖြင့် တင် · preview (dry=1)', async () => {
    renderPanel();
    await screen.findByText('Dagon Seikkan Grid 1');
    fireEvent(dropzone(), dropEvent([fileEntry('export.zip', new File(['z'], 'export.zip'))]));
    await waitFor(() => expect(commitCalls.length).toBe(1));
    const manifest = api.post.mock.calls.find((c) => c[0] === '/api/plots/import/session')[1];
    expect(manifest.kind).toBe('zip');
    expect(manifest.name).toBe('export.zip');
    expect(manifest.parts.length).toBe(1); // ၁ byte → အပိုင်း တစ်ခု
    expect(partCalls[0].fields.chunk.blob.size).toBe(1);
    expect(commitCalls[0].body.dry).toBe('1');
  });

  it('zip ကြီး (10MB) → 4MB အပိုင်း ၃ ခု (resume ရနိုင်ရန် အပိုင်းလိုက် ဖြတ်သည်)', async () => {
    renderPanel();
    await screen.findByText('Dagon Seikkan Grid 1');
    const big = new File([new Uint8Array(10 * 1024 * 1024)], 'big.zip');
    fireEvent(dropzone(), dropEvent([fileEntry('big.zip', big)]));
    await waitFor(() => expect(commitCalls.length).toBe(1));
    const manifest = api.post.mock.calls.find((c) => c[0] === '/api/plots/import/session')[1];
    expect(manifest.parts.map((p) => p.size)).toEqual([4194304, 4194304, 2097152]);
    expect(partCalls.map((c) => c.index)).toEqual([0, 1, 2]);
  });

  it('⚠️ drop လိုက်သည့် ဖိုဒါ/ဖိုင်ကို ဖတ်၍ မရလျှင် **တိတ်ဆိတ်စွာ မရပ်ရ** — အကြောင်းရင်း ပြ · upload မပို့', async () => {
    // ⚠️ မူလ bug — ဖတ်မရလျှင် `if (!all.length) return;` ဖြင့် တိတ်ဆိတ်စွာ ရပ်သဖြင့်
    // အသုံးပြုသူက "ဖိုဒါ တင်တာ မရဘူး" ဟု ထင်ရသည် (ဘာ သတိပေးချက်မှ မပေါ်)
    const unreadable = { isFile: true, isDirectory: false, name: 'x', file: (_cb, err) => err(new Error('read failed')) };
    renderPanel();
    await screen.findByText('Dagon Seikkan Grid 1');
    fireEvent(dropzone(), dropEvent([unreadable]));
    // ⚠️ စာသားသည် ⚠️ prefix span နှင့် text node အဖြစ် ခွဲထားသဖြင့် role=alert ၏ textContent ကို စစ်သည်
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('ဖိုဒါ/ဖိုင်ကို ဖတ်၍ မရပါ');
    expect(api.uploadFields).not.toHaveBeenCalled();
  });

  it('🎨 export အရောင် နှိုင်းယှဉ်ချက် — ယခင် layer ၏ အရောင် နှင့် ကွာခြားမှုကို ပြ (2026-11-12)', async () => {
    previewPayload = {
      export: 'exp', plots: 0, warnings: [],
      sets: [{
        id: layerSet.id, kind: 'plot', label: 'Dagon Seikkan Grid 1', count: 386,
        // ယခင် layer က အစိမ်း (rgba(0,255,6,1)) — export အသစ်က အနီ
        style: { fill: '#ff0000', stroke: 'rgba(21,150,21,1.0)', weight: 1, labelColor: '#323232' },
      }],
    };
    renderPanel();
    await screen.findByText('Dagon Seikkan Grid 1');
    fireEvent(dropzone(), dropEvent([fileEntry('export.zip', new File(['z'], 'export.zip'))]));
    await screen.findByText('အကြိုပြ — သွင်းမည့် layer များ');
    // ခေါင်းစဉ် + အနှစ်ချုပ် (ကိုက်ညီ 0 · ပြောင်းလဲ 1)
    expect(screen.getByText(/Export အရောင် နှိုင်းယှဉ်ချက်/)).toBeTruthy();
    expect(document.body.textContent).toMatch(/ကိုက်ညီ 0 . ပြောင်းလဲ 1/);
    // field အလိုက် ယခင် → အသစ် (အရောင် ကုဒ်များ ပါ)
    const body = document.body.textContent;
    expect(body).toMatch(/အဖြည့် အရောင်/);
    expect(body).toMatch(/#00ff06/);
    expect(body).toMatch(/#ff0000/);
  });

  it('လိုသည့် ဖိုင် မပါသည့် drop → upload **မပို့** · သတိပေး စာသား', async () => {
    renderPanel();
    await screen.findByText('Dagon Seikkan Grid 1');
    fireEvent(dropzone(), dropEvent([fileEntry('readme.txt', new File(['x'], 'readme.txt'))]));
    // ⚠️ prefix က text node ခွဲထားသဖြင့် substring စစ်
    await waitFor(() => expect(screen.getByText(/layers\/styles ဖိုင် မတွေ့ပါ/)).toBeTruthy());
    expect(api.uploadFields).not.toHaveBeenCalled();
    expect(commitCalls.length).toBe(0);
  });

  it('📤 တင်နေစဉ် progress bar — အဆင့် label + % + အပိုင်း အရေအတွက် ပြ ပြီးလျှင် ပျောက်', async () => {
    let cb = null;
    let finish = null;
    // onProgress + resolve နှစ်ခုလုံး capture — test က အချိန် အပြည့်အဝ ထိန်းနိုင်ရန် (race ရှောင်)
    api.uploadFields.mockImplementation((_p, _f, onProgress) => new Promise((resolve) => {
      cb = onProgress;
      finish = () => resolve({ ok: true, session: {} });
    }));
    renderPanel();
    await screen.findByText('Dagon Seikkan Grid 1');
    fireEvent(dropzone(), dropEvent([fileEntry('export.zip', new File([new Uint8Array(8)], 'export.zip'))]));
    await waitFor(() => expect(screen.getByRole('progressbar')).toBeTruthy());
    expect(screen.getByText('QGIS ဖိုင်များ တင်နေသည်…')).toBeTruthy();
    expect(screen.getByText(/အပိုင်း 1\/1/)).toBeTruthy();
    // bytes တင်နေစဉ် — % တက် (အပိုင်း အရွယ်အစား အလိုက် ခန့်မှန်း)
    // cb သည် component ပြင်ပမှ ခေါ်သည့် callback — act() ဖြင့် flush လုပ်မှ React state update မြင်ရမည်
    act(() => cb({ loaded: 4, total: 8, pct: 50 }));
    expect(screen.getByText('50%')).toBeTruthy();
    finish(); // အပိုင်း အားလုံး ရောက် — preview ပြန်လာ၍ bar ပျောက်ရမည်
    await waitFor(() => expect(screen.queryByRole('progressbar')).toBeNull());
    expect(await screen.findByText('အကြိုပြ — သွင်းမည့် layer များ')).toBeTruthy();
  });

  it('📤 apply (အမှန် သွင်း) — "ဒေတာဘေ့စ် သိမ်းနေသည်…" label ပြ · ⭐ ဖိုင် **ပြန်မတင်**', async () => {
    let finishApply = null;
    let applyBody = null;
    const base = api.post.getMockImplementation();
    // အမှန် သွင်းခြင်း (dry မပါ) — server က DB ထဲ သိမ်းနေစဉ် ကြာသည်ဟု တု
    api.post.mockImplementation((path, body, opts) => {
      if (/\/import\/session\/[^/]+\/commit$/.test(path) && String(body?.dry || '') !== '1') {
        applyBody = body;
        return new Promise((resolve) => { finishApply = () => resolve({ ok: true, plots: 5, sets: [] }); });
      }
      return base(path, body, opts);
    });
    const user = userEvent.setup();
    renderPanel();
    await screen.findByText('Dagon Seikkan Grid 1');
    fireEvent(dropzone(), dropEvent([fileEntry('export.zip', new File(['z'], 'export.zip'))]));
    await screen.findByText('အကြိုပြ — သွင်းမည့် layer များ');
    const partsBefore = partCalls.length;
    await user.click(screen.getByRole('button', { name: 'မြေပုံပေါ် သွင်းမည်' }));
    await waitFor(() => expect(screen.getByRole('progressbar')).toBeTruthy());
    expect(screen.getByText('ဒေတာဘေ့စ် သိမ်းနေသည်…')).toBeTruthy();
    // ⭐ အကြိုပြ ပြီးနောက် သွင်းချိန်တွင် အပိုင်း ထပ်မတင် — တင်ပြီးသားကို ဆာဗာမှ စုသည် (resume အနှစ်သာရ)
    expect(partCalls.length).toBe(partsBefore);
    finishApply();
    await waitFor(() => expect(screen.queryByRole('progressbar')).toBeNull());
    expect(screen.getByText(/တင်သွင်းပြီး/)).toBeTruthy();
    expect(applyBody.dry).toBeUndefined(); // အမှန် သွင်း (dry=1 မပါ)
  });

  // 🎨 အရောင် ရွေးချယ်မှု — အသစ် တင်လျှင် APP ချိန်ထားသည့် အရောင် ဆက်သုံး (ပုံသေ) · QGIS အရောင် ရွေးလျှင်
  // styleFrom='qgis' ပို့သည် (2026-10-06 တောင်းဆိုချက် — "QGIS က အနီ · APP မှာ အပြာ ဆို အပြာအတိုင်း")
  it('🎨 အကြိုပြ — အရောင် ရွေးချယ်မှု (APP/QGIS) — styleFrom ပို့ · APP badge ပြသည်', async () => {
    previewPayload = {
      export: 'exp', plots: 0, warnings: [],
      sets: [{
        id: 'dagonseikkangrid-1', kind: 'plot', label: 'Dagon Seikkan Grid 1', count: 386,
        style: { fill: '#2563eb' }, styleKept: true, // server က APP style ဆက်သုံးမည်ကို ပြန်ပြသည်
        zoomKept: true, // 🔍 server က APP zoom ဆက်သုံးမည်ကိုလည်း ပြန်ပြသည် (2026-10-07)
      }],
    };
    const user = userEvent.setup();
    renderPanel();
    await screen.findByText('Dagon Seikkan Grid 1');
    fireEvent(dropzone(), dropEvent([fileEntry('export.zip', new File(['z'], 'export.zip'))]));
    await screen.findByText('အကြိုပြ — သွင်းမည့် layer များ');

    // ပုံသေ — APP ချိန်ထားသည့် အရောင် ဆက်သုံး (aria-checked=true) · dry commit တွင်လည်း styleFrom=app
    const appOpt = screen.getByRole('radio', { name: /APP ချိန်ထားသည့် အရောင်/ });
    expect(appOpt.getAttribute('aria-checked')).toBe('true');
    expect(commitCalls[0].body.styleFrom).toBe('app');
    // 🔍 zoom radio group — ပုံသေ APP zoom ဆက်သုံး · dry commit တွင် zoomFrom=app ပါရမည်
    expect(screen.getByRole('radio', { name: /APP ချိန်ထားသည့် Zoom/ }).getAttribute('aria-checked')).toBe('true');
    expect(commitCalls[0].body.zoomFrom).toBe('app');
    // badge — ဤ layer ၏ အရောင်/zoom ကို APP မှ ချိန်ထားသည့်အတိုင်း ဆက်သုံးမည်
    expect(screen.getByText(/APP အရောင်/)).toBeTruthy();
    expect(screen.getByText(/APP Zoom/)).toBeTruthy();

    // QGIS ရွေးလျှင် aria-checked လဲသည် · **အကြိုပြ ဇယားကို ချက်ချင်း ပြန်တွက်** (dry · styleFrom='qgis')
    // — ရွေးချယ်မှု နှင့် ဇယား အရောင် ကိုက်ညီစေရန် (2026-11-12)
    await user.click(screen.getByRole('radio', { name: /QGIS အရောင် အသုံးပြုမည်/ }));
    expect(screen.getByRole('radio', { name: /QGIS အရောင် အသုံးပြုမည်/ }).getAttribute('aria-checked')).toBe('true');
    expect(appOpt.getAttribute('aria-checked')).toBe('false');
    await waitFor(() => expect(commitCalls.length).toBe(2));
    expect(commitCalls[1].body.styleFrom).toBe('qgis');
    expect(commitCalls[1].body.dry).toBe('1'); // FormData — '1'
    // 🔍 zoom radio — သီးခြား ရွေးသည် (styleFrom မထိ) — ဇယား ပြန်တွက် · zoomFrom='qgis'
    await user.click(screen.getByRole('radio', { name: /QGIS Zoom အသုံးပြုမည်/ }));
    await waitFor(() => expect(commitCalls.length).toBe(3));
    expect(commitCalls[2].body).toMatchObject({ styleFrom: 'qgis', zoomFrom: 'qgis', dry: '1' });
    await user.click(screen.getByRole('button', { name: 'မြေပုံပေါ် သွင်းမည်' }));
    await waitFor(() => expect(commitCalls.length).toBe(4));
    const apply = commitCalls[3].body;
    expect(apply.styleFrom).toBe('qgis');
    expect(apply.zoomFrom).toBe('qgis'); // 🔍 zoom radio ကို သီးခြား ရွေးလျှင် ပို့သည် (2026-10-07)
    expect(apply.dry).toBeUndefined(); // dry မပါ — အမှန် သွင်းသည်
  });
});

// ============================================================
//  📡 အင်တာနက် ပြတ်ကျသွားလျှင် **ကျန်သည့် အပိုင်းများသာ** ပြန်တင် (resume — 2026-10-07 တောင်းဆိုချက်)
//   · ပြတ်ကျချိန်တွင် တင်ပြီးသား အပိုင်းများသည် ဆာဗာပေါ်တွင် ကျန်နေသည် — ဖိုင် ပြန်ရွေးစရာ မလို
//   · "ပြန်စမည်" နှိပ်လျှင် တင်ပြီးသားများကို ကျော်၍ ကျန်သည့် အပိုင်းများသာ တင်
//   · "အစမှ ပြန်စမည်" က session ကို ဖျက်၍ အစမှ တင်
// ============================================================
describe('QgisImportPanel — 📡 ပြတ်ကျမှုမှ ပြန်စခြင်း (resume)', () => {
  /** 10MB zip → 4MB အပိုင်း ၃ ခု (0 · 1 · 2) */
  const bigZip = () => new File([new Uint8Array(10 * 1024 * 1024)], 'big.zip');
  const resumeBox = () => screen.queryByText(/အင်တာနက် ပြတ်ကျသွားသည်/);

  it('အပိုင်း တစ်ခုတွင် ကွန်နက် ပြတ်လျှင် — resume အကွက် + "ပြန်စမည်" · နှိပ်လျှင် ကျန်သည့် အပိုင်းများသာ တင်', async () => {
    failParts.add(1); // အပိုင်း ၂ (index 1) တွင် ပြတ်
    const user = userEvent.setup();
    renderPanel();
    await screen.findByText('Dagon Seikkan Grid 1');
    fireEvent(dropzone(), dropEvent([fileEntry('big.zip', bigZip())]));

    // အပိုင်း 0 ရောက် · အပိုင်း 1 သုံးကြိမ် ကြိုးစားပြီး ဆက်မရ → resume အကွက် ပေါ်သည် (preview မပေါ်)
    await waitFor(() => expect(resumeBox()).toBeTruthy());
    expect(screen.queryByText('အကြိုပြ — သွင်းမည့် layer များ')).toBeNull();
    expect(partCalls.filter((c) => c.index === 0).length).toBe(1); // တင်ပြီး — ဆာဗာပေါ်တွင် ရှိနေသည်
    expect(partCalls.filter((c) => c.index === 1).length).toBe(3); // ၃ ကြိမ် ကြိုးစား (retry)
    expect(screen.getByText(/အပိုင်း 1\/3 တင်ပြီး — ဖိုင်ကို ပြန်ရွေးစရာ မလိုပါ/)).toBeTruthy();

    // ဆက်သွယ်မှု ပြန်လာ — "ပြန်စမည်"
    failParts.clear();
    await user.click(screen.getByRole('button', { name: /ပြန်စမည် \(ကျန်သည့် အပိုင်းများသာ\)/ }));
    await screen.findByText('အကြိုပြ — သွင်းမည့် layer များ');
    // ⭐ အပိုင်း 0 ကို **ထပ်မတင်** (ဆာဗာမှ တင်ပြီးသား စာရင်း ဖတ်၍ ကျန် 1 · 2 သာ)
    expect(partCalls.filter((c) => c.index === 0).length).toBe(1);
    expect(partCalls.filter((c) => c.index === 1).length).toBe(4); // ၃ + resume ၁
    expect(partCalls.filter((c) => c.index === 2).length).toBe(1);
    expect(resumeBox()).toBeNull(); // ပြန်စပြီး — အကွက် ပျောက်
  });

  it('"အစမှ ပြန်စမည်" — session ကို ဖျက်၍ အပိုင်း အားလုံး ပြန်တင်', async () => {
    failParts.add(0);
    const user = userEvent.setup();
    renderPanel();
    await screen.findByText('Dagon Seikkan Grid 1');
    fireEvent(dropzone(), dropEvent([fileEntry('big.zip', bigZip())]));
    await waitFor(() => expect(resumeBox()).toBeTruthy());
    expect(partCalls.length).toBe(3); // အပိုင်း 0 ကို ၃ ကြိမ် ကြိုးစား — တစ်ခုမှ မရောက်

    failParts.clear();
    await user.click(screen.getByRole('button', { name: /အစမှ ပြန်စမည်/ }));
    await screen.findByText('အကြိုပြ — သွင်းမည့် layer များ');
    expect(api.del).toHaveBeenCalled(); // session ပယ် (ဆာဗာပေါ်ရှိ ဖိုဒါ ဖျက်)
    expect(partCalls.filter((c) => c.index === 0).length).toBe(4); // ၃ + အသစ် ၁
  });
});

// ============================================================
//  📂 ဖိုဒါ ရွေးချယ်မှု — ရွေးနိုင် + အောင်မြင်လျှင် popup ပိတ်
//   · 2026-11-12 — `showDirectoryPicker()` (“Allow this site to view and copy files?”) ဖြုတ်
//   · 2026-11-16 တိုင်ချက် — “ဖိုဒါ ရွေးလို့ မ ရ · ဆွဲထည့်မှပဲ ရ · ထည့်ပြီးလည်း popup မ ပိတ်”
//     → hidden `<input webkitdirectory>` (form upload) ဖြင့် ရွေးနိုင် · drop/choose အောင်မြင်လျှင် popup ပိတ်
// ============================================================
describe('QgisImportPanel — 📂 ဖိုဒါ ရွေးချယ်မှု (ရွေးနိုင် · popup ပိတ်)', () => {
  it('📂 ဖိုဒါ ခလုတ် → အက်ပ် popup ပွင့် · `webkitdirectory` ဖြင့် ရွေးနိုင် · FSA မ သုံး (2026-11-16)', async () => {
    const picker = vi.fn();
    vi.stubGlobal('showDirectoryPicker', picker);
    renderPanel();
    await screen.findByText('Dagon Seikkan Grid 1');
    await userEvent.setup().click(folderPick());
    // popup ပွင့်သည် (ခေါင်းစဉ် + ဆွဲထည့်ရန် နေရာ)
    expect(await screen.findByText('QGIS export ဖိုဒါ ရွေးရန်')).toBeTruthy();
    expect(screen.getByRole('group', { name: /ဖိုဒါ ဆွဲထည့်ရန် နေရာ/ })).toBeTruthy();
    // ① ဖိုဒါ ရွေးချယ်နိုင်သည် — hidden `webkitdirectory` input + ခလုတ်
    expect(document.querySelector('input[webkitdirectory]')).toBeTruthy();
    expect(screen.getByRole('button', { name: /ဖိုဒါ ရွေးချယ်ရန်/ })).toBeTruthy();
    // ② File System Access API ကို မ သုံး (“Allow this site to view and copy files?” မ ပေါ်ရ)
    expect(picker).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('popup တွင် အဆင့် ၃ ဆင့် လမ်းညွှန် (ဖိုဒါ ဆွဲချ → အကြိုပြ → တင်) ပြသည်', async () => {
    renderPanel();
    await screen.findByText('Dagon Seikkan Grid 1');
    await userEvent.setup().click(folderPick());
    await screen.findByText('QGIS export ဖိုဒါ ရွေးရန်');
    const guide = screen.getByRole('list', { name: 'အဆင့် လမ်းညွှန်' });
    const steps = within(guide).getAllByRole('listitem');
    expect(steps).toHaveLength(3);
    expect(steps[0].textContent).toContain('ဖိုဒါ ဆွဲချ');
    expect(steps[1].textContent).toContain('အကြိုပြ');
    expect(steps[2].textContent).toContain('တင်');
    // ဆွဲထည့်ရန် နေရာ ထင်ရှားမှု — badge + ဖိုင် အုပ်စု chips
    expect(document.querySelector('.qfm-drop .qfm-drop-badge')).toBeTruthy();
    expect(document.querySelectorAll('.qfm-drop .qfm-chip').length).toBe(3);
    // drag ဝင်လာလျှင် စာသား “ဒီမှာ ချပါ” သို့ ပြောင်း
    fireEvent.dragEnter(screen.getByRole('group', { name: /ဖိုဒါ ဆွဲထည့်ရန် နေရာ/ }), { dataTransfer: { items: [] } });
    expect(await screen.findByText('ဒီမှာ ချပါ')).toBeTruthy();
  });

  it('popup ထဲတွင် zip နှင့် ပိတ်မည် ခလုတ်သာ · ဖွင့်ရုံဖြင့် OS dialog မ ဖွင့်', async () => {
    const inputClick = vi.spyOn(HTMLInputElement.prototype, 'click');
    renderPanel();
    await screen.findByText('Dagon Seikkan Grid 1');
    await userEvent.setup().click(folderPick());
    await screen.findByText('QGIS export ဖိုဒါ ရွေးရန်');
    expect(screen.getAllByRole('button', { name: /zip ဖိုင် တင်ရန်/ }).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'ပိတ်မည်' })).toBeTruthy();
    expect(inputClick).not.toHaveBeenCalled();
    inputClick.mockRestore();
  });

  it('popup ၏ ဆွဲထည့်ရန် နေရာသို့ ဖိုဒါ drop → အကြိုပြ ပေါ် (dialog မလို)', async () => {
    renderPanel();
    await screen.findByText('Dagon Seikkan Grid 1');
    await userEvent.setup().click(folderPick());
    const zone = await screen.findByRole('group', { name: /ဖိုဒါ ဆွဲထည့်ရန် နေရာ/ });
    const dir = dirEntry('qgis2web_2026_11_12', [
      fileEntry('index.html', new File(['<html>'], 'index.html')),
      dirEntry('layers', [fileEntry('Wards_2.js', new File(['var x=1;'], 'Wards_2.js'))]),
    ]);
    fireEvent.drop(zone, { dataTransfer: { items: [{ webkitGetAsEntry: () => dir }] } });
    await screen.findByText('အကြိုပြ — သွင်းမည့် layer များ');
    const sent = partCalls.flatMap((c) => (c.fields.files || []).map((f) => f.name));
    expect(sent).toEqual(['qgis2web_2026_11_12/index.html', 'qgis2web_2026_11_12/layers/Wards_2.js']);
    // ✅ ဖိုဒါ ထည့်ပြီး → popup အလိုအလျောက် ပိတ်ရမည် (2026-11-16)
    await waitFor(() => expect(screen.queryByText('QGIS export ဖိုဒါ ရွေးရန်')).toBeNull());
  });

  it('📂 ဖိုဒါ ရွေးချယ်ရန် ခလုတ် → input ဖွင့် · ရွေးလိုက်သည့် ဖိုဒါ တင် · popup ပိတ်', async () => {
    renderPanel();
    await screen.findByText('Dagon Seikkan Grid 1');
    const user = userEvent.setup();
    await user.click(folderPick());
    await screen.findByText('QGIS export ဖိုဒါ ရွေးရန်');

    const input = document.querySelector('input[webkitdirectory]');
    const clickSpy = vi.spyOn(input, 'click');
    await user.click(screen.getByRole('button', { name: /ဖိုဒါ ရွေးချယ်ရန်/ }));
    expect(clickSpy).toHaveBeenCalledTimes(1);
    clickSpy.mockRestore();

    // webkitdirectory မှ ဖိုင် — `webkitRelativePath` ပါ လာသည် (jsdom တွင် ကိုယ်တိုင် သတ်မှတ်)
    const mk = (relPath) => {
      const f = new File(['x'], relPath.split('/').pop());
      Object.defineProperty(f, 'webkitRelativePath', { value: relPath });
      return f;
    };
    fireEvent.change(input, { target: { files: [mk('exp/index.html'), mk('exp/layers/layers.js')] } });

    await screen.findByText('အကြိုပြ — သွင်းမည့် layer များ');
    const sent = partCalls.flatMap((c) => (c.fields.files || []).map((f) => f.name));
    expect(sent).toContain('exp/index.html');
    expect(sent).toContain('exp/layers/layers.js');
    // ✅ ဖိုဒါ ထည့်ပြီး → popup ပိတ်ရမည်
    await waitFor(() => expect(screen.queryByText('QGIS export ဖိုဒါ ရွေးရန်')).toBeNull());
  });
});

// ============================================================
//  🎨 အုပ်စု ဖောင်မှ **ရွေးချယ်မှု အရောင်** ချိန်ခြင်း (2026-10-06 အသုံးပြုသူ တိုင်ချက်)
//   · "checkbox ထားပြီး နှိပ်လျှင် selectColor ပါမလာသဖြင့် server က ငြင်း" ပြဿနာ ပြန်မဖြစ်စေရ
//   · အမှား/အောင်မြင်မှု စာသားကို ခလုတ် အနီးတွင် **ထင်ရှားသည့် အကွက်** (role=alert) ဖြင့် ပြရမည်
//     (မူလက အောက်ဘက် စာသားလေးသာ — အသုံးပြုသူ သတိမမူမိ)
// ============================================================
describe('QgisImportPanel — 🎨 ရွေးချယ်မှု အရောင် (bulk) + ရလဒ် မြင်သာမှု', () => {
  const selectBox = () => bulkCard().getByLabelText(/ရွေးချယ်မှု အရောင်/);

  it('checkbox ထား၍ ချိန်လျှင် body တွင် selectColor ပါသည် (scope နှင့်အတူ)', async () => {
    api.patch.mockResolvedValue({ ok: true, updated: 3 });
    const user = userEvent.setup();
    renderPanel();
    await screen.findByText('Dagon Seikkan Grid 1');

    // 🎨 "ထိ" checkbox + အရောင် ရွေး
    await user.click(selectBox());
    const picker = bulkCard().getByLabelText(/ရွေးချယ်မှု အရောင်/, { selector: 'input[type="color"]' });
    fireEvent.change(picker, { target: { value: '#00e5ff' } });
    await user.click(screen.getByRole('button', { name: 'အားလုံး ချိန်ညှိမည်' }));

    await waitFor(() => expect(api.patch).toHaveBeenCalled());
    const [path, body] = api.patch.mock.calls[0];
    expect(path).toBe('/api/plots/style');
    expect(body).toEqual({ scope: 'all', selectColor: '#00e5ff' });
  });

  it('မထားလျှင် selectColor ကို **မပို့** (အခြား layer များ၏ တန်ဖိုး မပျက်ရ)', () => {
    expect(buildBulkBody({ scope: 'all', selectColor: '#00e5ff', selectColorOn: false })).toEqual({ scope: 'all' });
    // မူလ default — layer များတွင် မသတ်မှတ်ထားလျှင် ပုံသေ အနီ (#ea4335)
    expect(bulkFromScopeStyle('all', [{ kind: 'plot', style: {} }]).selectColor).toBe('#ea4335');
  });

  it('⚠️ အမှား — ခလုတ် အပေါ် role=alert အကွက်ဖြင့် ပြသည် (အောက် စာသားလေး မဟုတ်တော့)', async () => {
    api.patch.mockRejectedValue(new Error('selectColor — အရောင် ပုံစံ မမှန်ပါ'));
    const user = userEvent.setup();
    renderPanel();
    await screen.findByText('Dagon Seikkan Grid 1');
    await user.click(selectBox());
    await user.click(screen.getByRole('button', { name: 'အားလုံး ချိန်ညှိမည်' }));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('selectColor — အရောင် ပုံစံ မမှန်ပါ');
    // ⚠️ ခလုတ် **အပေါ်** တွင် ရှိရမည် — မြင်ကွင်း အတွင်းမှာတင် တွေ့ရန်
    const button = screen.getByRole('button', { name: 'အားလုံး ချိန်ညှိမည်' });
    expect(alert.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('✏️ layer တစ်ခုချင်း သိမ်း၍ ကျလျှင် အမှားကို ဖောင် အတွင်းတွင် ပြသည် (စာမျက်နှာ ထိပ် မဟုတ်)', async () => {
    api.patch.mockRejectedValue(new Error('fill — အရောင် ပုံစံ မမှန်ပါ'));
    const user = userEvent.setup();
    renderPanel();
    await user.click((await screen.findAllByRole('button', { name: 'ချိန်ညှိရန်' }))[0]);
    await user.click(screen.getByRole('button', { name: 'သိမ်းမည်' }));
    const alert = await editForm().findByRole('alert');
    expect(alert.textContent).toContain('fill — အရောင် ပုံစံ မမှန်ပါ');
  });
});

// ============================================================
//  ✏️ ရွေးချယ်မှု မျဉ်းပုံစံ (Selection Type — Line Style) + အရောင် field သည်
//  style grid ၏ **အလယ်** တွင် မရှိရ — 2026-10-13 တိုင်ချက်
//   · ‟Selection Type ကို Line Style ရွေးလို့လဲ ရချင်တယ်”
//   · ‟ရွေးချယ်မှု အရောင် က ကြားထဲ ရောက်နေတယ်” (fill ↔ fillStyle အကြား ညပ်‌နေခဲ့)
// ============================================================
describe('QgisImportPanel — ✏️ Selection Type (Line Style) + field အစီအစဉ်', () => {
  it('buildBulkBody — selectStyle ကို "ထိ" ထားမှ ပို့ · မထားလျှင် လက်ရှိ မျဉ်းပုံစံ မပျက်', () => {
    expect(buildBulkBody({ scope: 'all', selectStyle: 'dot', selectStyleOn: false }).selectStyle).toBeUndefined();
    expect(buildBulkBody({ scope: 'area', selectStyle: 'dot', selectStyleOn: true }))
      .toEqual({ scope: 'area', selectStyle: 'dot' });
    // '' = ဖျက် (server က default dash ပြန်ရောက်) — အစိုင်အခဲ (solid) ကိုမူ ပို့ရမည်
    expect(buildBulkBody({ scope: 'all', selectStyle: '', selectStyleOn: true }).selectStyle).toBe('');
    expect(buildBulkBody({ scope: 'all', selectStyle: 'solid', selectStyleOn: true }).selectStyle).toBe('solid');
  });

  it('styleOfSet / bulk — layer ၏ လက်ရှိ မျဉ်းပုံစံ ယူသည် (မရှိလျှင် dash)', () => {
    expect(styleOfSet({ style: { selectStyle: 'dot' } }).selectStyle).toBe('dot');
    expect(styleOfSet({ style: {} }).selectStyle).toBe(SELECT_STYLE_DEFAULT);
    expect(styleOfSet({}).selectStyle).toBe('dash');
    expect(selectStyleOf({ style: { selectStyle: 'dashdot' } })).toBe('dashdot');
    expect(bulkFromScopeStyle('all', [{ kind: 'plot', style: { selectStyle: 'dot' } }]).selectStyle).toBe('dot');
    // မတူသည့် layer များ ရောလျှင် "mixed" အဖြစ် ဖမ်းမိရမည် (သတိပေးချက် ပြရန်)
    const mixed = bulkFromScopeStyle('all', [
      { kind: 'plot', style: { selectStyle: 'dot' } },
      { kind: 'area', style: { selectStyle: 'solid' } },
    ]);
    expect(mixed.mixed).toContain('selectStyle');
  });

  it('SELECT_STYLE_KEYS — dropdown ရွေးစရာ ၄ မျိုး (client/server ညီရမည်)', () => {
    expect(SELECT_STYLE_KEYS).toEqual(['solid', 'dash', 'dot', 'dashdot']);
  });

  it('🎯 ရွေးချယ်မှု အရောင် field သည် fill ↔ fillStyle ၏ **အလယ်** တွင် မရှိတော့ (အောက် သီးသန့် group)', async () => {
    renderPanel();
    await screen.findByText('Dagon Seikkan Grid 1');
    const card = screen.getByText('အားလုံးကို တစ်နေရာတည်းမှ ချိန်ညှိရန်').closest('.card');
    const labelOf = (re) => [...card.querySelectorAll('label')].find((l) => re.test(l.textContent));
    const fill = labelOf(/အကွက် အရောင် \(fill\)/);
    const style = labelOf(/အဖြည့် ပုံစံ/);
    const selColor = labelOf(/ရွေးချယ်မှု အရောင် \(ရှာရင်/);
    expect(fill && style && selColor).toBeTruthy();
    // fill → fillStyle သည် အတူတူ ရှိရမည် · ရွေးချယ်မှု field က နှစ်ခုလုံး **နောက်** တွင်သာ
    expect(fill.compareDocumentPosition(style) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(style.compareDocumentPosition(selColor) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('✏️ layer တစ်ခုချင်း ဖောင် — မျဉ်းပုံစံ select ရွေး၍ သိမ်းလျှင် selectStyle ပို့သည်', async () => {
    const user = userEvent.setup();
    renderPanel();
    await user.click((await screen.findAllByRole('button', { name: 'ချိန်ညှိရန်' }))[0]);
    const select = editForm().getByLabelText(/Selection Type/);
    // ရွေးစရာ အားလုံး (solid/dash/dot/dashdot) ရှိရမည်
    expect([...select.options].map((o) => o.value)).toEqual(SELECT_STYLE_KEYS);
    expect(select.value).toBe('dash'); // layer တွင် မသတ်မှတ်ရသေး — မူလ
    fireEvent.change(select, { target: { value: 'dot' } });
    await user.click(screen.getByRole('button', { name: 'သိမ်းမည်' }));

    await waitFor(() => expect(api.patch).toHaveBeenCalled());
    const [path, body] = api.patch.mock.calls[0];
    expect(path).toBe('/api/plots/dagonseikkangrid-1/style');
    expect(body.selectStyle).toBe('dot');
    expect(body.selectColor).toBe('#ea4335'); // အခြား ရွေးချယ်မှု field များ မပျက်ရ
  });
});
