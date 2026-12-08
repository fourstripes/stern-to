import assert from 'node:assert/strict';
import test from 'node:test';
import { createGameHarness } from './helpers/game-harness.mjs';
import { buildWaves, sampleWater, evaluateWater } from '../src/water.js';

const ocean = { shelterX: 0, shelterZ: 0, scale: 1, king: { on: false, d: [1, 0], pos: 0, A: 0 }, ocean: { x: 0, z: 0, r0: 1180, r1: 1480 } };

test('the long ocean swell runs only outside the reef, with consistent slopes through the transition', () => {
  const waves = buildWaves({ wFrom: 270, sFrom: 180, wk: 0, lam: 48, sh: 0 });
  assert.equal(sampleWater(waves, ocean, 0, 300, 4).height, 0, 'calm in the harbour');
  let big = 0;for (let t = 0; t < 60; t += .25) big = Math.max(big, sampleWater(waves, ocean, 0, 1700, t).height); // two crossing swells: give their peaks time to line up
  assert.ok(big > 1.5, 'a big swell outside: ' + big.toFixed(2));
  const e = 1e-3, p = evaluateWater(waves, ocean, 30, 1320, 3.1), xp = evaluateWater(waves, ocean, 30 + e, 1320, 3.1), xm = evaluateWater(waves, ocean, 30 - e, 1320, 3.1);
  assert.ok(Math.abs(p.dyx - (xp.height - xm.height) / (2 * e)) < 1e-4, 'height slope matches through the exposure ramp');
});

test('the reef channel is clear for the biggest yacht and marked red to port heading in', t => {
  const h = createGameHarness(); t.after(() => h.close());
  const r = h.read(`(()=>{let worst=-1e9;for(let i=0;i<REEF_CH.length-1;i++){const a=REEF_CH[i],b=REEF_CH[i+1],L=Math.hypot(b[0]-a[0],b[1]-a[1]);for(let d=0;d<=L;d+=2){if(Math.abs(a[1]+(b[1]-a[1])*d/L-MID_Y)<60)continue;const x=a[0]+(b[0]-a[0])*d/L,y=a[1]+(b[1]-a[1])*d/L;worst=Math.max(worst,reefD(x,y));}}
    buildLevel(0);const marks=buoys.filter(q=>REEF_BUOYS.some(b=>b.x===q.x&&b.y===q.y));
    const port=REEF_BUOYS.filter(b=>b.t==='red').every(b=>{let best=null,dm=1e9;for(let i=0;i<REEF_CH.length-1;i++){const A=REEF_CH[i],B=REEF_CH[i+1],mx=(A[0]+B[0])/2,my=(A[1]+B[1])/2,dd=Math.hypot(b.x-mx,b.y-my);if(dd<dm){dm=dd;best=[A,B];}}
      const [A,B]=best,dx=A[0]-B[0],dy=A[1]-B[1];return (b.x-B[0])*dy-(b.y-B[1])*dx>0;}); /* port of the inbound heading */
    let sides=-1e9;for(const off of [-30,30])for(let y=1240;y<=1440;y+=2)sides=Math.max(sides,reefD(off*Math.exp(-(((y-MID_Y)/85)**2)),y));
    const midOn=reefD(MID_REEF[0],MID_Y),cards=REEF_BUOYS.filter(b=>b.t==='east'||b.t==='west').length;
    return {worst,sides,midOn,cards,marks:marks.length,total:REEF_BUOYS.length,port,reefOn:reefD(-200,1100)>0,lagoon:reefD(0,500)<0};})()`);
  assert.ok(r.worst < -20, 'at least 20 m of water either side of the centreline: ' + r.worst.toFixed(1));
  assert.ok(r.midOn > 0, 'a reef stands in the middle of the pass'); assert.ok(r.sides < -12, 'with a clear way either side of it: ' + r.sides.toFixed(1)); assert.equal(r.cards, 2, 'marked by east and west cardinals');
  assert.equal(r.marks, r.total);
  assert.ok(r.total >= 6);
  assert.equal(r.port, true);
  assert.equal(r.reefOn, true, 'the barrier reef blocks the approach either side of the channel');
  assert.equal(r.lagoon, true);
  assert.deepEqual(h.errors.map(String), []);
});

test('touching the reef holes the yacht, the shore wrecks her, and the way out is clear', t => {
  const h = createGameHarness(); t.after(() => h.close());
  h.click('go');
  const reef = h.read(`(()=>{reset();state='play';obstacles=[];env.wk=env.sh=0;S.x=-150;S.y=1000;S.psi=Math.PI/2;S.u=3;S.v=S.r=0;S.lever=[.6,.6];S.rpm=[.6,.6];S.gear=[1,1];const d0=S.damage;
    for(let i=0;i<600&&S.damage===d0;i++){T+=1/60;step(1/60);}return {hit:S.damage>d0,wreck:!!S.wreck,y:S.y,engines:[...S.lever,...S.rpm,...S.gear]};})()`);
  assert.equal(reef.hit, true, 'running onto the reef damages the yacht');
  assert.ok(reef.y < 1060, 'and she is stopped on it, not sailing through');
  assert.deepEqual(reef.engines, [0,0,0,0,0,0], 'grounding cuts both main engines');
  const shore = h.read(`(()=>{reset();state='play';obstacles=[];env.wk=env.sh=0;const a=0,r=LAND[0].rr(a)+20;S.x=Math.cos(a)*r;S.y=Math.sin(a)*r;S.psi=0;S.u=2;S.v=S.r=0;S.lever=[.6,.6];S.rpm=[.6,.6];S.gear=[1,1];
    T+=1/60;step(1/60);return {damage:S.damage,wreck:!!S.wreck,engines:[...S.lever,...S.rpm,...S.gear]};})()`);
  assert.equal(shore.damage, 100, 'the shore wrecks her');
  assert.deepEqual(shore.engines, [0,0,0,0,0,0], 'the wreck does not leave live engines');
  const out = h.read(`(()=>{reset();state='play';obstacles=[];env.wk=env.sh=0;S.x=26;S.y=1290;S.psi=Math.PI/2;S.u=4;S.v=S.r=0;S.lever=[.5,.5];S.gear=[1,1];
    for(let i=0;i<60*30;i++){T+=1/60;step(1/60);}return {damage:S.damage,y:S.y};})()`);
  assert.equal(out.damage, 0, 'the open mouth and the sea beyond are safe water');
  assert.ok(out.y > 1400, 'she sails out to sea');
  assert.deepEqual(h.errors.map(String), []);
});

