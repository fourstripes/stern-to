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
  h.run("tideV=0;S.x=0;S.y=0;S.psi=0;S.u=S.r=0;S.v=.8;S.thrSet=.35;S.sternThr=-.24;setRud(12);");
  h.key('keydown', 'w', { target:'gl' });
  h.key('keydown', 'ArrowUp', { target:port });
  h.pointer('#lvP .knob', 'pointerdown', { pointerId:1, clientY:200 });
  h.pointer(starboardBump, 'pointerdown', { pointerId:2 });
  h.run("S.rpm=[.4,.4];S.gear=[1,1];S.clutch=[.16,.27];S.shiftTarget=[1,1];obstacles=[{kind:'quay',p:[[-120,7],[120,7],[120,20],[-120,20]],cx:0,cy:13.5,r:121}];collide()");
  assert.ok(h.read('S.damage') > 0);
  assert.deepEqual(h.read('[...S.lever,...S.rpm,...S.gear,...S.clutch,...S.shiftTarget]'), Array(10).fill(0));
  h.run('hudFast()');
  for(const engine of ['lvP','lvS']){
    assert.equal(h.element('#'+engine+' .knob-value').textContent,'0%');
    assert.equal(h.element('#'+engine+' .rpm').style.height,'0px');
  }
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
  h.run(`tideV=0;Object.assign(S,{x:0,y:0,psi:0,u:0,v:0,r:0,fend:2,fendN:[0,4],lever:[.2,-.2],rpm:[.4,-.2],gear:[1,-1]});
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
    letGo();S.x=slip.x;S.y=slip.y;S.psi=stops[1].yardExit.heading+Math.PI;mooredStart();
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
  h.run('hudLast=-Infinity;hud()');
  assert.match(h.element('missionCue').textContent, /back straight out/i);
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
  h.run('S.psi=stops[1].yardExit.heading;hudLast=-Infinity;hud()');
  assert.match(h.element('missionCue').textContent, /go straight out ahead/i);
  h.run(`const exit=stops[1].yardExit;
    S.x=exit.x+Math.cos(exit.heading)*(LEN+30);
    S.y=exit.y+Math.sin(exit.heading)*(LEN+30);`);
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

test('synced AHD and AST digits and bars follow shaft speed through dwell, reversal and rundown', t => {
  const h = play(t);
  h.click('syncBtn');
  const ahead = '#lvP [data-d="1"]', astern = '#lvS [data-d="-1"]';
  const check = () => {
    h.run('hudFast()');
    const shaft = h.read('S.rpm');
    for(const [i,engine] of ['lvP','lvS'].entries()){
      const lever = h.element(engine),track=lever.querySelector('.track');
      const grip = lever.querySelector('.knob'),bar=track.querySelector('.rpm');
      const percent = Math.round(Math.abs(shaft[i])*100);
      const height = (track.offsetHeight-grip.offsetHeight)*percent/200;
      const top = track.offsetHeight/2-(shaft[i]>0?height:0);
      assert.equal(grip.textContent,`${percent}%`);
      assert.ok(Math.abs(parseFloat(bar.style.height)-height)<1e-7);
      assert.ok(Math.abs(parseFloat(bar.style.top)-top)<1e-7);
    }
    return shaft;
  };
  h.pointer(ahead,'pointerdown');
  advanceHelm(h,5);
  assert.deepEqual(check(),[0,0]);
  assert.equal(h.element('#lvP .track').getAttribute('aria-valuetext'),'Idle ahead');
  advanceHelm(h,42);
  assert.ok(check().every(value=>value>.35));

  h.pointer(ahead,'pointerup');
  h.pointer(astern,'pointerdown');
  advanceHelm(h,5);
  assert.ok(check().every(value=>value>0),'The bar still reads ahead during the initial rundown');
  advanceHelm(h,70);
  assert.ok(check().every(value=>value<-.4));
  h.pointer(astern,'pointerup');
  advanceHelm(h,5);
  assert.ok(check().every(value=>value<0),'Shaft speed remains visible after the lever centres');
  assert.equal(h.element('#lvS .track').getAttribute('aria-valuenow'),'0');
  advanceHelm(h,60);
  assert.deepEqual(check(),[0,0]);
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

test('machinery shutdown neutralises the shafts and restart requires a fresh engine order', t => {
  const h = play(t);
  h.click('gearT');
  const portBump = '#lvP .bmp[data-d="1"]';
  h.key('keydown', 'w', { target:'gl' });
  h.pointer(portBump, 'pointerdown', { pointerId:2 });
  h.run('S.rpm=[.3,-.2];S.gear=[1,-1];S.u=.6;S.thrSet=.35;applyHeldInputs();');
  h.click('enginesT');

  assert.equal(h.element('enginesState').textContent, 'Off');
  assert.equal(h.element(portBump).disabled, true);
  assert.equal(h.element(portBump).hasPointerCapture(2), false);
  assert.deepEqual(h.read('[...S.lever,...S.rpm,...S.gear,S.u,S.thr]'), [0,0,0,0,0,0,.6,.35]);
  h.key('keydown', 'ArrowUp', { target:'gl' });
  h.key('keydown', 'End', { target:'#lvP .track' });
  h.pointer('#lvP .knob', 'pointerdown', { pointerId:3, clientY:200 });
  advanceHelm(h, 8);
  assert.deepEqual(h.read('[...S.lever,...S.rpm]'), [0,0,0,0]);
  assert.ok(h.read('S.u') > 0, 'the yacht coasts with its main engines off');
  assert.ok(h.read('S.thrAct') > 0, 'the bow thruster remains available');

  h.click('enginesT');
  h.key('keydown', 'w', { target:'gl', repeat:true });
  h.key('keydown', 'ArrowUp', { target:'gl', repeat:true });
  advanceHelm(h, 8);
  assert.deepEqual(h.read('S.lever'), [0,0]);
  h.key('keyup', 'w', { target:'gl' });
  h.key('keydown', 'w', { target:'gl' });
  advanceHelm(h, 120);
  assert.ok(h.read('S.rpm[0]') > 0);
  assert.equal(h.element('enginesState').textContent, 'On');
  assert.deepEqual(h.errors, []);
});

test('stabilisers extend and retract on both sides of every yacht', t => {
  const h = play(t);
  for (const id of ['super','ls','standard102','gow','luminance']) {
    h.run(`setShip(${JSON.stringify(id)});start();`);
    h.click('gearT');
    assert.equal(h.element('stabilisersState').textContent, 'Retracted', id);
    h.click('stabilisersT');
    assert.equal(h.element('stabilisersState').textContent, 'Deploying', id);
    advanceHelm(h, 130);
    h.run('sync3D(0);updateMooringUI()');
    assert.equal(h.element('stabilisersState').textContent, 'Deployed', id);
    assert.equal(h.run(`stabiliserFins.every((fin,i)=>{
      fin.geometry.computeBoundingBox();
      const outboardReach=fin.geometry.boundingBox.max.z*fin.scale.z;
      const side=i===0?-1:1;
      return fin.visible&&side*fin.position.z>0&&side*outboardReach>BEAM*.16;
    })`), true, id);
    h.click('stabilisersT');
    assert.equal(h.element('stabilisersState').textContent, 'Retracting', id);
    advanceHelm(h, 130);
    h.run('sync3D(0);updateMooringUI()');
    assert.equal(h.element('stabilisersState').textContent, 'Retracted', id);
    assert.deepEqual(h.read('stabiliserFins.map(fin=>fin.visible)'), [false,false], id);
  }
  assert.deepEqual(h.errors, []);
});
