import { and, eq, gt } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { changeRequests, customers, settings, tokens, waMessages, waSessions } from '../../src/db/schema.js';
import { ID } from '../../src/whatsapp/texts.js';
import type { OutboundMessage } from '../../src/whatsapp/types.js';
import { createTestApp, createUser, sessionCookie } from '../helpers.js';

let t: Awaited<ReturnType<typeof createTestApp>>;
let staff: Record<string, string>;
const seen = new Map<string, number>();

beforeEach(async () => {
  t = await createTestApp();
  seen.clear();
  await createUser(t.db, { email: 'staff@test.local', password: 'correct-horse' });
  staff = sessionCookie(
    await t.app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'staff@test.local', password: 'correct-horse' } }),
  );
});
afterEach(async () => t.close());

const full = (phone: string) => `+91${phone}`;

/** Messages the bot sent to this phone since the last call. */
async function inbox(phone: string): Promise<OutboundMessage[]> {
  await t.app.whatsapp.idle();
  const rows = await t.db
    .select()
    .from(waMessages)
    .where(and(eq(waMessages.phone, full(phone)), eq(waMessages.direction, 'OUT'), gt(waMessages.id, seen.get(phone) ?? 0)))
    .orderBy(waMessages.id);
  if (rows.length) seen.set(phone, rows.at(-1)!.id);
  return rows.map((r) => r.body as OutboundMessage);
}

/** The customer sends text, or taps a button / list row ({ tap: id }). Returns the bot's replies. */
async function send(phone: string, input: string | { tap: string }, profileName = 'Priya') {
  await t.app.whatsapp.receive({
    phone,
    profileName,
    ...(typeof input === 'string' ? { text: input } : { replyId: input.tap }),
  });
  return inbox(phone);
}

const texts = (msgs: OutboundMessage[]) => msgs.map((m) => m.text).join('\n---\n');
const ids = (m: OutboundMessage | undefined) => [...(m?.buttons ?? []).map((b) => b.id), ...(m?.list?.rows ?? []).map((r) => r.id)];

/** A customer who has already picked English. */
async function englishCustomer(phone: string) {
  await send(phone, 'hi');
  await send(phone, { tap: ID.LANG_EN });
}

/** Full WhatsApp registration; returns the token row. */
async function registerViaWhatsApp(phone: string, size: number, share = false) {
  await englishCustomer(phone);
  await send(phone, 'REGISTER');
  await send(phone, { tap: ID.SIZE(size) });
  if (size <= 3) await send(phone, { tap: share ? ID.SHARE_YES : ID.SHARE_NO });
  await send(phone, { tap: ID.CONFIRM });
  const [row] = await t.db.select().from(tokens).where(eq(tokens.phone, full(phone)));
  return row!;
}

const api = (method: 'GET' | 'POST', url: string, payload?: object) =>
  t.app.inject({ method, url: `/api${url}`, payload, cookies: staff });

async function walkIn(phone: string, partySize: number) {
  const res = await api('POST', '/tokens', { phone, partySize, sharing: false });
  expect(res.statusCode, res.body).toBe(201);
  return res.json().token as { id: string; number: number };
}

describe('first contact and language (Q42)', () => {
  it('asks for a language, in both languages, then shows the menu in that language', async () => {
    const [first] = await send('9876500001', 'Hello');
    expect(first!.text).toContain('வணக்கம்');
    expect(first!.text).toContain('Welcome');
    expect(ids(first)).toEqual([ID.LANG_TA, ID.LANG_EN]);

    const [menu] = await send('9876500001', { tap: ID.LANG_TA });
    expect(menu!.list?.rows.map((r) => r.id)).toEqual([ID.REGISTER, ID.STATUS, ID.CANCEL, ID.HELP]);
    expect(menu!.list?.rows[0]!.title).toBe('வரிசையில் சேர');
    const [row] = await t.db.select().from(customers).where(eq(customers.phone, full('9876500001')));
    expect(row!.language).toBe('ta');
  });

  it('greetings show the menu; unknown messages get help with the menu', async () => {
    await englishCustomer('9876500002');
    const [menu] = await send('9876500002', 'vanakkam');
    expect(ids(menu)).toContain(ID.REGISTER);
    const [unknown] = await send('9876500002', 'what is today special?');
    expect(unknown!.text).toContain("didn't understand");
    expect(ids(unknown)).toContain(ID.REGISTER);
  });

  it('understands typed Tamil commands', async () => {
    await send('9876500003', 'hi');
    await send('9876500003', { tap: ID.LANG_TA });
    const [reply] = await send('9876500003', 'நிலை');
    expect(reply!.text).toContain('டோக்கன் இல்லை');
  });
});

