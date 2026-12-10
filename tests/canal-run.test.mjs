import assert from 'node:assert/strict';
import test from 'node:test';
import { CANAL, SHIPS } from '../src/levels.js';
import { createGameHarness } from './helpers/game-harness.mjs';

test('every event shows the same navigable harbour for the selected yacht', t => {
  const game = createGameHarness();
  t.after(() => game.close());
  const snapshot = "obstacles.map(o=>[o.kind,o.p,o.l||0,o.b||0])";
  const scenery = "lvG.children.filter(o=>o.isInstancedMesh).map(o=>Array.from(o.instanceMatrix.array))";
  const harbour = game.read(snapshot);
  const shore = game.read(scenery);
  for (const scenario of ["pick(1)", "pick(2)", "pick(3)", "pick(3,true)", "pick(3,'reef')", "pick(3,'canal')"]) {
    game.run(scenario);
    assert.deepEqual(game.read(snapshot), harbour, scenario);
    assert.deepEqual(game.read(scenery), shore, scenario);
  }
});

test('Canal run requires all six northbound gates and can restart in place', t => {
  const game = createGameHarness();
  t.after(() => game.close());
  game.select('challengeSel', 'canal');
  assert.equal(game.element('mStart').hidden, true);
  game.click('go');
  game.frame();
  assert.equal(game.element('bName').textContent, 'Canal run');
  assert.equal(game.element('navL').textContent, 'Gate 1/6');
  assert.equal(game.read('canalGateVisual.group.visible'), true);
  assert.equal(game.read('runG.visible'), false);
  const crossing = ([x, y], from = y + 1, to = y - 1) => game.run(
    `S.x=${x}*GEO;S.y=${to}*GEO;canalRunCheck(S.x,${from}*GEO)`,
  );
  crossing(CANAL.gates.at(-1));
  crossing([CANAL.gates[0][0] - 12, CANAL.gates[0][1]]);
  crossing(CANAL.gates[0], CANAL.gates[0][1] - 1, CANAL.gates[0][1] + 1);
  assert.equal(game.read('S.canalGate'), 0);
  assert.equal(game.read('Boolean(S.secureReady)'), false);

  // Cross the first gate using simulated movement and collision, not the gate helper.
  const [x, y] = CANAL.gates[0];
  game.run(`env.wk=0;env.sh=0;S.x=${x};S.y=${y}+.02;S.u=2;step(1/60)`);
  assert.equal(game.read('S.canalGate'), 1);
  for (const gate of CANAL.gates.slice(1)) crossing(gate);
  assert.equal(game.read('S.canalGate'), CANAL.gates.length);
  assert.equal(game.read('S.secureReady'), true);
  game.frame();
  assert.equal(game.element('secureBtn').textContent, 'Safe passage');
  game.click('secureBtn');
  assert.equal(game.element('result').hidden, false);
  assert.equal(game.element('rEyebrow').textContent, 'Canal run');
  assert.match(game.element('rText').textContent, /All 6 gates cleared/);
  game.click('rRetry');
  assert.equal(game.read('canalRun'), true);
  assert.equal(game.read('S.canalGate'), 0);
  assert.deepEqual(game.read('[S.x/GEO,S.y/GEO]'), CANAL.start.slice(0, 2));
  assert.deepEqual(game.errors, []);
});

test('all yachts fit straight through the channel and can hit the moored boats if angled', t => {
  const game = createGameHarness();
  t.after(() => game.close());
  const variants = Object.keys(SHIPS);
  for (const id of variants) {
    const result = game.read(`(() => {
      setShipParams(${JSON.stringify(id)});buildLevel(MISSION_I);
      const [x,y]=CANAL.start;
      const end=CANAL.gates.at(-1)[1];
      let contacts=0, angledBoatContacts=0;
      for(let yy=y;yy>=end;yy-=2){
        const levelHull=poly(x*GEO,yy*GEO,-Math.PI/2,LEN,BEAM);
        const swungHull=poly(x*GEO,yy*GEO,-Math.PI/2+.3,LEN,BEAM);
        for(const obstacle of obstacles){
          if(sat(levelHull,obstacle.p))contacts++;
          if(obstacle.kind==='boat'&&sat(swungHull,obstacle.p))angledBoatContacts++;
        }
      }
      return {contacts,angledBoatContacts};
    })()`);
    assert.equal(result.contacts, 0, id+' fits on the centreline');
    assert.ok(result.angledBoatContacts > 0, id+' must limit her swing between the boats');
  }
});
