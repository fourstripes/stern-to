import assert from 'node:assert/strict';
import test from 'node:test';
import { createGameHarness } from './helpers/game-harness.mjs';

const nudge = (engine, direction) => `#lv${engine} .bmp[data-d="${direction}"]`;

function replay(t, ship) {
  const h = createGameHarness();
  t.after(() => h.close());
  h.run(`setShip(${JSON.stringify(ship)})`);
  h.click('go');

  return (...orders) => {
    h.run("reset(); state='play'; obstacles=[]; worldEdge=false; waterSettings.ocean=null; env.wk=env.sh=0; S.x=S.y=S.psi=0;");
    orders.forEach(([engine, direction], i) => h.pointer(nudge(engine, direction), 'pointerdown', {pointerId: i + 1}));
    h.run('for (let i=0; i<240; i++) { T+=FIXED_STEP; step(FIXED_STEP); parts.length=0; }');
    const result = h.read('({advance:S.x, stern:S.y-.46*LEN*Math.sin(S.psi), turn:S.psi})');
    orders.forEach(([engine, direction], i) => h.pointer(nudge(engine, direction), 'pointerup', {pointerId: i + 1}));
    assert.deepEqual(h.errors, []);
    return result;
  };
}

for (const [ship, minSternTravel, minTurn] of [['super', .11, .003], ['ls', .065, .003]]) {
  test(`${ship}: a held astern nudge walks the stern in opposite directions on each screw`, t => {
    const run = replay(t, ship);
    const port = run(['P', -1]), starboard = run(['S', -1]);
    assert.ok(port.advance < 0 && starboard.advance < 0);
    assert.ok(port.stern > minSternTravel, `port screw carried the stern ${port.stern} m to starboard`);
    assert.ok(starboard.stern < -minSternTravel, `starboard screw carried the stern ${starboard.stern} m to port`);
    assert.ok(Math.abs(port.stern + starboard.stern) < 1e-4);
  });

  test(`${ship}: opposite nudges turn the yacht with little fore-and-aft travel`, t => {
    const run = replay(t, ship);
    const split = run(['P', 1], ['S', -1]);
    assert.ok(Math.abs(split.advance) < .02, `a paired nudge advanced ${split.advance} m in four seconds`);
    assert.ok(split.stern < -minSternTravel);
    assert.ok(split.turn > minTurn, `a paired nudge turned the yacht ${split.turn} rad`);
  });
}

test("Gow-zilla's clutch nudges produce small, mirrored stern movement", t => {
  const run = replay(t, 'gow');
  const port = run(['P', -1]), starboard = run(['S', -1]);
  assert.ok(port.advance < -.1 && starboard.advance < -.1);
  assert.ok(Math.abs(port.stern) < .02 && Math.abs(starboard.stern) < .02);
  assert.ok(Math.abs(port.stern + starboard.stern) < 1e-4);

  const split = run(['P', 1], ['S', -1]);
  assert.ok(Math.abs(split.advance) < .02 && Math.abs(split.stern) < .04);
  assert.ok(split.turn > 0, 'The closely spaced screws still generate a turning couple');
});

test('larger yachts take longer to build docking thrust and stop from clutch speed', t => {
  const h = createGameHarness();
  t.after(() => h.close());
  const results = [];
  for (const ship of ['super', 'ls', 'gow']) {
    h.run(`setShip(${JSON.stringify(ship)})`);
    h.click('go');
    h.run('obstacles=[];worldEdge=false;waterSettings.ocean=null;env.wk=env.sh=0;S.x=S.y=S.psi=0;');
    h.pointer(nudge('P', 1), 'pointerdown');
    h.run('S.thrSet=1;applyHeldInputs();');
    const pickup = h.read(`(() => {
      const tick=()=>{T+=FIXED_STEP;step(FIXED_STEP);parts.length=0;};
      let shaft=0,tunnel=0;
      for(let i=1;i<=120;i++){
        tick();
        if(!shaft&&S.rpm[0]>=physics.idleAheadShaft*.5)shaft=i;
        if(!tunnel&&S.thrAct>=.9)tunnel=i;
      }
      return {shaft,tunnel};
    })()`);
    assert.ok(pickup.shaft > 0 && pickup.tunnel > 0);
    h.pointer(nudge('P', 1), 'pointerup');
    h.run(`Object.assign(S,{x:0,y:0,psi:0,u:6/KN,v:0,r:0,rpm:[physics.idleAheadShaft,physics.idleAheadShaft],gear:[1,1],thrSet:0,thr:0,thrAct:0});`);
    h.pointer(nudge('P', -1), 'pointerdown');
    h.pointer(nudge('S', -1), 'pointerdown', {pointerId: 2});
    const stop = h.read(`(() => {
      let seconds=0;
      while(S.u>0&&seconds<70){T+=FIXED_STEP;step(FIXED_STEP);parts.length=0;seconds+=FIXED_STEP;}
      return {seconds,distance:S.x,speed:S.u};
    })()`);
    assert.ok(stop.speed <= 0, `${ship} stops on matched astern nudges`);
    results.push({...pickup,...stop});
    h.pointer(nudge('P', -1), 'pointerup');
    h.pointer(nudge('S', -1), 'pointerup', {pointerId: 2});
  }
  for (const key of ['shaft','tunnel','seconds','distance']) {
    const [small,medium,large] = results.map(result => result[key]);
    assert.ok(small < medium && medium < large, `${key}: ${small}, ${medium}, ${large}`);
  }
  assert.deepEqual(h.errors, []);
});

test('berthing checks the swing of the ends as well as the speed of the centre', t => {
  const h = createGameHarness();
  t.after(() => h.close());
  function stillMooring(ship, yawRate) {
    return h.run(`(() => {
      setShip(${JSON.stringify(ship)});pick(0);state='play';obstacles=[];env.wk=env.sh=tideV=0;
      Object.assign(S,{x:slip.x,y:slip.y,psi:slip.h,r:${yawRate}*D2R,hold:1});
      for(const line of lines.slice(0,2)){
        line.state='fast';line.L0=20;
        line.bol={x:S.x+line.a*Math.cos(S.psi)-line.b*Math.sin(S.psi),y:S.y+line.a*Math.sin(S.psi)+line.b*Math.cos(S.psi)};
      }
      step(FIXED_STEP);
      return S.inPos&&S.hold>1;
    })()`);
  }
  assert.equal(stillMooring('super', .45), true);
  assert.equal(stillMooring('ls', .45), false);
  assert.equal(stillMooring('ls', .35), true);
  assert.equal(stillMooring('gow', .35), false);
  assert.equal(stillMooring('gow', .2), true);
});
