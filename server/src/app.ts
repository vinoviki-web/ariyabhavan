import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import { ZodError } from 'zod';
import { deleteExpiredSessions, findSessionUser, SESSION_COOKIE, type SessionUser } from './auth/sessions.js';
import type { Config } from './config.js';
import type { Db } from './db/client.js';
import { AppError } from './errors.js';
import { AdminService } from './admin/service.js';
import { OfflineEntryService } from './floor/offline.js';
import { FloorService, TableAdmin } from './floor/service.js';
import { DevMailer, SmtpMailer, type Mailer } from './mail.js';
import { adminRoutes } from './routes/admin.js';
import { ReportService } from './reports/service.js';
import { StaffPresence } from './presence.js';
import { attachRealtime } from './realtime.js';
import { MetaCloudGateway, SimulatorGateway, type WhatsAppGateway } from './whatsapp/gateway.js';
import { whatsappWebhookRoutes } from './routes/whatsappWebhook.js';
import { WhatsAppService } from './whatsapp/service.js';
import { simulatorRoutes } from './routes/simulator.js';
import { authRoutes } from './routes/auth.js';
import { floorRoutes } from './routes/floor.js';
import { healthRoutes } from './routes/health.js';
import { tableRoutes } from './routes/tables.js';
import { loggerOptions } from './logging.js';

declare module 'fastify' {
  interface FastifyInstance {
    db: Db;
    config: Config;
    /** Signed in, even with a temporary password still to change. Only for /me and changing the password. */
    requireSignedIn: (req: FastifyRequest, reply: FastifyReply) => Promise<void>;
    /** Signed in and past the first-sign-in password change. */
    requireUser: (req: FastifyRequest, reply: FastifyReply) => Promise<void>;
    requireAdmin: (req: FastifyRequest, reply: FastifyReply) => Promise<void>;
    /** Tells every open dashboard to refresh, and sends any WhatsApp messages now due. */
    notifyFloorChanged: () => void;
    floor: FloorService;
    whatsapp: WhatsAppService;
    tableAdmin: TableAdmin;
    admin: AdminService;
    reports: ReportService;
    presence: StaffPresence;
    offline: OfflineEntryService;
    mailer: Mailer;
  }
  interface FastifyRequest {
    user: SessionUser | null;
  }
}

export type AppOptions = { db: Db; config: Config; logger?: boolean };

const webDist = fileURLToPath(new URL('../../web/dist', import.meta.url));

// Only our own scripts; Mantine needs inline styles; live updates use WebSockets to the same address.
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self' ws: wss:",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

