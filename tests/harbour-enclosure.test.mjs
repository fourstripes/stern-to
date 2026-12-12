import assert from 'node:assert/strict';
import test from 'node:test';
import { BASIN_TURN, INSET_GUEST_BERTHS, WEST_CUT_COURSE } from '../src/harbour-inlets.js';
import { northY, southY } from '../src/harbour-stations.js';
import { loadLuminanceModel } from '../src/luminance-model.js';
import { segmentClear } from '../src/navigation.js';
import { createGameHarness } from './helpers/game-harness.mjs';
import { withLocalModelEnvironment } from './helpers/local-gow-model.mjs';

const bounds = { west: -920, north: -1840, east: 920, south: 1720 };
const spacing = 8;
const columns = 1 + (bounds.east - bounds.west) / spacing;
const rows = 1 + (bounds.south - bounds.north) / spacing;
const indexAt = ([x, y]) => Math.round((y - bounds.north) / spacing) * columns + Math.round((x - bounds.west) / spacing);
const pointAt = index => [bounds.west + (index % columns) * spacing, bounds.north + Math.floor(index / columns) * spacing];
const centre = indexAt([0, -500]);
const { dock: [westPocketX, westPocketY] } = INSET_GUEST_BERTHS.find(berth => berth.id === 'west-pocket');
const inlets = [
  ['Town Landing', [-474, WEST_CUT_COURSE[0][1]]],
  ['West Pocket', [westPocketX - 25, westPocketY + 50]],
  ['Southwest Inlet', [-467, 359]],
  ['Southeast Marina', [395, 344]],
  ['Owner’s marina', BASIN_TURN]
];

// Seal just the navigable openings, halfway across each shelf. The remaining
// barrier comes from the actual land and grounding geometry used in play.
const reefRows = [northY(-1560), southY(1280)].map(y => pointAt(indexAt([0, y]))[1]);
const sealReefPasses = (x, y) => Math.abs(x) < 100 && reefRows.includes(y);

function surveyWater(polygons, reefDepth, sealed) {
  const reached = new Uint8Array(columns * rows);
  const blocked = new Uint8Array(columns * rows);
  const queue = [centre];
  reached[centre] = 1;
  let outerBoundary = null;
  for (let head = 0; head < queue.length; head++) {
    const cell = queue[head];
    const point = pointAt(cell), [x, y] = point;
    const column = cell % columns;
    const row = Math.floor(cell / columns);
    if (!row || row === rows - 1 || !column || column === columns - 1) outerBoundary ??= point;
    const neighbors = [column > 0 ? cell - 1 : -1, column < columns - 1 ? cell + 1 : -1,
      row > 0 ? cell - columns : -1, row < rows - 1 ? cell + columns : -1];
    for (const next of neighbors) {
      if (next < 0 || reached[next] || blocked[next]) continue;
      const [nx, ny] = pointAt(next);
      if ((sealed && sealReefPasses(nx, ny)) || reefDepth(nx, ny) > -1 || !segmentClear([nx, ny], [nx, ny], polygons, 1)) {
        blocked[next] = 1;
        continue;
      }
      if (reefDepth((x + nx) / 2, (y + ny) / 2) > -1 || !segmentClear(point, [nx, ny], polygons, 1)) continue;
      reached[next] = 1;
      queue.push(next);
    }
  }
  return { reached, outerBoundary };
}

test('only the north and south reef passes connect the shared harbour to open sea', t => {
  const game = createGameHarness({ autoFrame: false });
  t.after(() => game.close());
  const polygons = game.run('navigationPolygons');
  const reefDepth = game.run('reefD');
  const sealed = surveyWater(polygons, reefDepth, true);
  assert.equal(sealed.outerBoundary, null, `harbour leaks to open water at ${sealed.outerBoundary}`);
  for (const [name, point] of inlets) assert.equal(sealed.reached[indexAt(point)], 1, `${name} is reachable from the river`);

  const open = surveyWater(polygons, reefDepth, false);
  assert.equal(open.reached[indexAt([0, northY(-1800)])], 1, 'the north pass reaches open sea');
  assert.equal(open.reached[indexAt([0, southY(1656)])], 1, 'the south pass reaches open sea');
});

test('the widest yacht can follow the return cues from both coasts to Fuel quay', async t => {
  const game = createGameHarness({ autoFrame: false });
  t.after(() => game.close());
  game.window.largeHull = await withLocalModelEnvironment(loadLuminanceModel);
  game.run("importedModels.set('luminance',largeHull);setShip('luminance');pick(0)");
  const routes = game.read(`[-1000,1000].flatMap(x=>[northY(-1540),0,southY(1056)].map(y=>{
    Object.assign(S,{x,y,psi:x<0?0:Math.PI,reefEntryAligned:false});
    resetNavigation();
    const phases=[];
    for(let i=0;i<3000;i++){
      updateNavigation(.05);
      const phase=navCache.key;
      if(phase!==phases.at(-1))phases.push(phase);
      const [tx,ty]=target();
      if(tx===slip.x&&ty===slip.y&&Math.hypot(tx-S.x,ty-S.y)<LEN*.75)return {x,y,phases,reached:true};
      const delta=Math.atan2(ty-S.y,tx-S.x)-S.psi;
      const travel=1.7, turnRadius=50;
      S.psi+=clamp(Math.atan2(Math.sin(delta),Math.cos(delta)),-travel/turnRadius,travel/turnRadius);
      S.x+=travel*Math.cos(S.psi);S.y+=travel*Math.sin(S.psi);
      const hull=ownPoly();
      const nearby=o=>Math.hypot(o.cx-S.x,o.cy-S.y)<o.r+LEN/2+3;
      const shore=obstacles.some(o=>!o.tr&&nearby(o)&&sat(hull,o.p));
      const reef=ownPoly(false).some(p=>reefD(...p)>0);
      const mark=buoys.some(b=>Math.hypot(S.x-b.x,S.y-b.y)<LEN/2+5&&!segmentClear([b.x,b.y],[b.x,b.y],[hull],.76));
      if(shore||reef||mark)return {x,y,phases,shore,reef,mark,contact:[S.x,S.y]};
    }
    return {x,y,phases,reached:false};
  }))`);
  for (const route of routes) {
    assert.equal(route.reached, true, JSON.stringify(route));
    const phases = route.phases.slice(0, -1).map(phase => phase.split('|').at(-1));
    const expected = route.y < 0 ? ['offshore-rejoin', 'north-reef', 'bridge-align', 'bridge'] : ['offshore-rejoin', 'reefin'];
    assert.deepEqual(phases, expected);
  }
});
