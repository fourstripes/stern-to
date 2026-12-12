import assert from 'node:assert/strict';
import test from 'node:test';
import { BufferGeometry, Float32BufferAttribute } from 'three';
import { deckSampler, hullSections } from '../src/yacht-geometry.js';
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
  const sections = hullSections([geometry], [0, -.5, .5], {fullLength:false});
  for (const [section, width] of sections.map((section, i) => [section, [2, 2.5, 1.5][i]])) {
    assert.deepEqual([section.stern,section.bow],[-4,4]);
    assert.ok(section.widths.every(value => value === width));
    for (const x of [-4,-2,0,2,3.99]) assert.equal(section.halfWidth(x),width);
  }
});

test('small marina hulls share a lighter mesh and recover full detail nearby', t => {
  const h = createGameHarness(); t.after(() => h.close());
  const result = h.read(`(() => {
    const full=YG[0][0], ownHull=ownModel.children.find(part=>part.geometry===full);
    const nearby=marinaHulls[0].hull;
    selectMarinaHullDetail(new T3.Vector3(0,0,1e4),500);
    const distant=nearby.geometry;
    const shared=marinaHulls.every(({hull})=>hull.geometry===distant);
    selectMarinaHullDetail(nearby.parent.position,500);
    full.computeBoundingBox();distant.computeBoundingBox();
    return {shared,fullNearby:nearby.geometry===full,fullPlayer:ownHull.geometry===full,
      fewerVertices:distant.attributes.position.count<.4*full.attributes.position.count,
      envelope:full.boundingBox.min.distanceTo(distant.boundingBox.min)+
        full.boundingBox.max.distanceTo(distant.boundingBox.max)};
  })()`);
  assert.equal(result.shared, true);
  assert.equal(result.fullNearby, true);
  assert.equal(result.fullPlayer, true);
  assert.equal(result.fewerVertices, true);
  assert.ok(result.envelope < .04, 'the lighter hull follows the full-size silhouette');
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

test('the three standard yachts have distinct deck counts and lengths on the shared hull', t => {
  const h = createGameHarness(); t.after(() => h.close());
  const descriptions = ['super','ls','standard102'].map(id => h.read(`(() => {
    setShip(${JSON.stringify(id)});
    const detail=ownModel.userData.standardYacht;
    const parts=standardYachtDetail(standardYachtProportions(shipId)).geometry;
    const part=key=>parts.find(([,name])=>name===key)[0];
    const lower=part('s1');lower.computeBoundingBox();
    const glass=part('glass').attributes.position;
    const heights=Array.from({length:glass.count},(_,i)=>glass.getY(i)).sort((a,b)=>a-b);
    const bands=1+heights.slice(1).filter((height,i)=>height-heights[i]>.45).length;
    const trim=part('trim').attributes.position;
    let mastBase=Infinity,mastTop=-Infinity;
    for(let i=0;i<trim.count;i++){
      const y=trim.getY(i);
      if(y>4){mastBase=Math.min(mastBase,y);mastTop=Math.max(mastTop,y);}
    }
    const wing=yachtWing(yachtViewBounds(),1),bridge=yachtBridge();
    return {
      length:LEN,beam:BEAM,scale:ownModel.scale.toArray(),deckY,bands,
      hull:part('hull')===YG[0][0]&&ownModel.children.some(mesh=>mesh.geometry===part('hull')),
      upper:ownModel.children.some(mesh=>mesh.geometry===lower),
      cabinRun:lower.boundingBox.max.x-lower.boundingBox.min.x,
      cabinBeam:lower.boundingBox.max.z-lower.boundingBox.min.z,
      bridge:bridge.height,wing:wing.height,
      mounts:wing.station===detail.wing[0]*SL&&bridge.station===detail.bridge[0]*SL&&
        ownModel.userData.radar.position.y===detail.radar[1]&&lampM.position.y===detail.runningLights.mast[1]*SL,
      roofGear:mastBase<detail.wing[1]&&mastTop>detail.radar[1]&&detail.funnel[1]>mastTop&&detail.funnel[1]-mastTop<.15,
      finite:parts.every(([g])=>['position','normal'].every(name=>g.attributes[name].array.every(Number.isFinite))),
      portholes:portholeGeo(LEN).attributes.position.count
    };
  })()`));
  const [small,middle,large]=descriptions;
  assert.deepEqual(descriptions.map(d=>d.bands),[2,3,3]);
  for(const d of descriptions){
    assert.deepEqual(d.scale,[d.length/50,d.length/50,d.beam/9.4]);
    assert.equal(d.deckY,3.38*d.scale[1]);
    assert.ok(d.hull&&d.upper&&d.finite);
    assert.ok(d.mounts&&d.roofGear,'bridge, wing, radar, light and exhaust follow the vessel roof');
  }
  for(const [one,two] of [[small,middle],[middle,large]]){
    assert.ok(two.cabinRun>one.cabinRun+3,'larger yachts have longer cabins even before length scaling');
    assert.ok(two.cabinBeam*two.beam>one.cabinBeam*one.beam);
    assert.ok(two.bridge>one.bridge&&two.wing>one.wing);
    assert.ok(two.portholes>one.portholes);
  }
  assert.ok(small.bridge<10,'the 50 m bridge steps down by one deck');
  assert.ok(large.bridge/large.length<middle.bridge/middle.length,'the 102 m looks longer and lower');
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

test('the standard bow curves forward and the stern rakes inward above the waterline', t => {
  const h = createGameHarness(); t.after(() => h.close());
  const { bowShift, bowHead, stemRise, sternShift, waterline, stemTip, shoulder, join } = h.read(`(() => {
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
      stemRise:[.75,1.5,2.5,3.5,4.5].map(y=>rakeX(BOW_TIP,y)-BOW_TIP),
      waterline: [rakeX(BOW_TIP, 0), rakeX(-25, 0)], stemTip: BOW_TIP,
      shoulder: hullHalfAt(19.6,3.3)/HULL_SIDE(19.6),
      join: [hullHalfAt(19.6,0)/HULL_WL(19.6),hullHalfAt(12.5,3.3)/HULL_SIDE(12.5)]};
  })()`);
  assert.ok(bowShift > 1.05 && bowShift < 1.25);
  assert.ok(Math.abs(bowHead - bowShift) < .01, 'the stem fairs all the way to the deck');
  assert.ok(stemRise.every((along,index) => !index || along > stemRise[index - 1]));
  assert.ok(sternShift > .90 && sternShift < 1.08);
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
