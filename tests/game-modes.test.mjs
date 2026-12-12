import assert from 'node:assert/strict';
import test from 'node:test';
import { createGameHarness } from './helpers/game-harness.mjs';
import { localGowModel } from './helpers/local-gow-model.mjs';

// Graphics setting: Auto by default, cycles through fixed High, Medium and Low levels, and is remembered.
test('graphics setting cycles and holds a fixed water level', t => {
  const h = createGameHarness(); t.after(() => h.close());
  assert.equal(h.element('gfxBtn').textContent, 'Graphics · Auto');
  h.click('gfxBtn'); assert.equal(h.element('gfxBtn').textContent, 'Graphics · High');
  assert.equal(h.read('waterTier.segments'), h.read('waterQuality(false,false).segments'));
  h.click('gfxBtn'); h.click('gfxBtn'); assert.equal(h.element('gfxBtn').textContent, 'Graphics · Low');
  assert.equal(h.read('waterTier.segments'), h.read('waterQuality(true,true).segments'));
  assert.equal(h.read('U.uLow.value'), 1);
  assert.equal(h.window.localStorage.getItem('sternto-gfx'), 'low');
  h.click('gfxBtn'); assert.equal(h.element('gfxBtn').textContent, 'Graphics · Auto');
  assert.deepEqual(h.errors, []);
});

// Restarting on the spot must not poison the wake trail: its smoothed heading and speed stay finite and it keeps drawing.
test('wake trail survives a restart in place', t => {
  const h = createGameHarness(); t.after(() => h.close());
  h.run("openMenu();setShip('super');pick(0);start();obstacles=[];S.x=-500;S.y=300;S.psi=0;S.u=5;");
  h.run('for(let i=0;i<60*6;i++){S.u=5;T+=1/60;updateTrail(1/60);}');
  assert.ok(h.read('trail.length') > 10);
  const activeTrack = h.read(`(() => {
    const {drawRange,index}=trailMesh.geometry;
    const rows=Array.from(index.array.subarray(drawRange.start,drawRange.count), vertex=>Math.floor(vertex/2)%TR_N);
    return {count:drawRange.count,expected:(trail.length-1)*TR_STRIPS*6,lastRow:Math.max(...rows),latest:trail.length-1};
  })()`);
  assert.equal(activeTrack.count, activeTrack.expected);
  assert.equal(activeTrack.lastRow, activeTrack.latest);
  h.run("start();obstacles=[];S.x=-500;S.y=300;S.psi=0;S.u=S.washK=0;T+=TR_DT;updateTrail(TR_DT);T+=TR_DT;updateTrail(TR_DT);");
  assert.equal(h.read('trail.length'), 2, 'a stationary restart records new track samples');
  assert.equal(h.read('trailMesh.geometry.drawRange.count'), 0);
  assert.equal(h.read('trailFoam.visible'), false);
  h.run('for(let i=0;i<60*6;i++){S.u=5;T+=1/60;updateTrail(1/60);}');
  assert.ok(h.read('trailMesh.geometry.drawRange.count') > 0, 'getting underway restores the ribbon');
  assert.equal(h.read('Number.isFinite(S.trPsi)&&Number.isFinite(S.trU)'), true);
  assert.equal(h.read('trail.every(q=>Number.isFinite(q.psi)&&Number.isFinite(q.u))'), true);
  assert.equal(h.read('[...trailMesh.geometry.attributes.position.array].every(Number.isFinite)'), true);
  assert.deepEqual(h.errors, []);
});

test('Explore opens Fort Lauderdale with a berth and no mission or clock to beat', t => {
  const h = createGameHarness(); t.after(() => h.close());
  h.click('exploreMode');
  h.click('go');
  const r = h.read(`(()=>{S.lever=[.6,.6];S.gear=[1,1];for(let i=0;i<60*20;i++){T+=1/60;step(1/60);}return {explore,stops,state,done:S.done,name:$('bName').textContent,lvI,mission:!!LEVELS[lvI].mission,night:S.night||0};})()`);
  assert.equal(r.explore, true); assert.equal(r.stops, null); assert.equal(r.mission, true);
  assert.equal(r.state, 'play'); assert.equal(r.done, false); assert.equal(r.name, 'Explore'); assert.equal(r.night, 0);
  h.select('challengeSel', 0);
  assert.equal(h.read('explore'), false);
  assert.deepEqual(h.errors.map(String), []);
});

