import assert from 'node:assert/strict';
import test from 'node:test';
import { createGameHarness } from './helpers/game-harness.mjs';

function play(t) {
  const h = createGameHarness();
  t.after(() => h.close());
  h.click('go');
  return h;
}

function advanceHelm(h, frames) {
  h.run(`for(let i=0;i<${frames};i++){heldKeys(FIXED_STEP);T+=FIXED_STEP;step(FIXED_STEP);}`);
}

test('releasing and pressing an engine key between simulation ticks clears the neutral detent', t => {
  const h = play(t);
  h.run('S.lever[0]=.005');
  h.key('keydown', 's');
  h.run('heldKeys(FIXED_STEP)');
  assert.equal(h.read('S.lever[0]'), 0);
  h.run('heldKeys(FIXED_STEP)');
  assert.equal(h.read('S.lever[0]'), 0, 'holding the same key stops at neutral');

  h.key('keyup', 's');
  h.key('keydown', 's');
  h.run('heldKeys(FIXED_STEP)');
  assert.ok(h.read('S.lever[0]') < 0);
});

test('All stop clears engine and thruster orders, cancels a drag, and preserves rudder angle', t => {
  const h = play(t);
  const portGrip = '#lvP .knob';
  h.run("setShip('gow');start();");
  h.frame();
  const stern = h.element('sternThr');
  stern.value = '-24';
  stern.dispatchEvent(new h.window.Event('input', { bubbles: true }));
  h.key('keydown', 'a');
  h.run('setRud(12)');
  h.pointer(portGrip, 'pointerdown', { clientY: 200 });
  h.pointer('lvP', 'pointermove', { clientY: 170 });
  assert.ok(h.read('S.lever[0]') > 0);

  h.click('stop');
  assert.equal(h.element('lvP').hasPointerCapture(1), false);
  h.pointer('lvP', 'pointermove', { clientY: 150 });
  assert.deepEqual(h.read('[...S.lever,S.thr,S.sternThr,S.rud]'), [0, 0, 0, 0, 12]);
  h.key('keydown', 'a', { repeat: true });
  assert.equal(h.read('S.thr'), 0);
  h.key('keyup', 'a');
  h.key('keydown', 'a');
  assert.equal(h.read('S.thr'), -1);

  h.pointer(portGrip, 'pointerdown', { pointerId: 2, clientY: 200 });
  h.pointer('lvP', 'pointermove', { pointerId: 2, clientY: 170 });
  assert.ok(h.read('S.lever[0]') > 0);
});

test('a hard quay strike cuts both engines, releases their inputs and allows deliberate recovery', t => {
  const h = play(t);
  h.run("setShip('gow');start();");
  h.frame();
  const port = '#lvP .track';
  const starboardBump = '#lvS .bmp[data-d="1"]';
  h.run("S.x=0;S.y=0;S.psi=0;S.u=S.r=0;S.v=.8;S.thrSet=.35;S.sternThr=-.24;setRud(12);");
  h.key('keydown', 'w', { target:'gl' });
  h.key('keydown', 'ArrowUp', { target:port });
  h.pointer('#lvP .knob', 'pointerdown', { pointerId:1, clientY:200 });
  h.pointer(starboardBump, 'pointerdown', { pointerId:2 });
  h.run("S.rpm=[.4,.4];S.gear=[1,1];S.clutch=[.16,.27];S.shiftTarget=[1,1];obstacles=[{kind:'quay',p:[[-120,7],[120,7],[120,20],[-120,20]],cx:0,cy:13.5,r:121}];collide()");
  assert.ok(h.read('S.damage') > 0);
  assert.deepEqual(h.read('[...S.lever,...S.rpm,...S.gear,...S.clutch,...S.shiftTarget]'), Array(10).fill(0));
  assert.deepEqual(h.read('[S.thr,S.sternThr,S.rud]'), [.35,-.24,12]);
  assert.equal(h.element('lvP').hasPointerCapture(1), false);
  assert.equal(h.element(starboardBump).hasPointerCapture(2), false);
  assert.equal(h.element(starboardBump).classList.contains('on'), false);
  h.pointer('lvP', 'pointermove', { pointerId:1, clientY:150 });
  h.key('keydown', 'w', { target:'gl', repeat:true });
  h.key('keydown', 'ArrowUp', { target:port, repeat:true });
  h.run('heldKeys(FIXED_STEP)');
  assert.deepEqual(h.read('S.lever'), [0,0]);
  h.key('keyup', 'w', { target:'gl' });
  h.key('keyup', 'ArrowUp', { target:port });
  h.key('keydown', 'ArrowDown', { target:port });
  assert.equal(h.read('S.lever[0]'), -.05);
});

