import { and, asc, desc, eq, gte, inArray, lt, lte } from 'drizzle-orm';
import type { Db } from '../db/client.js';
import { allocations, auditEvents, reportSnapshots, restaurantTables, settings, staffUsers, tokens } from '../db/schema.js';
import { businessDate } from '../floor/time.js';
import { buildReport, headline, sizeGroup, type RawData, type Report } from './compute.js';
import { addDays, istClock, istStart, periodOf, previousPeriod, type ReportKind } from './periods.js';

export type ReportWithComparison = Report & {
  previous: { start: string; end: string; headline: ReturnType<typeof headline> } | null;
};

/** One row per party, for the Excel download. Phone numbers are masked (last 4 digits only). */
export type TokenRow = {
  date: string;
  token: number;
  source: string;
  phone: string;
  partySize: number;
  sizeGroup: string;
  sharing: string;
  joined: string;
  seated: string;
  left: string;
  waitMinutes: number | null;
  tables: string;
  outcome: string;
  cancelReason: string;
};

export const maskPhone = (phone: string) => (phone.length >= 4 ? `+91 ••••• •${phone.slice(-4)}` : '••••');

export class ReportService {
  constructor(
    private readonly db: Db,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  private async load(start: string, end: string): Promise<RawData & { phones: Map<string, string> }> {
    const now = this.clock();
    const tokenRows = await this.db
      .select()
      .from(tokens)
      .where(and(gte(tokens.businessDate, start), lte(tokens.businessDate, end)))
      .orderBy(asc(tokens.businessDate), asc(tokens.number));
    const ids = tokenRows.map((t) => t.id);
    const allocRows = ids.length ? await this.db.select().from(allocations).where(inArray(allocations.tokenId, ids)) : [];
    const tableRows = await this.db.select().from(restaurantTables);
    const auditRows = await this.db
      .select({ actorId: auditEvents.actorId, action: auditEvents.action, details: auditEvents.details })
      .from(auditEvents)
      .where(and(gte(auditEvents.at, istStart(start)), lt(auditEvents.at, istStart(addDays(end, 1)))));
    const staff = await this.db.select({ id: staffUsers.id, name: staffUsers.name }).from(staffUsers);
    const [hoursRow] = await this.db.select().from(settings).where(eq(settings.key, 'openingHours'));

    return {
      tokens: tokenRows.map((t) => ({ ...t, businessDate: t.businessDate })),
      allocations: allocRows,
      tables: tableRows,
      audit: auditRows,
      staffNames: new Map(staff.map((s) => [s.id, s.name])),
      hours: (hoursRow?.value as { open: string; close: string } | undefined) ?? { open: '06:00', close: '22:30' },
      now,
      phones: new Map(tokenRows.map((t) => [t.id, t.phone])),
    };
  }

  private async compute(kind: ReportKind, start: string, end: string) {
    return buildReport(kind, start, end, await this.load(start, end));
  }

  private async saved(kind: ReportKind, start: string) {
    const [row] = await this.db
      .select()
      .from(reportSnapshots)
      .where(and(eq(reportSnapshots.kind, kind), eq(reportSnapshots.periodStart, start)));
    return row ? (row.data as ReportWithComparison) : null;
  }

  /**
   * The report for the period containing `date`. A saved report is returned
   * unchanged; otherwise it is calculated now (today and unfinished periods).
   */
  async get(kind: ReportKind, date = businessDate(this.clock())): Promise<{ report: ReportWithComparison; saved: boolean }> {
    const { start, end } = periodOf(kind, date);
    const stored = await this.saved(kind, start);
    if (stored) return { report: stored, saved: true };
    return { report: await this.withComparison(kind, start, end), saved: false };
  }

  private async withComparison(kind: ReportKind, start: string, end: string): Promise<ReportWithComparison> {
    const report = await this.compute(kind, start, end);
    if (kind === 'DAY') return { ...report, previous: null };
    const prev = previousPeriod(kind, start);
    const prevReport = (await this.saved(kind, prev.start)) ?? (await this.compute(kind, prev.start, prev.end));
    return { ...report, previous: { ...prev, headline: headline(prevReport) } };
  }

  /** Saves a report so its figures never change (Q64). Saving twice keeps the first. */
  async save(kind: ReportKind, date: string) {
    const { start, end } = periodOf(kind, date);
    const report = await this.withComparison(kind, start, end);
    await this.db.insert(reportSnapshots).values({ kind, periodStart: start, periodEnd: end, data: report }).onConflictDoNothing();
    return report;
  }

  /**
   * Saves last week's and last month's reports once they have ended, if any
   * token was recorded in them. Runs at start-up and every hour.
   */
  async savePeriodicReports() {
    const today = businessDate(this.clock());
    const saved: string[] = [];
    for (const kind of ['WEEK', 'MONTH'] as const) {
      const current = periodOf(kind, today);
      const last = previousPeriod(kind, current.start);
      if (await this.saved(kind, last.start)) continue;
      const [any] = await this.db
        .select({ id: tokens.id })
        .from(tokens)
        .where(and(gte(tokens.businessDate, last.start), lte(tokens.businessDate, last.end)))
        .limit(1);
      if (!any) continue;
      await this.save(kind, last.start);
      saved.push(`${kind} ${last.start}`);
    }
    return saved;
  }

  listSaved() {
    return this.db
      .select({ kind: reportSnapshots.kind, periodStart: reportSnapshots.periodStart, periodEnd: reportSnapshots.periodEnd, createdAt: reportSnapshots.createdAt })
      .from(reportSnapshots)
      .orderBy(desc(reportSnapshots.periodStart), asc(reportSnapshots.kind))
      .limit(200);
  }

  /** Every party in the period, for the Excel "Tokens" sheet. */
  async tokenRows(kind: ReportKind, date: string): Promise<TokenRow[]> {
    const { start, end } = periodOf(kind, date);
    const raw = await this.load(start, end);
    const tableNo = new Map(raw.tables.map((t) => [t.id, t.number]));
    return raw.tokens.map((t) => {
      // The party's latest table(s): where they sat, or were last held. Joined tables share a creation time.
      const mine = raw.allocations.filter((a) => a.tokenId === t.id);
      const latest = Math.max(...mine.map((a) => a.createdAt.getTime()));
      const seats = mine
        .filter((a) => a.createdAt.getTime() === latest)
        .map((a) => `${tableNo.get(a.tableId)}${a.placement === 'WHOLE' ? '' : a.placement}`)
        .join(' + ');
      return {
        date: t.businessDate,
        token: t.number,
        source: t.source === 'WHATSAPP' ? 'WhatsApp' : t.source === 'OFFLINE' ? 'Paper' : 'Walk-in',
        phone: maskPhone(raw.phones.get(t.id) ?? ''),
        partySize: t.partySize,
        sizeGroup: sizeGroup(t.partySize),
        sharing: t.partySize <= 3 ? (t.sharing ? 'Yes' : 'No') : '—',
        joined: istClock(t.queuedAt.getTime()),
        seated: t.seatedAt ? istClock(t.seatedAt.getTime()) : '',
        left: t.completedAt ? istClock(t.completedAt.getTime()) : '',
        waitMinutes: t.seatedAt ? Math.round((t.seatedAt.getTime() - t.queuedAt.getTime()) / 60_000) : null,
        tables: seats,
        outcome:
          t.status === 'COMPLETED' ? 'Served' : t.status === 'CANCELLED' ? (t.cancelledBy ? 'Cancelled by staff' : 'Cancelled by customer') : t.status === 'SEATED' ? 'Seated (still eating)' : 'Still waiting',
        cancelReason: t.cancelReason ?? '',
      };
    });
  }
}
