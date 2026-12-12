import assert from 'node:assert/strict';
import test from 'node:test';
import { FUEL_QUAY_BERTHS } from '../src/harbour-challenges.js';
import { HULL, SHIPS } from '../src/levels.js';
import { planWaterRoute, segmentClear } from '../src/navigation.js';
import { PIER_66, buildPier66Harbour, pier66BridgePoint } from '../src/pier66.js';
import { SHARED_HARBOUR, buildSharedHarbour, sharedGuestBerths, sharedHarbourBerth, sharedHarbourStart } from '../src/shared-harbour.js';
import { loadLuminanceModel } from '../src/luminance-model.js';
import { createGameHarness } from './helpers/game-harness.mjs';
import { localGowModel, withLocalModelEnvironment } from './helpers/local-gow-model.mjs';

const rect = (left, top, right, bottom) => [[left, top], [right, top], [right, bottom], [left, bottom]];
const degrees = Math.PI / 180;
const dockingYachts = ['super', 'ls', 'standard102', 'gow'];
function hull(x, y, heading, length, beam) {
  const c = Math.cos(heading * degrees), s = Math.sin(heading * degrees);
  return HULL.map(([u, v]) => [x + u * length / 50 * c - v * beam / 9.4 * s,
    y + u * length / 50 * s + v * beam / 9.4 * c]);
}

function site(build) {
  const land = [], banks = [], docks = [], structures = [], boats = [], buoys = [];
  const bank = points => { land.push(points); banks.push(points); };
  const dock = points => { land.push(points); docks.push(points); };
  build({
    bank,
    dock,
    structure: points => { land.push(points); structures.push(points); },
    land: (...args) => bank(rect(...args)),
    pier: (...args) => dock(rect(...args)),
    isle: (x, y, radius) => land.push(Array.from({ length: 12 }, (_, i) => {
      const angle = i * Math.PI / 6;
      return [x + Math.cos(angle) * radius, y + Math.sin(angle) * radius];
    })),
    boat: (...args) => boats.push(hull(...args)),
    buoy: (x, y, type) => buoys.push({ point: [x, y], type })
  });
  return { land, banks, docks, structures, boats, buoys, obstacles: [...land, ...boats] };
}

const overlaps = (a, b) => a.some((point, i) => !segmentClear(point, a[(i+1) % a.length], [b])) ||
  b.some(point => !segmentClear(point, point, [a]));

test('the shared map keeps the measured Pier 66 core, with open water between every district', () => {
  const original = site(buildPier66Harbour);
  const { land, docks, structures, boats, buoys, obstacles } = site(buildSharedHarbour);
  assert.deepEqual(docks.slice(0, original.docks.length), original.docks);
  assert.deepEqual(structures.slice(0, original.structures.length), original.structures);
  assert.deepEqual(boats.slice(0, original.boats.length), original.boats);
  // Keep the old shore around the causeway and the smaller slips around it.
  // Sample the entire protected stretch so a future inlet cut cannot remove it.
  for (let y = -255; y <= 260; y += 5) {
    for (let x = -400; x <= 530; x += 10) {
      const point = [x, y];
      if (!segmentClear(point, point, original.land)) {
        assert.ok(!segmentClear(point, point, land), 'surveyed waterfront stays dry at ' + point);
      }
    }
  }
  for (const point of [[150,-242],[300,-242],[480,-242]]) {
    assert.ok(segmentClear(point, point, land, 5), 'Mercedes Canal stays open behind Pier North');
  }
  for (const polygon of obstacles) for (const [x, y] of polygon) {
    assert.ok(Math.abs(x) <= 2400 && Math.abs(y) <= 2400);
  }
  for (const boat of boats) {
    assert.ok(obstacles.every(other => other === boat || !overlaps(boat, other)), 'a scenery boat fits its berth');
  }
  for (const { point, type } of buoys) {
    assert.ok(segmentClear(point, point, obstacles, type === 'north' ? 1.43 : .8), 'marks stay in clear water');
  }
  // The offshore route can retain the game’s existing reef collision and water effects.
  assert.ok(segmentClear([0, 785], [0, 1620], obstacles, 38));
  const { x, y, radius } = SHARED_HARBOUR.anchorage;
  assert.ok(segmentClear([x, y], [x, y], obstacles, radius));
  for (const { x, z, w, d } of SHARED_HARBOUR.landmarks) {
    const corners = rect(x-w/2, z-d/2, x+w/2, z+d/2);
    assert.ok(corners.every(p => land.some(polygon => !segmentClear(p, p, [polygon]))), 'landmarks sit within their aprons');
  }
  for (const palm of SHARED_HARBOUR.palms) {
    assert.ok(land.some(polygon => !segmentClear(palm, palm, [polygon])), 'palms stand ashore');
  }
});