test('resting overlap and a gentle fender touch leave the engine orders live', t => {
  const h = play(t);
  h.run(`Object.assign(S,{x:0,y:0,psi:0,u:0,v:0,r:0,fend:2,fendN:[0,4],lever:[.2,-.2],rpm:[.4,-.2],gear:[1,-1]});
    obstacles=[{kind:'quay',p:[[-60,4],[60,4],[60,12],[-60,12]],cx:0,cy:8,r:61}];collide();`);
  assert.deepEqual(h.read('[...S.lever,...S.rpm,...S.gear]'), [.2,-.2,.4,-.2,1,-1]);
  h.run('S.y=0;S.v=.28;collide()');
  assert.equal(h.read('S.damage'), 0);
  assert.deepEqual(h.read('[...S.lever,...S.rpm,...S.gear]'), [.2,-.2,.4,-.2,1,-1]);
});

test('after dragging a lever astern the arrow keys steer again', t => {
  const h = play(t);
  const track = '#lvP .track';
  h.pointer('#lvP .knob', 'pointerdown', { clientY: 200 });
  h.pointer('lvP', 'pointermove', { clientY: 230 });
  h.pointer('lvP', 'pointerup', { clientY: 230 });
  const astern = h.read('S.lever[0]');
  assert.ok(astern < 0);
  h.key('keydown', 'ArrowRight');
  h.run('heldKeys(FIXED_STEP)');
  h.key('keyup', 'ArrowRight');
  assert.ok(h.read('S.rud') > 0, 'the helm receives Left and Right again');
  assert.equal(h.read('S.lever[0]'), astern);

  h.element(track).focus();
  h.key('keydown', 'ArrowLeft');
  assert.ok(h.read('S.lever[0]') < astern, 'the keyboard-focused slider retains its own controls');
});

test('after yard repairs a single Let go releases all lines unless one is newly selected', t => {
  const h = createGameHarness(); t.after(() => h.close());
  h.run(`
    setShip('ls');pick(3);missionStart=1;start();
    letGo();S.x=slip.x;S.y=slip.y;S.psi=slip.h;mooredStart();
  `);
  h.click('linesT');
  const releaseButton = h.element('lgBtn');
  h.key('keydown', '1');
  assert.equal(h.read('sel'), 0);
  assert.equal(releaseButton.getAttribute('aria-label'), 'Let go selected line');
  assert.equal(releaseButton.title, 'Let go selected line');
  const fast = h.read("lines.filter(line=>line.state==='fast').length");
  assert.ok(fast >= 2);

  h.run('S.svc=stops[1].dur-FIXED_STEP/2;T+=FIXED_STEP;step(FIXED_STEP);updateMooringUI()');
  assert.equal(h.read('S.stage'), 2);
  assert.equal(h.read('sel'), -1);
  assert.equal(h.read("lines.filter(line=>line.state==='fast').length"), fast, 'repairs do not cast off any lines');
  assert.equal(releaseButton.getAttribute('aria-label'), 'Let go all lines');
  assert.match(h.read('missionDepartureHint()'), /back straight out/);
  h.run('S.lever=[.02,.02];warnYardDeparture();S.lever=[0,0]');
  assert.match(h.read('S.yardWarning'), /Lines still ashore/);

  h.key('keydown', '1');
  h.key('keyup', '1');
  assert.equal(releaseButton.getAttribute('aria-label'), 'Let go selected line');
  h.key('keydown', '1');
  h.key('keyup', '1');
  assert.equal(releaseButton.getAttribute('aria-label'), 'Let go all lines');
  assert.equal(releaseButton.title, 'Let go all lines');
  assert.ok(releaseButton.querySelector('svg'));
  assert.equal(releaseButton.textContent.trim(), '');
  h.click('lgBtn');
  assert.equal(h.read("lines.some(line=>line.state!=='stowed')"), false);
  h.run('S.psi=0');
  assert.match(h.read('missionDepartureHint()'), /go straight out ahead/);
  h.run('S.x=260*GEO');
  assert.equal(h.read('yardDeparture()'), null);
});

