import { eq } from 'drizzle-orm';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { recordAudit } from '../audit.js';
import { hashPassword, MIN_PASSWORD_LENGTH, verifyPassword } from '../auth/password.js';
import {
  createSession,
  deleteSession,
  deleteUserSessions,
  SESSION_COOKIE,
} from '../auth/sessions.js';
import { staffUsers } from '../db/schema.js';
import { completePasswordReset, requestPasswordReset } from '../auth/reset.js';

const loginBody = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1),
});

const changePasswordBody = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(MIN_PASSWORD_LENGTH),
});

// Verified against when the email is unknown, so a wrong email and a wrong
// password take the same time and can't be told apart.
const dummyHash = hashPassword('timing-equaliser-not-a-real-password');

export const authRoutes: FastifyPluginAsync = async (app) => {
  const { db, config } = app;

  const setSessionCookie = (reply: import('fastify').FastifyReply, token: string, expires: Date) =>
    reply.setCookie(SESSION_COOKIE, token, {
      path: '/',
      httpOnly: true,
      sameSite: 'strict',
      secure: config.COOKIE_SECURE,
      expires,
    });

  app.post(
    '/login',
    { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const { email, password } = loginBody.parse(req.body);
      const [user] = await db.select().from(staffUsers).where(eq(staffUsers.email, email)).limit(1);

      const ok = user
        ? user.active && (await verifyPassword(user.passwordHash, password))
        : await verifyPassword(await dummyHash, password).then(() => false);

      if (!user || !ok) {
        await recordAudit(db, {
          actorId: user?.id ?? null,
          action: 'LOGIN_FAILED',
          details: { email },
        });
        return reply.code(401).send({ error: 'INVALID_CREDENTIALS' });
      }

      const session = await createSession(db, user.id, config.SESSION_TTL_HOURS);
      setSessionCookie(reply, session.token, session.expiresAt);
      await recordAudit(db, { actorId: user.id, action: 'LOGIN' });
      return {
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
          mustChangePassword: user.mustChangePassword,
        },
      };
    },
  );

  app.post('/logout', async (req, reply) => {
    const token = req.cookies[SESSION_COOKIE];
    if (token) await deleteSession(db, token);
    if (req.user) await recordAudit(db, { actorId: req.user.id, action: 'LOGOUT' });
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return { ok: true };
  });

  app.get('/me', { preHandler: app.requireSignedIn }, async (req) => ({ user: req.user }));

  app.post('/change-password', { preHandler: app.requireSignedIn }, async (req, reply) => {
    const { currentPassword, newPassword } = changePasswordBody.parse(req.body);
    const userId = req.user!.id;
    const [user] = await db.select().from(staffUsers).where(eq(staffUsers.id, userId)).limit(1);
    if (!user || !(await verifyPassword(user.passwordHash, currentPassword))) {
      return reply.code(400).send({ error: 'WRONG_CURRENT_PASSWORD' });
    }
    if (currentPassword === newPassword) {
      return reply.code(400).send({ error: 'SAME_PASSWORD' });
    }

    await db
      .update(staffUsers)
      .set({
        passwordHash: await hashPassword(newPassword),
        mustChangePassword: false,
        updatedAt: new Date(),
      })
      .where(eq(staffUsers.id, userId));

    // Sign out other devices, then issue a fresh session for this one.
    await deleteUserSessions(db, userId);
    const session = await createSession(db, userId, config.SESSION_TTL_HOURS);
    setSessionCookie(reply, session.token, session.expiresAt);
    await recordAudit(db, { actorId: userId, action: 'PASSWORD_CHANGED' });
    return { ok: true };
  });

  // Forgotten password (Q49): emails a one-time link. Same answer whether or not the email exists.
  app.post(
    '/forgot',
    { config: { rateLimit: { max: 5, timeWindow: '1 minute' } } },
    async (req) => {
      const { email } = z.object({ email: z.string().trim().toLowerCase().email() }).parse(req.body);
      await requestPasswordReset(db, app.mailer, config.APP_URL, email);
      return { ok: true };
    },
  );

  app.post(
    '/reset',
    { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (req) => {
      const { token, newPassword } = z.object({ token: z.string().min(10), newPassword: z.string().min(MIN_PASSWORD_LENGTH) }).parse(req.body);
      await completePasswordReset(db, token, newPassword);
      return { ok: true };
    },
  );
};