describe('registration (Q43, Q50, Q53)', () => {
  it('captures the number, asks size and sharing, shows a summary, then gives a token', async () => {
    await englishCustomer('9876500010');
    const [size] = await send('9876500010', 'register');
    expect(size!.text).toBe('How many people, including you?');
    expect(ids(size)).toEqual([...[1, 2, 3, 4, 5, 6].map((n) => ID.SIZE(n)), ID.SIZE('7+')]);

    const [sharing] = await send('9876500010', { tap: ID.SIZE(2) });
    expect(sharing!.text).toContain('Sharing helps everyone get seated sooner');

    const [summary] = await send('9876500010', { tap: ID.SHARE_YES });
    expect(summary!.text).toContain('People: 2');
    expect(summary!.text).toContain('Sharing: Yes');
    expect(ids(summary)).toEqual([ID.CONFIRM, ID.EDIT_SIZE, ID.EDIT_SHARING]);

    // No token until the customer confirms (Q50).
    expect(await t.db.select().from(tokens)).toHaveLength(0);
    const [issued] = await send('9876500010', { tap: ID.CONFIRM });
    expect(issued!.text).toContain('Your token number: 1');
    expect(issued!.text).toContain('Your place in the queue: 1');

    const [row] = await t.db.select().from(tokens);
    expect(row).toMatchObject({ phone: '+919876500010', partySize: 2, sharing: true, source: 'WHATSAPP', name: 'Priya', status: 'WAITING' });
    expect(await t.db.select().from(waSessions)).toHaveLength(0);
  });

  it('does not ask about sharing for 4 or more', async () => {
    await englishCustomer('9876500011');
    await send('9876500011', 'register');
    const [summary] = await send('9876500011', { tap: ID.SIZE(5) });
    expect(summary!.text).toContain('People: 5');
    expect(summary!.text).not.toContain('Sharing');
    expect(ids(summary)).toEqual([ID.CONFIRM, ID.EDIT_SIZE]);
  });

  it('a group of 7+ types the exact number and gets a token, told staff will join tables', async () => {
    await englishCustomer('9876500012');
    await send('9876500012', 'register');
    const [ask] = await send('9876500012', { tap: ID.SIZE('7+') });
    expect(ask!.text).toContain('7 to 30');
    const [bad] = await send('9876500012', '45');
    expect(bad!.text).toContain('from 7 to 30');
    await send('9876500012', '12');
    const [issued] = await send('9876500012', { tap: ID.CONFIRM });
    expect(issued!.text).toContain('Staff will join tables for your group');
    const [row] = await t.db.select().from(tokens);
    expect(row!.partySize).toBe(12);
  });

  it('lets the customer edit size and sharing before confirming (Q53)', async () => {
    await englishCustomer('9876500013');
    await send('9876500013', 'register');
    await send('9876500013', { tap: ID.SIZE(2) });
    await send('9876500013', { tap: ID.SHARE_YES });
    await send('9876500013', { tap: ID.EDIT_SIZE });
    await send('9876500013', { tap: ID.SIZE(3) });
    const [summary] = await send('9876500013', { tap: ID.SHARE_NO });
    expect(summary!.text).toContain('People: 3');
    expect(summary!.text).toContain('Sharing: No');
  });

  it('accepts typed numbers and yes/no instead of taps', async () => {
    await englishCustomer('9876500014');
    await send('9876500014', 'register');
    await send('9876500014', '2');
    await send('9876500014', 'yes');
    const [issued] = await send('9876500014', 'ok');
    expect(issued!.text).toContain('Your token number: 1');
  });
});

