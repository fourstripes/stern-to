import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { JSDOM } from 'jsdom';

async function bootstrap(load, options = {}) {
  const dom = new JSDOM(readFileSync(new URL('../index.html', import.meta.url), 'utf8'), {
    url: options.url ?? 'https://preview.example/game/', runScripts: 'outside-only'
  });
  dom.window.__loadGame = load;
  dom.window.__loadPresence = options.loadPresence ?? (() => { throw new Error('Unexpected public presence import'); });
  dom.window.__presenceUrl = options.presenceUrl ?? '';
  dom.window.console.error = () => {};
  const source = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8')
    .replace(/await import\('\.\/game\.js(?:\?[^']*)?'\)/, 'await __loadGame()')
    .replace(/import\('\.\/presence\.js(?:\?[^']*)?'\)/, '__loadPresence()')
    .replace(/import\('\.\/presence-config\.js(?:\?[^']*)?'\)/, 'Promise.resolve({ PRESENCE_URL: __presenceUrl })');
  await vm.runInContext(`(async () => { ${source}\n })()`, dom.getInternalVMContext());
  return dom;
}

test('the active-player badge uses confirmed global counts and drops stale numbers', async t => {
  let lifecycle, report;
  const activity = [];
  const dom = await bootstrap(async () => ({ startGame(callbacks) { lifecycle = callbacks; callbacks.onReady(); } }), {
    url: 'https://fourstripes.github.io/stern-to/',
    presenceUrl: 'wss://presence.example/v1/presence',
    loadPresence: async () => ({ createPresenceClient({ onChange }) {
      report = onChange;
      onChange({ status: 'offline', count: null });
      return { setActive: value => activity.push(value) };
    } })
  });
  t.after(() => dom.window.close());
  const badge = dom.window.document.getElementById('activePlayers');
  const count = dom.window.document.getElementById('activePlayersCount');
  assert.equal(badge.hidden, false);
  lifecycle.onActivityChange(true);
  report({ status: 'online', count: 12 });
  assert.equal(count.textContent, '12');
  assert.match(badge.getAttribute('aria-label'), /12 players.*including you/);
  report({ status: 'offline', count: null });
  assert.equal(count.textContent, '—');
  assert.match(badge.title, /reconnecting/);
  report({ status: 'online', count: 2 });
  lifecycle.onActivityChange(false);
  assert.equal(count.textContent, '—');
  assert.equal(badge.dataset.state, 'idle');
  assert.equal(activity.at(-1), false);
  lifecycle.onActivityChange(true);
  lifecycle.onError(new Error('Lost graphics'));
  assert.equal(activity.at(-1), false);
});

test('public presence modules are never loaded by local or preview games', async t => {
  for (const url of ['http://localhost:8080/', 'https://preview.example/stern-to/', 'https://fourstripes.github.io/stern-to/preview.html']) {
    let imported = false;
    const dom = await bootstrap(async () => ({ startGame: callbacks => { callbacks.onReady(); callbacks.onActivityChange(true); } }), {
      url, loadPresence() { imported = true; throw new Error('No public presence from a preview'); }
    });
    t.after(() => dom.window.close());
    assert.equal(imported, false);
    assert.equal(dom.window.document.getElementById('activePlayers').hidden, true);
  }
});

test('a missing presence service never blocks game startup', async t => {
  for (const loadPresence of [async () => { throw new Error('Offline'); }, async () => ({ createPresenceClient() { throw new Error('Invalid endpoint'); } })]) {
    const dom = await bootstrap(async () => ({ startGame: callbacks => callbacks.onReady() }), {
      url: 'https://fourstripes.github.io/stern-to/index.html', loadPresence, presenceUrl: 'wss://presence.example/v1/presence'
    });
    t.after(() => dom.window.close());
    assert.equal(dom.window.document.getElementById('startup').hidden, true);
    assert.equal(dom.window.document.getElementById('app').inert, false);
    assert.equal(dom.window.document.getElementById('activePlayers').hidden, true);
  }
});

test('successful first render releases the loading screen and inert game', async t => {
  const dom = await bootstrap(async () => ({ startGame: lifecycle => lifecycle.onReady() }));
  t.after(() => dom.window.close());
  const doc = dom.window.document;
  assert.equal(doc.getElementById('startup').hidden, true);
  assert.equal(doc.getElementById('app').inert, false);
  assert.equal(doc.getElementById('app').hasAttribute('aria-busy'), false);
});

test('a failed module download presents a usable retry message', async t => {
  const dom = await bootstrap(async () => { throw new Error('Network connection failed'); });
  t.after(() => dom.window.close());
  const doc = dom.window.document;
  assert.equal(doc.getElementById('startupTitle').textContent, 'The game could not load');
  assert.equal(doc.getElementById('startupRetry').hidden, false);
  assert.equal(doc.activeElement.id, 'startupRetry');
  assert.equal(doc.getElementById('app').inert, true);
});

test('unsupported graphics explains the WebGL 2 requirement', async t => {
  const dom = await bootstrap(async () => ({ startGame() { throw new Error('Error creating WebGL context.'); } }));
  t.after(() => dom.window.close());
  const doc = dom.window.document;
  assert.equal(doc.getElementById('startupTitle').textContent, '3D graphics unavailable');
  assert.match(doc.getElementById('startupMessage').textContent, /WebGL 2/);
  assert.equal(doc.getElementById('startup').hidden, false);
});

test('graphics recovery clears the blocking status without a forced reload', async t => {
  let lifecycle;
  const dom = await bootstrap(async () => ({ startGame(callbacks) { lifecycle = callbacks; callbacks.onReady(); } }));
  t.after(() => dom.window.close());
  const doc = dom.window.document;
  lifecycle.onContextLost();
  assert.equal(doc.getElementById('startup').hidden, false);
  assert.equal(doc.getElementById('app').inert, true);
  assert.equal(doc.getElementById('startupTitle').textContent, 'Graphics interrupted');
  lifecycle.onContextRestored();
  assert.equal(doc.getElementById('startup').hidden, true);
  assert.equal(doc.getElementById('app').inert, false);
});