test('Gow-zilla clears the width of the reef pass with its full hull in either direction', t => {
  const h = createGameHarness(); t.after(() => h.close());
  const clearance = h.read(`(() => {
    setShip('gow');
    let min = Infinity;
    const routeX = (y, side) => 44 * Math.exp(-(((y - 1080) / 95) ** 2))
      + side * 33 * Math.exp(-(((y - MID_Y) / 85) ** 2)) * ssm(1180,1240,y);
    for(const side of [-1,1])for(const direction of [-1,1])for(let y=800;y<=1500;y+=2){
      const dx = (routeX(y+1,side) - routeX(y-1,side)) / 2;
      const hull = poly(routeX(y,side),y,Math.atan2(direction,direction*dx),LEN,BEAM);
      for(let i=0;i<hull.length;i++){
        const a = hull[i], b = hull[(i+1) % hull.length];
        const samples = Math.ceil(Math.hypot(b[0]-a[0],b[1]-a[1]));
        for(let j=0;j<samples;j++){
          const t = j/samples;
          min = Math.min(min,-reefD(a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t));
        }
      }
    }
    return min;
  })()`);
  assert.ok(clearance > 9, `closest reef clearance ${clearance} m`);
});

test('the reef run: the tide runs along the pass, and driving through every ring out to sea finishes the run', t => {
  const h = createGameHarness(); t.after(() => h.close());
  h.run("document.querySelector('#berths .bc.reefrun').click();");
  h.click('go');
  const r = h.read(`(()=>{const a=[0,0],b=[0,0];tideV=.6;tideAt(24,1000,a);tideAt(0,300,b);const inPass=Math.hypot(a[0],a[1]),inHarbour=Math.hypot(b[0],b[1]);
    const startX=S.x,startY=S.y,startPsi=S.psi,f=runFin();S.x=f[0];S.y=f[1]-5;S.psi=Math.PI/2;S.u=2;S.v=S.r=0;T+=1/60;step(1/60);
    const reached=!!S.runDone,ready=!!S.secureReady,doneBefore=S.done;allSecure();
    return {reefRun,stops,inPass,inHarbour,startX,startY,startPsi,finY:f[1],reached,ready,doneBefore,done:S.done,banner,title:$('rTitle').textContent};})()`);
  assert.equal(r.reefRun, true); assert.equal(r.stops, null);
  assert.ok(r.inPass > .3, 'a real current in the pass'); assert.equal(r.inHarbour, 0, 'none in the harbour');
  assert.ok(r.startY < 800 && r.startX > 150 && Math.abs(Math.cos(r.startPsi) + 1) < .01, 'starts in the lagoon heading west, reef to port');
  assert.ok(r.finY > 1440 + 5 * 49, 'finish about six lengths clear of the reef');
  assert.equal(r.reached, true); assert.equal(r.ready, true, 'the finish turns green and offers Safe passage'); assert.equal(r.doneBefore, false, 'it waits for the sign-off');
  assert.equal(r.done, true); assert.equal(r.banner, 'reef');
  assert.deepEqual(h.errors.map(String), []);
});

test('a yacht drifting in the pass has ground speed and can strike a fixed obstacle', t => {
  const h = createGameHarness(); t.after(() => h.close());
  h.click('go');
  const result = h.read(`(() => {
    tideV = .65;
    Object.assign(S, {x: 0, y: 890, psi: Math.PI/2, u: 0, v: 0, r: 0, damage: 0});
    const before = playerContact();
    contactAt({kind: 'reef'}, 0, -1, .5, S.x, S.y);
    return {before: before.vy, after: playerContact().vy, damage: S.damage, yaw: S.r};
  })()`);
  assert.ok(Math.abs(result.before - .65) < 1e-9);
  assert.ok(Math.abs(result.after + .65 * .15) < 1e-9, 'fixed reef reverses part of the ground approach speed');
  assert.ok(result.damage > 0);
  assert.equal(result.yaw, 0, 'a centreline hit has no lever arm');
});

test('changing offshore weather preserves crest phase at the yacht', t => {
  const h = createGameHarness(); t.after(() => h.close());
  const result = h.read(`(() => {
    Object.assign(S, {x: 390, y: 1390});
    T = 140;
    setWaves();
    const angle = () => {
      const w = WV[6], coordinate = oceanWrap(waterSettings,w.dx,w.dz,S.x,S.y).s;
      return w.k * coordinate - w.ph;
    };
    const before = angle();
    Object.assign(env, {oFrom: 155, oLam: 190, oAmp: 2.8});
    setWaves();
    const delta = angle() - before;
    return {phaseError: Math.atan2(Math.sin(delta),Math.cos(delta)), amp: WV[6].amp, uniform: uW[6].w};
  })()`);
  assert.ok(Math.abs(result.phaseError) < 1e-10);
  assert.equal(result.amp, 2.8);
  assert.equal(result.uniform, 2.8);
});