test('selecting Big Bertha switches to free cruising and restores docking choices on smaller yachts', t => {
  let getPose;
  const h = createGameHarness({ onSharedHarbourMode(active, pose) { if (active) getPose = pose; } });
  t.after(() => h.close());
  const hidden = id => Boolean(h.element(id).closest('[hidden]'));
  const unavailable = id => hidden(id) || h.element(id).disabled;

  h.click('missionMode');
  h.click('go');
  h.frame();
  assert.equal(hidden('missionGuidance'), false);
  h.click('menuBtn');
  h.click('#mStart [data-k="2"]');
  h.select('shipSel', 'luminance');
  assert.deepEqual(h.read('[shipId, explore, stops]'), ['luminance', true, null]);
  assert.equal(h.element('exploreMode').getAttribute('aria-pressed'), 'true');
  for (const id of ['challengeSel', 'missionMode', 'mStart', 'exploreDestinationField']) {
    assert.ok(unavailable(id), `${id} is unavailable for Big Bertha`);
  }
  assert.ok(hidden('missionGuidance'), 'switching yachts clears the previous objective before rendering');
  h.select('challengeSel', 'pier66-departure');
  h.click('missionMode');
  assert.deepEqual(h.read('[explore, stops]'), [true, null], 'stale menu actions cannot select a timed challenge');

  h.click('go');
  h.frame();
  assert.deepEqual(h.read('[state, explore, stops, S.done]'), ['play', true, null, false]);
  assert.equal(getPose().ship, 'luminance', 'free cruising keeps shared harbour presence');
  for (const id of ['navA', 'distanceLabel', 'missionGuidance', 'ptr', 'secureBtn']) {
    assert.ok(hidden(id), `${id} shows no docking objective during free cruising`);
  }
  assert.equal(h.read('slipG.visible'), false, 'the cruise has no marked berth');
  for (const [control, panel] of [['anchorsT', 'anchorBody'], ['linesT', 'lnBody'], ['fendersT', 'fenderBody']]) {
    h.click(control);
    assert.equal(h.element(panel).hidden, false, `${control} is still available`);
  }
  const [x, y] = h.read('[S.x,S.y]');
  h.run('tideV=env.wk=env.sh=0;setWaves();S.lever=[1,1];for(let i=0;i<360;i++){T+=FIXED_STEP;step(FIXED_STEP);}');
  assert.ok(h.read(`Math.hypot(S.x-(${x}),S.y-(${y}))`) > .5, 'Big Bertha can get underway in free cruising');
  assert.equal(h.read('S.hits'), 0, 'the launch has water ahead');

  h.click('menuBtn');
  h.click('resume');
  assert.deepEqual(h.read('[state, explore, stops]'), ['play', true, null]);
  h.click('menuBtn');
  h.select('shipSel', 'standard102');
  assert.ok(!unavailable('challengeSel') && !unavailable('missionMode'));
  h.click('exploreMode');
  assert.ok(!hidden('exploreDestinationField'), 'smaller yachts can still choose guest berths');
  h.select('challengeSel', '6');
  assert.equal(h.read('LV.role'), 'yard');
  h.click('missionMode');
  assert.equal(h.read('stops.length'), 4);
  assert.deepEqual(h.errors, []);
});

test('Explore and timed challenges share remote yacht presence without affecting local control', t => {
  let mode, getPose, onPeers;
  const h=createGameHarness({onSharedHarbourMode(active,pose,peers){
    mode=active;getPose=pose;onPeers=peers;
    if(!active)onPeers([]);
  }});
  t.after(()=>h.close());
  h.click('exploreMode');h.click('go');
  assert.equal(mode,true);
  const {ship,x,y,heading}=getPose();
  assert.equal(ship,'super');
  assert.deepEqual([x,y,heading],h.read('[S.x,S.y,S.psi]'));
  const obstacles=h.read('obstacles.length');
  onPeers([{id:'captain',ship:'ls',x,y,heading}]);
  h.frame();
  assert.equal(h.read("nearbyYachts.get('captain').mesh.visible"),false);
  assert.equal(h.read('obstacles.length'),obstacles);
  assert.equal(h.read('S.hits'),0,'a coincident remote hull creates no contact');
  onPeers([{id:'captain',ship:'ls',x:x+45,y,heading}]);
  h.advance(150);
  const eased=h.read("nearbyYachts.get('captain').x");
  assert.ok(eased>x&&eased<x+45,'remote snapshots ease between positions even behind an overlapping hull');
  h.advance(1000);
  assert.equal(h.read("nearbyYachts.get('captain').mesh.visible"),true);
  assert.equal(h.read("nearbyYachts.get('captain').hull.scale.x"),74/50);
  h.click('menuBtn');
  assert.equal(mode,false);
  assert.equal(h.read('nearbyYachts.size'),0);

  h.select('challengeSel', 0);
  h.click('go');
  assert.equal(h.read('explore'), false);
  assert.equal(mode, true, 'timed challenges join the same harbour while under way');
  const timed = getPose();
  assert.equal(timed.ship, 'super');
  assert.deepEqual([timed.x,timed.y,timed.heading],h.read('[S.x,S.y,S.psi]'));
  assert.deepEqual(h.errors,[]);

});

