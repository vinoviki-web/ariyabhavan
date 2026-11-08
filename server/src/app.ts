import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import { ZodError } from 'zod';
import { findSessionUser, SESSION_COOKIE, type SessionUser } from './auth/sessions.js';
import type { Config } from './config.js';
import type { Db } from './db/client.js';
import { authRoutes } from './routes/auth.js';
import { healthRoutes } from './routes/health.js';
import { tableRoutes } from './routes/tables.js';

declare module 'fastify' {
  interface FastifyInstance {
    db: Db;
    config: Config;
    requireUser: (req: FastifyRequest, reply: FastifyReply) => Promise<void>;
    requireAdmin: (req: FastifyRequest, reply: FastifyReply) => Promise<void>;
  }
  interface FastifyRequest {
    user: SessionUser | null;
  }
}

export type AppOptions = { db: Db; config: Config; logger?: boolean };

const webDist = fileURLToPath(new URL('../../web/dist', import.meta.url));

export async function buildApp({ db, config, logger = true }: AppOptions) {
  const app = Fastify({ logger, trustProxy: true });

  app.decorate('db', db);
  app.decorate('config', config);
  app.decorateRequest('user', null);

  await app.register(cookie);
  await app.register(rateLimit, { global: false });

  // Resolve the signed-in user (if any) for every request.
  app.addHook('onRequest', async (req) => {
    const token = req.cookies[SESSION_COOKIE];
    req.user = token ? await findSessionUser(db, token) : null;
  });

  app.decorate('requireUser', async (req: FastifyRequest, reply: FastifyReply) => {
    if (!req.user) return reply.code(401).send({ error: 'NOT_SIGNED_IN' });
  });
  app.decorate('requireAdmin', async (req: FastifyRequest, reply: FastifyReply) => {
    if (!req.user) return reply.code(401).send({ error: 'NOT_SIGNED_IN' });
    if (req.user.role !== 'ADMIN') return reply.code(403).send({ error: 'ADMIN_ONLY' });
  });

  app.setErrorHandler((err, req, reply) => {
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
