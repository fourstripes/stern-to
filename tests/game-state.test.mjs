import assert from 'node:assert/strict';
import test from 'node:test';
import { createGameHarness } from './helpers/game-harness.mjs';

function game(t) {
  const harness = createGameHarness();
  t.after(() => harness.close());
  return harness;
}

test('changing challenges uses the selected weather, not the previous mission storm', t => {
  const g = game(t);
  g.run('pick(3);S.leg0={wk:22,sh:1.2};nightEnv0={wk:28,sh:1.4};env.wk=28;env.sh=1.4;pick(0);');
  assert.deepEqual(g.read('[env.wk,env.sh]'), [5, .2]);
  assert.equal(g.element('cW').value, '5');
  assert.equal(g.element('cS').value, '0.2');
});

test('restart preserves custom conditions and resets mission traffic and transient clocks', t => {
  const g = game(t);
  g.run(`
    pick(3);
    $('cW').oninput({target:{value:'18'}});
    $('cD').oninput({target:{value:'150'}});
    $('cS').oninput({target:{value:'0.8'}});
    S.leg0={wk:3,sh:.1};env.wk=29;env.sh=1.5;T=900;toastT=800;
    for(const o of obstacles)if(o.tr){o.x=777;o.y=888;o.tr.st='done';o.tr.i=3;o.tr.v=4;o.tr.said=true;}
    reset();
  `);
  assert.deepEqual(g.read('[env.wk,env.wFrom,selectedWeather.sh,env.sh,T,toastT,S.t]'), [18, 150, .8, .3, 0, 0, 0]);
  const traffic = g.read('obstacles.filter(o=>o.tr).map(o=>({x:o.x,y:o.y,origin:o.tr.origin,state:o.tr.st,index:o.tr.i,speed:o.tr.v,said:o.tr.said}))');
  assert.equal(traffic.length, 2);
  for (const boat of traffic) {
    assert.equal(boat.x, boat.origin.x);
    assert.equal(boat.y, boat.origin.y);
    assert.equal(boat.state, 'wait');
    assert.equal(boat.index, 1);
    assert.equal(boat.speed, 0);
    assert.equal(boat.said, false);
  }
});

test('restart or a new challenge cancels a pending passage', t => {
  const g = game(t);
  g.run('state="play";passage();advancePassage(.3);reset();');
  assert.equal(g.run('advancePassage(10)'), false);
  assert.equal(g.run('lvI'), 0);
  assert.equal(g.element('fade').classList.contains('on'), false);
  g.run('passage();pick(2);');
  assert.equal(g.run('advancePassage(10)'), false);
  assert.equal(g.run('lvI'), 2);
});

test('passage advances only with simulation time and carries voyage position and totals', t => {
  const g = game(t);
  g.run('state="play";S.x=31;S.y=284;S.psi=.42;S.damage=23;S.hits=2;S.t=96;S.u=3;passage();');
  assert.equal(g.run('advancePassage(0)'), false);
  assert.equal(g.run('advancePassage(.69)'), false);
  assert.equal(g.run('lvI'), 0);
  assert.equal(g.run('advancePassage(.01)'), true);
  assert.deepEqual(g.read('[lvI,S.damage,S.hits,S.t,S.u,S.legT0,S.passing]'), [1, 23, 2, 96, 3, 96, false]);
  assert.deepEqual(g.read('[S.x,S.y,S.psi]'),[31,284,.42]);
  assert.equal(g.element('fade').classList.contains('on'), false);
});

test('SAT resolves a fully contained hull in one separation', t => {
  const g = game(t);
  assert.equal(g.run(`(() => {
    const hull=[[-1,-1],[1,-1],[1,1],[-1,1]],quay=[[-5,-5],[5,-5],[5,5],[-5,5]];
    const hit=sat(hull,quay);
    if(!hit||hit.depth!==6)return false;
    return sat(hull.map(p=>[p[0]+hit.n[0]*hit.depth,p[1]+hit.n[1]*hit.depth]),quay)===null;
  })()`), true);
});

test('crossing edges apply a midships impact at the overlap rather than the stern', t => {
  const g = game(t);
  const result = g.read(`(() => {
    tideV=0;
    Object.assign(S,{x:0,y:0,psi:0,u:0,v:.12,r:0,t:10,fend:0,fendN:[0,0]});
    const p=[[-.25,-8],[.25,-8],[.25,8],[-.25,8]],hull=ownPoly();
    obstacles=[{kind:'quay',p,cx:0,cy:0,r:8.1}];
    const hasVertex=hull.some(v=>inside(v,p))||p.some(v=>inside(v,hull));
    return {hasVertex,touching:collide(),v:S.v,r:S.r};
  })()`);
  assert.equal(result.hasVertex, false);
  assert.equal(result.touching, true);
  assert.ok(result.v < 0, 'the yacht separates after the impact');
  assert.ok(Math.abs(result.r) < .0002, 'the centred blow does not pivot the hull');
});

