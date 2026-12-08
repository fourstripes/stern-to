import assert from 'node:assert/strict';
import test from 'node:test';
import { createGameHarness } from './helpers/game-harness.mjs';

function play(t) {
  const h = createGameHarness();
  t.after(() => h.close());
  h.click('go');
  return h;
}

function advance(h, ticks) {
  h.run(`for(let i=0;i<${ticks};i++){T+=FIXED_STEP;step(FIXED_STEP);}sync3D(0)`);
}

test('one screw makes submerged wash and its parcels keep moving through a reversal', t => {
  const h = play(t);
  const ahead = '#lvP [data-d="1"]', astern = '#lvP [data-d="-1"]';
  h.pointer(ahead, 'pointerdown');
  advance(h, 34);
  const before = h.read('S.thrustWash.map(({source,order,depth,heading,age})=>({source,order,depth,heading,age}))');
  assert.ok(before.length >= 2);
  assert.ok(before.every(q => q.source === 0 && q.order === 1 && q.depth > 0));
  assert.equal(h.run('parts.some(q=>q.jet)'), false);

  h.pointer(ahead, 'pointerup');
  h.pointer(astern, 'pointerdown');
  advance(h, 45);
  const after = h.read('S.thrustWash');
  const old = after.find(q => q.heading === before[0].heading);
  assert.ok(old.age > before[0].age && old.depth < before[0].depth);
  assert.ok(after.some(q => q.source === 0 && q.order === -1 && q.depth > 0));
  assert.ok(after.every(q => q.source === 0));
});

test('opposed screws both throw submerged wash during a split-engine turn', t => {
  const h = play(t);
  h.pointer('#lvP [data-d="-1"]', 'pointerdown', { pointerId: 1 });
  h.pointer('#lvS [data-d="1"]', 'pointerdown', { pointerId: 2 });
  advance(h, 34);
  const jets = h.read('[propellerJet(0),propellerJet(1)]');
  assert.ok(jets[0] < -.2 && jets[1] > .2);
  const wash = h.read('S.thrustWash');
  assert.ok(wash.some(q => q.source === 0 && q.order === -1));
  assert.ok(wash.some(q => q.source === 1 && q.order === 1));
  assert.ok(wash.every(q => q.depth > 0 && q.surfaceAge < 0));
});

test('an ahead propeller dragging in the flow emits no powered wash', t => {
  const h = play(t);
  h.run('Object.assign(S,{u:7,r:0,rpm:[.12,0]});updateThrustWash([propellerJet(0),propellerJet(1)],1/60,0,0)');
  assert.ok(h.read('propellerThrust(physics,S.rpm[0],S.u)') < 0);
  assert.deepEqual(h.read('S.thrustWash'), []);
});

test('the bow thruster leaves depth before foam and reversing does not move its old parcels', t => {
  const h = play(t);
  const result=h.read(`(() => {
    const tick=(n)=>{for(let i=0;i<n;i++)updateThrustWash([0,0],1/60,0,0);};
    Object.assign(S,{x:10,y:100,psi:0,thrAct:.75});
    tick(22);
    const plume=S.thrustWash[0],firstSide=plume.y,depth=plume.depth;
    const noEarlyFoam=parts.every(q=>!q.jet);
    S.thrAct=-.75;
    tick(15);
    const newSide=S.thrustWash.some(q=>q.order===-1&&q.y>100);
    const stillOutward=plume.y<firstSide;
    S.thrAct=0;
    tick(55);
    const surfaced=parts.filter(q=>q.jet).map(q=>[q.y,q.size,q.weight]);
    return {depth,noEarlyFoam,newSide,stillOutward,surfaced};
  })()`);
  assert.ok(result.depth > .2);
  assert.ok(result.noEarlyFoam && result.newSide && result.stillOutward);
  assert.ok(result.surfaced.some(([y]) => y < 100));
  assert.ok(result.surfaced.some(([y]) => y > 100));
  assert.ok(result.surfaced.every(([,width,weight])=>width<.7&&weight<.76));
  h.run('reset();sync3D(0)');
  assert.equal(h.run('S.thrustWash'), undefined);
});

test('ahead wash bends toward the rudder order while a released parcel keeps its steering', t => {
  const h = play(t);
  const result=h.read(`(() => {
    const sample=(rud)=>{
      Object.assign(S,{x:0,y:0,psi:0,rud,thrustWash:[],thrustWashClocks:[0,0,0],thrustWashOrders:[0,0,0]});
      updateThrustWash([0,.72],1/60,0,0);
      const q=S.thrustWash[0],initial=q.ay,phase=q.phase;
      S.rud=-rud;S.psi=.63;
      for(let i=0;i<39;i++)updateThrustWash([0,0],1/60,0,0);
      return {delta:q.ay-initial,roll:q.phase-phase,emitted:S.thrustWash.length};
    };
    return [sample(35),sample(-35)];
  })()`);
  assert.ok(result[0].delta > .27 && result[1].delta < -.27);
  assert.ok(result.every(q => Math.abs(q.roll) > .5 && q.emitted === 1));
});

