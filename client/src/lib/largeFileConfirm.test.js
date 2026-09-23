// ============================================================
//  📄 100MB+ စာရွက်စာတမ်း upload gate — role အလိုက်
//  (server/src/middleware/upload.js ၏ DOC_APPROVER_ROLES နှင့် တူညီရမည်)
// ============================================================
import { describe, expect, it, vi } from 'vitest';
import { confirmLargeFiles, DOC_APPROVER_ROLES, DOC_SOFT_LIMIT_BYTES } from './largeFileConfirm.js';

const MB = 1024 * 1024;
const pdf = (mb) => ({ name: 'doc.pdf', size: mb * MB, type: 'application/pdf' });
const png = (mb) => ({ name: 'photo.png', size: mb * MB, type: 'image/png' });

describe('confirmLargeFiles — 100MB အောက်', () => {
  it('စာရွက် 100MB အောက် ဖြစ်လျှင် ဘာမှ မေး · ပိတ်ခြင်း မရှိ', async () => {
    const confirm = vi.fn();
    const toast = vi.fn();
    expect(await confirmLargeFiles([pdf(50)], { confirm, toast, role: 'staff' })).toBe(true);
    expect(confirm).not.toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalled();
  });

  it('ဓာတ်ပုံ/ဗီဒီယို ကြီးလျှင် ဤ helper မထိ (server cap က ဆုံးဖြတ်သည်)', async () => {
    const confirm = vi.fn();
    const toast = vi.fn();
    expect(await confirmLargeFiles([png(150)], { confirm, toast, role: 'customer' })).toBe(true);
    expect(toast).not.toHaveBeenCalled();
  });
});

describe('confirmLargeFiles — 100MB အထက် (Internal ဝန်ထမ်း)', () => {
  it.each(DOC_APPROVER_ROLES)('%s — confirm dialog မေး · လက်ခံလျှင် true', async (role) => {
    const confirm = vi.fn().mockResolvedValue(true);
    const toast = vi.fn();
    expect(await confirmLargeFiles([pdf(150)], { confirm, toast, role })).toBe(true);
    expect(confirm).toHaveBeenCalledTimes(1);
    const opts = confirm.mock.calls[0][0];
    expect(opts.message).toContain('150MB');
    expect(opts.okText).toContain('150MB');
  });

  it('confirm ငြင်းလျှင် false (upload မဆက်)', async () => {
    const confirm = vi.fn().mockResolvedValue(false);
    expect(await confirmLargeFiles([pdf(150)], { confirm, toast: vi.fn(), role: 'admin' })).toBe(false);
  });
});

describe('confirmLargeFiles — Portal / Customer / အခြား role', () => {
  it('Portal (agent) — confirm မမေး · error toast · false', async () => {
    const confirm = vi.fn();
    const toast = vi.fn();
    expect(await confirmLargeFiles([pdf(150)], { confirm, toast, role: 'agent' })).toBe(false);
    expect(confirm).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledTimes(1);
    expect(toast.mock.calls[0][1]).toBe('error');
    expect(String(toast.mock.calls[0][0])).toContain('Portal');
  });

  it('Customer — confirm မမေး · Admin/Staff လိုအပ်ကြောင်း error · false', async () => {
    const confirm = vi.fn();
    const toast = vi.fn();
    expect(await confirmLargeFiles([pdf(150)], { confirm, toast, role: 'customer' })).toBe(false);
    expect(confirm).not.toHaveBeenCalled();
    expect(String(toast.mock.calls[0][0])).toContain('Admin/Staff');
  });

  it('role မရှိ (ဗလာ) — လက်မခံ (fail-closed)', async () => {
    const toast = vi.fn();
    expect(await confirmLargeFiles([pdf(150)], { confirm: vi.fn(), toast })).toBe(false);
    expect(toast).toHaveBeenCalled();
  });

  it('DOC_SOFT_LIMIT_BYTES = 100MB (server OVERSIZE_DOC_MB နှင့် ကိုက်ရမည်)', () => {
    expect(DOC_SOFT_LIMIT_BYTES).toBe(100 * MB);
    expect(DOC_APPROVER_ROLES).toEqual(['admin', 'manager', 'staff']);
  });
});
