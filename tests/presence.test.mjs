import assert from 'node:assert/strict';
import test from 'node:test';
import { createPlayerPresence } from '../src/presence.js';
import { createGameHarness } from './helpers/game-harness.mjs';

const endpoint = 'https://presence.example/active';
const flush = () => new Promise(resolve => setImmediate(resolve));

test('two visible sessions share the count and inactive sessions expire', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const sessions = new Map();
  const requests = [];

  async function fetcher(url, { method, body, credentials, referrerPolicy }) {
    assert.equal(url, endpoint);
    assert.equal(credentials, 'omit');
    assert.equal(referrerPolicy, 'no-referrer');
    requests.push({ method, body });
    if (method === 'POST') {
      assert.match(body, /^[a-f0-9]{32}$/);
      sessions.set(body, Date.now());
    } else {
      assert.equal(body, undefined);
    }
    for (const [id, stamp] of sessions) {
      if (Date.now() - stamp >= 65_000) sessions.delete(id);
    }
    return { ok: true, json: async () => ({ active: sessions.size }) };
  }

  const shown = [];
  const a = createPlayerPresence({ endpoint, fetcher, onCount: count => shown.push(count) });
  const b = createPlayerPresence({ endpoint, fetcher, onCount: count => shown.push(count) });
  const observer = createPlayerPresence({ endpoint, fetcher, onCount: count => shown.push(count) });
  observer.setMode('menu');
  await flush();
  assert.deepEqual(shown, [0]);

  a.setMode('playing');
  await flush();
  const id = requests.at(-1).body;
  t.mock.timers.tick(20_000);
  await flush();
  assert.equal(shown.at(-1), 1);
  assert.equal(requests.filter(request => request.method === 'POST').at(-1).body, id);

  b.setMode('playing');
  await flush();
  assert.notEqual(requests.at(-1).body, id);
  t.mock.timers.tick(20_000);
  await flush();
  assert.equal(shown.at(-1), 2);

  a.setMode('idle');
  for (let i = 0; i < 4; i++) {
    t.mock.timers.tick(20_000);
    await flush();
  }
  assert.equal(shown.at(-1), 1);

  a.setMode('playing');
  await flush();
  assert.equal(requests.at(-1).body, id);

  a.setMode('idle');
  b.setMode('idle');
  observer.setMode('idle');
});

test('menu failures show unavailable and mode changes discard late counts', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const shown = [], pending = [];
  const client = createPlayerPresence({
    endpoint,
    onCount: count => shown.push(count),
    fetcher: (_url, options) => new Promise(resolve => pending.push({ options, resolve })),
  });
  client.setMode('menu');
  client.setMode('idle');
  assert.equal(pending[0].options.signal.aborted, true);
  client.setMode('menu');
  pending[1].resolve({ ok: false });
  pending[0].resolve({ ok: true, json: async () => ({ active: 9 }) });
  await flush();
  assert.deepEqual(shown, [null]);
  client.setMode('idle');
});

test('game presence follows the menu, gameplay, pause and page visibility', t => {
  const modes = [];
  const game = createGameHarness({ onPresenceMode: mode => modes.push(mode) });
  t.after(() => game.close());
  game.frame();
  assert.equal(modes.at(-1), 'menu');
  game.click('helpBtn');
  assert.equal(modes.at(-1), 'idle');
  game.click('helpClose');
  assert.equal(modes.at(-1), 'menu');
  game.click('go');
  assert.equal(modes.at(-1), 'playing');
  game.click('pauseBtn');
  assert.equal(modes.at(-1), 'idle');
  game.click('pauseBtn');
  assert.equal(modes.at(-1), 'playing');
  game.window.dispatchEvent(new game.window.Event('pagehide'));
  assert.equal(modes.at(-1), 'idle');
  game.window.dispatchEvent(new game.window.Event('pageshow'));
  assert.equal(modes.at(-1), 'playing');
  game.run("finish(true)");
  assert.equal(modes.at(-1), 'idle');
  game.click('rMenu');
  assert.equal(modes.at(-1), 'menu');
  assert.deepEqual(game.fetchCalls, []);
});
