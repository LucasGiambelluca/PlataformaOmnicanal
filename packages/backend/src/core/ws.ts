import type { FastifyInstance } from 'fastify';
import { loadUser } from './auth/middleware.js';
import { bus } from './events.js';

export async function registerWs(app: FastifyInstance) {
  app.get('/ws', { websocket: true }, async (socket, req) => {
    await loadUser(req);
    if (!req.user) { socket.close(4401, 'no auth'); return; }
    const off = bus.subscribe((e) => {
      if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(e));
    });
    socket.on('close', off);
  });
}