describe('unfinished registrations (Q51, Q52, Q54, Q55)', () => {
  it('keeps an unfinished registration and resumes it from the last step', async () => {
    await englishCustomer('9876500020');
    await send('9876500020', 'register');
    await send('9876500020', { tap: ID.SIZE(2) }); // now at the sharing question

    // Later (no timeout), they send REGISTER again: back to the same question.
    const [resumed] = await send('9876500020', 'REGISTER');
    expect(resumed!.text).toContain('sharing a table');
    const [again] = await send('9876500020', 'register');
    expect(again!.text).toContain('sharing a table');

    expect(await t.db.select().from(waSessions)).toHaveLength(1);
    expect(await t.db.select().from(tokens)).toHaveLength(0);
  });

  it('STATUS in the middle of registering does not lose the registration', async () => {
    await englishCustomer('9876500021');
    await send('9876500021', 'register');
    await send('9876500021', { tap: ID.SIZE(4) });
    await send('9876500021', 'status');
    const [summary] = await send('9876500021', 'register');
    expect(summary!.text).toContain('People: 4');
  });

  it('with an active token, REGISTER shows that token and closes any unfinished registration', async () => {
    await registerViaWhatsApp('9876500022', 2);
    const [reply] = await send('9876500022', 'register');
    expect(reply!.text).toContain('You already have token 1 (Waiting)');
    expect(await t.db.select().from(tokens)).toHaveLength(1);
    expect(await t.db.select().from(waSessions)).toHaveLength(0);
  });
});

describe('status (Q40, Q41)', () => {
  it('shows token, people, sharing, status and place in the queue, without a wait estimate', async () => {
    await walkIn('9840000001', 2);
    await registerViaWhatsApp('9876500030', 3, true);
    const [status] = await send('9876500030', 'status');
    expect(status!.text).toBe('Token 2\nPeople: 3\nSharing: Yes\nStatus: Waiting\nPlace in the queue: 2');
    expect(status!.text).not.toMatch(/min/);
  });

  it('a cancelled token is shown as cancelled, and a new registration goes to the end (Q18)', async () => {
    const first = await registerViaWhatsApp('9876500031', 2);
    await send('9876500031', 'cancel');
    await send('9876500031', { tap: ID.CANCEL_YES });
    await walkIn('9840000002', 4);

    const [status] = await send('9876500031', 'status');
    expect(status!.text).toBe(`Your token ${first.number} was cancelled.`);
    expect(ids(status)).toEqual([ID.REGISTER]);

    await send('9876500031', { tap: ID.REGISTER });
    await send('9876500031', { tap: ID.SIZE(2) });
    await send('9876500031', { tap: ID.SHARE_NO });
    const [issued] = await send('9876500031', { tap: ID.CONFIRM });
    expect(issued!.text).toContain('Your token number: 3');
    expect(issued!.text).toContain('Your place in the queue: 2');
  });
});

describe('cancelling (Q17)', () => {
  it('asks first, then cancels and confirms once', async () => {
    await registerViaWhatsApp('9876500040', 2);
    const [ask] = await send('9876500040', 'cancel');
    expect(ids(ask)).toEqual([ID.CANCEL_YES, ID.CANCEL_NO]);
    const replies = await send('9876500040', { tap: ID.CANCEL_YES });
    expect(texts(replies)).toBe('Your token 1 has been cancelled. Hope to see you soon!');
    const [row] = await t.db.select().from(tokens);
    expect(row!.status).toBe('CANCELLED');
  });

  it('"No" keeps the token', async () => {
    await registerViaWhatsApp('9876500041', 2);
    await send('9876500041', 'cancel');
    const [kept] = await send('9876500041', { tap: ID.CANCEL_NO });
    expect(kept!.text).toContain('still in the queue');
  });

  it('cancelling after a table was held leaves it flagged for staff to release', async () => {
    const token = await registerViaWhatsApp('9876500042', 4);
    await api('POST', '/allocations', { items: [{ tokenId: token.id, placements: [{ tableId: 1, placement: 'WHOLE' }] }] });
    await send('9876500042', 'cancel');
    await send('9876500042', { tap: ID.CANCEL_YES });
    const floor = (await api('GET', '/floor')).json();
    expect(floor.tables[0]).toMatchObject({ number: 1, needsRelease: true });
  });

  it('a seated customer is asked to speak to staff', async () => {
    const token = await registerViaWhatsApp('9876500043', 4);
    await api('POST', '/allocations', { items: [{ tokenId: token.id, placements: [{ tableId: 1, placement: 'WHOLE' }] }] });
    await api('POST', `/tokens/${token.id}/seat`);
    await inbox('9876500043');
    const [reply] = await send('9876500043', 'cancel');
    expect(reply!.text).toContain('already seated');
  });
});

