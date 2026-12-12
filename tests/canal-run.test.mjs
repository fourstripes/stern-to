import assert from 'node:assert/strict';
import test from 'node:test';
import { HARBOUR_CANAL, canalBasinLayout, harbourCanalCourse, harbourCanalRun, harbourCanalSection } from '../src/harbour-canal-run.js';
import { SHIPS } from '../src/levels.js';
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
  for (const scenario of ["pick(1)", "pick(2)", "pick(3)", "pick(3,'reef')", "pick(3,'canal')"]) {
    game.run(scenario);
    assert.deepEqual(game.read(snapshot), harbour, scenario);
    assert.deepEqual(game.read(scenery), shore, scenario);
  }
});

test('Canal run guides the yacht through six gates and makes fast stern-to in the basin', t => {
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
  assert.equal(game.read('slipG.visible'), false);
  const canal = harbourCanalRun(SHIPS.super.L);
  const crossing = ([x, y, , heading], across = 0, reverse = false, sideways = false) => {
    const fx = Math.cos(heading), fy = Math.sin(heading), step = reverse ? -1 : 1;
    const cx = x - fy * across, cy = y + fx * across;
    const dx = (sideways ? -1 : fx) * step, dy = (sideways ? 0 : fy) * step;
    game.run(`S.x=${cx+dx};S.y=${cy+dy};canalRunCheck(${cx-dx},${cy-dy})`);
  };
  crossing(canal.gates.at(-1));
  crossing(canal.gates[0], 12);
  crossing(canal.gates[0], 0, true);
  assert.equal(game.read('S.canalGate'), 0);
  assert.equal(game.read('Boolean(S.secureReady)'), false);

  // Cross the first gate using simulated movement and collision, not the gate helper.
  const [x, y] = canal.gates[0];
  game.run(`env.wk=0;env.sh=0;S.x=${x};S.y=${y}+.02;S.u=2;step(1/60)`);
  assert.equal(game.read('S.canalGate'), 1);
  crossing(canal.gates[1]);
  const diagonal = canal.gates[2];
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
  for (const gate of canal.gates.slice(3)) crossing(gate);
  assert.equal(game.read('S.canalGate'), canal.gates.length);
  assert.equal(game.read('Boolean(S.secureReady)'), false);
  game.run('updateNavigation()');
  assert.deepEqual(game.read('target()'), game.read('canalRoute.approach[0]'));
  game.frame(150);
  assert.equal(game.element('distanceLabel').textContent, 'To basin');
  assert.equal(game.read('canalGateVisual.group.visible'), false);
  assert.equal(game.read('slipG.visible'), true);
  assert.equal(game.element('secureBtn').hidden, true);
  for (const index of [0, 1]) {
    game.run(`[S.x,S.y]=canalRoute.approach[${index}];updateNavigation()`);
  }
  assert.deepEqual(game.read('target()'), game.read('[slip.x,slip.y]'));
  game.run('Object.assign(S,{x:slip.x,y:slip.y,psi:slip.h,u:0,v:0,r:0});tideV=0');
  game.click('linesT');
  for (const index of [2, 3]) game.click(`#lnBody .ln[data-i="${index}"]`);
  assert.deepEqual(game.read('lines.slice(2,4).map(line=>line.state)'), ['throw', 'throw']);
  game.run('for(let i=0;i<360;i++)step(1/60);hud()');
  assert.equal(game.element('secureBtn').textContent, 'All secure');
  assert.equal(game.element('secureBtn').hidden, false);
  game.click('secureBtn');
  assert.equal(game.element('result').hidden, false);
  assert.equal(game.element('rEyebrow').textContent, 'Canal run');
  assert.match(game.element('rText').textContent, /All 6 gates cleared and secured stern-to/);
  game.click('rRetry');
  assert.equal(game.read('canalRun'), true);
  assert.equal(game.read('S.canalGate'), 0);
  assert.equal(game.read('S.canalApproach'), 0);
  assert.deepEqual(game.read('[S.x,S.y]'), canal.start.slice(0, 2));
  assert.deepEqual(game.errors, []);
});

test('the same basin assigns two physical slip sizes and preserves the north-facing berth', () => {
  const routes = Object.values(SHIPS).map(({ L, B }) => canalBasinLayout(L, B));
  assert.deepEqual([...new Set(routes.map(({ slip }) => slip.x))], [-189.5, -225]);
  for (const [{ L, B }, route] of Object.values(SHIPS).map((ship, i) => [ship, routes[i]])) {
    const { slip, approach, basinHalfWidth } = route;
    assert.equal(slip.name, L <= 74 ? 'Compact basin berth' : 'Large basin berth');
    assert.equal(slip.h, -Math.PI / 2);
    assert.ok(slip.len > L && slip.wid > B && slip.wid < 2 * basinHalfWidth);
    assert.ok(approach[0][1] < slip.y - L / 2);
    assert.equal(approach[1][0], slip.x);
  }
});

test('both 45-degree turns are rounded for steering and scored over their actual length', () => {
  const course = [-990, -1162, -1390].map(y => harbourCanalCourse(y).heading);
  assert.deepEqual(course, [-Math.PI / 2, -3 * Math.PI / 4, -Math.PI / 2]);
  assert.equal(harbourCanalSection(-1162).halfWidth * Math.cos(Math.PI / 4), 86 * Math.SQRT1_2);
  for (const length of [50, 86.01, 138.8]) {
    const run = harbourCanalRun(length);
    let distance = 0, previousX = run.start[0];
    for (let y = run.start[1] - .25; y >= run.gates.at(-1)[1]; y -= .25) {
      const x = harbourCanalCourse(y, length).x;
      distance += Math.hypot(.25, x - previousX);
      previousX = x;
    }
    assert.ok(Math.abs(distance - run.distance) < .01);
  }
});

