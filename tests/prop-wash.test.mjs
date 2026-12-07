import assert from 'node:assert/strict';
import test from 'node:test';
import { createGameHarness } from './helpers/game-harness.mjs';

function play(t) {
  const h = createGameHarness();
  t.after(() => h.close());
  h.click('go');
  return h;
}

function advance(h, ticks) {
  h.run(`for(let i=0;i<${ticks};i++){T+=FIXED_STEP;step(FIXED_STEP);}sync3D(0)`);
}

test('one screw makes its own kick and its wash keeps its direction through a reversal', t => {
  const h = play(t);
  const ahead = '#lvP [data-d="1"]', astern = '#lvP [data-d="-1"]';
  h.pointer(ahead, 'pointerdown');
  advance(h, 34);
  const before = h.read('U.uPropBurst.value.toArray()');
  assert.ok(before[0] > .1);
  assert.deepEqual(before.slice(1), [0, 0, 0]);
  assert.ok(h.read('U.uPropJet.value.x') > 0);

  h.pointer(ahead, 'pointerup');
  h.pointer(astern, 'pointerdown');
  advance(h, 45);
  const after = h.read('U.uPropBurst.value.toArray()');
  assert.ok(h.read('U.uPropJet.value.x') < 0);
  assert.ok(after[0] > 0 && after[0] < before[0], 'The old ahead kick fades in its own lane');
  assert.ok(after[1] > .1, 'The new astern kick forms separately');
  assert.deepEqual(after.slice(2), [0, 0]);
  assert.ok(h.read('U.uPropBurstAge.value.x > U.uPropBurstAge.value.y'));
  assert.deepEqual(h.read('S.propBursts.slice(0,2).map(({x,y,direction})=>[x,y,direction])'), [
    [-25.5, -3.2, -1], [-21, -3.2, 1]
  ]);
});

test('opposed screws both throw wash during a split-engine turn', t => {
  const h = play(t);
  h.pointer('#lvP [data-d="-1"]', 'pointerdown', { pointerId: 1 });
  h.pointer('#lvS [data-d="1"]', 'pointerdown', { pointerId: 2 });
  advance(h, 34);
  const [port, starboard] = h.read('U.uPropJet.value.toArray()');
  assert.ok(port < -.2);
  assert.ok(starboard > .2);
  const [portAhead, portAstern, starboardAhead, starboardAstern] = h.read('U.uPropBurst.value.toArray()');
  assert.equal(portAhead, 0);
  assert.equal(starboardAstern, 0);
  assert.ok(portAstern > .1 && starboardAhead > .1);
});

test('an ahead propeller that is dragging in the flow has no powered jet', t => {
  const h = play(t);
  h.run('Object.assign(S,{u:7,r:0,rpm:[.12,0]});sync3D(0)');
  assert.ok(h.read('propellerThrust(physics,S.rpm[0],S.u)') < 0);
  assert.deepEqual(h.read('U.uPropJet.value.toArray()'), [0, 0]);
});
