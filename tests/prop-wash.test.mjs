import assert from 'node:assert/strict';
import test from 'node:test';
import { createGameHarness } from './helpers/game-harness.mjs';
import { localGowModel } from './helpers/local-gow-model.mjs';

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

test('standard yachts match their helm orders and wash to the fitted bow and stern tunnels', t => {
  const h = play(t);
  const setOrder = (control, value) => {
    const input = h.element(control);
    input.value = String(value);
    input.dispatchEvent(new h.window.Event('input', { bubbles: true }));
  };
  const loadYacht = id => {
    h.click('menuBtn');
    h.select('shipSel', id);
    h.click('go');
    h.frame();
  };
  for (const [id, bowCount, sternCount, bowForce, sternForce] of [
    ['super', 1, 0, 30000, 0], ['ls', 1, 1, 55000, 40000], ['standard102', 2, 2, 85000, 60000],
  ]) {
    loadYacht(id);
    assert.equal(h.element('sternThrRow').hidden, sternCount === 0, id);
    assert.equal(h.element('sternThr').disabled, sternCount === 0, id);
    setOrder('bowThr', 100);
    setOrder('sternThr', -100);
    assert.deepEqual(h.read('[S.thr,S.sternThr]'), [1, sternCount ? -1 : 0], id);

    const { bow, stern, hullMouthsReach, forces, plumes, reverse } = h.read(`(() => {
      const [bow, stern] = ['bow','stern'].map(end => stockTunnelOutlets[end] ?? [[],[]]);
      const mouths = ownModel.getObjectByName('Thruster tunnel mouths');
      own.updateMatrixWorld(true);
      const ray = new T3.Raycaster();
      const hullMouthsReach = [...bow.flat(), ...stern.flat()].every(([along,up,lateral]) => {
        const from = own.localToWorld(new T3.Vector3(along,up,Math.sign(lateral)*BEAM));
        const inside = own.localToWorld(new T3.Vector3(along,up,0));
        ray.set(from,inside.sub(from).normalize());
        const hit = ray.intersectObject(mouths)[0];
        return hit && Math.abs(own.worldToLocal(hit.point).z-lateral)<.11;
      });
      Object.assign(S,{x:0,y:0,psi:0,u:0,v:0,r:0,rud:0,rpm:[0,0],thrAct:S.thr,sternThrAct:S.sternThr});
      const forces = vesselForces(physics,S);
      const emit = () => updateThrustWash([0,0],FIXED_STEP,0,0);
      const parcels = list => list.map(({source,x,y,depth,ay,streamScale}) => ({source,x,y,depth,ay,streamScale}));
      emit();
      const plumes = parcels(S.thrustWash);
      S.thrAct = -S.thrAct;
      S.sternThrAct = -S.sternThrAct;
      emit();
      return {bow,stern,hullMouthsReach,forces,plumes,reverse:parcels(S.thrustWash.slice(plumes.length))};
    })()`);
    assert.deepEqual(bow.map(side => side.length), [bowCount, bowCount], id);
    assert.deepEqual(stern.map(side => side.length), [sternCount, sternCount], id);
    assert.ok(hullMouthsReach, `${id} outlet centers are on the hull mouths`);
    const meanStation = ports => ports.reduce((sum, [along]) => sum + along, 0) / Math.max(1, ports.length);
    assert.equal(forces.Y, bowForce - sternForce, id);
    assert.ok(Math.abs(forces.N - (bowForce * meanStation(bow[0]) - sternForce * meanStation(stern[0]))) < .01, id);
    assert.deepEqual(bow[0].map(([x,y,z]) => [x,y,-z]), bow[1], id);
    assert.deepEqual(stern[0].map(([x,y,z]) => [x,y,-z]), stern[1], id);
    for (const [wash,bowSide,sternSide] of [[plumes,0,1],[reverse,1,0]]) {
      const expected = [...bow[bowSide].map(port => [2,bowCount,port]), ...stern[sternSide].map(port => [3,sternCount,port])];
      assert.equal(wash.length, expected.length, id);
      for (const [index,[source,count,[along,up,lateral]]] of expected.entries()) {
        const plume = wash[index];
        const side = Math.sign(lateral);
        assert.equal(plume.source, source, id);
        assert.ok(Math.abs(plume.x - along) < .001 && Math.abs(plume.y - lateral - side * .10) < .001, id);
        assert.ok(Math.abs(plume.depth + up) <= -up * .101 && plume.ay * side > .99, id);
        assert.equal(plume.streamScale, 1 / Math.sqrt(count), id);
      }
    }
  }
  loadYacht('super');
  assert.equal(h.element('sternThrRow').hidden, true);
  assert.equal(h.element('sternThr').disabled, true);
  assert.deepEqual(h.read('[S.sternThr,S.sternThrAct]'), [0,0]);
  assert.deepEqual(h.errors, []);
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
    renderUnderwaterWash();
    const first = S.thrustWash.map(({source,x,y,depth,surfaceAge},i)=>({source,x,y,depth,surfaceAge,tint:thrustWashFlow.getW(i)}));
    S.thrAct=S.sternThrAct=0;
    for(let i=0;i<120;i++)updateThrustWash([0,0],FIXED_STEP,0,0);
    return {first,bothSurfaced:S.thrustWash.every(q=>q.surfaceAge>=0&&q.surfaceStrength>0)};
  })()`);
  assert.deepEqual(result.first.map(q => q.source), [2, 3]);
  assert.deepEqual(result.first.map(q => q.tint), [1, 0]);
  assert.ok(result.first[0].x > 30 && result.first[0].y < 0);
  assert.ok(result.first[1].x === -32 && result.first[1].y > 0);
  assert.ok(result.first.every(q => q.depth > 0 && q.surfaceAge < 0));
  assert.ok(result.bothSurfaced);
});

test('the imported Gow-zilla emits wash from its fitted propellers and thruster outlets', async t => {
  const model = await localGowModel();
  const game = play(t);
  game.window.testGow = model;
  const result = game.read(`(() => {
    importedModels.set('gow',testGow);setShip('gow');
    Object.assign(S,{x:0,y:0,psi:0,u:0,thrAct:.8,sternThrAct:-.8,thrustWash:[]});
    updateThrustWash([.8,.8],FIXED_STEP,0,0);
    return {
      sternArm:physics.sternThrusterArm,
      plumes:S.thrustWash.map(({source,x,y,depth})=>({source,x,y,depth}))
    };
  })()`);
  const fittings = [model.washFittings.propeller[0], model.washFittings.propeller[1],
    model.washFittings.bow[0], model.washFittings.stern[1]];
  assert.equal(result.sternArm, -32);
  const impellers = model.group.children.filter(mesh => mesh.material?.name === 'Dulled tunnel impeller metal');
  for (const [x, y, z] of model.washFittings.stern) {
    assert.equal(x, result.sternArm);
    assert.ok(impellers.some(mesh => {
      const vertices = mesh.geometry.getAttribute('position');
      for (let i = 0; i < vertices.count; i++) {
        if (Math.hypot(vertices.getX(i)-x, vertices.getY(i)-y, vertices.getZ(i)-z) < .09) return true;
      }
      return false;
    }), 'the wash fitting lies beside the modeled stern tunnel');
  }
  assert.deepEqual(result.plumes.map(p => p.source), [0,1,2,3]);
  for (const {source, x, y, depth} of result.plumes) {
    const [along, height, lateral] = fittings[source];
    const tunnelClearance = source >= 2 ? Math.sign(lateral) * .10 : 0;
    assert.ok(Math.abs(x - along) < .001);
    assert.ok(Math.abs(y - lateral - tunnelClearance) < .001);
    assert.ok(Math.abs(depth + height) <= -height * .101);
  }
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

test('short thrust fades sooner than sustained thrust, with a longer faint tail at cruising speed', t => {
  const h = play(t);
  const [burst, sustained, cruise] = h.read(`(() => {
    const sample=(speed,seconds)=>{
      reset();
      Object.assign(S,{x:0,y:0,psi:0,u:speed});
      for(let i=0;i<seconds*60;i++)updateThrustWash([.88,0],1/60,0,0);
      const parcel=S.thrustWash.at(-1),initialRadius=parcel.radius;
      const drift=ticks=>{for(let i=0;i<ticks;i++)updateThrustWash([0,0],1/60,0,0);};
      drift(60);
      const earlyRadius=parcel.radius;
      drift(360);
      const retained=S.thrustWash.includes(parcel),tail=retained?parcel.strength/parcel.density:0;
      drift(660);
      return {life:parcel.life,initialRadius,earlyRadius,retained,tail,cleared:S.thrustWash.length===0};
    };
    return [sample(0,.3),sample(0,6),sample(9,6)];
  })()`);
  assert.ok(burst.earlyRadius > 2 * burst.initialRadius);
  assert.ok(!burst.retained && sustained.retained && cruise.retained);
  assert.ok(burst.life < sustained.life && sustained.life < cruise.life);
  assert.ok(sustained.tail > 0 && cruise.tail > sustained.tail && cruise.tail < .25);
  assert.ok([burst, sustained, cruise].every(sample => sample.cleared));
});

test('the render field follows the full wash trail past the old stern cutoff', t => {
  const h = play(t);
  const field = h.read(`(() => {
    setShip('gow');
    Object.assign(S,{x:0,y:0,psi:.31,u:9.26,v:0,r:0});
    for(let i=0;i<17*60;i++){
      S.x+=S.u*Math.cos(S.psi)/60;
      S.y+=S.u*Math.sin(S.psi)/60;
      updateThrustWash([.88,.88],1/60,0,0);
    }
    renderUnderwaterWash();
    const area=U.uThrustWashArea.value,bounds=U.uThrustWashBounds.value;
    const parcels=S.thrustWash.filter(q=>q.strength>=.002||q.surfaceStrength>=.002);
    const beyondOldCutoff=parcels.filter(q=>S.x-q.x>83).length;
    const paddedBoundsFit=Math.abs(bounds.x-area.x)*area.z<.5&&Math.abs(bounds.z-area.x)*area.z<.5
      &&Math.abs(bounds.y-area.y)*area.w<.5&&Math.abs(bounds.w-area.y)*area.w<.5;
    return {beyondOldCutoff,paddedBoundsFit,active:thrustWashGeometry.instanceCount,expected:parcels.length};
  })()`);
  assert.ok(field.beyondOldCutoff > 0);
  assert.ok(field.paddedBoundsFit);
  assert.equal(field.active, field.expected);
});
