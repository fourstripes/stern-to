import assert from 'node:assert/strict';
import test from 'node:test';
import { createGameHarness } from './helpers/game-harness.mjs';
import { withLocalModelEnvironment } from './helpers/local-gow-model.mjs';
import { loadLuminanceModel } from '../src/luminance-model.js';
import { buildWaves, sampleWater, evaluateWater } from '../src/water.js';
import { southY } from '../src/harbour-stations.js';

const ocean = { shelterX: 0, shelterZ: 0, scale: 1, king: { on: false, d: [1, 0], pos: 0, A: 0 }, ocean: { x: 0, z: 0, r0: 1180, r1: 1480 } };

test('the long ocean swell runs only outside the reef, with consistent slopes through the transition', () => {
  const waves = buildWaves({ wFrom: 270, sFrom: 180, wk: 0, lam: 48, sh: 0 });
  assert.equal(sampleWater(waves, ocean, 0, 300, 4).height, 0, 'calm in the harbour');
  let big = 0;for (let t = 0; t < 60; t += .25) big = Math.max(big, sampleWater(waves, ocean, 0, 1700, t).height); // two crossing swells: give their peaks time to line up
  assert.ok(big > 1.5, 'a big swell outside: ' + big.toFixed(2));
  const e = 1e-3, p = evaluateWater(waves, ocean, 30, 1320, 3.1), xp = evaluateWater(waves, ocean, 30 + e, 1320, 3.1), xm = evaluateWater(waves, ocean, 30 - e, 1320, 3.1);
  assert.ok(Math.abs(p.dyx - (xp.height - xm.height) / (2 * e)) < 1e-4, 'height slope matches through the exposure ramp');
});

test('the reef channel is clear on both sides of its central coral head', t => {
  const h = createGameHarness(); t.after(() => h.close());
  const r = h.read(`(()=>{let worst=-1e9;for(let i=0;i<REEF_CH.length-1;i++){const a=REEF_CH[i],b=REEF_CH[i+1],L=Math.hypot(b[0]-a[0],b[1]-a[1]);for(let d=0;d<=L;d+=2){if(Math.abs(a[1]+(b[1]-a[1])*d/L-MID_Y)<60)continue;const x=a[0]+(b[0]-a[0])*d/L,y=a[1]+(b[1]-a[1])*d/L;worst=Math.max(worst,reefD(x,y));}}
    let sides=-1e9;for(const off of [-30,30])for(let y=southY(1240);y<=southY(1440);y+=2)sides=Math.max(sides,reefD(off*Math.exp(-(((y-MID_Y)/85)**2)),y));
    return {worst,sides,midOn:reefD(MID_REEF[0],MID_Y),reefOn:reefD(-200,southY(1100))>0,harbour:reefD(0,500)<0};})()`);
  assert.ok(r.worst < -20, 'at least 20 m of water either side of the centreline: ' + r.worst.toFixed(1));
  assert.ok(r.midOn > 0, 'a reef stands in the middle of the pass');
  assert.ok(r.sides < -12, 'with a clear way either side of it: ' + r.sides.toFixed(1));
  assert.equal(r.reefOn, true, 'the barrier reef blocks the approach either side of the channel');
  assert.equal(r.harbour, true);
  assert.deepEqual(h.errors.map(String), []);
});

