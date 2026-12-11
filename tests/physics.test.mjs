import assert from 'node:assert/strict';
import test from 'node:test';
import { SHIPS as ships } from '../src/levels.js';
import { createVesselPhysics, vesselForces, bodyAcceleration, resolveContact } from '../src/physics.js';
import { createGameHarness } from './helpers/game-harness.mjs';

const energy = (model, v) => .5 * (model.mx * v.u ** 2 + model.my * v.v ** 2 + model.iz * v.r ** 2);
const neutral = { rpm: [0, 0], thrAct: 0, rud: 0 };

for (const [id, ship] of Object.entries(ships)) {
  const model = createVesselPhysics(ship);

  test(`${id}: twin idle ahead balances hull drag at six knots`, () => {
    const rpm = [model.idleAheadShaft, model.idleAheadShaft];
    const forceAt = knots => vesselForces(model, { ...neutral, u: knots / 1.94384, v: 0, r: 0, rpm }).X;
    assert.ok(Math.abs(forceAt(6)) < 1e-8);
    assert.ok(forceAt(5.9) > 0 && forceAt(6.1) < 0);
  });

  test(`${id}: full astern reaches equilibrium well below cruise without limiting crash-stop thrust`, () => {
    const forceAt = knots => vesselForces(model, { ...neutral, u: knots / 1.94384, v: 0, r: 0, rpm: [-1, -1] }).X;
    assert.ok(ship.asternKnots <= .6 * ship.kn);
    assert.ok(Math.abs(forceAt(-ship.asternKnots)) < 1e-8);
    assert.ok(forceAt(-ship.asternKnots + .1) < 0 && forceAt(-ship.asternKnots - .1) > 0);
    assert.equal(forceAt(0), -2 * ship.tS);
    assert.ok(forceAt(5) < forceAt(0), 'Headway helps the screws arrest forward motion');
  });

  test(`${id}: complete Coriolis coupling has zero kinetic power`, () => {
    for (const u of [-8, -.3, 0, 12]) for (const v of [-2, .4]) for (const r of [-.3, .17]) {
      const a = bodyAcceleration(model, { u, v, r }, { X: 0, Y: 0, N: 0 });
      const power = model.mx * u * a.u + model.my * v * a.v + model.iz * r * a.r;
      assert.ok(Math.abs(power) < 1e-7, `Coriolis power ${power} W at ${[u, v, r]}`);
    }
  });

  test(`${id}: hull and an unpowered rudder cannot create kinetic energy`, () => {
    for (const u of [-8, -1, 0, 14]) for (const v of [-2, .4]) for (const r of [-.2, .15]) for (const rud of [-35, 0, 35]) {
      const f = vesselForces(model, { ...neutral, u, v, r, rud });
      assert.ok(f.X * u + f.Y * v + f.N * r <= 1e-8, `Passive power at ${[u, v, r, rud]}`);
    }
  });

  test(`${id}: port, starboard, ahead and astern controls have consistent signs`, () => {
    const rest = { ...neutral, u: 0, v: 0, r: 0 };
    const ahead = vesselForces(model, { ...rest, rpm: [1, 1] });
    const astern = vesselForces(model, { ...rest, rpm: [-1, -1] });
    const split = vesselForces(model, { ...rest, rpm: [1, -1] });
    const thruster = vesselForces(model, { ...rest, thrAct: 1 });
    const rudder = vesselForces(model, { ...rest, u: 3, rud: 35 });
    const reverseRudder = vesselForces(model, { ...rest, u: -3, rud: 35 });
    assert.ok(ahead.X > 0 && Math.abs(ahead.N) < 1e-10);
    assert.ok(astern.X < 0 && Math.abs(astern.X) < ahead.X);
    assert.ok(split.N > 0 && thruster.Y > 0 && thruster.N > 0);
    assert.ok(rudder.Y < 0 && rudder.N > 0);
    assert.ok(reverseRudder.Y > 0 && reverseRudder.N < 0);
    const faded = vesselForces(model, { ...rest, u: 4, thrAct: 1 });
    const noThruster = vesselForces(model, { ...rest, u: 4 });
    assert.deepEqual(faded, noThruster);
  });

  test(`${id}: each ahead propeller feeds its own rudder and astern walk follows gear`, () => {
    const rest = { ...neutral, u: 0, v: 0, r: 0 };
    const helmMoment = rpm => vesselForces(model, { ...rest, rpm, rud: 35 }).N
      - vesselForces(model, { ...rest, rpm }).N;
    assert.ok(helmMoment([0, 1]) > helmMoment([1, 0]), 'Rudder drag adds yaw on the starboard screw');
    const sailing = { ...rest, u: 8 };
    const coasting = vesselForces(model, sailing);
    const windmilling = vesselForces(model, { ...sailing, rpm: [.15, 0] });
    assert.ok(windmilling.X < coasting.X, 'Slow ahead propeller drags at cruising speed');
    assert.equal(windmilling.Y, coasting.Y, 'Ahead gear cannot produce reverse prop walk');
    const outward = id === 'gow' ? -1 : 1;
    assert.ok(outward * vesselForces(model, { ...rest, rpm: [-1, 0] }).Y > 0);
    assert.ok(outward * vesselForces(model, { ...rest, rpm: [0, -1] }).Y < 0);
  });

  test(`${id}: a reverse nudge walks the stern more at docking speed and returns to baseline underway`, () => {
    const nudge = -.37;
    const rest = { ...neutral, u: 0, v: 0, r: 0 };
    const port = vesselForces(model, { ...rest, rpm: [nudge, 0] });
    const starboard = vesselForces(model, { ...rest, rpm: [0, nudge] });
    const paired = vesselForces(model, { ...rest, rpm: [nudge, nudge] });
    const walkFactor = id === 'gow' ? -.10 : 1;
    assert.equal(port.X, -ship.tS * nudge * nudge);
    assert.ok(port.Y / walkFactor > -.1 * port.X && port.N < 0);
    assert.deepEqual(starboard, { X: port.X, Y: -port.Y, N: -port.N });
    assert.deepEqual(paired, { X: 2 * port.X, Y: 0, N: 0 });

    const walkRatio = u => {
      const coast = vesselForces(model, { ...rest, u });
      const backing = vesselForces(model, { ...rest, u, rpm: [nudge, 0] });
      return backing.Y / ((coast.X - backing.X) * walkFactor);
    };
    assert.ok(walkRatio(-1) > .045 && walkRatio(-1) < walkRatio(0));
    assert.ok(Math.abs(walkRatio(-1.5) - .045) < 1e-12);
    assert.ok(Math.abs(walkRatio(4) - .045 * .2) < 1e-12);
  });

  test(`${id}: oblique fixed contacts dissipate energy with directional added mass`, () => {
    for (let i = 0; i < 40; i++) {
      const angle = i * 1.17, nx = Math.cos(angle), ny = Math.sin(angle);
      const velocity = { u: -3 * nx - 1.2 * ny, v: -3 * ny + 1.2 * nx, r: (i % 3 - 1) * .03 };
      const result = resolveContact(model, velocity, { a: (i % 5 - 2) * ship.L / 5, b: (i % 3 - 1) * ship.B / 2, nx, ny });
      assert.ok(energy(model, result) <= energy(model, velocity) + 1e-6);
    }
    const impact = { u: 0, v: -2, r: 0 }, central = { a: 0, b: 0, nx: 0, ny: 1 };
    const bare = resolveContact(model, impact, { ...central, restitution: .15 });
    const fender = resolveContact(model, impact, { ...central, restitution: .05 });
    assert.ok(Math.abs(bare.v - .3) < 1e-12);
    assert.ok(Math.abs(fender.v - .1) < 1e-12);
    assert.ok(energy(model, fender) < energy(model, bare));
    const traffic = resolveContact(model, { u: 0, v: 0, r: 0 }, { ...central, otherV: 2 });
    assert.ok(traffic.impact === 2 && traffic.v > 0);
  });

  test(`${id}: friction preserves normal separation at an eccentric contact`, () => {
    const nx = .96, ny = -.28, a = -ship.L / 2, b = -ship.B / 2;
    const normalSpeed = ({ u, v, r }) => (u - r * b) * nx + (v + r * a) * ny;
    const tangentSpeed = ({ u, v, r }) => -(u - r * b) * ny + (v + r * a) * nx;
    const friction = .25;
    const approaches = [{ across: .3, sticks: true }, { across: -2 }, { across: 2 }];
    for (const restitution of [0, .05, .15]) for (const { across, sticks } of approaches) {
      const incoming = { u: -nx - across * ny, v: -ny + across * nx, r: 0 };
      const result = resolveContact(model, incoming, { a, b, nx, ny, restitution, friction });
      assert.ok(Math.abs(normalSpeed(result) + restitution * normalSpeed(incoming)) < 1e-12);
      assert.ok(energy(model, result) <= energy(model, incoming) + 1e-6);
      if (sticks) assert.ok(Math.abs(tangentSpeed(result)) < 1e-12);
      else {
        assert.ok(Math.abs(Math.abs(result.tangentImpulse) - friction * result.normalImpulse) < 1e-8);
        assert.ok(tangentSpeed(result) * result.tangentImpulse < 0);
      }
    }
  });
}

