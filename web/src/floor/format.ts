import type { Placement, TableStatus, TokenView } from '../api';

export const people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`;

export const seatLabel = (tableNumber: number, placement: Placement) =>
  placement === 'WHOLE' ? `Table ${tableNumber}` : `Table ${tableNumber}, side ${placement}`;

export const tokenLine = (t: Pick<TokenView, 'number' | 'partySize' | 'sharing'>) =>
  `Token ${t.number} · ${people(t.partySize)}${t.partySize <= 3 ? (t.sharing ? ' · shares' : ' · own table') : ''}`;

/** Colours by table state, shared by the floor and its legend. */
export const STATE_STYLE: Record<
  TableStatus | 'FREE' | 'SEAT_HELD' | 'SEAT_OCCUPIED',
  { label: string; color: string }
> = {
  AVAILABLE: { label: 'Free', color: 'gray' },
  FREE: { label: 'Free', color: 'gray' },
  SHARING_PENDING: { label: 'Open to a sharer', color: 'teal' },
  SHARED: { label: 'Shared', color: 'blue' },
  HELD: { label: 'Held for a token', color: 'yellow' },
  SEAT_HELD: { label: 'Held for a token', color: 'yellow' },
  OCCUPIED: { label: 'Occupied', color: 'blue' },
  SEAT_OCCUPIED: { label: 'Occupied', color: 'blue' },
  RESERVED: { label: 'Held for big group', color: 'grape' },
  LOCKED: { label: 'Locked', color: 'dark' },
  INACTIVE: { label: 'Not in use', color: 'dark' },
};

const ACTIONS: Record<string, string> = {
  TOKEN_REGISTERED: 'registered a walk-in',
  TOKEN_REGISTERED_OFFLINE: 'entered a paper token',
  SUGGESTION_CONFIRMED: 'confirmed a suggestion',
  SUGGESTION_REJECTED: 'rejected a suggestion',
  TABLE_ALLOCATED: 'allocated a table',
  TOKEN_ARRIVED: 'marked arrived',
  TOKEN_SEATED: 'seated a party',
  ALLOCATION_RELEASED: 'released an allocation',
  TOKEN_CANCELLED: 'cancelled a token',
  PARTY_CHANGED: 'changed a party',
  TOKEN_MOVED: 'moved a party',
  TABLE_AVAILABLE: 'freed a table',
  TOKEN_COMPLETED: 'completed dining for',
  TABLE_OCCUPIED_MANUALLY: 'occupied a table without a token',
  TABLE_LOCKED: 'locked a table',
  TABLE_UNLOCKED: 'unlocked a table',
  TABLE_HELD_FOR_GROUP: 'held a table for a big group',
  TABLE_HOLD_RELEASED: 'released a big-group hold',
  ORPHAN_RELEASED: 'released a cancelled hold',
  TOKEN_REGISTERED_WHATSAPP: 'joined on WhatsApp',
  TOKEN_CANCELLED_BY_CUSTOMER: 'cancelled on WhatsApp',
  CHANGE_REQUEST_APPROVED: "approved a customer's change",
  CHANGE_REQUEST_DECLINED: "declined a customer's change",
  STAFF_CREATED: 'added a staff member',
  STAFF_UPDATED: 'updated a staff member',
  STAFF_PASSWORD_RESET: "reset a staff member's password",
  SETTINGS_CHANGED: 'changed settings',
  QUEUE_OPENED: 'opened the queue',
  QUEUE_CLOSED: 'closed the queue to new tokens',
  EMERGENCY_STARTED: 'started an emergency closure',
  EMERGENCY_ENDED: 'reopened after an emergency',
  TABLE_ADDED: 'added a table',
  TABLE_ACTIVATED: 'put a table back in use',
  TABLE_DEACTIVATED: 'took a table out of use',
  DAY_CLOSED: 'closed the business day',
  LOGIN: 'signed in',
  LOGIN_FAILED: 'failed to sign in',
  LOGOUT: 'signed out',
  PASSWORD_CHANGED: 'changed their password',
  PASSWORD_RESET_REQUESTED: 'asked for a password reset email',
  PASSWORD_RESET_COMPLETED: 'reset their password by email',
};

export function describeActivity(action: string, details: Record<string, unknown> | null) {
  const what = ACTIONS[action] ?? action.toLowerCase().replaceAll('_', ' ');
  const number = details?.number ?? (Array.isArray(details?.tokens) ? (details.tokens as number[]).join(' + ') : undefined);
  const tables = Array.isArray(details?.tables)
    ? (details.tables as { table: number; placement: Placement }[]).map((t) => seatLabel(t.table, t.placement)).join(' + ')
    : undefined;
  const reason = typeof details?.reason === 'string' ? ` (${details.reason})` : '';
  return [what, number !== undefined ? `token ${number}` : '', tables ? `→ ${tables}` : ''].filter(Boolean).join(' ') + reason;
}

export const timeOf = (iso: string) =>
  new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
