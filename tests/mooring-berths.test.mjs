import assert from 'node:assert/strict';
import test from 'node:test';
import { createGameHarness } from './helpers/game-harness.mjs';
import { localGowModel, withLocalModelEnvironment } from './helpers/local-gow-model.mjs';
import { loadLuminanceModel } from '../src/luminance-model.js';
import { loadZiggyModel } from '../src/ziggy-model.js';

function placeYacht(h, { level, x, y, heading, stage = 0, ship = 'super' }) {
  h.run(`
    setShip(${JSON.stringify(ship)});
    pick(${level});
    state = 'play';
    S.stage = ${stage};
    if (stops) setStop(S.stage);
    S.x = slip.x + ${x};
    S.y = slip.y + ${y};
    S.psi = slip.h + ${heading};
    for (const line of lines) {
      line.fx = S.x + line.a * Math.cos(S.psi) - line.b * Math.sin(S.psi);
      line.fy = S.y + line.a * Math.sin(S.psi) + line.b * Math.cos(S.psi);
    }
  `);
  h.click('linesT');
}

function castLine(h, index) {
  h.click(`#lnBody .ln[data-i="${index}"]`);
  return h.read(`(() => {
    const line = lines[${index}];
    if (!line.bol) return { state: line.state };
    const from = [line.fx, line.fy], to = [line.bol.x, line.bol.y];
    const dock = line.bol.dock;
    const obstructions = obstacles.filter(o => o !== dock && !segmentClear(from, to, [o.p]));
    const closestFinger = side => obstacles.filter(o => o.kind === 'pier' && (o.cx-slip.x)*side > 0 &&
      o.p[0][1] < slip.y && o.p[2][1] >= slip.y)
      .sort((a,b) => Math.abs(a.cx-slip.x)-Math.abs(b.cx-slip.x))[0];
    const pierSide = [-1,1].find(side => dock && dock === closestFinger(side));
    return { state: line.state, pierSide, obstructions: obstructions.map(o => o.kind) };
  })()`);
}

test('a stern line at the Inner Basin entrance uses the near finger without crossing a neighbour', t => {
  const h = createGameHarness();
  t.after(() => h.close());
  placeYacht(h, { level: 2, x: -.3, y: -36, heading: -.15 });
  assert.deepEqual(castLine(h, 3), { state: 'throw', pierSide: 1, obstructions: [] });
});

test('a spring across the Owner berth entrance lands on the first finger in its path', t => {
  const h = createGameHarness();
  t.after(() => h.close());
  placeYacht(h, { level: 3, x: 1, y: -16, heading: Math.PI / 2, stage: 2 });
  assert.deepEqual(castLine(h, 4), { state: 'throw', pierSide: -1, obstructions: [] });
});

test('two bow lines stay in the Owner berth even if a farther finger is visible past the pier tips', t => {
  const h = createGameHarness();
  t.after(() => h.close());
  placeYacht(h, { level: 3, x: 0, y: 0, heading: Math.PI / 15, stage: 2 });
  assert.deepEqual(castLine(h, 0), { state: 'throw', pierSide: -1, obstructions: [] });
  assert.deepEqual(castLine(h, 1), { state: 'throw', pierSide: 1, obstructions: [] });
});

for (const berth of [
  { name: 'Inner Basin', level: 2, stage: 0 },
  { name: 'Owner’s berth', level: 3, stage: 2 },
]) {
  test(`both Gow-zilla bow lines lead forward to their own fingers at ${berth.name}`, t => {
    const h = createGameHarness();
    t.after(() => h.close());
    placeYacht(h, { ship: 'gow', level: berth.level, stage: berth.stage, x: 0, y: 0, heading: 0 });
    for (const [index, pierSide] of [-1, 1].entries()) {
      assert.deepEqual(castLine(h, index), { state: 'throw', pierSide, obstructions: [] });
      const [ahead, reach] = h.read(`(() => {
        const line = lines[${index}];
        const dx = line.bol.x - line.fx, dy = line.bol.y - line.fy;
        return [dx * Math.cos(S.psi) + dy * Math.sin(S.psi), Math.hypot(dx, dy)];
      })()`);
      assert.ok(ahead > 4, `bow line should lead forward from the rendered fairlead, measured ${ahead} m from the force point`);
      assert.ok(reach <= 24, `bow line is ${reach} m from its bollard`);
    }
  });
}