test("Gow-zilla's rudder reaches the pilot card's 45° hard-over angle", () => {
  const model = createVesselPhysics(ships.gow);
  const trial = { ...neutral, u: 7, v: 0, r: 0, rpm: [1, 1] };
  for (const side of [-1, 1]) {
    const hardOver = vesselForces(model, { ...trial, rud: side * 45 });
    assert.notDeepEqual(vesselForces(model, { ...trial, rud: side * 35 }), hardOver);
    assert.ok(side * hardOver.N > 0);
    assert.deepEqual(vesselForces(model, { ...trial, rud: side * 50 }), hardOver);
  }
});

test('Gow-zilla has narrow screw spacing and relies on ahead wash over its spade rudders', () => {
  const model = createVesselPhysics(ships.gow);
  const rest = { ...neutral, u: 0, v: 0, r: 0 };
  const split = { ...rest, rpm: [1, -1] };
  const withoutHelm = vesselForces(model, split);
  const withHelm = vesselForces(model, { ...split, rud: 45 });
  assert.equal(2 * model.propArm, 5.1);
  assert.ok(Math.abs(withoutHelm.Y) <= .015 * model.thrustAstern);
  assert.ok(withHelm.N - withoutHelm.N > withoutHelm.N);
});

test('Gow-zilla can translate sideways with equal tunnel moments or pivot with opposed tunnels', () => {
  const model = createVesselPhysics(ships.gow);
  const rest = { ...neutral, u: 0, v: 0, r: 0 };
  const stern = vesselForces(model, { ...rest, sternThrAct: 1 });
  assert.equal(stern.X, 0);
  assert.ok(stern.Y > 0 && stern.N < 0);
  const bowOrder = -stern.N / model.thrusterArm / model.thrusterForce;
  const sideways = vesselForces(model, { ...rest, thrAct: bowOrder, sternThrAct: 1 });
  assert.ok(sideways.Y > stern.Y && Math.abs(sideways.N) < 1e-8);
  const pivot = vesselForces(model, { ...rest, thrAct: stern.Y / model.thrusterForce, sternThrAct: -1 });
  assert.ok(Math.abs(pivot.Y) < 1e-8 && pivot.N > 0);
  const underway = { ...rest, u: 4 };
  assert.deepEqual(vesselForces(model, { ...underway, thrAct: 1, sternThrAct: 1 }), vesselForces(model, underway));
  const singleTunnel = createVesselPhysics(ships.super);
  assert.deepEqual(vesselForces(singleTunnel, { ...rest, sternThrAct: 1 }), vesselForces(singleTunnel, rest));
});

