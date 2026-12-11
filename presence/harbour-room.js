import { DurableObject } from 'cloudflare:workers';
import { HARBOUR_ROOM, HARBOUR_YACHT_TAKEN, MAX_ROOM_PLAYERS, readHarbourClaim, readHarbourPose } from '../src/shared-harbour-protocol.js';

const GAME_ORIGIN = 'https://fourstripes.github.io';
const MIN_UPDATE_MS = 250;
const PEER_MAX_AGE_MS = 4500;
const SOCKET_MAX_AGE_MS = 15_000;
const OPEN = 1;

function reject(message, status) {
  return new Response(message, { status, headers: { 'Cache-Control': 'no-store' } });
}

function liveAttachment(socket, now) {
  if (socket.readyState !== OPEN) return null;
  const data = socket.deserializeAttachment();
  if (data && now - data.seen < SOCKET_MAX_AGE_MS) return data;
  socket.close(1001, 'Inactive');
  return null;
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
      if (liveAttachment(socket, now)) active++;
    }
    if (active >= MAX_ROOM_PLAYERS) return reject('Harbour full', 503);

    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ id: crypto.randomUUID(), seen: now });
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(socket, message) {
    const now = Date.now();
    const sender = liveAttachment(socket, now);
    if (!sender) return;
    if (sender.pose && now - sender.seen < MIN_UPDATE_MS) return;

    // A cached client can still claim the yacht with its first pose update.
    const pose = readHarbourPose(message);
    const ship = pose?.ship ?? readHarbourClaim(message);
    const assigned = sender.ship ?? sender.pose?.ship;
    if (!ship || (assigned && (!pose || assigned !== ship))) {
      socket.close(1008, 'Invalid yacht or pose');
      return;
    }

    // The check and attachment update are synchronous, and attachments survive hibernation.
    const peers = [];
    for (const peer of this.ctx.getWebSockets()) {
      if (peer === socket) continue;
      const data = liveAttachment(peer, now);
      if (!data) continue;
      const matching = (data.ship ?? data.pose?.ship) === ship;
      const otherOwnsYacht = !assigned || (!sender.ship && (data.ship || data.id < sender.id));
      if (matching && otherOwnsYacht) {
        socket.send(JSON.stringify({ status: 'taken' }));
        socket.close(HARBOUR_YACHT_TAKEN, 'Yacht in use');
        return;
      }
      if (pose && data.pose && now - data.seen < PEER_MAX_AGE_MS) peers.push({ id: data.id, ...data.pose });
    }
    const attachment = { id: sender.id, ship, seen: now };
    if (pose) attachment.pose = pose;
    socket.serializeAttachment(attachment);
    socket.send(JSON.stringify(pose ? { peers } : { status: 'ready' }));
  }

  async webSocketClose(socket, code) {
    if (code !== 1006 && socket.readyState !== 3) socket.close();
  }

  async webSocketError(socket) {
    if (socket.readyState === OPEN) socket.close(1011, 'Connection error');
  }
}
