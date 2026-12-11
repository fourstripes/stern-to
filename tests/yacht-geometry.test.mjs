import assert from 'node:assert/strict';
import test from 'node:test';
import { BufferGeometry, Float32BufferAttribute } from 'three';
import { deckSampler, hullSection } from '../src/gow-preview.js';
import { createGameHarness } from './helpers/game-harness.mjs';

test('imported hull sections and walkable decks remain continuous across their sampling cells', () => {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute([
    -4, 2, 0, 4, 2, 0, 4, 2, 2,
    -4, 2, 0, 4, 2, 2, -4, 2, 2,
    -4, 3, 0, 4, 3, 0, 4, 3, 2,
    -4, 3, 0, 4, 3, 2, -4, 3, 2,
    -4,-1,3, 4,-1,3, 4,1,1,
    -4,-1,3, 4,1,1, -4,1,1,
  ],3));
  const deck = deckSampler([geometry], points => points.every(point => point.y >= 2));
  for (const x of [-4,-2,0,2,4]) {
    assert.equal(deck.deckHeight(x,1),3);
    assert.equal(deck.deckHeight(x,2+1e-7),3);
    assert.equal(deck.deckHeight(x,2.01),null);
    assert.equal(deck.deckEdge(x),2);
  }
  assert.equal(deck.deckHeight(4.01,1),null);
  assert.equal(deck.deckEdge(4.01),0);
  const section = hullSection([geometry], 0, {fullLength:false});
  assert.deepEqual([section.stern,section.bow],[-4,4]);
  assert.ok(section.widths.every(width => width === 2));
  for (const x of [-4,-2,0,2,3.99]) assert.equal(section.halfWidth(x),2);
});

// Nothing hidden under the teak may rise to within a few centimetres of it: swept caps used to poke through and flicker.
test('no hull, rim or band surface rises into the teak deck', t => {
  const h = createGameHarness(); t.after(() => h.close());
  const hits = h.read(`(()=>{const Wi=DECK_W,out=[],B=[[1,0,0],[0,1,0],[0,0,1],[1/3,1/3,1/3],[.6,.2,.2],[.2,.6,.2],[.2,.2,.6]];
    const ls=makeLS(),parts=[...YG_DRAW.filter(([,k])=>['hull','rim','trim','deckEdge'].includes(k)).map(([g,k])=>[g,k]),
      ...ls.children.filter(m=>m.geometry&&!YG_DRAW.some(([g])=>g===m.geometry)&&m.geometry.type!=='BoxGeometry').map(m=>[m.geometry,'band'])];
    for(const [g,k] of parts){const pa=g.attributes.position,ix=g.index,n=ix?ix.count:pa.count,v=i=>ix?ix.getX(i):i;
      for(let t=0;t<n;t+=3){const a=v(t),b=v(t+1),c=v(t+2);
        for(const [u,w,s] of B){const xr=u*pa.getX(a)+w*pa.getX(b)+s*pa.getX(c),y=u*pa.getY(a)+w*pa.getY(b)+s*pa.getY(c),z=u*pa.getZ(a)+w*pa.getZ(b)+s*pa.getZ(c),x=hullPlanX(xr,y);
          const dy=y-3.38-SHEER(x);if(Math.abs(z)<Math.min(Wi(x),Wi(x-.1),Wi(x+.1))-.08&&dy>-.12&&dy<.5){out.push(k+' x '+x.toFixed(1)+' z '+z.toFixed(2)+' dy '+dy.toFixed(2));break;}}
        if(out.length>5)return out;}}
    return out;})()`);
  assert.deepEqual(hits, []);
  assert.deepEqual(h.errors, []);
});

// The rim and the teak face up, so they stay lit whatever the material's side setting.
test('rim and teak strips face up', t => {
  const h = createGameHarness(); t.after(() => h.close());
  const down = h.read(`[RIM,DECK_TOP].map(g=>{const n=g.attributes.normal;let d=0;for(let i=0;i<n.count;i++)if(n.getY(i)<.5)d++;return d;})`);
  assert.deepEqual(down, [0, 0]);
});