test('the shared chart places Region B lateral marks and cardinals in clear water', t => {
  const h = createGameHarness();
  t.after(() => h.close());
  const survey = h.read(`(() => {
    const coordinates = () => buoys.map(({x,y,t}) => [x,y,t]);
    const original = JSON.stringify(coordinates());
    const sameMarks = LEVELS.every((_, level) => {
      setShipParams(level % 2 ? 'luminance' : 'super');
      buildLevel(level);
      return JSON.stringify(coordinates()) === original;
    });
    const marker = (x,y,type) => buoys.some(b => b.x === x && b.y === y && b.t === type);
    const north = buoys.find(b => b.t === 'north');
    const islet = obstacles.find(o => o.kind === 'isle' && Math.hypot(o.ix - north.x, o.iy - north.y) < 100);
    return {
      sameMarks,
      blocked: buoys.filter(({x,y}) => reefD(x,y) >= 0 || obstacles.some(o => inside([x,y],o.p))),
      reefLateral: REEF_GATE_STATIONS.every(y => marker(-30,y,'green') && marker(30,y,'red')),
      canalLateral: EAST_CUT_MARKS.every(([x,y,type])=>marker(x,y,type)),
      sparseInshore: buoys.filter(({y})=>y>northY(-1300)&&y<850&&!REEF_GATE_STATIONS.includes(y)).map(({x,y})=>[x,y]),
      eastMarks: EAST_CUT_MARKS.map(([x,y])=>[x,y]),
      openSouthernApproach: buoys.every(({x,y})=>y<southY(1451)||Math.abs(x)>50),
      noSideEntranceMarks: buoys.every(({x,t})=>Math.abs(x)<550||!['red','green'].includes(t)),
      yardLateral: marker(212,605,'green') && marker(212,712,'red'),
      reefCardinals: marker(MID_REEF[0]-15,MID_Y,'west') && marker(MID_REEF[0]+15,MID_Y,'east'),
      northCardinal: !!islet && north.y < islet.iy - islet.ir && Math.abs(north.x-islet.ix) < islet.ir,
    };
  })()`);
  assert.equal(survey.sameMarks, true);
  assert.deepEqual(survey.blocked, [], 'marks remain outside reef, docks and shore');
  assert.equal(survey.reefLateral, true, 'red marks are to starboard inbound through the reef');
  assert.equal(survey.canalLateral, true, 'the east inlet is marked at its banks, with red to starboard');
  assert.deepEqual(survey.sparseInshore, [...survey.eastMarks,[212,712],[212,605]], 'only working inlet and yard mouths are marked in town');
  assert.equal(survey.openSouthernApproach, true, 'the southern offshore approach stays clear of markers');
  assert.equal(survey.noSideEntranceMarks, true, 'closed shore has no offshore entrance marks');
  assert.equal(survey.yardLateral, true, 'red is to starboard entering the yard from the west');
  assert.equal(survey.reefCardinals, true, 'east and west cardinals straddle the central coral head');
  assert.equal(survey.northCardinal, true, 'the north cardinal stands clear of its islet to the north');
});

test('the deeper-water cue links both reef passes and the inset routes without crossing dry land', t => {
  const h = createGameHarness();
  t.after(() => h.close());
  const [deep, blocked, bridge] = h.read(`(() => {
    const { texture, bounds } = bathymetry;
    const { data, width, height } = texture.image;
    const sample = ([x, y]) => {
      const i = Math.floor((x - bounds.x) * bounds.z * width);
      const j = Math.floor((y - bounds.y) * bounds.w * height);
      return i >= 0 && j >= 0 && i < width && j < height ? data[j * width + i] : 0;
    };
    const canal = [.37,.48,.62].map(fraction=>coursePoint(marinaArrival,marinaArrival.length*fraction));
    return [
      [[30,northY(-1565)], [-3,northY(-1405)], [-50,northBasinY(-1050)], [-220,northBasinY(-1050)], [0,northRiverY(-640)],
        [0,-300], ...canal, [375,northBasinY(-984)], [412,northBasinY(-1000)], [0,0],
        [28,400], [5,690], [218,657], [40,southY(1100)], [30,MID_Y], [-33,MID_Y]].map(sample),
      [MID_REEF, REEF_P[4], [-595,northBasinY(-1050)], [155,-275], [397,northBasinY(-950)], [-700,700]].map(sample),
      [pier66BridgePoint(0, 0), pier66BridgePoint(22, 0)].map(sample)
    ];
  })()`);
  assert.ok(deep.every(value => value > 175), 'the channel centre stays visibly deep: '+deep.join(', '));
  assert.deepEqual(blocked, [0, 0, 0, 0, 0, 0], 'the deeper cue stops at reefs and closed shores');
  assert.ok(bridge[0] > 200 && bridge[1] < 40, 'the cue contracts to the bridge opening');
});

