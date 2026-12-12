import assert from 'node:assert/strict';
import test from 'node:test';
import { harbourCanalRun } from '../src/harbour-canal-run.js';
import { coursePose, courseProgress, measureCourse } from '../src/harbour-course.js';
import { EAST_CUT_COURSE, EAST_OUTBOUND_COURSE, WEST_CUT_COURSE, BASIN_TURN, INNER_BASIN_START, basinBerth, townBerth } from '../src/harbour-inlets.js';
import { northBasinY, northRiverY } from '../src/harbour-stations.js';
import { SHIPS } from '../src/levels.js';
import { loadLuminanceModel } from '../src/luminance-model.js';
import { loadZiggyModel } from '../src/ziggy-model.js';
import { createGameHarness } from './helpers/game-harness.mjs';
import { localGowModel, withLocalModelEnvironment } from './helpers/local-gow-model.mjs';

const eastCourse = measureCourse(EAST_CUT_COURSE);
const westCourse = measureCourse(WEST_CUT_COURSE);

function assertBerthGuidance(game, slip) {
  game.frame(150);
  assert.equal(game.element('missionGuidance').hidden, false, 'the berth stays visible on the phone HUD');
  assert.equal(game.element('missionStage').textContent, slip.name);
  assert.equal(game.element('navL').textContent, slip.name);
  assert.equal(game.element('navD').hasAttribute('data-gate'), false);
  const [x, y, viewYaw] = game.read('[S.x,S.y,yawE]');
  const distanceToSlip = Math.round(Math.hypot(slip.x - x, slip.y - y));
  const expectedBearing = Math.atan2(slip.x - x, y - slip.y) + viewYaw;
  const arrowBearing = Number(game.element('navA').style.transform.match(/^rotate\((.+)rad\)$/)?.[1]);
  assert.ok(Math.abs(Math.cos(arrowBearing - expectedBearing) - 1) < 1e-10,
    'the arrow points to the marked slip even around a bend');
  assert.equal(game.element('navD').textContent, distanceToSlip + ' m');
  assert.equal(game.element('missionProgress').textContent, distanceToSlip + ' m',
    'the destination shows actual distance to the marked slip');
  assert.equal(game.read('slipG.visible'), true, 'the actual berth is marked from the start');
  assert.deepEqual(game.read('[slipG.position.x,slipG.position.z]'), [slip.x, slip.y]);
}

