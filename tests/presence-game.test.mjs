import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameHarness } from './helpers/game-harness.mjs';

test('presence follows actual gameplay, menus, pause and continuation without frame churn', t => {
  const h = createGameHarness();
  t.after(() => h.close());
  assert.deepEqual(h.activityEvents, [false]);
  h.click('go');
  assert.deepEqual(h.activityEvents, [false, true]);
  h.advance(100);
  assert.deepEqual(h.activityEvents, [false, true]);
  h.click('pauseBtn');
  h.click('menuBtn');
  h.click('helpBtn');
  h.click('helpClose');
  h.click('resume');
  assert.deepEqual(h.activityEvents, [false, true, false]);
  h.click('pauseBtn');
  h.click('menuBtn');
  h.click('resume');
  assert.deepEqual(h.activityEvents, [false, true, false, true, false, true]);
  assert.deepEqual(h.fetchCalls, []);
  assert.deepEqual(h.errors, []);
});

test('hidden pages, navigation and graphics loss leave the active count promptly', t => {
  const h = createGameHarness();
  t.after(() => h.close());
  h.click('go');
  h.setVisibility('hidden');
  assert.equal(h.activityEvents.at(-1), false);
  h.setVisibility('visible');
  assert.equal(h.activityEvents.at(-1), true);
  h.window.dispatchEvent(new h.window.Event('pagehide'));
  assert.equal(h.activityEvents.at(-1), false);
  h.window.dispatchEvent(new h.window.Event('pageshow'));
  assert.equal(h.activityEvents.at(-1), true);
  h.loseContext();
  assert.equal(h.activityEvents.at(-1), false);
  h.restoreContext();
  assert.equal(h.activityEvents.at(-1), false, 'graphics recovery does not silently unpause');
  h.click('pauseBtn');
  assert.equal(h.activityEvents.at(-1), true);
  h.renderer.render = () => { throw new Error('Graphics submission failed'); };
  h.frame();
  assert.equal(h.activityEvents.at(-1), false);
  assert.equal(h.lifecycleEvents.at(-1), 'error');
});

test('results stop presence and every keep-playing route rejoins', t => {
  const h = createGameHarness();
  t.after(() => h.close());
  h.click('go');
  for (const outcome of ['true', "'dep'", "'reef'", "'mission'", 'false']) {
    h.run(`finish(${outcome});`);
    assert.equal(h.activityEvents.at(-1), false, outcome);
    h.click('rKeep');
    assert.equal(h.activityEvents.at(-1), true, outcome);
  }
  h.run("finish('dep')");
  h.click('rNext');
  assert.equal(h.activityEvents.at(-1), true);
  assert.deepEqual(h.errors, []);
});

test('a game is not active before its first successful frame', t => {
  const h = createGameHarness({ autoFrame: false });
  t.after(() => h.close());
  h.click('go');
  assert.equal(h.activityEvents.at(-1), false);
  h.frame();
  assert.equal(h.activityEvents.at(-1), true);
});
