import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createGameHarness } from './helpers/game-harness.mjs';

function game(t, options) {
  const harness = createGameHarness(options);
  t.after(() => harness.close());
  return harness;
}

test('the yacht selector lists fleet sizes and shows the selected yacht’s dimensions', t => {
  const h = game(t);
  const selector = h.element('shipSel');
  assert.deepEqual([...selector.options].map(option => [option.value, option.textContent]), [
    ['super', '50 m · 500 t'],
    ['ls', '74 m · 1,500 t'],
    ['standard102', '102 m · 3,350 t'],
    ['gow', 'M/Y Gow-zilla · 86.01 m · 2,658 GT'],
    ['luminance', 'M/Y Big Bertha · 138.8 m · 8,100 t'],
  ]);
  for (const [id, length, beam, mass, hasSternThruster] of [
    ['super', 50, 9.4, 500e3, false],
    ['ls', 74, 12.6, 1.5e6, true],
    ['standard102', 102, 15.6, 3.35e6, true],
  ]) {
    h.select('shipSel', id);
    h.frame();
    assert.deepEqual(h.read('[LEN,BEAM,SHIPS[shipId].m]'), [length, beam, mass]);
    assert.deepEqual(h.read('ownModel.scale.toArray()'), [length / 50, length / 50, beam / 9.4]);
    assert.equal(selector.value, id);
    assert.equal(h.element('sternThrRow').hidden, !hasSternThruster);
    assert.equal(h.element('vesselSize').textContent, `${length} m length · ${beam.toFixed(2)} m beam`);
  }
  h.select('shipSel', 'gow');
  const gowDimensions = '86.01 m length · 14.20 m beam · 3.91 m max draft · 2,658 GT';
  assert.equal(h.element('vesselSize').textContent, gowDimensions);
  assert.equal(h.read('SHIPS.gow.m'), 2_150_000);
  h.click('exploreMode');
  assert.equal(h.element('vesselSize').textContent, gowDimensions);
  h.select('shipSel', 'luminance');
  assert.equal(h.element('vesselSize').textContent, '138.8 m length · 21.00 m beam');
  assert.deepEqual(h.errors, []);
});

test('yacht shadows follow the selected ship and respect graphics quality', t => {
  const h = game(t);
  h.run("gfx='high';applyWaterQuality(false);setShip('standard102');");
  h.frame();
  assert.deepEqual(h.read('[renderer.shadowMap.enabled,renderer.shadowMap.autoUpdate,sunL.shadow.mapSize.x]'), [true, false, 2048]);
  assert.equal(h.run(`(() => {
    const casters=[];scene3.traverse(mesh=>{if(mesh.isMesh&&mesh.castShadow)casters.push(mesh);});
    return casters.length>0&&casters.every(mesh=>{
      let parent=mesh.parent;
      while(parent&&parent!==ownModel)parent=parent.parent;
      return parent===ownModel&&mesh.receiveShadow;
    });
  })()`), true);
  const largeRadius = h.run('sunL.shadow.camera.right');
  h.run("gfx='medium';applyWaterQuality(false);setShip('super');");
  h.frame();
  assert.ok(h.run('sunL.shadow.camera.right') < largeRadius);
  assert.equal(h.run('sunL.shadow.mapSize.x'), 1024);
  assert.ok(h.run('sunL.target.position.distanceTo(shadowCenter.clone().applyMatrix4(own.matrixWorld))') < 1e-8);
  h.run("gfx='low';applyWaterQuality(true);invalidateFrame();");
  h.frame();
  assert.deepEqual(h.read('[renderer.shadowMap.enabled,sunL.castShadow]'), [false, false]);
});

function finiteScene(h, label) {
  assert.equal(h.run(`(() => {
    let finite = camera.projectionMatrix.elements.every(Number.isFinite);
    scene3.traverse(object => {
      finite &&= object.matrixWorld.elements.every(Number.isFinite);
      finite &&= object.position.toArray().every(Number.isFinite);
    });
    return finite;
  })()`), true, `${label}: finite scene transforms`);
  assert.ok(h.read('[S.x,S.y,S.psi,S.u,S.v,S.r,S.t,...S.rpm]').every(Number.isFinite), `${label}: finite simulation`);
  assert.deepEqual(h.errors.map(String), [], `${label}: no runtime exceptions`);
  assert.deepEqual(h.warnings, [], `${label}: no recovery warnings`);
}