test('smaller yachts get tighter and staggered gates on the same permanent canal', () => {
  const small = harbourCanalRun(50), middle = harbourCanalRun(86.01), large = HARBOUR_CANAL;
  assert.deepEqual(small.start, large.start);
  for (let i = 0; i < small.gates.length; i++) {
    assert.equal(small.gates[i][1], large.gates[i][1]);
    assert.ok(small.gates[i][2] < middle.gates[i][2]);
    assert.ok(middle.gates[i][2] < large.gates[i][2]);
  }
  assert.ok(small.gates[1][0] > middle.gates[1][0] && middle.gates[1][0] > large.gates[1][0]);
  assert.ok(small.gates[4][0] < middle.gates[4][0] && middle.gates[4][0] < large.gates[4][0]);
  assert.equal(small.gates[0][0], large.gates[0][0]);
  assert.equal(small.gates.at(-1)[0], large.gates.at(-1)[0]);
});

test('every hull including imported yachts clears the bends, basin turn and stern-to approach', async t => {
  const game = createGameHarness();
  t.after(() => game.close());
  game.window.canalGow = await localGowModel();
  game.window.canalLuminance = await withLocalModelEnvironment(loadLuminanceModel);
  game.window.canalZiggy = await withLocalModelEnvironment(loadZiggyModel);
  game.run("importedModels.set('gow',canalGow);importedModels.set('luminance',canalLuminance);importedModels.set('ziggy',canalZiggy)");
  for (const [id, { L, B }] of Object.entries(SHIPS)) {
    game.run(`setShip(${JSON.stringify(id)});pick(MISSION_I,'canal')`);
    const run = harbourCanalRun(L);
    const points = [];
    for (let y = run.start[1]; y >= run.gates.at(-1)[1]; y--) {
      const { x, heading } = harbourCanalCourse(y, L);
      points.push([x, y, heading]);
    }
    const { approach: [[canalX, turningY]], slip } = canalBasinLayout(L, B);
    for (let y = run.gates.at(-1)[1]; y >= turningY; y--) points.push([canalX, y, slip.h]);
    for (let x = canalX; x < slip.x; x++) points.push([x, turningY, slip.h]);
    for (let i = 0; i < 72; i++) points.push([slip.x, turningY, i * Math.PI / 36]);
    for (let y = turningY; y < slip.y; y++) points.push([slip.x, y, slip.h]);
    points.push([slip.x, slip.y, slip.h]);
    game.window.canalHullPositions = points;
    game.window.canalGateSurvey = run.gates;
    const result = game.read(`(() => {
      const polygons=obstacles.map(o=>o.p), contacts=[], markContacts=[], gateContacts=[];
      for(const [x,y,heading] of canalHullPositions){
        Object.assign(S,{x,y,psi:heading});
        const hull=ownPoly();
        if(obstacles.some(o=>sat(hull,o.p)))contacts.push(y);
        if(buoys.some(q=>!segmentClear([q.x,q.y],[q.x,q.y],[hull],q.t==='red'||q.t==='green'?.76:1.43)))markContacts.push(y);
      }
      for(const [x,y,width,heading] of canalGateSurvey){
        for(const side of [-1,1]){
          const post=[x+Math.sin(heading)*width*side,y-Math.cos(heading)*width*side];
          if(!segmentClear(post,post,polygons,.76))gateContacts.push([x,y,side]);
        }
      }
      return {contacts,markContacts,gateContacts};
    })()`);
    assert.deepEqual(result.contacts, [], id+' has clearance through the canal and basin');
    assert.deepEqual(result.markContacts, [], id+' clears the permanent navigation marks');
    assert.deepEqual(result.gateContacts, [], id+' has both gate posts in open water');
    game.run('state="play";S.canalGate=canalRoute.gates.length;for(const line of lines)lineClick(line.i)');
    assert.deepEqual(game.read('lines.map(line=>line.state)'), Array(6).fill('throw'), id+' can throw all six lines');
    assert.deepEqual(game.read('lines.slice(0,2).map(line=>Math.sign(line.bol.x-slip.x))'), [-1, 1], id+' bow lines reach both fingers');
  }
});

test('the fixed canal has Region B navigation marks off the banks', t => {
  const game = createGameHarness();
  t.after(() => game.close());
  game.select('challengeSel', 'canal');
  const survey = game.read(`(() => {
    const polygons=obstacles.filter(o=>!o.tr).map(o=>o.p);
    const blocked=buoys.filter(mark=>{
      const p=[mark.x,mark.y],radius=mark.t==='red'||mark.t==='green'?.76:1.43;
      return !segmentClear(p,p,polygons,radius);
    });
    const pairs=[[-156,-838],[-156,-987],[-300,-1372],[-300,-1578]].map(([x,y])=>
      buoys.filter(q=>q.y===y&&Math.abs(q.x-x)===32).map(q=>[q.t,Math.sign(q.x-x)]));
    return {blocked,pairs};
  })()`);
  assert.deepEqual(survey.blocked, []);
  assert.deepEqual(survey.pairs, Array.from({length:4}, () => [['green',-1],['red',1]]));
});