test('every fixed dock has a walking connection to shore', () => {
  const { banks, docks } = site(buildSharedHarbour);
  const pending = new Set(docks);
  const connected = [...banks];
  for (const part of connected) {
    for (const dock of pending) {
      if (!overlaps(part, dock)) continue;
      pending.delete(dock);
      connected.push(dock);
    }
  }
  assert.deepEqual([...pending], [], 'no dock or group of fingers floats away from shore');
});

test('Inlet Marina has a deep-water entrance, turning fairway and clear small-craft slip', t => {
  const { obstacles } = site(buildSharedHarbour);
  const game = createGameHarness({autoFrame:false});
  t.after(() => game.close());
  const reefDepth = game.run('reefD');
  const entrance = [[151, 728], [201, 728], [201, 849]];
  assert.ok(segmentClear(...entrance.slice(0, 2), obstacles, 6), 'clear approach around the end of the face dock');
  assert.ok(segmentClear(...entrance.slice(1), obstacles, 16), 'clear 32 m fairway for the resident boats');
  const checkHull = (x, y, bearing, manoeuvre) => {
    const yacht = hull(x, y, bearing, 20, 5.8);
    assert.ok(obstacles.every(p => !overlaps(yacht, p)), manoeuvre);
    assert.ok(yacht.every(p => reefDepth(...p) < 0), `${manoeuvre} without grounding`);
  };
  for (let x = 151; x <= 201; x += 2) checkHull(x, 728, 0, 'round the dock head');
  for (let y = 728; y <= 849; y += 2) checkHull(201, y, 90, 'enter along the fairway');
  for (let y of [728, 849]) for (let bearing = 0; bearing < 360; bearing += 10) {
    checkHull(201, y, bearing, 'turn in the fairway');
  }
  for (let x = 201; x <= 228; x++) checkHull(x, 849, 180, 'reverse between the fingers');
});

test('the fleet fuels alongside one continuous dock face', () => {
  const docks = [];
  buildSharedHarbour({
    land(){}, bank(){}, boat(){}, buoy(){}, isle(){}, pier(){}, structure(){},
    dock: (outline, detail) => { if (detail?.floating) docks.push(outline); }
  });
  const fuel = docks.find(outline => FUEL_QUAY_BERTHS.every(berth => !segmentClear(berth.dock, berth.dock, [outline])));
  assert.ok(fuel, 'all fuel assignments share one floating face');
  assert.ok(fuel.some(([,y]) => y < 430) && fuel.some(([,y]) => y >= 780), 'the face reaches both ends of the working quay');
});

test('both moving motor yachts match their collision size and fit beneath the closed bridge', t => {
  const game = createGameHarness({width:393,height:760,coarse:true});
  t.after(() => game.close());
  game.click('exploreMode');
  game.click('go');
  const traffic = game.read(`obstacles.filter(boat=>boat.tr).map(boat=>{
    const local = boat.mesh.clone();
    local.position.set(0,0,0);
    local.rotation.set(0,0,0);
    const dimensions = new T3.Box3().setFromObject(local,true).getSize(new T3.Vector3());
    return {name:local.name,dimensions:dimensions.toArray(),length:boat.l,beam:boat.b,
      airDraft:new T3.Box3().setFromObject(local,true).max.y,
      hull:local.children[0].name,drawables:local.children.length};
  })`);
  assert.deepEqual(traffic.map(boat => boat.length), [38, 42]);
  assert.deepEqual(traffic.map(boat => boat.name), ['Ivory motor yacht', 'Midnight motor yacht']);
  for (const boat of traffic) {
    assert.ok(Math.abs(boat.dimensions[0] - boat.length) < .001, 'rendered length matches the collision length');
    assert.ok(Math.abs(boat.dimensions[2] - boat.beam) < .001, 'rendered beam matches the collision beam');
    assert.ok(boat.airDraft > 6 && boat.airDraft < PIER_66.bridge.closedClearance);
    assert.equal(boat.hull, 'Raked motor yacht hull');
    assert.ok(boat.drawables <= 4, 'traffic shares a small draw-call budget');
  }
});

