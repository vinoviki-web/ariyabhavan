/** Business dates are 'YYYY-MM-DD' in the restaurant's time zone (IST, UTC+05:30, no DST). */
export type ReportKind = 'DAY' | 'WEEK' | 'MONTH';

const IST_OFFSET = '+05:30';
const DAY_MS = 86_400_000;

const toUtc = (date: string) => Date.parse(`${date}T00:00:00Z`);
const fromUtc = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export const addDays = (date: string, n: number) => fromUtc(toUtc(date) + n * DAY_MS);

/** The moment a business date starts (midnight IST). */
export const istStart = (date: string) => new Date(`${date}T00:00:00${IST_OFFSET}`);

export function datesBetween(start: string, end: string): string[] {
  const out: string[] = [];
  for (let d = start; d <= end; d = addDays(d, 1)) out.push(d);
  return out;
}

/** The period of the given kind that contains `date`. Weeks run Monday to Sunday. */
export function periodOf(kind: ReportKind, date: string): { start: string; end: string } {
  if (kind === 'DAY') return { start: date, end: date };
  if (kind === 'WEEK') {
    const dow = (new Date(toUtc(date)).getUTCDay() + 6) % 7; // Monday = 0
    const start = addDays(date, -dow);
    return { start, end: addDays(start, 6) };
  }
  const start = `${date.slice(0, 7)}-01`;
  const [y, m] = [Number(date.slice(0, 4)), Number(date.slice(5, 7))];
  const end = fromUtc(Date.UTC(y, m, 0)); // day 0 of next month = last day of this month
  return { start, end };
}

export function previousPeriod(kind: ReportKind, start: string) {
  return periodOf(kind, addDays(start, -1));
}

/** Opening-hours windows for each date, cut off at `now` for a day still in progress. */
export function openWindows(dates: string[], hours: { open: string; close: string }, now: Date) {
  const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
  const open = minutes(hours.open);
  let close = minutes(hours.close);
  if (close <= open) close += 24 * 60; // closes after midnight
  return dates
    .map((d) => {
      const base = istStart(d).getTime();
      const start = base + open * 60_000;
      const end = Math.min(base + close * 60_000, now.getTime());
      return { date: d, start, end };
    })
    .filter((w) => w.end > w.start);
}

/** Hour of day (0–23) in IST for a moment. */
export const istHour = (at: Date) => Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', hourCycle: 'h23' }).format(at));

/** "HH:MM" in IST. */
export const istClock = (ms: number) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(ms));
