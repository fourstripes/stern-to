import { DurableObject } from 'cloudflare:workers';
import { HARBOUR_ROOM, MAX_ROOM_PLAYERS, readHarbourPose } from '../src/shared-harbour-protocol.js';

const GAME_ORIGIN = 'https://fourstripes.github.io';
const MIN_UPDATE_MS = 250;
const PEER_MAX_AGE_MS = 4500;
const SOCKET_MAX_AGE_MS = 15_000;
const OPEN = 1;

function reject(message, status) {
  return new Response(message, { status, headers: { 'Cache-Control': 'no-store' } });
}

export function handleHarbourUpgrade(request, env) {
  if (request.headers.get('Origin') !== GAME_ORIGIN) return reject('Origin not allowed', 403);
  if (request.method !== 'GET') return reject('Expected a GET request', 405);
  if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
    return reject('Expected a WebSocket upgrade', 426);
  }
  if (!env.HARBOUR_ROOM) return reject('Harbour unavailable', 503);
  return env.HARBOUR_ROOM.getByName(HARBOUR_ROOM).fetch(request);
}

export class HarbourRoom extends DurableObject {
  async fetch() {
    const now = Date.now();
    let active = 0;
    for (const socket of this.ctx.getWebSockets()) {
      if (socket.readyState !== OPEN) continue;
      const data = socket.deserializeAttachment();
      if (data && now - data.seen < SOCKET_MAX_AGE_MS) active++;
      else socket.close(1001, 'Inactive');
    }
    if (active >= MAX_ROOM_PLAYERS) return reject('Harbour full', 503);

    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ id: crypto.randomUUID(), seen: now });
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(socket, message) {
    const sender = socket.deserializeAttachment();
    if (!sender || socket.readyState !== OPEN) return;
    const now = Date.now();
    if (sender.pose && now - sender.seen < MIN_UPDATE_MS) return;
    const pose = readHarbourPose(message);
    if (!pose) {
      socket.close(1008, 'Invalid pose');
      return;
    }
    socket.serializeAttachment({ id: sender.id, seen: now, pose });

    // Each update asks for the latest live positions. No broadcast queue or pose history.
    const peers = [];
    for (const peer of this.ctx.getWebSockets()) {
      if (peer === socket || peer.readyState !== OPEN) continue;
      const data = peer.deserializeAttachment();
      if (data?.pose && now - data.seen < PEER_MAX_AGE_MS) peers.push({ id: data.id, ...data.pose });
    }
    socket.send(JSON.stringify({ peers }));
  }

  async webSocketClose(socket, code) {
    if (code !== 1006 && socket.readyState !== 3) socket.close();
  }

  async webSocketError(socket) {
    if (socket.readyState === OPEN) socket.close(1011, 'Connection error');
  }
}
