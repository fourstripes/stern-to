import assert from 'node:assert/strict';
import test from 'node:test';
import { createGameHarness } from './helpers/game-harness.mjs';

test('only a loaded chain running under a fast hull can add damage above the scrape cap', t => {
  const h = createGameHarness(); t.after(() => h.close());
  h.click('go');
  const result = h.read(`(() => {
    function trial(speed, length) {
      reset(); state = 'play'; obstacles = []; worldEdge = false; env.wk = env.sh = 0;
      Object.assign(S, {x: 0, y: 0, psi: 0, u: speed, v: 0, r: 0, damage: 55});
      const anchor = {side: 0, x: 0, y: 0, L0: length, held: true, paying: false, set: true};
      S.anchors = [anchor];
      step(1/60);
      return {damage: S.damage, load: anchor.load};
    }
    return {tight: trial(5, 18), loose: trial(5, 40), slow: trial(.4, 18)};
  })()`);
  assert.ok(result.tight.load > .5 && result.tight.damage > 55);
  assert.deepEqual(result.loose, {damage: 55, load: 0});
  assert.equal(result.slow.damage, 55);
});

// The row is a Med moor: the arrow leads to a drop zone ahead of the berth, the chain runs out with her as she backs in,
// and two anchors holding ahead score best; the other harbours have no zone.
test('the row guides to a drop zone, pays chain out while backing in and rewards two anchors', t => {
  const h = createGameHarness(); t.after(() => h.close());
  h.run("openMenu();setShip('super');pick(1);state='play';obstacles=[];env.wk=env.sh=0;updateNavigation(0);");
  const zone = h.read('medZone()');
  assert.ok(zone && zone.r > 10, 'a drop zone exists');
  assert.deepEqual(h.read('navCache.finalTarget'), [zone.x, zone.y], 'the arrow leads to the zone first');
  h.run('S.x=medZone().x;S.y=medZone().y;S.psi=slip.h;S.u=S.v=S.r=0;S.anchSel=2;dropAnchors();S.bowX=23.2;advanceDeckWork(1/60);');
  assert.deepEqual(h.read("S.anchors.map(a=>a.med)"), [true, true]);
  h.run('for(let i=0;i<60*12;i++)step(1/60);');
  const held = h.read('S.anchors.map(a=>a.L0)');
  h.run('for(let i=0;i<60*90&&Math.hypot(S.x-slip.x,S.y-slip.y)>2;i++){S.lever=[-.32,-.32];S.psi=slip.h;S.r=0;S.v=0;step(1/60);}');
  const out = h.read('S.anchors.map(a=>a.L0)');
  assert.ok(out[0] > held[0] + 30, `chain ran out with her (${held[0].toFixed(1)} -> ${out[0].toFixed(1)} m)`);
  assert.ok(h.read('Math.hypot(S.x-slip.x,S.y-slip.y)') < 3, 'she reached the berth');
  h.run('for(let i=0;i<60*4;i++){S.lever=[0,0];S.u*=.9;S.psi=slip.h;S.r=0;S.v=0;step(1/60);}');
  assert.deepEqual(h.read('S.anchors.map(a=>a.paying)'), [true, true], 'the chain keeps paying out until Lock');
  h.run('lockAnchors();S.u=S.v=S.r=0;mooredStart();for(let i=0;i<60*12;i++)step(1/60);hud();');
  assert.equal(h.read('S.done'), false, 'made fast, she stays on the berth until All secure');
  assert.equal(h.read('S.secureReady'), true);assert.equal(h.element('secureBtn').hidden, false);
  h.click('secureBtn');
  assert.equal(h.read('S.done'), true);
  assert.equal(h.read('medAnchors()'), 2);
  assert.equal(h.element('rScore').textContent, '100');
  assert.match(h.element('rText').textContent, /Med moor/);
  /* the stern quarter lines cross: each leads to a bollard on the opposite side of her centreline */
  const cross = h.read("lines.filter(l=>l.kind===-1&&l.state==='fast').map(l=>{const la=-(l.bol.x-S.x)*Math.sin(S.psi)+(l.bol.y-S.y)*Math.cos(S.psi);return [Math.sign(l.b),Math.sign(la),l.cross];})");
  assert.equal(cross.length, 2);
  for (const [side, bollardSide, crossed] of cross) { assert.equal(bollardSide, -side); assert.equal(crossed, true); }
  h.run("setShip('super');pick(0);");assert.equal(h.read('medZone()'), null);
  assert.deepEqual(h.errors, []);
});
