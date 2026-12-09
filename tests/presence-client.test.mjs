import assert from 'node:assert/strict';
import test from 'node:test';
import { createPresenceClient } from '../src/presence.js';

const URL = 'wss://presence.example.workers.dev/v1/presence';
const KEY = 'sternto-presence-client';
const ID = '12345678-1234-4123-8123-123456789abc';
const OTHER_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';

function fixture(t, overrides = {}) {
  const states = [], sockets = [], tasks = new Map(), listeners = new Map(), values = new Map();
  let time = 1_800_000_000_000, sequence = 0;
  const clock = {
    get now() { return time; },
    setTimeout(callback, delay) { const id = ++sequence; tasks.set(id, { at: time + delay, callback }); return id; },
    clearTimeout(id) { tasks.delete(id); },
    advance(ms) {
      const end = time + ms;
      for (let n = 0; n < 1_000; n++) {
        const next = [...tasks].filter(([, task]) => task.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!next) { time = end; return; }
        time = next[1].at; tasks.delete(next[0]); next[1].callback();
      }
      throw new Error('Presence timer loop did not settle');
    }
  };
  class Socket {
    constructor(url) { this.url = url; this.readyState = 0; this.sent = []; this.closed = []; sockets.push(this); }
    send(data) { if (this.readyState !== 1) throw new Error('Socket is not open'); this.sent.push(JSON.parse(data)); }
    close(code, reason) { this.readyState = 3; this.closed.push({ code, reason }); this.onclose?.({ code }); }
    open() { this.readyState = 1; this.onopen?.(); }
    receive(data) { this.onmessage?.({ data: typeof data === 'string' ? data : JSON.stringify(data) }); }
    disconnect() { this.readyState = 3; this.onclose?.({ code: 1006 }); }
  }
  const storage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
  const eventTarget = {
    addEventListener(type, listener) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(listener); },
    removeEventListener(type, listener) { listeners.get(type)?.delete(listener); },
    emit(type, event = {}) { for (const listener of listeners.get(type) ?? []) listener(event); }
  };
  const options = {
    url: URL, onChange: state => states.push(state), WebSocket: Socket, storage,
    crypto: { randomUUID: () => ID }, eventTarget, isOnline: () => true,
    setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout, random: () => .5,
    ...overrides
  };
  const client = createPresenceClient(options);
  t.after(() => client.destroy());
  const receiveCount = (socket, count = 1, updatedAt = clock.now) => socket.receive({ v: 1, type: 'count', count, updatedAt });
  const start = (count = 1) => { client.setActive(true); const socket = sockets.at(-1); socket.open(); receiveCount(socket, count); return socket; };
  return { client, states, sockets, tasks, listeners, clock, storage, eventTarget, options, receiveCount, start };
}

test('presence is dormant until play starts and sends a heartbeat without inventing a count', t => {
  const h = fixture(t);
  assert.equal(h.sockets.length, 0); assert.equal(h.tasks.size, 0);
  assert.deepEqual(h.states, [{ status: 'offline', count: null }]);
  h.client.setActive(true); h.client.setActive(true);
  assert.equal(h.sockets.length, 1); assert.deepEqual(h.states.at(-1), { status: 'connecting', count: null });
  const socket = h.sockets[0];
  assert.match(socket.url, /[?&]client=12345678-1234-4123-8123-123456789abc(?:&|$)/);
  socket.open(); assert.deepEqual(socket.sent, [{ v: 1, type: 'presence', active: true }]);
  assert.equal(h.states.at(-1).count, null, 'opening a connection does not prove an active count');
  h.receiveCount(socket, 3); assert.deepEqual(h.states.at(-1), { status: 'online', count: 3 });
  h.clock.advance(20_000); assert.equal(socket.sent.length, 2);
  assert.deepEqual(socket.sent[1], { v: 1, type: 'presence', active: true });
  h.receiveCount(socket, 3); assert.equal(h.states.filter(s => s.status === 'online').length, 1, 'unchanged counts do not repeatedly announce');
});

test('pause clears the count, reports inactive and cancels all work until resumed', t => {
  const h = fixture(t), socket = h.start(4);
  h.client.setActive(false);
  assert.deepEqual(socket.sent.at(-1), { v: 1, type: 'presence', active: false });
  assert.equal(socket.closed.length, 1); assert.equal(h.tasks.size, 0);
  assert.deepEqual(h.states.at(-1), { status: 'offline', count: null });
  h.eventTarget.emit('online'); h.clock.advance(120_000); assert.equal(h.sockets.length, 1);
  h.client.setActive(true); const resumed = h.sockets[1];
  assert.equal(resumed.url, socket.url); assert.equal(h.states.at(-1).count, null);
  resumed.open(); h.receiveCount(resumed, 2); assert.deepEqual(h.states.at(-1), { status: 'online', count: 2 });
});

