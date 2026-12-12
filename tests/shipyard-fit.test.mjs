import assert from 'node:assert/strict';
import test from 'node:test';
import { loadLuminanceModel } from '../src/luminance-model.js';
import { createGameHarness } from './helpers/game-harness.mjs';
import { localGowModel, withLocalModelEnvironment } from './helpers/local-gow-model.mjs';

test('the full fleet can use its assigned repair quay from either direction', async t => {
  const game = createGameHarness();
  t.after(() => game.close());
  game.window.yardGow = await localGowModel();
  game.window.yardBertha = await withLocalModelEnvironment(loadLuminanceModel);
  game.run("importedModels.set('gow',yardGow);importedModels.set('luminance',yardBertha);");

  for (const id of ['super', 'ls', 'gow', 'standard102', 'luminance']) {
    game.run(`setShip(${JSON.stringify(id)});pick(LEVELS.findIndex(level=>level.role==='yard'));`);
    const result = game.read(`(() => {
      const berth = slip;
      const {x:mouthX, y:turnY} = layout.yardExit;
      const turnX = mouthX - yardTurnClearance();
      const staticObjects = obstacles.filter(object => !object.tr);
      const interferenceAt = (x, y, psi) => {
        Object.assign(S, {x, y, psi});
        if (ownPoly(false).some(point => reefD(...point) >= 0)) return 'grounding';
        const hull = ownPoly();
        const hit = staticObjects.find(object => sat(hull, object.p));
        return hit && [hit.kind, hit.cx, hit.cy];
      };
      const problems = [];
      const linesFast = [];
      for (const flip of [0, Math.PI]) {
        const heading = berth.h + flip;
        Object.assign(S, {x:berth.x, y:berth.y, psi:heading});
        for (const line of lines) Object.assign(line, {state:'stowed', bol:null});
        mooredStart();
        linesFast.push(lines.filter(line => line.state === 'fast').length);
        S.fendN.fill(fenderStations().length);
        for (let x = berth.x; x > turnX; x -= 2) {
          const hit = interferenceAt(x, berth.y, heading);
          if (hit) { problems.push({x, heading, hit}); break; }
        }
      }
      for (let heading = 0; heading < 360; heading += 5) {
        const hit = interferenceAt(turnX, turnY, heading * D2R);
        if (hit) { problems.push({x:turnX, heading, hit}); break; }
      }
      return {problems, linesFast, imported: ownModelImported};
    })()`);
    if (id === 'gow' || id === 'luminance') assert.equal(result.imported, true, id);
    assert.deepEqual(result.problems, [], id + ' has unobstructed berth, fairway and turning water');
    assert.deepEqual(result.linesFast, [6, 6], id + ' has six working lines facing either way');
  }
  assert.deepEqual(game.errors, []);
});

test('the moving yard gantry stays ashore throughout repair work', t => {
  const game = createGameHarness();
  t.after(() => game.close());
  game.click('missionMode');
  const offApron = game.read(`(() => {
    setStop(1);
    S.svc = 1;
    const {gantryX, rails:[low, high]} = stops[1].service;
    const apron = obstacles.find(o => o.kind === 'land' && inside([gantryX, (low + high) / 2], o.p));
    if (!apron) return 'gantry base is off the apron';
    for (const phase of [-Math.PI/2, 0, Math.PI/2]) {
      T = phase / .36;
      fxUpdate(0);
      crane.updateMatrixWorld(true);
      const {min, max} = new T3.Box3().setFromObject(crane);
      for (const x of [min.x, max.x]) for (const y of [min.z, max.z]) {
        if (!inside([x,y], apron.p)) return [x,y];
      }
    }
    return null;
  })()`);
  assert.equal(offApron, null);
  assert.deepEqual(game.errors, []);
});
