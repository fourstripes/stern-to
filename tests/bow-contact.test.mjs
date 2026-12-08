import assert from 'node:assert/strict';
import test from 'node:test';
import { createGameHarness } from './helpers/game-harness.mjs';

test('a steep crest throws one flare burst outward and aft, then whitens the water where it lands', t => {
  const game = createGameHarness();
  t.after(() => game.close());

  const encounter = (speed, amplitude, angle = 0) => game.read(`(() => {
    setShip('super');
    start();
    env.wk = env.sh = 0;
    setWaves();
    S.u = ${speed};
    S.psi = RP = 0;
    const x = 100, z = 100, dt = 1 / 60;
    const direction = [-Math.cos(${angle}), -Math.sin(${angle})];
    const crestStart = (x + STEM_X()) * direction[0] + z * direction[1] - 20;
    Object.assign(KW, { on: ${amplitude} > 0, A: ${amplitude}, d: direction, c: 11 });

    const bursts = [], launches = new Map();
    let firstFoam = null, outward = 0, aft = 0;
    let previous = null, previousStage = 0;
    for (let frame = 0; frame < 190; frame++) {
      RX = S.x = x + S.u * dt * frame;
      RY = S.y = z;
      T += dt;
      KW.pos = crestStart + KW.c * dt * frame;
      pose(own, ownDyn, RX, RY, RP, LEN, BEAM, 0, 0, dt);
      own.updateMatrixWorld();
      const contact = sampleBowContact();
      const beforeDrops = dN;
      updateBowSlam(dt, contact);
      const slam = contact.slam;
      if (slam && slam !== previous) {
        bursts.push({
          shoulders: slam.lobes.map(lobe => ({ side: Math.sign(lobe.z - z), strength: lobe.strength })),
          startsAt: T, stages: []
        });
        for (const particle of puffs) {
          if (particle.life > 0 && particle.bowImpact) launches.set(particle, { x: particle.x - RX, z: particle.z - z });
        }
      }
      if (slam && slam.stage !== previousStage) {
        bursts.at(-1).stages.push({
          sheets: puffs.filter(particle => particle.life > 0 && particle.bowImpact && particle.kind === 'sheet').length,
          drops: dN - beforeDrops,
          foam: parts.some(patch => patch.bowWash)
        });
      }
      previous = slam;
      previousStage = slam?.stage;
      updateSmoke(dt);
      const foam = parts.filter(patch => patch.bowWash);
      if (foam.length && !firstFoam) {
        firstFoam = {
          age: T - bursts[0].startsAt,
          touchedWater: puffs.some(p => p.bowImpact && p.hitWater && foam.some(q => Math.hypot(p.x-q.x, p.z-q.y) < .01)),
          white: foam[0].weight
        };
      }
      for (const [particle, launch] of launches) {
        if (!particle.bowImpact || !particle.hitWater) continue;
        outward = Math.max(outward, Math.abs(particle.z - z) - Math.abs(launch.z));
        aft = Math.max(aft, launch.x - (particle.x - RX));
        launches.delete(particle);
      }
    }
    return { bursts, firstFoam, outward, aft };
  })()`);

  for (const quiet of [encounter(.45, 1.9), encounter(6.8, 0)]) {
    assert.deepEqual(quiet.bursts, [], 'there is no flare burst at a nudge or in calm water');
    assert.equal(quiet.firstFoam, null);
  }

  const head = encounter(6.8, 1.7);
  assert.equal(head.bursts.length, 1);
  assert.equal(head.bursts[0].shoulders.length, 2);
  const [peel, breakUp] = head.bursts[0].stages;
  assert.ok(peel.sheets > 0);
  assert.equal(peel.drops, 0);
  assert.equal(peel.foam, false);
  assert.ok(breakUp.drops > 0);
  assert.equal(breakUp.foam, false);
  assert.ok(head.firstFoam.age > .23 && head.firstFoam.touchedWater && head.firstFoam.white > 1);
  assert.ok(head.outward > 3 && head.aft > 3, 'the landed sheets travel outward and fall behind the advancing bow');

  for (const side of [-1, 1]) {
    const { bursts: crossing } = encounter(6.8, 2.1, side * .65);
    assert.equal(crossing.length, 1);
    const shoulders = crossing[0].shoulders;
    const first = shoulders.find(shoulder => shoulder.side === side);
    const other = shoulders.find(shoulder => shoulder.side !== side);
    assert.ok(first.strength > 1.5 * other.strength);
  }
});

test('bow droplets meet the live surface when a crest recedes or rises', t => {
  const game = createGameHarness();
  t.after(() => game.close());
  const result = game.read(`(() => {
    setShip('super');start();hold=true;env.wk=env.sh=0;setWaves();
    const x=S.x+90,z=S.y+90,dt=1/60;
    Object.assign(KW,{on:true,A:1.7,d:[1,0],pos:x});
    const launchFloor=sternSea(x,z)+.28;
    drops(x,launchFloor+.9,z,0,0,0,1,0,.02,2);
    dS[0]=x;dS[2]=z;
    KW.pos+=12;
    const surface=sternSea(x,z);
    let belowLaunchFloor=false,removedAt=null;
    for(let i=0;i<80&&dN;i++){
      const previousY=dS[1];
      updateDrops(dt);
      if(dN&&dS[1]<launchFloor-.2)belowLaunchFloor=true;
      if(!dN)removedAt=previousY;
    }
    KW.pos=x-10;
    const risingLaunch=sternSea(x,z);
    drops(x,risingLaunch+.08,z,0,4.8,0,1,0,.02,3);
    dS.set([x,risingLaunch+.08,z,0,4.8,0],0);
    let risingGap=null,risingSurface=null;
    for(let i=0;i<90&&dN;i++){
      T+=dt;KW.pos+=11*dt;
      const y=dS[1],water=sternSea(x,z);
      updateDrops(dt,2.9);
      if(!dN){risingGap=y-water;risingSurface=water;}
    }
    return {surface,launchFloor,belowLaunchFloor,removedAt,risingLaunch,risingGap,risingSurface};
  })()`);
  assert.ok(result.launchFloor-result.surface>.3);
  assert.ok(result.belowLaunchFloor);
  assert.ok(result.removedAt!==null&&Math.abs(result.removedAt-result.surface)<.18, JSON.stringify(result));
  assert.ok(result.risingSurface>result.risingLaunch+.4);
  assert.ok(result.risingGap!==null&&Math.abs(result.risingGap)<.18, JSON.stringify(result));
});
