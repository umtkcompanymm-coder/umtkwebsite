// ============================================================
//  📡 resumableImport — အင်တာနက် ပြတ်ကျသွားလျှင် QGIS တင်သွင်းမှု ပြန်စနိုင်ရေး
//   (server/DB မလို — api ကို mock လုပ်သည်)
//
//  ကာသည့် အချက်:
//   · zip ကို 4MB အပိုင်းများ ဖြတ်သည် · ဖိုဒါ ဖိုင်များကို ≤150 ခု အစုအဝေး ဖြစ်သည်
//   · resume — တင်ပြီးသား အပိုင်းများကို **ကျော်**၍ ကျန်သည့်များသာ တင် (မူလက အစမှ ပြန်တင်ရသည်)
//   · retry — ကွန်နက် ပြတ်သည့် အပိုင်းကို backoff ဖြင့် ပြန်စမ်းသည် · မရလျှင် session ကို
//     မဖျက်ဘဲ ရလဒ်ဖြင့် ပြန်သည် (UI က \"ပြန်စမည်\" ပြနိုင်ရန်)
//   · session မှတ်တမ်း (localStorage) — page ပြန်ဖွင့်၍ ဖိုင် ပြန်ရွေးလျှင် ဆက်တင်နိုင်
// ============================================================
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('../api.js', () => ({
  api: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), del: vi.fn(), upload: vi.fn(), uploadProgress: vi.fn(), uploadFields: vi.fn() },
}));

const { api } = await import('../api.js');
const {
  buildManifest, pushParts, sendPart, openImportSession, fetchSession, cancelImportSession,
  commitImportSession, rememberSession, recallSession, forgetSession, LS_KEY,
  PART_SIZE, MAX_FILES_PER_PART, setRetryDelaysForTest,
} = await import('./resumableImport.js');

setRetryDelaysForTest([0, 0]); // 🧪 ပြန်စမ်းချိန် မစောင့်ရ

beforeEach(() => {
  api.uploadFields.mockResolvedValue({ ok: true, session: {} });
  api.post.mockResolvedValue({ ok: true });
  api.get.mockResolvedValue({ ok: true, session: null });
  api.del.mockResolvedValue({ ok: true });
});

afterEach(() => { vi.clearAllMocks(); localStorage.removeItem(LS_KEY); });

describe('resumableImport — အပိုင်း ဖြတ်ခြင်း (manifest)', () => {
  it('zip — 4MB အပိုင်းများ · hash တွင် နာမည်+အရွယ်အစား (resume စစ်ရန်)', () => {
    const file = new File([new Uint8Array(10 * 1024 * 1024)], 'qgis2web_x.zip');
    const m = buildManifest([['file', file]]);
    expect(m.kind).toBe('zip');
    expect(m.name).toBe('qgis2web_x.zip');
    expect(m.size).toBe(10 * 1024 * 1024);
    expect(m.parts.map((p) => p.size)).toEqual([PART_SIZE, PART_SIZE, 2 * 1024 * 1024]);
    expect(m.items.map((i) => i.field)).toEqual(['chunk', 'chunk', 'chunk']);
    // အပိုင်း တစ်ခုစီသည် မူရင်း ဖိုင်၏ slice ဖြစ်သည် (အစမှ ပြန်ဖတ်စရာ မလို)
    expect(m.items[0].blob.size).toBe(PART_SIZE);
    expect(m.hash).toBe(`qgis2web_x.zip:${10 * 1024 * 1024}`);
  });

  it('zip သေး (အပိုင်း တစ်ခုတည်း) — chunk ၁ ခု', () => {
    const m = buildManifest([['file', new File(['z'], 'small.zip')]]);
    expect(m.parts.length).toBe(1);
    expect(m.parts[0].size).toBe(1);
  });

  it('ဖိုဒါ — relative path များ ထိန်း၍ ဖိုင် ≤150 ခု အစုအဝေး', () => {
    const parts = [];
    for (let i = 0; i < MAX_FILES_PER_PART + 2; i++) parts.push(['files', new File(['x'], `f${i}.js`), `exp/layers/f${i}.js`]);
    const m = buildManifest(parts);
    expect(m.kind).toBe('files');
    expect(m.name).toBe('exp');
    expect(m.parts.length).toBe(2); // 150 + 2
    expect(m.items[0].blobs.length).toBe(MAX_FILES_PER_PART);
    expect(m.items[1].blobs.length).toBe(2);
    expect(m.items[0].blobs[0].name).toBe('exp/layers/f0.js'); // နှိုင်းရ path (server က folder ဖွဲ့စည်းပုံ ဖတ်ရန်)
    expect(m.parts[1].size).toBe(2);
  });

  it('ဖိုင် မပါလျှင် — အမှား (session ဖွင့်စရာ မလို)', () => {
    expect(() => buildManifest([])).toThrow();
  });
});

