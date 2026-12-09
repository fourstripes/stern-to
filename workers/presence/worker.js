import { DurableObject } from 'cloudflare:workers';

const VERSION = 1;
const ROOM = 'stern-to:global:v1';
const DEFAULT_ORIGIN = 'https://fourstripes.github.io';
const STALE_MS = 60_000;
const MAX_SOCKETS = 256;
const MAX_CLIENT_SOCKETS = 4;
const MAX_MESSAGE_BYTES = 256;
const BURST_MS = 10_000;
const MAX_BURST_MESSAGES = 12;
const CLIENT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function json(body, status = 200, origin = DEFAULT_ORIGIN, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': origin,
      'Vary': 'Origin',
      'X-Content-Type-Options': 'nosniff',
      ...headers
    }
  });
}

function route(request, env) {
  const url = new URL(request.url), origin = env.ALLOWED_ORIGIN || DEFAULT_ORIGIN;
  const fail = (message, status, headers) => json({ error: message }, status, origin, headers);
  if (request.method !== 'GET') return fail('Method not allowed', 405, { Allow: 'GET' });
  if (!['/health', '/v1/count', '/v1/presence'].includes(url.pathname)) return fail('Not found', 404);
  const suppliedOrigin = request.headers.get('Origin');
  if (suppliedOrigin && suppliedOrigin !== origin) return fail('Origin not allowed', 403);
  if (url.pathname !== '/v1/presence') {
    if (url.search) return fail('Unexpected query parameters', 400);
    return { path: url.pathname, origin };
  }
  if (suppliedOrigin !== origin) return fail('Origin required', 403);
  if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return fail('WebSocket required', 426);
  const values = [...url.searchParams];
  if (values.length !== 1 || values[0][0] !== 'client' || !CLIENT_ID.test(values[0][1])) return fail('Invalid client', 400);
  return { path: url.pathname, origin, client: values[0][1].toLowerCase() };
}

export default {
  async fetch(request, env) {
    const target = route(request, env);
    if (target instanceof Response) return target;
    if (target.path === '/health') return json({ ok: true, service: 'stern-to-presence', v: VERSION }, 200, target.origin);
    return env.PRESENCE.getByName(ROOM).fetch(request);
  }
};