describe('automatic messages (Q38, Q39)', () => {
  it('table ready with the table number, then enjoy your meal, each sent once', async () => {
    const token = await registerViaWhatsApp('9876500050', 2, true);
    await inbox('9876500050');
    await api('POST', '/allocations', { items: [{ tokenId: token.id, placements: [{ tableId: 3, placement: 'A' }] }] });
    expect(texts(await inbox('9876500050'))).toBe(
      'Token 1: your table is ready — Table 3, side A. Please come to the entrance and show this message.',
    );

    await api('POST', `/tokens/${token.id}/arrive`);
    await api('POST', `/tokens/${token.id}/seat`);
    expect(texts(await inbox('9876500050'))).toBe('Enjoy your meal! 🙏');

    // Further changes elsewhere do not repeat anything.
    await walkIn('9840000003', 2);
    expect(await inbox('9876500050')).toEqual([]);
  });

  it('tells the customer again if staff move them to another table', async () => {
    const token = await registerViaWhatsApp('9876500051', 4);
    await api('POST', '/allocations', { items: [{ tokenId: token.id, placements: [{ tableId: 1, placement: 'WHOLE' }] }] });
    await inbox('9876500051');
    await api('POST', `/tokens/${token.id}/move`, { placements: [{ tableId: 2, placement: 'WHOLE' }], reason: 'Table 1 wobbles' });
    expect(texts(await inbox('9876500051'))).toContain('Table 2');
  });

  it('staff cancelling sends one cancellation message', async () => {
    const token = await registerViaWhatsApp('9876500052', 2);
    await inbox('9876500052');
    await api('POST', `/tokens/${token.id}/cancel`, { reason: 'Did not come' });
    expect(texts(await inbox('9876500052'))).toBe('Your token 1 has been cancelled. Hope to see you soon!');
    await walkIn('9840000004', 2);
    expect(await inbox('9876500052')).toEqual([]);
  });

  it('position updates only at 5th, 3rd and next, each once', async () => {
    const ahead = [];
    for (let i = 0; i < 6; i++) ahead.push(await walkIn(`98400001${i}0`, 6));
    await registerViaWhatsApp('9876500053', 6); // 7th in line
    await inbox('9876500053');

    const updates: string[] = [];
    for (const [i, w] of ahead.entries()) {
      // Each 6-seater given to the next walk-in moves our customer up by one.
      await api('POST', '/allocations', { items: [{ tokenId: w.id, placements: [{ tableId: 11 + i, placement: 'WHOLE' }] }] });
      updates.push(...(await inbox('9876500053')).map((m) => m.text));
    }
    expect(updates).toEqual([
      'Token 7: you are now number 5 in the queue.',
      'Token 7: you are now number 3 in the queue.',
      "Token 7: you're next! Please come near the entrance.",
    ]);
  });

  it('walk-ins who never messaged on WhatsApp get no WhatsApp messages', async () => {
    const w = await walkIn('9840000005', 4);
    await api('POST', '/allocations', { items: [{ tokenId: w.id, placements: [{ tableId: 1, placement: 'WHOLE' }] }] });
    await t.app.whatsapp.idle();
    expect(await t.db.select().from(waMessages)).toHaveLength(0);
  });

  it('messages outside the 24-hour window are not sent (they need a template, Phase 7)', async () => {
    const token = await registerViaWhatsApp('9876500054', 4);
    await t.db.update(customers).set({ lastInboundAt: new Date(Date.now() - 25 * 3600_000) });
    await api('POST', '/allocations', { items: [{ tokenId: token.id, placements: [{ tableId: 1, placement: 'WHOLE' }] }] });
    await t.app.whatsapp.idle();
    const [ready] = await t.db.select().from(waMessages).where(eq(waMessages.kind, 'TABLE_READY'));
    expect(ready).toMatchObject({ status: 'SKIPPED', error: 'NO_SERVICE_WINDOW' });
  });
});