test('one yacht sails each way and both wait clear when the player occupies the bridge', t => {
  const game = createGameHarness({autoFrame:false});
  t.after(() => game.close());
  game.run("setShip('luminance')");
  game.click('exploreMode');
  game.click('go');
  const traffic = game.read(`(() => {
    Object.assign(S,{x:0,y:0,psi:-Math.PI/2,u:0,v:0,r:0});
    tideV=env.wk=env.sh=0;
    const yachts=obstacles.filter(o=>o.tr);
    const crossings=yachts.map(()=>[]);
    const shore=obstacles.filter(o=>!o.tr);
    const dt=.125;
    let bridgesClear=true,contact=false;
    for(let time=0;time<500;time+=dt){
      S.t=time;
      if(time===120)S.y=500;
      const before=yachts.map(o=>bridgeAcross(o.x,o.y));
      updateTraffic(dt);
      const own=ownPoly();
      for(const [i,o] of yachts.entries()){
        const across=bridgeAcross(o.x,o.y);
        if(across*before[i]<0)crossings[i].push(Math.sign(across));
        if(time<120&&Math.abs(across)<90)bridgesClear=false;
        if(sat(own,o.p)||shore.some(q=>Math.hypot(o.x-q.cx,o.y-q.cy)<o.r+q.r&&sat(q.p,o.p)))contact=true;
      }
      if(sat(yachts[0].p,yachts[1].p))contact=true;
    }
    return {crossings,bridgesClear,contact};
  })()`);
  assert.equal(traffic.bridgesClear, true, 'yachts wait in open water while Big Bertha is in the opening');
  assert.equal(traffic.contact, false, 'neither yacht overlaps shore, the player, or the other yacht');
  assert.deepEqual(traffic.crossings, [[-1, 1], [1, -1]], 'both cross and turn back under their own steering');
});

test('smaller marina yachts have lower profiles and keep their berth dimensions', t => {
  const game = createGameHarness();
  t.after(() => game.close());
  const boats = game.read(`obstacles.filter(boat=>boat.kind==='boat'&&!boat.tr).map(boat=>{
    const local=boat.mesh.clone();
    local.position.set(0,0,0);
    local.rotation.set(0,0,0);
    const bounds=new T3.Box3().setFromObject(local);
    const shell=local.children.find(mesh=>mesh.material?.customProgramCacheKey()==='antifoul');
    const dimensions=new T3.Box3().setFromObject(shell).getSize(new T3.Vector3());
    return {length:boat.l,beam:boat.b,hullLength:dimensions.x,hullBeam:dimensions.z,airDraft:bounds.max.y};
  })`);
  assert.ok(boats.length>10);
  for (const boat of boats) {
    assert.ok(Math.abs(boat.hullLength / boat.length - 1) < .01);
    assert.ok(Math.abs(boat.hullBeam - boat.beam) < .01);
    assert.ok(boat.airDraft > .19 * boat.length && boat.airDraft < .23 * boat.length);
  }
  const windowBands = game.read(`(()=>{
    const moored=obstacles.filter(boat=>boat.kind==='boat'&&!boat.tr);
    return [moored.find(boat=>boat.l>=20&&boat.l<30),moored.find(boat=>boat.l>=36)].map(boat=>{
    const local=boat.mesh.clone();
    local.position.set(0,0,0);
    local.rotation.set(0,0,0);
    local.updateMatrixWorld(true);
    const glass=local.children.find(mesh=>mesh.material?.emissive?.getHex()===0x1c2633);
    const ray=new T3.Raycaster();
    const direction=new T3.Vector3(0,0,-1);
    let bands=0,previous=false;
    for(let height=1;height<10;height+=.08){
      ray.set(new T3.Vector3(0,height,15),direction);
      const glazing=ray.intersectObject(glass,false).length>0;
      if(glazing&&!previous)bands++;
      previous=glazing;
    }
    return bands;
  });})()`);
  assert.deepEqual(windowBands,[1,2]);
});

