import assert from 'node:assert/strict';
import test from 'node:test';
import { PIER_66, PIER_66_BRIDGE_FENDERS, buildPier66Harbour, pier66BridgePoint } from '../src/pier66.js';
import { segmentClear } from '../src/navigation.js';
import { createGameHarness } from './helpers/game-harness.mjs';
import { localGowModel, withLocalModelEnvironment } from './helpers/local-gow-model.mjs';
import { loadLuminanceModel } from '../src/luminance-model.js';

async function pierGame(t) {
  const model = await localGowModel();
  const game = createGameHarness({loadGowModel: async () => model});
  t.after(() => game.close());
  game.select('shipSel', 'gow');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(game.read('ownModelImported'), true);
  return game;
}

test('Pier 66 has one metre-scale harbour, a 125 ft bridge entrance and a clear outside face dock', async t => {
  const game = await pierGame(t);
  const { bridge, outerDock, departureFinish } = PIER_66;
  assert.equal(bridge.clearWidth, 125 * .3048);
  assert.equal(bridge.closedClearance, 55 * .3048);
  assert.ok(Math.abs(Math.hypot(outerDock.x, outerDock.y)-145.65)<3);
  const westInner = Math.max(...PIER_66_BRIDGE_FENDERS[0].map(([x]) => x));
  const eastInner = Math.min(...PIER_66_BRIDGE_FENDERS[1].map(([x]) => x));
  const west = pier66BridgePoint(westInner,0), east = pier66BridgePoint(eastInner,0);
  assert.ok(Math.abs(Math.hypot(east[0]-west[0],east[1]-west[1])-bridge.clearWidth)<1e-9);

  game.select('challengeSel', 'pier66-arrival');
  assert.equal(game.element('challengeSel').selectedOptions[0].textContent, 'Pier 66 Arrival');
  assert.deepEqual(game.read('[LEN,BEAM,GEO]'), [86.01,14.2,1]);
  assert.deepEqual(game.read('[S.x,S.y]'), departureFinish);
  assert.equal(game.read('lvG.getObjectByName("SE 17th Street Causeway Bridge") != null'), true);
  const parkedCars = game.read(`(() => {
    const waterfront=lvG.getObjectByName('Marina and resort detail');
    const matrix=new T3.Matrix4(), scale=new T3.Vector3(), point=new T3.Vector3();
    let cars=0, onshore=0;
    for(let i=0;i<waterfront.count;i++){
      waterfront.getMatrixAt(i,matrix);
      scale.setFromMatrixScale(matrix);
      if(Math.abs(scale.x-1.81)>.01||Math.abs(scale.z-4.35)>.01)continue;
      cars++;
      point.setFromMatrixPosition(matrix);
      if(obstacles.some(o=>o.kind==='land'&&inside([point.x,point.z],o.p)))onshore++;
    }
    return {cars,onshore};
  })()`);
  assert.ok(parkedCars.cars >= 8);
  assert.equal(parkedCars.onshore,parkedCars.cars);
  const insideBoats = game.read("obstacles.filter(o=>o.kind==='boat'&&!o.tr&&o.x>0&&o.y>-205&&o.y<-60).map(o=>o.lines.length)");
  assert.equal(insideBoats.length, 7);
  assert.ok(insideBoats.every(count => count >= 2), 'the inner yachts have working lines to their fingers');

  const layout = game.read('obstacles.map(o=>[o.kind,o.p])');
  const arrivalBerth = game.read('slip');
  game.select('challengeSel', 'pier66-departure');
  assert.equal(game.element('challengeSel').selectedOptions[0].textContent, 'Pier 66 Departure');
  assert.deepEqual(game.read('obstacles.map(o=>[o.kind,o.p])'), layout);
  assert.deepEqual(game.read('slip'), arrivalBerth);
  assert.ok(arrivalBerth.x < outerDock.x && arrivalBerth.y < 0);
  assert.ok(arrivalBerth.len >= 86.01 && arrivalBerth.len < outerDock.length);
  assert.equal(game.read('obstacles.some(wall=>sat(ownPoly(),wall.p))'), false);

  const clear = game.run(`(() => {
    const angle=PIER_66.bridge.angle+Math.PI/2;
    for(let station=-55;station<=55;station+=3){
      const [x,y]=pier66BridgePoint(0,station);
      if(obstacles.some(o=>sat(poly(x,y,angle,LEN,BEAM),o.p)))return false;
    }
    return true;
  })()`);
  assert.equal(clear,true,'the selected yacht can clear the full span');
  assert.deepEqual(game.errors,[]);
});

