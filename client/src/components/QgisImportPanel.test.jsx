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
  api: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), del: vi.fn(), upload: vi.fn(), uploadProgress: vi.fn() },
  fmtDateTime: () => '2026-09-24 12:00',
}));

const { api } = await import('../api.js');
const { default: QgisImportPanel, buildBulkBody, bulkFromScopeStyle, partsFromDrop, filterParts, STYLE_PRESETS } = await import('./QgisImportPanel.jsx');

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
/** drop zone (aria-label ဖြင့် ရှာရလွယ်) */
const dropzone = () => screen.getByRole('button', { name: /ဆွဲထည့်ပါ/ });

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

beforeEach(() => {
  api.get.mockImplementation((path) => (path === '/api/plots/import-log'
    ? Promise.resolve({ items: [importLog, importLogUsed] })
    : Promise.resolve({ sets: [layerSet, opaqueWard] })));
  api.patch.mockResolvedValue({ ok: true, set: { id: layerSet.id, labelFields: ['Plot_No', '__area_sqft'] } });
  api.post.mockResolvedValue({ ok: true });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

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
    expect(screen.getByText('ဖိုဒါ (သို့) zip — ဆွဲထည့်လျှင် ခွင့်ပြုချက် မေးမည် မဟုတ်ပါ · နှိပ်လျှင် zip ရွေး')).toBeTruthy();
  });

  it('ဖိုဒါ drop → စစ်ထုတ်ပြီး ဖိုင်များဖြင့် preview (dry=1) — uploadProgress mock အား parts paths အတိုင်း', async () => {
    api.uploadProgress.mockResolvedValue({ export: 'exp', sets: [], plots: 0, warnings: [] });
    renderPanel();
    await screen.findByText('Dagon Seikkan Grid 1');
    const layersJs = new File(['x'], 'layers.js');
    const img = new File(['i'], 'm.png');
    fireEvent(dropzone(), dropEvent([dirEntry('exp', [
      dirEntry('layers', [fileEntry('layers.js', layersJs)]),
      fileEntry('m.png', img),
    ])]));
    await waitFor(() => expect(api.uploadProgress).toHaveBeenCalled());
    const form = api.uploadProgress.mock.calls[0][1];
    const names = [];
    for (const [k, v] of form.entries()) if (k === 'files') names.push(v._name || v.name);
    // filename သည် relative path (server က ဖိုဒါ ဖွဲ့စည်းပုံ ဖတ်ရန် လို) — ပုံ (m.png) စစ်ထုတ်ပြီး
    expect(names).toEqual(['exp/layers/layers.js']);
    expect(form.get('dry')).toBe('1');
  });

  it('zip တစ်ခုတည်း drop → field `file` (zip path) ဖြင့် preview', async () => {
    api.uploadProgress.mockResolvedValue({ export: 'exp', sets: [], plots: 0, warnings: [] });
    renderPanel();
    await screen.findByText('Dagon Seikkan Grid 1');
    fireEvent(dropzone(), dropEvent([fileEntry('export.zip', new File(['z'], 'export.zip'))]));
    await waitFor(() => expect(api.uploadProgress).toHaveBeenCalled());
    const form = api.uploadProgress.mock.calls[0][1];
    expect(form.has('file')).toBe(true);
    expect(form.has('files')).toBe(false);
  });

  it('လိုသည့် ဖိုင် မပါသည့် drop → upload **မပို့** · သတိပေး စာသား', async () => {
    renderPanel();
    await screen.findByText('Dagon Seikkan Grid 1');
    fireEvent(dropzone(), dropEvent([fileEntry('readme.txt', new File(['x'], 'readme.txt'))]));
    // ⚠️ prefix က text node ခွဲထားသဖြင့် substring match
    await waitFor(() => expect(screen.getByText(/layers\/styles ဖိုင် မတွေ့ပါ/)).toBeTruthy());
    expect(api.uploadProgress).not.toHaveBeenCalled();
  });

  it('📤 တင်နေစဉ် progress bar — အဆင့် label + % + ဖိုင်ရေ ပြ ပြီးလျှင် ပျောက်', async () => {
    let cb = null;
    let finish = null;
    // onProgress + resolve နှစ်ခုလုံး capture — test က အချိန် အပြည့်အဝ ထိန်းနိုင်ရန် (race ရှောင်)
    api.uploadProgress.mockImplementation((_p, _f, onProgress) => new Promise((resolve) => {
      cb = onProgress;
      finish = () => resolve({ export: 'exp', sets: [], plots: 0, warnings: [] });
    }));
    renderPanel();
    await screen.findByText('Dagon Seikkan Grid 1');
    fireEvent(dropzone(), dropEvent([fileEntry('export.zip', new File(['z'], 'export.zip'))]));
    await waitFor(() => expect(screen.getByRole('progressbar')).toBeTruthy());
    expect(screen.getByText('QGIS ဖိုင်များ တင်နေသည်…')).toBeTruthy();
    expect(screen.getByText(/ဖိုင် 1/)).toBeTruthy();
    // bytes တင်နေစဉ် — % တက် · 100% ရောက်လျှင် "server ဖတ်နေ" label ပြောင်း
    // cb သည် component ပြင်ပမှ ခေါ်သည့် callback — act() ဖြင့် flush လုပ်မှ React state update မြင်ရမည်
    act(() => cb({ loaded: 500, total: 1000, pct: 50 }));
    expect(screen.getByText('50%')).toBeTruthy();
    act(() => cb({ loaded: 1000, total: 1000, pct: 100 }));
    expect(screen.getByText('ဆာဗာမှ layer များ ဖတ်နေသည်…')).toBeTruthy();
    finish(); // server ပြန်လာ — bar ပျောက်ရမည်
    await waitFor(() => expect(screen.queryByRole('progressbar')).toBeNull());
  });

  it('📤 apply (အမှန် သွင်း) — "ဒေတာဘေ့စ် သိမ်းနေသည်…" label ပြသည်', async () => {
    let cb = null;
    let finish = null;
    api.uploadProgress.mockImplementation((_p, _f, onProgress) => new Promise((resolve) => {
      cb = onProgress;
      finish = () => resolve({ export: 'exp', sets: [], plots: 5, warnings: [] });
    }));
    const user = userEvent.setup();
    renderPanel();
    await screen.findByText('Dagon Seikkan Grid 1');
    fireEvent(dropzone(), dropEvent([fileEntry('export.zip', new File(['z'], 'export.zip'))]));
    await waitFor(() => expect(api.uploadProgress).toHaveBeenCalledTimes(1));
    finish(); // dry preview ပြန်လာ
    await screen.findByText('အကြိုပြ — သွင်းမည့် layer များ');
    await user.click(screen.getByRole('button', { name: 'မြေပုံပေါ် သွင်းမည်' }));
    await waitFor(() => expect(api.uploadProgress).toHaveBeenCalledTimes(2)); // ဒုတိယ (အမှန်) call
    await waitFor(() => expect(screen.getByRole('progressbar')).toBeTruthy());
    act(() => cb({ loaded: 9, total: 10, pct: 90 }));
    // 90% — bytes တင်နေဆဲ (upload phase ဆက်လက်)
    expect(screen.getByText('QGIS ဖိုင်များ တင်နေသည်…')).toBeTruthy();
    act(() => cb({ loaded: 10, total: 10, pct: 100 }));
    // 100% = bytes ရောက် — server က DB ထဲ သိမ်းနေဆဲ (save phase)
    expect(screen.getByText('ဒေတာဘေ့စ် သိမ်းနေသည်…')).toBeTruthy();
    finish();
    await waitFor(() => expect(screen.queryByRole('progressbar')).toBeNull());
    expect(screen.getByText(/တင်သွင်းပြီး/)).toBeTruthy();
  });
});
