import assert from 'node:assert/strict';
import test from 'node:test';
import { NORTH_REEF_MARKS, NORTH_REEF_PASS, northReefDepth } from '../src/north-reef.js';
import { SHIPS } from '../src/levels.js';
import { loadLuminanceModel } from '../src/luminance-model.js';
import { loadZiggyModel } from '../src/ziggy-model.js';
import { createGameHarness } from './helpers/game-harness.mjs';
import { localGowModel, withLocalModelEnvironment } from './helpers/local-gow-model.mjs';

test('the northern shelf leaves open water at the town and beyond the outer reef', () => {
  for (const side of [-1, 1]) {
    assert.ok(northReefDepth(side * 270, -1520) > 35);
    assert.ok(northReefDepth(side * 270, -1350) < -30);
    assert.ok(northReefDepth(side * 270, -1740) < -80);
    assert.ok(northReefDepth(side * 850, -1520) < -45);
    assert.ok(northReefDepth(side * 720, -1050) < -45);
  }
  for (let i = 0; i < NORTH_REEF_MARKS.length; i += 2) {
    const [red, green] = NORTH_REEF_MARKS.slice(i, i + 2);
    assert.deepEqual([red[2], green[2]], ['red', 'green']);
    assert.ok(red[0] < green[0], 'red is to starboard when arriving from the north');
    assert.ok(northReefDepth(...red) < -5 && northReefDepth(...green) < -5);
  }
});

test('all yacht hulls can transit the northern reef in either direction without touching a mark', async t => {
  const game = createGameHarness();
  t.after(() => game.close());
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
    if (id === 'super' || id === 'luminance') {
      const departure = game.read(`(() => {
        pick(MISSION_I);
        const owner=stops[2].slip;
        Object.assign(S,{x:owner.x,y:owner.y,psi:owner.h,stage:3});
        setStop(3);resetNavigation();
        let through=false;
        for(let i=0;i<1000;i++){
          updateNavigation(1/30);
          through||=navCache.key==='north-reef';
          const [x,y]=target();
          const error=Math.atan2(y-S.y,x-S.x)-S.psi;
          S.psi+=clamp(Math.atan2(Math.sin(error),Math.cos(error)),-.04,.04);
          S.x+=2*Math.cos(S.psi);S.y+=2*Math.sin(S.psi);
          const hull=ownPoly(false);
          if(obstacles.some(o=>!o.tr&&sat(hull,o.p))||hull.some(p=>reefD(...p)>0))return 'contact';
          if(through&&Math.hypot(S.x-slip.x,S.y-slip.y)<slip.len/3)return 'anchorage';
        }
        return 'unreached';
      })()`);
      assert.equal(departure, 'anchorage', id + ' can follow the HUD out of the marina and through the north reef');
    }
  }
});