// Superstructure walls shade smoothly: no wall corner's normal may lean far from its own face (sliver caps used to streak them).
test('superstructure wall normals follow their faces', t => {
  const h = createGameHarness(); t.after(() => h.close());
  const bad = h.read(`(()=>{const out=[];for(const [g,k] of YG_DRAW){if(!['s1','s2','s3','glass'].includes(k))continue;const p=g.attributes.position,n=g.attributes.normal;
    for(let t=0;t<p.count;t+=3){const ax=p.getX(t),ay=p.getY(t),az=p.getZ(t),ux=p.getX(t+1)-ax,uy=p.getY(t+1)-ay,uz=p.getZ(t+1)-az,vx=p.getX(t+2)-ax,vy=p.getY(t+2)-ay,vz=p.getZ(t+2)-az;
      let fx=uy*vz-uz*vy,fy=uz*vx-ux*vz,fz=ux*vy-uy*vx;const l=Math.hypot(fx,fy,fz),e2=ux*ux+uy*uy+uz*uz+vx*vx+vy*vy+vz*vz+(vx-ux)**2+(vy-uy)**2+(vz-uz)**2;
      if(l<.1||3.464*l/e2<.05)continue; /* deckhouse walls: skip slivers and small round fittings */fx/=l;fy/=l;fz/=l;if(Math.abs(fy)>.5)continue;
      for(let c=t;c<t+3;c++)if(fx*n.getX(c)+fy*n.getY(c)+fz*n.getZ(c)<.9){out.push(k+' '+[p.getX(c),p.getY(c),p.getZ(c)].map(v=>v.toFixed(1)).join(','));break;}
      if(out.length>5)return out;}}return out;})()`);
  assert.deepEqual(bad, []);
});

test('each standard deckhouse curves in as it rises', t => {
  const h = createGameHarness(); t.after(() => h.close());
  const tiers = h.read(`[[3,5.9],[6.05,8.5],[8.65,10.4]].map(([base,top])=>
    [base,(base+top)/2,top].map(y=>formPoint(0,y,3)[2]))`);
  for (const [base, middle, top] of tiers) {
    assert.ok(base > middle && middle > top);
    assert.ok(middle - top > base - middle, 'the inset increases smoothly toward the canopy');
    assert.ok(top > .94 * 3, 'the tuck stays subtle');
  }
});

test('the 50, 74 and 102 metre yachts share their hull and carry distinct deckhouses', t => {
  const h = createGameHarness(); t.after(() => h.close());
  const descriptions = ['super','ls','standard102'].map(id => h.read(`(() => {
    setShip(${JSON.stringify(id)});
    const proportions=standardYachtProportions(shipId), parts=standardYachtGeometry(proportions,LEN,BEAM);
    const [shell]=parts.find(([,key])=>key==='hull');
    const bounds=key=>{const geometry=parts.find(([,part])=>part===key)[0];geometry.computeBoundingBox();return geometry.boundingBox;};
    const broad=bounds('s1'),top=bounds('s2'),bridge=bounds('s3'),mast=bounds('mast'),rail=bounds('rail'),deck=bounds('deck');
    const roof=standardUpperPoint(proportions.mast.foot,standardDeckLevels[2].roof,0,proportions)[1];
    const y=ownModel.scale.y, z=ownModel.scale.z, profile=yachtViewBounds();
    return {
      length:LEN, beam:BEAM, scale:ownModel.scale.toArray(), deckY,
      commonHull:shell===YG[0][0]&&ownModel.children.some(part=>part.geometry===shell),
      actualUpper:ownModel.children.some(part=>part.geometry===parts.find(([,key])=>key==='s2')[0]),
      upperRise:(top.max.y-3.38)*y,
      upperBeam:(broad.max.z-broad.min.z)*z,
      bridgeStart:bridge.min.x, bridgeEnd:bridge.max.x,
      mastSeated:mast.min.y<roof&&mast.max.y>roof+.55,
      radarSeated:ownModel.userData.radar.position.y>mast.min.y&&ownModel.userData.radar.position.y<mast.max.y,
      railHeight:(rail.max.y-deck.max.y)*y,
      railBatches:ownModel.children.filter(part=>part.name==='Main deck guardrails').length,
      glazingBatches:ownModel.children.filter(part=>part.name==='Window mullions').length,
      teakDeck:ownModel.children.some(part=>part.name==='Upper terrace decking'&&part.material.map===teakTex
        &&part.geometry.attributes.uv.count===part.geometry.attributes.position.count),
      finite:parts.every(([g])=>['position','normal'].every(name=>g.attributes[name].array.every(Number.isFinite))),
      portholes:portholeGeo(LEN).attributes.position.count,
      mastLight:lampM.position.y, bridge:yachtBridge().height, wing:yachtWing(profile,1).height
    };
  })()`));
  const [small,middle,large]=descriptions;
  for (const d of descriptions) {
    assert.deepEqual(d.scale,[d.length/50,d.length/50,d.beam/9.4]);
    assert.equal(d.deckY,3.38*d.scale[1]);
    assert.equal(d.commonHull,true);
    assert.equal(d.actualUpper,true);
    assert.equal(d.finite,true);
    assert.equal(d.mastSeated,true);
    assert.equal(d.radarSeated,true);
    assert.equal(d.railBatches,1);
    assert.equal(d.glazingBatches,1);
    assert.equal(d.teakDeck,true);
    assert.ok(d.railHeight>.9&&d.railHeight<1.1, 'railing stays human-scale on every hull');
  }
  for (const [one,two] of [[small,middle],[middle,large]]) {
    assert.ok(two.upperRise>one.upperRise);
    assert.ok(two.upperRise/two.length<one.upperRise/one.length);
    assert.ok(two.upperBeam/two.beam>one.upperBeam/one.beam);
    assert.ok(two.portholes>one.portholes);
    assert.ok(two.bridgeStart<one.bridgeStart-1.8&&two.bridgeEnd<one.bridgeEnd-.4,
      'each bridge volume extends farther aft in proportion to the hull');
    for (const key of ['bridge','wing','mastLight']) {
      assert.ok(two[key]>one[key]);
      assert.ok(two[key]/two.length<one[key]/one.length, key+' follows the lower upperworks envelope');
    }
  }
  assert.ok(large.upperRise<small.upperRise*1.38);
  assert.deepEqual(h.errors,[]);
});

