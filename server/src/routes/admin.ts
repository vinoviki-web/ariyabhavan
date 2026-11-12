import { desc } from 'drizzle-orm';
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { latestBackup } from '../db/backups.js';
import { MIN_PASSWORD_LENGTH } from '../auth/password.js';
import { devMail, waMessages } from '../db/schema.js';
import type { Actor } from '../floor/service.js';
import { normalizeIndianMobile } from '../floor/phone.js';
import { AppError } from '../errors.js';
import { recordAudit } from '../audit.js';
import { reportToExcel } from '../reports/excel.js';
import { reportToPdf } from '../reports/pdf.js';
import { getDeliveryPolicy, setDeliveryPolicy } from '../whatsapp/delivery.js';
import { MetaCloudGateway } from '../whatsapp/gateway.js';
import { refusalReason, registrationState } from '../whatsapp/hours.js';
import { TEMPLATES, type TemplateName } from '../whatsapp/templates.js';

const actorOf = (req: FastifyRequest): Actor => ({ id: req.user!.id, role: req.user!.role });
const idParam = z.object({ id: z.string().uuid() });
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$|^24:00$/, 'Use HH:MM');
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');

/** Admin-only screens (Q47). Every route here needs an admin session. */
export const adminRoutes: FastifyPluginAsync = async (app) => {
  const admin = app.admin;
  app.addHook('preHandler', app.requireAdmin);

  // Staff accounts
  app.get('/staff', async () => ({ staff: await admin.listStaff() }));
  app.post('/staff', async (req, reply) => {
    const body = z
      .object({
        name: z.string().trim().min(1).max(80),
        email: z.string().trim().toLowerCase().email(),
        role: z.enum(['ADMIN', 'STAFF']),
        temporaryPassword: z.string().min(MIN_PASSWORD_LENGTH),
      })
      .parse(req.body);
    return reply.code(201).send({ staff: await admin.createStaff(actorOf(req), body) });
  });
  app.patch('/staff/:id', async (req) => {
    const changes = z
      .object({ name: z.string().trim().min(1).max(80).optional(), role: z.enum(['ADMIN', 'STAFF']).optional(), active: z.boolean().optional() })
      .parse(req.body);
    await admin.updateStaff(actorOf(req), idParam.parse(req.params).id, changes);
    return { ok: true };
  });
  app.post('/staff/:id/reset-password', async (req) => {
    const { temporaryPassword } = z.object({ temporaryPassword: z.string().min(MIN_PASSWORD_LENGTH) }).parse(req.body);
    await admin.resetStaffPassword(actorOf(req), idParam.parse(req.params).id, temporaryPassword);
    return { ok: true };
  });

  // Settings
  app.get('/settings', async () => ({ settings: await admin.getSettings() }));
  app.patch('/settings', async (req) => {
    const changes = z
      .object({
        restaurantName: z.string().trim().min(1).max(80).optional(),
        openingHours: z.object({ open: hhmm, close: hhmm }).optional(),
        sharingEnabled: z.boolean().optional(),
      })
      .parse(req.body);
    await admin.updateSettings(actorOf(req), changes);
    return { ok: true };
  });

  // Queue, emergency and reopening (Q57–Q60)
  app.post('/queue/close', async (req) => {
    await admin.setQueueOpen(actorOf(req), false);
    return { ok: true };
  });
  app.post('/queue/open', async (req) => {
    await admin.setQueueOpen(actorOf(req), true);
    return { ok: true };
  });
  app.post('/emergency', async (req) => {
    const { reason } = z.object({ reason: z.string().trim().min(1).max(200) }).parse(req.body);
    return admin.startEmergency(actorOf(req), reason);
  });
  app.post('/reopen', async (req) => {
    await admin.reopen(actorOf(req));
    return { ok: true };
  });

  // Table inventory (Q47)
  app.post('/tables', async (req, reply) => {
    const body = z.object({ number: z.number().int().min(1).max(999), capacity: z.union([z.literal(4), z.literal(6)]) }).parse(req.body);
    return reply.code(201).send({ table: await app.tableAdmin.add(actorOf(req), body) });
  });
  app.post('/tables/:id/active', async (req) => {
    const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(req.params);
    const { active } = z.object({ active: z.boolean() }).parse(req.body);
    await app.tableAdmin.setActive(actorOf(req), id, active);
    return { ok: true };
  });

  // End of day (Q61)
  app.get('/day', async (req) => {
    const { date } = z.object({ date: isoDate.optional() }).parse(req.query);
    return admin.dayStatus(date);
  });
  app.post('/day/close', async (req) => {
    const { date } = z.object({ date: isoDate }).parse(req.body);
    return { summary: await admin.closeDay(actorOf(req), date) };
  });

  // Audit log (Q47)
  app.get('/audit', async (req) => {
    const q = z
      .object({
        from: z.coerce.date().optional(),
        to: z.coerce.date().optional(),
        actorId: z.string().uuid().optional(),
        action: z.string().max(60).optional(),
        tokenNumber: z.coerce.number().int().positive().optional(),
        before: z.coerce.number().int().positive().optional(),
        limit: z.coerce.number().int().min(1).max(500).optional(),
      })
      .parse(req.query);
    return admin.audit(q);
  });

  // Reports (Q62–Q64)
  const reportQuery = z.object({ kind: z.enum(['day', 'week', 'month']).default('day'), date: isoDate.optional() });
  const kindOf = (k: 'day' | 'week' | 'month') => k.toUpperCase() as 'DAY' | 'WEEK' | 'MONTH';

  app.get('/reports', async (req) => {
    const q = reportQuery.parse(req.query);
    return app.reports.get(kindOf(q.kind), q.date);
  });
  app.get('/reports/saved', async () => ({ saved: await app.reports.listSaved() }));
  app.get('/reports/export', async (req, reply) => {
    const q = reportQuery.extend({ format: z.enum(['pdf', 'xlsx']) }).parse(req.query);
    const { report } = await app.reports.get(kindOf(q.kind), q.date);
    const restaurant = String((await admin.getSettings()).restaurantName ?? 'Arya Bhavan');
    const name = `arya-bhavan-${q.kind}-${report.start}`;
    if (q.format === 'pdf') {
      return reply
        .header('content-type', 'application/pdf')
        .header('content-disposition', `attachment; filename="${name}.pdf"`)
        .send(await reportToPdf(report, restaurant));
    }
    const tokens = await app.reports.tokenRows(kindOf(q.kind), report.start);
    return reply
      .header('content-type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      .header('content-disposition', `attachment; filename="${name}.xlsx"`)
      .send(await reportToExcel(report, tokens, restaurant));
  });

  // Connections: which WhatsApp and email setup is active, with test buttons (Phase 7).
  app.get('/connections', async () => ({
    whatsapp: app.whatsapp.gateway.name,
    graphVersion: app.config.WHATSAPP_MODE === 'meta' ? app.config.META_GRAPH_VERSION : null,
    mail: app.mailer.mode,
    appUrl: app.config.APP_URL,
    lastBackupAt: latestBackup(app.config.BACKUP_DIR)?.at.toISOString() ?? null,
  }));
  app.post('/whatsapp/test', async (req) => {
    const { phone } = z.object({ phone: z.string().min(1) }).parse(req.body);
    const normalized = normalizeIndianMobile(phone);
    if (!normalized) throw new AppError(400, 'INVALID_PHONE', 'Enter a 10-digit Indian mobile number');
    // Meta's ready-made "hello_world" template works on a new account before our own templates are approved.
    const result =
      app.whatsapp.gateway.name === 'meta'
        ? await app.whatsapp.gateway.sendTemplate(normalized, { name: 'hello_world', language: 'en_US', params: [] })
        : await app.whatsapp.gateway.send(normalized, { text: 'Test message from Arya Bhavan Queue' });
    await recordAudit(app.db, { actorId: actorOf(req).id, action: 'WHATSAPP_TEST_SENT', details: { to: normalized.slice(-4) } });
    return { ok: true, providerMessageId: result.providerMessageId };
  });
  // Whether WhatsApp customers can get a token right now, and if not, why (Q56, Q66). Read-only.
  app.get('/whatsapp/registration', async () => {
    const staff = app.presence.snapshot();
    const reg = await registrationState(app.db, new Date(), staff.available);
    return {
      open: reg.open,
      reason: refusalReason(reg),
      hours: reg.hours,
      screensOnline: staff.screensOnline,
      pausedSince: reg.noStaff ? staff.pausedSince : null,
      graceMinutes: staff.graceMinutes,
    };
  });
  // WhatsApp screen (Phase 8): account check, template approvals, test/live switch and message log.
  app.get('/whatsapp/overview', async () => {
    const gateway = app.whatsapp.gateway;
    const policy = await getDeliveryPolicy(app.db);
    if (!(gateway instanceof MetaCloudGateway)) return { mode: gateway.name, policy, account: null, templates: null };
    const account = await gateway.account().then(
      (a) => ({ ok: true as const, ...a }),
      (err: Error) => ({ ok: false as const, error: err.message }),
    );
    const wabaId = app.config.META_BUSINESS_ACCOUNT_ID;
    const templates = !wabaId
      ? { ok: false as const, error: 'Add META_BUSINESS_ACCOUNT_ID to the settings file to see approval status.' }
      : await gateway.templates(wabaId).then(
          (found) => ({
            ok: true as const,
            list: (Object.keys(TEMPLATES) as TemplateName[]).flatMap((name) =>
              (['en', 'ta'] as const).map((language) => {
                const t = found.find((f) => f.name === name && f.language === language);
                return { name, language, status: t?.status ?? 'NOT_CREATED', rejectedReason: t?.rejectedReason ?? null };
              }),
            ),
          }),
          (err: Error) => ({ ok: false as const, error: err.message }),
        );
    return { mode: gateway.name, policy, account, templates };
  });
  app.put('/whatsapp/delivery', async (req) => {
    const body = z
      .object({ mode: z.enum(['TEST', 'LIVE']), testRecipients: z.array(z.string()).max(20) })
      .parse(req.body);
    const recipients: string[] = [];
    for (const raw of body.testRecipients) {
      const phone = normalizeIndianMobile(raw);
      if (!phone) throw new AppError(400, 'INVALID_PHONE', `Not a 10-digit Indian mobile number: ${raw}`);
      if (!recipients.includes(phone)) recipients.push(phone);
    }
    const policy = { mode: body.mode, testRecipients: recipients };
    await setDeliveryPolicy(app.db, policy);
    await recordAudit(app.db, {
      actorId: actorOf(req).id,
      action: 'WHATSAPP_DELIVERY_CHANGED',
      details: { mode: policy.mode, testRecipients: recipients.map((p) => p.slice(-4)) },
    });
    // Messages held for a number that is now allowed are not re-sent; only new ones go out.
    return { policy };
  });
  app.get('/whatsapp/messages', async (req) => {
    const q = z.object({ limit: z.coerce.number().int().min(1).max(500).default(100) }).parse(req.query);
    const rows = await app.db.select().from(waMessages).orderBy(desc(waMessages.id)).limit(q.limit);
    return {
      messages: rows.map((m) => {
        const body = m.body as { text?: string | null; replyLabel?: string | null };
        return {
          id: m.id,
          at: (m.sentAt ?? m.createdAt).toISOString(),
          direction: m.direction,
          phone: m.phone,
          kind: m.kind,
          text: body.replyLabel ?? body.text ?? '',
          status: m.status,
          deliveryStatus: m.deliveryStatus,
          templateName: m.templateName,
          error: m.error,
          retryAt: m.status === 'FAILED' ? (m.nextAttemptAt?.toISOString() ?? null) : null,
        };
      }),
    };
  });

  app.post('/mail/test', async (req) => {
    const { to } = z.object({ to: z.string().email() }).parse(req.body);
    await app.mailer.send({ to, subject: 'Arya Bhavan Queue test email', body: 'If you can read this, password-reset emails will work.' });
    return { ok: true };
  });

  // Development email outbox: reset emails appear here instead of being sent.
  if (app.config.MAIL_MODE === 'dev') {
    app.get('/dev-mail', async () => ({ mail: await app.db.select().from(devMail).orderBy(desc(devMail.id)).limit(50) }));
  }
};
