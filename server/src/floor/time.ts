export const RESTAURANT_TIMEZONE = 'Asia/Kolkata';

/** The restaurant's calendar date (YYYY-MM-DD) at a given moment; token numbers restart each day. */
export function businessDate(at: Date = new Date(), timeZone = RESTAURANT_TIMEZONE): string {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
}