test('the four docking yachts have room at their assigned berths and on their approaches', () => {
  const { obstacles } = site(buildSharedHarbour);
  const names = new Set();
  for (const id of dockingYachts) {
    const { L, B } = SHIPS[id];
    const start = sharedHarbourStart(id);
    const berth = sharedHarbourBerth(id);
    assert.ok(berth.length >= L + 8 && berth.width >= B);
    assert.ok(!names.has(berth.name));
    names.add(berth.name);
    assert.ok(obstacles.every(p => !overlaps(hull(...start, L, B), p)), id + ' has a clear spawn');
    assert.ok(obstacles.every(p => !overlaps(hull(berth.x, berth.y, berth.heading, L, B), p)), id + ' fits its berth');
    const goal = [berth.x, berth.y];
    const route = planWaterRoute(start.slice(0, 2), goal, SHARED_HARBOUR.navigation, obstacles, B/2+.6);
    assert.deepEqual(route.at(-1), goal, id + ' has a route to the right dock');
  }
  assert.deepEqual(sharedHarbourBerth('ziggy'), sharedHarbourBerth('standard102'));
  assert.deepEqual(sharedHarbourBerth('gow').dock, [PIER_66.outerDock.x, PIER_66.outerDock.y]);
  assert.equal(sharedHarbourBerth('luminance'), null);
  const { L, B } = SHIPS.luminance;
  const berthaStart = hull(...sharedHarbourStart('luminance'), L, B);
  assert.ok(obstacles.every(p => !overlaps(berthaStart, p)), 'Big Bertha has a clear free-cruise start');
});

test('guest berths fit the available yachts and have an approach from their Explore start', () => {
  const { obstacles } = site(buildSharedHarbour);
  const { angle, clearWidth } = PIER_66.bridge;
  obstacles.push(...SHARED_HARBOUR.navigationBarriers);
  assert.ok(sharedGuestBerths('super').length >= 2);
  const largeBerths = sharedGuestBerths('standard102');
  assert.ok(largeBerths.length > 0 && largeBerths.length < sharedGuestBerths('super').length);
  assert.deepEqual(sharedGuestBerths('luminance'), []);
  for (const id of dockingYachts) {
    const { L, B } = SHIPS[id];
    for (const berth of sharedGuestBerths(id)) {
      const label = id + ' at ' + berth.name;
      assert.ok(berth.length >= L + 8 && berth.width > B, label + ' has enough working room');
      const outline = hull(berth.x, berth.y, berth.heading, L, B);
      assert.ok(obstacles.every(p => !overlaps(outline,p)), label + ' has an empty berth');
      const start = sharedHarbourStart(id).slice(0,2), goal = [berth.x,berth.y];
      const route = planWaterRoute(start, goal, SHARED_HARBOUR.navigation, obstacles, B/2 + .6);
      assert.deepEqual(route.at(-1), goal, label + ' has a charted approach');
      const cs = Math.cos(angle), sn = Math.sin(angle);
      const across = ([x,y]) => -x*sn+y*cs;
      let previous = start;
      for (const next of route) {
        if (across(previous)*across(next) < 0) {
          const t = across(previous)/(across(previous)-across(next));
          const x = previous[0]+t*(next[0]-previous[0]), y = previous[1]+t*(next[1]-previous[1]);
          assert.ok(Math.abs(x*cs+y*sn) < (clearWidth - B)/2, label + ' crosses the bridge opening');
        }
        previous = next;
      }
    }
  }
});

test('the fuel quay and Mission use the same occupied quay, with a clear slot for each docking yacht', async t => {
  const gow = await localGowModel();
  const game = createGameHarness({ loadGowModel: async () => gow });
  t.after(() => game.close());
  for (const id of dockingYachts) {
    game.select('shipSel', id);
    await new Promise(resolve => setImmediate(resolve));
    game.select('challengeSel', '0');
    const fuelBerth = game.read('[slip.x,slip.y,slip.h,slip.len]');
    game.click('missionMode');
    assert.deepEqual(game.read('[slip.x,slip.y,slip.h,slip.len]'), fuelBerth, id + ' uses the same slot in Mission');
    if (id === 'gow') assert.equal(game.read('ownModelImported'), true);

    const result = game.read(`(() => {
      const {x,y,h}=slip, cs=Math.cos(h), sn=Math.sin(h);
      const along=([px,py])=>(px-x)*cs+(py-y)*sn;
      const neighbours=obstacles.filter(o=>o.kind==='boat'&&!o.tr&&o.x<-145&&o.x>-220&&o.y>380&&o.y<820);
      const limits=neighbours.map(o=>[Math.min(...o.p.map(along)),Math.max(...o.p.map(along))]);
      const moves=[h,h+Math.PI].map(psi=>{
        Object.assign(S,{x,y,psi});
        const stations=ownPoly(false).map(along);
        const first=Math.min(...stations), last=Math.max(...stations);
        const ahead=Math.min(...limits.filter(([a])=>a>last).map(([a])=>a-last));
        const astern=Math.min(...limits.filter(([,b])=>b<first).map(([,b])=>first-b));
        let clear=true;
        for(let offset=0;offset<=50;offset+=2){
          Object.assign(S,{x:x+offset*sn,y:y-offset*cs});
          const outline=ownPoly(false);
          if(obstacles.some(o=>sat(outline,o.p))||outline.some(p=>reefD(...p)>0)) clear=false;
        }
        for(const line of lines) Object.assign(line,{state:'idle',bol:null});
        Object.assign(S,{x,y,psi});
        mooredStart();
        return {ahead,astern,clear,lines:lines.filter(line=>line.state==='fast').length};
      });
      return {lines:neighbours.map(o=>o.lines.length),moves};
    })()`);
    assert.equal(result.lines.length, 4);
    assert.ok(result.lines.every(count => count >= 2), 'neighbours visibly moor to the shore');
    for (const {ahead,astern,clear,lines} of result.moves) {
      assert.ok(ahead >= 7 && ahead <= 40 && astern >= 7 && astern <= 40, id + ' has boats close by at both ends');
      assert.ok(clear, id + ' can move sideways into the slot heading either way');
      assert.ok(lines >= 2, id + ' can make fast heading either way');
    }
  }
  assert.deepEqual(game.errors, []);
});

