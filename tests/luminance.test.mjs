import assert from 'node:assert/strict';
import test from 'node:test';
import { Raycaster, Vector3 } from 'three';
import { loadLuminanceModel } from '../src/luminance-model.js';
import { createGameHarness } from './helpers/game-harness.mjs';
import { localGowModel, withLocalModelEnvironment } from './helpers/local-gow-model.mjs';

const luminance = await withLocalModelEnvironment(loadLuminanceModel);
const settle = () => new Promise(resolve => setImmediate(resolve));

test('Big Bertha fits the default Pier 66 departure overview on a phone', t => {
  const game = createGameHarness({width:390,height:844});
  t.after(() => game.close());
  game.window.testLuminance = luminance;
  game.run("importedModels.set('luminance',testLuminance);setShip('luminance');pick(5);start()");
  game.frame();
  const projected = game.read(`(() => {
    snapYachtCamera=true;drawFrame(last+16);
    camera.updateMatrixWorld();
    const {x,y,z,corners}=overviewBounds;
    return corners.map(([dx,dy,dz])=>new T3.Vector3(x+dx,y+dy,z+dz).applyMatrix4(own.matrixWorld).project(camera).toArray());
  })()`);
  for(const [x,y] of projected){
    assert.ok(Math.abs(x)<.95, `hull exceeds the sides of the frame at ${x}`);
    assert.ok(Math.abs(y)<.98, `hull exceeds the top or bottom of the frame at ${y}`);
  }
});

test('Luminance lazy-loads independently and keeps her twin shafts and both tunnels', async t => {
  let requests = 0;
  const game = createGameHarness({
    async loadLuminanceModel() {
      requests++;
      if (requests === 1) throw new Error('test network error');
      return luminance;
    },
  });
  t.after(() => game.close());
  const selector = game.element('shipSel');
  assert.equal(requests, 0);
  assert.equal(selector.querySelector('option[value="luminance"]').textContent, 'M/Y Big Bertha · 138.8 m · 8,100 t');
  game.select('shipSel', 'ls');
  game.select('shipSel', 'luminance');
  assert.equal(game.element('go').disabled, true);
  assert.equal(game.element('vesselSize').textContent, '138.8 m length · 21.00 m beam');
  await settle();
  assert.equal(selector.value, 'ls');
  assert.equal(game.element('vesselSize').textContent, '74 m length · 12.60 m beam');
  assert.equal(game.read('shipId'), 'ls');
  assert.equal(game.element('go').disabled, false);

  game.select('shipSel', 'luminance');
  await settle();
  assert.equal(selector.value, 'luminance');
  assert.equal(game.read('ownModel.name'), 'M/Y Big Bertha · 138.8 m exterior');
  assert.deepEqual(game.read('[LEN,BEAM,physics.propArm,physics.propAlong,physics.rudderArm,physics.thrusterArm,physics.sternThrusterArm]'),
    [138.8,21,4.45,-58.55,-62.7,52.65,-56.25]);
  assert.ok(luminance.waterline.stern < -67 && luminance.waterline.bow > 57);
  assert.ok(luminance.waterline.halfWidth(0) > 10);
  assert.ok(luminance.sidelights(-1)[2] < 0 && luminance.sidelights(1)[2] > 0);
  game.click('go');
  game.frame();
  assert.equal(game.element('sternThrRow').hidden, false);
  assert.equal(game.element('sternThr').disabled, false);
  game.select('shipSel', 'super');
  assert.equal(luminance.group.parent, null);
  game.select('shipSel', 'luminance');
  assert.equal(requests, 2);
  assert.equal(game.read('ownModel === importedModels.get("luminance").group'), true);
  assert.deepEqual(game.errors, []);
});