test('the fleet can simulate and reset the original challenges on the shared harbour', t => {
  assert.equal(THREE.REVISION, '187');
  const h = game(t);
  assert.equal(h.readyCount, 1);
  for (const ship of ['super', 'ls', 'gow', 'standard102', 'luminance']) {
    h.run(`openMenu();setShip(${JSON.stringify(ship)});`);
    for (let level = 0; level < 4; level++) {
      const label = `${ship}, challenge ${level}`;
      h.run(`pick(${level});`);
      const initialPose = h.read('[S.x,S.y,S.psi]');
      h.click('go');
      h.run('S.lever[0]=1;S.lever[1]=.7;S.rud=9;S.thr=.3;');
      h.advance(250, 1000 / 30);
      assert.ok(Math.abs(h.run('S.t') - .25) < 1e-9, `${label}: fixed simulation advances`);
      finiteScene(h, label);
      h.run('reset();');
      assert.deepEqual(h.read('[S.x,S.y,S.psi]'), initialPose, `${label}: restart location`);
      assert.deepEqual(h.read('[S.t,S.u,S.v,S.r,parts.length]'), [0, 0, 0, 0, 0], `${label}: reset state`);
      h.run('openMenu();');
    }
  }
  assert.equal(h.readyCount, 1, 'rebuilds do not announce a second application boot');
  assert.equal(h.fetchCalls.length, 0, 'local tests never touch the public play counter');
  assert.ok(h.renderer.shaderIncludes.has('colorspace_fragment'), 'custom colour shader uses the current chunk');
  assert.equal(h.renderer.shaderIncludes.has('encodings_fragment'), false);
});

test('switching challenges retains harbour geometry while owned yacht resources are released', t => {
  const h = game(t);
  const harbour = h.run('lvG');
  let harbourDisposals = 0;
  const harbourMeshes = new Set();
  harbour.traverse(object => {
    if (object.geometry) harbourMeshes.add(object.geometry);
  });
  for (const geometry of harbourMeshes) geometry.addEventListener('dispose', () => harbourDisposals++);
  let sharedDisposals = 0;
  for (const resource of h.run('[...sharedGeometries,...sharedMaterials]')) {
    resource.addEventListener('dispose', () => sharedDisposals++);
  }
  const counts = () => ({
    geometries: h.renderer.geometries.size,
    materials: h.renderer.materials.size,
    instances: h.renderer.instances.size,
    textures: h.renderer.textures.size
  });
  let warmed;
  for (let cycle = 0; cycle < 2; cycle++) {
    for (const ship of ['super', 'ls', 'gow']) {
      h.run(`setShip(${JSON.stringify(ship)});`);
      for (let level = 0; level < 4; level++) {
        h.run(`pick(${level});invalidateFrame();`);
        h.frame();
        assert.equal(h.run('lvG'), harbour, 'the harbour scene survives a challenge change');
      }
    }
    h.run("setShip('super');pick(0);invalidateFrame();");
    h.frame();
    if (cycle === 0) warmed = counts();
    else assert.deepEqual(counts(), warmed, 'tracked scene resource counts stay bounded after a full rebuild cycle');
  }
  assert.equal(sharedDisposals, 0, 'cached model geometry and materials remain available for later vessels');
  assert.equal(harbourDisposals, 0, 'the shared harbour remains available in the scene');
  for (const kind of ['geometries', 'materials']) {
    assert.ok(h.renderer.disposals[kind] > 0, `${kind}: outgoing yacht resources emit disposal events`);
  }
  finiteScene(h, 'shared harbour after yacht changes');
});

test('the 102 m yacht fits the berths and can reverse clear of the shipyard', t => {
  const h = game(t);
  const result = h.read(`(() => {
    setShip('standard102');
    const obstructed = (x,y,heading) => {
      const hull = poly(x,y,heading,LEN,BEAM);
      return obstacles.some(o=>sat(hull,o.p)) || hull.some(([hx,hy]) => reefD(hx,hy) >= 0);
    };
    const blocked = [];
    for(let i=0;i<LEVELS.length;i++){
      pick(i);
      if(obstructed(S.x,S.y,S.psi))blocked.push(LV.name+' start');
      for(const stop of stops || [{name:LV.name,slip}]){
        const berth = stop.slip;
        if(obstructed(berth.x,berth.y,berth.h))blocked.push(stop.name+' berth');
        if(stop.yardExit){
          const {x,y,heading}=stop.yardExit;
          const dx=Math.cos(heading),dy=Math.sin(heading);
          const clear=(x-berth.x)*dx+(y-berth.y)*dy+LEN/2;
          for(let along=0;along<=clear;along+=2){
            if(obstructed(berth.x+along*dx,berth.y+along*dy,berth.h)){
              blocked.push('Shipyard exit');
              break;
            }
          }
        }
      }
    }
    const island = obstacles.find(o=>o.kind==='isle');
    const islandPoints = [[island.cx,island.cy],...island.p];
    return {blocked,islandInWater:islandPoints.every(([x,y])=>reefD(x,y)<0)};
  })()`);
  assert.deepEqual(result.blocked, []);
  assert.equal(result.islandInWater, true);
});