test('Pier North keeps a working face dock, short fingers and independent fairways', () => {
  const banks = [], docks = [], boats = [];
  buildPier66Harbour({
    bank: points => banks.push(points),
    dock: points => docks.push(points),
    boat: (...spec) => boats.push(spec),
    structure: () => {}
  });
  const [face, ...otherDocks] = docks;
  assert.deepEqual(face, [[42,-204],[50.5,-204],[83.5,-59],[75,-59]], 'the outer face keeps its original footprint');
  const [northX, northY] = face[0];
  const [southX, southY] = face[3];
  const { length, heading } = PIER_66.outerDock;
  const ux = (southX - northX) / length, uy = (southY - northY) / length;
  const pierLocal = ([x, y]) => [(x - northX) * ux + (y - northY) * uy, (x - northX) * uy - (y - northY) * ux];
  const pierWorld = (along, shoreward) => [northX + along * ux + shoreward * uy, northY + along * uy - shoreward * ux];
  const innerDocks = otherDocks.filter(dock => dock.every(([x, y]) => x > 0 && y < 0)).map(dock => dock.map(pierLocal));
  const spine = innerDocks.find(([[start],, [end]]) => end - start > 40);
  assert.ok(spine && !segmentClear(pierWorld(...spine[2]), pierWorld(...spine[2]), banks), 'the inner spine connects to shore');
  const rows = innerDocks.filter(dock => dock !== spine).map(([a,b,c]) => [a[0], c[0], a[1], b[1]]);
  assert.equal(rows.filter(row => row[2] < 8).length, 4, 'the outside dock has four short inside fingers');
  assert.equal(rows.filter(row => row[2] > 50).length, 4, 'the inner spine has fingers on both sides');
  assert.ok(rows.every(([start,end]) => end - start < 4));

  const innerBoats = boats.filter(([x,y]) => x > 0 && y < 0);
  const hulls = [];
  for (const [x, y, bearing, hullLength, beam] of innerBoats) {
    assert.equal(Math.abs(bearing - heading), 90, 'yachts lie alongside the transverse fingers');
    const [s,t] = pierLocal([x,y]);
    assert.ok(rows.some(([start,end,near,far]) => {
      const gap = Math.max(start - (s + beam/2), s - beam/2 - end);
      return gap > .5 && gap < 4 && t - hullLength/2 >= near - 1 && t + hullLength/2 <= far + 1;
    }), 'each yacht has a finger alongside its hull');
    hulls.push([
      pierWorld(s - beam/2, t - hullLength/2), pierWorld(s + beam/2, t - hullLength/2),
      pierWorld(s + beam/2, t + hullLength/2), pierWorld(s - beam/2, t + hullLength/2)
    ]);
  }
  const fixed = [...banks, ...docks, ...hulls];
  assert.ok(segmentClear(pierWorld(-16, 40), pierWorld(112, 40), fixed, 6),
    'the main inside fairway stays open from the north');
  assert.ok(segmentClear(pierWorld(-16, 106), pierWorld(39, 106), fixed, 6),
    'boats can also enter the shore side of the inner spine');
});

test('Pier 66 guidance takes Gow and Big Bertha off the quay and through the opening without clipping the fenders', async t => {
  const game = createGameHarness({ autoFrame: false });
  t.after(() => game.close());
  game.window.gow = await localGowModel();
  game.window.bertha = await withLocalModelEnvironment(loadLuminanceModel);
  game.run("importedModels.set('gow',gow);importedModels.set('luminance',bertha)");

  for (const id of ['gow', 'luminance']) {
    game.run(`setShip('${id}')`);
    for (const event of ['arrival', 'departure']) {
      game.run(`pick(LEVELS.findIndex(level=>level.pier66===${JSON.stringify(event)}));`);
      const result = game.read(`(() => {
        const phases = [];
        const stepDistance = 1.4, turnRadius = LEN * .38;
        for(let i=0;i<1500;i++){
          updateNavigation(.05);
          const phase = navCache.key.split('|').at(-1);
          if(phase!==phases.at(-1))phases.push(phase);
          const [tx,ty] = target();
          if(S.pierBridgeCleared&&phase==='b')return {phases,reached:true};
          const bearing = Math.atan2(ty-S.y,tx-S.x);
          const correction = Math.atan2(Math.sin(bearing-S.psi),Math.cos(bearing-S.psi));
          if(phase!=='pier-off-dock')S.psi+=clamp(correction,-stepDistance/turnRadius,stepDistance/turnRadius);
          const travelHeading = phase==='pier-off-dock'?bearing:S.psi;
          const {x,y} = S;
          S.x+=stepDistance*Math.cos(travelHeading);
          S.y+=stepDistance*Math.sin(travelHeading);
          checkPier66Bridge(x,y);
          const hull = ownPoly();
          const contact = obstacles.find(o=>!o.tr&&Math.hypot(o.cx-S.x,o.cy-S.y)<o.r+LEN/2+3&&sat(hull,o.p));
          if(contact)return {phases,contact:[contact.kind,contact.cx,contact.cy],position:[S.x,S.y]};
        }
        return {phases,reached:false};
      })()`);
      assert.equal(result.reached, true, id + ' ' + event + ' ' + JSON.stringify(result));
      if(event==='arrival')assert.deepEqual(result.phases,['bridge-align','bridge','b'],id+' arrival');
      else assert.deepEqual(result.phases.filter(phase=>phase!=='bridge-align'),['pier-off-dock','bridge','b'],id+' departure');
    }
  }
});

