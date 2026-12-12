import assert from 'node:assert/strict';
import test from 'node:test';
import { loadLuminanceModel } from '../src/luminance-model.js';
import { createGameHarness } from './helpers/game-harness.mjs';
import { localGowModel, withLocalModelEnvironment } from './helpers/local-gow-model.mjs';

const fleet = ['super', 'ls', 'standard102', 'gow', 'luminance'];
const stageNames = ['Fuel dock', 'Shipyard', 'Owner pickup', 'Island anchorage'];
const phases = ['fuel', 'yard', 'owner', 'anchor'];
const services = ['Taking fuel', 'Yard crew at work', 'Owner flying in'];

function checkObjective(game, stage, cue) {
  assert.equal(game.element('missionGuidance').hidden, false);
  assert.equal(game.element('missionStage').textContent, `${stage + 1}/4 · ${stageNames[stage]}`);
  if (cue) assert.match(game.element('missionCue').textContent, cue);
}

function advanceUntil(game, condition, seconds) {
  return game.run(`(() => {
    for (let i = 0; i < ${seconds} * 60 && !(${condition}); i++) {
      T += FIXED_STEP;
      step(FIXED_STEP);
    }
    hudLast = -Infinity;
    hud();
    return Boolean(${condition});
  })()`);
}

function holdStationAtBerth(game, reversed) {
  game.run(`Object.assign(S, {x:slip.x,y:slip.y,psi:slip.h+${reversed ? 'Math.PI' : '0'},u:0,v:0,r:0});
    resetNavigation();hudLast=-Infinity;hud();`);
}

test('the full mission services every yacht and finishes only after the island anchorage', async t => {
  const gow = await localGowModel();
  const bertha = await withLocalModelEnvironment(loadLuminanceModel);
  const game = createGameHarness({
    width:390, height:760, coarse:true, reducedMotion:true,
    loadGowModel: async () => gow, loadLuminanceModel: async () => bertha
  });
  t.after(() => game.close());

  for (const [yachtIndex, yacht] of fleet.entries()) {
    game.select('shipSel', yacht);
    await new Promise(resolve => setImmediate(resolve));
    game.click('missionMode');
    game.click('go');
    game.run('hudLast=-Infinity;hud()');
    const start = game.read(`({
      offshore:S.y>=MISSION_A[1]&&ownPoly(false).every(([x,y])=>reefD(x,y)<0),
      leg:stops[S.stage].role,followsReef:['reefin','offshore-rejoin'].includes(navCache.key),
      next:target(),stage:S.stage
    })`);
    assert.equal(start.offshore, true, yacht);
    assert.equal(start.stage, 0, yacht);
    assert.equal(start.leg, 'fuel', yacht);
    assert.ok(start.followsReef && start.next[1] < game.run('S.y'), yacht + ' starts with a southern reef cue');
    checkObjective(game, 0, /south reef pass/i);
    if (yacht === 'gow' || yacht === 'luminance') assert.equal(game.run('ownModelImported'), true, yacht);

    // Replay each approach's settled pose. The real game still checks collision,
    // bollard reach, time made fast, service duration and anchor scope.
    game.run('tideV=0;selectedWeather.wk=selectedWeather.sh=env.wk=env.sh=0;setWaves();');
    for (let stage = 0; stage < 3; stage++) {
      const reversed = stage === 1 && yachtIndex % 2 === 0;
      holdStationAtBerth(game, reversed);
      assert.equal(game.run('stops[S.stage].role'), phases[stage], yacht);
      assert.ok(game.run('obstacles.every(o=>!sat(ownPoly(false),o.p))'), yacht + ' fits at ' + phases[stage]);
      game.click('linesT');
      for (const button of game.document.querySelectorAll('#shipBox [data-i]')) button.click();
      assert.ok(advanceUntil(game, 'S.svc != null', 8), yacht + ' can start ' + phases[stage] + ' service');
      assert.ok(game.run("lines.filter(line=>line.state==='fast').length") >= 2, yacht + ' makes fast');
      checkObjective(game, stage);
      assert.equal(game.element('missionCue').textContent, services[stage]);
      assert.equal(game.element('missionProgress').hidden, false);
      assert.match(game.element('missionProgress').textContent, /^\d+%$/);
      assert.ok(advanceUntil(game, 'S.svc >= 1', 2), yacht + ' makes service progress');
      assert.ok(parseInt(game.element('missionProgress').textContent) > 0, yacht + ' displays the service progress');
      if (stage === 1) {
        // The skipper can trim an individual line while the repairs run.
        const firstFast = game.run("lines.find(line=>line.state==='fast').i");
        game.click(`#shipBox [data-i="${firstFast}"]`);
        assert.equal(game.run('sel'), firstFast);
      }
      assert.equal(game.run('S.stage'), stage, yacht + ' stays on the current stop while service is in progress');
      assert.ok(advanceUntil(game, `S.stage === ${stage + 1}`, 16), yacht + ' completes ' + phases[stage]);
      assert.equal(game.run('stops[S.stage].role'), phases[stage + 1], yacht);
      assert.ok(game.run("lines.some(line=>line.state==='fast')"), yacht + ' keeps lines ashore after service');
      const cue = stage === 0 ? /release lines.*fuel dock/i : stage === 1
        ? /release lines.*straight out/i : /release lines.*head straight out/i;
      checkObjective(game, stage + 1, cue);
      assert.equal(game.element('missionProgress').hidden, true);
      assert.ok(game.run('Math.hypot(target()[0]-S.x,target()[1]-S.y)>10'), yacht + ' gets an immediate next waypoint');
      if (stage === 1) {
        assert.equal(game.run('sel'), -1, yacht + ' can release all lines together after repairs');
        assert.match(game.element('missionCue').textContent, reversed ? /back straight out/i : /go straight out ahead/i);
      }
      game.click('lgBtn');
      assert.ok(game.run("lines.every(line=>line.state==='stowed')"), yacht + ' releases the berth before continuing');
      game.click('linesT');
    }

    assert.equal(game.run('S.done'), false, yacht + ' still has to anchor after collecting the owner');
    game.run(`const [forward, port] = hawseFor(-1);
      Object.assign(S,{x:slip.x-port,y:slip.y+forward,psi:-Math.PI/2,u:0,v:0,r:0});
      resetNavigation();hud();`);
    game.click('anchorsT');
    game.click('anchDrop');
    assert.ok(advanceUntil(game, 'S.anchors.length === 1', 15), yacht + ' drops inside the marked circle');
    assert.equal(game.run('anchorageStatus().inside'), true, yacht);
    assert.equal(game.run('S.done'), false, yacht + ' has to pay out and lock the chain');
    const required = game.run('Math.ceil(anchorageStatus().target - anchorageStatus().current)');
    for (let metres = 0; metres < required; metres++) game.click('chOut');
    // Model the skipper taking the way off before committing to the anchor.
    game.run('S.u=S.v=S.r=0');
    game.click('anchLock');
    assert.ok(game.run('anchorageStatus().held && anchorageStatus().current >= anchorageStatus().target'), yacht);
    const finished = advanceUntil(game, "banner === 'mission'", 30);
    assert.ok(finished, yacht + ' finishes on a settled anchor: '+JSON.stringify(game.read(
      '({anchor:anchorageStatus(),speed:Math.hypot(S.u,S.v),turn:S.r,service:S.svc,done:S.done,banner,damage:S.damage})'
    )));
    assert.equal(game.run('S.done'), true, yacht);
    assert.equal(game.element('result').hidden, false, yacht);
    game.click('menuBtn');
  }
  assert.deepEqual(game.errors, []);
});
