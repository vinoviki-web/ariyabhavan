import type { Db } from './db/client.js';
import { auditEvents } from './db/schema.js';

export type AuditEntry = {
  actorId: string | null;
  action: string;
  entityType?: string;
  entityId?: string | number;
  details?: Record<string, unknown>;
};

export async function recordAudit(db: Pick<Db, 'insert'>, entry: AuditEntry) {
  await db.insert(auditEvents).values({
    actorId: entry.actorId,
    action: entry.action,
    entityType: entry.entityType ?? null,
    entityId: entry.entityId === undefined ? null : String(entry.entityId),
    details: entry.details ?? null,
  });
}
