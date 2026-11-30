import assert from 'node:assert/strict';
import test from 'node:test';
import { createGameHarness } from './helpers/game-harness.mjs';

// Every quay, pier and breakwater keeps its whole top surface, and abutting pieces lose only hidden walls.
test('land and pier slabs keep their full top surface in every harbour', t => {
  const h = createGameHarness(); t.after(() => h.close());
  for (let level = 0; level < 4; level++) {
    const ratios = h.read(`(()=>{pick(${level});const out=[];
      for(const m of lvG.children){const o=m.userData&&m.userData.quay;if(!o)continue;const pa=m.geometry.attributes.position;let top=0;
        for(let t=0;t<pa.count;t+=3){const y=pa.getY(t);if(y>0&&Math.abs(y-pa.getY(t+1))<1e-4&&Math.abs(y-pa.getY(t+2))<1e-4){
          const ax=pa.getX(t),az=pa.getZ(t),bx=pa.getX(t+1)-ax,bz=pa.getZ(t+1)-az,cx=pa.getX(t+2)-ax,cz=pa.getZ(t+2)-az;top+=Math.abs(bx*cz-bz*cx)/2;}}
        let A=0;for(let k=0;k<o.p.length;k++){const a=o.p[k],b=o.p[(k+1)%o.p.length];A+=a[0]*b[1]-b[0]*a[1];}out.push(top/(Math.abs(A)/2));}
      return out;})()`);
    assert.ok(ratios.length > 0, `harbour ${level} has quays`);
    for (const r of ratios) assert.ok(Math.abs(r - 1) < 1e-3, `harbour ${level}: a quay top covers ${(r * 100).toFixed(1)}% of its footprint`);
  }
  assert.deepEqual(h.errors, []);
});
