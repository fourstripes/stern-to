export const HARBOUR_PATH = '/harbour-v1';
export const HARBOUR_ROOM = 'fort-lauderdale-v1';
export const HARBOUR_YACHT_TAKEN = 4009;
export const MAX_ROOM_PLAYERS = 32;

const SHIPS = new Set(['super', 'ls', 'standard102', 'gow', 'luminance']);
const PEER_ID = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/;
const COORDINATE_LIMIT = 3500;
const POSE_LIMIT = 256;
const SNAPSHOT_LIMIT = 8192;

export function harbourShip(value) {
  return SHIPS.has(value);
}

export function harbourPose(value) {
  if (!value || !harbourShip(value.ship)) return null;
  const { ship, x, y, heading } = value;
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(heading)
    || Math.abs(x) > COORDINATE_LIMIT || Math.abs(y) > COORDINATE_LIMIT
    || Math.abs(heading) > Math.PI) return null;
  return { ship, x, y, heading };
}

function parseMessage(message, limit) {
  if (typeof message !== 'string' || message.length > limit) return null;
  try {
    return JSON.parse(message);
  } catch {
    return null;
  }
}

export function readHarbourPose(message) {
  return harbourPose(parseMessage(message, POSE_LIMIT));
}

export function readHarbourClaim(message) {
  const value = parseMessage(message, POSE_LIMIT);
  return harbourShip(value?.claim) && Object.keys(value).length === 1 ? value.claim : null;
}

export function readHarbourAdmission(message) {
  const status = parseMessage(message, POSE_LIMIT)?.status;
  return status === 'ready' || status === 'taken' ? status : null;
}

export function readHarbourSnapshot(message) {
  const { peers } = parseMessage(message, SNAPSHOT_LIMIT) ?? {};
  if (!Array.isArray(peers) || peers.length >= MAX_ROOM_PLAYERS) return null;
  const ids = new Set();
  const snapshot = [];
  for (const value of peers) {
    const pose = harbourPose(value);
    if (!pose || typeof value.id !== 'string' || !PEER_ID.test(value.id) || ids.has(value.id)) return null;
    ids.add(value.id);
    snapshot.push({ id: value.id, ...pose });
  }
  return snapshot;
}