test('Gow-zilla bow lines use the adjoining Inner Basin fingers when berthed bow-in', t => {
  const h = createGameHarness();
  t.after(() => h.close());
  placeYacht(h, { ship: 'gow', level: 2, x: .9, y: 5.2, heading: Math.PI });
  assert.deepEqual(castLine(h, 0), { state: 'throw', pierSide: 1, obstructions: [] });
  assert.deepEqual(castLine(h, 1), { state: 'throw', pierSide: -1, obstructions: [] });
});

test('lines on neighbouring yachts leave their fairleads toward their own side of the pier', t => {
  const h = createGameHarness();
  t.after(() => h.close());
  for (const level of [2, 3]) {
    const result = h.read(`(() => {
      pick(${level});start();sync3D(0);
      let count=0, wrongSide=0, blocked=0, detached=0;
      const positions=mooringLines.geometry.attributes.position.array;
      for(const boat of obstacles.filter(o=>o.lines?.length)){
        const cs=Math.cos(boat.psi),sn=Math.sin(boat.psi);
        for(const [socket,post] of boat.lines){
          const otherSide=-(post.x-boat.x)*sn+(post.y-boat.y)*cs;
          if(otherSide*socket[2]<=0)wrongSide++;
          const start=new T3.Vector3(...socket).applyMatrix4(boat.mesh.matrixWorld);
          if(!segmentClear([start.x,start.z],[post.x,post.y],
              obstacles.filter(o=>o!==boat&&o!==post.dock).map(o=>o.p)))blocked++;
          const ring=new T3.Vector3();
          for(let j=0;j<ML_R;j++)ring.add(new T3.Vector3().fromArray(positions,(count*(ML_N+1)*ML_R+j)*3));
          if(ring.multiplyScalar(1/ML_R).distanceTo(start)>.001)detached++;
          count++;
        }
      }
      return {count,wrongSide,blocked,detached};
    })()`);
    assert.ok(result.count >= 20);
    assert.deepEqual({wrongSide:result.wrongSide,blocked:result.blocked,detached:result.detached},
      {wrongSide:0,blocked:0,detached:0});
  }
});

test('a parted line still whips from the fairlead where it was fast', t => {
  const h = createGameHarness();
  t.after(() => h.close());
  placeYacht(h, { level: 0, x: 0, y: 0, heading: 0 });
  castLine(h, 2);
  const result = h.read(`(() => {
    const line=lines[2];
    const ringStart=mesh=>{
      const {R}=mesh.geometry.userData.rope,position=mesh.geometry.attributes.position.array;
      const center=new T3.Vector3();
      for(let i=0;i<R;i++)center.add(new T3.Vector3().fromArray(position,3*i));
      return own.worldToLocal(center.multiplyScalar(1/R));
    };
    line.state='fast';line.L0=.4;line.strain=2.25;S.u=.9;
    sync3D(0);const fast=ringStart(ropes[2]);
    step(1/60);sync3D(0);
    return {parted:line.state==='stowed',visible:whip[0].visible,delta:ringStart(whip[0]).distanceTo(fast)};
  })()`);
  assert.equal(result.parted, true);
  assert.equal(result.visible, true);
  assert.ok(result.delta < .001, `the rope jumped ${result.delta} m at the fairlead`);
});

test('standard yacht stern lines use the same black quarter fairleads alongside and stern-to', t => {
  const h = createGameHarness();
  t.after(() => h.close());
  for (const ship of ['super', 'ls', 'standard102']) {
    placeYacht(h, { ship, level: 0, x: 0, y: 0, heading: 0 });
    const fittings = h.read(`(() => {
      const hardware=ownModel.getObjectByName('Aft quarter fairleads');
      const slots=ownModel.userData.fairleads.filter(fit=>fit.station===-24);
      return {finish:hardware.material.color.getHexString(),quarters:[-1,1].map(side=>{
        const alongside=slots.find(fit=>fit.side===side&&fit.aft===false);
        const stern=slots.find(fit=>fit.side===side&&fit.aft===true);
        return {sharesExit:alongside.exit===stern.exit,x:stern.exit.position.x,z:stern.exit.position.z};
      })};
    })()`);
    assert.equal(fittings.finish, '141a20', ship);
    for (const [index, { sharesExit,x,z }] of fittings.quarters.entries()) {
      assert.equal(sharesExit, true, ship);
      assert.ok(x > -23.5 && x < -21 && z * (index === 0 ? -1 : 1) > 4, ship);
    }
    for (const index of [2, 3]) {
      assert.equal(castLine(h, index).state, 'throw', ship);
      const error = h.read(`(() => {
        const line=lines[${index}], [x,z]=aftFairlead(line.side);
        return Math.hypot(line.fx-S.x-x*Math.cos(S.psi)+z*Math.sin(S.psi),
          line.fy-S.y-x*Math.sin(S.psi)-z*Math.cos(S.psi));
      })()`);
      assert.ok(error < .001, ship);
    }
  }
});

