import { describe, expect, it } from 'vitest';
import { EMPTY, errorSummary, requestBody, showPhone, tenDigits, validate, type WalkInState } from './logic';

const s = (o: Partial<WalkInState>): WalkInState => ({ ...EMPTY, ...o });

describe('tenDigits (same rule as the server)', () => {
  it('accepts Indian mobiles with common prefixes', () => {
    expect(tenDigits('90000 00054')).toBe('9000000054');
    expect(tenDigits('+91 90000-00054')).toBe('9000000054');
    expect(tenDigits('919000000054')).toBe('9000000054');
    expect(tenDigits('09000000054')).toBe('9000000054');
    expect(showPhone('9000000054')).toBe('90000 00054');
  });
  it('refuses others', () => {
    expect(tenDigits('5000000054')).toBeNull();
    expect(tenDigits('900000005')).toBeNull();
    expect(tenDigits('')).toBeNull();
  });
});

describe('validate', () => {
  it('lists every missing answer', () => {
    const v = validate(EMPTY);
    expect(v.errors).toEqual(['size', 'phone', 'wa']);
    expect(v.phoneMsg).toBe('Enter the customer’s mobile number.');
    expect(errorSummary(v.errors)).toEqual({ title: '3 things to fix before registering', list: 'Check the party size, mobile number, WhatsApp answer.' });
  });
  it('asks about sharing only for 1–3 people', () => {
    expect(validate(s({ size: '2', phone: '9000000054', updates: 'no' })).errors).toEqual(['share']);
    expect(validate(s({ size: '4', phone: '9000000054', updates: 'no' })).errors).toEqual([]);
    expect(validate(s({ size: '7+', phone: '9000000054', updates: 'no' })).errors).toEqual([]);
  });
  it('explains a bad number', () => {
    expect(validate(s({ size: '4', phone: '12345', updates: 'no' })).phoneMsg).toBe('Enter a 10-digit mobile number starting with 6, 7, 8 or 9.');
    expect(errorSummary(['phone'])).toEqual({ title: 'One thing to fix before registering', list: 'Check the mobile number.' });
  });
});

describe('requestBody (unchanged from the old form)', () => {
  it('sends WhatsApp updates only on a yes, and sharing only for 1–3', () => {
    expect(requestBody(s({ size: '2', sharing: 'yes', phone: '90000 00054', updates: 'ta', name: ' Meena ' }))).toEqual({
      phone: '90000 00054',
      partySize: 2,
      sharing: true,
      name: 'Meena',
      whatsappUpdates: { language: 'ta' },
    });
    expect(requestBody(s({ size: '5', sharing: 'yes', phone: '9000000054', updates: 'no' }))).toEqual({
      phone: '9000000054',
      partySize: 5,
      sharing: false,
      name: undefined,
    });
    expect(requestBody(s({ size: '7+', bigSize: 9, phone: '9000000054', updates: 'en' })).partySize).toBe(9);
  });
});