function fixture(t, id = 'super') {
  const h = createGameHarness();
  t.after(() => h.close());
  h.run(`setShipParams(${JSON.stringify(id)});pick(0);reset();state='play';obstacles=[];worldEdge=false;waterSettings.ocean=null;env.wk=env.sh=0;S.x=S.y=S.psi=0;`); /* open water: no reef, shore or ocean swell */
  return h;
}

const handlingBounds = {
  super: { cruise: [15, 17], pullAway: [12, 13.5], stop: [40, 70], seconds: [11, 18], diameter: [85, 130], yaw: 9, drift: [3, 9] },
  ls: { cruise: [16, 18], pullAway: [9.5, 10.5], stop: [65, 105], seconds: [17, 27], diameter: [140, 200], yaw: 6, drift: [2, 8] },
  standard102: { cruise: [17, 19], pullAway: [7.9, 8.9], stop: [115, 150], seconds: [25, 36], diameter: [240, 320], yaw: 4, drift: [2, 7] },
  gow: { cruise: [19, 21], pullAway: [8.7, 9.7], stop: [130, 175], seconds: [25, 38], diameter: [200, 260], yaw: 5, drift: [2, 8] },
  luminance: { cruise: [18, 20], pullAway: [6, 7.1], stop: [170, 230], seconds: [36, 52], diameter: [340, 445], yaw: 3, drift: [1, 6] }
};
const within = (value, range, label) => assert.ok(value >= range[0] && value <= range[1], `${label}: ${value} outside ${range}`);