function makeFast(game) {
  game.run('env.wk=env.sh=tideV=0;Object.assign(S,{x:slip.x,y:slip.y,psi:slip.h,u:0,v:0,r:0});setWaves();updateNavigation()');
  assert.equal(game.element('secureBtn').hidden, true);
  game.click('linesT');
  for (const index of [2, 3]) game.click(`#lnBody .ln[data-i="${index}"]`);
  assert.deepEqual(game.read('lines.slice(2,4).map(line=>line.state)'), ['throw', 'throw']);
  game.run('for(let i=0;i<360;i++)step(1/60);hud()');
  assert.equal(game.element('secureBtn').textContent, 'All secure');
  assert.equal(game.element('secureBtn').hidden, false, 'the berth qualifies without touching a guide point');
  game.click('secureBtn');
  assert.equal(game.element('result').hidden, false);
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

test('Canal Run identifies the berth and can be secured after skipping the guide points', t => {
  const game = createGameHarness({ width:393, height:760, coarse:true });
  t.after(() => game.close());
  game.select('challengeSel', 'canal');
  assert.equal(game.element('mStart').hidden, true);
  game.click('go');
  const route = harbourCanalRun(SHIPS.super.L, SHIPS.super.B);
  assertBerthGuidance(game, route.slip);

  // Rejoin well into the canal without crossing any earlier approach points.
  const [x, y] = coursePose(eastCourse, eastCourse.length * .65);
  const early = game.read('target()');
  game.run(`Object.assign(S,{x:${x},y:${y}});updateNavigation()`);
  const later = game.read('target()');
  assert.notDeepEqual(later, early, 'the route advice follows the current position down the fairway');
  assert.ok(Math.hypot(later[0] - x, later[1] - y) < 100, 'the advice picks up from the current reach');
  assertBerthGuidance(game, route.slip);

  makeFast(game);
  assert.equal(game.element('rTitle').textContent, 'Made fast in the basin');
  assert.match(game.element('rText').textContent, /stern-to/i);
  assert.doesNotMatch(game.element('rText').textContent, /gate/i);
  game.click('rRetry');
  assert.deepEqual(game.read('[S.x,S.y]'), route.start.slice(0, 2));
  assert.deepEqual(game.errors, []);
});

test('Town Landing guides down the straight inlet and only requires making fast alongside', t => {
  const game = createGameHarness({ width:393, height:760, coarse:true });
  t.after(() => game.close());
  game.select('challengeSel', 'west-cut');
  game.select('shipSel', 'ls');
  assert.equal(game.element('challengeSel').value, 'west-cut');
  game.click('go');
  const route = harbourCanalRun(SHIPS.ls.L, SHIPS.ls.B, true);
  assert.deepEqual(game.read('[S.x,S.y]'), route.start.slice(0, 2));
  assertBerthGuidance(game, route.slip);
  const [x, y] = coursePose(westCourse, courseProgress(westCourse, ...route.approach[0]) * .75);
  game.run(`Object.assign(S,{x:${x},y:${y}});updateNavigation()`);
  assert.ok(game.read('target()[0]') < x, 'guidance still points west towards Town Landing');
  assertBerthGuidance(game, route.slip);

  const rows = game.read(`${JSON.stringify([-1098.5,-948,-1001].map(northBasinY))}.map(shore=>obstacles.filter(o=>o.kind==='boat'&&!o.tr&&
    o.x>-550&&o.x<-150&&Math.abs(o.y-shore)<3&&Math.abs(Math.sin(o.psi))<.05)
    .map(o=>[o.l,o.lines.length]))`);
  assert.deepEqual(rows.map(row => row.length), [3, 2, 2], 'visiting yachts line the quay and both opposite banks');
  assert.ok(rows.flat().every(([length, lines]) => length >= 34 && lines >= 2),
    'the neighbours are full-size yachts with working shore lines');

  makeFast(game);
  assert.equal(game.element('rTitle').textContent, 'Made fast at Town Landing');
  assert.match(game.element('rText').textContent, /alongside/i);
  assert.doesNotMatch(game.element('rText').textContent, /gate/i);
  assert.deepEqual(game.errors, []);
});

test('Inner Basin always marks the assigned slip even if the yacht misses the entrance and turn cues', t => {
  const game = createGameHarness({ width:393, height:760, coarse:true });
  t.after(() => game.close());
  game.select('challengeSel', '2');
  game.click('go');
  const { approach, slip } = basinBerth(SHIPS.super.L, SHIPS.super.B);
  const [x, y] = game.read('[S.x,S.y]');
  assert.ok(Math.hypot(x - INNER_BASIN_START[0], y - INNER_BASIN_START[1]) < .01);
  assertBerthGuidance(game, slip);
  assert.equal(game.read(`obstacles.some(o=>o.kind==='land'&&inside([459,${northBasinY(-945)}],o.p))`), true,
    'the marina is sheltered by a real breakwater');
  assert.equal(game.read(`obstacles.some(o=>o.kind==='land'&&inside([459,${northBasinY(-796.5)}],o.p)&&inside([459,${northBasinY(-791)}],o.p))`), true,
    'the breakwater root meets the dry marina apron');
  assert.equal(game.read(`obstacles.some(o=>o.kind==='pier'&&inside([294,${northBasinY(-795)}],o.p)&&inside([453,${northBasinY(-795)}],o.p))`), true,
    'the inner fingers share a continuous headwalk on the shore line');

  const [turnX, turnY] = approach[0];
  const neighbours = game.read(`(()=>{
    const headwalk=obstacles.find(o=>o.kind==='pier'&&inside([330,${northBasinY(-1167)}],o.p)&&inside([510,${northBasinY(-1167)}],o.p));
    return obstacles.filter(o=>o.kind==='boat'&&!o.tr&&o.x>290&&o.x<560&&o.y>${northBasinY(-1190)}&&o.y<${northBasinY(-820)})
      .map(o=>({x:o.x,y:o.y,length:o.l,heading:o.psi,lines:o.lines.length,
        headwalkLines:o.lines.filter(([,post])=>post.dock===headwalk).length}));
  })()`);
  const headwalk = neighbours.filter(o => Math.abs(o.y - northBasinY(-1158)) < 4 && Math.abs(Math.sin(o.heading)) < .05);
  assert.equal(headwalk.length, 2, 'the north headwalk holds a paired alongside group');
  assert.ok(headwalk.every(o => o.length >= 55 && o.headwalkLines >= 2));
  const west = neighbours.filter(o => Math.abs(o.x - 301) < 6 && Math.abs(Math.cos(o.heading)) < .05);
  assert.equal(west.length, 3, 'three yachts lie along the west quay');
  assert.ok(west.every(o => o.length >= 45 && o.lines >= 2));
  assert.ok(neighbours.some(o => o.x < turnX - 50) && neighbours.some(o => o.x > turnX + 50),
    'boats flank the turning water');
  assert.ok(neighbours.some(o => o.y < turnY - 70) && neighbours.some(o => o.y > turnY + 40),
    'boats mark the limits of the swing and flank the slip approach');

  const inLane = (approach[0][1] + slip.y) / 2;
  game.run(`Object.assign(S,{x:${slip.x},y:${inLane},psi:slip.h});updateNavigation()`);
  assertBerthGuidance(game, slip);
  assert.deepEqual(game.read('target()'), [slip.x, slip.y], 'inside the lane the arrow goes to the berth directly');
  makeFast(game);
  assert.deepEqual(game.errors, []);
});

test('the east cut bends, the west cut is straight, and the marina has two berth sizes', () => {
  const small = harbourCanalRun(50, 9.4), large = harbourCanalRun(138.8, 21);
  assert.deepEqual(small.start, large.start);
  assert.ok(small.start[1] < EAST_CUT_COURSE[0][1] - 120,
    'Canal Run starts near the canal turn while Owner Pickup keeps the main river approach');
  assert.deepEqual(EAST_CUT_COURSE.at(-1), BASIN_TURN);
  assert.deepEqual(EAST_OUTBOUND_COURSE[0], BASIN_TURN);
  assert.ok(Math.max(...EAST_CUT_COURSE.map(([x]) => x)) > BASIN_TURN[0] + 70);
  assert.ok(BASIN_TURN[1] > EAST_CUT_COURSE[0][1] - 750, 'the inland marina is closer to the inlet launch');
  assert.ok(WEST_CUT_COURSE.at(-1)[0] < -300);
  assert.equal(new Set(WEST_CUT_COURSE.map(([, y]) => y)).size, 1);
  assert.notEqual(small.slip.x, large.slip.x, 'the two fleet sizes have different assigned slips');

  for (const { L, B } of Object.values(SHIPS)) {
    const { slip, approach, basinHalfWidth } = basinBerth(L, B);
    assert.equal(slip.name, L <= 74 ? 'Compact basin berth' : 'Large basin berth');
    assert.equal(slip.h, -Math.PI / 2);
    assert.ok(slip.len > L && slip.wid > B && slip.wid < 2 * basinHalfWidth);
    assert.ok(2 * basinHalfWidth <= (L <= 74 ? 22 : 35), 'the assigned pen leaves little extra width');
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
  game.window.canalSections = [[270, northRiverY(-370)], [498, northBasinY(-845)]].map(point =>
    coursePose(eastCourse, courseProgress(eastCourse, ...point)));
  const reaches = game.read(`canalSections.map(([x,y,heading])=>[-1,1].map(side=>{
    const dx=side*Math.sin(heading),dy=-side*Math.cos(heading);
    let clear=0,blocked=60;
    for(let i=0;i<8;i++){
      const reach=(clear+blocked)/2;
      if(segmentClear([x,y],[x+dx*reach,y+dy*reach],navigationPolygons,0))clear=reach;
      else blocked=reach;
    }
    return clear;
  }).reduce((left,right)=>left+right))`);
  assert.ok(reaches.every(width => width >= 43 && width <= 68),
    `each narrow reach is a single yacht lane in the actual shore geometry, measured ${reaches.join(', ')} m`);
  for (const [id, { L, B }] of Object.entries(SHIPS)) {
    game.run(`setShip(${JSON.stringify(id)});pick(MISSION_I,'canal');
      S.fend=3;S.fendN.fill(fenderStations().length)`);
    const west = harbourCanalRun(L, B, true);
    const { approach, slip } = basinBerth(L, B);
    const points = [];
    for (const course of [eastCourse, westCourse, measureCourse(EAST_OUTBOUND_COURSE)]) {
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
    const result = game.read(`(() => {
      const contacts=[], marks=[], groundings=[];
      for(const [x,y,heading] of canalHullPositions){
        Object.assign(S,{x,y,psi:heading});
        const hull=ownPoly();
        const contact=obstacles.find(o=>!o.tr&&sat(hull,o.p));
        if(contact)contacts.push([x,y,contact.kind,contact.cx,contact.cy]);
        if(buoys.some(q=>!segmentClear([q.x,q.y],[q.x,q.y],[hull],.76)))marks.push([x,y]);
        if(ownPoly(false).some(point=>reefD(...point)>=0))groundings.push([x,y]);
      }
      return {contacts:contacts.slice(0,5),marks:marks.slice(0,5),groundings:groundings.slice(0,5)};
    })()`);
    assert.deepEqual(result, { contacts: [], marks: [], groundings: [] }, id);
    game.run('state="play";for(const line of lines)lineClick(line.i)');
    assert.deepEqual(game.read('lines.map(line=>line.state)'), Array(6).fill('throw'), id+' can throw all six basin lines');
    game.run(`pick(MISSION_I,'west-cut');state="play";Object.assign(S,{x:slip.x,y:slip.y,psi:slip.h});
      for(const line of lines)lineClick(line.i)`);
    assert.deepEqual(game.read('lines.map(line=>line.state)'), Array(6).fill('throw'), id+' can throw all six town lines');
  }
});
