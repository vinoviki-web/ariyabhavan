import { and, desc, eq, ne, notLike } from 'drizzle-orm';
import type { Db } from '../db/client.js';
import { auditEvents, changeRequests, staffUsers, suggestionRejections, tokens } from '../db/schema.js';
import { suggest } from '../engine/allocate.js';
import { deriveTableStates } from '../engine/floor.js';
import { queuePositions } from '../engine/queue.js';
import { formatMobile } from './phone.js';
import { operatingMode, sharingEnabled } from './service.js';
import { floorVersion, loadFloor } from './store.js';
import { businessDate } from './time.js';

/** Everything the host screen shows, in one response. */
export async function floorView(db: Db, now = new Date()) {
  const version = await floorVersion(db);
  const { state, tokenRows, allocRows } = await loadFloor(db);
  const share = await sharingEnabled(db);
  const rejected = await db
    .select({ tokenId: suggestionRejections.tokenId, tableId: suggestionRejections.tableId })
    .from(suggestionRejections)
    .where(eq(suggestionRejections.floorVersion, version));

  const rowById = new Map(tokenRows.map((t) => [t.id, t]));
  const positions = queuePositions(state.tokens);
  const minutesSince = (d: Date | null) => (d ? Math.max(0, Math.floor((now.getTime() - d.getTime()) / 60_000)) : null);

  const tokenView = (id: string) => {
    const t = rowById.get(id)!;
    return {
      id: t.id,
      number: t.number,
      name: t.name,
      phone: formatMobile(t.phone),
      partySize: t.partySize,
      sharing: t.sharing,
      source: t.source,
      status: t.status,
      position: positions.get(t.id) ?? null,
      waitingMinutes: minutesSince(t.queuedAt),
      arrived: t.arrivedAt !== null,
      paperRef: t.paperRef,
    };
  };

  const allocIdBySeat = new Map(allocRows.map((a) => [`${a.tableId}:${a.placement}`, a.id]));
  const tables = deriveTableStates(state).map((ts) => {
    const side = (s: (typeof ts.sides)['A'], placement: string) =>
      'tokenId' in s
        ? {
            status: s.status,
            token: tokenView(s.tokenId),
            needsRelease: s.needsRelease,
            allocationId: allocIdBySeat.get(`${ts.table.id}:${placement}`) ?? null,
          }
        : { status: s.status, token: null, needsRelease: false, allocationId: null };
    return {
      id: ts.table.id,
      number: ts.table.number,
      capacity: ts.table.capacity,
      status: ts.status,
      whole: ts.whole ? side(ts.whole, 'WHOLE') : null,
      sides: { A: side(ts.sides.A, 'A'), B: side(ts.sides.B, 'B') },
      needsRelease: ts.needsRelease,
      heldFor: ts.table.reservedFor ? tokenView(ts.table.reservedFor) : null,
    };
  });

  const queue = state.tokens
    .filter((t) => t.status === 'WAITING')
    .sort((a, b) => positions.get(a.id)! - positions.get(b.id)!)
    .map((t) => tokenView(t.id));

  const suggestions = suggest(state, { sharingEnabled: share, rejected });

  // Today's cancelled tokens, newest first, for the Cancelled list. A cancelled token that still
  // holds a seat (cancelled on WhatsApp while a table was held) shows which table needs releasing.
  const today = businessDate(now);
  const cancelledRows = await db
    .select({
      id: tokens.id,
      number: tokens.number,
      name: tokens.name,
      phone: tokens.phone,
      partySize: tokens.partySize,
      sharing: tokens.sharing,
      source: tokens.source,
      paperRef: tokens.paperRef,
      cancelledAt: tokens.cancelledAt,
      cancelReason: tokens.cancelReason,
      cancelledBy: staffUsers.name,
    })
    .from(tokens)
    .leftJoin(staffUsers, eq(tokens.cancelledBy, staffUsers.id))
    .where(and(eq(tokens.businessDate, today), eq(tokens.status, 'CANCELLED')))
    .orderBy(desc(tokens.cancelledAt), desc(tokens.number))
    .limit(200);
  const tableNumberById = new Map(state.tables.map((t) => [t.id, t.number]));
  const cancelled = cancelledRows.map((c) => ({
    id: c.id,
    number: c.number,
    name: c.name,
    phone: formatMobile(c.phone),
    partySize: c.partySize,
    sharing: c.sharing,
    source: c.source,
    paperRef: c.paperRef,
    cancelledAt: c.cancelledAt?.toISOString() ?? null,
    cancelReason: c.cancelReason,
    // Null when the customer cancelled on WhatsApp (no staff member).
    cancelledBy: c.cancelledBy,
    stillHolds: allocRows
      .filter((a) => a.tokenId === c.id)
      .map((a) => ({ table: tableNumberById.get(a.tableId) ?? a.tableId, placement: a.placement, allocationId: a.id })),
  }));

  const activity = await db
    .select({
      id: auditEvents.id,
      at: auditEvents.at,
      action: auditEvents.action,
      details: auditEvents.details,
      actor: staffUsers.name,
    })
    .from(auditEvents)
    .leftJoin(staffUsers, eq(auditEvents.actorId, staffUsers.id))
    .where(and(notLike(auditEvents.action, 'LOGIN%'), ne(auditEvents.action, 'LOGOUT'), ne(auditEvents.action, 'PASSWORD_CHANGED')))
    .orderBy(desc(auditEvents.id))
    .limit(25);

  const requests = await db
    .select()
    .from(changeRequests)
    .where(eq(changeRequests.status, 'PENDING'))
    .orderBy(changeRequests.createdAt);

  return {
    version,
    changeRequests: requests
      .filter((r) => rowById.has(r.tokenId))
      .map((r) => ({
        id: r.id,
        token: tokenView(r.tokenId),
        partySize: r.partySize,
        sharing: r.sharing,
        minutesAgo: minutesSince(r.createdAt),
      })),
    businessDate: businessDate(now),
    sharingEnabled: share,
    operatingMode: await operatingMode(db),
    tables,
    queue,
    // Held, arrived and seated parties, for the "at tables" list.
    atTables: state.tokens.filter((t) => ['HELD', 'ARRIVED', 'SEATED'].includes(t.status)).map((t) => tokenView(t.id)),
    cancelled,
    suggestions,
    activity,
  };
}