test('Gow-zilla backs with authority and creeps ahead on matched split sticks', t => {
  const h = fixture(t, 'gow');
  const run = (port, starboard, rudder = 0) => h.read(`(() => {
    reset();
    state='play';obstacles=[];env.wk=env.sh=0;S.x=S.y=S.psi=0;
    S.lever=[${port},${starboard}];
    setRud(${rudder});
    for(let i=0;i<20/FIXED_STEP;i++){T+=FIXED_STEP;step(FIXED_STEP);parts.length=0;}
    return {speed:S.u*KN,advance:S.x,heading:S.psi/D2R};
  })()`);

  within(run(-1, -1).speed, [-8.8, -7.5], 'Twin astern speed after 20 seconds');
  for (const throttle of [.5, .7, 1]) {
    const portAhead = run(throttle, -throttle);
    const starboardAhead = run(-throttle, throttle);
    for (const turn of [portAhead, starboardAhead]) {
      within(turn.speed, [.01, .65], 'Ahead creep through the water');
      within(turn.advance, [0, 3], 'Advance through the turn');
    }
    assert.ok(portAhead.heading > 1.5 && starboardAhead.heading < -1.5, 'Both split orders still generate yaw');
    const helmStarboard = run(throttle, -throttle, 45);
    const helmPort = run(-throttle, throttle, -45);
    assert.ok(helmStarboard.heading > 2 * portAhead.heading && helmPort.heading < 2 * starboardAhead.heading);
  }
  assert.deepEqual(h.errors, []);
});

for (const [id, limits] of Object.entries(handlingBounds)) {
  test(`${id}: actual fixed-step game preserves acceleration, cruise, stopping, turning and wind drift envelopes`, t => {
    const h = fixture(t, id);
    const result = h.run(`(() => {
      const tick=()=>{T+=1/60;step(1/60);parts.length=0;};
      S.lever=[1,1];
      for(let i=0;i<1200;i++)tick();
      const pullAway=S.u*KN;
      for(let i=1200;i<10800;i++)tick();
      const cruise=S.u, speed=cruise*KN, start=S.x;
      S.lever=[-1,-1];let frames=0;
      while(S.u>0&&frames<10800){tick();frames++;}
      const stop=S.x-start, seconds=frames/60;
      S.x=S.y=S.psi=0;S.u=cruise;S.v=S.r=0;S.lever=[1,1];S.gear=[1,1];S.rpm=[1,1];S.rud=35;
      let yaw=0;for(let i=0;i<7200;i++){tick();yaw=Math.max(yaw,Math.abs(S.r));}
      const diameter=2*Math.hypot(S.u,S.v)/Math.abs(S.r);
      reset();state='play';obstacles=[];env.wk=15;env.wFrom=0;env.sh=0;S.x=S.y=S.psi=0;
      for(let i=0;i<1800;i++)tick();
      return {speed,pullAway,stop,seconds,diameter,yaw:yaw/D2R,drift:Math.hypot(S.x,S.y)};
    })()`);
    for (const key of ['cruise', 'pullAway', 'stop', 'seconds', 'diameter', 'drift']) within(result[key === 'cruise' ? 'speed' : key], limits[key], `${id} ${key}`);
    assert.ok(result.yaw < limits.yaw, `${id} peak turn rate ${result.yaw} deg/s`);
    assert.deepEqual(h.errors, []);
  });

  test(`${id}: a small sideways disturbance decays with the helm centred`, t => {
    const h = fixture(t, id);
    const settled = h.run(`(() => {
      S.u=${limits.cruise[0]}/KN;S.v=.05;S.r=.005;S.lever=[1,1];S.gear=[1,1];S.rpm=[1,1];
      for(let i=0;i<7200;i++){T+=1/60;step(1/60);parts.length=0;}
      return {v:S.v,r:S.r,heading:S.psi};
    })()`);
    assert.ok(Math.abs(settled.v) < .005, `${id} persistent sway ${settled.v}`);
    assert.ok(Math.abs(settled.r) < .0001, `${id} uncommanded turn ${settled.r}`);
    assert.ok(Math.abs(settled.heading) < .1, `${id} departed straight course ${settled.heading}`);
  });
}

