import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const source = readFileSync(new URL('../workers/presence/worker.js', import.meta.url), 'utf8')
  .replace(/^import .* from 'cloudflare:workers';\n/, '')
  .replace('export default {', 'const worker = {')
  .replace('export class PresenceRoom', 'class PresenceRoom');
const origin = 'https://fourstripes.github.io';
const clientId = n => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const presence = active => JSON.stringify({ v: 1, type: 'presence', active });

// Only the Cloudflare boundary is fake: HTTP routing, state and handlers execute unchanged.
function fixture() {
  let now = 1_800_000_000_000, alarmAt = null, room;
  const sockets = [], namespaceCalls = [];
  class EdgeResponse {
    constructor(body, init = {}) { this.body = body; this.status = init.status || 200; this.headers = new Headers(init.headers); this.webSocket = init.webSocket; }
    async json() { return JSON.parse(this.body); }
  }
  class Socket {
    readyState = 0;
    sent = [];
    attachment = null;
    closeCalls = 0;
    send(value) { if (this.failSend || this.readyState !== 1) throw new Error('Disconnected'); this.sent.push(JSON.parse(value)); }
    close(code, reason) {
      this.closeCalls++;
      if (this.outgoingClosed || this.readyState === 3) return;
      this.closeCode = code; this.closeReason = reason; this.outgoingClosed = true;
      this.readyState = this.incomingClosed ? 3 : 2;
    }
    serializeAttachment(value) { this.attachment = structuredClone(value); }
    deserializeAttachment() { return structuredClone(this.attachment); }
  }
  const ctx = {
    getWebSockets: () => sockets.filter(socket => socket.readyState !== 3),
    acceptWebSocket(socket) { socket.readyState = 1; sockets.push(socket); },
    storage: {
      async getAlarm() { return alarmAt; },
      async setAlarm(value) { alarmAt = value; },
      async deleteAlarm() { alarmAt = null; }
    }
  };
  const env = { ALLOWED_ORIGIN: origin, PRESENCE: { getByName(name) { namespaceCalls.push(name); return { fetch: request => room.fetch(request) }; } } };
  const api = vm.runInNewContext(source + '\n({ worker, PresenceRoom });', {
    DurableObject: class { constructor(ctx, env) { this.ctx = ctx; this.env = env; } },
    Response: EdgeResponse, URL, TextEncoder, Map, Set,
    Date: class extends Date { static now() { return now; } },
    WebSocketPair: class { constructor() { return { 0: new Socket(), 1: new Socket() }; } }
  });
  room = new api.PresenceRoom(ctx, env);
  const request = (path, options = {}) => new Request('https://presence.example' + path, options);
  return {
    sockets, namespaceCalls, get now() { return now; }, get alarmAt() { return alarmAt; },
    request: (path, options) => api.worker.fetch(request(path, options), env),
    async connect(id, query = '') {
      const response = await api.worker.fetch(request('/v1/presence?client=' + id + query, { headers: { Origin: origin, Upgrade: 'websocket' } }), env);
      return { response, socket: response.status === 101 ? sockets.at(-1) : null };
    },
    message: (socket, value = presence(true)) => room.webSocketMessage(socket, value),
    close: (socket, code = 1000) => room.webSocketClose(socket, code),
    error: socket => room.webSocketError(socket),
    advance(ms) { now += ms; },
    async alarm() { alarmAt = null; await room.alarm(); },
    hibernate() { room = new api.PresenceRoom(ctx, env); },
    async count() { return (await (await api.worker.fetch(request('/v1/count'), env)).json()).count; }
  };
}