test('touching the reef holes the yacht, the shore wrecks her, and the way out is clear', t => {
  const h = createGameHarness(); t.after(() => h.close());
  h.click('go');
  const reef = h.read(`(()=>{
    reset();state='play';obstacles=[];env.wk=env.sh=0;
    const x=-150,edge=Array.from({length:320},(_,i)=>southY(900)+i).find(y=>reefD(x,y)>0);
    S.x=x;S.y=edge-LEN/2-12;S.psi=Math.PI/2;S.u=3;S.v=S.r=0;S.lever=[.6,.6];S.rpm=[.6,.6];S.gear=[1,1];
    const startedClear=ownPoly(false).every(([hx,hy])=>reefD(hx,hy)<0);
    for(let i=0;i<600&&!S.damage;i++){T+=1/60;step(1/60);}
    return {startedClear,hit:S.damage>0,y:S.y,edge,engines:[...S.lever,...S.rpm,...S.gear]};
  })()`);
  assert.equal(reef.startedClear, true, 'starts clear of the barrier');
  assert.equal(reef.hit, true, 'running onto the reef damages the yacht');
  assert.ok(reef.y < reef.edge, 'the bow stops the yacht before its centre enters the reef');
  assert.deepEqual(reef.engines, [0,0,0,0,0,0], 'grounding cuts both main engines');
  const shore = h.read(`(()=>{
    pick(0);start();tideV=env.wk=env.sh=0;
    Object.assign(S,{x:-135,y:596,psi:Math.PI,u:3,v:0,r:0,lever:[.4,.4],rpm:[.4,.4],gear:[1,1]});
    const startedClear=obstacles.every(o=>!sat(ownPoly(false),o.p));
    for(let i=0;i<600&&!S.damage;i++){T+=1/60;step(1/60);}
    return {startedClear,damage:S.damage,wreck:!!S.wreck,engines:[...S.lever,...S.rpm,...S.gear]};
  })()`);
  assert.equal(shore.startedClear, true, 'starts clear of the Fort Lauderdale shore');
  assert.equal(shore.damage, 100, 'the shore wrecks her');
  assert.equal(shore.wreck, true);
  assert.deepEqual(shore.engines, [0,0,0,0,0,0], 'the wreck does not leave live engines');
  // Fix the tide so earlier contact effects cannot change the measured travel distance.
  const out = h.read(`(()=>{reset();state='play';obstacles=[];env.wk=env.sh=0;tideV=0;S.x=26;S.y=southY(1290);S.psi=Math.PI/2;S.u=4;S.v=S.r=0;S.lever=[.5,.5];S.gear=[1,1];
    for(let i=0;i<60*30;i++){T+=1/60;step(1/60);}return {damage:S.damage,y:S.y};})()`);
  assert.equal(out.damage, 0, 'the open mouth and the sea beyond are safe water');
  assert.ok(out.y > southY(1400), 'she sails out to sea');
  assert.deepEqual(h.errors.map(String), []);
});

test('Big Bertha has clear water under the whole hull at Fuel quay, Explore and Reef Run starts', async t => {
  const model = await withLocalModelEnvironment(loadLuminanceModel);
  const h = createGameHarness();
  t.after(() => h.close());
  h.window.luminance = model;
  h.run("importedModels.set('luminance',luminance);setShip('luminance')");

  for(const selection of ['pick(0)', 'pick(3,true)', 'pick(3,"reef")']){
    h.run(selection);
    h.click('go');
    const result = h.read(`(() => {
      const outline=ownPoly(false);
      let reefDepth=-Infinity;
      for(let i=0;i<outline.length;i++){
        const [ax,ay]=outline[i],[bx,by]=outline[(i+1)%outline.length];
        const count=Math.ceil(Math.hypot(bx-ax,by-ay));
        for(let j=0;j<count;j++){
          const x=ax+(bx-ax)*j/count,y=ay+(by-ay)*j/count;
          reefDepth=Math.max(reefDepth,reefD(x,y));
        }
      }
      const shore=obstacles.some(o=>o.kind!=='boat'&&sat(outline,o.p));
      const collision=obstacles.some(o=>sat(ownPoly(),o.p));
      const [x,y]=[S.x,S.y];
      tideV=env.wk=env.sh=0;setWaves();
      for(let tick=0;tick<60;tick++)step(1/60);
      return {reefDepth,shore,collision,wreck:S.wreck,damage:S.damage,drift:Math.hypot(S.x-x,S.y-y)};
    })()`);
    assert.ok(result.reefDepth < -45, selection+' clears the visible reef shallows: '+result.reefDepth);
    assert.equal(result.shore, false, selection);
    assert.equal(result.collision, false, selection);
    assert.equal(result.wreck, false, selection);
    assert.equal(result.damage, 0, selection);
    assert.ok(result.drift < .5, selection+' can idle in place');
  }
});