describe('resumableImport — resume (ကျန်သည့် အပိုင်းများသာ တင်)', () => {
  const zipManifest = () => buildManifest([['file', new File([new Uint8Array(10 * 1024 * 1024)], 'big.zip')]]);

  it('တင်ပြီးသား အပိုင်းများကို ကျော်သည် — ကျန်သည့် အပိုင်းများသာ တင်', async () => {
    const m = zipManifest();
    const out = await pushParts({ sessionId: 's1', manifest: m, received: [0] });
    expect(out.ok).toBe(true);
    expect(api.uploadFields).toHaveBeenCalledTimes(2); // 0 ကို မတင် — 1 · 2 သာ
    expect(api.uploadFields.mock.calls.map((c) => c[0].split('/').pop())).toEqual(['1', '2']);
    expect(out.received.sort()).toEqual([0, 1, 2]);
  });

  it('% သည် တင်ပြီးသား bytes များကို ရေတွက်သည် (အစမှ ပြန်မစတော့သဖြင့်)', async () => {
    const m = zipManifest();
    const seen = [];
    await pushParts({ sessionId: 's1', manifest: m, received: [0], onProgress: (p) => seen.push(p.pct) });
    expect(seen[0]).toBe(40); // 4MB / 10MB
    expect(seen[seen.length - 1]).toBe(100);
  });

  it('ကွန်နက် ပြတ်သည့် အပိုင်းကို ပြန်စမ်းသည် · မရလျှင် session ကို မဖျက် — ရလဒ်ဖြင့် ပြန်', async () => {
    const m = zipManifest();
    const attempts = [];
    api.uploadFields.mockImplementation((path) => (path.endsWith('/1')
      ? Promise.reject(Object.assign(new Error('အင်တာနက် ချိတ်ဆက်မှု ပြဿနာရှိသည်'), { network: true }))
      : Promise.resolve({ ok: true, session: {} })));
    const out = await pushParts({
      sessionId: 's1', manifest: m,
      onAttempt: (a) => attempts.push(a),
    });
    expect(out.ok).toBe(false);
    expect(out.error.message).toMatch(/အင်တာနက်/);
    expect(out.received).toEqual([0]); // အပိုင်း 0 သာ ရောက် — ဆာဗာပေါ်တွင် ကျန်နေသည်
    expect(attempts.length).toBe(2); // ၃ ကြိမ် မြောက် မတိုင် ကြားထား ၂ ချက် မှတ်
    expect(api.del).not.toHaveBeenCalled(); // session မဖျက် — resume ရနိုင်ရမည်
  });

  it('ပြတ်ပြီး ပြန်လာလျှင် — ကြိုးစားခဲ့သည့် အပိုင်းကိုသာ ထပ်တင် (အစမှ မဟုတ်)', async () => {
    const m = zipManifest();
    let offline = true;
    api.uploadFields.mockImplementation((path) => (path.endsWith('/1') && offline
      ? Promise.reject(Object.assign(new Error('offline'), { network: true }))
      : Promise.resolve({ ok: true, session: {} })));
    const first = await pushParts({ sessionId: 's1', manifest: m });
    expect(first.ok).toBe(false);
    api.uploadFields.mockClear();
    offline = false; // ဆက်သွယ်မှု ပြန်လာ
    const second = await pushParts({ sessionId: 's1', manifest: m, received: first.received });
    expect(second.ok).toBe(true);
    // ⭐ အပိုင်း 0 ကို ထပ် မတင်
    expect(api.uploadFields.mock.calls.map((c) => c[0].split('/').pop())).toEqual(['1', '2']);
  });

  it('410 (session သက်တမ်းကုန်) — expired ဟု မှတ်သည် (UI က အစမှ ပြန်စရန်)', async () => {
    const m = zipManifest();
    api.uploadFields.mockRejectedValue(Object.assign(new Error('session သက်တမ်း ကုန်သွားပါ'), { status: 410 }));
    const out = await pushParts({ sessionId: 's1', manifest: m });
    expect(out.ok).toBe(false);
    expect(out.expired).toBe(true);
    expect(api.uploadFields).toHaveBeenCalledTimes(1); // 410 ကို ပြန်စမ်း မလုပ်ပါ
  });

  it('400 (အပိုင်း အရွယ်အစား မကိုက်) — ပြန်စမ်းစရာ မလို (ချက်ချင်း ရပ်)', async () => {
    const m = zipManifest();
    api.uploadFields.mockRejectedValue(Object.assign(new Error('အပိုင်း အရွယ်အစား မကိုက်ပါ'), { status: 400 }));
    const out = await pushParts({ sessionId: 's1', manifest: m });
    expect(out.ok).toBe(false);
    expect(api.uploadFields).toHaveBeenCalledTimes(1);
  });
});

