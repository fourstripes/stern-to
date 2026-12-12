import assert from 'node:assert/strict';
import test from 'node:test';
import { northReefShelfDepth, reefShelfSeawardY, southReefShelfDepth } from '../src/reef-layout.js';
import { NORTH_REEF_MARKS, NORTH_REEF_PASS, northReefDepth } from '../src/north-reef.js';
import { ANCHORAGE_SHORTCUT, MISSION_ANCHORAGE } from '../src/mission-anchorage.js';
import { northY } from '../src/harbour-stations.js';
import { SHIPS } from '../src/levels.js';
import { loadLuminanceModel } from '../src/luminance-model.js';
import { loadZiggyModel } from '../src/ziggy-model.js';
import { createGameHarness } from './helpers/game-harness.mjs';
import { localGowModel, withLocalModelEnvironment } from './helpers/local-gow-model.mjs';

test('the northern shelf leaves open water at the town and beyond the outer reef', () => {
  for (const side of [-1, 1]) {
    assert.ok(northReefDepth(side * 180, northY(-1650)) > 35, 'the main pass and the shortcut stay separate farther out');
    assert.ok(northReefDepth(side * 270, northY(-1350)) < -30);
    assert.ok(northReefDepth(side * 270, northY(-1740)) < -20);
    assert.ok(northReefDepth(side * 850, northY(-1520)) < -45);
    assert.ok(northReefDepth(side * 720, northY(-1050)) < -45);
  }
  for (let i = 0; i < NORTH_REEF_MARKS.length; i += 2) {
    const [red, green] = NORTH_REEF_MARKS.slice(i, i + 2);
    assert.deepEqual([red[2], green[2]], ['red', 'green']);
    assert.ok(red[0] < green[0], 'red is to starboard when arriving from the north');
    assert.ok(northReefDepth(...red) < -5 && northReefDepth(...green) < -5);
  }
});

test('both coasts use the same wing shape and overlap the four headlands', () => {
  for (let x = -820; x <= 820; x += 10) {
    const northEdge = reefShelfSeawardY(x, true), southEdge = reefShelfSeawardY(x, false);
    assert.ok(Math.abs(northReefShelfDepth(x, northEdge)) < 1e-9);
    assert.ok(Math.abs(southReefShelfDepth(x, southEdge)) < 1e-9);
    const northRelative = (northEdge - reefShelfSeawardY(0, true)) / 320;
    const southRelative = (southEdge - reefShelfSeawardY(0, false)) / 385;
    assert.ok(Math.abs(northRelative + southRelative) < 1e-9);
  }
  for (const x of [-620, 650]) assert.ok(northReefDepth(x, northY(-1480)) > 25);
  for (const x of [-550, 650]) assert.ok(southReefShelfDepth(x, 1080) > 25);
});

test('all yacht hulls clear the main northern pass and the shortcut to the island bay', async t => {
  const game = createGameHarness();
  t.after(() => game.close());
  assert.ok(game.run(`(() => {
    const mainland=obstacles.filter(o=>o.kind==='land'&&!o.naturalIsland).map(o=>o.p);
    return ANCHORAGE_ISLAND_OUTLINE.every((point,i,outline)=>segmentClear(point,outline[(i+1)%outline.length],mainland,18));
  })()`), 'the island stays separated from the mainland headland by open water');
  game.window.northGow = await localGowModel();
  game.window.northBertha = await withLocalModelEnvironment(loadLuminanceModel);
  game.window.northZiggy = await withLocalModelEnvironment(loadZiggyModel);
  game.window.northDepth = northReefDepth;
  game.window.northMarks = NORTH_REEF_MARKS;
  game.run("importedModels.set('gow',northGow);importedModels.set('luminance',northBertha);importedModels.set('ziggy',northZiggy)");
  const stations = [];
  for (const [index, [x, y]] of NORTH_REEF_PASS.slice(1).entries()) {
    const [previousX, previousY] = NORTH_REEF_PASS[index], dx = x - previousX, dy = y - previousY;
    const steps = Math.ceil(Math.hypot(dx, dy) / 2);
    for (let n = 0; n <= steps; n++) {
      const portion = n / steps;
      const heading = Math.atan2(dy, dx);
      stations.push([previousX + dx * portion, previousY + dy * portion, heading]);
      stations.push([previousX + dx * portion, previousY + dy * portion, heading + Math.PI]);
    }
  }
  game.window.northStations = stations;
  for (const id of Object.keys(SHIPS)) {
    game.run(`setShip(${JSON.stringify(id)});pick(MISSION_I)`);
    const { reefClearance, markTouches } = game.read(`(() => {
      let reefClearance=Infinity, markTouches=0;
      for (const [x,y,psi] of northStations) {
        Object.assign(S,{x,y,psi});
        const hull=ownPoly(false);
        for (const p of hull) reefClearance=Math.min(reefClearance,-northDepth(...p));
        for (const [mx,my] of northMarks) if(!segmentClear([mx,my],[mx,my],[hull],.76))markTouches++;
      }
      return {reefClearance,markTouches};
    })()`);
    assert.ok(reefClearance > 10, id + ' clears the reef by ' + reefClearance + ' m');
    assert.equal(markTouches, 0, id + ' clears all six marks');
    if (id !== 'ziggy') {
      assert.ok(northReefDepth(...ANCHORAGE_SHORTCUT[2]) < -30, 'the shortcut opens through the shelf');
      game.window.expectedAnchorage = MISSION_ANCHORAGE;
      const departure = game.read(`(() => {
        pick(MISSION_I);
        const owner=stops[2].slip;
        Object.assign(S,{x:owner.x,y:owner.y,psi:owner.h,stage:3});
        setStop(3);resetNavigation();
        if (slip.x!==expectedAnchorage.x||slip.y!==expectedAnchorage.y||slip.len/2!==expectedAnchorage.radius) return 'wrong zone';
        let leftMarina=false,through=false;
        for(let i=0;i<2400;i++){
          updateNavigation(.05);
          leftMarina||=navCache.key==='marina-exit-channel';
          through||=navCache.key==='anchorage-shortcut';
          if(through&&!leftMarina)return 'skipped marina exit';
          if(S.y<=NORTH_REEF_OFFSHORE_Y)return 'detoured through the main reef pass';
          const [x,y]=target();
          const delta=Math.atan2(y-S.y,x-S.x)-S.psi;
          const error=Math.atan2(Math.sin(delta),Math.cos(delta));
          // Stop and swing when the exit cue calls for the starboard turn.
          const turning=navCache.key.endsWith('marina-exit-1')&&Math.abs(error)>.14;
          const distance=1.7, increment=turning?.018:distance/(LEN>100?50:33);
          S.psi+=clamp(error,-increment,increment);
          if(!turning){S.x+=distance*Math.cos(S.psi);S.y+=distance*Math.sin(S.psi);}
          const hull=ownPoly(false);
          if(obstacles.some(o=>!o.tr&&sat(hull,o.p))||hull.some(p=>reefD(...p)>0))return 'contact at '+[S.x,S.y];
          if(buoys.some(b=>Math.hypot(S.x-b.x,S.y-b.y)<LEN/2+5&&!segmentClear([b.x,b.y],[b.x,b.y],[hull],.76)))return 'mark contact at '+[S.x,S.y];
          if(through&&navCache.key==='anchorage-bay'&&Math.hypot(S.x-slip.x,S.y-slip.y)<slip.len/3)return 'anchorage';
        }
        return 'unreached';
      })()`);
      assert.equal(departure, 'anchorage', id + ' can follow the HUD from the marina through the shortcut');
    }
  }
});
