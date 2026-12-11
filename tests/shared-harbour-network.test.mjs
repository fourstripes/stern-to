import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { createSharedHarbourClient } from '../src/shared-harbour-client.js';
import { HARBOUR_ROOM, readHarbourPose, readHarbourSnapshot } from '../src/shared-harbour-protocol.js';

// The Node suite substitutes only the Workers platform base class.
// The production room handlers and WebSocket protocol still execute unchanged.
const platform = 'data:text/javascript,export class DurableObject { constructor(ctx) { this.ctx = ctx } }';
const hook = registerHooks({
  resolve(name, context, next) {
    return name === 'cloudflare:workers' ? { url: platform, shortCircuit: true } : next(name, context);
  }
});
const { default: worker, HarbourRoom } = await import('../presence/worker.js');
hook.deregister();

const ORIGIN = 'https://fourstripes.github.io';
const SERVICE = 'https://presence.example';
const player = ship => ({ ship, x: 102.34, y: -44, heading: 1.5 });
const peerId = letter => `${letter.repeat(8)}-${letter.repeat(4)}-${letter.repeat(4)}-${letter.repeat(4)}-${letter.repeat(12)}`;

test('the harbour socket is routed separately from the existing count', async () => {
  const calls = [];
  const env = { HARBOUR_ROOM: { getByName(name) {
    return { fetch(request) { calls.push([name, request]); return new Response('room'); } };
  } } };
  const upgrade = (origin = ORIGIN, upgrade = 'websocket', method = 'GET') =>
    new Request(SERVICE + '/harbour-v1', { method, headers: { Origin: origin, Upgrade: upgrade } });
  assert.equal(await (await worker.fetch(upgrade(), env)).text(), 'room');
  assert.equal(calls[0][0], HARBOUR_ROOM);
  assert.equal((await worker.fetch(upgrade('https://elsewhere.example'), env)).status, 403);
  assert.equal((await worker.fetch(upgrade(ORIGIN, 'h2c'), env)).status, 426);
  assert.equal((await worker.fetch(upgrade(ORIGIN, 'websocket', 'POST'), env)).status, 405);
  assert.equal((await worker.fetch(upgrade(), {})).status, 503);
  assert.equal(calls.length, 1);
  const countEnv = { PRESENCE_DB: { prepare() { return { bind() {
    return { async first() { return 7; } };
  } }; } } };
  const count = await worker.fetch(new Request(SERVICE + '/active', { headers: { Origin: ORIGIN } }), countEnv);
  assert.deepEqual(await count.json(), { active: 7 });
});

function roomSocket(id) {
  const messages = [];
  let attachment = { id, seen: Date.now() };
  return {
    readyState: 1, messages,
    deserializeAttachment() { return structuredClone(attachment); },
    serializeAttachment(value) { attachment = structuredClone(value); },
    send(value) { messages.push(value); },
    close(code) { this.readyState = 3; this.code = code; },
    peers() { return readHarbourSnapshot(messages.at(-1)); }
  };
}

test('two boats receive each other’s latest positions, including after the room wakes', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 10_000 });
  const a = roomSocket(peerId('a'));
  const b = roomSocket(peerId('b'));
  const state = { getWebSockets: () => [a, b] };
  let room = new HarbourRoom(state);
  await room.webSocketMessage(a, JSON.stringify(player('gow')));
  assert.deepEqual(a.peers(), []);
  await room.webSocketMessage(b, JSON.stringify({ ...player('luminance'), name: 'omitted' }));
  assert.deepEqual(b.peers(), [{ id: peerId('a'), ...player('gow') }]);

  t.mock.timers.tick(500);
  room = new HarbourRoom(state);
  await room.webSocketMessage(a, JSON.stringify(player('gow')));
  assert.deepEqual(a.peers(), [{ id: peerId('b'), ...player('luminance') }]);
  await room.webSocketMessage(a, JSON.stringify({ ...player('gow'), x: 300 }));
  assert.equal(a.messages.length, 2, 'rapid repeat is dropped');

  t.mock.timers.tick(4500);
  await room.webSocketMessage(a, JSON.stringify(player('gow')));
  assert.deepEqual(a.peers(), [], 'old boats expire from snapshots');
  await room.webSocketMessage(b, JSON.stringify({ ...player('super'), y: 3501 }));
  assert.equal(b.code, 1008);
});

test('pose and snapshot limits reject invalid sizes, vessel IDs and coordinates', () => {
  for (const ship of ['super','ls','standard102','gow','luminance']) {
    assert.deepEqual(readHarbourPose(JSON.stringify(player(ship))), player(ship));
  }
  const stringify = fields => JSON.stringify({ ...player('super'), ...fields });
  for (const bad of ['x'.repeat(1000), '', stringify({ ship: 'ziggy' }), stringify({ x: 3500.1 }),
    stringify({ y: -3500.1 }), stringify({ heading: 4 }), stringify({ x: '1' }), stringify({ y: NaN })]) {
    assert.equal(readHarbourPose(bad), null);
  }
  const peer = { id: peerId('a'), ...player('ls') };
  assert.equal(readHarbourSnapshot(JSON.stringify({ peers: [{ ...peer, id: 'captain' }] })), null);
  assert.equal(readHarbourSnapshot(JSON.stringify({ peers: [peer, peer] })), null);
  assert.equal(readHarbourSnapshot(JSON.stringify({ peers: Array(32).fill(peer) })), null);
});

class BrowserSocket extends EventTarget {
  readyState = 0;
  bufferedAmount = 0;
  sent = [];
  open() {
    this.readyState = 1;
    this.dispatchEvent(new Event('open'));
  }
  send(message) { this.sent.push(readHarbourPose(message)); }
  receive(data) { this.dispatchEvent(new MessageEvent('message', { data })); }
  close() {
    this.readyState = 3;
    this.dispatchEvent(new Event('close'));
  }
}

test('the client publishes a known vessel and reconnects without accepting stale socket messages', t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 5000 });
  const sockets = [], peers = [];
  const other = { id: peerId('f'), ...player('gow') };
  const packet = JSON.stringify({ peers: [other] });
  const local = player('super');
  const client = createSharedHarbourClient({
    endpoint: SERVICE + '/active',
    getPose: () => local,
    onPeers: value => peers.push(value),
    openSocket: url => {
      assert.equal(url, 'wss://presence.example/harbour-v1');
      const connection = new BrowserSocket();
      sockets.push(connection);
      return connection;
    }
  });
  client.start();
  client.start();
  assert.equal(sockets.length, 1);
  sockets[0].open();
  assert.deepEqual(sockets[0].sent, [local]);
  sockets[0].receive(packet);
  assert.deepEqual(peers, [[other]]);

  local.heading = 14;
  t.mock.timers.tick(500);
  assert.equal(sockets[0].sent[1].heading, Math.atan2(Math.sin(14), Math.cos(14)));
  sockets[0].close();
  assert.deepEqual(peers.at(-1), []);
  sockets[0].receive(packet);
  assert.deepEqual(peers.at(-1), []);
  t.mock.timers.tick(1000);
  assert.equal(sockets.length, 2);
  sockets[1].open();
  sockets[1].receive(packet);
  assert.deepEqual(peers.at(-1), [other]);
  client.stop();
  assert.equal(sockets[1].readyState, 3);
  assert.deepEqual(peers.at(-1), []);
  t.mock.timers.tick(32_000);
  assert.equal(sockets.length, 2);
});