test('late callbacks from a superseded connection cannot restore stale presence or start retries', t => {
  const h = fixture(t), old = h.start(6);
  const oldMessage = old.onmessage, oldClose = old.onclose, oldOpen = old.onopen;
  h.client.setActive(false); h.client.setActive(true);
  const current = h.sockets[1]; current.open(); h.receiveCount(current, 2);
  const pending = h.tasks.size;
  oldMessage({ data: JSON.stringify({ v: 1, type: 'count', count: 99, updatedAt: h.clock.now + 1 }) });
  oldClose(); oldOpen();
  assert.deepEqual(h.states.at(-1), { status: 'online', count: 2 });
  assert.equal(h.tasks.size, pending); assert.equal(h.sockets.length, 2);
});

test('disconnects back off, never show the last count as live, and cancel retries on pause', t => {
  const h = fixture(t), socket = h.start(3); socket.disconnect();
  assert.deepEqual(h.states.at(-1), { status: 'offline', count: null });
  h.clock.advance(999); assert.equal(h.sockets.length, 1);
  h.clock.advance(1); assert.equal(h.sockets.length, 2);
  h.sockets[1].disconnect(); h.clock.advance(1_999); assert.equal(h.sockets.length, 2);
  h.clock.advance(1); assert.equal(h.sockets.length, 3);
  h.sockets[2].disconnect(); h.client.setActive(false); h.clock.advance(120_000);
  assert.equal(h.sockets.length, 3); assert.equal(h.tasks.size, 0);
});

test('a connection stuck opening or missing its first count times out and reconnects', t => {
  const h = fixture(t); h.client.setActive(true);
  h.clock.advance(10_000); assert.equal(h.sockets[0].closed.length, 1);
  assert.deepEqual(h.states.at(-1), { status: 'offline', count: null });
  h.clock.advance(1_000); h.sockets[1].open();
  h.clock.advance(10_000); assert.equal(h.sockets[1].closed.length, 1);
  assert.equal(h.states.at(-1).count, null);
});

test('silent or invalid count messages expire instead of preserving a stale live badge', t => {
  const h = fixture(t), socket = h.start(2);
  const invalid = [
    'not json', null, [], { v: 2, type: 'count', count: 3, updatedAt: h.clock.now },
    { v: 1, type: 'position', count: 3, updatedAt: h.clock.now },
    { v: 1, type: 'count', count: -1, updatedAt: h.clock.now },
    { v: 1, type: 'count', count: 1.2, updatedAt: h.clock.now },
    { v: 1, type: 'count', count: Number.MAX_SAFE_INTEGER + 1, updatedAt: h.clock.now },
    { v: 1, type: 'count', count: 3, updatedAt: -1 },
    { v: 1, type: 'count', count: 3, updatedAt: 'today' },
    { v: 1, type: 'count', count: 3, updatedAt: h.clock.now - 1 },
    ' '.repeat(1_025)
  ];
  h.clock.advance(60_000); invalid.forEach(message => socket.receive(message));
  assert.deepEqual(h.states.at(-1), { status: 'online', count: 2 });
  h.clock.advance(10_000); assert.deepEqual(h.states.at(-1), { status: 'offline', count: null });
  assert.equal(socket.closed.length, 1);
});

test('fresh acknowledgements extend liveness and a real zero is accepted', t => {
  const h = fixture(t), socket = h.start(4);
  h.clock.advance(60_000); h.receiveCount(socket, 0);
  assert.deepEqual(h.states.at(-1), { status: 'online', count: 0 });
  h.clock.advance(60_000); assert.equal(socket.closed.length, 0);
  h.receiveCount(socket, 5); assert.deepEqual(h.states.at(-1), { status: 'online', count: 5 });
});

test('duplicate tabs and refreshes reuse the same anonymous client ID', t => {
  const h = fixture(t); h.start();
  const second = createPresenceClient({ ...h.options, crypto: { randomUUID: () => OTHER_ID } });
  t.after(() => second.destroy()); second.setActive(true);
  assert.equal(h.storage.getItem(KEY), ID); assert.equal(h.sockets[0].url, h.sockets[1].url);
  h.storage.setItem(KEY, OTHER_ID);
  h.eventTarget.emit('storage', { key: KEY, newValue: OTHER_ID, storageArea: h.storage });
  assert.equal(h.sockets[0].closed.length, 1); assert.equal(h.sockets[1].closed.length, 1);
  assert.equal(h.sockets[2].url, h.sockets[3].url); assert.match(h.sockets[2].url, /client=aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee/);
  h.eventTarget.emit('storage', { key: KEY, newValue: ID, storageArea: h.storage });
  assert.equal(h.sockets.length, 4, 'late events cannot reverse the latest shared ID');
});