test('Gow-zilla emits simultaneous subsurface plumes at separate bow and stern tunnels', t => {
  const h = play(t);
  const result = h.read(`(() => {
    setShip('gow');
    Object.assign(S,{x:0,y:0,psi:0,thrAct:.8,sternThrAct:-.8});
    updateThrustWash([0,0],FIXED_STEP,0,0);
    const first = S.thrustWash.map(({source,x,y,depth,surfaceAge})=>({source,x,y,depth,surfaceAge}));
    S.thrAct=S.sternThrAct=0;
    for(let i=0;i<120;i++)updateThrustWash([0,0],FIXED_STEP,0,0);
    return {first,bothSurfaced:S.thrustWash.every(q=>q.surfaceAge>=0&&q.surfaceStrength>0)};
  })()`);
  assert.deepEqual(result.first.map(q => q.source), [2, 3]);
  assert.ok(result.first[0].x > 35 && result.first[0].y < 0);
  assert.ok(result.first[1].x < -35 && result.first[1].y > 0);
  assert.ok(result.first.every(q => q.depth > 0 && q.surfaceAge < 0));
  assert.ok(result.bothSurfaced);
});

test('both tunnels leave shallower, smaller and lighter wash than the main screws', t => {
  const h = play(t);
  const result = h.read(`(() => {
    setShip('gow');
    const power=.86,tick=()=>updateThrustWash([0,0],FIXED_STEP,0,0);
    Object.assign(S,{x:0,y:0,psi:0,thrAct:power,sternThrAct:-power});
    updateThrustWash([power,power],FIXED_STEP,0,0);
    const depth=S.thrustWash.map(q=>q.depth),surface=[];
    S.thrAct=S.sternThrAct=0;
    for(let i=0;i<150;i++){
      tick();
      for(const q of S.thrustWash){
        if(q.surfaceAge>=.8&&!surface[q.source])surface[q.source]={radius:q.surfaceRadius,strength:q.surfaceStrength};
      }
    }
    const water=S.thrustWash.map(q=>({radius:q.radius,strength:q.strength}));
    return {depth,water,surface};
  })()`);
  assert.equal(result.water.length, 4);
  assert.equal(result.surface.filter(Boolean).length, 4);
  for (const tunnel of [2, 3]) for (const screw of [0, 1]) {
    assert.ok(result.depth[tunnel] < .7 * result.depth[screw]);
    assert.ok(result.water[tunnel].radius < .8 * result.water[screw].radius);
    assert.ok(result.water[tunnel].strength < .9 * result.water[screw].strength);
    assert.ok(result.surface[tunnel].radius < .85 * result.surface[screw].radius);
    assert.ok(result.surface[tunnel].strength < .9 * result.surface[screw].strength);
  }
});

test('a released plume broadens, feeds surface bubbles and fades as the same wash drifts away', t => {
  const h = play(t);
  const plume = h.read(`(() => {
    const tick=n=>{for(let i=0;i<n;i++)updateThrustWash([0,0],1/60,0,0);};
    Object.assign(S,{x:0,y:0,psi:0,thrAct:.84});
    tick(18);
    const q=S.thrustWash[0],start={y:q.y,depth:q.depth,radius:q.radius,white:q.surfaceStrength};
    S.thrAct=0;
    tick(179);
    const carried={y:q.y,depth:q.depth,radius:q.radius,strength:q.strength,white:q.surfaceStrength,
      surfaceAge:q.surfaceAge,present:S.thrustWash.includes(q),shed:parts.filter(p=>p.jet).length,
      surfaceY:q.surfaceY,separation:Math.hypot(q.surfaceX-q.x,q.surfaceY-q.y),
      speed:Math.hypot(q.vx,q.vy),surfaceSpeed:Math.hypot(q.surfaceVX,q.surfaceVY)};
    tick(280);
    return {start,carried,cleared:S.thrustWash.length===0};
  })()`);
  assert.ok(plume.start.depth > .35);
  assert.equal(plume.start.white, 0);
  assert.ok(plume.carried.present && plume.carried.surfaceAge > 1);
  assert.ok(plume.carried.y < plume.start.y - 4);
  assert.ok(plume.carried.radius > plume.start.radius * 1.8);
  assert.ok(plume.carried.depth > 0 && plume.carried.strength > .2 && plume.carried.white > .12);
  assert.ok(plume.carried.surfaceY < plume.start.y && plume.carried.separation > .6);
  assert.ok(plume.carried.surfaceSpeed < plume.carried.speed);
  assert.ok(plume.carried.shed > 0 && plume.cleared);
});