test('the standard yacht stem rounds through the boot stripe and opens into the deck', t => {
  const h = createGameHarness(); t.after(() => h.close());
  const { radii, waterline, deck, shoulder, aft, stem } = h.read(`(() => {
    const stem = [['hull', 1], ['trim', BOOT_STRIPE_LENGTH_SCALE]].map(([part, scale]) => {
      const [geometry] = YG_DRAW.find(([, key]) => key === part);
      const {position, normal} = geometry.attributes;
      const normals = [];
      for (let i = 0; i < position.count; i++) {
        const y = position.getY(i);
        if (Math.abs(position.getX(i) - rakeX(BOW_TIP * scale, y)) < .001 && Math.abs(position.getZ(i)) < .001
          && y > -.26 && (part === 'hull' || y < .27)) normals.push([normal.getX(i), normal.getZ(i)]);
      }
      return {part, normals};
    });
    return {
      radii: [.04, .08].map(d => HULL_WL(BOW_TIP - d) ** 2 / (2 * d)),
      waterline: HULL_WL(BOW_TIP - .5),
      deck: hullHalfAt(BOW_TIP - .5, 3.3),
      shoulder: [0,1.45,3.3].map(y => hullHalfAt(BOW_TIP - .08, y)),
      aft: HULL_WL(BOW_TIP - 6) / HULL_SIDE(BOW_TIP - 6),
      stem
    };
  })()`);
  assert.ok(radii.every(radius => radius > .33 && radius < .42), 'the waterline tip keeps its fuller radius');
  assert.ok(shoulder[0] < shoulder[1] && shoulder[1] < shoulder[2] && shoulder[2] > .29,
    'the topsides flare smoothly towards the rounded deck edge');
  assert.ok(waterline < deck && waterline > deck * .55, 'the waterline remains finer than the deck');
  assert.equal(aft, 1, 'the taper ends behind the stem');
  for (const {part, normals} of stem) {
    assert.ok(normals.length >= 4, `${part} has vertices on both sides of the centreline`);
    assert.ok(normals.every(([forward, across]) => forward > .9 && Math.abs(across) < .15),
      `${part} normals join through the centreline`);
  }
  assert.deepEqual(h.errors, []);
});