test('every yacht leads its rendered ropes and hauling lines through the fitted fairleads', async t => {
  const h = createGameHarness();
  t.after(() => h.close());
  h.window.fittedGow = await localGowModel();
  h.window.fittedLuminance = await withLocalModelEnvironment(loadLuminanceModel);
  h.window.fittedZiggy = await withLocalModelEnvironment(loadZiggyModel);
  h.run(`importedModels.set('gow', fittedGow);
    importedModels.set('luminance', fittedLuminance);
    importedModels.set('ziggy', fittedZiggy);`);

  for (const ship of ['super', 'ls', 'standard102', 'gow', 'luminance', 'ziggy']) {
    const result = h.read(`(() => {
      setShip('${ship}');start();
      Object.assign(S,{x:114,y:124,psi:-1.12});RX=S.x;RY=S.y;RP=S.psi;
      Object.assign(ownDyn,{y:.35,rx:.08,rz:-.04});
      const sockets=ownModel.userData.fairleads??[];
      const ropeStart=mesh=>{
        if(!mesh.visible)return null;
        const {R}=mesh.geometry.userData.rope;
        const vertices=mesh.geometry.attributes.position;
        const center=new T3.Vector3();
        for(let j=0;j<R;j++)center.add(new T3.Vector3().fromBufferAttribute(vertices,j));
        return center.multiplyScalar(1/R);
      };
      return [[0,-1],[1,1],[2,-1],[3,1],[4,-1],[4,1],[5,-1],[5,1],[2,-1,true],[3,1,true]].map(([index,side,aft=false])=>{
        const line=lines[index],station=LINE_DEF[index][1];
        const matches=sockets.filter(f=>f.station===station&&f.side===side&&f.aft===aft);
        if(matches.length!==1)return {index,side,aft,matches:matches.length};
        const {exit}=matches[0];
        sync3D(0);
        const expected=exit.getWorldPosition(new T3.Vector3());
        let parent=exit.parent;
        while(parent&&parent!==ownModel)parent=parent.parent;
        const onSide=Math.sign(own.worldToLocal(expected.clone()).z)===side;
        Object.assign(line,{side,aft,bol:{x:expected.x+9,y:expected.z+4,top:1.6},good:true,t:.6,prog:.5,L0:13});
        const errors=[];
        for(const state of ['throw','haul','fast']){
          line.state=state;sync3D(0);
          const drawings=state==='throw'?[leads[index]]:state==='haul'?[leads[index],ropes[index]]:[ropes[index]];
          for(const mesh of drawings)errors.push(ropeStart(mesh)?.distanceTo(expected)??null);
        }
        line.state='stowed';
        return {index,side,aft,attached:parent===ownModel&&onSide,errors};
      });
    })()`);
    for (const socket of result) {
      const context = `${ship} fairlead: ${JSON.stringify(socket)}`;
      assert.equal(socket.attached, true, context);
      assert.equal(socket.errors.length, 4, context);
      assert.ok(socket.errors.every(gap => Number.isFinite(gap) && gap < .001), context);
    }

    if (ship !== 'gow' && ship !== 'luminance') continue;
    const sternLeads = h.read(`(() => {
      pick(3);S.stage=2;setStop(2);
      RX=S.x=slip.x;RY=S.y=slip.y;RP=S.psi=slip.h;
      return lines.slice(2,4).map(line=>{
        const [post,distance]=pickBol(line);
        if(!post)return {visible:false};
        Object.assign(line,{bol:post,state:'fast',L0:distance+.4});sync3D(0);
        const {geometry,visible}=ropes[line.i],{N,R}=geometry.userData.rope;
        const vertices=geometry.attributes.position,hits=[];
        let previous;
        for(let i=0;i<=N;i++){
          const center=new T3.Vector3();
          for(let j=0;j<R;j++)center.add(new T3.Vector3().fromBufferAttribute(vertices,i*R+j));
          center.multiplyScalar(1/R);
          if(previous){
            const delta=center.clone().sub(previous),length=delta.length();
            const ray=new T3.Raycaster(previous,delta.normalize(),.0001,length);
            hits.push(...ray.intersectObject(ownModel,true).map(hit=>hit.object.name||hit.object.material?.name));
          }
          previous=center;
        }
        line.state='stowed';
        return {visible,hits};
      });
    })()`);
    assert.deepEqual(sternLeads, [{visible:true,hits:[]},{visible:true,hits:[]}], `${ship} stern leads at the Owner’s berth`);
  }
});