test('changing Explore destination in the menu preserves the run and gives the guest quay working lines', t => {
  const game = createGameHarness();
  t.after(() => game.close());
  const selector = game.element('exploreDestination');
  assert.equal(game.element('exploreDestinationField').hidden, true);
  game.click('exploreMode');
  assert.equal(game.element('exploreDestinationField').hidden, false);
  assert.deepEqual([...selector.options].map(option => option.value), ['',...sharedGuestBerths('super').map(berth => berth.id)]);
  game.click('go');
  const start = game.read('[S.x,S.y,S.psi,S.t]');
  game.click('menuBtn');
  for (const berth of sharedGuestBerths('super')) {
    game.select('exploreDestination', berth.id);
    assert.equal(game.read('slip.name'), berth.name);
    assert.deepEqual(game.read('[S.x,S.y,S.psi,S.t]'), start);
    assert.equal(game.read('navCache.blocked'), false);
  }
  game.click('resume');
  game.run("Object.assign(S,{x:slip.x,y:slip.y,psi:slip.h});tideV=env.wk=env.sh=0;setWaves();mooredStart()");
  assert.ok(game.read("lines.filter(line=>line.state==='fast').length") >= 2);
  assert.equal(game.read('Boolean(S.done||S.secureReady)'), false);
});

test('Inlet Marina leaves clear water at the guest face and through the turning area', t => {
  const game = createGameHarness();
  t.after(() => game.close());
  game.click('exploreMode');
  const worst = game.read(`(() => {
    const {L,B} = SHIPS.standard102;
    const berth = sharedGuestBerths('standard102').find(q => q.id === 'inlet');
    const{heading,x,y}=berth;
    const poses = [[x,y,heading],[x,y,heading+180]];
    for(let track=110;track<=x;track+=2) poses.push([track,y,heading]);
    for(let turn=0;turn<360;turn+=10) poses.push([110,y,turn]);
    const yacht = poses.flatMap(([x,y,h]) => poly(x,y,h*D2R,L,B));
    const neighbours=obstacles.filter(o=>o.kind==='boat'&&o.y>780).flatMap(o=>o.p);
    return Math.max(...[...yacht,...neighbours].map(point => reefD(...point)));
  })()`);
  assert.ok(worst < -5, 'there is a clear bed under the largest guest, its turning room and nearby boats');
});

test('the largest yacht can clear the bridge and keep to the canal centre through the two bends', () => {
  const { obstacles } = site(buildSharedHarbour);
  const { L, B } = SHIPS.luminance;
  for (let along=-68; along<=68; along+=4) {
    const [x, y] = pier66BridgePoint(0, along);
    const outline = hull(x, y, PIER_66.bridge.angle / degrees + 90, L, B);
    assert.ok(obstacles.every(p => !overlaps(outline, p)), 'clear through the bridge at ' + along + ' m');
  }
  let start = SHARED_HARBOUR.canalCentreline[0];
  for (const end of SHARED_HARBOUR.canalCentreline.slice(1)) {
    const [dx, dy] = end.map((value, i) => value - start[i]);
    const heading = Math.atan2(dy, dx) / degrees;
    const steps = Math.ceil(Math.hypot(dx, dy) / 4);
    for (let i=0; i<=steps; i++) {
      const x = start[0] + dx*i/steps, y = start[1] + dy*i/steps;
      const outline = hull(x, y, heading, L, B);
      assert.ok(obstacles.every(p => !overlaps(outline, p)), 'clear along canal at ' + x + ',' + y);
    }
    start = end;
  }
});

