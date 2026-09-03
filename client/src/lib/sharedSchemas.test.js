// Guards the repo-root shared Zod schemas through the Vite bundle —
// catches resolution/duplication drift between client and server rules.
import { describe, expect, it } from 'vitest';
import {
  inquirySchema,
  wantedSchema,
  alertSchema,
  testimonialSchema,
  parseOr400,
} from '../../../shared/schemas.js';

describe('shared schemas (client bundle)', () => {
  it('rejects inquiry without a contact channel', () => {
    expect(parseOr400(inquirySchema, { name: 'Ko Ko' }).error).toContain('ဖုန်းနံပါတ်');
  });
  it('rejects malformed email', () => {
    expect(parseOr400(inquirySchema, { name: 'Ko Ko', email: 'nope' }).error).toBe('အီးမေးလ် ပုံစံ မမှန်ပါ');
  });
  it('accepts a valid inquiry and normalizes blanks', () => {
    const { value } = parseOr400(inquirySchema, { name: 'Ko Ko', phone: ' 09123456789 ', property_id: '9' });
    expect(value).toMatchObject({ name: 'Ko Ko', phone: '09123456789', property_id: 9, email: '', message: '' });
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
});
