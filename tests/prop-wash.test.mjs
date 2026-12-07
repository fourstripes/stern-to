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
  const before = h.read('U.uPlumeForm.value.slice(0,4).map(form=>form.z)');
  assert.ok(before[0] > .1);
  assert.deepEqual(before.slice(1), [0, 0, 0]);
  assert.ok(h.read('U.uPropJet.value.x') > 0);

  h.pointer(ahead, 'pointerup');
  h.pointer(astern, 'pointerdown');
  advance(h, 45);
  const after = h.read('U.uPlumeForm.value.slice(0,4).map(form=>form.z)');
  assert.ok(h.read('U.uPropJet.value.x') < 0);
  assert.ok(after[0] > 0 && after[0] < before[0], 'The old ahead kick fades in its own lane');
  assert.ok(after[1] > .1, 'The new astern kick forms separately');
  assert.deepEqual(after.slice(2), [0, 0]);
  assert.ok(h.read('S.thrustPlumes[0].age > S.thrustPlumes[1].age'));
  const [aheadAxis, asternAxis] = h.read('S.thrustPlumes.slice(0,2).map(({ax,ay})=>[ax,ay])');
  assert.ok(aheadAxis[0] * asternAxis[0] + aheadAxis[1] * asternAxis[1] < -.7);
  assert.ok(h.read('S.thrustPlumes[0].stamped'));
});

test('opposed screws both throw wash during a split-engine turn', t => {
  const h = play(t);
  h.pointer('#lvP [data-d="-1"]', 'pointerdown', { pointerId: 1 });
  h.pointer('#lvS [data-d="1"]', 'pointerdown', { pointerId: 2 });
  advance(h, 34);
  const [port, starboard] = h.read('U.uPropJet.value.toArray()');
  assert.ok(port < -.2);
  assert.ok(starboard > .2);
  const [portAhead, portAstern, starboardAhead, starboardAstern] = h.read('U.uPlumeForm.value.slice(0,4).map(form=>form.z)');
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

test('a thruster plume opens and carries on moving from its original outlet through a reversal', t => {
  const h = play(t);
  h.run(`S.psi=0;S.thrAct=.24;
    updateThrustPlumes([0,0],1/60,0,0);
  `);
  const early = h.read('({...S.thrustPlumes[4]})');
  assert.ok(early.width < early.length);
  assert.equal(early.ay, -1);

  h.run(`S.x+=17;S.psi=Math.PI/2;S.thrAct=-.7;
    for(let i=0;i<44;i++)updateThrustPlumes([0,0],1/60,0,0);
    sync3D(0);
  `);
  const [old, current] = h.read('S.thrustPlumes.slice(4)');
  const [oldPose, newPose] = h.read('U.uPlumePose.value.slice(4).map(p=>p.toArray())');
  assert.ok(old.y < early.y - 1);
  assert.equal(old.x, early.x);
  assert.equal(oldPose[3], -1);
  assert.ok(newPose[2] < -.99);
  assert.ok(old.width > early.width * 3 && old.width > old.length);
  assert.ok(old.stamped && current.stamped && old.alpha > 0 && current.alpha > 0);
  h.run('reset();sync3D(0)');
  assert.ok(h.read('U.uPlumeForm.value.every(form=>form.z===0)'));
});
