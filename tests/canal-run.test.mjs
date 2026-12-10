import assert from 'node:assert/strict';
import test from 'node:test';
import { CANAL, canalCourse, canalSection, SHIPS } from '../src/levels.js';
import { loadLuminanceModel } from '../src/luminance-model.js';
import { loadZiggyModel } from '../src/ziggy-model.js';
import { createGameHarness } from './helpers/game-harness.mjs';
import { localGowModel, withLocalModelEnvironment } from './helpers/local-gow-model.mjs';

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
  const crossing = ([x, y, , heading], across = 0, reverse = false, sideways = false) => {
    const fx = Math.cos(heading), fy = Math.sin(heading), step = reverse ? -1 : 1;
    const cx = x - fy * across, cy = y + fx * across;
    const dx = (sideways ? -1 : fx) * step, dy = (sideways ? 0 : fy) * step;
    game.run(`S.x=${cx+dx}*GEO;S.y=${cy+dy}*GEO;canalRunCheck(${cx-dx}*GEO,${cy-dy}*GEO)`);
  };
  crossing(CANAL.gates.at(-1));
  crossing(CANAL.gates[0], 12);
  crossing(CANAL.gates[0], 0, true);
  assert.equal(game.read('S.canalGate'), 0);
  assert.equal(game.read('Boolean(S.secureReady)'), false);

  // Cross the first gate using simulated movement and collision, not the gate helper.
  const [x, y] = CANAL.gates[0];
  game.run(`env.wk=0;env.sh=0;S.x=${x};S.y=${y}+.02;S.u=2;step(1/60)`);
  assert.equal(game.read('S.canalGate'), 1);
  crossing(CANAL.gates[1]);
  const diagonal = CANAL.gates[2];
  assert.equal(diagonal[3], -3 * Math.PI / 4);
  crossing(diagonal, diagonal[2] + .1, false, true);
  game.run('updateNavigation()');
  assert.ok(game.read('target()[1]') > diagonal[1], 'guidance sends a missed crossing back to the approach side');
  crossing(diagonal, 0, true, true);
  assert.equal(game.read('S.canalGate'), 2);
  game.frame();
  const [gx, gy, gw] = diagonal, offset = gw / Math.sqrt(2);
  const posts = game.read('canalGateVisual.posts.map(post=>new T3.Vector3().setFromMatrixPosition(post.matrixWorld).toArray())');
  assert.ok(Math.hypot(posts[0][0] - (gx - offset), posts[0][2] - (gy + offset)) < 1e-5);
  assert.ok(Math.hypot(posts[1][0] - (gx + offset), posts[1][2] - (gy - offset)) < 1e-5);
  crossing(diagonal, 0, false, true);
  assert.equal(game.read('S.canalGate'), 3, 'crossing the plane can keep the same southing');
  for (const gate of CANAL.gates.slice(3)) crossing(gate);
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

test('both 45-degree turns are rounded for steering and scored over their actual length', () => {
  const course = [130, 20, -130].map(y => canalCourse(y).heading);
  assert.deepEqual(course, [-Math.PI / 2, -3 * Math.PI / 4, -Math.PI / 2]);
  assert.equal(canalSection(20).halfWidth * Math.cos(Math.PI / 4), 29 * Math.SQRT1_2);
  let distance = 0, previousX = CANAL.start[0];
  for (let y = CANAL.start[1] - .25; y >= CANAL.gates.at(-1)[1]; y -= .25) {
    const x = canalCourse(y).x;
    distance += Math.hypot(.25, x - previousX);
    previousX = x;
  }
  assert.ok(Math.abs(distance - CANAL.distance) < .01);
});

test('every hull including imported yachts sweeps both bends clear of quay, boats and buoys', async t => {
  const game = createGameHarness();
  t.after(() => game.close());
  game.window.canalGow = await localGowModel();
  game.window.canalLuminance = await withLocalModelEnvironment(loadLuminanceModel);
  game.window.canalZiggy = await withLocalModelEnvironment(loadZiggyModel);
  game.run("importedModels.set('gow',canalGow);importedModels.set('luminance',canalLuminance);importedModels.set('ziggy',canalZiggy)");
  for (const id of Object.keys(SHIPS)) {
    const result = game.read(`(() => {
      setShipParams(${JSON.stringify(id)});buildLevel(MISSION_I);
      let contacts=0, angledBoatContacts=0, markContacts=0;
      for(let y=CANAL.start[1];y>=CANAL.gates.at(-1)[1];y--){
        const course=canalCourse(y);
        Object.assign(S,{x:course.x*GEO,y:y*GEO,psi:course.heading});
        const hull=ownPoly();
        contacts+=obstacles.filter(o=>sat(hull,o.p)).length;
        markContacts+=buoys.filter(q=>!segmentClear([q.x,q.y],[q.x,q.y],[hull],q.t==='red'||q.t==='green'?.76:1.43)).length;
        if(Math.abs(y-125)<16||Math.abs(y+105)<16){
          S.psi+=.32;
          const swungHull=ownPoly();
          angledBoatContacts+=obstacles.filter(o=>o.kind==='boat'&&sat(swungHull,o.p)).length;
        }
      }
      return {contacts,angledBoatContacts,markContacts};
    })()`);
    assert.equal(result.contacts, 0, id+' clears the bends');
    assert.equal(result.markContacts, 0, id+' clears the navigation marks');
    assert.ok(result.angledBoatContacts > 0, id+' must limit her swing between the boats');
  }
});

test('navigation marks stay off the quays and shore at every yacht scale', t => {
  const game = createGameHarness();
  t.after(() => game.close());
  for (const id of Object.keys(SHIPS)) {
    const survey = game.read(`(() => {
      setShipParams(${JSON.stringify(id)});buildLevel(MISSION_I);
      const polygons=obstacles.filter(o=>!o.tr).map(o=>o.p);
      const blocked=buoys.filter(mark=>{
        const p=[mark.x,mark.y],radius=mark.t==='red'||mark.t==='green'?.76:1.43;
        return !segmentClear(p,p,polygons,radius)||LAND.some(ridge=>ridge.on(Math.atan2(mark.y,mark.x),Math.hypot(...p)));
      });
      const sides=[214,20,-186].map(y=>{
        const {x,heading}=canalSection(y);
        const pair=buoys.slice(0,6).filter(q=>Math.abs(Math.hypot(q.x-x*GEO,q.y-y*GEO)-15.5*GEO)<1e-6);
        return pair.map(q=>[q.t,Math.sign(-Math.sin(heading)*(q.x-x*GEO)+Math.cos(heading)*(q.y-y*GEO))]);
      });
      return {blocked,sides};
    })()`);
    assert.deepEqual(survey.blocked, [], id);
    assert.deepEqual(survey.sides, Array.from({length:3}, () => [['red',-1],['green',1]]), id);
  }
});
