import assert from 'node:assert/strict';
import test from 'node:test';
import { createGameHarness } from './helpers/game-harness.mjs';

function anchorage(t, options) {
  const game = createGameHarness(options);
  t.after(() => game.close());
  game.click('missionMode');
  game.click('go');
  game.run(`setStop(3);tideV=env.wk=env.sh=0;S.nightOn=true;S.night=1;nightEnv0=null;`);
  placeHawse(game);
  game.click('anchorsT');
  return game;
}

function placeHawse(game, side = -1, miss = false) {
  game.run(`(() => {
    const [forward, offset] = hawseFor(${side});
    const heading = ${miss} ? Math.PI : 0;
    const x = slip.x - (${miss} ? slip.len / 2 + 14 : 0);
    const c = Math.cos(heading), s = Math.sin(heading);
    const centreX = x - forward*c + offset*s, centreY = slip.y - forward*s - offset*c;
    Object.assign(S,{x:centreX,y:centreY,psi:heading,u:0,v:0,r:0});
    resetFrameClock();updateMooringUI();
  })()`);
}

function stepUntil(game, condition, seconds = 20) {
  return game.read(`(() => {
    for(let i=0;i<${seconds}*60&&!(${condition});i++){T+=FIXED_STEP;step(FIXED_STEP);}
    updateMooringUI();
    return Boolean(${condition});
  })()`);
}

test('dropping an anchor inside the circle completes on touchdown without locking or paying out more', t => {
  const game = anchorage(t);
  const goal = game.element('anchorGoal');
  const hint = game.element('anchorHint');
  assert.equal(goal.hidden, false);
  assert.equal(goal.parentElement, game.element('anchorBody'));
  assert.match(hint.textContent, /drop inside the (?:circle|ring)/i);

  game.click('anchDrop');
  assert.ok(stepUntil(game,'S.anchors.length===1'));
  assert.equal(hint.textContent, 'Anchor falling');
  assert.equal(game.run('S.done'), false);
  assert.ok(stepUntil(game,'S.anchors[0]?.landed'));
  assert.equal(game.run('anchorageStatus().complete'), true);
  assert.ok(game.run('S.anchors[0].paying&&S.anchors[0].L0<anchorGear.scope'), 'automatic descent uses less than the normal working scope');
  assert.equal(game.run('S.svc'), null, 'anchoring does not run a service timer');
  assert.equal(goal.hidden, true);
});

test('a drop outside still misses if the anchor moves inside, and raising it allows another drop', t => {
  const game = anchorage(t, { reducedMotion: true });
  placeHawse(game, -1, true);
  game.click('anchDrop');
  assert.ok(stepUntil(game,'S.anchors[0]?.landed'));
  assert.equal(game.run('S.done'), false);
  assert.match(game.element('anchorHint').textContent, /outside (?:the )?(?:circle|ring).*raise/i);

  const original = game.read('[S.anchors[0].dropX,S.anchors[0].dropY]');
  placeHawse(game);
  game.run('Object.assign(S.anchors[0],{x:slip.x,y:slip.y,drag:true})');
  assert.equal(game.run('anchorageStatus().inside'), false, 'a moved anchor keeps its original drop site');
  assert.deepEqual(game.read('[S.anchors[0].dropX,S.anchors[0].dropY]'), original);
  assert.equal(stepUntil(game,'S.done',4), false);

  game.click('anchWeigh');
  assert.ok(stepUntil(game,'S.anchors.length===0'));
  assert.match(game.element('anchorHint').textContent, /drop inside the (?:circle|ring)/i);
  game.click('anchDrop');
  assert.ok(stepUntil(game,'S.done'));
  assert.equal(game.run('anchorageStatus().complete'), true);
});

test('a landed anchor can complete the goal while the other side is selected', t => {
  const game = anchorage(t);
  placeHawse(game,1);
  game.click('[data-anchor="1"]');
  game.click('anchDrop');
  assert.ok(stepUntil(game,'S.anchors.length===1'));
  game.click('[data-anchor="0"]');
  assert.equal(game.run('S.anchSel'), 0);
  assert.equal(game.element('anchorChain').textContent, '—');
  assert.ok(stepUntil(game,'S.done'));
  assert.equal(game.run('S.anchors[0].side'), 1);
});

test('a successful drop pans and zooms, then permits continued play', t => {
  const game = anchorage(t);
  const view = game.read('({pitch,zoomMul,rotv,topDown,chase,x:camOff.x,y:camOff.y})');
  game.click('anchDrop');
  assert.ok(stepUntil(game,'S.done'));
  game.frame();
  assert.equal(game.run('canDrive()'), false);
  assert.equal(game.element('dock').inert, true);
  game.key('keydown','w');
  assert.equal(game.run('!!held.w'), false);
  game.advance(1600);
  assert.ok(game.run('zoomMul') < view.zoomMul, 'camera zooms out');
  assert.ok(game.run('rotv') > view.rotv, 'camera pans around the anchorage');
  assert.ok(game.run('camOff.x') > view.x, 'camera frames the boat and anchorage');
  game.advance(3100);
  assert.equal(game.run('banner'), 'mission');
  assert.equal(game.run('S.cineDone'), true);
  assert.equal(game.element('result').hidden, false);
  assert.equal(game.element('dock').inert, false);
  game.click('rKeep');
  assert.equal(game.run('S.cineT'), null);
  assert.deepEqual(game.read('({pitch,zoomMul,rotv,topDown,chase,x:camOff.x,y:camOff.y})'), view);
  assert.equal(game.run('canDrive()'), true);
  assert.equal(game.element('result').hidden, true);
  assert.deepEqual(game.errors.map(String), []);
});

test('reduced motion finishes a successful drop without an automatic camera move', t => {
  for (const mode of ['normal','top','chase']) {
    const game = anchorage(t,{reducedMotion:true});
    game.run(`topDown=${mode==='top'};chase=${mode==='chase'};pitchE=topDown?1.5:pitch;`);
    const view = game.read('[pitch,pitchE,zoomMul,rotv,topDown,chase,camOff.x,camOff.y]');
    game.click('anchDrop');
    assert.ok(stepUntil(game,"banner==='mission'"));
    assert.equal(game.element('result').hidden, false);
    assert.deepEqual(game.read('[pitch,pitchE,zoomMul,rotv,topDown,chase,camOff.x,camOff.y]'), view, mode);
  }
});
