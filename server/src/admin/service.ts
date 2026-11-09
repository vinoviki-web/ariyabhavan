import { and, asc, desc, eq, gte, inArray, lt, lte, ne, sql } from 'drizzle-orm';
import { recordAudit } from '../audit.js';
import { hashPassword } from '../auth/password.js';
import { deleteUserSessions } from '../auth/sessions.js';
import type { Db } from '../db/client.js';
import { auditEvents, businessDays, settings, staffUsers, tokens } from '../db/schema.js';
import { AppError, conflict, notFound } from '../errors.js';
import type { Actor, OperatingMode } from '../floor/service.js';
import { operatingMode } from '../floor/service.js';
import { businessDate } from '../floor/time.js';
import type { ReportService } from '../reports/service.js';
import type { WhatsAppService } from '../whatsapp/service.js';

const ACTIVE = ['WAITING', 'HELD', 'ARRIVED', 'SEATED'] as const;

/** Admin-only operations (Q47, Q57–Q61). Permission checks happen in the routes. */
export class AdminService {
  constructor(
    private readonly db: Db,
    private readonly whatsapp: WhatsAppService,
    private readonly onChange: () => void,
    private readonly reports: ReportService,
  ) {}

  // ── Staff accounts (Q47–Q49) ──────────────────────────────────────────────

  listStaff() {
    return this.db
      .select({
        id: staffUsers.id,
        name: staffUsers.name,
        email: staffUsers.email,
        role: staffUsers.role,
        active: staffUsers.active,
        mustChangePassword: staffUsers.mustChangePassword,
        createdAt: staffUsers.createdAt,
      })
      .from(staffUsers)
      .orderBy(desc(staffUsers.active), asc(staffUsers.name));
  }

  async createStaff(actor: Actor, input: { name: string; email: string; role: 'ADMIN' | 'STAFF'; temporaryPassword: string }) {
    const email = input.email.trim().toLowerCase();
    const [clash] = await this.db.select({ id: staffUsers.id }).from(staffUsers).where(eq(staffUsers.email, email));
    if (clash) throw conflict('EMAIL_TAKEN', 'Someone already uses this email');
    const [user] = await this.db
      .insert(staffUsers)
      .values({
        name: input.name.trim(),
        email,
        role: input.role,
        passwordHash: await hashPassword(input.temporaryPassword),
        mustChangePassword: true,
      })
      .returning({ id: staffUsers.id });
    await recordAudit(this.db, { actorId: actor.id, action: 'STAFF_CREATED', entityType: 'staff', entityId: user!.id, details: { name: input.name, email, role: input.role } });
    return user!;
  }

  async updateStaff(actor: Actor, id: string, changes: { name?: string; role?: 'ADMIN' | 'STAFF'; active?: boolean }) {
    const [user] = await this.db.select().from(staffUsers).where(eq(staffUsers.id, id));
    if (!user) throw notFound('Staff member');
    const losingAdmin = user.role === 'ADMIN' && user.active && (changes.role === 'STAFF' || changes.active === false);
    if (losingAdmin) {
      if (id === actor.id) throw conflict('NOT_YOURSELF', 'You cannot remove your own admin access or deactivate yourself');
      const [{ count }] = (await this.db
        .select({ count: sql<number>`count(*)::int` })
        .from(staffUsers)
        .where(and(eq(staffUsers.role, 'ADMIN'), eq(staffUsers.active, true), ne(staffUsers.id, id)))) as [{ count: number }];
      if (count === 0) throw conflict('LAST_ADMIN', 'There must always be at least one active admin');
    }
    if (changes.active === false && id === actor.id) throw conflict('NOT_YOURSELF', 'You cannot deactivate yourself');

    const set: Partial<typeof staffUsers.$inferInsert> = { updatedAt: new Date() };
    if (changes.name) set.name = changes.name.trim();
    if (changes.role) set.role = changes.role;
    if (changes.active !== undefined) set.active = changes.active;
    await this.db.update(staffUsers).set(set).where(eq(staffUsers.id, id));
    // Deactivated or demoted staff are signed out immediately.
    if (changes.active === false || (changes.role && changes.role !== user.role)) await deleteUserSessions(this.db, id);
    await recordAudit(this.db, { actorId: actor.id, action: 'STAFF_UPDATED', entityType: 'staff', entityId: id, details: { name: user.name, ...changes } });
  }