test('presence HTTP routes validate upgrades, origins and IDs before joining the room', async () => {
  const h = fixture();
  const health = await h.request('/health');
  assert.deepEqual(await health.json(), { ok: true, service: 'stern-to-presence', v: 1 });
  assert.equal(h.namespaceCalls.length, 0);
  const path = '/v1/presence?client=' + clientId(1), good = { Origin: origin, Upgrade: 'websocket' };
  for (const [url, options, status] of [
    [path, { headers: { Upgrade: 'websocket' } }, 403],
    [path, { headers: { ...good, Origin: 'https://elsewhere.example' } }, 403],
    [path, { headers: { Origin: origin } }, 426],
    ['/v1/presence?client=not-a-uuid', { headers: good }, 400],
    [path + '&room=another-room', { headers: good }, 400],
    [path + '&client=' + clientId(2), { headers: good }, 400],
    [path, { method: 'POST', headers: good }, 405],
    ['/unknown', {}, 404],
    ['/v1/count?room=another-room', {}, 400],
    ['/v1/count', { headers: { Origin: 'https://elsewhere.example' } }, 403]
  ]) assert.equal((await h.request(url, options)).status, status, url);
  assert.equal(h.sockets.length, 0); assert.equal(h.namespaceCalls.length, 0);
  const count = await h.request('/v1/count');
  assert.equal((await count.json()).count, 0); assert.equal(h.sockets.length, 0);
  assert.equal(count.headers.get('Cache-Control'), 'no-store');
  assert.equal(count.headers.get('Access-Control-Allow-Origin'), origin);
  assert.deepEqual(h.namespaceCalls, ['stern-to:global:v1']);
});

test('two distinct active clients receive the shared count without exposing their IDs', async () => {
  const h = fixture(), a = (await h.connect(clientId(1))).socket, b = (await h.connect(clientId(2))).socket;
  assert.equal(await h.count(), 0, 'a connection is not counted until gameplay is active');
  await h.message(a); assert.equal(a.sent.at(-1).count, 1); assert.equal(b.sent.length, 0);
  await h.message(b); assert.equal(a.sent.at(-1).count, 2); assert.equal(b.sent.at(-1).count, 2);
  assert.deepEqual(Object.keys(a.sent.at(-1)), ['v', 'type', 'count', 'updatedAt']);
  assert.equal(a.sent.at(-1).updatedAt, h.now);
  h.advance(20_000); await h.message(a);
  assert.equal(a.sent.at(-1).updatedAt, h.now, 'unchanged counts still acknowledge the heartbeat');
});

test('duplicate tabs count once, and pausing or closing one tab does not remove another active tab', async () => {
  const h = fixture(), a = (await h.connect(clientId(1))).socket, duplicate = (await h.connect(clientId(1))).socket;
  const b = (await h.connect(clientId(2))).socket;
  await h.message(a); await h.message(duplicate); await h.message(b);
  assert.equal(await h.count(), 2);
  await h.message(a, presence(false)); assert.equal(await h.count(), 2);
  await h.close(a); assert.equal(await h.count(), 2);
  await h.close(duplicate); assert.equal(b.sent.at(-1).count, 1);
  const reconnect = (await h.connect(clientId(1))).socket; await h.message(reconnect);
  await h.close(duplicate); assert.equal(await h.count(), 2, 'a late close cannot remove the new connection');
  await h.message(reconnect, presence(false)); assert.equal(b.sent.at(-1).count, 1);
  await h.close(b); assert.equal(await h.count(), 0);
});

test('the alarm expires silent sessions after 60 seconds while refreshed sessions stay active', async () => {
  const h = fixture(), a = (await h.connect(clientId(1))).socket, b = (await h.connect(clientId(2))).socket;
  await h.message(a); await h.message(b);
  assert.equal(h.alarmAt, h.now + 60_000);
  h.advance(45_000); await h.message(b);
  h.advance(15_000); await h.alarm();
  assert.equal(a.closeCode, 4000); assert.equal(b.sent.at(-1).count, 1);
  assert.equal(h.alarmAt, h.now + 45_000);
  h.advance(45_000); await h.alarm();
  assert.equal(await h.count(), 0); assert.equal(h.alarmAt, null);
  await h.message(a); assert.equal(await h.count(), 0, 'expired sockets cannot reactivate');
});