test('restart clears transient wake, foam, smoke, ropes and vessel motion', t => {
  const h = game(t);
  h.run('pick(3,true);');
  h.click('go');
  h.run('S.u=.65;S.lever[0]=S.lever[1]=1;');
  h.advance(1500);
  h.run('puff(S.x,2,S.y,false)');
  assert.ok(h.run('puffs.some(puff=>puff.life>0)'), 'there is an active puff to clear');
  assert.ok(h.run('U.uWake.value.some(wake=>wake.w>0)'), 'forward movement leaves surface ripples');
  h.run('chainLinks.count=5;ropes[0].visible=true;ownDyn.vy=4;');
  const clearCalls = h.renderer.clearCalls;
  h.run('reset();');
  assert.equal(h.run('puffs.every(puff=>puff.life===0&&!puff.sp.visible)'), true);
  assert.equal(h.run('U.uWake.value.every(wake=>wake.w===0)'), true);
  assert.equal(h.run('[...ropes,...leads,...whip,hose].every(mesh=>!mesh.visible)'), true);
  assert.deepEqual(h.read('[chainLinks.count,sGeo.instanceCount,stamps.visible,ownDyn.vy,ownDyn.acc]'), [0, 0, false, 0, 0]);
  assert.equal(h.renderer.clearCalls - clearCalls, 2, 'both foam render targets are cleared');
  assert.equal(h.renderer.getRenderTarget(), null, 'the prior render target is restored');
  h.frame();
  finiteScene(h, 'restarted vessel');
});

test('dynamic foam uploads cover the active instances and stop when time is frozen', t => {
  const h = game(t);
  h.run('parts=[];spawn(0,S.x,S.y,0,0,1,5,0);foamPass(1/30);');
  assert.equal(h.run('sP.usage'), THREE.DynamicDrawUsage);
  assert.equal(h.run('sC.usage'), THREE.DynamicDrawUsage);
  assert.equal(h.run('chainLinks.instanceMatrix.usage'), THREE.DynamicDrawUsage);
  assert.equal(h.run('sGeo.instanceCount'), 1);
  assert.deepEqual(h.read('sP.updateRanges'), [{ start: 0, count: 4 }]);
  assert.deepEqual(h.read('sC.updateRanges'), [{ start: 0, count: 3 }]);
  const versions = h.read('[sP.version,sC.version]');
  const passes = h.renderer.foamPasses;
  h.run('foamPass(0);');
  assert.deepEqual(h.read('[sP.version,sC.version]'), versions);
  assert.equal(h.renderer.foamPasses, passes);
  assert.equal(h.renderer.getRenderTarget(), null);
  assert.deepEqual(h.errors.map(String), []);
});

test('the menu and paused game stop scheduling frames and resume with one frame loop', async t => {
  const h = game(t);
  await h.flush();
  assert.equal(h.pendingFrames, 1, 'initial focus does not create a second frame loop');
  h.advance(2000);
  await h.flush();
  assert.equal(h.pendingFrames, 0, 'the idle menu stops');
  const menuRenders = h.renderer.renderCalls;
  h.advance(2000);
  assert.equal(h.renderer.renderCalls, menuRenders);
  h.click('go');
  h.advance(500);
  assert.equal(h.pendingFrames, 1);
  h.click('pauseBtn');
  const time = h.run('S.t'), foamPasses = h.renderer.foamPasses;
  h.advance(2000);
  assert.equal(h.pendingFrames, 0, 'the paused game stops after camera and UI settle');
  assert.equal(h.run('S.t'), time);
  assert.equal(h.renderer.foamPasses, foamPasses, 'no foam passes run during paused settling frames');
  h.click('pauseBtn');
  h.advance(1000);
  assert.equal(h.pendingFrames, 1);
  assert.ok(Math.abs(h.run('S.t') - time - 1) < 1e-8, 'resuming does not replay idle time');
  assert.equal(h.readyCount, 1);
  finiteScene(h, 'resumed game');
});

