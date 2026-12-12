import assert from 'node:assert/strict';
import test from 'node:test';
import { harbourCanalRun } from '../src/harbour-canal-run.js';
import { coursePose, measureCourse } from '../src/harbour-course.js';
import { EAST_CUT_COURSE, EAST_OUTBOUND_COURSE, WEST_CUT_COURSE, BASIN_TURN, INNER_BASIN_MOUTH, INNER_BASIN_START, basinBerth, townBerth } from '../src/harbour-inlets.js';
import { SHIPS } from '../src/levels.js';
import { loadLuminanceModel } from '../src/luminance-model.js';
import { loadZiggyModel } from '../src/ziggy-model.js';
import { createGameHarness } from './helpers/game-harness.mjs';
import { localGowModel, withLocalModelEnvironment } from './helpers/local-gow-model.mjs';

function crossGate(game, [x, y, , heading], across = 0, direction = 1) {
  const fx = Math.cos(heading), fy = Math.sin(heading);
  const cx = x - fy * across, cy = y + fx * across;
  game.run(`S.x=${cx + fx * direction};S.y=${cy + fy * direction};canalRunCheck(${cx - fx * direction},${cy - fy * direction})`);
}

test('every event shows the same navigable harbour for the selected yacht', t => {
  const game = createGameHarness();
  t.after(() => game.close());
  const snapshot = 'obstacles.map(o=>[o.kind,o.p,o.l||0,o.b||0])';
  const scenery = 'lvG.children.filter(o=>o.isInstancedMesh).map(o=>Array.from(o.instanceMatrix.array))';
  const harbour = game.read(snapshot), shore = game.read(scenery);
  for (const scenario of ['pick(1)', 'pick(2)', 'pick(3)', "pick(3,'reef')", "pick(3,'canal')", "pick(3,'west-cut')"]) {
    game.run(scenario);
    assert.deepEqual(game.read(snapshot), harbour, scenario);
    assert.deepEqual(game.read(scenery), shore, scenario);
  }
});

test('Canal Run goes through the east gates and makes fast stern-to in the sheltered marina', t => {
  const game = createGameHarness();
  t.after(() => game.close());
  game.select('challengeSel', 'canal');
  assert.equal(game.element('mStart').hidden, true);
  game.click('go');
  game.frame();
  assert.equal(game.element('navL').textContent, 'Gate 1/6');
  assert.equal(game.read('canalGateVisual.group.visible'), true);
  assert.equal(game.read('slipG.visible'), false);
  const canal = harbourCanalRun(SHIPS.super.L, SHIPS.super.B);
  crossGate(game, canal.gates.at(-1));
  crossGate(game, canal.gates[0], canal.gates[0][2] + .5);
  game.run('updateNavigation()');
  const [x, y, , heading] = canal.gates[0];
  const [tx, ty] = game.read('target()');
  assert.ok((tx - x) * Math.cos(heading) + (ty - y) * Math.sin(heading) < 0,
    'a missed gate directs back to the approach side');
  crossGate(game, canal.gates[0], 0, -1);
  assert.equal(game.read('S.canalGate'), 0);

  game.run(`env.wk=env.sh=tideV=0;Object.assign(S,{x:${x - .02 * Math.cos(heading)},
    y:${y - .02 * Math.sin(heading)},psi:${heading},u:2});step(1/60)`);
  assert.equal(game.read('S.canalGate'), 1, 'the physics step crosses the first gate');
  for (const gate of canal.gates.slice(1)) crossGate(game, gate);
  assert.equal(game.read('S.canalGate'), canal.gates.length);
  assert.equal(game.read('Boolean(S.secureReady)'), false);
  game.run('updateNavigation()');
  assert.deepEqual(game.read('target()'), canal.approach[0]);
  game.frame(150);
  assert.equal(game.element('distanceLabel').textContent, 'To basin');
  assert.equal(game.read('canalGateVisual.group.visible'), false);
  assert.equal(game.read('slipG.visible'), true);
  for (const [px, py] of canal.approach) game.run(`S.x=${px};S.y=${py};updateNavigation()`);
  assert.deepEqual(game.read('target()'), [canal.slip.x, canal.slip.y]);
  game.run('Object.assign(S,{x:slip.x,y:slip.y,psi:slip.h,u:0,v:0,r:0})');
  game.click('linesT');
  for (const index of [2, 3]) game.click(`#lnBody .ln[data-i="${index}"]`);
  assert.deepEqual(game.read('lines.slice(2,4).map(line=>line.state)'), ['throw', 'throw']);
  game.run('for(let i=0;i<360;i++)step(1/60);hud()');
  assert.equal(game.element('secureBtn').textContent, 'All secure');
  assert.equal(game.element('secureBtn').hidden, false);
  game.click('secureBtn');
  assert.equal(game.element('result').hidden, false);
  assert.match(game.element('rText').textContent, /All 6 gates cleared and secured stern-to/);
  game.click('rRetry');
  assert.equal(game.read('S.canalGate'), 0);
  assert.equal(game.read('S.basinApproach'), 0);
  assert.deepEqual(game.read('[S.x,S.y]'), canal.start.slice(0, 2));
  assert.deepEqual(game.errors, []);
});

