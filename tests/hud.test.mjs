import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameHarness } from './helpers/game-harness.mjs';

test('SOG shows combined surge, sway and tide in knots, including when drifting or astern', t => {
  const h = createGameHarness();
  t.after(() => h.close());
  h.click('go');
  const speed = h.element('iSpd');
  function update(statement) {
    h.run(`${statement}; hudLast=-Infinity; hud();`);
    return speed.firstChild.nodeValue;
  }
  assert.equal(update('worldEdge=true; tideV=1; Object.assign(S,{x:0,y:southY(920),u:3,v:3,psi:0})'), '9.7');
  assert.equal(update('S.u=S.v=0'), '1.9');
  assert.equal(update('tideV=0; S.u=-2'), '3.9');
  assert.equal(speed.lastChild.textContent, 'kn');
});

test('the current harbour advisory flags overspeed without changing the SOG reading', t => {
  const h=createGameHarness({width:390,height:844});
  t.after(()=>h.close());
  h.click('exploreMode');h.click('go');
  h.run(`Object.assign(S,{x:12,y:474,u:7.5,v:0});tideV=0;
    navCache.check=0;updateNavigation();hudLast=-Infinity;hud();`);
  const speed=h.element('iSpd');
  assert.equal(speed.firstChild.nodeValue,'14.6');
  assert.ok(speed.hasAttribute('data-over-limit'));
  assert.match(speed.title,/6 kn harbour advisory/);
  h.run('S.y=2000;hudLast=-Infinity;hud();');
  assert.ok(!speed.hasAttribute('data-over-limit'));
  assert.equal(speed.firstChild.nodeValue,'14.6');
});

test('steady helm and mooring readouts only announce changed values', t => {
  const h = createGameHarness();
  t.after(() => h.close());
  h.click('go');
  h.run('hudLast=-Infinity;hud();');
  const observer = new h.window.MutationObserver(() => {});
  t.after(() => observer.disconnect());
  observer.observe(h.element('app'),{
    subtree:true, characterData:true, attributes:true,
    attributeFilter:['aria-label','aria-pressed','aria-valuenow','aria-valuetext'],
  });
  h.run('hudLast=-Infinity;hud();');
  assert.deepEqual(observer.takeRecords(),[]);
  h.run("S.anchors.push({side:-1,L0:25,held:true,drag:true});hudLast=-Infinity;hud();");
  assert.equal(h.element('anchorsStatus').textContent,'Dragging');
  assert.ok(observer.takeRecords().some(mutation => mutation.attributeName === 'aria-label'));
  h.run('hudLast=-Infinity;hud();');
  assert.deepEqual(observer.takeRecords(),[]);
});
