import assert from 'node:assert/strict';
import test from 'node:test';
import { createGameHarness } from './helpers/game-harness.mjs';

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
  onPeers([{id:'captain',ship:'gow',x,y,heading}]);
  h.frame();
  assert.equal(h.read("nearbyYachts.get('captain').mesh.scale.x"),86.01/50);
  assert.equal(h.read('obstacles.length'),obstacles);
  assert.equal(h.read('S.hits'),0,'a coincident remote hull creates no contact');
  onPeers([{id:'captain',ship:'gow',x:x+30,y,heading}]);
  h.advance(150);
  const eased=h.read("nearbyYachts.get('captain').mesh.position.x");
  assert.ok(eased>x&&eased<x+30,'remote snapshots ease between positions');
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