test('automatic Weigh reels in chain, can be held, and respects a manual slack override', t => {
  const h = fixture(t);
  h.run(`S.anchors=[{side:-1,x:19.4,y:-2.4,L0:10,held:true,set:false}];bringInAnchors();`);
  assert.equal(h.read('S.anchors.length'), 1);
  assert.equal(h.read('S.anchors[0].weighing'), true);
  h.run('step(1/60)');
  within(h.read('S.anchors[0].L0'), [9.98, 10], 'Chain retrieval rate');
  h.run('bringInAnchors();step(1/60)');
  const held = h.read('S.anchors[0].L0');
  h.run('step(1/60)');
  assert.equal(h.read('S.anchors[0].L0'), held);
  h.run('bringInAnchors();adjustAnchorChain(selectedAnchors(),-1);step(1/60)');
  assert.equal(h.read('S.anchors[0].weighing'), false);
  assert.ok(h.read('S.anchors[0].L0') > held);
  h.run('S.anchors[0].L0=2.01;bringInAnchors();step(1/60)');
  assert.equal(h.read('S.anchors.length'), 0);
});

test('weighing cannot teleport a distant anchor aboard and does not cancel another line hold', t => {
  const h = fixture(t);
  h.run(`S.anchors=[{side:-1,x:40,y:-2.4,L0:2.01,held:true,set:true,weighing:true}];step(1/60);`);
  assert.equal(h.read('S.anchors.length'), 1);
  h.run(`
    S.anchors[0].x=S.x+19.4;S.anchors[0].y=S.y-2.4;
    S.u=S.v=S.r=S.psi=0;sel=0;
    lines[0].state='fast';lines[0].L0=10;lines[0].bol={x:21,y:-8};
  `);
  h.run('setHeldInput("test:line",{kind:"haul",direction:1});step(1/60)');
  assert.equal(h.read('S.anchors.length'), 0);
  assert.equal(h.read('haul'), 1);
  assert.equal(h.read('sel'), 0);
});

test('two anchors cannot complete a shore-service berth without shore lines', t => {
  const h = fixture(t);
  h.run(`
    pick(3);state='play';obstacles=[];env.wk=env.sh=0;
    S.x=slip.x;S.y=slip.y;S.psi=slip.h;S.hold=2.999;
    S.anchors=[-1,1].map(side=>{const [a,b]=hawseFor(side),c=Math.cos(S.psi),s=Math.sin(S.psi);return{side,x:S.x+a*c-b*s,y:S.y+a*s+b*c,L0:30,held:true,set:true};});
    step(1/60);
  `);
  assert.equal(h.read('S.svc'), null);
  assert.equal(h.read('S.done'), false);
});

test('swell forcing follows the shared down-slope phase and roll changes sign across the beam', t => {
  const h = fixture(t);
  const result = h.run(`(() => {
    env.sh=1;env.wk=0;env.sFrom=180;S.x=0;S.y=960;S.psi=0;T=0;
    step(1/60);const starboard={v:S.v,roll:S.roll};
    S.u=S.v=S.r=0;S.x=0;S.y=960;S.psi=Math.PI;T=0;
    step(1/60);return {starboard,port:{v:S.v,roll:S.roll}};
  })()`);
  assert.ok(result.starboard.v > 0, 'Water rises against travel at phase zero, so the boat accelerates down-slope');
  assert.ok(result.port.v < 0);
  assert.ok(result.starboard.roll < 0 && result.port.roll > 0);
});

