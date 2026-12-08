import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { loadGowPreview } from '../src/gow-preview.js';
import { createGameHarness } from './helpers/game-harness.mjs';

test('a dockhand walks via the quay when sent from one finger to the other', t => {
  const h = createGameHarness();
  t.after(() => h.close());
  h.run('pick(2); start();');
  const result = h.read(`(() => {
    const pierPost = x => bollards.filter(post => post.dock.cx === x)
      .sort((a,b) => b.y-a.y)[0];
    const from = pierPost(110), to = pierPost(126);
    hands = [{x:from.x,y:from.y,post:from,route:[]}];
    sendHand(to);
    const hand = hands[0];
    let onQuay = false, offShore = 0;
    for (let tick=0; tick<60*45; tick++) {
      advanceDeckWork(1/60);
      const position = [hand.x,hand.y];
      const onLand = obstacles.some(o => o.kind==='land' && inside(position,o.p));
      onQuay ||= onLand;
      for (const [dx,dy] of [[0,0],[-.2,0],[.2,0],[0,-.2],[0,.2]]) {
        if (!obstacles.some(o => (o.kind==='land'||o.kind==='pier') && inside([hand.x+dx,hand.y+dy],o.p))) offShore++;
      }
    }
    sync3D(0);
    return {onQuay,offShore,arrived:Math.hypot(hand.x-to.x,hand.y-to.y)<1,
      figureOnPier:handF[0].visible && inside([handF[0].position.x,handF[0].position.z],to.dock.p),
      height:handF[0].position.y};
  })()`);
  assert.deepEqual(result, {onQuay:true, offShore:0, arrived:true, figureOnPier:true, height:1.2});
});

test('the yard crew and owner remain on the land surface during their walks', t => {
  const h = createGameHarness();
  t.after(() => h.close());
  const result = h.read(`(() => {
    pick(3);start();
    const onLand = figure => figure.visible && figure.position.y===1.6 && obstacles.some(o =>
      o.kind==='land' && inside([figure.position.x,figure.position.z],o.p));
    S.stage=1;setStop(1);S.svc=2;
    let yardSafe=true;
    for (let i=0;i<60;i++) {
      T=i/6;fxUpdate(0);
      yardSafe &&= yardCrew.every(onLand);
    }
    S.stage=2;setStop(2);S.svc=13.2;fxUpdate(0);
    return {yardSafe,ownerSafe:onLand(ownerF),ownerNearEdge:ownerF.position.z < -198};
  })()`);
  assert.deepEqual(result, {yardSafe:true, ownerSafe:true, ownerNearEdge:true});
});

async function localGowModel() {
  const originalFetch = globalThis.fetch;
  const browserPrimitives = {
    self: globalThis,
    createImageBitmap: async () => ({ width:128, height:128, close() {} }),
    ProgressEvent: class extends Event {
      constructor(type, details) { super(type); Object.assign(this, details); }
    },
    fetch: async (request, options) => {
      const url = new URL(request instanceof Request ? request.url : request);
      if (url.protocol === 'blob:') return originalFetch(request, options);
      if (url.protocol !== 'file:') throw new Error('The test loads only the local yacht model');
      const bytes = await readFile(url);
      return new Response(bytes, { headers:{'Content-Length':String(bytes.length)} });
    },
  };
  const previous = Object.fromEntries(Object.keys(browserPrimitives)
    .map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  try {
    Object.assign(globalThis, browserPrimitives);
    return await loadGowPreview();
  } finally {
    for (const [name, descriptor] of Object.entries(previous)) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  }
}

test('Gow-zilla crew stay on the imported deck during fender and anchor work', async t => {
  const model = await localGowModel();
  const h = createGameHarness();
  t.after(() => h.close());
  h.window.testGowModel = model;
  const result = h.read(`(() => {
    candidate=testGowModel;setShip('gow');pick(2);start();S.x=slip.x;S.y=slip.y;
    let offDeck=0, stepJumps=0, previous=[];
    const advance = seconds => {
      for(let tick=0;tick<60*seconds;tick++){
        S.t+=1/60;advanceDeckWork(1/60);updateBowCrew(true);
        previous=crew.map((person,i)=>{
          const {x,y,z}=person.position;
          const height=testGowModel.deckHeight(x,z);
          if (height===null||Math.abs(y-height-.014)>.001||[-.20,.20].some(d=>testGowModel.deckHeight(x,z+d)===null)) offDeck++;
          if (person.visible && previous[i]?.visible && Math.abs(y-previous[i].y)>.26) stepJumps++;
          return {y,visible:person.visible};
        });
      }
    };
    setFenders(3);advance(48);const deployed=S.fendN.slice();
    setFenders(0);advance(48);const stowed=S.fendN.slice();
    setAnchorSelection(2);dropAnchors();advance(8);
    const anchors=S.anchors.length,bowAtWork=crew[0].visible;
    lockAnchors();advance(8);
    const person=crew[1],foot=person.position.clone();
    const rejected=placeGowDeckhand(person,foot.x,BEAM,true,true)===false && person.position.equals(foot);
    return {offDeck,stepJumps,deployed,stowed,anchors,bowAtWork,bowReturned:!crew[0].visible,rejected};
  })()`);
  assert.deepEqual(result, {offDeck:0, stepJumps:0, deployed:[6,6], stowed:[0,0],
    anchors:2, bowAtWork:true, bowReturned:true, rejected:true});
});

test('quay contact follows Gow-zilla’s flare and grounding excludes rigged fenders', async t => {
  const model = await localGowModel();
  const h = createGameHarness();
  t.after(() => h.close());
  h.window.testGowModel = model;
  const result = h.read(`(() => {
    candidate=testGowModel;
    const grounding=[];
    for(const id of ['super','ls','gow']){
      setShip(id);start();Object.assign(S,{x:0,y:0,psi:0});
      const unrigged=JSON.stringify(ownPoly(false));
      S.fendN.fill(fenderStations().length);
      grounding.push(JSON.stringify(ownPoly(false))===unrigged);
    }
    S.fendN.fill(0);
    const hull=ownPoly(),waterline=ownPoly(false);
    const falseBowContact=[[40,3],[41,3],[41,4],[40,4]];
    const bowFlareContact=[[35,3.1],[36,3.1],[36,3.8],[35,3.8]];
    return {
      grounding,
      clearsUnderRake:!sat(hull,falseBowContact),
      contactsBowFlare:!!sat(hull,bowFlareContact),
      waterlineBow:Math.max(...waterline.map(([x])=>x)),
    };
  })()`);
  assert.deepEqual(result.grounding, [true,true,true]);
  assert.equal(result.clearsUnderRake, true);
  assert.equal(result.contactsBowFlare, true);
  assert.ok(Math.abs(result.waterlineBow - model.waterline.bow) < 1e-6);
});
