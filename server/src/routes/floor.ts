import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Actor } from '../floor/service.js';
import { paperSheetPdf } from '../floor/paperSheet.js';
import { businessDate } from '../floor/time.js';
import { settings } from '../db/schema.js';
import { eq } from 'drizzle-orm';
import { floorView } from '../floor/view.js';

const uuid = z.string().uuid();
const placementInput = z.object({ tableId: z.number().int().positive(), placement: z.enum(['WHOLE', 'A', 'B']) });
const reason = z.string().trim().min(1).max(300);
const partyChanges = z
  .object({ partySize: z.number().int().min(1).max(30).optional(), sharing: z.boolean().optional() })
  .refine((c) => c.partySize !== undefined || c.sharing !== undefined, 'Nothing to change');

const actorOf = (req: FastifyRequest): Actor => ({ id: req.user!.id, role: req.user!.role });

/** Staff dashboard API for the queue and the floor (Phase 2). */
export const floorRoutes: FastifyPluginAsync = async (app) => {
  const service = app.floor;
  app.addHook('preHandler', app.requireUser);

  app.get('/floor', async () => ({ ...(await floorView(app.db)), whatsappMode: app.whatsapp.gateway.name }));

  // Walk-in or offline paper registration (Q36, Q37, Q67).
  app.post('/tokens', async (req, reply) => {
    const body = z
      .object({
        phone: z.string().min(1),
        partySize: z.number().int().min(1).max(30),
        sharing: z.boolean(),
        name: z.string().max(80).nullish(),
        offline: z.object({ arrivedAt: z.coerce.date(), paperRef: z.string().max(40).nullish() }).optional(),
        // The walk-in agreed to WhatsApp updates, in this language (Phase 7).
        whatsappUpdates: z.object({ language: z.enum(['ta', 'en']) }).optional(),
      })
      .parse(req.body);
    const token = await service.register(actorOf(req), {
      ...body,
      source: body.offline ? 'OFFLINE' : 'WALKIN',
      arrivedAt: body.offline?.arrivedAt,
      paperRef: body.offline?.paperRef,
    });
    if (body.whatsappUpdates && !body.offline) {
      await app.whatsapp.welcomeWalkIn(
        actorOf(req),
        { id: token.id, number: token.number, partySize: token.partySize, sharing: token.sharing, position: token.position, phone: token.phone },
        body.whatsappUpdates.language,
      );
    }
    return reply.code(201).send({ token: { id: token.id, number: token.number } });
  });

  // Confirm a suggestion or allocate by hand. Several items = a sharing pair, confirmed together.
  app.post('/allocations', async (req) => {
    const body = z
      .object({
        items: z.array(z.object({ tokenId: uuid, placements: z.array(placementInput).min(1).max(4) })).min(1).max(2),
        acknowledgeWarnings: z.boolean().optional(),
        fromSuggestion: z.boolean().optional(),
      })
      .parse(req.body);
    return service.allocate(actorOf(req), body.items, body);
  });

  app.post('/suggestions/reject', async (req) => {
    const body = z.object({ tokenIds: z.array(uuid).min(1).max(2), tableId: z.number().int(), reason }).parse(req.body);
    await service.rejectSuggestion(actorOf(req), body);
    return { ok: true };
  });

  const tokenParams = z.object({ id: uuid });
  const reasonBody = z.object({ reason });

  app.post('/tokens/:id/arrive', async (req) => {
    await service.arrive(actorOf(req), tokenParams.parse(req.params).id);
    return { ok: true };
  });
  app.post('/tokens/:id/seat', async (req) => {
    await service.seat(actorOf(req), tokenParams.parse(req.params).id);
    return { ok: true };
  });
  // One group finished eating: frees only its own seats (a shared table's other side stays seated).
  app.post('/tokens/:id/complete', async (req) => {
    await service.completeDining(actorOf(req), tokenParams.parse(req.params).id);
    return { ok: true };
  });
  app.post('/tokens/:id/release', async (req) => {
    await service.release(actorOf(req), tokenParams.parse(req.params).id, reasonBody.parse(req.body).reason);
    return { ok: true };
  });
  app.post('/tokens/:id/cancel', async (req) => {
    await service.cancel(actorOf(req), tokenParams.parse(req.params).id, reasonBody.parse(req.body).reason);
    return { ok: true };
  });
  app.post('/tokens/:id/change', async (req) => {
    const body = z.object({ changes: partyChanges, reason }).parse(req.body);
    await service.changeParty(actorOf(req), tokenParams.parse(req.params).id, body.changes, body.reason);
    return { ok: true };
  });
  app.post('/tokens/:id/move', async (req) => {
    const body = z
      .object({
        placements: z.array(placementInput).min(1).max(4),
        changes: z.object({ partySize: z.number().int().min(1).max(30).optional(), sharing: z.boolean().optional() }).default({}),
        reason,
        acknowledgeWarnings: z.boolean().optional(),
      })
      .parse(req.body);
    await service.move(actorOf(req), tokenParams.parse(req.params).id, body.placements, body.changes, body.reason, body.acknowledgeWarnings);
    return { ok: true };
  });

  const tableParams = z.object({ id: z.coerce.number().int().positive() });

  app.post('/tables/:id/available', async (req) => {
    await service.markAvailable(actorOf(req), tableParams.parse(req.params).id);
    return { ok: true };
  });
  app.post('/tables/:id/occupy', async (req) => {
    await service.occupyManually(actorOf(req), tableParams.parse(req.params).id);
    return { ok: true };
  });
  app.post('/tables/:id/lock', async (req) => {
    await service.lock(actorOf(req), tableParams.parse(req.params).id, reasonBody.parse(req.body).reason);
    return { ok: true };
  });
  app.post('/tables/:id/unlock', async (req) => {
    await service.unlock(actorOf(req), tableParams.parse(req.params).id);
    return { ok: true };
  });
  app.post('/tables/:id/hold', async (req) => {
    const { tokenId } = z.object({ tokenId: uuid }).parse(req.body);
    await service.reserve(actorOf(req), tableParams.parse(req.params).id, tokenId);
    return { ok: true };
  });
  app.post('/tables/:id/release-hold', async (req) => {
    await service.unreserve(actorOf(req), tableParams.parse(req.params).id);
    return { ok: true };
  });
  // ── Paper mode (Q66–Q68) ──────────────────────────────────────────────────

  // A printable, pre-numbered paper queue sheet to keep at the entrance.
  app.get('/paper-sheet', async (req, reply) => {
    const q = z.object({ start: z.coerce.number().int().min(1).max(999).default(1), rows: z.coerce.number().int().min(1).max(200).default(40) }).parse(req.query);
    const [name] = await app.db.select().from(settings).where(eq(settings.key, 'restaurantName'));
    const pdf = await paperSheetPdf({ ...q, restaurant: String(name?.value ?? 'Arya Bhavan') });
    return reply
      .header('content-type', 'application/pdf')
      .header('content-disposition', `inline; filename="paper-queue-sheet-P${q.start}.pdf"`)
      .send(pdf);
  });

  // Type in one row from the paper sheet after an outage (Q67).
  const atTime = z.coerce.date();
  app.post('/offline-entries', async (req, reply) => {
    const body = z
      .object({
        paperRef: z.string().trim().min(1).max(20),
        arrivedAt: atTime,
        phone: z.string().min(1),
        partySize: z.number().int().min(1).max(30),
        sharing: z.boolean().default(false),
        name: z.string().max(80).nullish(),
        outcome: z.discriminatedUnion('kind', [
          z.object({ kind: z.literal('WAITING') }),
          z.object({ kind: z.literal('SEATED'), placements: z.array(placementInput).min(1).max(4), seatedAt: atTime }),
          z.object({ kind: z.literal('LEFT'), placements: z.array(placementInput).max(4).default([]), seatedAt: atTime, leftAt: atTime }),
          z.object({ kind: z.literal('CANCELLED'), at: atTime.optional() }),
        ]),
        resolveDuplicate: z.enum(['KEEP_EXISTING', 'KEEP_PAPER']).optional(),
      })
      .parse(req.body);
    const result = await app.offline.enter(actorOf(req), body);
    return reply.code(result.skipped ? 200 : 201).send(result);
  });

  app.get('/offline-entries', async (req) => {
    const { date } = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }).parse(req.query);
    return { entries: await app.offline.list(date ?? businessDate()) };
  });

  // Customers' WhatsApp requests to change party size or sharing (Q20, Q21).
  app.post('/change-requests/:id/approve', async (req) => {
    await app.whatsapp.approveRequest(actorOf(req), uuid.parse((req.params as { id: string }).id));
    return { ok: true };
  });
  app.post('/change-requests/:id/decline', async (req) => {
    const { reason: note } = z.object({ reason: reason.optional() }).parse(req.body ?? {});
    await app.whatsapp.declineRequest(actorOf(req), uuid.parse((req.params as { id: string }).id), note);
    return { ok: true };
  });

  app.post('/allocations/:id/release', async (req) => {
    await service.releaseOrphan(actorOf(req), z.object({ id: uuid }).parse(req.params).id);
    return { ok: true };
  });
};
