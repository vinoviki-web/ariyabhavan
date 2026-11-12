import { sql } from 'drizzle-orm';
import {
  bigint,
  bigserial,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';

export const staffRole = pgEnum('staff_role', ['ADMIN', 'STAFF']);

/** Every staff member and admin has their own login (Q48). */
export const staffUsers = pgTable('staff_users', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  role: staffRole('role').notNull().default('STAFF'),
  passwordHash: text('password_hash').notNull(),
  active: boolean('active').notNull().default(true),
  mustChangePassword: boolean('must_change_password').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

/** Server-side sessions. Only a SHA-256 hash of the cookie token is stored. */
export const sessions = pgTable(
  'sessions',
  {
    tokenHash: text('token_hash').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => staffUsers.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (t) => [index('sessions_user_idx').on(t.userId)],
);

/**
 * The restaurant floor. Each table has two sides (A and B); a 4-seater has
 * 2 seats per side and a 6-seater has 3 (Q1–Q3).
 */
export const restaurantTables = pgTable(
  'restaurant_tables',
  {
    id: serial('id').primaryKey(),
    number: integer('number').notNull().unique(),
    capacity: integer('capacity').notNull(),
    active: boolean('active').notNull().default(true),
    // Locked by staff (e.g. broken, reserved); only an admin can unlock (Q46).
    lockedAt: timestamp('locked_at', { withTimezone: true }),
    lockedBy: uuid('locked_by').references(() => staffUsers.id),
    lockReason: text('lock_reason'),
    // Occupied by staff without a token (Q15); blocks the whole table.
    manualOccupiedAt: timestamp('manual_occupied_at', { withTimezone: true }),
    manualOccupiedBy: uuid('manual_occupied_by').references(() => staffUsers.id),
    // Held empty for a waiting group of 7+ (Finding 4).
    reservedForTokenId: uuid('reserved_for_token_id').references((): AnyPgColumn => tokens.id),
    reservedAt: timestamp('reserved_at', { withTimezone: true }),
    reservedBy: uuid('reserved_by').references(() => staffUsers.id),
  },
  (t) => [check('capacity_is_4_or_6', sql`${t.capacity} in (4, 6)`)],
);

/** Restaurant-wide settings (opening hours, operating mode, …) as key/value. */
export const settings = pgTable('settings', {
  key: text('key').primaryKey(),
  value: jsonb('value').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

/** Who did what, when (Q31, Q47). Rows are never updated or deleted. */
export const auditEvents = pgTable(
  'audit_events',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    at: timestamp('at', { withTimezone: true }).notNull().defaultNow(),
    actorId: uuid('actor_id').references(() => staffUsers.id),
    action: text('action').notNull(),
    entityType: text('entity_type'),
    entityId: text('entity_id'),
    details: jsonb('details'),
  },
  (t) => [index('audit_events_at_idx').on(t.at)],
);

export const tokenStatus = pgEnum('token_status', ['WAITING', 'HELD', 'ARRIVED', 'SEATED', 'COMPLETED', 'CANCELLED']);
export const tokenSource = pgEnum('token_source', ['WHATSAPP', 'WALKIN', 'OFFLINE']);
export const placement = pgEnum('placement', ['WHOLE', 'A', 'B']);
export const allocationEnd = pgEnum('allocation_end', ['COMPLETED', 'RELEASED', 'MOVED', 'CANCELLED']);

/** One queue entry: a party waiting for, holding, or seated at a table. */
export const tokens = pgTable(
  'tokens',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    businessDate: date('business_date').notNull(),
    /** Customer-facing number, restarting at 1 each business day. */
    number: integer('number').notNull(),
    phone: text('phone').notNull(),
    name: text('name'),
    partySize: integer('party_size').notNull(),
    sharing: boolean('sharing').notNull(),
    source: tokenSource('source').notNull(),
    status: tokenStatus('status').notNull().default('WAITING'),
    /** Queue order: registration time, or actual arrival time for offline entries (Q67). */
    queuedAt: timestamp('queued_at', { withTimezone: true }).notNull(),
    paperRef: text('paper_ref'),
    /** Position updates already sent on WhatsApp (5, 3, 1). */
    milestonesSent: integer('milestones_sent').array().notNull().default(sql`'{}'::integer[]`),
    arrivedAt: timestamp('arrived_at', { withTimezone: true }),
    arrivedBy: uuid('arrived_by').references(() => staffUsers.id),
    seatedAt: timestamp('seated_at', { withTimezone: true }),
    seatedBy: uuid('seated_by').references(() => staffUsers.id),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    cancelledBy: uuid('cancelled_by').references(() => staffUsers.id),
    cancelReason: text('cancel_reason'),
    createdBy: uuid('created_by').references(() => staffUsers.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('tokens_day_number_uq').on(t.businessDate, t.number),
    // One active token per phone number (Q19).
    uniqueIndex('tokens_active_phone_uq')
      .on(t.phone)
      .where(sql`${t.status} in ('WAITING', 'HELD', 'ARRIVED', 'SEATED')`),
    index('tokens_status_idx').on(t.status),
    check('party_size_positive', sql`${t.partySize} >= 1`),
  ],
);

/** A token's table or side. Active while ended_at is null; history is kept. */
export const allocations = pgTable(
  'allocations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tokenId: uuid('token_id')
      .notNull()
      .references(() => tokens.id),
    tableId: integer('table_id')
      .notNull()
      .references(() => restaurantTables.id),
    placement: placement('placement').notNull(),
    createdBy: uuid('created_by').references(() => staffUsers.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    endedAt: timestamp('ended_at', { withTimezone: true }),
    endedBy: uuid('ended_by').references(() => staffUsers.id),
    endReason: allocationEnd('end_reason'),
  },
  (t) => [
    // Database-level guard: one active party per table side (or whole table).
    uniqueIndex('allocations_active_seat_uq').on(t.tableId, t.placement).where(sql`${t.endedAt} is null`),
    index('allocations_token_idx').on(t.tokenId),
  ],
);

/** Suggestions staff rejected (Q16). Ignored once the floor version moves on (rule 7). */
export const suggestionRejections = pgTable('suggestion_rejections', {
  id: uuid('id').primaryKey().defaultRandom(),
  tokenId: uuid('token_id')
    .notNull()
    .references(() => tokens.id),
  tableId: integer('table_id')
    .notNull()
    .references(() => restaurantTables.id),
  reason: text('reason').notNull(),
  floorVersion: bigint('floor_version', { mode: 'number' }).notNull(),
  rejectedBy: uuid('rejected_by').references(() => staffUsers.id),
  rejectedAt: timestamp('rejected_at', { withTimezone: true }).notNull().defaultNow(),
});

/** Last token number issued per business day. */
export const dailyCounters = pgTable('daily_counters', {
  businessDate: date('business_date').primaryKey(),
  lastNumber: integer('last_number').notNull(),
});

/** Single row; version increases with every change to tables or allocations. */
export const floorMeta = pgTable('floor_meta', {
  id: integer('id').primaryKey().default(1),
  version: bigint('version', { mode: 'number' }).notNull().default(0),
});

export const language = pgEnum('language', ['ta', 'en']);

/** A WhatsApp customer, keyed by phone number (+91…). */
export const customers = pgTable('customers', {
  phone: text('phone').primaryKey(),
  profileName: text('profile_name'),
  language: language('language'),
  /** Last message from the customer; business messages are free-form only within 24 h of it. */
  lastInboundAt: timestamp('last_inbound_at', { withTimezone: true }),
  /**
   * Agreed to receive WhatsApp updates (approved templates) without messaging
   * first, e.g. a walk-in asked by staff. When and who recorded it, for proof.
   */
  templateConsentAt: timestamp('template_consent_at', { withTimezone: true }),
  templateConsentBy: uuid('template_consent_by').references(() => staffUsers.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

/** An unfinished conversation step (registration, cancel confirmation, change request). Never times out (Q51). */
export const waSessions = pgTable('wa_sessions', {
  phone: text('phone').primaryKey(),
  flow: text('flow').notNull(),
  step: text('step').notNull(),
  data: jsonb('data').notNull().default({}),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const waDirection = pgEnum('wa_direction', ['IN', 'OUT']);
export const waStatus = pgEnum('wa_status', ['RECEIVED', 'PENDING', 'SENT', 'FAILED', 'SKIPPED']);

/**
 * Every WhatsApp message in and out. Outgoing rows are an outbox: written in the
 * same transaction as the change that caused them, then sent; a dedupe key
 * stops the same notification going out twice.
 */
export const waMessages = pgTable(
  'wa_messages',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    phone: text('phone').notNull(),
    direction: waDirection('direction').notNull(),
    body: jsonb('body').notNull(),
    kind: text('kind').notNull(),
    tokenId: uuid('token_id').references(() => tokens.id),
    dedupeKey: text('dedupe_key'),
    status: waStatus('status').notNull(),
    error: text('error'),
    attempts: integer('attempts').notNull().default(0),
    /** Meta's message id ("wamid…"): ties delivery receipts to this row, and spots repeated webhooks. */
    providerMessageId: text('provider_message_id'),
    /** Latest delivery receipt from WhatsApp: sent, delivered, read or failed. */
    deliveryStatus: text('delivery_status'),
    /** Set when an approved template was used (outside the 24-hour window). */
    templateName: text('template_name'),
    /** A failed message is tried again from this time; empty once it has been given up on. */
    nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    sentAt: timestamp('sent_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('wa_messages_dedupe_uq').on(t.dedupeKey),
    uniqueIndex('wa_messages_provider_id_uq').on(t.providerMessageId),
    index('wa_messages_phone_idx').on(t.phone, t.id),
    index('wa_messages_pending_idx').on(t.status),
  ],
);

export const changeRequestStatus = pgEnum('change_request_status', ['PENDING', 'APPROVED', 'DECLINED']);

/** A customer's request to change party size or sharing; staff approve or decline (Q20, Q21). */
export const changeRequests = pgTable('change_requests', {
  id: uuid('id').primaryKey().defaultRandom(),
  tokenId: uuid('token_id')
    .notNull()
    .references(() => tokens.id),
  partySize: integer('party_size').notNull(),
  sharing: boolean('sharing').notNull(),
  status: changeRequestStatus('status').notNull().default('PENDING'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  decidedBy: uuid('decided_by').references(() => staffUsers.id),
  decidedAt: timestamp('decided_at', { withTimezone: true }),
  note: text('note'),
});

/** One-time password reset links (Q49). Only a hash of the link token is stored. */
export const passwordResets = pgTable('password_resets', {
  tokenHash: text('token_hash').primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => staffUsers.id, { onDelete: 'cascade' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  usedAt: timestamp('used_at', { withTimezone: true }),
});

/** Emails "sent" in development mode, shown on the admin's dev mail page instead of being delivered. */
export const devMail = pgTable('dev_mail', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  to: text('to').notNull(),
  subject: text('subject').notNull(),
  body: text('body').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

/** Business days the admin has closed (Q61), with a summary taken at closing time. */
export const businessDays = pgTable('business_days', {
  businessDate: date('business_date').primaryKey(),
  closedAt: timestamp('closed_at', { withTimezone: true }).notNull(),
  closedBy: uuid('closed_by').references(() => staffUsers.id),
  summary: jsonb('summary').notNull(),
});

export const reportKind = pgEnum('report_kind', ['DAY', 'WEEK', 'MONTH']);

/**
 * Saved reports (Q64). A day is saved when the admin closes it; weeks and
 * months automatically once they end. Saved figures never change afterwards.
 */
export const reportSnapshots = pgTable(
  'report_snapshots',
  {
    kind: reportKind('kind').notNull(),
    periodStart: date('period_start').notNull(),
    periodEnd: date('period_end').notNull(),
    data: jsonb('data').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.kind, t.periodStart] })],
);
