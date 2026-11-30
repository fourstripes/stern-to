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
