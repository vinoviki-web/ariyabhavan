import type { PaperEntryInput, PlacementInput } from '../api';
import { people } from '../floor/format';
import { tenDigits, type SizeChoice } from '../walkin/logic';

/*
 * Paper token entry (approved "Paper entry · component"). The request is built exactly as the
 * old paper screen built it; the server still checks paper numbers, duplicates, tables and times.
 */

export type Outcome = 'WAITING' | 'SEATED' | 'LEFT' | 'CANCELLED';

export type PaperState = {
  ref: string; // digits after "P-"
  came: string; // "HH:MM", IST, today
  phone: string;
  size: SizeChoice;
  bigSize: number;
  share: '' | 'yes' | 'no';
  name: string;
  outcome: Outcome;
  seat: string | null; // "tableId:placement" from seatOptions
  seatedAt: string;
  leftAt: string;
};

export const todayIst = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
export const nowHhmm = () =>
  new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date());
/** "19:35" today, in IST, as an ISO timestamp (unchanged from the old screen). */
export const atToday = (hhmm: string) => new Date(`${todayIst()}T${hhmm}:00+05:30`).toISOString();
/** "19:35" → "7:35 pm" */
export const clockOf = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  if (h === undefined || m === undefined || Number.isNaN(h)) return hhmm;
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
};

export const emptyPaper = (came = nowHhmm()): PaperState => ({
  ref: '',
  came,
  phone: '',
  size: '',
  bigSize: 8,
  share: '',
  name: '',
  outcome: 'WAITING',
  seat: null,
  seatedAt: '',
  leftAt: '',
});

/** "7" → "P-07", "P-12" → "P-12"; the printed sheet numbers rows P-01, P-02… */
export function paperRefOf(digits: string) {
  const d = digits.replace(/\D/g, '');
  return d ? `P-${d.padStart(2, '0')}` : '';
}

/** The next number on the sheet, from the rows entered today (same rule as before). */
export function nextRefDigits(refs: (string | null)[]) {
  const max = Math.max(0, ...refs.map((r) => Number(/(\d+)/.exec(r ?? '')?.[1] ?? 0)));
  return String(max + 1).padStart(2, '0');
}

export const paperSize = (s: PaperState) => (s.size === '' ? 0 : s.size === '7+' ? s.bigSize : Number(s.size));
export const paperAsksShare = (s: PaperState) => paperSize(s) >= 1 && paperSize(s) <= 3;

export type PaperField = 'ref' | 'came' | 'phone' | 'size' | 'share' | 'table' | 'seated';
const NAMES: Record<PaperField, string> = {
  ref: 'paper number',
  came: 'time they came',
  phone: 'mobile',
  size: 'people',
  share: 'share column',
  table: 'table',
  seated: 'seated time',
};

export function validatePaper(s: PaperState, now = nowHhmm()) {
  const errors: PaperField[] = [];
  const msg: Partial<Record<PaperField, string>> = {};
  const add = (f: PaperField, m: string) => {
    errors.push(f);
    msg[f] = m;
  };
  if (!s.ref.replace(/\D/g, '')) add('ref', 'Type the number printed on the paper, for example 07.');
  if (!s.came) add('came', 'Enter the time written on the row.');
  else if (s.came > now) add('came', `That time is later than now (${clockOf(now)}).`);
  if (!tenDigits(s.phone)) add('phone', 'Enter a 10-digit mobile starting with 6–9.');
  if (!paperSize(s)) add('size', 'Choose the number of people from the paper row.');
  if (paperAsksShare(s) && s.share === '') add('share', 'Choose Y (can share) or N (own table), as written on the row.');
  if (s.outcome === 'SEATED' && !s.seat) add('table', 'Choose the table they are sitting at.');
  if ((s.outcome === 'SEATED' || s.outcome === 'LEFT') && s.seatedAt && s.came) {
    if (s.seatedAt < s.came) add('seated', 'Seated time is before the time they came.');
    else if (s.seatedAt > now) add('seated', 'Seated time is later than now.');
    else if (s.outcome === 'LEFT' && s.leftAt && s.leftAt < s.seatedAt) add('seated', 'Left time is before the seated time.');
  }
  return { errors, msg };
}

export function paperErrorSummary(errors: PaperField[]) {
  return {
    title: errors.length === 1 ? 'One thing to fix' : `${errors.length} things to fix`,
    list: `Check the ${errors.map((e) => NAMES[e]).join(', ')}.`,
  };
}

const placementsOf = (seat: string | null): PlacementInput[] =>
  seat ? [{ tableId: Number(seat.split(':')[0]), placement: seat.split(':')[1] as PlacementInput['placement'] }] : [];

/** Exactly the request the old paper screen sent. */
export function paperBody(s: PaperState, resolveDuplicate?: PaperEntryInput['resolveDuplicate'], now = nowHhmm()): PaperEntryInput {
  const size = paperSize(s);
  return {
    paperRef: paperRefOf(s.ref),
    arrivedAt: atToday(s.came),
    phone: s.phone,
    partySize: size,
    sharing: size <= 3 && s.share === 'yes',
    name: s.name.trim() || undefined,
    outcome:
      s.outcome === 'SEATED'
        ? { kind: 'SEATED', placements: placementsOf(s.seat), seatedAt: atToday(s.seatedAt || s.came) }
        : s.outcome === 'LEFT'
          ? { kind: 'LEFT', placements: placementsOf(s.seat), seatedAt: atToday(s.seatedAt || s.came), leftAt: atToday(s.leftAt || now) }
          : s.outcome === 'CANCELLED'
            ? { kind: 'CANCELLED', ...(s.leftAt ? { at: atToday(s.leftAt) } : {}) }
            : { kind: 'WAITING' },
    resolveDuplicate,
  };
}

export const OUTCOMES: { key: Outcome; label: string; sub: string }[] = [
  { key: 'WAITING', label: 'Still waiting', sub: 'Joins the live queue' },
  { key: 'SEATED', label: 'Eating now', sub: 'At a table already' },
  { key: 'LEFT', label: 'Ate and left', sub: 'History only' },
  { key: 'CANCELLED', label: 'Left, not seated', sub: 'Saved as cancelled' },
];

export function partyLine(s: PaperState) {
  const n = paperSize(s);
  return `${people(n)}${n <= 3 ? (s.share === 'yes' ? ' · can share' : ' · own table') : ''}`;
}

/** "Now" line on the check step. */
export function outcomeLine(s: PaperState, seatLabel: string | null, now = nowHhmm()) {
  if (s.outcome === 'SEATED') return `Eating now at ${seatLabel ?? 'a table'}, since ${clockOf(s.seatedAt || s.came)}`;
  if (s.outcome === 'LEFT') return `Ate and left (seated ${clockOf(s.seatedAt || s.came)}, left ${clockOf(s.leftAt || now)})`;
  if (s.outcome === 'CANCELLED') return 'Left without being seated';
  return 'Still waiting';
}

/** Why the result is fair, on the check step. */
export function fairText(s: PaperState) {
  if (s.outcome === 'SEATED') return 'They are recorded at the table they already sit at. The system checks that table is free before saving.';
  if (s.outcome === 'LEFT') return 'Saved as history only. The live queue and floor do not change.';
  if (s.outcome === 'CANCELLED') return 'Saved as cancelled. The live queue does not change.';
  return `They join the Waiting list by the time they came (${clockOf(s.came)}): ahead of anyone who joined later, behind anyone who came earlier. No table is assigned.`;
}