test('Luminance keeps independent thruster orders and emits paired wash at the fitted outlets', t => {
  const game = createGameHarness();
  t.after(() => game.close());
  game.window.testLuminance = luminance;
  game.run("importedModels.set('luminance',testLuminance);setShip('luminance');start()");
  game.frame();
  for (const [id, order] of [['bowThr', '24'], ['sternThr', '-40']]) {
    const input = game.element(id);
    input.value = order;
    input.dispatchEvent(new game.window.Event('input', {bubbles:true}));
  }
  assert.deepEqual(game.read('[S.thr,S.sternThr]'), [.24,-.4]);
  const actual = game.read(`(() => {
    Object.assign(S,{x:0,y:0,psi:0,u:0,v:0,r:0,rpm:[0,0],thrAct:0,sternThrAct:1,thrustWash:[]});
    const {X,Y,N}=vesselForces(physics,S);
    updateThrustWash([0,0],FIXED_STEP,0,0);
    const ports=S.thrustWash.map(({source,x,y,depth,ay})=>({source,x,y,depth,ay}));
    S.thrAct=1;
    S.sternThrAct=-1;
    updateThrustWash([0,0],FIXED_STEP,0,0);
    const after=S.thrustWash.map(({source,x,y,depth,ay,order})=>({source,x,y,depth,ay,order}));
    return {forces:[X,Y,N],ports,after};
  })()`);
  assert.deepEqual(actual.forces, [0,110000,-6187500]);
  assert.deepEqual(actual.ports.map(p => p.source), [3,3]);
  assert.deepEqual(actual.after.map(p => [p.source,p.order]), [[3,1],[3,1],[2,1],[2,1],[3,-1],[3,-1]]);
  const assertJetsAt = (jets, outlets, side) => {
    assert.equal(outlets.length, 2);
    for (let i = 0; i < jets.length; i++) {
      const [along,height,lateral] = outlets[i];
      const jet = jets[i];
      assert.ok(Math.abs(jet.x - along) < .001);
      assert.ok(Math.abs(jet.y - lateral - side*.10) < .001);
      assert.ok(Math.abs(jet.depth + height) <= -height*.101);
      assert.ok(jet.ay * side > .99);
    }
    assert.ok(Math.abs(jets[0].x - jets[1].x) > 2.5);
  };
  assertJetsAt(actual.ports,luminance.tunnelOutlets.stern[0],-1);
  assertJetsAt(actual.after.slice(2,4),luminance.tunnelOutlets.bow[0],-1);
  assertJetsAt(actual.after.slice(4),luminance.tunnelOutlets.stern[1],1);
  game.click('stop');
  assert.deepEqual(game.read('[S.thr,S.sternThr]'), [0,0]);
});

test('Luminance fits the shared harbour’s berth and anchor locations and crew can rig her gear', t => {
  const game = createGameHarness();
  t.after(() => game.close());
  game.window.testLuminance = luminance;
  const result = game.read(`(() => {
    importedModels.set('luminance',testLuminance);setShip('luminance');
    const fits = berth => {
      Object.assign(S,{x:berth.x,y:berth.y,psi:berth.h});
      return (berth.circle || berth.len >= LEN) && !obstacles.some(o=>sat(ownPoly(),o.p)) &&
        ownPoly(false).every(([x,y])=>reefD(x,y)<0);
    };
    const berths=[];
    for(let i=0;i<LEVELS.length;i++){
      pick(i);start();
      for(const berth of stops?stops.map(st=>st.slip):[slip])berths.push(fits(berth));
    }
    pick(2);start();S.x=slip.x;S.y=slip.y;
    let offDeck=0;
    const advance = seconds => {
      for(let tick=0;tick<60*seconds;tick++){
        S.t+=1/60;advanceDeckWork(1/60);updateBowCrew(true);
        for(const person of crew){
          if(!person.visible)continue;
          const {x,y,z}=person.position,deck=testLuminance.deckHeight(x,z);
          if(deck===null||Math.abs(y-deck-.014)>.001)offDeck++;
        }
      }
    };
    setFenders(3);advance(65);const deployed=S.fendN.slice();
    setFenders(0);advance(65);const stowed=S.fendN.slice();
    setAnchorSelection(2);dropAnchors();advance(8);
    return {berths,deployed,stowed,offDeck,anchors:S.anchors.length};
  })()`);
  assert.deepEqual(result, {berths:Array(10).fill(true),deployed:[6,6],stowed:[0,0],offDeck:0,anchors:2});
});