test('a held bump keeps its dead-slow setting while both engines are synced', t => {
  const h = play(t);
  const bump = '#lvP [data-d="1"]';
  h.click('syncBtn');
  h.pointer(bump, 'pointerdown');
  h.key('keydown', 'w');
  h.run('heldKeys(FIXED_STEP)');
  h.key('keydown', 'End', { target: '#lvS .track' });
  assert.deepEqual(h.read('S.lever'), [.02, .02]);

  h.pointer(bump, 'pointerup');
  assert.deepEqual(h.read('S.lever'), [0, 0]);
  h.run('heldKeys(FIXED_STEP)');
  assert.ok(h.read('S.lever[0]') > 0);
  assert.equal(h.read('S.lever[0]'), h.read('S.lever[1]'));
});

test('a keyboard nudge inside the neutral detent leaves the shaft and display at stop', t => {
  const h = play(t);
  h.key('keydown', 'w');
  advanceHelm(h, 2);
  h.key('keyup', 'w');
  advanceHelm(h, 30);
  assert.ok(h.read('S.lever[0]') > 0, 'The keyboard position is still inside the detent');
  assert.deepEqual(h.read('[S.gear[0], S.rpm[0]]'), [0, 0]);
  h.run('hudFast()');
  assert.equal(h.element('#lvP .knob-value').textContent, '0%');
});

test('a docking bump spools promptly and alternating bumps pass through neutral', t => {
  const h = play(t);
  const ahead = '#lvP [data-d="1"]', astern = '#lvP [data-d="-1"]';
  const idleAhead = h.read('physics.idleAheadShaft');
  h.pointer(ahead, 'pointerdown');
  advanceHelm(h, 5);
  assert.deepEqual(h.read('[S.gear[0], S.rpm[0]]'), [0, 0], 'Gear engagement waits briefly');
  advanceHelm(h, 13);
  assert.ok(h.read('S.rpm[0]') > .19 && h.read('S.rpm[0]') < idleAhead, 'The shaft spins up without a step to full nudge');
  advanceHelm(h, 30);
  assert.deepEqual(h.read('S.rpm'), [idleAhead, 0]);

  h.pointer(ahead, 'pointerup');
  h.pointer(astern, 'pointerdown');
  advanceHelm(h, 16);
  assert.ok(h.read('S.rpm[0]') > 0, 'Ahead shaft speed runs down first');
  advanceHelm(h, 12);
  assert.deepEqual(h.read('[S.gear[0], S.rpm[0]]'), [0, 0], 'The shaft stops in neutral before reversing');
  advanceHelm(h, 12);
  assert.ok(h.read('S.rpm[0]') < -.1, 'Astern begins to bite within two thirds of a second');
  advanceHelm(h, 30);
  h.pointer(astern, 'pointerup');
  advanceHelm(h, 34);
  assert.deepEqual(h.read('[S.gear[0], S.rpm[0]]'), [0, 0]);

  h.pointer(astern, 'pointerdown');
  advanceHelm(h, 5);
  assert.deepEqual(h.read('[S.gear[0], S.rpm[0]]'), [0, 0], 'A fresh bump waits after the gearbox is neutral');
  advanceHelm(h, 13);
  assert.ok(h.read('S.rpm[0]') < -.19, 'The repeated bump reaches idle promptly');
});

for (const ship of ['super', 'ls', 'gow']) {
  test(`${ship}: a short twin AHD nudge coasts in neutral and the first latched order holds idle`, t => {
    const h = play(t);
    h.run(`setShip('${ship}');start();obstacles=[];worldEdge=false;waterSettings.ocean=null;env.wk=env.sh=0;S.x=S.y=S.psi=0;`);
    h.click('syncBtn');
    const ahead = '#lvP [data-d="1"]';
    h.pointer(ahead, 'pointerdown');
    advanceHelm(h, 60);
    const idleAhead = h.read('physics.idleAheadShaft'), speed = h.read('S.u*KN');
    assert.deepEqual(h.read('S.rpm'), [idleAhead, idleAhead]);
    assert.ok(speed > .04 && speed < .16, `One second from rest makes ${speed} kn`);
    h.pointer(ahead, 'pointerup');
    advanceHelm(h, 60);
    assert.deepEqual(h.read('[...S.lever,...S.gear,...S.rpm]'), [0, 0, 0, 0, 0, 0]);
    assert.ok(h.read('S.u') > 0, 'The yacht keeps its headway in neutral');
    h.run('setLever(0,.02)');
    advanceHelm(h, 120);
    assert.deepEqual(h.read('S.rpm'), [idleAhead, idleAhead]);
    h.run('hudFast()');
    assert.equal(h.element('#lvP .track').getAttribute('aria-valuetext'), 'Idle ahead');
    assert.equal(h.read('shaftOrder(1)'), 1);
  });
}

