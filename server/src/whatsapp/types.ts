import type { TemplateRef } from './templates.js';

export type Lang = 'ta' | 'en';

/** A message from a customer: typed text, or the id of a button / list row they tapped. */
export type InboundMessage = {
  phone: string;
  profileName?: string | null;
  text?: string | null;
  replyId?: string | null;
  /** Title of the tapped button or row (WhatsApp sends it with the reply). */
  replyLabel?: string | null;
  /** Meta's id for this message; a repeated webhook with the same id is ignored. */
  providerMessageId?: string | null;
};

/**
 * A message to a customer, in the shapes WhatsApp supports:
 * plain text, up to 3 reply buttons, or a list of up to 10 rows.
 */
export type OutboundMessage = {
  text: string;
  buttons?: { id: string; title: string }[];
  list?: { button: string; rows: { id: string; title: string; description?: string }[] };
  /** Approved template to use instead when the customer is outside the 24-hour window (with consent). */
  template?: TemplateRef;
};

/** WhatsApp's limits for interactive messages. */
export const LIMITS = { buttons: 3, buttonTitle: 20, listRows: 10, listButton: 20, rowTitle: 24, rowDescription: 72, body: 1024 };
