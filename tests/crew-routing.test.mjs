import assert from 'node:assert/strict';
import test from 'node:test';
import { localGowModel } from './helpers/local-gow-model.mjs';
import { createGameHarness } from './helpers/game-harness.mjs';

test('a dockhand walks via the marina headwalk when sent from one finger to the other', t => {
  const h = createGameHarness();
  t.after(() => h.close());
  h.run('pick(2); start();');
  const result = h.read(`(() => {
    const pierPost = side => bollards.filter(post => post.dock.kind==='pier' &&
      (post.dock.cx-slip.x)*side>0 && post.dock.p[0][1]<=slip.y && post.dock.p[2][1]>=slip.y)
      .sort((a,b) => Math.abs(a.dock.cx-slip.x)-Math.abs(b.dock.cx-slip.x) ||
        Math.abs(a.y-slip.y)-Math.abs(b.y-slip.y))[0];
    const from = pierPost(-1), to = pierPost(1);
    const headwalkY = Math.max(...from.dock.p.map(([, y]) => y), ...to.dock.p.map(([, y]) => y)) + 1;
    const headwalk = obstacles.find(o => o.kind==='pier' &&
      inside([from.x,headwalkY],o.p) && inside([to.x,headwalkY],o.p));
    hands = [{x:from.x,y:from.y,post:from,route:[]}];
    sendHand(to);
    const hand = hands[0];
    let onHeadwalk = false, offShore = 0;
    for (let tick=0; tick<60*45; tick++) {
      advanceDeckWork(1/60);
      const position = [hand.x,hand.y];
      onHeadwalk ||= !!headwalk && inside(position,headwalk.p);
      for (const [dx,dy] of [[0,0],[-.2,0],[.2,0],[0,-.2],[0,.2]]) {
        if (!obstacles.some(o => (o.kind==='land'||o.kind==='pier') && inside([hand.x+dx,hand.y+dy],o.p))) offShore++;
      }
    }
    sync3D(0);
    return {onHeadwalk,offShore,arrived:Math.hypot(hand.x-to.x,hand.y-to.y)<1,
      figureOnPier:handF[0].visible && inside([handF[0].position.x,handF[0].position.z],to.dock.p),
      height:handF[0].position.y};
  })()`);
  assert.deepEqual(result, {onHeadwalk:true, offShore:0, arrived:true, figureOnPier:true, height:1.2});
});

test('the yard crew and owner stay on the quay and pier surfaces during their walks', t => {
  const h = createGameHarness();
  t.after(() => h.close());
  const result = h.read(`(() => {
    pick(3);start();
    const onShore = figure => {
      const {x,y,z}=figure.position, area=shoreCrewArea(x,z);
      return figure.visible && !!area && Math.abs(y-area.height)<.001;
    };
    S.stage=1;setStop(1);S.svc=2;
    let yardSafe=true;
    for (let i=0;i<60;i++) {
      T=i/6;fxUpdate(0);
      yardSafe &&= yardCrew.every(onShore);
    }
    S.stage=2;setStop(2);S.svc=13.2;fxUpdate(0);
    const stern=[slip.x-Math.cos(slip.h)*LEN/2,slip.y-Math.sin(slip.h)*LEN/2];
    return {yardSafe,ownerSafe:onShore(ownerF),
      ownerNearEdge:Math.hypot(ownerF.position.x-stern[0],ownerF.position.z-stern[1])<10};
  })()`);
  assert.deepEqual(result, {yardSafe:true, ownerSafe:true, ownerNearEdge:true});
});

test('Gow-zilla crew stay on the imported deck during fender and anchor work', async t => {
  const model = await localGowModel();
  const h = createGameHarness();
  t.after(() => h.close());
  h.window.testGowModel = model;
  const result = h.read(`(() => {
    importedModels.set('gow',testGowModel);setShip('gow');pick(2);start();S.x=slip.x;S.y=slip.y;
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
    const rejected=placeImportedDeckhand(person,foot.x,BEAM,true,true)===false && person.position.equals(foot);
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
    importedModels.set('gow',testGowModel);
    const grounding=[];
    for(const id of ['super','ls','gow']){
      setShip(id);start();Object.assign(S,{x:0,y:0,psi:0});
      const unrigged=JSON.stringify(ownPoly(false));
      S.fendN.fill(fenderStations().length);
      grounding.push(JSON.stringify(ownPoly(false))===unrigged);
    }
    S.fendN.fill(0);
    const hull=ownPoly(),waterline=ownPoly(false);
    const bowX=testGowModel.waterline.bow, testStation=bowX-2.6;
    const falseBowContact=[[bowX+1.2,3],[bowX+2.2,3],[bowX+2.2,4],[bowX+1.2,4]];
    const flareOverhang=(testGowModel.waterline.halfWidth(testStation)+testGowModel.flare.halfWidth(testStation))*.5;
    const from=testStation-.4,to=testStation+.4;
    const bowFlareContact=[[from,flareOverhang],[to,flareOverhang],[to,flareOverhang+.15],[from,flareOverhang+.15]];
    const aftContact=(section,from,to,nearSide,farSide)=>[
      [section.stern+from,nearSide],[section.stern+to,nearSide],
      [section.stern+to,farSide],[section.stern+from,farSide],
    ];
    const sternFlareContact=aftContact(testGowModel.flare,.85,1.1,5.7,5.85);
    const sternWaterlineContact=aftContact(testGowModel.waterline,.7,1.2,4.9,5.3);
    const falseSternContact=aftContact(testGowModel.waterline,.7,1.2,6.6,7.1);
    return {
      grounding,
      clearsUnderRake:!sat(hull,falseBowContact),
      contactsBowFlare:!!sat(hull,bowFlareContact),
      clearsBelowBowFlare:!sat(waterline,bowFlareContact),
      contactsSternFlare:!!sat(hull,sternFlareContact),
      contactsSternWaterline:!!sat(waterline,sternWaterlineContact),
      clearsRoundedCorner:!sat(waterline,falseSternContact),
      waterlineBow:Math.max(...waterline.map(([x])=>x)),
    };
  })()`);
  assert.deepEqual(result.grounding, [true,true,true]);
  assert.equal(result.clearsUnderRake, true);
  assert.equal(result.contactsBowFlare, true);
  assert.equal(result.clearsBelowBowFlare, true);
  assert.equal(result.contactsSternFlare, true);
  assert.equal(result.contactsSternWaterline, true);
  assert.equal(result.clearsRoundedCorner, true);
  assert.ok(Math.abs(result.waterlineBow - model.waterline.bow) < 1e-6);
});
