import { asc } from 'drizzle-orm';
import type { FastifyPluginAsync } from 'fastify';
import { restaurantTables } from '../db/schema.js';

export const tableRoutes: FastifyPluginAsync = async (app) => {
  app.get('/', { preHandler: app.requireUser }, async () => {
    const rows = await app.db
      .select()
      .from(restaurantTables)
      .orderBy(asc(restaurantTables.number));
    return {
      tables: rows.map((t) => ({
        id: t.id,
        number: t.number,
        capacity: t.capacity,
        seatsPerSide: t.capacity / 2,
        active: t.active,
        locked: t.lockedAt !== null,
        lockReason: t.lockReason,
      })),
    };
  });
};