test('Big Bertha has recessed glazing behind real teak passages on both sides', () => {
  const model = luminance.group.clone();
  model.updateMatrixWorld(true);
  const hit = (origin, direction) =>
    new Raycaster(new Vector3(...origin), new Vector3(...direction)).intersectObject(model)[0];
  for (const side of [-1,1]) {
    const sideView = (height) => hit([-15,height,side*16], [0,0,-side]);
    const hull = sideView(4.5);
    const lowerGlass = sideView(5.75);
    const upperGlass = sideView(12);
    const upperOverhang = sideView(12.5);
    assert.equal(lowerGlass?.object.material.name, 'Bronze smoked hull glazing');
    assert.ok(side*(hull.point.z-lowerGlass.point.z)>1.2, 'hull gallery has metre-scale depth');
    assert.equal(upperGlass?.object.material.name, 'Smoked bridge and saloon glass');
    assert.ok(side*(upperOverhang.point.z-upperGlass.point.z)>1, 'upper glass sits inside the capping');
    for (const [across, height, expectedDeck] of [[9.8,6.25,5.11],[9.7,8.65,7.84]]) {
      const floor = hit([-12,height,side*across], [0,-1,0]);
      assert.equal(floor?.object.material.name, 'Weathered laid teak');
      assert.ok(Math.abs(floor.point.y-expectedDeck)<.1, 'teak runs outside the glass');
    }
  }
});

test('Big Bertha’s submerged bow widens fairly from the bulb nose into the hull', () => {
  const model = luminance.group.clone();
  const hull = model.children.filter(mesh =>
    mesh.name.startsWith('Hull') && mesh.material.name === 'Graphite antifouling');
  assert.ok(hull.length, 'the exported hull has a submerged shell');
  model.updateMatrixWorld(true);
  const ray = new Raycaster();
  const widthAt = (x, y, side) => {
    ray.set(new Vector3(x, y, side * 14), new Vector3(0, 0, -side));
    const [hit] = ray.intersectObjects(hull, false);
    return hit ? Math.abs(hit.point.z) : 0;
  };
  for (const depth of [2,2.4,3,3.6,4,4.2]) {
    for (const side of [-1, 1]) {
      let widest = 0;
      for (let x = 63; x >= 55.5; x -= .25) {
        const width = widthAt(x, -depth, side);
        assert.ok(width + .035 >= widest, `the shell pinches aft at ${x} m, ${depth} m deep, side ${side}`);
        widest = Math.max(widest, width);
      }
      assert.ok(widest > 1, `the ${depth} m section joins the main hull`);
    }
  }
});

test('Big Bertha keeps the matte teak and polished paint separate in the exported model', () => {
  const materials = new Map(luminance.group.children.filter(object => object.isMesh).map(({material}) => [material.name, material]));
  const teak = materials.get('Weathered laid teak');
  const pearl = materials.get('Pearl white painted aluminium');
  const navy = materials.get('hull_paint');
  assert.ok(teak?.map && teak.normalMap && teak.roughnessMap);
  assert.ok(teak.specularIntensity < .3);
  assert.equal(teak.clearcoat, 0);
  for (const paint of [pearl, navy]) {
    assert.ok(paint?.clearcoat >= .4);
    assert.ok(paint.clearcoatRoughness < .2);
  }
});

test('Luminance and Gow-zilla export the same guard and paint finish', async () => {
  const gow = await localGowModel();
  const material = (yacht, name) => yacht.group.children.find(mesh => mesh.material?.name === name)?.material;
  const finish = m => [m.roughness, m.metalness, m.clearcoat, m.clearcoatRoughness];
  const guard = 'Satin stainless guard rails';
  const luminanceRails = material(luminance, guard), gowRails = material(gow, guard);
  assert.deepEqual(luminanceRails.color.toArray(), gowRails.color.toArray());
  assert.deepEqual(finish(luminanceRails), finish(gowRails));
  for (const [luminanceName, gowName] of [
    ['hull_paint', 'Deep navy hull enamel'],
    ['Pearl white painted aluminium', 'Ivory topsides'],
  ]) {
    const luminancePaint = material(luminance, luminanceName), gowPaint = material(gow, gowName);
    assert.deepEqual(finish(luminancePaint), finish(gowPaint));
    assert.notDeepEqual(luminancePaint.color.toArray(), gowPaint.color.toArray());
  }
});