test('Town Landing stays straight and concludes by making fast alongside', t => {
  const game = createGameHarness();
  t.after(() => game.close());
  game.select('challengeSel', 'west-cut');
  game.select('shipSel', 'ls');
  assert.equal(game.element('challengeSel').value, 'west-cut');
  game.click('go');
  game.frame();
  const { L, B } = SHIPS.ls;
  const west = harbourCanalRun(L, B, true);
  const [x, y] = game.read('[S.x,S.y]');
  assert.ok(Math.hypot(x - west.start[0], y - west.start[1]) < .01);
  assert.equal(game.element('navL').textContent, 'Gate 1/4');
  assert.equal(new Set(west.gates.map(gate => gate[1])).size, 1);
  for (const gate of west.gates) crossGate(game, gate);
  game.run('hud()');
  assert.equal(game.element('secureBtn').hidden, true);
  for (const [px, py] of west.approach) game.run(`S.x=${px};S.y=${py};updateNavigation()`);
  game.run('env.wk=env.sh=tideV=0;Object.assign(S,{x:slip.x,y:slip.y,psi:slip.h,u:0,v:0,r:0})');
  game.click('linesT');
  for (const index of [2, 3]) game.click(`#lnBody .ln[data-i="${index}"]`);
  game.run('for(let i=0;i<360;i++)step(1/60);hud()');
  assert.equal(game.element('secureBtn').textContent, 'All secure');
  assert.equal(game.element('secureBtn').hidden, false);
  game.click('secureBtn');
  assert.equal(game.element('rTitle').textContent, 'Made fast at Town Landing');
  assert.match(game.element('rText').textContent, /All 4 gates cleared/);
  game.click('rRetry');
  assert.equal(game.read('S.canalGate'), 0);
  assert.deepEqual(game.errors, []);
});

test('Inner Basin starts outside the marina and leads from the entrance to the turning area and the assigned slip', t => {
  const game = createGameHarness({ width:393,height:760,coarse:true });
  t.after(() => game.close());
  game.select('challengeSel', '2');
  game.click('go');
  game.frame();
  const [x, y] = game.read('[S.x,S.y]');
  assert.ok(Math.hypot(x - INNER_BASIN_START[0], y - INNER_BASIN_START[1]) < .01);
  assert.equal(game.element('navL').textContent, 'Harbour entrance');
  assert.equal(game.element('navL').dataset.compact, 'Inlet');
  assert.equal(game.read('slipG.visible'), false);
  assert.equal(game.read('basinGuide.visible'), true);
  assert.deepEqual(game.read('[basinGuide.position.x,basinGuide.position.z]'), INNER_BASIN_MOUTH);
  assert.equal(game.read("obstacles.some(o=>o.kind==='land'&&inside([459,-945],o.p))"), true,
    'the marina is sheltered by a real breakwater');
  assert.equal(game.read("obstacles.some(o=>o.kind==='land'&&inside([459,-796.5],o.p)&&inside([459,-791],o.p))"), true,
    'the breakwater root meets the dry marina apron');
  assert.equal(game.read("obstacles.some(o=>o.kind==='pier'&&inside([294,-795],o.p)&&inside([453,-795],o.p))"), true,
    'the inner fingers share a continuous headwalk on the shore line');

  const { approach, slip } = basinBerth(SHIPS.super.L, SHIPS.super.B);
  game.run(`Object.assign(S,{x:${INNER_BASIN_MOUTH[0]},y:${INNER_BASIN_MOUTH[1]}});updateNavigation()`);
  game.frame(150);
  assert.equal(game.element('navL').dataset.compact, 'Turn');
  assert.equal(game.element('navL').textContent, 'Turning basin', 'the turn instruction waits until clear of the entrance');
  assert.equal(game.read('basinGuide.visible'), true);
  assert.equal(game.read('slipG.visible'), false);
  assert.deepEqual(game.read('[basinGuide.position.x,basinGuide.position.z]'), approach[0]);

  game.run(`Object.assign(S,{x:${approach[0][0]},y:${approach[0][1]},psi:slip.h});updateNavigation()`);
  game.frame(100);
  assert.equal(game.element('navL').dataset.compact, 'Slip');
  assert.equal(game.read('basinGuide.visible'), false);
  assert.equal(game.read('slipG.visible'), true);
  assert.deepEqual(game.read('target()'), [slip.x, slip.y]);
  assert.deepEqual(game.errors, []);
});

