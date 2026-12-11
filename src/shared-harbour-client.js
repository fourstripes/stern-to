import { HARBOUR_PATH, harbourPose, readHarbourSnapshot } from './shared-harbour-protocol.js';

const UPDATE_MS = 500;
const CONNECTION_TIMEOUT_MS = 8000;
const FIRST_RETRY_MS = 1000;
const MAX_RETRY_MS = 16_000;
const OPEN = 1;
const CLOSING = 2;

export function createSharedHarbourClient({ endpoint, getPose, onPeers, openSocket = url => new WebSocket(url) }) {
  const url = new URL(HARBOUR_PATH, endpoint);
  url.protocol = url.protocol === 'http:' ? 'ws:' : 'wss:';
  let active = false;
  let socket;
  let timer;
  let retryAfter = FIRST_RETRY_MS;
  let lastReply = 0;

  function release(connection) {
    clearTimeout(timer);
    socket = undefined;
    if (connection?.readyState < CLOSING) connection.close();
    onPeers([]);
  }

  function retry(connection) {
    if (connection !== socket) return;
    release(connection);
    if (!active) return;
    timer = setTimeout(connect, retryAfter);
    retryAfter = Math.min(MAX_RETRY_MS, retryAfter * 2);
  }

  function publish(connection) {
    if (socket !== connection) return;
    if (connection.readyState !== OPEN || Date.now() - lastReply >= CONNECTION_TIMEOUT_MS) {
      retry(connection);
      return;
    }
    const source = getPose();
    const heading = source?.heading;
    const pose = Number.isFinite(heading)
      ? harbourPose({ ...source, heading: Math.atan2(Math.sin(heading), Math.cos(heading)) })
      : null;
    if (pose && connection.bufferedAmount === 0) {
      try {
        connection.send(JSON.stringify(pose));
      } catch {
        retry(connection);
        return;
      }
    }
    if (socket === connection) timer = setTimeout(() => publish(connection), UPDATE_MS);
  }

  function connect() {
    if (!active) return;
    let connection;
    try {
      connection = openSocket(url.href);
    } catch {
      retry(socket);
      return;
    }
    socket = connection;
    timer = setTimeout(() => retry(connection), CONNECTION_TIMEOUT_MS);
    connection.addEventListener('open', () => {
      if (socket !== connection) return;
      clearTimeout(timer);
      lastReply = Date.now();
      publish(connection);
    });
    connection.addEventListener('message', event => {
      if (socket !== connection) return;
      const peers = readHarbourSnapshot(event.data);
      if (!peers) return;
      retryAfter = FIRST_RETRY_MS;
      lastReply = Date.now();
      onPeers(peers);
    });
    connection.addEventListener('error', () => retry(connection));
    connection.addEventListener('close', () => retry(connection));
  }

  return {
    start() {
      if (active) return;
      active = true;
      retryAfter = FIRST_RETRY_MS;
      connect();
    },
    stop() {
      if (!active) return;
      active = false;
      release(socket);
    }
  };
}