test('changing the bump direction before engagement resets the neutral dwell', t => {
  const h = play(t);
  const ahead = '#lvP [data-d="1"]', astern = '#lvP [data-d="-1"]';
  h.pointer(ahead, 'pointerdown');
  advanceHelm(h, 7);
  h.pointer(ahead, 'pointerup');
  h.pointer(astern, 'pointerdown');
  advanceHelm(h, 7);
  assert.deepEqual(h.read('[S.gear[0], S.rpm[0]]'), [0, 0]);
  advanceHelm(h, 3);
  assert.ok(h.read('S.rpm[0]') < 0);
});

test('the focused rudder keeps native range keys and permits gameplay shortcuts', t => {
  const h = play(t);
  h.element('rud').focus();
  assert.equal(h.key('keydown', 'ArrowUp').defaultPrevented, false);
  assert.equal(h.read('!!held.ArrowUp'), false);
  h.run('setRud(12)');
  h.key('keydown', 'c');
  assert.equal(h.read('S.rud'), 0);
  h.key('keydown', 'p');
  assert.equal(h.read('hold'), true);
  h.key('keydown', 'Escape');
  assert.equal(h.element('menu').hidden, false);
});

test('a second touch on the rudder cannot take over the active drag', t => {
  const h = play(t);
  const rudder = h.element('rud').parentElement;
  const grip = rudder.querySelector('.helm-grip');
  h.pointer(grip, 'pointerdown', { clientX: 640 });
  h.pointer(rudder, 'pointermove', { clientX: 540 });
  const initial = h.read('S.rud');
  assert.ok(initial < 0);
  h.pointer(grip, 'pointerdown', { pointerId: 2, clientX: 740 });
  h.pointer(rudder, 'pointermove', { pointerId: 2, clientX: 760 });
  assert.equal(h.read('S.rud'), initial);
  h.pointer(rudder, 'pointercancel', { clientX: 540 });
  h.pointer(grip, 'pointerdown', { pointerId: 3, clientX: 540 });
  h.pointer(rudder, 'pointermove', { pointerId: 3, clientX: 740 });
  assert.ok(h.read('S.rud') > 0);
});

test('wheel zoom follows vertical distance and ignores horizontal scrolling', t => {
  const h = play(t);
  const wheel = options => {
    const event = new h.window.WheelEvent('wheel', { bubbles: true, cancelable: true, ...options });
    h.element('gl').dispatchEvent(event);
    return event;
  };
  assert.equal(wheel({ deltaX: 120 }).defaultPrevented, false);
  assert.equal(h.read('zoomMul'), 1);

  assert.equal(wheel({ deltaY: -100 }).defaultPrevented, true);
  const zoom = h.read('zoomMul');
  assert.ok(Math.abs(zoom - 1.1) < 1e-12);
  h.run('zoomMul=1');
  for (let i = 0; i < 10; i++) wheel({ deltaY: -10 });
  assert.ok(Math.abs(h.read('zoomMul') - zoom) < 1e-12);
});

test('a third touch leaves pinch intact and the remaining pointer resumes its pan', t => {
  const h = play(t);
  const touch = (type, pointerId, clientX, options = {}) =>
    h.pointer('gl', type, { pointerId, clientX, clientY: 200, ...options });
  touch('pointerdown', 1, 100, { shiftKey: true });
  touch('pointerdown', 2, 200);
  touch('pointerdown', 3, 400);
  touch('pointermove', 3, 500);
  assert.deepEqual(h.read('[zoomMul,rotv]'), [1, 0]);
  touch('pointermove', 2, 250);
  assert.equal(h.read('zoomMul'), 1.5);
  touch('pointerup', 3, 500);
  touch('pointerup', 2, 250);
  touch('pointermove', 1, 140);
  assert.ok(h.read('camOff.x') < 0);
  assert.equal(h.read('rotv'), 0);
});

test('dragging the paused camera draws a new view without advancing the yacht', t => {
  const h = play(t);
  h.click('pauseBtn');
  h.frame(800);
  assert.equal(h.pendingFrames, 0);
  const before = h.read('[T, yawE]');
  h.pointer('gl', 'pointerdown', {clientX: 120, clientY: 200});
  h.pointer('gl', 'pointermove', {clientX: 160, clientY: 200});
  assert.equal(h.pendingFrames, 1);
  h.frame();
  const after = h.read('[T, yawE]');
  assert.equal(after[0], before[0]);
  assert.notEqual(after[1], before[1]);
});
