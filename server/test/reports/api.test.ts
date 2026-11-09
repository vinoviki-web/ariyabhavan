import ExcelJS from 'exceljs';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { reportSnapshots, tokens } from '../../src/db/schema.js';
import { businessDate } from '../../src/floor/time.js';
import { addDays, periodOf } from '../../src/reports/periods.js';
import { createTestApp, createUser, sessionCookie } from '../helpers.js';

let t: Awaited<ReturnType<typeof createTestApp>>;
let admin: Record<string, string>;
let staff: Record<string, string>;

beforeEach(async () => {
  t = await createTestApp();
  await createUser(t.db, { email: 'admin@test.local', password: 'correct-horse', role: 'ADMIN' });
  await createUser(t.db, { email: 'staff@test.local', password: 'correct-horse' });
  const login = async (email: string) =>
    sessionCookie(await t.app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: 'correct-horse' } }));
  admin = await login('admin@test.local');
  staff = await login('staff@test.local');
});
afterEach(async () => t.close());

const call = (method: 'GET' | 'POST', url: string, payload?: object, cookies = admin) =>
  t.app.inject({ method, url: `/api${url}`, payload, cookies });

/** A served party: registered, given table 1, seated, table freed. */
async function servedParty(phone: string, partySize = 4) {
  const tok = (await call('POST', '/tokens', { phone, partySize, sharing: false }, staff)).json().token;
  await call('POST', '/allocations', { items: [{ tokenId: tok.id, placements: [{ tableId: 1, placement: 'WHOLE' }] }] }, staff);
  await call('POST', `/tokens/${tok.id}/seat`, undefined, staff);
  await call('POST', '/tables/1/available', undefined, staff);
  return tok;
}

describe('reports API (Q62–Q64)', () => {
  it('only admins can see reports', async () => {
    expect((await call('GET', '/admin/reports', undefined, staff)).statusCode).toBe(403);
    expect((await call('GET', '/admin/reports/export?format=pdf', undefined, staff)).statusCode).toBe(403);
  });

  it("today's report is live; closing the day saves it, and saved figures never change", async () => {
    await servedParty('9840000001');
    let res = (await call('GET', '/admin/reports?kind=day')).json();
    expect(res.saved).toBe(false);
    expect(res.report.customers).toMatchObject({ parties: 1, people: 4 });

    const today = businessDate();
    expect((await call('POST', '/admin/day/close', { date: today })).statusCode).toBe(200);
    res = (await call('GET', '/admin/reports?kind=day')).json();
    expect(res.saved).toBe(true);

    // Even if data changed later, the saved report stays as it was.
    await t.db.update(tokens).set({ partySize: 9 });
    res = (await call('GET', '/admin/reports?kind=day')).json();
    expect(res.report.customers.people).toBe(4);
  });

  it('weekly and monthly reports include the previous period for comparison', async () => {
    await servedParty('9840000002');
    const res = (await call('GET', '/admin/reports?kind=week')).json();
    const { start } = periodOf('WEEK', businessDate());
    expect(res.report).toMatchObject({ kind: 'WEEK', start });
    expect(res.report.previous).toMatchObject({ start: addDays(start, -7), headline: { parties: 0 } });
    expect(res.report.daily).toHaveLength(7);
  });

  it("saves last week's report automatically once the week has ended, only once", async () => {
    const lastWeek = periodOf('WEEK', addDays(periodOf('WEEK', businessDate()).start, -1));
    const tok = await servedParty('9840000003');
    await t.db.update(tokens).set({ businessDate: lastWeek.start }).where(eq(tokens.id, tok.id));

    expect(await t.app.reports.savePeriodicReports()).toContain(`WEEK ${lastWeek.start}`);
    expect(await t.app.reports.savePeriodicReports()).not.toContain(`WEEK ${lastWeek.start}`);
    const saved = await t.db.select().from(reportSnapshots).where(eq(reportSnapshots.kind, 'WEEK'));
    expect(saved).toHaveLength(1);
    const res = (await call('GET', `/admin/reports?kind=week&date=${lastWeek.start}`)).json();
    expect(res).toMatchObject({ saved: true, report: { customers: { parties: 1 } } });
  });

  it('downloads a PDF', async () => {
    await servedParty('9840000004');
    const res = await call('GET', '/admin/reports/export?kind=day&format=pdf');
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    expect(res.headers['content-disposition']).toMatch(/attachment; filename="arya-bhavan-day-\d{4}-\d{2}-\d{2}\.pdf"/);
    expect(res.rawPayload.subarray(0, 5).toString()).toBe('%PDF-');
  });

  it('downloads an Excel workbook with masked phone numbers', async () => {
    await servedParty('9840012345');
    const res = await call('GET', '/admin/reports/export?kind=day&format=xlsx');
    expect(res.statusCode).toBe(200);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(res.rawPayload as unknown as ArrayBuffer);
    expect(wb.worksheets.map((w) => w.name)).toEqual(['Summary', 'Tokens', 'Hourly', 'Queue', 'Tables', 'Staff']);

    const tokensSheet = wb.getWorksheet('Tokens')!;
    const header = (tokensSheet.getRow(1).values as string[]).slice(1);
    const row = (tokensSheet.getRow(2).values as unknown[]).slice(1);
    const cell = (name: string) => row[header.indexOf(name)];
    expect(cell('Phone (masked)')).toBe('+91 ••••• •2345');
    expect(cell('Outcome')).toBe('Served');
    expect(cell('Table')).toBe('1');
    expect(JSON.stringify(wb.worksheets.map((w) => w.getSheetValues()))).not.toContain('9840012345');
  });
});