test('Cast off waits for a yacht slot and a rejected player can choose another yacht', async t=>{
  const attempts=[];
  const h=createGameHarness({claimSharedYacht(ship){
    const {promise,resolve}=Promise.withResolvers();attempts.push({ship,resolve});return promise;
  }});
  t.after(()=>h.close());
  h.click('go');h.click('go');
  assert.equal(h.read('state'),'menu');
  assert.deepEqual(attempts.map(a=>a.ship),['super']);
  assert.equal(h.element('shipSel').disabled,true);
  attempts[0].resolve('taken');await h.flush();
  assert.match(h.element('spec').textContent,/50 m yacht is in use/);
  assert.equal(h.document.activeElement,h.element('shipSel'));
  h.select('shipSel','ls');h.click('go');
  assert.equal(attempts[1].ship,'ls');
  attempts[1].resolve('ready');await h.flush();
  assert.equal(h.read('state'),'play');
  assert.equal(h.element('menu').hidden,true);
});

test('a voyage retains its slot through pause and results and reclaims it after returning to the tab', async t=>{
  const attempts=[];let active;
  const h=createGameHarness({
    claimSharedYacht(ship,_pose,_peers,onLost){
      const {promise,resolve}=Promise.withResolvers();attempts.push({ship,resolve,onLost});return promise;
    },
    onSharedHarbourMode(value){active=value;}
  });
  t.after(()=>h.close());
  h.click('go');attempts[0].resolve('ready');await h.flush();
  h.click('pauseBtn');assert.equal(active,true);
  h.click('pauseBtn');
  h.run("$('result').hidden=false;syncPlayerPresence()");assert.equal(active,true);
  h.run("$('result').hidden=true;syncPlayerPresence()");
  h.setVisibility('hidden');assert.equal(active,false);
  h.setVisibility('visible');assert.equal(h.read('hold'),true);
  attempts[1].resolve('ready');await h.flush();
  assert.equal(h.read('hold'),false);
  attempts[1].onLost();
  assert.equal(h.read('state'),'menu');
  assert.match(h.element('spec').textContent,/Harbour connection unavailable/);
  h.click('resume');assert.equal(h.read('state'),'menu');
  h.setVisibility('hidden');attempts[2].resolve('ready');await h.flush();
  h.setVisibility('visible');
  assert.equal(h.read('state'),'menu','admission received after leaving cannot launch the yacht');
});

test('coincident players at Pier 66 cannot draw through the local yacht or stack other peers', async t=>{
  const model=await localGowModel();
  const h=createGameHarness({width:393,height:760});t.after(()=>h.close());
  h.window.testGow=model;
  h.run(`importedModels.set('gow',testGow);setShip('gow');pick(5);start()`);
  const peer=id=>({id,ship:'gow',...h.read('({x:S.x,y:S.y,heading:S.psi})')});
  h.window.testPeers=[peer('one'),peer('two')];
  h.run('showNearbyYachts(testPeers)');h.frame();
  assert.equal(h.read('ownModel===testGow.group'),true);
  assert.deepEqual(h.read('Array.from(nearbyYachts.values(), yacht=>yacht.mesh.visible)'),[false,false]);

  h.run(`for(const peer of testPeers){
    peer.x+=28*Math.sin(peer.heading);peer.y-=28*Math.cos(peer.heading);
  } showNearbyYachts(testPeers);drawNearbyYachts(1)`);
  assert.deepEqual(h.read('Array.from(nearbyYachts.values(), yacht=>yacht.mesh.visible)'),[true,false]);
  assert.deepEqual(h.read(`(() => {
    const peer=nearbyYachts.get('one');
    return [peer.hull.name,peer.hull.scale.toArray(),peer.hull.children[0].geometry===ownModel.children[0].geometry,
      peer.hull.children[0].material===ownModel.children[0].material];
  })()`),[model.group.name,[1,1,1],true,true]);

  let geometryDisposed=false;
  const geometry=model.group.children[0].geometry;
  geometry.addEventListener('dispose',()=>{geometryDisposed=true;});
  h.run('showNearbyYachts([])');
  assert.equal(geometryDisposed,false);
  assert.equal(h.read('ownModel.parent===own'),true);
  assert.deepEqual(h.errors,[]);
});

test('named remote yachts use the shared asset load and keep the local selector available', async t=>{
  const model=await localGowModel();
  let pending,requests=0;
  const h=createGameHarness({loadGowModel(){requests++;return new Promise(resolve=>{pending=resolve;});}});
  t.after(()=>h.close());h.click('go');h.frame();
  h.run(`showNearbyYachts([{id:'one',ship:'gow',x:S.x+180,y:S.y,heading:S.psi}]);drawNearbyYachts(1)`);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(requests,1);
  assert.equal(h.element('go').disabled,false);
  assert.equal(h.read("nearbyYachts.get('one').hull"),null,'no generic exterior is shown while loading');
  pending(model);await new Promise(resolve=>setImmediate(resolve));
  h.run('drawNearbyYachts(1)');
  assert.equal(h.read("nearbyYachts.get('one').hull.name"),model.group.name);
  h.click('menuBtn');h.select('shipSel','gow');
  assert.equal(requests,1);
  assert.equal(h.read('ownModel===importedModels.get("gow").group'),true);
});
