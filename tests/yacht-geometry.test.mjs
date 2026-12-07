import assert from 'node:assert/strict';
import test from 'node:test';
import { createGameHarness } from './helpers/game-harness.mjs';

// Nothing hidden under the teak may rise to within a few centimetres of it: swept caps used to poke through and flicker.
test('no hull, rim or band surface rises into the teak deck', t => {
  const h = createGameHarness(); t.after(() => h.close());
  const hits = h.read(`(()=>{const Wi=DECK_W,out=[],B=[[1,0,0],[0,1,0],[0,0,1],[1/3,1/3,1/3],[.6,.2,.2],[.2,.6,.2],[.2,.2,.6]];
    const ls=makeLS(),parts=[...YG_DRAW.filter(([,k])=>['hull','rim','trim','deckEdge'].includes(k)).map(([g,k])=>[g,k]),
      ...ls.children.filter(m=>m.geometry&&!YG_DRAW.some(([g])=>g===m.geometry)&&m.geometry.type!=='BoxGeometry').map(m=>[m.geometry,'band'])];
    for(const [g,k] of parts){const pa=g.attributes.position,ix=g.index,n=ix?ix.count:pa.count,v=i=>ix?ix.getX(i):i;
      for(let t=0;t<n;t+=3){const a=v(t),b=v(t+1),c=v(t+2);
        for(const [u,w,s] of B){const xr=u*pa.getX(a)+w*pa.getX(b)+s*pa.getX(c),y=u*pa.getY(a)+w*pa.getY(b)+s*pa.getY(c),z=u*pa.getZ(a)+w*pa.getZ(b)+s*pa.getZ(c);let x=xr;for(let it=0;it<4;it++)x=xr-(rakeX(x,y)-x); /* undo the stern rake to compare with the plan outline */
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

// The explorer stem stays round at the deck but fines into a sharp entry at the waterline.
test('the stem is round at the deck and sharp at the waterline', t => {
  const h = createGameHarness(); t.after(() => h.close());
  const r = h.read(`(()=>{const g=YG_DRAW.find(([,k])=>k==='hull')[0],pa=g.attributes.position;let wl=0,top=0;
    for(let i=0;i<pa.count;i++){const x=pa.getX(i),y=pa.getY(i),z=Math.abs(pa.getZ(i));if(x>BOW_TIP-.6&&x<BOW_TIP-.4){if(Math.abs(y)<.2)wl=Math.max(wl,z);if(y>3.3)top=Math.max(top,z);}}
    return {wl,top,fine:HULL_WL(BOW_TIP-.5),round:HULL_SIDE(BOW_TIP-.5),far:HULL_WL(BOW_TIP-6)/HULL_SIDE(BOW_TIP-6)};})()`);
  assert.ok(r.top > .5, 'the deck keeps its rounded nose');
  assert.ok(r.wl < r.top * .7, `the waterline entry is fine (${r.wl.toFixed(2)} vs ${r.top.toFixed(2)} m)`);
  assert.ok(r.fine < r.round * .7);
  assert.equal(r.far, 1, 'the hull aft of the stem is unchanged');
  assert.deepEqual(h.errors, []);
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