test('every harbour choice shares one map, with four Explore berths and a free-cruise start', async t => {
  const gow = await localGowModel();
  const luminance = await withLocalModelEnvironment(loadLuminanceModel);
  const game = createGameHarness({ loadGowModel: async () => gow, loadLuminanceModel: async () => luminance });
  t.after(() => game.close());
  const layout = `({scene:lvG.uuid, obstacles:obstacles.map(o=>[o.kind,o.p,o.l,o.b]),
    buoys:buoys.map(b=>[b.x,b.y,b.t]), bollards:bollards.map(b=>[b.x,b.y,b.h])})`;
  const survey = `[GEO, Boolean(navCache.path.length), navCache.blocked,
    obstacles.filter(o=>sat(ownPoly(false),o.p)).length]`;
  const names = new Set();
  game.click('exploreMode');
  const common = game.read(layout);
  assert.equal(game.read('oceanExposure(waterSettings,0,northY(-1300)).value'),0);
  assert.equal(game.read('oceanExposure(waterSettings,0,northY(-1770)).value'),1);
  assert.ok(game.read('oceanExposure(waterSettings,0,southY(1485)).value')>.9);
  for (const id of dockingYachts) {
    game.select('shipSel', id);
    await new Promise(resolve => setImmediate(resolve));
    game.click('exploreMode');
    assert.equal(game.read('shipId'), id);
    assert.deepEqual(game.read(layout), common, id + ' keeps the same water and shores');
    assert.deepEqual(game.read(survey), [1, true, false, 0], id + ' starts on a clear route');
    if (id === 'gow') assert.equal(game.read('ownModelImported'), true);
    names.add(game.read('slip.name'));

    game.click('go');
    game.run(`Object.assign(S,{x:slip.x,y:slip.y,psi:slip.h});
      tideV=env.wk=env.sh=0;setWaves();mooredStart();
      for(let frame=0;frame<195;frame++){T+=FIXED_STEP;step(FIXED_STEP);}`);
    assert.ok(game.read("lines.filter(line=>line.state==='fast').length") >= 2, id + ' can make fast');
    assert.equal(game.read('Boolean(S.done||S.secureReady)'), false, 'Explore remains unscored');
    game.click('menuBtn');

    for (const option of [...game.element('challengeSel').options].filter(option=>!option.disabled)) {
      game.select('challengeSel', option.value);
      assert.deepEqual(game.read(layout), common, id + ' stays on the fixed map in ' + option.text);
      assert.deepEqual(game.read(survey), [1, true, false, 0], option.text + ' has a clear launch');
    }
    game.click('missionMode');
    assert.deepEqual(game.read(layout), common, id + ' takes the whole Mission through the same world');
    assert.deepEqual(game.read(survey), [1, true, false, 0]);
  }
  assert.equal(names.size, dockingYachts.length);
  game.select('shipSel', 'luminance');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(game.read('ownModelImported'), true);
  assert.deepEqual(game.read(layout), common, 'Big Bertha cruises in the same harbour');
  assert.deepEqual(game.read(survey), [1, false, false, 0], 'Big Bertha starts clear without a planned berth route');
  assert.deepEqual(game.read('[S.x,S.y]'), sharedHarbourStart('luminance').slice(0, 2));
  assert.deepEqual(game.errors, []);
});

test('the docking yachts use three fixed repair slips and the same Pier 66 and Reef Run', t => {
  const game=createGameHarness();
  t.after(()=>game.close());
  const yard=new Map(),face=new Set(),reef=new Set();
  for(const id of dockingYachts){
    game.run('setShip('+JSON.stringify(id)+')');
    game.select('challengeSel','6');
    yard.set(id,game.read('[slip.name,slip.len]'));
    game.select('challengeSel','pier66-arrival');
    face.add(JSON.stringify(game.read('[PIER_66.outerDock,slip.len,slip.h]')));
    game.select('challengeSel','reef');
    reef.add(JSON.stringify(game.read('[RUN_START,runFin(),S.x,S.y,S.psi]')));
  }
  assert.equal(new Set([...yard.values()].map(([name])=>name)).size,3);
  assert.deepEqual(yard.get('ls'),yard.get('gow'));
  assert.equal(face.size,1);
  assert.equal(reef.size,1);
});
