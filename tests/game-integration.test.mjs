import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createGameHarness } from './helpers/game-harness.mjs';

function game(t, options) {
  const harness = createGameHarness(options);
  t.after(() => harness.close());
  return harness;
}

test('the yacht selector lists the named yachts and the three sizes that share a hull and deckhouse', t => {
  const h = game(t);
  const selector = h.element('shipSel');
  assert.deepEqual([...selector.options].map(option => [option.value, option.textContent]), [
    ['super', '50 m · 500 t'],
    ['ls', '74 m · 1,500 t'],
    ['standard102', '102 m · 3,350 t'],
    ['gow', 'M/Y Gow-zilla · 86.01 m · 2,150 t'],
    ['luminance', 'M/Y Big Bertha · 138.8 m · 8,100 t'],
  ]);
  const bodyMeshes = 'ownModel.children.filter(mesh=>mesh.isMesh&&!mesh.name.startsWith("Thruster tunnel ")).map(mesh=>mesh.geometry.uuid)';
  const baseMeshes = h.read(bodyMeshes);
  for (const [id, length, beam, mass, hasSternThruster] of [
    ['super', 50, 9.4, 500e3, false],
    ['ls', 74, 12.6, 1.5e6, true],
    ['standard102', 102, 15.6, 3.35e6, true],
  ]) {
    h.select('shipSel', id);
    h.frame();
    assert.deepEqual(h.read('[LEN,BEAM,SHIPS[shipId].m]'), [length, beam, mass]);
    assert.deepEqual(h.read('ownModel.scale.toArray()'), [length / 50, length / 50, beam / 9.4]);
    assert.deepEqual(h.read(bodyMeshes), baseMeshes);
    assert.equal(selector.value, id);
    assert.equal(h.element('sternThrRow').hidden, !hasSternThruster);
  }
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

test('all yachts and four harbours build, simulate and reset with real Three.js objects', t => {
  assert.equal(THREE.REVISION, '187');
  const h = game(t);
  assert.equal(h.readyCount, 1);
  for (const ship of ['super', 'ls', 'gow']) {
    h.run(`openMenu();setShip(${JSON.stringify(ship)});`);
    for (let level = 0; level < 4; level++) {
      const label = `${ship}, harbour ${level}`;
      h.run(`pick(${level});`);
      h.click('go');
      h.run('S.lever[0]=1;S.lever[1]=.7;S.rud=9;S.thr=.3;');
      h.advance(250, 1000 / 30);
      assert.ok(Math.abs(h.run('S.t') - .25) < 1e-9, `${label}: fixed simulation advances`);
      finiteScene(h, label);
      h.run('reset();');
      assert.deepEqual(h.read('[S.x,S.y,S.psi]'), h.read('LV.mission?[MISSION_A[0],MISSION_A[1],MISSION_A[2]*D2R]:[LV.start[0]*GEO,LV.start[1]*GEO,LV.start[2]*D2R]'), `${label}: restart location`);
      assert.deepEqual(h.read('[S.t,S.u,S.v,S.r,parts.length]'), [0, 0, 0, 0, 0], `${label}: reset state`);
      h.run('openMenu();');
    }
  }
  assert.equal(h.readyCount, 1, 'rebuilds do not announce a second application boot');
  assert.equal(h.fetchCalls.length, 0, 'local tests never touch the public play counter');
  assert.ok(h.renderer.shaderIncludes.has('colorspace_fragment'), 'custom colour shader uses the current chunk');
  assert.equal(h.renderer.shaderIncludes.has('encodings_fragment'), false);
});

test('rebuilding vessels and harbours disposes owned resources and keeps shared assets alive', t => {
  const h = game(t);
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
      }
    }
    h.run("setShip('super');pick(0);invalidateFrame();");
    h.frame();
    if (cycle === 0) warmed = counts();
    else assert.deepEqual(counts(), warmed, 'tracked scene resource counts stay bounded after a full rebuild cycle');
  }
  assert.equal(sharedDisposals, 0, 'cached model geometry and materials remain available for later vessels');
  for (const kind of ['geometries', 'materials', 'instances']) {
    assert.ok(h.renderer.disposals[kind] > 0, `${kind}: outgoing resources emit disposal events`);
  }
  finiteScene(h, 'rebuilt harbour');
});

test('the 102 m yacht fits the berths and can reverse clear of the shipyard', t => {
  const h = game(t);
  const result = h.read(`(() => {
    setShip('standard102');
    const obstructed = (x,y,heading) => {
      const hull = poly(x,y,heading,LEN,BEAM);
      return obstacles.some(o=>sat(hull,o.p)) || hull.some(([hx,hy]) =>
        reefD(hx,hy) >= 0 || LAND.some(ridge=>ridge.on(Math.atan2(hy,hx),Math.hypot(hx,hy))));
    };
    const blocked = [];
    for(let i=0;i<LEVELS.length;i++){
      if(LEVELS[i].pier66)continue;
      pick(i);
      if(obstructed(S.x,S.y,S.psi))blocked.push(LV.name+' start');
      for(const stop of stops || [{name:LV.name,slip}]){
        const berth = stop.slip;
        if(obstructed(berth.x,berth.y,berth.h))blocked.push(stop.name+' berth');
        if(stop.yardExit){
          const clearX = stop.yardExit.x*GEO+LEN/2;
          for(let x=berth.x;x<=clearX;x+=2){
            if(obstructed(x,berth.y,berth.h)){blocked.push('Shipyard exit');break;}
          }
        }
      }
    }
    const island = obstacles.find(o=>o.kind==='isle');
    const islandPoints = [[island.cx,island.cy],...island.p];
    return {blocked,islandInWater:islandPoints.every(([x,y])=>reefD(x,y)<0
      &&LAND.every(ridge=>!ridge.on(Math.atan2(y,x),Math.hypot(x,y))))};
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

test('larger harbour routes receive a transit allowance without changing the elapsed clock', t => {
  const h = game(t);
  const results = h.read(`(() => {
    const rows=[];
    for(const id of ['super','ls','gow']){
      setShip(id);pick(0);start();
      const time=scoredLegTime(false), departure=scoredLegTime(true);
      S.t=200;finish(true);
      const score=+$('rScore').textContent, clock=$('rTime').textContent;
      pick(3);start();
      rows.push({time,departure,score,clock,mission:scoredLegTime(false)});
    }
    return rows;
  })()`);
  assert.deepEqual(results.map(row => row.clock), ['3:20','3:20','3:20']);
  assert.equal(results[0].time, 170);
  assert.equal(results[0].departure, 120);
  assert.equal(results[0].mission, 1600);
  assert.equal(results[0].score, 96);
  assert.equal(results[2].score, 100);
  for(const field of ['time','departure','mission']){
    assert.ok(results[0][field] < results[1][field] && results[1][field] < results[2][field], field);
  }
});

test('departure allowance stops growing once the exit is beyond the scoring boundary', t => {
  const h = game(t);
  const allowances = h.read(`['super','ls','gow'].map(id=>{
    setShip(id);pick(2);start();
    // Use a distant exit to exercise the cap regardless of where the route starts in the harbour.
    LV={...LV,start:[LV.slip.x+350,LV.slip.y,0]};
    return scoredLegTime(true);
  })`);
  assert.equal(allowances[0],120);
  assert.equal(allowances[1],allowances[2]);
  assert.ok(allowances[2]>126&&allowances[2]<130, JSON.stringify(allowances));
});