test('moving traffic transfers a collision to a stationary yacht', t => {
  const g = game(t);
  const setup = speed => `
    reset();tideV=0;S.x=0;S.y=0;S.psi=0;S.t=10;
    obstacles=[{kind:'boat',p:poly(0,28.5,-Math.PI/2,50,9.4),cx:0,cy:28.5,x:0,y:28.5,r:26,psi:-Math.PI/2,tr:{st:'go',v:${speed},stopT:0}}];
    collide();
  `;
  g.run(setup(0));
  assert.equal(g.run('S.damage'), 0);
  g.run(setup(4));
  assert.ok(g.run('S.damage') > 0);
  assert.equal(g.run('S.hits'), 1);
  assert.equal(g.run('obstacles[0].tr.v'), 0);
});

test('traffic cannot start moving during a zero-time or menu update', t => {
  const g = game(t);
  g.run('pick(0);const launch=obstacles.find(o=>o.tr);S.x=launch.x;S.y=launch.y;state="play";updateTraffic(0);');
  assert.equal(g.run('obstacles.find(o=>o.tr).tr.st'), 'wait');
  g.run('state="menu";updateTraffic(1);');
  assert.equal(g.run('obstacles.find(o=>o.tr).tr.st'), 'wait');
  g.run('state="play";updateTraffic(1/60);');
  assert.equal(g.run('obstacles.find(o=>o.tr).tr.st'), 'go');
});

test('an anchor stops reporting dragging once the chain is slack', t => {
  const g = game(t);
  g.run(`
    state='play';tideV=env.wk=env.sh=0;obstacles=[];S.x=0;S.y=0;S.psi=0;
    S.anchors=[{side:-1,x:30,y:-2.4,L0:20,held:true,set:true,drag:true}];
    step(1/60);
  `);
  assert.equal(g.run('S.anchors[0].drag'), false);
});

test('a dragged anchor inside the ring cannot complete the anchorage if it was dropped outside', t => {
  const g = game(t);
  g.run(`
    pick(3);state='play';tideV=env.wk=env.sh=0;obstacles=[];setStop(3);
    S.x=slip.x+slip.len/4;S.y=slip.y;S.psi=0;S.u=2;
    S.anchors=[{side:-1,x:slip.x,y:slip.y,dropX:slip.x-slip.len/2-8,dropY:slip.y,
      L0:anchorGear.depth+2,held:true,set:true,drag:true,landed:true}];
    step(1/60);
  `);
  assert.equal(g.run('S.anchors[0].drag'), true);
  assert.ok(g.run('Math.hypot(S.anchors[0].x-slip.x,S.anchors[0].y-slip.y)<slip.len/2'));
  assert.equal(g.run('S.svc'), null);
  assert.equal(g.run('S.done'), false);
});

test('an anchor dropped in the ring completes on its first contact with the bottom while the yacht still moves', t => {
  const g = game(t);
  g.run(`
    pick(3);state='play';tideV=env.wk=env.sh=0;obstacles=[];setStop(3);
    waterSettings.ocean=null;S.nightOn=true;S.night=1;setWaves();
    S.x=slip.x-19.4;S.y=slip.y+2.4;S.psi=0;S.u=1;
    S.anchors=[{side:-1,x:slip.x,y:slip.y,dropX:slip.x,dropY:slip.y,
      L0:anchorGear.depth-.01,held:true,paying:true}];
    step(FIXED_STEP);
  `);
  assert.ok(g.run('S.anchors[0].paying&&S.u>.2'));
  assert.equal(g.run('S.cineT'), 0);
  assert.equal(g.run('S.done'), true);
});

test('interrupted shipyard visits retain all repaired damage in the mission score', t => {
  const g = game(t);
  g.run(`
    pick(3);state='play';tideV=env.wk=env.sh=0;obstacles=[];S.stage=1;setStop(1);
    S.x=slip.x;S.y=slip.y;S.psi=slip.h;S.damage=60;S.hold=3;
    for(const line of lines.slice(0,2)){
      line.state='fast';line.L0=20;
      line.bol={x:S.x+line.a*Math.cos(S.psi)-line.b*Math.sin(S.psi),y:S.y+line.a*Math.sin(S.psi)+line.b*Math.cos(S.psi)};
    }
    for(let i=0;i<120;i++)step(1/60);
  `);
  assert.ok(Math.abs(g.run('S.dmgBank') - 20) < 1e-8);
  g.run('S.u=1;step(1/60);');
  assert.equal(g.run('S.svc'), null);
  g.run('S.x=slip.x;S.y=slip.y;S.u=S.v=S.r=0;S.hold=3;for(let i=0;i<241;i++)step(1/60);');
  assert.ok(Math.abs(g.run('S.dmgBank+S.damage') - 60) < 1e-8);
  assert.equal(g.run('S.damage'), 0);
});

test('throwing a recovered mooring line clears its old strain', t => {
  const g = game(t);
  g.run(`
    state='play';S.x=slip.x;S.y=slip.y;S.psi=slip.h;
    const line=lines[0];line.strain=2.1;line.ten=80000;line.tl=80000;
    line.fx=S.x+line.a*Math.cos(S.psi)-line.b*Math.sin(S.psi);
    line.fy=S.y+line.a*Math.sin(S.psi)+line.b*Math.cos(S.psi);
    lineClick(0);
  `);
  assert.equal(g.run('lines[0].state'), 'throw');
  assert.deepEqual(g.read('[lines[0].strain,lines[0].ten,lines[0].tl]'), [0, 0, 0]);
});
