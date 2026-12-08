import assert from 'node:assert/strict';
import test from 'node:test';
import { createGameHarness } from './helpers/game-harness.mjs';

const nudge = (engine, direction) => `#lv${engine} .bmp[data-d="${direction}"]`;

function replay(t, ship) {
  const h = createGameHarness();
  t.after(() => h.close());
  h.run(`setShip(${JSON.stringify(ship)})`);
  h.click('go');

  return (...orders) => {
    h.run("reset(); state='play'; obstacles=[]; worldEdge=false; waterSettings.ocean=null; env.wk=env.sh=0; S.x=S.y=S.psi=0;");
    orders.forEach(([engine, direction], i) => h.pointer(nudge(engine, direction), 'pointerdown', {pointerId: i + 1}));
    h.run('for (let i=0; i<240; i++) { T+=FIXED_STEP; step(FIXED_STEP); parts.length=0; }');
    const result = h.read('({advance:S.x, stern:S.y-.46*LEN*Math.sin(S.psi), turn:S.psi})');
    orders.forEach(([engine, direction], i) => h.pointer(nudge(engine, direction), 'pointerup', {pointerId: i + 1}));
    assert.deepEqual(h.errors, []);
    return result;
  };
}

for (const [ship, minSternTravel, minTurn] of [['super', .11, .003], ['ls', .065, .003], ['gow', .045, .0015]]) {
  test(`${ship}: a held astern nudge walks the stern in opposite directions on each screw`, t => {
    const run = replay(t, ship);
    const port = run(['P', -1]), starboard = run(['S', -1]);
    assert.ok(port.advance < 0 && starboard.advance < 0);
    assert.ok(port.stern > minSternTravel, `port screw carried the stern ${port.stern} m to starboard`);
    assert.ok(starboard.stern < -minSternTravel, `starboard screw carried the stern ${starboard.stern} m to port`);
    assert.ok(Math.abs(port.stern + starboard.stern) < 1e-4);
  });

  test(`${ship}: opposite nudges turn the yacht with little fore-and-aft travel`, t => {
    const run = replay(t, ship);
    const split = run(['P', 1], ['S', -1]);
    assert.ok(Math.abs(split.advance) < .02, `a paired nudge advanced ${split.advance} m in four seconds`);
    assert.ok(split.stern < -minSternTravel);
    assert.ok(split.turn > minTurn, `a paired nudge turned the yacht ${split.turn} rad`);
  });
}