test('context loss freezes the run and restoration clears visuals and remains paused', async t => {
  const h = game(t);
  h.click('go');
  h.run('S.lever[0]=S.lever[1]=.7;');
  h.advance(500);
  await h.flush();
  const state = h.read('[S.x,S.y,S.psi,S.t,S.damage]');
  const renders = h.renderer.renderCalls;
  assert.equal(h.loseContext().defaultPrevented, true, 'the application opts in to restoration');
  assert.equal(h.pendingFrames, 0);
  h.advance(10_000);
  assert.deepEqual(h.read('[S.x,S.y,S.psi,S.t,S.damage]'), state);
  assert.equal(h.renderer.renderCalls, renders, 'lost graphics never receive a render call');
  const clearCalls = h.renderer.clearCalls;
  h.restoreContext();
  assert.equal(h.renderer.clearCalls - clearCalls, 2);
  h.frame();
  await h.flush();
  h.advance(2000);
  assert.deepEqual(h.lifecycleEvents, ['ready', 'context-lost', 'context-restored']);
  assert.equal(h.run('hold'), true);
  assert.equal(h.pendingFrames, 0);
  assert.deepEqual(h.read('[S.x,S.y,S.psi,S.t,S.damage]'), state);
  h.click('pauseBtn');
  h.advance(1000);
  assert.ok(Math.abs(h.run('S.t') - state[3] - 1) < 1e-8);
  finiteScene(h, 'restored context');
});

test('returning to an active tab restores the helm without replaying the time away', t => {
  const h = game(t);
  h.click('go');
  h.advance(500);
  const ahead = h.element('lvP').querySelector('[data-d="1"]');
  h.pointer(ahead, 'pointerdown');
  assert.equal(h.run('S.lever[0]'), .02);

  h.setVisibility('hidden');
  h.window.dispatchEvent(new h.window.Event('pagehide'));
  const state = h.read('[S.x,S.y,S.t]');
  assert.equal(h.run('S.lever[0]'), 0, 'the momentary helm input is released');
  assert.equal(h.pendingFrames, 0);
  h.advance(60_000, 1000);
  assert.deepEqual(h.read('[S.x,S.y,S.t]'), state);
  h.window.dispatchEvent(new h.window.Event('pageshow'));
  assert.equal(h.run('hold'), true, 'pageshow can arrive while the document is still hidden');

  h.setVisibility('visible');
  assert.equal(h.element('pauseLabel').textContent, 'Pause');
  assert.equal(h.run('S.lever[0]'), 0, 'returning does not reapply the old press');
  h.pointer(ahead, 'pointerdown', { pointerId: 2 });
  assert.equal(h.run('S.lever[0]'), .02, 'the helm responds to a fresh press');
  h.pointer(ahead, 'pointerup', { pointerId: 2 });
  h.advance(500);
  assert.ok(Math.abs(h.run('S.t') - state[2] - .5) < 1e-8);
  finiteScene(h, 'visible tab');
});

test('pagehide and pageshow restore an active run and preserve a manual pause', t => {
  const h = game(t);
  const hide = () => h.window.dispatchEvent(new h.window.Event('pagehide'));
  const show = () => h.window.dispatchEvent(new h.window.Event('pageshow'));
  h.click('go');

  hide();
  assert.equal(h.run('hold'), true);
  show();
  assert.equal(h.run('hold'), false);

  h.click('pauseBtn');
  hide();
  h.setVisibility('hidden');
  h.setVisibility('visible');
  show();
  assert.equal(h.run('hold'), true);
  assert.equal(h.element('pauseLabel').textContent, 'Play');
});

test('a graphics interruption in the background keeps the run paused after return', t => {
  const h = game(t);
  h.click('go');
  h.setVisibility('hidden');
  h.loseContext();
  h.restoreContext();
  h.setVisibility('visible');
  assert.equal(h.run('hold'), true);
  assert.equal(h.element('pauseLabel').textContent, 'Play');
});

test('a failing first frame reports an error without claiming that the game is ready', t => {
  const h = game(t, { autoFrame: false });
  const error = new Error('Test draw failure');
  h.renderer.render = () => { throw error; };
  h.frame();
  assert.equal(h.readyCount, 0);
  assert.deepEqual(h.errors, [error]);
  assert.deepEqual(h.lifecycleEvents, ['error']);
  assert.equal(h.pendingFrames, 0);
  assert.equal(h.run('hold'), true);
});

