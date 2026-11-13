import { describe, expect, it } from 'vitest';
import { atToday, clockOf, emptyPaper, nextRefDigits, paperBody, paperErrorSummary, paperRefOf, validatePaper, type PaperState } from './logic';

const s = (o: Partial<PaperState>): PaperState => ({ ...emptyPaper('12:55'), ...o });

describe('paper numbers', () => {
  it('formats like the printed sheet', () => {
    expect(paperRefOf('7')).toBe('P-07');
    expect(paperRefOf('12')).toBe('P-12');
    expect(paperRefOf('')).toBe('');
    expect(nextRefDigits(['P-01', 'P-06', null])).toBe('07');
    expect(nextRefDigits([])).toBe('01');
  });
  it('shows 12-hour times', () => {
    expect([clockOf('00:05'), clockOf('12:55'), clockOf('19:35')]).toEqual(['12:05 am', '12:55 pm', '7:35 pm']);
  });
});

describe('validatePaper', () => {
  it('lists every missing field', () => {
    const v = validatePaper(s({}), '14:00');
    expect(v.errors).toEqual(['ref', 'phone', 'size']);
    expect(paperErrorSummary(v.errors)).toEqual({ title: '3 things to fix', list: 'Check the paper number, mobile, people.' });
  });
  it('refuses times in the future and a seated time before arrival', () => {
    expect(validatePaper(s({ came: '15:00' }), '14:00').msg.came).toBe('That time is later than now (2:00 pm).');
    const v = validatePaper(s({ ref: '7', phone: '9000000054', size: '4', outcome: 'SEATED', seat: '9:WHOLE', seatedAt: '12:30' }), '14:00');
    expect(v.msg.seated).toBe('Seated time is before the time they came.');
  });
  it('needs the share column for 1–3 and a table for someone eating now', () => {
    const v = validatePaper(s({ ref: '7', phone: '9000000054', size: '2', outcome: 'SEATED' }), '14:00');
    expect(v.errors).toEqual(['share', 'table']);
  });
});

describe('paperBody (same request as the old screen)', () => {
  it('waiting', () => {
    expect(paperBody(s({ ref: '7', phone: '9000000054', size: '2', share: 'yes', name: ' Arun ' }))).toEqual({
      paperRef: 'P-07',
      arrivedAt: atToday('12:55'),
      phone: '9000000054',
      partySize: 2,
      sharing: true,
      name: 'Arun',
      outcome: { kind: 'WAITING' },
      resolveDuplicate: undefined,
    });
  });
  it('eating now uses the arrival time when no seated time is given', () => {
    expect(paperBody(s({ ref: '7', phone: '9000000054', size: '4', outcome: 'SEATED', seat: '9:WHOLE' })).outcome).toEqual({
      kind: 'SEATED',
      placements: [{ tableId: 9, placement: 'WHOLE' }],
      seatedAt: atToday('12:55'),
    });
  });
  it('ate and left, left without a seat, and a duplicate choice', () => {
    expect(paperBody(s({ outcome: 'LEFT', seatedAt: '13:00', leftAt: '13:40' }), undefined, '14:00').outcome).toEqual({
      kind: 'LEFT',
      placements: [],
      seatedAt: atToday('13:00'),
      leftAt: atToday('13:40'),
    });
    expect(paperBody(s({ outcome: 'CANCELLED' })).outcome).toEqual({ kind: 'CANCELLED' });
    expect(paperBody(s({ outcome: 'CANCELLED', leftAt: '13:10' })).outcome).toEqual({ kind: 'CANCELLED', at: atToday('13:10') });
    expect(paperBody(s({ size: '5', share: 'yes' }), 'KEEP_PAPER').sharing).toBe(false);
    expect(paperBody(s({}), 'KEEP_PAPER').resolveDuplicate).toBe('KEEP_PAPER');
  });
});
