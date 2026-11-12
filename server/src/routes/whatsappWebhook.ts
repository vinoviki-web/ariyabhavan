import { createHmac, timingSafeEqual } from 'node:crypto';
import type { FastifyPluginAsync } from 'fastify';
import { recordDeliveryStatus } from '../whatsapp/outbox.js';

/** The parts of Meta's webhook body we use. */
type WebhookBody = {
  object?: string;
  entry?: {
    changes?: {
      field?: string;
      value?: {
        /** Which of our WhatsApp numbers the event is for. */
        metadata?: { phone_number_id?: unknown };
        contacts?: { wa_id: string; profile?: { name?: string } }[];
        messages?: {
          id: string;
          from: string;
          type: string;
          text?: { body: string };
          interactive?: { type: string; button_reply?: { id: string; title: string }; list_reply?: { id: string; title: string } };
          button?: { payload?: string; text?: string };
        }[];
        statuses?: { id: string; status: string; errors?: { code?: number; title?: string; message?: string }[] }[];
      };
    }[];
  }[];
};

export function validSignature(appSecret: string, raw: Buffer, header: string | undefined) {
  if (!header?.startsWith('sha256=')) return false;
  const expected = Buffer.from(createHmac('sha256', appSecret).update(raw).digest('hex'));
  const given = Buffer.from(header.slice(7));
  return expected.length === given.length && timingSafeEqual(expected, given);
}

/**
 * Meta WhatsApp Cloud API webhook (Phase 7).
 * GET: Meta checks the address once, using the verify token we chose.
 * POST: incoming customer messages and delivery receipts. Every call must carry
 * a valid signature made with the app secret, or it is refused.
 */
export const whatsappWebhookRoutes: FastifyPluginAsync = async (app) => {
  const { META_VERIFY_TOKEN, META_APP_SECRET, META_PHONE_NUMBER_ID } = app.config;

  // Keep the exact bytes Meta sent: the signature is computed over them.
  app.addContentTypeParser('application/json', { parseAs: 'buffer' }, (_req, body, done) => done(null, body));

  app.get('/', async (req, reply) => {
    const q = req.query as Record<string, string | undefined>;
    if (q['hub.mode'] === 'subscribe' && q['hub.verify_token'] && q['hub.verify_token'] === META_VERIFY_TOKEN) {
      return reply.type('text/plain').send(q['hub.challenge'] ?? '');
    }
    return reply.code(403).send({ error: 'FORBIDDEN' });
  });

  app.post('/', { config: { rateLimit: { max: 600, timeWindow: '1 minute' } } }, async (req, reply) => {
    const raw = req.body as Buffer;
    if (!META_APP_SECRET || !validSignature(META_APP_SECRET, raw, req.headers['x-hub-signature-256'] as string | undefined)) {
      req.log.warn('WhatsApp webhook with a bad signature was refused');
      return reply.code(401).send({ error: 'BAD_SIGNATURE' });
    }
    let body: WebhookBody;
    try {
      body = JSON.parse(raw.toString('utf8'));
    } catch {
      return reply.code(400).send({ error: 'BAD_JSON' });
    }

    for (const entry of body.entry ?? []) {
      for (const change of entry.changes ?? []) {
        const value = change.value;
        if (!value) continue;
        // Only events for our own WhatsApp number. Meta's "Test" button sends sample events with a
        // made-up number ID; those (and events with no number ID at all) are ignored, so they never
        // create contacts, messages, tokens or bot replies. The signature was already checked above.
        const numberId = value.metadata?.phone_number_id;
        if (typeof numberId !== 'string' || numberId !== META_PHONE_NUMBER_ID) {
          req.log.warn(
            {
              reason: typeof numberId === 'string' ? 'phone number ID does not match' : 'no phone number ID',
              messages: Array.isArray(value.messages) ? value.messages.length : 0,
              statuses: Array.isArray(value.statuses) ? value.statuses.length : 0,
            },
            'WhatsApp webhook event ignored: not for our WhatsApp number',
          );
          continue;
        }
        const names = new Map((value.contacts ?? []).map((c) => [c.wa_id, c.profile?.name ?? null]));

        for (const m of value.messages ?? []) {
          const reply_ = m.interactive?.button_reply ?? m.interactive?.list_reply;
          await app.whatsapp.receive({
            phone: m.from,
            profileName: names.get(m.from) ?? null,
            providerMessageId: m.id,
            text: m.text?.body ?? m.button?.text ?? (reply_ ? null : `[${m.type}]`),
            replyId: reply_?.id ?? null,
            replyLabel: reply_?.title ?? null,
          });
        }
        for (const s of value.statuses ?? []) {
          const err = s.errors?.[0];
          await recordDeliveryStatus(app.db, s.id, s.status, err ? `${err.code ?? ''} ${err.title ?? err.message ?? ''}`.trim() : undefined);
        }
      }
    }
    // Always answer 200 quickly, or Meta keeps retrying.
    return { ok: true };
  });
};
