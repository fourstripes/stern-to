import { HARBOUR_PATH, HARBOUR_YACHT_TAKEN, harbourPose, harbourShip, readHarbourAdmission, readHarbourSnapshot } from './shared-harbour-protocol.js?v=20261211-14';

const UPDATE_MS = 500;
const CONNECTION_TIMEOUT_MS = 8000;
const OPEN = 1;
const CLOSING = 2;

export function createSharedHarbourClient({ endpoint, getPose, onPeers, onLost, openSocket = url => new WebSocket(url) }) {
  const url = new URL(HARBOUR_PATH, endpoint);
  url.protocol = url.protocol === 'http:' ? 'ws:' : 'wss:';
  let session;

  function release(current, status = 'unavailable', notify = false) {
    if (current !== session) return;
    session = undefined;
    clearTimeout(current.timer);
    current.resolve(status);
    if (current.socket.readyState < CLOSING) current.socket.close();
    onPeers([]);
    if (notify && current.ready) onLost?.();
  }

  function publish(current) {
    if (current !== session) return;
    const { socket, ship } = current;
    if (socket.readyState !== OPEN || Date.now() - current.lastReply >= CONNECTION_TIMEOUT_MS) {
      release(current, 'unavailable', true);
      return;
    }
    const source = getPose();
    const heading = source?.heading;
    const pose = source?.ship === ship && Number.isFinite(heading)
      ? harbourPose({ ...source, heading: Math.atan2(Math.sin(heading), Math.cos(heading)) })
      : null;
    if (pose && socket.bufferedAmount === 0) {
      try {
        socket.send(JSON.stringify(pose));
      } catch {
        release(current, 'unavailable', true);
        return;
      }
    }
    current.timer = setTimeout(() => publish(current), UPDATE_MS);
  }

  return {
    start(ship) {
      if (!harbourShip(ship)) return Promise.resolve('unavailable');
      if (session?.ship === ship) return session.admission;
      if (session) release(session);
      let socket;
      try {
        socket = openSocket(url.href);
      } catch {
        return Promise.resolve('unavailable');
      }
      const { promise: admission, resolve } = Promise.withResolvers();
      const current = { socket, ship, admission, resolve, ready: false, lastReply: 0 };
      session = current;
      current.timer = setTimeout(() => release(current), CONNECTION_TIMEOUT_MS);
      socket.addEventListener('open', () => {
        if (session !== current) return;
        try {
          socket.send(JSON.stringify({ claim: ship }));
        } catch {
          release(current);
        }
      });
      socket.addEventListener('message', event => {
        if (session !== current) return;
        if (!current.ready) {
          const response = readHarbourAdmission(event.data);
          if (response === 'taken') release(current, response);
          if (response !== 'ready') return;
          clearTimeout(current.timer);
          current.ready = true;
          current.lastReply = Date.now();
          resolve(response);
          current.timer = setTimeout(() => publish(current), UPDATE_MS);
          return;
        }
        const peers = readHarbourSnapshot(event.data);
        if (!peers) return;
        current.lastReply = Date.now();
        onPeers(peers);
      });
      socket.addEventListener('error', () => release(current, 'unavailable', true));
      socket.addEventListener('close', event => release(current, event.code === HARBOUR_YACHT_TAKEN ? 'taken' : 'unavailable', true));
      return admission;
    },
    stop() {
      if (session) release(session);
    }
  };
}