test('fine spray droplets are capped, fall back into the sea and clear on restart', t => {
  const h = createGameHarness(); t.after(() => h.close());
  h.click('go');
  h.run('for(let i=0;i<DROP_MAX+500;i++)drops(S.x,2,S.y,1,3,0,1,.5,.05,5,0);');
  assert.equal(h.run('dN'), h.run('DROP_MAX'), 'never more droplets than the pool holds');
  h.run('for(let i=0;i<120;i++)updateDrops(1/60);');
  assert.equal(h.run('dN'), 0, 'droplets thrown up fall back into the water');
  h.run('drops(S.x,2,S.y,0,3,0,40,.5,.05,5,-5);updateDrops(1/60);');
  assert.ok(h.run('dGeo.instanceCount') > 0);
  h.run('reset();');
  assert.equal(h.run('dN'), 0);
  assert.equal(h.run('dGeo.instanceCount'), 0);
  assert.deepEqual(h.errors.map(String), []);
});

test('spray droplets never pass through or out of the hull below the deck', t => {
  const h = createGameHarness(); t.after(() => h.close());
  h.click('go');
  const inside = h.read(`(()=>{own.updateMatrixWorld(true);const c=Math.cos(S.psi),s=Math.sin(S.psi);
    for(let k=0;k<200;k++){const lx=(Math.random()*44-20)*SL,lz=(Math.random()-.5)*2;drops(own.position.x+lx*c-lz*s,1,own.position.z+lx*s+lz*c,(Math.random()-.5)*6,0,(Math.random()-.5)*6,1,0,.05,5,-9);}
    for(let i=0;i<3;i++)updateDrops(1/60);let n=0;
    for(let i=0;i<dN;i++){const o=i*DROP_W,rx=dS[o]-own.position.x,rz=dS[o+2]-own.position.z,lx=rx*c+rz*s,lz=-rx*s+rz*c,xl=lx/SL;
      if(xl>-24&&xl<20&&dS[o+1]<deckY&&Math.abs(lz)<HULL_WL(xl)*SB-.05)n++;}return n;})()`);
  assert.equal(inside, 0);
  assert.deepEqual(h.errors.map(String), []);
});

test('shared-map trip lengths set transit allowances without changing the elapsed clock', t => {
  const h = game(t);
  const results = h.read(`(() => {
    const rows=[];
    for(const id of ['super','ls','gow','standard102','luminance']){
      setShip(id);pick(0);start();
      const time=scoredLegTime(false), departure=scoredLegTime(true);
      const origin=[S.x,S.y], target=[slip.x,slip.y], clearance=BEAM/2+.6;
      const length=(from,to)=>{
        const route=planWaterRoute(from,to,navigationJunctions,navigationPolygons,clearance);
        if(!route.length)return null;
        const points=[from,...route];
        return route.reduce((distance,[x,y],i)=>
          distance+Math.hypot(x-points[i][0],y-points[i][1]),0);
      };
      const arrivalDistance=length(origin,target), departureDistance=length(target,departureGoal());
      const expectedTime=LV.par+arrivalDistance*KN/6;
      const expectedDeparture=120+Math.max(0,Math.min(departureDistance-70,300))*KN/6;
      S.t=200;finish(true);
      const score=+$('rScore').textContent, clock=$('rTime').textContent;
      pick(3);start();
      rows.push({time,departure,score,clock,expectedTime,expectedDeparture,mission:scoredLegTime(false),missionBase:LV.par,arrivalDistance,departureDistance});
    }
    return rows;
  })()`);
  assert.deepEqual(results.map(row => row.clock), Array(results.length).fill('3:20'));
  for (const row of results) {
    assert.ok(row.arrivalDistance > 0 && row.departureDistance > 0, 'the scored trip is navigable both ways');
    assert.ok(Math.abs(row.time-row.expectedTime) < 1e-7, 'arrival includes the routed transit');
    assert.ok(Math.abs(row.departure-row.expectedDeparture) < 1e-7, 'departure includes travel to the exit area');
    assert.equal(row.score, Math.round(100-Math.max(0,200-row.time)*.15));
    assert.ok(row.mission > row.missionBase, 'the mission clock allows its inshore transits');
  }
});

test('the departure score allowance is capped on long shared-map runs', t => {
  const h = game(t);
  const values = h.read(`(() => {
    pick(0);
    return [1000,1500].map(distance=>{
      layout={...layout,start:[slip.x+distance,slip.y,0]};
      return scoredLegTime(true);
    });
  })()`);
  const bound = 120 + 300*1.94384/6;
  assert.deepEqual(values, [bound,bound]);
});