test('the standard bow stands nearly upright and draws in through the fore shoulder', t => {
  const h = createGameHarness(); t.after(() => h.close());
  const { bowShift, bowHead, sternShift, waterline, stemTip, shoulder, join } = h.read(`(() => {
    const [geometry] = YG_DRAW.find(([, part]) => part === 'hull');
    const p = geometry.attributes.position;
    let bow = -Infinity, stern = Infinity, bowHead = 0, headHeight = -Infinity;
    for (let i = 0; i < p.count; i++) {
      if (p.getY(i) > 2.55) {
        bow = Math.max(bow, p.getX(i));
        stern = Math.min(stern, p.getX(i));
      }
      if (p.getX(i) > BOW_TIP - .01 && Math.abs(p.getZ(i)) < 1e-5 && p.getY(i) > headHeight) {
        bowHead = p.getX(i) - BOW_TIP;
        headHeight = p.getY(i);
      }
    }
    return {bowShift: bow - BOW_TIP, bowHead, sternShift: stern + 25,
      waterline: [rakeX(BOW_TIP, 0), rakeX(-25, 0)], stemTip: BOW_TIP,
      shoulder: hullHalfAt(19.6,3.3)/HULL_SIDE(19.6),
      join: [hullHalfAt(19.6,0)/HULL_WL(19.6),hullHalfAt(12.5,3.3)/HULL_SIDE(12.5)]};
  })()`);
  assert.ok(bowShift > .19 && bowShift < .30);
  assert.ok(bowHead > .15 && bowHead < bowShift, 'the head of the stem returns slightly aft');
  assert.ok(sternShift > .73 && sternShift < .83);
  assert.deepEqual(waterline, [stemTip, -25]);
  assert.ok(shoulder > .92 && shoulder < .95);
  assert.deepEqual(join, [1, 1]);
});

test('bow and stern fittings follow the hull and the megayacht sheer band', t => {
  const h = createGameHarness(); t.after(() => h.close());
  const bad = h.read(`(()=>{
    const failures = [];
    const ray = new T3.Raycaster();
    for (const [band, model] of [[false, makeYacht(OWN)], [true, makeLS()]]) {
      const skin = model.children.filter(mesh => mesh.geometry === YG[0][0]
        || (band && mesh.material === M('#eef1f3', .35)));
      const fittings = [...anchorPocketGeometries, ...hullFittingBatches[Number(band)]];
      for (const geometry of fittings) {
        const p = geometry.attributes.position;
        for (let i = 0; i < p.count; i += 11) {
          const x = p.getX(i), y = p.getY(i), z = p.getZ(i), side = Math.sign(z);
          ray.set(new T3.Vector3(x, y, side * 10), new T3.Vector3(0, 0, -side));
          const hit = ray.intersectObjects(skin)[0];
          const clearance = hit ? side * (z - hit.point.z) : Infinity;
          if (clearance < .001 || clearance > .04) failures.push({band, x, y, clearance});
        }
      }
    }
    return failures.slice(0, 5);
  })()`);
  assert.deepEqual(bad, []);
});

test('generator discharge follows the fitted outlet and only leaves a faint trace where it hits the sea', t => {
  const h = createGameHarness({ coarse: true }); t.after(() => h.close());
  for (const ship of ['super', 'ls']) {
    h.run(`
      setShip('${ship}');start();env.wk=env.sh=0;setWaves();parts=[];
      own.position.y=.8;own.rotation.set(.05,-.7,.025);own.updateMatrixWorld(true);
      updateCoolingWater(1/3);
    `);
    const trace = h.read(`(() => {
      const fitting = exhaustFittings[1][0].attributes.position;
      const hole = new T3.Vector3().fromBufferAttribute(fitting, fitting.count - 1).applyMatrix4(ownModel.matrixWorld);
      const tube = coolingJet.geometry.attributes.position;
      const ring = start => {
        const centre = new T3.Vector3();
        for (let i = 0; i < COOLING_SIDES; i++) centre.add(new T3.Vector3().fromBufferAttribute(tube, start + i));
        return centre.divideScalar(COOLING_SIDES);
      };
      const end = ring(tube.count - COOLING_SIDES), fleck = parts[0];
      return { visible: coolingJet.visible, originGap: hole.distanceTo(ring(0)), drop: hole.y - end.y,
        seaGap: end.y - sternSea(end.x,end.z), flecks: parts.length,
        impactGap: Math.hypot(fleck.x - end.x, fleck.y - end.z), weight: fleck.weight, lifetime: fleck.max, size: fleck.size };
    })()`);
    assert.ok(trace.visible && trace.originGap < .005, ship);
    assert.ok(trace.drop > .2 && Math.abs(trace.seaGap) < .005, ship);
    assert.equal(trace.flecks, 1);
    assert.ok(trace.impactGap < .005 && trace.weight < .5 && trace.lifetime < 1 && trace.size < .35, ship);
    h.run('own.position.y=-2;own.updateMatrixWorld(true);updateCoolingWater(1/3);');
    assert.deepEqual(h.read('[coolingJet.visible,parts.length]'), [false, 1]);
  }
  assert.deepEqual(h.errors, []);
});