test('wind heel follows the wind force and an abandoned gear change clears its clutch timer', t => {
  const h = fixture(t);
  h.run('env.wk=15;env.wFrom=0;step(1/60);');
  assert.ok(h.read('S.v') > 0);
  assert.ok(h.read('S.roll') < 0, 'pose subtracts this value, leaning the starboard side down');
  h.run('S.gear[0]=1;S.rpm[0]=0;S.clutch[0]=.4;S.lever[0]=.5;step(1/60);');
  assert.equal(h.read('S.clutch[0]'), 0);
});

function setFinalAnchorage(h, shortBy = 0) {
  h.run(`
    pick(3);state='play';S.stage=stops.length-1;setStop(S.stage);obstacles=[];env.wk=env.sh=0;
    S.x=slip.x;S.y=slip.y;S.psi=0;S.u=S.v=S.r=0;
    const hp=hawseFor(-1);
    S.anchors=[{side:-1,x:S.x+hp[0],y:S.y+hp[1],L0:Math.ceil(18*Math.max(.7,SL))-${shortBy},held:true,set:false}];
  `);
}

for (const [id, target] of [['super', 18], ['ls', 27], ['gow', 31]]) {
  test(`${id}: exact displayed chain target wins the final anchorage without stretching the chain`, t => {
    const h = fixture(t, id);
    setFinalAnchorage(h);
    const initial = h.read('anchorageStatus()');
    assert.equal(initial.target, target);
    assert.equal(initial.current, target);
    assert.equal(initial.inside, true);
    assert.equal(initial.held, true);
    assert.equal(initial.settled, true);
    assert.equal(initial.progress, 0);
    assert.equal(h.read('S.anchors[0].set'), false);
    h.run('for(let i=0;i<181;i++){T+=1/60;step(1/60);}');
    const complete = h.read('anchorageStatus()');
    assert.equal(h.read('S.anchors[0].set'), true);
    assert.equal(h.read('S.done'), true);
    assert.equal(complete.complete, true);
    assert.equal(complete.progress, 1);
    assert.ok(h.read('S.cineT') >= 0);
  });
}

test('final anchorage rejects short, unheld and outside chains, then resets progress when disturbed', t => {
  const h = fixture(t);
  setFinalAnchorage(h, .01);
  h.run('for(let i=0;i<200;i++){T+=1/60;step(1/60);}');
  assert.equal(h.read('S.done'), false);
  assert.equal(h.read('S.svc'), null);
  assert.equal(h.read('anchorageStatus().target'), 18);
  h.run('S.anchors[0].L0=18;S.anchors[0].held=false;step(1/60);');
  assert.equal(h.read('S.svc'), null);
  h.run('S.anchors[0].held=true;S.anchors[0].x=slip.x+slip.len;step(1/60);');
  assert.equal(h.read('anchorageStatus().inside'), false);
  assert.equal(h.read('S.svc'), null);
  setFinalAnchorage(h);
  h.run('S.anchors[0].set=true;S.x+=50;step(1/60);');
  assert.equal(h.read('S.anchors[0].drag'), true);
  assert.equal(h.read('anchorageStatus().settled'), false);
  assert.equal(h.read('S.svc'), null);
  setFinalAnchorage(h);
  h.run('for(let i=0;i<60;i++){T+=1/60;step(1/60);}');
  assert.ok(h.read('anchorageStatus().progress') > .3);
  h.run('S.u=.5;step(1/60);');
  assert.equal(h.read('S.svc'), null);
  assert.equal(h.read('anchorageStatus().progress'), 0);
  assert.equal(h.read('S.done'), false);
});

test('a second secure anchor can satisfy the final goal when the first anchor is dragging', t => {
  const h = fixture(t);
  setFinalAnchorage(h);
  h.run('S.anchors[0].drag=true;S.anchors.push({...S.anchors[0],side:1,drag:false});');
  assert.equal(h.read('anchorageStatus().settled'), true);
  h.run('S.anchors[1].held=false;');
  assert.equal(h.read('anchorageStatus().settled'), false);
});
