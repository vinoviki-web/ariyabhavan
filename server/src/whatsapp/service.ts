import { and, eq } from 'drizzle-orm';
import { recordAudit } from '../audit.js';
import type { Db } from '../db/client.js';
import { changeRequests, customers, tokens } from '../db/schema.js';
import { inArray } from 'drizzle-orm';
import { AppError, notFound } from '../errors.js';
import type { Actor, FloorService } from '../floor/service.js';
import { WhatsAppBot } from './bot.js';
import type { WhatsAppGateway } from './gateway.js';
import { syncNotifications } from './notifier.js';
import { dispatchPending, enqueue, type SendFailure } from './outbox.js';
import { STATUS, T } from './texts.js';
import type { InboundMessage, Lang } from './types.js';

/**
 * Runs the WhatsApp side: incoming messages, automatic notifications and the
 * outbox. Work is done one piece at a time, in order, so a customer's messages
 * are never handled out of sequence and no notification is computed twice.
 */
export class WhatsAppService {
  readonly bot: WhatsAppBot;
  /** A message could not be sent (it may be retried). Carries no phone number or message text. */
  onSendFailed: (failure: SendFailure) => void = () => {};
  private chain: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly db: Db,
    private readonly floor: FloorService,
    readonly gateway: WhatsAppGateway,
    private readonly onRequestsChanged: () => void = () => {},
    private readonly logError: (err: unknown) => void = console.error,
    staffAvailable: () => boolean = () => true,
  ) {
    this.bot = new WhatsAppBot(db, floor, () => new Date(), staffAvailable);
    this.bot.onRequest = onRequestsChanged;
  }

  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.chain.then(fn);
    this.chain = run.catch((err) => this.logError(err));
    return run;
  }

  /** A message arrived from a customer. */
  receive(msg: InboundMessage) {
    return this.serial(async () => {
      await this.bot.handle(msg);
      await this.sendDue();
    });
  }

  /** Something changed on the floor: queue any notifications that are now due and send them. */
  flush() {
    return this.serial(() => this.sendDue());
  }

  /** Resolves once all queued work is finished (used by tests). */
  idle() {
    return this.chain;
  }

  private async sendDue() {
    await syncNotifications(this.db);
    await dispatchPending(this.db, this.gateway, new Date(), (f) => this.onSendFailed(f));
  }

  /**
   * Emergency closure (Q58, Q59): every active token whose customer uses
   * WhatsApp gets one notice with their token, status and what to do.
   * `eventId` makes each emergency announce once, even if retried.
   */
  async announceEmergency(eventId: string) {
    const rows = await this.db
      .select({ id: tokens.id, number: tokens.number, status: tokens.status, phone: tokens.phone, language: customers.language })
      .from(tokens)
      .innerJoin(customers, eq(customers.phone, tokens.phone))
      .where(inArray(tokens.status, ['WAITING', 'HELD', 'ARRIVED', 'SEATED']));
    for (const r of rows) {
      await enqueue(this.db, {
        phone: r.phone,
        tokenId: r.id,
        kind: 'EMERGENCY',
        dedupeKey: `emergency:${eventId}:${r.id}`,
        body: {
          ...T.emergency((r.language ?? 'en') as Lang, r.number, r.status),
          template: { name: 'arya_emergency_closure', language: (r.language ?? 'en') as Lang, params: [String(r.number), STATUS[(r.language ?? 'en') as Lang][r.status]] },
        },
      });
    }
    await this.flush();
    return rows.length;
  }

  /**
   * A walk-in who agreed at the entrance to get WhatsApp updates: record the
   * consent (when, and which staff member asked), their language, and send the
   * token confirmation as an approved template.
   */
  async welcomeWalkIn(
    actor: Actor,
    token: { id: string; number: number; partySize: number; sharing: boolean; position: number; phone: string },
    language: Lang,
  ) {
    const now = new Date();
    await this.db
      .insert(customers)
      .values({ phone: token.phone, language, templateConsentAt: now, templateConsentBy: actor.id })
      .onConflictDoUpdate({ target: customers.phone, set: { language, templateConsentAt: now, templateConsentBy: actor.id } });
    const params = [String(token.number), String(token.partySize), String(token.position)];
    await enqueue(this.db, {
      phone: token.phone,
      tokenId: token.id,
      kind: 'TOKEN_ISSUED',
      dedupeKey: `issued:${token.id}`,
      body: {
        ...T.tokenIssued(language, { number: token.number, partySize: token.partySize, sharing: token.sharing, position: token.position }),
        template: { name: 'arya_token_registered', language, params },
      },
    });
    await recordAudit(this.db, { actorId: actor.id, action: 'WHATSAPP_CONSENT_RECORDED', entityType: 'token', entityId: token.id, details: { number: token.number, language } });
    await this.flush();
  }

  // ── Staff decisions on change requests (Q20, Q21) ─────────────────────────

  async approveRequest(actor: Actor, requestId: string) {
    const req = await this.pendingRequest(requestId);
    // Applies the change under the floor lock; refuses if the party no longer fits its table.
    await this.floor.changeParty(actor, req.tokenId, { partySize: req.partySize, sharing: req.sharing }, 'Customer request on WhatsApp');
    await this.decide(actor, req, 'APPROVED');
    const { phone, lang } = await this.contact(req.tokenId);
    if (lang) await enqueue(this.db, { phone, tokenId: req.tokenId, kind: 'CHANGE_APPROVED', body: T.changeApproved(lang, req.partySize, req.sharing) });
    this.onRequestsChanged();
    await this.flush();
  }

  async declineRequest(actor: Actor, requestId: string, note?: string) {
    const req = await this.pendingRequest(requestId);
    await this.decide(actor, req, 'DECLINED', note);
    const { phone, lang } = await this.contact(req.tokenId);
    if (lang) await enqueue(this.db, { phone, tokenId: req.tokenId, kind: 'CHANGE_DECLINED', body: T.changeDeclined(lang) });
    this.onRequestsChanged();
    await this.flush();
  }

  private async pendingRequest(id: string) {
    const [req] = await this.db
      .select()
      .from(changeRequests)
      .where(and(eq(changeRequests.id, id), eq(changeRequests.status, 'PENDING')));
    if (!req) throw notFound('Pending request');
    return req;
  }

  private async decide(actor: Actor, req: typeof changeRequests.$inferSelect, status: 'APPROVED' | 'DECLINED', note?: string) {
    const updated = await this.db
      .update(changeRequests)
      .set({ status, decidedBy: actor.id, decidedAt: new Date(), note: note ?? null })
      .where(and(eq(changeRequests.id, req.id), eq(changeRequests.status, 'PENDING')))
      .returning({ id: changeRequests.id });
    if (updated.length === 0) throw new AppError(409, 'ALREADY_DECIDED', 'Another staff member already handled this request');
    await recordAudit(this.db, {
      actorId: actor.id,
      action: status === 'APPROVED' ? 'CHANGE_REQUEST_APPROVED' : 'CHANGE_REQUEST_DECLINED',
      entityType: 'token',
      entityId: req.tokenId,
      details: { partySize: req.partySize, sharing: req.sharing, ...(note ? { reason: note } : {}) },
    });
  }

  private async contact(tokenId: string): Promise<{ phone: string; lang: Lang | null }> {
    const [row] = await this.db
      .select({ phone: tokens.phone, language: customers.language })
      .from(tokens)
      .leftJoin(customers, eq(customers.phone, tokens.phone))
      .where(eq(tokens.id, tokenId));
    return { phone: row!.phone, lang: (row?.language as Lang | null) ?? null };
  }
}
