import assert from 'node:assert/strict';
import test from 'node:test';
import { createGameHarness } from './helpers/game-harness.mjs';

// The tender is just for fun: the mission card is hidden for it and picking the mission falls back to the first harbour.
test('tender has no mission', t => {
  const h = createGameHarness(); t.after(() => h.close());
  h.run("openMenu();setShip('super');pick(3);");
  assert.equal(h.read('lvI'), 3);
  h.run("setShip('tender');");
  assert.equal(h.read('lvI'), 0);
  assert.deepEqual(h.read("[...document.querySelectorAll('#berths .bc')].map(b=>b.hidden)"), [false, false, false, true, false, false]);
  h.run('pick(3);');
  assert.equal(h.read('lvI'), 0);
  assert.equal(h.read('stops'), null);
  h.run("setShip('ls');");
  assert.deepEqual(h.read("[...document.querySelectorAll('#berths .bc')].map(b=>b.hidden)"), [false, false, false, false, false, false]);
  assert.deepEqual(h.errors, []);
});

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
  h.run("start();obstacles=[];S.x=-500;S.y=300;S.psi=0;S.u=5;for(let i=0;i<60*6;i++){S.u=5;T+=1/60;updateTrail(1/60);}");
  assert.equal(h.read('Number.isFinite(S.trPsi)&&Number.isFinite(S.trU)'), true);
  assert.equal(h.read('trail.every(q=>Number.isFinite(q.psi)&&Number.isFinite(q.u))'), true);
  assert.equal(h.read('[...trailMesh.geometry.attributes.position.array].every(Number.isFinite)'), true);
  assert.deepEqual(h.errors, []);
});

test('Explore opens the whole mission harbour with no berth, mission or clock to beat', t => {
  const h = createGameHarness(); t.after(() => h.close());
  h.run("document.querySelector('#berths .bc.explore').click();");
  h.click('go');
  const r = h.read(`(()=>{S.lever=[.6,.6];S.gear=[1,1];for(let i=0;i<60*20;i++){T+=1/60;step(1/60);}return {explore,stops,state,done:S.done,name:$('bName').textContent,lvI,mission:!!LEVELS[lvI].mission,night:S.night||0};})()`);
  assert.equal(r.explore, true); assert.equal(r.stops, null); assert.equal(r.mission, true);
  assert.equal(r.state, 'play'); assert.equal(r.done, false); assert.equal(r.name, 'Explore'); assert.equal(r.night, 0);
  h.run("pick(0);");
  assert.equal(h.read('explore'), false);
  assert.deepEqual(h.errors.map(String), []);
});
