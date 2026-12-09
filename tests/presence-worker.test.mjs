import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { ActiveSessions, handlePresence } from '../presence/protocol.js';

const ORIGIN = 'https://fourstripes.github.io';
const PLAYER_A = 'ab'.repeat(16);
const PLAYER_B = 'de'.repeat(16);

function fixture() {
  let now = 500_000;
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../presence/schema.sql', import.meta.url), 'utf8'));
  const database = {
    prepare(query) {
      const statement = db.prepare(query);
      return {
        bind(...params) {
          return {
            execute: () => ({ results: statement.all(...params) }),
            first: async field => statement.get(...params)?.[field] ?? null,
            run: async () => statement.run(...params)
          };
        }
      };
    },
    async batch(batch) {
      db.exec('BEGIN');
      try {
        const results = batch.map(statement => statement.execute());
        db.exec('COMMIT');
        return results;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    }
  };
  const sessions = new ActiveSessions(database, () => now);
  const env = { PRESENCE_DB: database };
  return {
    db,
    sessions,
    setTime(time) { now = time; },
    request(method = 'GET', body, origin = ORIGIN, path = '/active', type = 'text/plain;charset=UTF-8') {
      const headers = new Headers();
      if (origin !== null) headers.set('Origin', origin);
      if (body !== undefined) headers.set('Content-Type', type);
      return handlePresence(new Request(`https://test.workers.dev${path}`, { method, body, headers }), env, () => now);
    }
  };
}

test('counts each active session once and cleans up on expiry', async () => {
  const f = fixture();
  assert.deepEqual(await (await f.request()).json(), { active: 0 });
  assert.deepEqual(await (await f.request('POST', PLAYER_A)).json(), { active: 1 });

  f.setTime(520_000);
  assert.deepEqual(await (await f.request('POST', PLAYER_B)).json(), { active: 2 });
  f.setTime(540_000);
  assert.deepEqual(await (await f.request('POST', PLAYER_A)).json(), { active: 2 });

  f.setTime(584_999);
  assert.deepEqual(await (await f.request()).json(), { active: 2 });
  f.setTime(585_000);
  assert.deepEqual(await (await f.request()).json(), { active: 1 });
  assert.equal(f.db.prepare('SELECT COUNT(*) AS count FROM sessions').get().count, 2);
  assert.deepEqual(await (await f.request('POST', PLAYER_A)).json(), { active: 1 });
  assert.equal(f.db.prepare('SELECT id FROM sessions').get().id, PLAYER_A);

  f.setTime(650_000);
  assert.deepEqual(await (await f.request()).json(), { active: 0 });
  await f.sessions.cleanup();
  assert.equal(f.db.prepare('SELECT COUNT(*) AS count FROM sessions').get().count, 0);
  f.db.close();
});

test('an older heartbeat cannot overwrite a more recent timestamp', async () => {
  const f = fixture();
  f.setTime(520_000);
  await f.request('POST', PLAYER_A);
  f.setTime(500_000);
  await f.request('POST', PLAYER_A);
  assert.equal(f.db.prepare('SELECT last_seen FROM sessions WHERE id = ?').get(PLAYER_A).last_seen, 520_000);
  f.db.close();
});

test('allows CORS only from production', async () => {
  const f = fixture();
  const read = await f.request();
  assert.equal(read.headers.get('Access-Control-Allow-Origin'), ORIGIN);
  assert.equal(read.headers.get('Cache-Control'), 'no-store');
  assert.equal(read.headers.get('Vary'), 'Origin');
  const options = await f.request('OPTIONS');
  assert.equal(options.status, 204);
  assert.equal(options.headers.get('Access-Control-Allow-Origin'), ORIGIN);
  assert.match(options.headers.get('Access-Control-Allow-Methods'), /GET, POST/);
  for (const origin of [null, 'http://localhost:8080', `${ORIGIN}.example`]) {
    const denied = await f.request('POST', PLAYER_A, origin);
    assert.equal(denied.status, 403);
    assert.equal(denied.headers.get('Access-Control-Allow-Origin'), null);
  }
  assert.deepEqual(await (await f.request()).json(), { active: 0 });
  f.db.close();
});

test('rejects invalid bodies, media types, routes and methods', async () => {
  const f = fixture();
  for (const bad of ['', 'F'.repeat(32), 'g'.repeat(32), PLAYER_A + '\n', PLAYER_A.slice(1), 'ø'.repeat(32)]) {
    assert.equal((await f.request('POST', bad)).status, 400);
  }
  assert.equal((await f.request('POST', 'a'.repeat(1_000))).status, 400);
  assert.equal((await f.request('POST', PLAYER_A, ORIGIN, '/active', 'application/json')).status, 415);
  const method = await f.request('PUT');
  assert.equal(method.status, 405);
  assert.equal(method.headers.get('Allow'), 'GET, POST, OPTIONS');
  assert.equal((await f.request('GET', undefined, ORIGIN, '/active/')).status, 404);
  assert.deepEqual(await (await f.request()).json(), { active: 0 });
  f.db.close();
});