describe('change requests (Q20, Q21)', () => {
  it('customer asks, staff approve, the token changes and the customer is told', async () => {
    const token = await registerViaWhatsApp('9876500060', 2, true);
    await inbox('9876500060');
    await send('9876500060', { tap: ID.CHANGE });
    const [done] = await send('9876500060', { tap: ID.SIZE(4) });
    expect(done!.text).toContain('sent to staff');

    const floor = (await api('GET', '/floor')).json();
    expect(floor.changeRequests).toEqual([expect.objectContaining({ partySize: 4, sharing: false, token: expect.objectContaining({ number: 1 }) })]);

    const res = await api('POST', `/change-requests/${floor.changeRequests[0].id}/approve`);
    expect(res.statusCode, res.body).toBe(200);
    const [row] = await t.db.select().from(tokens).where(eq(tokens.id, token.id));
    expect(row).toMatchObject({ partySize: 4, sharing: false });
    expect(texts(await inbox('9876500060'))).toBe('Staff approved your change: 4 people.');
  });

  it('staff can decline; the customer is told and nothing changes', async () => {
    const token = await registerViaWhatsApp('9876500061', 2);
    await send('9876500061', { tap: ID.CHANGE });
    await send('9876500061', { tap: ID.SIZE(3) });
    await send('9876500061', { tap: ID.SHARE_YES });
    const [req] = await t.db.select().from(changeRequests);
    await inbox('9876500061');
    await api('POST', `/change-requests/${req!.id}/decline`, { reason: 'Kitchen closing soon' });
    expect(texts(await inbox('9876500061'))).toContain('could not make that change');
    const [row] = await t.db.select().from(tokens).where(eq(tokens.id, token.id));
    expect(row!.partySize).toBe(2);
  });

  it('only one pending request at a time; none once a table is given', async () => {
    const token = await registerViaWhatsApp('9876500062', 2);
    await send('9876500062', { tap: ID.CHANGE });
    await send('9876500062', { tap: ID.SIZE(4) });
    const [pending] = await send('9876500062', { tap: ID.CHANGE });
    expect(pending!.text).toContain('already have a change request');

    await api('POST', '/allocations', { items: [{ tokenId: token.id, placements: [{ tableId: 1, placement: 'WHOLE' }] }] });
    await inbox('9876500062');
    const [later] = await send('9876500062', 'status');
    expect(ids(later)).not.toContain(ID.CHANGE);
  });
});

describe('opening hours (Q56)', () => {
  it('outside hours: no new tokens, but STATUS and CANCEL still work', async () => {
    const token = await registerViaWhatsApp('9876500070', 2);
    await t.db.update(settings).set({ value: { open: '00:00', close: '00:01' } }).where(eq(settings.key, 'openingHours'));

    await englishCustomer('9876500071');
    const [closed] = await send('9876500071', 'register');
    expect(closed!.text).toContain('Opening hours: 00:00–00:01');

    const [status] = await send('9876500070', 'status');
    expect(status!.text).toContain(`Token ${token.number}`);
  });
});

describe('simulator API', () => {
  it('lets staff chat as a customer and read the conversation', async () => {
    const res = await api('POST', '/simulator/messages', { phone: '98765 00080', profileName: 'Test', text: 'hi' });
    expect(res.statusCode, res.body).toBe(200);
    const convo = (await api('GET', '/simulator/messages?phone=9876500080')).json();
    expect(convo.messages.map((m: { direction: string }) => m.direction)).toEqual(['IN', 'OUT']);
    expect(convo.messages[1].status).toBe('SENT');
    const list = (await api('GET', '/simulator/conversations')).json();
    expect(list.conversations[0]).toMatchObject({ phone: '+919876500080', name: 'Test' });
  });

  it('needs a signed-in user', async () => {
    const res = await t.app.inject({ method: 'POST', url: '/api/simulator/messages', payload: { phone: '9876500081', text: 'hi' } });
    expect(res.statusCode).toBe(401);
  });
});