export async function buildApp({ db, config, logger = true }: AppOptions) {
  // Request addresses are logged with secret values (Meta's verify token, reset codes) removed.
  const app = Fastify({ logger: logger ? loggerOptions : false, trustProxy: true });

  app.decorate('db', db);
  app.decorate('config', config);
  app.decorateRequest('user', null);

  await app.register(cookie);
  await app.register(rateLimit, { global: false });

  // Browser protections now that the dashboard is reachable from the internet (Phase 8).
  app.addHook('onSend', async (_req, reply) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('X-Frame-Options', 'DENY');
    reply.header('Referrer-Policy', 'same-origin');
    reply.header('Content-Security-Policy', CONTENT_SECURITY_POLICY);
    if (config.COOKIE_SECURE) reply.header('Strict-Transport-Security', 'max-age=15552000');
  });

  // Resolve the signed-in user (if any) for every request.
  app.addHook('onRequest', async (req) => {
    const token = req.cookies[SESSION_COOKIE];
    req.user = token ? await findSessionUser(db, token) : null;
  });

  app.decorate('requireSignedIn', async (req: FastifyRequest, reply: FastifyReply) => {
    if (!req.user) return reply.code(401).send({ error: 'NOT_SIGNED_IN' });
  });
  // A temporary password (new account or admin reset) must be changed before anything else (Q49).
  // The dashboard already shows only the change-password page; this stops direct API calls too.
  app.decorate('requireUser', async (req: FastifyRequest, reply: FastifyReply) => {
    if (!req.user) return reply.code(401).send({ error: 'NOT_SIGNED_IN' });
    if (req.user.mustChangePassword) return reply.code(403).send({ error: 'PASSWORD_CHANGE_REQUIRED' });
  });
  app.decorate('requireAdmin', async (req: FastifyRequest, reply: FastifyReply) => {
    if (!req.user) return reply.code(401).send({ error: 'NOT_SIGNED_IN' });
    if (req.user.mustChangePassword) return reply.code(403).send({ error: 'PASSWORD_CHANGE_REQUIRED' });
    if (req.user.role !== 'ADMIN') return reply.code(403).send({ error: 'ADMIN_ONLY' });
  });

  app.decorate('presence', new StaffPresence(config.STAFF_OFFLINE_PAUSE_MINUTES * 60_000));
  const io = attachRealtime(app, app.presence);
  const logError = (err: unknown) => app.log.error(err);
  const whatsappGateway: WhatsAppGateway =
    config.WHATSAPP_MODE === 'meta'
      ? new MetaCloudGateway({
          accessToken: config.META_ACCESS_TOKEN!,
          phoneNumberId: config.META_PHONE_NUMBER_ID!,
          graphVersion: config.META_GRAPH_VERSION,
        })
      : new SimulatorGateway((phone) => io.emit('wa:message', { phone }));
  app.decorate('notifyFloorChanged', () => {
    io.emit('floor:changed');
    app.whatsapp.flush().catch(logError);
  });
  app.decorate('floor', new FloorService(db, () => app.notifyFloorChanged()));
  app.decorate(
    'whatsapp',
    new WhatsAppService(db, app.floor, whatsappGateway, () => io.emit('floor:changed'), logError, () => app.presence.staffAvailable()),
  );
  // Why a WhatsApp customer got no token: the reason only, never the phone number or message.
  app.whatsapp.bot.onRegistrationRefused = (reason) => {
    const message = 'WhatsApp registration refused';
    if (reason === 'NO_STAFF_SCREEN') app.log.warn({ reason }, `${message}: no staff screen online (open the host screen)`);
    else app.log.info({ reason }, message);
  };
  // A WhatsApp message that could not be sent: type, error code and retry plan only.
  app.whatsapp.onSendFailed = (f) =>
    app.log.warn(
      f,
      f.retryInSeconds === null
        ? 'WhatsApp message not sent: given up (see Admin → WhatsApp)'
        : `WhatsApp message not sent: trying again in ${f.retryInSeconds} s`,
    );
  app.decorate('tableAdmin', new TableAdmin(db, () => app.notifyFloorChanged()));
  app.decorate('offline', new OfflineEntryService(db, () => app.notifyFloorChanged()));
  app.decorate('reports', new ReportService(db));
  app.decorate('admin', new AdminService(db, app.whatsapp, () => app.notifyFloorChanged(), app.reports));
  app.decorate<Mailer>(
    'mailer',
    config.MAIL_MODE === 'smtp'
      ? new SmtpMailer({ host: config.SMTP_HOST, port: config.SMTP_PORT, user: config.SMTP_USER!, pass: config.SMTP_PASS!, from: config.MAIL_FROM })
      : new DevMailer(db),
  );
  // Retry failed WhatsApp sends now and then, even when nothing else happens.
  const retry = setInterval(() => app.whatsapp.flush().catch(logError), 30_000);
  retry.unref();
  // Save last week's and last month's reports once they have ended (Q64): at start-up, then hourly.
  // Also remove expired sign-in sessions, so the sessions table doesn't grow for ever.
  const hourly = () => {
    app.reports.savePeriodicReports().catch(logError);
    deleteExpiredSessions(db).catch(logError);
  };
  app.addHook('onReady', async () => void hourly());
  const hourlyTimer = setInterval(hourly, 3600_000);
  hourlyTimer.unref();
  app.addHook('onClose', async () => {
    clearInterval(retry);
    clearInterval(hourlyTimer);
    await app.whatsapp.idle().catch(() => {});
  });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof AppError) {
      return reply.code(err.statusCode).send({ error: err.code, message: err.message, ...err.details });
    }
    if (err instanceof ZodError) {
      return reply.code(400).send({ error: 'INVALID_INPUT', issues: err.issues });
    }
    const { statusCode: status = 500, message } = err as { statusCode?: number; message?: string };
    if (status >= 500) req.log.error(err);
    return reply.code(status).send({ error: status >= 500 ? 'SERVER_ERROR' : message });
  });

  await app.register(healthRoutes, { prefix: '/api' });
  await app.register(authRoutes, { prefix: '/api/auth' });
  await app.register(tableRoutes, { prefix: '/api/tables' });
  await app.register(floorRoutes, { prefix: '/api' });
  await app.register(adminRoutes, { prefix: '/api/admin' });
  if (config.WHATSAPP_MODE === 'simulator') await app.register(simulatorRoutes, { prefix: '/api/simulator' });
  if (config.WHATSAPP_MODE === 'meta') await app.register(whatsappWebhookRoutes, { prefix: '/api/whatsapp/webhook' });

  // In production the built dashboard is served from the same address.
  if (existsSync(webDist)) {
    await app.register(fastifyStatic, { root: webDist });
    app.setNotFoundHandler((req, reply) =>
      req.url.startsWith('/api/')
        ? reply.code(404).send({ error: 'NOT_FOUND' })
        : reply.sendFile('index.html'),
    );
  }

  return app;
}