test('blocked storage still retains one in-memory ID across reconnects', t => {
  const blocked = { getItem() { throw new Error('Storage blocked'); }, setItem() { throw new Error('Storage blocked'); } };
  let ids = 0;
  const h = fixture(t, { storage: blocked, crypto: { randomUUID() { ids++; return ids === 1 ? ID : OTHER_ID; } } });
  const first = h.start(); first.disconnect(); h.clock.advance(1_000);
  assert.equal(ids, 1); assert.equal(first.url, h.sockets[1].url);
});

test('Web Crypto byte generation can supply an anonymous ID when randomUUID is unavailable', t => {
  const h = fixture(t, { crypto: { getRandomValues(bytes) { bytes.fill(17); return bytes; } } });
  h.client.setActive(true);
  assert.match(h.sockets[0].url, /client=11111111-1111-4111-9111-111111111111/);
});

test('offline and online events suspend retries and reconnect only active play', t => {
  const h = fixture(t, { isOnline: () => false }); h.client.setActive(true);
  assert.equal(h.sockets.length, 0); assert.equal(h.tasks.size, 0);
  h.eventTarget.emit('online'); const socket = h.sockets[0]; socket.open(); h.receiveCount(socket, 1);
  h.eventTarget.emit('offline'); assert.equal(socket.closed.length, 1); assert.equal(h.tasks.size, 0);
  h.clock.advance(120_000); assert.equal(h.sockets.length, 1);
  h.eventTarget.emit('online'); assert.equal(h.sockets.length, 2);
  h.client.setActive(false); h.eventTarget.emit('offline'); h.eventTarget.emit('online');
  assert.equal(h.sockets.length, 2);
});

test('invalid endpoints, missing WebSocket or missing secure randomness stay offline without network', t => {
  for (const url of [null, '', 'not a URL', 'https://example.com/v1/presence', 'ws://example.com/v1/presence', 'wss://user:pass@example.com/v1/presence', 'wss://example.com/v1/presence#fragment']) {
    const h = fixture(t, { url }); h.client.setActive(true); h.clock.advance(120_000);
    assert.equal(h.sockets.length, 0); assert.equal(h.tasks.size, 0);
    assert.deepEqual(h.states.at(-1), { status: 'offline', count: null });
  }
  for (const overrides of [{ WebSocket: null }, { crypto: null }]) {
    const h = fixture(t, overrides); h.client.setActive(true);
    assert.equal(h.sockets.length, 0); assert.equal(h.tasks.size, 0);
  }
});

test('constructor failure backs off up to thirty seconds instead of retrying in a loop', t => {
  let attempts = 0;
  const h = fixture(t, { WebSocket: class { constructor() { attempts++; throw new Error('Network unavailable'); } } });
  h.client.setActive(true); assert.equal(attempts, 1);
  for (const delay of [1_000, 2_000, 4_000, 8_000, 16_000, 30_000, 30_000]) {
    h.clock.advance(delay - 1); const before = attempts;
    h.clock.advance(1); assert.equal(attempts, before + 1);
  }
  assert.equal(h.states.at(-1).count, null); h.client.destroy(); assert.equal(h.tasks.size, 0);
});

test('destroy cleans timers, listeners and the socket and prevents any future activation', t => {
  const h = fixture(t), socket = h.start(); h.client.destroy(); h.client.destroy();
  assert.deepEqual(socket.sent.at(-1), { v: 1, type: 'presence', active: false });
  assert.equal(socket.closed.length, 1); assert.equal(h.tasks.size, 0);
  assert.ok([...h.listeners.values()].every(set => set.size === 0));
  h.client.setActive(true); h.eventTarget.emit('online'); h.clock.advance(120_000);
  assert.equal(h.sockets.length, 1); assert.deepEqual(h.states.at(-1), { status: 'offline', count: null });
});

test('a status callback can pause or destroy presence before a connection is created', t => {
  for (const action of ['pause', 'destroy']) {
    let h;
    h = fixture(t, { onChange(state) {
      if (state.status === 'connecting') {
        if (action === 'pause') h.client.setActive(false);
        else h.client.destroy();
      }
    } });
    h.client.setActive(true);
    assert.equal(h.sockets.length, 0); assert.equal(h.tasks.size, 0);
  }
});
