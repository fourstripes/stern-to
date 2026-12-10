import assert from 'node:assert/strict';
import test from 'node:test';
import { createGameHarness } from './helpers/game-harness.mjs';
import { localZiggyModel } from './helpers/local-ziggy-model.mjs';

const settle = () => new Promise(resolve => setImmediate(resolve));

test('the internal Ziggy selection can retry and stays cached across yacht changes', async t => {
  const model = await localZiggyModel();
  let tries = 0, finishLoading;
  const h = createGameHarness({
    loadZiggyModel() {
      tries++;
      if (tries === 1) throw new Error('test network error');
      return new Promise(resolve => { finishLoading = resolve; });
    },
  });
  t.after(() => h.close());
  const select = id => id === 'ziggy' ? h.run("chooseShip('ziggy')") : h.select('shipSel', id);
  const selector = h.element('shipSel');
  assert.equal(selector.querySelector('option[value="ziggy"]'), null);
  assert.equal(tries, 0);
  select('ziggy');
  assert.equal(h.element('go').disabled, true);
  await settle();
  assert.match(h.element('spec').textContent, /select it to retry/i);
  assert.equal(h.element('go').disabled, false);
  assert.equal(h.read('shipId'), 'super');

  select('ziggy');
  await settle();
  select('ls');
  finishLoading(model);
  await settle();
  assert.equal(h.read('shipId'), 'ls');
  assert.equal(selector.value, 'ls');

  select('ziggy');
  assert.equal(h.read('shipId'), 'ziggy');
  assert.equal(selector.value, '');
  h.click('go');
  h.frame();
  assert.equal(h.read('ownModel.name'), 'Project Ziggy · 102 m exterior');
  assert.equal(h.element('sternThrRow').hidden, false);
  assert.equal(h.read('physics.thrusterArm'), 33.5);
  select('super');
  assert.equal(model.group.parent, null);
  select('ziggy');
  assert.equal(h.read('ownModel===importedModels.get("ziggy").group'), true);
  assert.equal(tries, 2);
  assert.deepEqual(h.errors, []);
});

test('Ziggy crew deploy both sets of fenders and work the anchors on the imported deck', async t => {
  const h = createGameHarness();
  t.after(() => h.close());
  h.window.testZiggyModel = await localZiggyModel();
  const result = h.read(`(() => {
    importedModels.set('ziggy',testZiggyModel);
    setShip('ziggy');pick(2);start();S.x=slip.x;S.y=slip.y;
    let offDeck=0;
    const advance = seconds => {
      for(let tick=0;tick<60*seconds;tick++){
        S.t+=1/60;advanceDeckWork(1/60);updateBowCrew(true);
        for(const person of crew) {
          if(!person.visible)continue;
          const {x,y,z}=person.position,height=testZiggyModel.deckHeight(x,z);
          if(height===null||Math.abs(y-height-.014)>.001)offDeck++;
        }
      }
    };
    setFenders(3);advance(48);const deployed=S.fendN.slice();
    setFenders(0);advance(48);const stowed=S.fendN.slice();
    setAnchorSelection(2);dropAnchors();advance(8);
    return {offDeck,deployed,stowed,anchors:S.anchors.length,bowAtWork:crew[0].visible};
  })()`);
  assert.deepEqual(result, {offDeck:0,deployed:[6,6],stowed:[0,0],anchors:2,bowAtWork:true});
});
