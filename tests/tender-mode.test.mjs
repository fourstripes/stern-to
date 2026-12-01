import assert from 'node:assert/strict';
import test from 'node:test';
import { createGameHarness } from './helpers/game-harness.mjs';

// The tender is just for fun: the mission card is hidden for it and picking the mission falls back to the first harbour.
test('tender has no mission', t => {
  const h = createGameHarness(); t.after(() => h.close());
  h.run("openMenu();setShip('super');pick(3);");
  assert.equal(h.read('lvI'), 3);
  h.run("setShip('tender');");
  assert.equal(h.read('lvI'), 0);
  assert.deepEqual(h.read("[...document.querySelectorAll('#berths .bc')].map(b=>b.hidden)"), [false, false, false, true]);
  h.run('pick(3);');
  assert.equal(h.read('lvI'), 0);
  assert.equal(h.read('stops'), null);
  h.run("setShip('ls');");
  assert.deepEqual(h.read("[...document.querySelectorAll('#berths .bc')].map(b=>b.hidden)"), [false, false, false, false]);
  assert.deepEqual(h.errors, []);
});

// Graphics setting: Auto by default, cycles through fixed High, Medium and Low levels, and is remembered.
test('graphics setting cycles and holds a fixed water level', t => {
  const h = createGameHarness(); t.after(() => h.close());
  assert.equal(h.element('gfxBtn').textContent, 'Graphics · Auto');
  h.click('gfxBtn'); assert.equal(h.element('gfxBtn').textContent, 'Graphics · High');
  assert.equal(h.read('waterTier.segments'), h.read('waterQuality(false,false).segments'));
  h.click('gfxBtn'); h.click('gfxBtn'); assert.equal(h.element('gfxBtn').textContent, 'Graphics · Low');
  assert.equal(h.read('waterTier.segments'), h.read('waterQuality(true,true).segments'));
  assert.equal(h.read('U.uLow.value'), 1);
  assert.equal(h.window.localStorage.getItem('sternto-gfx'), 'low');
  h.click('gfxBtn'); assert.equal(h.element('gfxBtn').textContent, 'Graphics · Auto');
  assert.deepEqual(h.errors, []);
});
