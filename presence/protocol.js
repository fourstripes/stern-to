const GAME_ORIGIN = 'https://fourstripes.github.io';
const SESSION_PATTERN = /^[0-9a-f]{32}$/;
const SESSION_LENGTH = 32;
const SESSION_TTL_MS = 65_000;
const COUNT_ACTIVE = 'SELECT COUNT(*) AS active FROM sessions WHERE last_seen > ?';
const DELETE_EXPIRED = 'DELETE FROM sessions WHERE last_seen <= ?';
const REFRESH_SESSION = `INSERT INTO sessions (id, last_seen) VALUES (?, ?)
  ON CONFLICT(id) DO UPDATE SET last_seen = MAX(sessions.last_seen, excluded.last_seen)`;

function headers(origin) {
  const result = new Headers({ 'Cache-Control': 'no-store', Vary: 'Origin' });
  if (origin === GAME_ORIGIN) result.set('Access-Control-Allow-Origin', GAME_ORIGIN);
  return result;
}

function json(payload, status, origin) {
  return Response.json(payload, { status, headers: headers(origin) });
}

async function readSession(body) {
  if (!body) return null;
  let token = '';
  for await (const bytes of body) {
    if (token.length + bytes.byteLength > SESSION_LENGTH) return null;
    token += String.fromCharCode(...bytes);
  }
  return SESSION_PATTERN.test(token) ? token : null;
}

export async function handlePresence(request, env, now = Date.now) {
  const origin = request.headers.get('Origin');
  if (new URL(request.url).pathname !== '/active') {
    return json({ error: 'Not found' }, 404, origin);
  }
  if (origin !== GAME_ORIGIN) return json({ error: 'Origin not allowed' }, 403, origin);

  if (request.method === 'OPTIONS') {
    const responseHeaders = headers(origin);
    responseHeaders.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    responseHeaders.set('Access-Control-Allow-Headers', 'Content-Type');
    return new Response(null, { status: 204, headers: responseHeaders });
  }
  if (request.method !== 'GET' && request.method !== 'POST') {
    const response = json({ error: 'Method not allowed' }, 405, origin);
    response.headers.set('Allow', 'GET, POST, OPTIONS');
    return response;
  }

  let session = null;
  if (request.method === 'POST') {
    const mediaType = request.headers.get('Content-Type')?.split(';', 1)[0].trim().toLowerCase();
    if (mediaType !== 'text/plain') {
      return json({ error: 'Expected a plain-text session ID' }, 415, origin);
    }
    session = await readSession(request.body);
    if (session === null) return json({ error: 'Invalid session ID' }, 400, origin);
  }

  try {
    const presence = new ActiveSessions(env.PRESENCE_DB, now);
    const active = session === null ? await presence.active() : await presence.heartbeat(session);
    return json({ active }, 200, origin);
  } catch {
    return json({ error: 'Presence unavailable' }, 503, origin);
  }
}

export class ActiveSessions {
  constructor(database, now = Date.now) {
    this.database = database;
    this.now = now;
  }

  active() {
    return this.database.prepare(COUNT_ACTIVE).bind(this.now() - SESSION_TTL_MS).first('active');
  }

  async heartbeat(session) {
    const now = this.now();
    const cutoff = now - SESSION_TTL_MS;
    const [, , { results: [{ active }] }] = await this.database.batch([
      this.database.prepare(DELETE_EXPIRED).bind(cutoff),
      this.database.prepare(REFRESH_SESSION).bind(session, now),
      this.database.prepare(COUNT_ACTIVE).bind(cutoff)
    ]);
    return active;
  }

  cleanup() {
    return this.database.prepare(DELETE_EXPIRED).bind(this.now() - SESSION_TTL_MS).run();
  }
}
