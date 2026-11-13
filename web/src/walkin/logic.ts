/*
 * Walk-in form rules (approved "Walk-in form · component"). They mirror the server:
 * the server still checks everything and refuses a second active token per number.
 */

export type SizeChoice = '' | '1' | '2' | '3' | '4' | '5' | '6' | '7+';
export type ShareChoice = '' | 'yes' | 'no';
export type UpdatesChoice = '' | 'no' | 'ta' | 'en';

export type WalkInState = {
  size: SizeChoice;
  bigSize: number;
  sharing: ShareChoice;
  phone: string;
  updates: UpdatesChoice;
  name: string;
};

export const EMPTY: WalkInState = { size: '', bigSize: 8, sharing: '', phone: '', updates: '', name: '' };

/** The same normalisation as the server (+91 / 91 / 0 prefixes, spaces, dashes): 10 digits starting 6–9, or null. */
export function tenDigits(input: string): string | null {
  let d = input.replace(/[\s\-().]/g, '');
  if (d.startsWith('+91')) d = d.slice(3);
  else if (d.startsWith('0091')) d = d.slice(4);
  else if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  else if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? d : null;
}

/** "90000 00054" */
export const showPhone = (ten: string) => `${ten.slice(0, 5)} ${ten.slice(5)}`;

export const partySize = (s: WalkInState) => (s.size === '' ? 0 : s.size === '7+' ? s.bigSize : Number(s.size));
/** Sharing is asked only for groups of 1–3 (as before); 4+ always get their own table. */
export const asksSharing = (s: WalkInState) => partySize(s) >= 1 && partySize(s) <= 3;

export type FieldError = 'size' | 'share' | 'phone' | 'wa';
export const ERROR_NAMES: Record<FieldError, string> = { size: 'party size', share: 'sharing preference', phone: 'mobile number', wa: 'WhatsApp answer' };

export function validate(s: WalkInState): { errors: FieldError[]; phoneMsg: string | null } {
  const errors: FieldError[] = [];
  if (!partySize(s)) errors.push('size');
  if (asksSharing(s) && s.sharing === '') errors.push('share');
  let phoneMsg: string | null = null;
  if (!s.phone.trim()) phoneMsg = 'Enter the customer’s mobile number.';
  else if (!tenDigits(s.phone)) phoneMsg = 'Enter a 10-digit mobile number starting with 6, 7, 8 or 9.';
  if (phoneMsg) errors.push('phone');
  if (s.updates === '') errors.push('wa');
  return { errors, phoneMsg };
}

/** "One thing to fix before registering" + "Check the party size, mobile number." */
export function errorSummary(errors: FieldError[]) {
  const title = errors.length === 1 ? 'One thing to fix before registering' : `${errors.length} things to fix before registering`;
  return { title, list: `Check the ${errors.map((e) => ERROR_NAMES[e]).join(', ')}.` };
}

/** The request body, exactly as the old walk-in form sent it. */
export function requestBody(s: WalkInState) {
  return {
    phone: s.phone,
    partySize: partySize(s),
    sharing: asksSharing(s) && s.sharing === 'yes',
    name: s.name.trim() || undefined,
    // Only with the customer's yes: WhatsApp needs their consent for messages they didn't ask for.
    ...(s.updates === 'ta' || s.updates === 'en' ? { whatsappUpdates: { language: s.updates } } : {}),
  };
}
