import { asc, desc, eq, sql } from 'drizzle-orm';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { customers, waMessages } from '../db/schema.js';
import { AppError } from '../errors.js';
import { normalizeIndianMobile } from '../floor/phone.js';

/**
 * The built-in WhatsApp simulator (development and training only): staff play
 * customers, and the bot answers exactly as it would on real WhatsApp.
 */
export const simulatorRoutes: FastifyPluginAsync = async (app) => {
  app.addHook('preHandler', app.requireUser);

  // A customer sends a message (typed text, or a tap on a button / list row).
  app.post('/messages', async (req) => {
    const body = z
      .object({
        phone: z.string().min(1),
        profileName: z.string().max(60).nullish(),
        text: z.string().max(1000).nullish(),
        replyId: z.string().max(60).nullish(),
        replyLabel: z.string().max(60).nullish(),
      })
      .refine((b) => b.text || b.replyId, 'Send text or a reply')
      .parse(req.body);
    const phone = normalizeIndianMobile(body.phone);
    if (!phone) throw new AppError(400, 'INVALID_PHONE', 'Enter a 10-digit Indian mobile number');
    await app.whatsapp.receive({ ...body, phone });
    return { ok: true };
  });

  // One conversation, oldest first.
  app.get('/messages', async (req) => {
    const { phone } = z.object({ phone: z.string() }).parse(req.query);
    const normalized = normalizeIndianMobile(phone) ?? phone;
    const rows = await app.db.select().from(waMessages).where(eq(waMessages.phone, normalized)).orderBy(asc(waMessages.id));
    return {
      messages: rows.map((m) => ({ id: m.id, direction: m.direction, body: m.body, kind: m.kind, status: m.status, at: m.createdAt, error: m.error, templateName: m.templateName })),
    };
  });

  // Everyone who has chatted, most recent first.
  app.get('/conversations', async () => {
    const rows = await app.db
      .select({
        phone: waMessages.phone,
        lastAt: sql<string>`max(${waMessages.createdAt})`.as('last_at'),
        name: customers.profileName,
      })
      .from(waMessages)
      .leftJoin(customers, eq(customers.phone, waMessages.phone))
      .groupBy(waMessages.phone, customers.profileName)
      .orderBy(desc(sql`last_at`));
    return { conversations: rows };
  });
};