test('the east cut bends, the west cut is straight, and the marina has two berth sizes', () => {
  const small = harbourCanalRun(50, 9.4), large = harbourCanalRun(138.8, 21);
  assert.deepEqual(small.start, large.start);
  assert.deepEqual(EAST_CUT_COURSE.at(-1), BASIN_TURN);
  assert.deepEqual(EAST_OUTBOUND_COURSE[0], BASIN_TURN);
  assert.ok(Math.max(...EAST_CUT_COURSE.map(([x]) => x)) > BASIN_TURN[0] + 70);
  assert.ok(BASIN_TURN[1] < EAST_CUT_COURSE[0][1] - 900);
  assert.ok(WEST_CUT_COURSE.at(-1)[0] < -300);
  assert.equal(new Set(WEST_CUT_COURSE.map(([, y]) => y)).size, 1);
  const turn = large.gates.at(-1);
  assert.ok(Math.hypot(turn[0] - BASIN_TURN[0], turn[1] - BASIN_TURN[1]) < .1);
  for (const [index, gate] of small.gates.entries()) assert.ok(gate[2] < large.gates[index][2]);

  for (const { L, B } of Object.values(SHIPS)) {
    const { slip, approach, basinHalfWidth } = basinBerth(L, B);
    assert.equal(slip.name, L <= 74 ? 'Compact basin berth' : 'Large basin berth');
    assert.equal(slip.h, -Math.PI / 2);
    assert.ok(slip.len > L && slip.wid > B && slip.wid < 2 * basinHalfWidth);
    assert.equal(approach[0][0], slip.x);
    assert.ok(approach[0][1] < slip.y - L / 2);
    const town = townBerth(L, B);
    assert.equal(town.slip.name, 'Town Landing');
    assert.ok(town.slip.len > L && town.slip.wid > B && town.slip.either);
  }
});

test('every hull clears both cuts and can turn and moor between neighbours in the marina', async t => {
  const game = createGameHarness();
  t.after(() => game.close());
  game.window.canalGow = await localGowModel();
  game.window.canalLuminance = await withLocalModelEnvironment(loadLuminanceModel);
  game.window.canalZiggy = await withLocalModelEnvironment(loadZiggyModel);
  game.run("importedModels.set('gow',canalGow);importedModels.set('luminance',canalLuminance);importedModels.set('ziggy',canalZiggy)");
  for (const [id, { L, B }] of Object.entries(SHIPS)) {
    game.run(`setShip(${JSON.stringify(id)});pick(MISSION_I,'canal')`);
    const canal = harbourCanalRun(L, B), west = harbourCanalRun(L, B, true);
    const { approach, slip } = basinBerth(L, B);
    const points = [];
    for (const course of [canal.course, west.course, measureCourse(EAST_OUTBOUND_COURSE)]) {
      for (let s = 0; s <= course.length; s += 2) points.push(coursePose(course, s));
    }
    const [turn] = approach;
    const intoBasin = measureCourse([BASIN_TURN, turn]);
    for (let s = 0; s <= intoBasin.length; s += 2) points.push(coursePose(intoBasin, s));
    for (let i = 0; i < 72; i++) points.push([turn[0], turn[1], i * Math.PI / 36]);
    for (let y = turn[1]; y < slip.y; y++) points.push([slip.x, y, slip.h]);
    const town = west.slip;
    for (let x = WEST_CUT_COURSE.at(-1)[0]; x > west.approach[0][0]; x -= 2) points.push([x, west.approach[0][1], town.h]);
    for (let y = west.approach[0][1]; y > town.y; y -= 2) points.push([town.x, y, town.h]);
    points.push([town.x, town.y, town.h], [slip.x, slip.y, slip.h]);
    game.window.canalHullPositions = points;
    game.window.canalGateSurvey = [...canal.gates, ...west.gates];
    const result = game.read(`(() => {
      const contacts=[], marks=[], gates=[];
      for(const [x,y,heading] of canalHullPositions){
        Object.assign(S,{x,y,psi:heading});
        const hull=ownPoly();
        const contact=obstacles.find(o=>!o.tr&&sat(hull,o.p));
        if(contact)contacts.push([x,y,contact.kind,contact.cx,contact.cy]);
        if(buoys.some(q=>!segmentClear([q.x,q.y],[q.x,q.y],[hull],.76)))marks.push([x,y]);
      }
      const polygons=obstacles.filter(o=>!o.tr).map(o=>o.p);
      for(const [x,y,width,heading] of canalGateSurvey){
        for(const side of [-1,1]){
          const post=[x+Math.sin(heading)*width*side,y-Math.cos(heading)*width*side];
          if(!segmentClear(post,post,polygons,.76))gates.push([x,y,side]);
        }
      }
      return {contacts:contacts.slice(0,5),marks:marks.slice(0,5),gates};
    })()`);
    assert.deepEqual(result, { contacts: [], marks: [], gates: [] }, id);
    game.run('state="play";S.canalGate=canalRoute.gates.length;for(const line of lines)lineClick(line.i)');
    assert.deepEqual(game.read('lines.map(line=>line.state)'), Array(6).fill('throw'), id+' can throw all six basin lines');
    game.run(`pick(MISSION_I,'west-cut');state="play";Object.assign(S,{x:slip.x,y:slip.y,psi:slip.h});
      S.canalGate=canalRoute.gates.length;for(const line of lines)lineClick(line.i)`);
    assert.deepEqual(game.read('lines.map(line=>line.state)'), Array(6).fill('throw'), id+' can throw all six town lines');
  }
});