test('Med moor stern lines run straight astern from their own fairleads on every hull', async t => {
  const h = createGameHarness();
  t.after(() => h.close());
  h.window.fittedGow = await localGowModel();
  h.window.fittedLuminance = await withLocalModelEnvironment(loadLuminanceModel);
  h.window.fittedZiggy = await withLocalModelEnvironment(loadZiggyModel);
  h.run(`importedModels.set('gow', fittedGow);
    importedModels.set('luminance', fittedLuminance);
    importedModels.set('ziggy', fittedZiggy);`);

  for (const ship of ['super', 'ls', 'standard102', 'gow', 'luminance', 'ziggy']) {
    placeYacht(h, { ship, level: 1, x: 0, y: 0, heading: 0 });
    assert.equal(castLine(h, 2).state, 'throw', `${ship} port stern throw`);
    assert.equal(castLine(h, 3).state, 'throw', `${ship} starboard stern throw`);
    if (ship === 'super') assert.equal(castLine(h, 5).state, 'stowed', 'an aft spring cannot run astern through the hull');
    const result = h.read(`(() => {
      for(const line of lines.slice(2,4)) { line.state='fast';line.L0=line.dist+2; }
      RX=S.x;RY=S.y;RP=S.psi;
      sync3D(0);
      return lines.slice(2,4).map(line=>{
        const [station,offset]=aftFairlead(line.side),cs=Math.cos(S.psi),sn=Math.sin(S.psi);
        const dx=line.bol.x-S.x,dy=line.bol.y-S.y;
        const geometry=ropes[line.i].geometry, {N,R}=geometry.userData.rope;
        const positions=geometry.attributes.position.array;
        let previous=null, hits=0;
        for(let i=0;i<=N;i++){
          const center=new T3.Vector3();
          for(let j=0;j<R;j++)center.add(new T3.Vector3().fromArray(positions,(i*R+j)*3));
          center.multiplyScalar(1/R);
          if(previous){
            const delta=center.clone().sub(previous);
            const ray=new T3.Raycaster(previous,delta.clone().normalize(),0,delta.length());
            hits+=ray.intersectObject(ownModel,true).length;
          }
          previous=center;
        }
        const originGap=Math.hypot(line.fx-S.x-station*cs+offset*sn,line.fy-S.y-station*sn-offset*cs);
        return {side:line.side,aft:Boolean(line.aft),hits,originGap,
          leadAft:station-(dx*cs+dy*sn),lateral:-dx*sn+dy*cs-offset};
      });
    })()`);
    for (const [index, line] of result.entries()) {
      const detail = `${ship} stern lead: ${JSON.stringify(line)}`;
      assert.equal(line.side, index === 0 ? -1 : 1, detail);
      assert.equal(line.aft, true, detail);
      assert.equal(line.hits, 0, detail);
      assert.ok(line.originGap < .001, detail);
      assert.ok(line.leadAft > 0 && Math.abs(line.lateral) < .6, detail);
    }
  }
});

test('a rethrown stern line uses a different safe bollard when available', t => {
  const h = createGameHarness();
  t.after(() => h.close());
  placeYacht(h, { level: 1, x: 0, y: 0, heading: 0 });
  assert.equal(castLine(h, 2).state, 'throw');
  assert.equal(castLine(h, 3).state, 'throw');
  const original = h.read('[lines[2].bol.x,lines[2].bol.y]');
  h.run('lines[2].state="fast"; updateMooringUI();');
  h.click('#lnBody .ln[data-i="2"]');
  h.click('lgBtn');
  assert.equal(h.run('lines[2].state'), 'stowed');
  assert.equal(castLine(h, 2).state, 'throw');
  assert.ok(h.run('lines[2].aft && lines[2].bol!==lines[3].bol'));
  assert.notDeepEqual(h.read('[lines[2].bol.x,lines[2].bol.y]'), original);

  h.run('lines[2].state="fast"; updateMooringUI();');
  h.click('#lnBody .ln[data-i="2"]');
  h.click('lgBtn');
  h.run('bollards=[lines[2].bol];');
  assert.equal(castLine(h, 2).state, 'throw');
  assert.equal(h.run('lines[2].bol===bollards[0]'), true);
});
