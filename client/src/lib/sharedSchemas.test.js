// Guards the repo-root shared Zod schemas through the Vite bundle —
// catches resolution/duplication drift between client and server rules.
import { describe, expect, it } from 'vitest';
import {
  inquirySchema,
  wantedSchema,
  alertSchema,
  testimonialSchema,
  reportSchema,
  parseOr400,
} from '../../../shared/schemas.js';

describe('shared schemas (client bundle)', () => {
  it('rejects inquiry without an email (မဖြစ်မနေ — စာ ပြန်ရန် လမ်းကြောင်း)', () => {
    expect(parseOr400(inquirySchema, { name: 'Ko Ko' }).error).toBe('အီးမေးလ် ထည့်ရပါမည်');
    // ဖုန်း ပါသော်လည်း အီးမေးလ် မ ပါလျှင် မ ရ
    expect(parseOr400(inquirySchema, { name: 'Ko Ko', phone: '09123456789' }).error).toBe('အီးမေးလ် ထည့်ရပါမည်');
  });
  it('rejects malformed email', () => {
    expect(parseOr400(inquirySchema, { name: 'Ko Ko', email: 'nope' }).error).toBe('အီးမေးလ် ပုံစံ မမှန်ပါ');
  });
  it('accepts a valid inquiry and normalizes blanks', () => {
    const { value } = parseOr400(inquirySchema, { name: 'Ko Ko', phone: ' 09123456789 ', email: ' ko@example.com ', property_id: '9' });
    expect(value).toMatchObject({ name: 'Ko Ko', phone: '09123456789', email: 'ko@example.com', property_id: 9, message: '' });
  });
  it('wanted purpose falls back to sale like the legacy handler', () => {
    const { value } = parseOr400(wantedSchema, { name: 'A', phone: '1', purpose: 'typo' });
    expect(value.purpose).toBe('sale');
  });
  it('alert needs email or phone and validates the email shape', () => {
    expect(parseOr400(alertSchema, { email: 'x@y' }).error).toBe('အီးမေးလ် ပုံစံ မမှန်ပါ');
    expect(parseOr400(alertSchema, {}).error).toContain('အီးမေးလ် သို့မဟုတ်');
  });
  it('testimonial rating clamps to the 1-5 integer domain', () => {
    expect(parseOr400(testimonialSchema, { name: 'A', content: 'Good', rating: 9 }).error).toBeTruthy();
    expect(parseOr400(testimonialSchema, { name: 'A', content: 'Good' }).value.rating).toBe(5);
  });
  it('missing required fields return the Burmese message, never zod English', () => {
    expect(parseOr400(inquirySchema, {}).error).toBe('အမည် ထည့်ရပါမည်');
    expect(parseOr400(wantedSchema, {}).error).toBe('အမည် ထည့်ရပါမည်');
    expect(parseOr400(reportSchema, {}).error).toBe('အကြောင်းရင်း ရွေးပါ');
    expect(parseOr400(testimonialSchema, {}).error).toBe('အမည် ထည့်ပါ');
    expect(parseOr400(alertSchema, {}).error).toBe('အီးမေးလ် သို့မဟုတ် ဖုန်းနံပါတ် ထည့်ရပါမည်');
  });
  it('report schema accepts and normalizes report payloads', () => {
    const { value } = parseOr400(reportSchema, { reason: ' scam ', details: '  d ', name: '', phone: '123' });
    expect(value).toEqual({ reason: 'scam', details: 'd', name: '', phone: '123' });
  });
});