  /** Admin sets a temporary password; the staff member must change it at next sign-in (Q49). */
  async resetStaffPassword(actor: Actor, id: string, temporaryPassword: string) {
    const [user] = await this.db.select().from(staffUsers).where(eq(staffUsers.id, id));
    if (!user) throw notFound('Staff member');
    await this.db
      .update(staffUsers)
      .set({ passwordHash: await hashPassword(temporaryPassword), mustChangePassword: true, updatedAt: new Date() })
      .where(eq(staffUsers.id, id));
    await deleteUserSessions(this.db, id);
    await recordAudit(this.db, { actorId: actor.id, action: 'STAFF_PASSWORD_RESET', entityType: 'staff', entityId: id, details: { name: user.name } });
  }

  // ── Settings ──────────────────────────────────────────────────────────────

  async getSettings() {
    const rows = await this.db.select().from(settings);
    return Object.fromEntries(rows.map((r) => [r.key, r.value])) as {
      restaurantName: string;
      openingHours: { open: string; close: string };
      operatingMode: OperatingMode;
      sharingEnabled: boolean;
    };
  }

  async updateSettings(
    actor: Actor,
    changes: { restaurantName?: string; openingHours?: { open: string; close: string }; sharingEnabled?: boolean },
  ) {
    const entries = Object.entries(changes).filter(([, v]) => v !== undefined);
    for (const [key, value] of entries) {
      await this.db
        .insert(settings)
        .values({ key, value })
        .onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date() } });
    }
    await recordAudit(this.db, { actorId: actor.id, action: 'SETTINGS_CHANGED', details: changes });
    this.onChange();
  }

  // ── Opening, closing and emergencies (Q57–Q60) ────────────────────────────

  private async setMode(mode: OperatingMode) {
    await this.db
      .insert(settings)
      .values({ key: 'operatingMode', value: mode })
      .onConflictDoUpdate({ target: settings.key, set: { value: mode, updatedAt: new Date() } });
  }

  /** Stop or resume new registrations. Customers already in the queue are not affected (Q57). */
  async setQueueOpen(actor: Actor, open: boolean) {
    const current = await operatingMode(this.db);
    if (current === 'EMERGENCY') throw conflict('EMERGENCY_ACTIVE', 'Use "Reopen restaurant" to end the emergency first');
    await this.setMode(open ? 'OPEN' : 'CLOSED');
    await recordAudit(this.db, { actorId: actor.id, action: open ? 'QUEUE_OPENED' : 'QUEUE_CLOSED' });
    this.onChange();
  }

  /**
   * Emergency closure (Q58, Q59): no new registrations; every active WhatsApp
   * customer is told; tokens and tables are kept exactly as they are.
   */
  async startEmergency(actor: Actor, reason: string) {
    if ((await operatingMode(this.db)) === 'EMERGENCY') throw conflict('EMERGENCY_ACTIVE', 'Emergency closure is already on');
    await this.setMode('EMERGENCY');
    const eventId = Date.now().toString(36);
    await recordAudit(this.db, { actorId: actor.id, action: 'EMERGENCY_STARTED', details: { reason, eventId } });
    this.onChange();
    const notified = await this.whatsapp.announceEmergency(eventId);
    return { notified };
  }

  /** Reopen after an emergency (Q60). Queue and allocations were never touched. */
  async reopen(actor: Actor) {
    if ((await operatingMode(this.db)) !== 'EMERGENCY') throw conflict('NO_EMERGENCY', 'There is no emergency closure to end');
    await this.setMode('OPEN');
    await recordAudit(this.db, { actorId: actor.id, action: 'EMERGENCY_ENDED' });
    this.onChange();
  }

  // ── End of day (Q61) ──────────────────────────────────────────────────────

  /** What the admin needs to see before closing a day: tokens still active, and the day's numbers. */
  async dayStatus(date = businessDate()) {
    const unresolved = await this.db
      .select({ id: tokens.id, number: tokens.number, status: tokens.status, partySize: tokens.partySize, businessDate: tokens.businessDate })
      .from(tokens)
      .where(and(inArray(tokens.status, [...ACTIVE]), lte(tokens.businessDate, date)))
      .orderBy(asc(tokens.businessDate), asc(tokens.number));
    const [closed] = await this.db.select().from(businessDays).where(eq(businessDays.businessDate, date));
    return { date, closed: closed ?? null, unresolved, summary: await this.daySummary(date) };
  }

  private async daySummary(date: string) {
    const rows = await this.db
      .select({ status: tokens.status, source: tokens.source, count: sql<number>`count(*)::int`, people: sql<number>`sum(${tokens.partySize})::int` })
      .from(tokens)
      .where(eq(tokens.businessDate, date))
      .groupBy(tokens.status, tokens.source);
    const sum = (f: (r: (typeof rows)[number]) => boolean, k: 'count' | 'people' = 'count') =>
      rows.filter(f).reduce((s, r) => s + (r[k] ?? 0), 0);
    return {
      tokens: sum(() => true),
      completed: sum((r) => r.status === 'COMPLETED'),
      peopleServed: sum((r) => r.status === 'COMPLETED', 'people'),
      cancelled: sum((r) => r.status === 'CANCELLED'),
      whatsapp: sum((r) => r.source === 'WHATSAPP'),
      walkIn: sum((r) => r.source === 'WALKIN'),
      offline: sum((r) => r.source === 'OFFLINE'),
    };
  }

  /**
   * Close a business day (Q61). Refused while any token from that day (or
   * earlier) is still active: the admin resolves them first. Completed and
   * cancelled tokens stay in history; the next day starts again at token 1.
   */
  async closeDay(actor: Actor, date: string) {
    if (date > businessDate()) throw new AppError(400, 'FUTURE_DATE', 'That day has not started yet');
    const status = await this.dayStatus(date);
    if (status.closed) throw conflict('ALREADY_CLOSED', `${date} is already closed`);
    if (status.unresolved.length > 0) {
      throw conflict('UNRESOLVED_TOKENS', `Resolve ${status.unresolved.length} active token(s) first`, {
        tokens: status.unresolved.map((t) => ({ number: t.number, status: t.status, businessDate: t.businessDate })),
      });
    }
    await this.db.insert(businessDays).values({ businessDate: date, closedAt: new Date(), closedBy: actor.id, summary: status.summary });
    // The day's report is saved now, so its figures never change afterwards (Q64).
    await this.reports.save('DAY', date);
    await recordAudit(this.db, { actorId: actor.id, action: 'DAY_CLOSED', details: { date, ...status.summary } });
    return status.summary;
  }

  // ── Audit log (Q31, Q47) ──────────────────────────────────────────────────

  async audit(filter: { from?: Date; to?: Date; actorId?: string; action?: string; tokenNumber?: number; before?: number; limit?: number }) {
    const conds = [];
    if (filter.from) conds.push(gte(auditEvents.at, filter.from));
    if (filter.to) conds.push(lt(auditEvents.at, filter.to));
    if (filter.actorId) conds.push(eq(auditEvents.actorId, filter.actorId));
    if (filter.action) conds.push(eq(auditEvents.action, filter.action));
    if (filter.before) conds.push(lt(auditEvents.id, filter.before));
    if (filter.tokenNumber !== undefined) {
      const ids = (await this.db.select({ id: tokens.id }).from(tokens).where(eq(tokens.number, filter.tokenNumber))).map((r) => r.id);
      conds.push(
        sql`(${auditEvents.details} ->> 'number' = ${String(filter.tokenNumber)} or ${auditEvents.details} -> 'tokens' @> ${JSON.stringify([filter.tokenNumber])}::jsonb${
          ids.length ? sql` or ${inArray(auditEvents.entityId, ids)}` : sql``
        })`,
      );
    }
    const limit = Math.min(filter.limit ?? 100, 500);
    const rows = await this.db
      .select({
        id: auditEvents.id,
        at: auditEvents.at,
        action: auditEvents.action,
        entityType: auditEvents.entityType,
        entityId: auditEvents.entityId,
        details: auditEvents.details,
        actor: staffUsers.name,
      })
      .from(auditEvents)
      .leftJoin(staffUsers, eq(auditEvents.actorId, staffUsers.id))
      .where(conds.length ? and(...conds) : undefined)
      .orderBy(desc(auditEvents.id))
      .limit(limit + 1);
    return { events: rows.slice(0, limit), more: rows.length > limit };
  }
}