test('peer Close frames receive a closing handshake reply, including after hibernation', async () => {
  const h = fixture(), a = (await h.connect(clientId(1))).socket, b = (await h.connect(clientId(2))).socket;
  await h.message(a); await h.message(b);
  a.incomingClosed = true; a.readyState = 2;
  h.hibernate();
  await h.close(a, 1001);
  assert.equal(a.closeCalls, 1, 'receive-only CLOSING must be acknowledged');
  assert.equal(a.closeCode, 1001); assert.equal(a.readyState, 3);
  assert.equal(b.sent.at(-1).count, 1);
  await h.close(a, 1001); assert.equal(a.closeCalls, 1, 'a completed handshake is not repeated');
  b.readyState = 3; await h.close(b, 1006);
  assert.equal(b.closeCalls, 0, 'an abnormal disconnection has no Close frame to acknowledge');
  assert.equal(await h.count(), 0); assert.equal(h.alarmAt, null);
});

test('hibernation restores active and inactive attachments and preserves expiry and rate limits', async () => {
  const h = fixture(), a = (await h.connect(clientId(1))).socket, b = (await h.connect(clientId(2))).socket;
  await h.message(a); await h.message(b, presence(false));
  for (let i = 0; i < 10; i++) await h.message(a);
  h.hibernate(); assert.equal(await h.count(), 1);
  await h.message(a); assert.equal(a.readyState, 1);
  await h.message(a); assert.equal(a.closeCode, 1008, 'hibernation does not reset the burst budget');
  assert.equal(await h.count(), 0);
  h.hibernate(); assert.equal(await h.count(), 0, 'closing sockets are never revived from attachments');
  h.advance(60_000); await h.alarm(); assert.equal(b.closeCode, 4000); assert.equal(h.alarmAt, null);
});

test('read-only count removes stale players even when the alarm has not run yet', async () => {
  const h = fixture(), a = (await h.connect(clientId(1))).socket;
  await h.message(a); h.advance(60_001);
  assert.equal(await h.count(), 0); assert.equal(a.closeCode, 4000); assert.equal(h.alarmAt, null);
});

test('invalid, oversized and binary presence messages close only the offending client', async () => {
  for (const [message, code] of [
    ['not json', 1008],
    [JSON.stringify({ v: 2, type: 'presence', active: true }), 1008],
    [JSON.stringify({ v: 1, type: 'presence', active: 'true' }), 1008],
    [JSON.stringify({ v: 1, type: 'presence', active: true, count: 100 }), 1008],
    ['x'.repeat(257), 1009],
    [new Uint8Array([1, 2, 3]).buffer, 1003]
  ]) {
    const h = fixture(), a = (await h.connect(clientId(1))).socket, b = (await h.connect(clientId(2))).socket;
    await h.message(a); await h.message(b); await h.message(a, message);
    assert.equal(a.closeCode, code); assert.equal(b.readyState, 1); assert.equal(b.sent.at(-1).count, 1);
  }
});

test('ordinary heartbeats remain valid across burst windows, and send failures update surviving clients', async () => {
  const h = fixture(), a = (await h.connect(clientId(1))).socket, b = (await h.connect(clientId(2))).socket;
  await h.message(a); await h.message(b);
  for (let i = 0; i < 15; i++) { h.advance(20_000); await h.message(a); await h.message(b); }
  assert.equal(await h.count(), 2);
  a.failSend = true; await h.message(a);
  assert.equal(b.sent.at(-1).count, 1); assert.equal(await h.count(), 1);
  await h.error(b); assert.equal(await h.count(), 0);
});

test('socket caps bound duplicate tabs and the global room, and expired slots can be reused', async () => {
  const duplicate = fixture();
  for (let i = 0; i < 4; i++) assert.equal((await duplicate.connect(clientId(1))).response.status, 101);
  assert.equal((await duplicate.connect(clientId(1))).response.status, 429);
  const h = fixture();
  for (let i = 1; i <= 256; i++) assert.equal((await h.connect(clientId(i))).response.status, 101);
  assert.equal((await h.connect(clientId(257))).response.status, 503);
  h.advance(60_000); await h.alarm();
  assert.equal((await h.connect(clientId(257))).response.status, 101);
  assert.equal(await h.count(), 0);
});
