const CLIENT_KEY = 'sternto-presence-client';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const HEARTBEAT_MS = 20_000;
const CONNECT_MS = 10_000;
const FRESH_MS = 70_000;

function defaultStorage() {
  try { return globalThis.localStorage; } catch { return null; }
}

function endpoint(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'wss:' && !url.username && !url.password && !url.hash ? url : null;
  } catch { return null; }
}

function anonymousId(storage, crypto) {
  try {
    const saved = storage?.getItem(CLIENT_KEY);
    if (UUID.test(saved ?? '')) return saved.toLowerCase();
  } catch { /* Private browsing may make storage unavailable. */ }
  let id;
  try {
    id = crypto?.randomUUID?.();
    if (!UUID.test(id ?? '') && crypto?.getRandomValues) {
      const bytes = crypto.getRandomValues(new Uint8Array(16));
      bytes[6] = (bytes[6] & 15) | 64;
      bytes[8] = (bytes[8] & 63) | 128;
      const hex = [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('');
      id = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
    }
  } catch { return null; }
  if (!UUID.test(id ?? '')) return null;
  id = id.toLowerCase();
  try {
    storage?.setItem(CLIENT_KEY, id);
    const saved = storage?.getItem(CLIENT_KEY);
    if (UUID.test(saved ?? '')) return saved.toLowerCase();
  } catch { /* The in-memory ID still covers this page's reconnects. */ }
  return id;
}

/**
 * Tracks anonymous active sessions. The caller owns gameplay/visibility gating.
 * onChange receives { status: 'connecting' | 'online' | 'offline', count: number | null }.
 * Platform overrides make connection failures and timing testable without network access.
 */
export function createPresenceClient(options = {}) {
  const {
    url, onChange = () => {}, WebSocket: Socket = globalThis.WebSocket,
    storage = defaultStorage(), crypto = globalThis.crypto, eventTarget = globalThis,
    setTimeout: setTimer = globalThis.setTimeout.bind(globalThis),
    clearTimeout: clearTimer = globalThis.clearTimeout.bind(globalThis),
    random = Math.random, isOnline = () => globalThis.navigator?.onLine !== false
  } = options;
  const base = endpoint(url);
  let active = false, destroyed = false, socket = null, clientId = null, attempt = 0;
  let retryTimer = null, heartbeatTimer = null, connectTimer = null, freshTimer = null;
  let status = null, count = null, online = true;
  try { online = isOnline() !== false; } catch { /* A socket attempt can establish reachability. */ }

  function report(nextStatus, nextCount = null) {
    if (status === nextStatus && count === nextCount) return;
    status = nextStatus; count = nextCount;
    try { onChange({ status, count }); } catch { /* Presence must not interrupt the game. */ }
  }

  function clearRetry() {
    if (retryTimer !== null) clearTimer(retryTimer);
    retryTimer = null;
  }

  function retire(sendInactive = false) {
    const previous = socket;
    socket = null;
    for (const timer of [heartbeatTimer, connectTimer, freshTimer]) if (timer !== null) clearTimer(timer);
    heartbeatTimer = connectTimer = freshTimer = null;
    if (!previous) return;
    previous.onopen = previous.onmessage = previous.onerror = previous.onclose = null;
    if (sendInactive && previous.readyState === 1) {
      try { previous.send(JSON.stringify({ v: 1, type: 'presence', active: false })); } catch { /* Expiry is the fallback. */ }
    }
    try { previous.close(1000, 'Presence disconnected'); } catch { /* A failed socket can already be closed. */ }
  }

  function retry() {
    if (!active || destroyed || !online || !base || typeof Socket !== 'function' || retryTimer !== null) return;
    const ceiling = Math.min(30_000, 1_000 * 2 ** Math.min(attempt++, 5));
    const delay = Math.min(30_000, Math.round(ceiling * (.8 + .4 * random())));
    retryTimer = setTimer(() => { retryTimer = null; connect(); }, delay);
  }

  function fail() {
    retire(); report('offline'); retry();
  }

  function connect() {
    if (!active || destroyed || socket) return;
    if (!base || typeof Socket !== 'function' || !online) { report('offline'); return; }
    clientId ??= anonymousId(storage, crypto);
    if (!clientId) { report('offline'); return; }
    report('connecting');
    if (!active || destroyed || socket) return;
    const address = new URL(base);
    address.searchParams.set('client', clientId);
    let current;
    try { current = new Socket(address.href); } catch { report('offline'); retry(); return; }
    socket = current;
    let lastServerTime = -1;
    const isCurrent = () => active && !destroyed && socket === current;
    const freshness = delay => {
      if (freshTimer !== null) clearTimer(freshTimer);
      freshTimer = setTimer(() => { if (isCurrent()) fail(); }, delay);
    };
    const heartbeat = () => {
      if (!isCurrent()) return;
      try { current.send(JSON.stringify({ v: 1, type: 'presence', active: true })); }
      catch { fail(); return; }
      if (isCurrent()) heartbeatTimer = setTimer(heartbeat, HEARTBEAT_MS);
    };
    connectTimer = setTimer(() => { if (isCurrent()) fail(); }, CONNECT_MS);
    current.onopen = () => {
      if (!isCurrent()) return;
      if (connectTimer !== null) clearTimer(connectTimer);
      connectTimer = null;
      freshness(CONNECT_MS);
      heartbeat();
    };
    current.onmessage = event => {
      if (!isCurrent() || typeof event.data !== 'string' || event.data.length > 1024) return;
      let message;
      try { message = JSON.parse(event.data); } catch { return; }
      if (!message || message.v !== 1 || message.type !== 'count' ||
          !Number.isSafeInteger(message.count) || message.count < 0 ||
          !Number.isSafeInteger(message.updatedAt) || message.updatedAt < 0 || message.updatedAt < lastServerTime) return;
      lastServerTime = message.updatedAt;
      attempt = 0;
      freshness(FRESH_MS);
      report('online', message.count);
    };
    current.onerror = current.onclose = () => { if (isCurrent()) fail(); };
  }

  function goOnline() {
    online = true;
    if (!active || destroyed || socket) return;
    clearRetry(); attempt = 0; connect();
  }

  function goOffline() {
    online = false;
    clearRetry(); retire(); report('offline');
  }

  function storageChanged(event) {
    if (event.key !== CLIENT_KEY ||
        (event.storageArea && event.storageArea !== storage)) return;
    // Storage events may describe an earlier write; converge on the value stored now.
    let saved = event.newValue;
    try { if (storage) saved = storage.getItem(CLIENT_KEY); } catch { /* Use the event when storage access is blocked. */ }
    if (!UUID.test(saved ?? '')) return;
    const id = saved.toLowerCase();
    if (id === clientId) return;
    clientId = id;
    if (active && !destroyed) { clearRetry(); retire(true); attempt = 0; connect(); }
  }

  if (base && typeof Socket === 'function') {
    eventTarget?.addEventListener?.('online', goOnline);
    eventTarget?.addEventListener?.('offline', goOffline);
    eventTarget?.addEventListener?.('storage', storageChanged);
  }
  report('offline');

  return {
    setActive(value) {
      if (destroyed || active === !!value) return;
      active = !!value; clearRetry(); attempt = 0;
      if (active) connect();
      else { retire(true); report('offline'); }
    },
    destroy() {
      if (destroyed) return;
      destroyed = true; active = false; clearRetry(); retire(true); report('offline');
      eventTarget?.removeEventListener?.('online', goOnline);
      eventTarget?.removeEventListener?.('offline', goOffline);
      eventTarget?.removeEventListener?.('storage', storageChanged);
    }
  };
}
