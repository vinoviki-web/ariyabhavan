import { desc } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { auditEvents } from '../src/db/schema.js';
import { createTestApp, createUser, sessionCookie } from './helpers.js';

let t: Awaited<ReturnType<typeof createTestApp>>;

beforeEach(async () => {
  t = await createTestApp();
  await createUser(t.db, { email: 'admin@test.local', password: 'correct-horse', role: 'ADMIN' });
});
afterEach(async () => t.close());

const login = (email: string, password: string) =>
  t.app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password } });

describe('login', () => {
  it('signs in with the right password and returns the user', async () => {
    const res = await login('admin@test.local', 'correct-horse');
    expect(res.statusCode).toBe(200);
    expect(res.json().user).toMatchObject({ email: 'admin@test.local', role: 'ADMIN' });

    const cookie = res.cookies.find((c) => c.name === 'sid');
    expect(cookie?.httpOnly).toBe(true);
    expect(cookie?.sameSite).toBe('Strict');
  });

  it('accepts the email in any letter case', async () => {
    const res = await login('  Admin@Test.Local ', 'correct-horse');
    expect(res.statusCode).toBe(200);
  });

  it('rejects a wrong password and an unknown email the same way', async () => {
    const wrongPassword = await login('admin@test.local', 'nope');
    const unknownEmail = await login('ghost@test.local', 'correct-horse');
    expect(wrongPassword.statusCode).toBe(401);
    expect(unknownEmail.statusCode).toBe(401);
    expect(wrongPassword.json()).toEqual(unknownEmail.json());
  });

  it('rejects a deactivated account', async () => {
    await createUser(t.db, { email: 'old@test.local', password: 'correct-horse', active: false });
    expect((await login('old@test.local', 'correct-horse')).statusCode).toBe(401);
  });

  it('records successful and failed logins in the audit log', async () => {
    await login('admin@test.local', 'nope');
    await login('admin@test.local', 'correct-horse');
    const events = await t.db.select().from(auditEvents).orderBy(desc(auditEvents.id));
    expect(events.map((e) => e.action)).toEqual(['LOGIN', 'LOGIN_FAILED']);
  });

  it('rate-limits repeated attempts', async () => {
    const codes = [];
    for (let i = 0; i < 11; i++) codes.push((await login('admin@test.local', 'nope')).statusCode);
    expect(codes.at(-1)).toBe(429);
  });
});

describe('session', () => {
  it('/me needs a session', async () => {
    const res = await t.app.inject({ method: 'GET', url: '/api/auth/me' });
    expect(res.statusCode).toBe(401);
  });

  it('/me returns the signed-in user, and logout ends the session', async () => {
    const cookies = sessionCookie(await login('admin@test.local', 'correct-horse'));
    const me = await t.app.inject({ method: 'GET', url: '/api/auth/me', cookies });
    expect(me.json().user.email).toBe('admin@test.local');

    await t.app.inject({ method: 'POST', url: '/api/auth/logout', cookies });
    const after = await t.app.inject({ method: 'GET', url: '/api/auth/me', cookies });
    expect(after.statusCode).toBe(401);
  });
});

describe('change password', () => {
  it('requires the current password, then works with the new one', async () => {
    const cookies = sessionCookie(await login('admin@test.local', 'correct-horse'));

    const wrong = await t.app.inject({
      method: 'POST',
      url: '/api/auth/change-password',
      cookies,
      payload: { currentPassword: 'nope', newPassword: 'battery-staple' },
    });
    expect(wrong.statusCode).toBe(400);

    const ok = await t.app.inject({
      method: 'POST',
      url: '/api/auth/change-password',
      cookies,
      payload: { currentPassword: 'correct-horse', newPassword: 'battery-staple' },
    });
    expect(ok.statusCode).toBe(200);

    // The old session is signed out; the response carries a fresh one.
    const old = await t.app.inject({ method: 'GET', url: '/api/auth/me', cookies });
    expect(old.statusCode).toBe(401);
    const fresh = await t.app.inject({ method: 'GET', url: '/api/auth/me', cookies: sessionCookie(ok) });
    expect(fresh.json().user.mustChangePassword).toBe(false);

    expect((await login('admin@test.local', 'correct-horse')).statusCode).toBe(401);
    expect((await login('admin@test.local', 'battery-staple')).statusCode).toBe(200);
  });

  it('rejects a new password shorter than 8 characters', async () => {
    const cookies = sessionCookie(await login('admin@test.local', 'correct-horse'));
    const res = await t.app.inject({
      method: 'POST',
      url: '/api/auth/change-password',
      cookies,
      payload: { currentPassword: 'correct-horse', newPassword: 'short' },
    });
    expect(res.statusCode).toBe(400);
  });
});