// Socket attachments are the presence record. No player profile or play history is stored.
export class PresenceRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sessions = new Map();
    for (const socket of ctx.getWebSockets()) {
      const data = socket.deserializeAttachment();
      if (socket.readyState === 1 && data?.v === VERSION && CLIENT_ID.test(data.client) &&
          typeof data.active === 'boolean' && Number.isFinite(data.lastSeen) && !data.closed) {
        this.sessions.set(socket, data);
      }
    }
  }

  async fetch(request) {
    const target = route(request, this.env);
    if (target instanceof Response) return target;
    const now = Date.now(), expired = this.prune(now);
    if (expired) this.broadcast(now);
    if (target.path === '/v1/count') {
      await this.scheduleAlarm();
      return json(this.snapshot(now), 200, target.origin);
    }
    if (target.path !== '/v1/presence') return json({ error: 'Not found' }, 404, target.origin);
    if (this.sessions.size >= MAX_SOCKETS) return json({ error: 'Presence busy' }, 503, target.origin, { 'Retry-After': '10' });
    const sameClient = [...this.sessions.values()].filter(data => data.client === target.client).length;
    if (sameClient >= MAX_CLIENT_SOCKETS) return json({ error: 'Too many tabs' }, 429, target.origin, { 'Retry-After': '10' });
    const [client, server] = Object.values(new WebSocketPair());
    const data = { v: VERSION, client: target.client, active: false, lastSeen: now, burstAt: now, burstCount: 0, closed: false };
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment(data);
    this.sessions.set(server, data);
    await this.scheduleAlarm();
    return new Response(null, { status: 101, webSocket: client });
  }

  count(now) {
    const clients = new Set();
    for (const [socket, data] of this.sessions) {
      if (socket.readyState === 1 && data.active && now - data.lastSeen < STALE_MS) clients.add(data.client);
    }
    return clients.size;
  }

  snapshot(now) { return { v: VERSION, type: 'count', count: this.count(now), updatedAt: now }; }

  remove(socket, code = 1000, reason = 'Presence ended') {
    const data = this.sessions.get(socket);
    if (data) {
      data.active = false; data.closed = true;
      try { socket.serializeAttachment(data); } catch { /* A disconnected socket is already ineligible. */ }
      this.sessions.delete(socket);
    }
    // Hibernatable sockets still need a reply after a peer Close frame (CLOSING).
    if (socket.readyState < 3) {
      try { socket.close(code, reason); } catch { /* It may already have disconnected. */ }
    }
  }

  prune(now) {
    let changed = false;
    for (const [socket, data] of this.sessions) {
      if (socket.readyState !== 1 || now - data.lastSeen >= STALE_MS) {
        changed = true;
        this.remove(socket, 4000, 'Presence expired');
      }
    }
    return changed;
  }

  send(socket, payload) {
    try { socket.send(payload); return true; }
    catch { this.remove(socket); return false; }
  }

  broadcast(now) {
    // A failed send removes that socket before survivors receive the corrected count.
    let failed;
    do {
      failed = false;
      const payload = JSON.stringify(this.snapshot(now));
      for (const [socket, data] of this.sessions) if (data.active && !this.send(socket, payload)) failed = true;
    } while (failed);
  }

  async scheduleAlarm() {
    const next = this.sessions.size ? Math.min(...[...this.sessions.values()].map(data => data.lastSeen + STALE_MS)) : null;
    const existing = await this.ctx.storage.getAlarm();
    // Keeping an earlier alarm avoids a storage write for every heartbeat.
    if (next !== null && (existing === null || next < existing)) await this.ctx.storage.setAlarm(next);
    else if (next === null && existing !== null) await this.ctx.storage.deleteAlarm();
  }

  async webSocketMessage(socket, message) {
    const now = Date.now(), expired = this.prune(now), before = this.count(now), data = this.sessions.get(socket);
    if (!data) { if (expired) this.broadcast(now); await this.scheduleAlarm(); return; }
    let value, error = 'Invalid presence message', code = 1008;
    if (typeof message !== 'string') code = 1003;
    else if (message.length > MAX_MESSAGE_BYTES || new TextEncoder().encode(message).byteLength > MAX_MESSAGE_BYTES) code = 1009;
    else {
      try { value = JSON.parse(message); } catch { /* Invalid JSON is rejected below. */ }
      if (value && !Array.isArray(value) && value.v === VERSION && value.type === 'presence' &&
          typeof value.active === 'boolean' && Object.keys(value).length === 3) error = '';
    }
    if (!error) {
      if (now - data.burstAt >= BURST_MS) { data.burstAt = now; data.burstCount = 0; }
      if (++data.burstCount > MAX_BURST_MESSAGES) error = 'Presence rate limit';
    }
    if (error) {
      this.remove(socket, code, error);
      this.broadcast(now);
    } else {
      data.active = value.active; data.lastSeen = now;
      socket.serializeAttachment(data);
      if (expired || before !== this.count(now)) {
        this.broadcast(now);
        if (!data.active && !this.send(socket, JSON.stringify(this.snapshot(now)))) this.broadcast(now);
      } else if (!this.send(socket, JSON.stringify(this.snapshot(now)))) this.broadcast(now);
    }
    await this.scheduleAlarm();
  }

  async webSocketClose(socket, code) {
    // Never echo a user-supplied close reason or reserved status code.
    this.remove(socket, code >= 1000 && code < 5000 && ![1004, 1005, 1006, 1015].includes(code) ? code : 1000);
    this.prune(Date.now()); this.broadcast(Date.now());
    await this.scheduleAlarm();
  }

  async webSocketError(socket) { await this.webSocketClose(socket, 1000); }

  async alarm() {
    const now = Date.now();
    if (this.prune(now)) this.broadcast(now);
    await this.scheduleAlarm();
  }
}
