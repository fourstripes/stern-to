import assert from 'node:assert/strict';
import test from 'node:test';
import { createGameHarness } from './helpers/game-harness.mjs';

// Nothing hidden under the teak may rise to within a few centimetres of it: swept caps used to poke through and flicker.
test('no hull, rim or band surface rises into the teak deck', t => {
  const h = createGameHarness(); t.after(() => h.close());
  const hits = h.read(`(()=>{const Wi=halfWidthOf(.95,.87),out=[],B=[[1,0,0],[0,1,0],[0,0,1],[1/3,1/3,1/3],[.6,.2,.2],[.2,.6,.2],[.2,.2,.6]];
    const ls=makeLS(),parts=[...YG_DRAW.filter(([,k])=>['hull','rim','trim','deckEdge'].includes(k)).map(([g,k])=>[g,k]),
      ...ls.children.filter(m=>m.geometry&&!YG_DRAW.some(([g])=>g===m.geometry)&&m.geometry.type!=='BoxGeometry').map(m=>[m.geometry,'band'])];
    for(const [g,k] of parts){const pa=g.attributes.position,ix=g.index,n=ix?ix.count:pa.count,v=i=>ix?ix.getX(i):i;
      for(let t=0;t<n;t+=3){const a=v(t),b=v(t+1),c=v(t+2);
        for(const [u,w,s] of B){const x=u*pa.getX(a)+w*pa.getX(b)+s*pa.getX(c),y=u*pa.getY(a)+w*pa.getY(b)+s*pa.getY(c),z=u*pa.getZ(a)+w*pa.getZ(b)+s*pa.getZ(c);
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