test('Pier 66 Departure starts made fast and needs the bridge and released lines to finish', async t => {
  const game = await pierGame(t);
  game.select('challengeSel', 'pier66-departure');
  game.click('go');
  assert.equal(game.read('S.mode'), 'depart');
  assert.ok(game.read('lines.filter(l=>l.state==="fast").length')>=2);
  assert.ok(game.read('S.fendN[0]+S.fendN[1]')>0);
  assert.ok(game.read('!navCache.blocked && navCache.path.length>0'));

  game.run('S.t=20;tideV=0;[S.x,S.y]=PIER_66.departureFinish;step(FIXED_STEP);');
  assert.equal(game.read('S.done'), false, 'jumping past the bridge does not finish');
  game.run('const [pastX,pastY]=pier66BridgePoint(45,-2);[S.x,S.y]=pier66BridgePoint(45,2);checkPier66Bridge(pastX,pastY);');
  assert.equal(game.read('Boolean(S.pierBridgeCleared)'), false, 'a crossing outside the fenders does not qualify');
  game.run('S.psi=PIER_66.bridge.angle+Math.PI/2;[S.x,S.y]=pier66BridgePoint(0,1);checkPier66Bridge(...pier66BridgePoint(0,-1));');
  assert.equal(game.read('S.pierBridgeCleared'), true);
  game.run('[S.x,S.y]=PIER_66.departureFinish;letGo();step(FIXED_STEP);');
  assert.equal(game.read('S.done'), true);
  assert.equal(game.read('banner'), 'dep');
  assert.equal(game.element('rNext').hidden, true);
  assert.deepEqual(game.errors,[]);
});

test('an arrival needs the bridge and two fast lines, and every restart draws a new current', async t => {
  const game = await pierGame(t);
  game.select('challengeSel', 'pier66-arrival');
  const currents = [];
  for(let i=0;i<12;i++){
    game.run('start();');
    currents.push(game.read('tideV * KN'));
  }
  const north = currents.filter(speed=>speed<0),south=currents.filter(speed=>speed>0);
  assert.ok(north.length>0 && south.length>0);
  assert.ok(new Set(currents).size === currents.length);
  assert.ok(currents.every(speed=>Math.abs(speed)>=.40 && Math.abs(speed)<=1.50));
  game.frame();
  assert.match(game.element('pierCurrentValue').textContent, /(?:N|S) [0-9]+\.[0-9] kn/);

  game.run('S.psi=PIER_66.bridge.angle-Math.PI/2;[S.x,S.y]=pier66BridgePoint(0,-1);checkPier66Bridge(...pier66BridgePoint(0,1));');
  assert.equal(game.read('S.pierBridgeCleared'),true);
  assert.deepEqual(game.read('tideAt(100,0,[0,0]).map(Math.abs).every((speed,i)=>speed<Math.abs(tideAt(0,0,[0,0])[i]))'),true);
  game.run('tideV=env.wk=env.sh=0;setWaves();Object.assign(S,{x:slip.x,y:slip.y,psi:slip.h});mooredStart();');
  game.run('for(let i=0;i<195;i++){T+=FIXED_STEP;step(FIXED_STEP)}');
  assert.equal(game.read('S.secureReady'),true);
  game.frame();
  game.click('secureBtn');
  assert.equal(game.read('banner'),'won');
  const layout = game.read('obstacles.filter(o=>!o.tr).map(o=>[o.kind,o.p])');
  game.select('challengeSel','0');
  assert.deepEqual(game.read('obstacles.filter(o=>!o.tr).map(o=>[o.kind,o.p])'),layout);
  assert.equal(game.read('lvG.getObjectByName("SE 17th Street Causeway Bridge") != null'), true);
  game.frame();
  assert.equal(game.element('pierCurrent').hidden,false);
  assert.deepEqual(game.errors,[]);
});
