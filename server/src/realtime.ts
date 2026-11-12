import type { FastifyInstance } from 'fastify';
import { Server } from 'socket.io';
import { findSessionUser, SESSION_COOKIE } from './auth/sessions.js';
import type { StaffPresence } from './presence.js';

/**
 * Live updates for every open dashboard (Q65). Only signed-in staff may connect.
 * The server just says "the floor changed"; screens then refetch, so they can
 * never drift out of sync with the database.
 */
export function attachRealtime(app: FastifyInstance, presence: StaffPresence) {
  const io = new Server(app.server, { path: '/socket.io', serveClient: false });

  io.use(async (socket, next) => {
    const cookies = app.parseCookie(socket.handshake.headers.cookie ?? '');
    const token = cookies[SESSION_COOKIE];
    const user = token ? await findSessionUser(app.db, token).catch(() => null) : null;
    if (!user) return next(new Error('NOT_SIGNED_IN'));
    // Not a working staff screen until the temporary password is changed; also keeps WhatsApp paused correctly (Q66).
    if (user.mustChangePassword) return next(new Error('PASSWORD_CHANGE_REQUIRED'));
    socket.data.userId = user.id;
    next();
  });

  io.on('connection', (socket) => {
    presence.connect();
    socket.on('disconnect', () => presence.disconnect());
  });

  app.addHook('onClose', async () => {
    await io.close();
  });
  return io;
}