describe('resumableImport — API ခေါ်ဆိုမှုများ', () => {
  it('zip အပိုင်း → `chunk` field · ဖိုဒါ အစု → `files` field (များ)', async () => {
    const zip = buildManifest([['file', new File(['z'], 'a.zip')]]);
    await sendPart('s1', zip.items[0]);
    expect(api.uploadFields.mock.calls[0][0]).toBe('/api/plots/import/session/s1/part/0');
    expect(api.uploadFields.mock.calls[0][1].chunk.blob.size).toBe(1);

    const dir = buildManifest([['files', new File(['x'], 'a.js'), 'exp/layers/a.js']]);
    await sendPart('s1', dir.items[0]);
    expect(api.uploadFields.mock.calls[1][1].files[0].name).toBe('exp/layers/a.js');
  });

  it('session ဖွင့်/ဖျက်/အခြေအနေ — endpoint များ မှန်', async () => {
    api.post.mockResolvedValue({ ok: true, session: { id: 's9', hash: 'h', received: [] } });
    const s = await openImportSession({ kind: 'zip', name: 'a.zip', hash: 'h', parts: [{ name: 'x', size: 1 }] });
    expect(api.post.mock.calls[0][0]).toBe('/api/plots/import/session');
    expect(api.post.mock.calls[0][1]).toMatchObject({ kind: 'zip', hash: 'h' });
    expect(s.id).toBe('s9');

    api.get.mockResolvedValue({ ok: true, session: { id: 's9', received: [0] } });
    expect((await fetchSession('s9')).received).toEqual([0]);

    await cancelImportSession('s9');
    expect(api.del).toHaveBeenCalledWith('/api/plots/import/session/s9');
  });

  it('session မရှိ (404/410) → null (အမှား မပစ် — အသစ် ပြန်စရုံ)', async () => {
    api.get.mockRejectedValue(Object.assign(new Error('gone'), { status: 410 }));
    expect(await fetchSession('s1')).toBeNull();
    expect(await fetchSession(null)).toBeNull();
  });

  it('commit — dry=1 တွင် dry ပါ · styleFrom/zoomFrom ပို့', async () => {
    await commitImportSession('s9', { dry: true, styleFrom: 'qgis', zoomFrom: 'app' });
    expect(api.post.mock.calls[0][2]).toMatchObject({ skipGuard: true }); // အကြိုပြ — password မမေး
    const [path, body] = api.post.mock.calls[0];
    expect(path).toBe('/api/plots/import/session/s9/commit');
    expect(body).toMatchObject({ dry: '1', styleFrom: 'qgis', zoomFrom: 'app' });

    await commitImportSession('s9', { styleFrom: 'app', zoomFrom: 'app' });
    expect(api.post.mock.calls[1][1].dry).toBeUndefined(); // တကယ် သွင်း
    expect(api.post.mock.calls[1][2]).toEqual({});
  });
});

describe('resumableImport — session မှတ်တမ်း (page ပြန်ဖွင့်လျှင် ဆက်ရန်)', () => {
  const manifest = buildManifest([['file', new File(['z'], 'a.zip')]]);

  it('မှတ်၍ hash တူလျှင် ပြန်ရသည် · မတူလျှင် ဖျက်သည်', () => {
    rememberSession({ id: 's1', kind: 'zip', name: 'a.zip', hash: manifest.hash });
    expect(recallSession(manifest).id).toBe('s1');
    // အခြား ဖိုင် (အရွယ်အစား မတူ) — မှတ်ထားသည့် session ကို မသုံးရ (တစ်ခြား ဖိုင်၏ အပိုင်းနှင့် ရောမှားမည်)
    const other = buildManifest([['file', new File(['zz'], 'a.zip')]]);
    expect(recallSession(other)).toBeNull();
    expect(localStorage.getItem(LS_KEY)).toBeNull();
  });

  it('forgetSession — မှတ်တမ်း ရှင်း', () => {
    rememberSession({ id: 's1', kind: 'zip', name: 'a.zip', hash: manifest.hash });
    forgetSession();
    expect(recallSession(manifest)).toBeNull();
  });
});