test('Gow-zilla clears the width of the reef pass with its full hull in either direction', t => {
  const h = createGameHarness(); t.after(() => h.close());
  const clearance = h.read(`(() => {
    setShip('gow');
    let min = Infinity;
    const routeX = (y, side) => 44 * Math.exp(-(((y - southY(1080)) / 95) ** 2))
      + side * 33 * Math.exp(-(((y - MID_Y) / 85) ** 2)) * ssm(southY(1180),southY(1240),y);
    for(const side of [-1,1])for(const direction of [-1,1])for(let y=southY(800);y<=southY(1500);y+=2){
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

test('the inward and outward course plans clear the central reef with every yacht', t => {
  const h = createGameHarness(); t.after(() => h.close());
  const runs = h.read(`(() => {
    const results = [];
    for(const ship of ['super','ls','standard102','gow','luminance'])for(const outbound of [false,true]){
      setShip(ship);pick(3,outbound?'reef':false);start();
      const launch=[S.x,S.y],limit=outbound?southY(1580):760;
      let clearance=Infinity,passed=false;
      for(let i=0;i<1200;i++){
        updateNavigation(0);
        const [x,y]=target(),course=Math.atan2(y-S.y,x-S.x);
        const turn=Math.atan2(Math.sin(course-S.psi),Math.cos(course-S.psi));
        S.psi+=clamp(turn,-.05,.05);
        const hull=poly(S.x,S.y,S.psi,LEN,BEAM);
        for(let k=0;k<hull.length;k++){
          const a=hull[k],b=hull[(k+1)%hull.length];
          for(let j=0;j<1;j+=.1)clearance=Math.min(clearance,-reefD(a[0]+(b[0]-a[0])*j,a[1]+(b[1]-a[1])*j));
        }
        const previousX=S.x,previousY=S.y;
        S.x+=2*Math.cos(S.psi);S.y+=2*Math.sin(S.psi);
        if(outbound)reefRunCheck(previousX,previousY);
        if(outbound?S.y>limit:S.y<limit){passed=true;break;}
      }
      S.x=-30;S.y=MID_Y;updateNavigation(0);
      results.push({ship,outbound,launch,clearance,passed,west:target()[0],finishY:runFin()[1]});
    }
    return results;
  })()`);
  for(const {ship,outbound,launch,clearance,passed,west,finishY} of runs){
    const [x,y]=outbound?[0,southY(700)]:[0,finishY];
    assert.ok(Math.hypot(launch[0]-x,launch[1]-y)<1e-8,`${ship}: reef start is fixed in world coordinates`);
    assert.ok(passed&&clearance>8,`${ship}: ${outbound?'outbound':'inbound'} guide clearance ${clearance} m`);
    assert.ok(west < -20,`${ship}: the guide respects the western passage`);
  }
  assert.deepEqual(h.errors,[]);
});

test('Reef Run requires both marked gates in order before clearing the offshore finish', t => {
  const h = createGameHarness(); t.after(() => h.close());
  h.select('challengeSel', 'reef');
  h.click('go');
  const r = h.read(`(()=>{
    const speedAt=(x,y)=>Math.hypot(...tideAt(x,y,[0,0]));
    const launch=[S.x,S.y,S.psi],f=runFin();
    tideV=.6;const inPass=speedAt(24,southY(1000)),inHarbour=speedAt(0,300),offshore=speedAt(f[0],f[1]);
    const driveFrom=(x,y,psi=Math.PI/2)=>{
      Object.assign(S,{x,y,psi,u:2,v:0,r:0});T+=1/60;step(1/60);
    };
    driveFrom(f[0],f[1]-5);const skipped=!!S.runDone;
    const [inshore, offshoreGate]=REEF_GATE_STATIONS;
    driveFrom(0,offshoreGate-.01);const outOfOrder=S.reefGate;
    driveFrom(34,inshore-.01);const outsideGate=S.reefGate;
    driveFrom(0,inshore+.01,-Math.PI/2);const wrongWay=S.reefGate;
    driveFrom(0,inshore-.01);const first=S.reefGate;
    driveFrom(0,offshoreGate-.01);const second=S.reefGate;
    driveFrom(f[0],f[1]-5);
    const reached=!!S.runDone,ready=!!S.secureReady,doneBefore=S.done;allSecure();
    return {reefRun,stops,inPass,inHarbour,offshore,launch,finY:f[1],finishRadius:f[2],
      skipped,outOfOrder,outsideGate,wrongWay,first,second,reached,ready,doneBefore,done:S.done,banner};
  })()`);
  assert.equal(r.reefRun, true); assert.equal(r.stops, null);
  assert.ok(r.inPass > r.inHarbour && r.inHarbour > .3, 'the current strengthens through the pass');
  assert.equal(r.offshore, 0, 'the channel current dissipates offshore');
  assert.deepEqual(r.launch, [0,southY(700),Math.PI/2], 'starts inside the harbour pointing toward the reef pass');
  assert.ok(r.finY - r.finishRadius - 138.8 / 2 > southY(1470), 'the biggest yacht clears the reef before reaching the finish circle');
  assert.equal(r.skipped, false);
  assert.deepEqual([r.outOfOrder,r.outsideGate,r.wrongWay,r.first,r.second], [0,0,0,1,2]);
  assert.equal(r.reached, true); assert.equal(r.ready, true, 'the finish turns green and offers Safe passage'); assert.equal(r.doneBefore, false, 'it waits for the sign-off');
  assert.equal(r.done, true); assert.equal(r.banner, 'reef');
  assert.deepEqual(h.errors.map(String), []);
});

test('a yacht drifting in the pass has ground speed and can strike a fixed obstacle', t => {
  const h = createGameHarness(); t.after(() => h.close());
  h.click('go');
  const result = h.read(`(() => {
    tideV = .65;
    Object.assign(S, {x: 0, y: southY(890), psi: Math.PI/2, u: 0, v: 0, r: 0, damage: 0});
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
    Object.assign(S, {x: 390, y: southY(1390)});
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

test('Mission guidance rejoins the pass from open sea without cutting across reef or shore', t => {
  const h = createGameHarness(); t.after(() => h.close());
  const results = h.read(`(() => {
    setShip('gow');pick(3);start();
    return [[3800,0],[-3700,0],[1000,3400]].map(([x,y])=>{
      S.x=x;S.y=y;
      resetNavigation();
      let grounded=false,joined=false;
      for(let i=0;i<1000;i++){
        updateNavigation(1/60);
        const [tx,ty]=target();
        if(S.y>southY(1440)&&S.y<southY(1535)&&Math.abs(S.x)<20){joined=true;break;}
        const d=Math.hypot(tx-S.x,ty-S.y),heading=Math.atan2(ty-S.y,tx-S.x);
        if(d<1)break;
        const travel=Math.min(14,d);
        S.x+=Math.cos(heading)*travel;S.y+=Math.sin(heading)*travel;
        const hull=poly(S.x,S.y,heading,LEN,BEAM);
        grounded ||= hull.some(([x,y])=>reefD(x,y)>=0) || obstacles.some(o=>sat(hull,o.p));
      }
      return {grounded,joined};
    });
  })()`);
  for (const result of results) assert.deepEqual(result, {grounded:false,joined:true});
});
