import { createHash, randomBytes } from 'node:crypto';
import { and, eq, gt, isNull } from 'drizzle-orm';
import { recordAudit } from '../audit.js';
import type { Db } from '../db/client.js';
import { passwordResets, staffUsers } from '../db/schema.js';
import { AppError } from '../errors.js';
import type { Mailer } from '../mail.js';
import { hashPassword } from './password.js';
import { deleteUserSessions } from './sessions.js';

export const RESET_LINK_MINUTES = 30;
const hash = (token: string) => createHash('sha256').update(token).digest('hex');

/**
 * Emails a one-time reset link (Q49). Always behaves the same whether or not the
 * email exists, so the form can't be used to discover staff addresses.
 */
export async function requestPasswordReset(db: Db, mailer: Mailer, appUrl: string, email: string) {
  const [user] = await db.select().from(staffUsers).where(eq(staffUsers.email, email.trim().toLowerCase()));
  if (!user || !user.active) return;

  const token = randomBytes(32).toString('base64url');
  await db.insert(passwordResets).values({
    tokenHash: hash(token),
    userId: user.id,
    expiresAt: new Date(Date.now() + RESET_LINK_MINUTES * 60_000),
  });
  const link = `${appUrl.replace(/\/$/, '')}/?reset=${token}`;
  await mailer.send({
    to: user.email,
    subject: 'Reset your Arya Bhavan Queue password',
    body: `Hello ${user.name},\n\nSomeone asked to reset your password. Open this link within ${RESET_LINK_MINUTES} minutes to choose a new one:\n\n${link}\n\nIf it wasn't you, ignore this email; your password stays the same.`,
  });
  await recordAudit(db, { actorId: user.id, action: 'PASSWORD_RESET_REQUESTED' });
}

/** Sets a new password from a reset link. The link works once; all sessions are signed out. */
export async function completePasswordReset(db: Db, token: string, newPassword: string) {
  const now = new Date();
  const [reset] = await db
    .select()
    .from(passwordResets)
    .where(and(eq(passwordResets.tokenHash, hash(token)), isNull(passwordResets.usedAt), gt(passwordResets.expiresAt, now)));
  if (!reset) throw new AppError(400, 'RESET_LINK_INVALID', 'This reset link is invalid or has expired. Ask for a new one.');

  const [user] = await db.select().from(staffUsers).where(eq(staffUsers.id, reset.userId));
  if (!user?.active) throw new AppError(400, 'RESET_LINK_INVALID', 'This reset link is invalid or has expired. Ask for a new one.');

  await db.transaction(async (tx) => {
    const claimed = await tx
      .update(passwordResets)
      .set({ usedAt: now })
      .where(and(eq(passwordResets.tokenHash, reset.tokenHash), isNull(passwordResets.usedAt)))
      .returning();
    if (claimed.length === 0) throw new AppError(400, 'RESET_LINK_INVALID', 'This reset link has already been used.');
    await tx
      .update(staffUsers)
      .set({ passwordHash: await hashPassword(newPassword), mustChangePassword: false, updatedAt: now })
      .where(eq(staffUsers.id, user.id));
  });
  await deleteUserSessions(db, user.id);
  await recordAudit(db, { actorId: user.id, action: 'PASSWORD_RESET_COMPLETED' });
}
