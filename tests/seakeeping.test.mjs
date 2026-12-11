import assert from 'node:assert/strict';
import test from 'node:test';
import { createGameHarness } from './helpers/game-harness.mjs';

function replay(h, scenario) {
  return h.read(`(() => {
    const {ship, level = 2, weather, offshore = false, approach = false} = ${JSON.stringify(scenario)};
    setShip(ship);
    // Explore exposes the normal open-ocean sea without the early Mission cap.
    pick(level, offshore);
    Object.assign(env, weather);
    setWaves();
    const heading = offshore ? -Math.PI/2 : approach ? S.psi : slip.h;
    const startX = offshore ? 195 : approach ? S.x : slip.x;
    const startZ = offshore ? 1645 : approach ? S.y : slip.y;
    const motion = newDyn(), point = new T3.Vector3();
    const peaks = {
      heave: [Infinity, -Infinity],
      pitch: [Infinity, -Infinity],
      bowMinusStern: [Infinity, -Infinity],
    };
    for(let i = 1; i <= 3600; i++){
      T = i * FIXED_STEP;
      const travel = approach ? 2*T : 0;
      const x = startX + travel*Math.cos(heading), z = startZ + travel*Math.sin(heading);
      pose(own,motion,x,z,heading,LEN,BEAM,0,0,FIXED_STEP);
      if(i <= 600) continue;
      const bow = own.localToWorld(point.set(.45*LEN,0,0)).y;
      const stern = own.localToWorld(point.set(-.45*LEN,0,0)).y;
      const sample = {heave: motion.y, pitch: motion.rz, bowMinusStern: bow-stern};
      for(const [key, value] of Object.entries(sample)){
        peaks[key][0] = Math.min(peaks[key][0], value);
        peaks[key][1] = Math.max(peaks[key][1], value);
      }
    }
    return Object.fromEntries(Object.entries(peaks).map(([key,[lo,hi]]) => [key,hi-lo]));
  })()`);
}

test('the yachts pitch in Inner Basin while their midships stay steady', t => {
  const h = createGameHarness(); t.after(() => h.close());
  for (const ship of ['super', 'ls']) {
    const berth = replay(h, {ship});
    assert.ok(berth.heave < .055, `${ship} midships lift: ${berth.heave} m`);
    assert.ok(berth.pitch > .001, `${ship} keeps pitching`);
    assert.ok(berth.bowMinusStern > .07, `${ship} bow and stern lift independently`);

    const approach = replay(h, {ship, approach: true});
    assert.ok(approach.heave > berth.heave && approach.heave < .3,
      `${ship} stays sheltered at 2 m/s in the wider approach: ${approach.heave} m`);
  }
});

test('wind chop alone barely lifts a yacht, while an offshore swell still carries it', t => {
  const h = createGameHarness(); t.after(() => h.close());
  for (const ship of ['super', 'ls']) {
    const calm = replay(h, {ship, weather: {sh: 0, wk: 0}});
    assert.deepEqual(calm, {heave: 0, pitch: 0, bowMinusStern: 0});

    const chop = replay(h, {ship, weather: {sh: 0}});
    assert.ok(chop.heave < .03, `${ship} in sheltered wind chop: ${chop.heave} m`);

    const offshore = replay(h, {ship, level: 3, offshore: true});
    assert.ok(offshore.heave > 3, `${ship} still follows long offshore crests and troughs`);
    assert.ok(offshore.pitch > .06, `${ship} still pitches offshore`);
  }
});

test('all three yachts start afloat and handle the approach and far offshore swell', t => {
  const h = createGameHarness(); t.after(() => h.close());
  for (const ship of ['super', 'ls', 'gow']) {
    const result = h.read(`(() => {
      setShip('${ship}');pick(3);start();
      const launchOffset = Math.abs(ownDyn.y-waveH(S.x,S.y));
      const coast = () => {
        let low=Infinity,high=-Infinity,roll=0,pitch=0;
        for(let i=0;i<24/FIXED_STEP;i++){
          T+=FIXED_STEP;step(FIXED_STEP);parts.length=0;
          pose(own,ownDyn,S.x,S.y,S.psi,LEN,BEAM,S.roll*.6,0,FIXED_STEP);
          low=Math.min(low,ownDyn.y);high=Math.max(high,ownDyn.y);
          roll=Math.max(roll,Math.abs(ownDyn.rx));pitch=Math.max(pitch,Math.abs(ownDyn.rz));
        }
        return {heave:high-low,roll,pitch,damage:S.damage,valid:[S.x,S.y,S.u,S.v,ownDyn.y].every(Number.isFinite)};
      };
      const approach=coast();
      pick(3,true);start();
      Object.assign(S,{x:0,y:3100,psi:0,u:0,v:0,r:0});
      pose(own,ownDyn,S.x,S.y,S.psi,LEN,BEAM,0,0,0,1,true);
      return {launchOffset,approach,offshore:coast()};
    })()`);
    assert.ok(result.launchOffset < .55, `${ship} starts within ${result.launchOffset} m of the waterline`);
    for (const place of ['approach', 'offshore']) {
      const motion = result[place];
      assert.ok(motion.valid && motion.damage === 0, `${ship} remains afloat in ${place}`);
      assert.ok(motion.heave > 1 && motion.heave < 8, `${ship} heave range in ${place}: ${motion.heave} m`);
      assert.ok(motion.roll < .18 && motion.pitch < .16, `${ship} steady angles in ${place}`);
    }
  }
});

test('all three yachts stay controllable in the mission rollers', t => {
  const h = createGameHarness(); t.after(() => h.close());
  for (const ship of ['super', 'ls', 'gow']) {
    const result = h.read(`(() => {
      setShip('${ship}');pick(3);start();
      const run=(heading,power,rudder)=>{
        reset();
        Object.assign(S,{x:0,y:4450,psi:heading,lever:[power,power],rud:rudder});
        pose(own,ownDyn,S.x,S.y,S.psi,LEN,BEAM,0,0,0,1,true);
        let low=ownDyn.y,high=low,roll=0,pitch=0,topSpeed=0;
        for(let i=0;i<40/FIXED_STEP;i++){
          T+=FIXED_STEP;step(FIXED_STEP);physGuard();parts.length=0;
          pose(own,ownDyn,S.x,S.y,S.psi,LEN,BEAM,S.roll*.6,0,FIXED_STEP);
          low=Math.min(low,ownDyn.y);high=Math.max(high,ownDyn.y);
          roll=Math.max(roll,Math.abs(ownDyn.rx));pitch=Math.max(pitch,Math.abs(ownDyn.rz));
          topSpeed=Math.max(topSpeed,Math.hypot(S.u,S.v));
        }
        return {heave:high-low,roll,pitch,topSpeed,heading:S.psi,damage:S.damage};
      };
      return {beam:run(0,0,0),straight:run(-Math.PI/2,.85,0),turn:run(-Math.PI/2,.85,24)};
    })()`);
    for (const [run, motion] of Object.entries(result)) {
      assert.ok(Object.values(motion).every(Number.isFinite) && motion.damage === 0, `${ship} remains afloat at ${run}`);
      assert.ok(motion.heave > 3 && motion.heave < 11, `${ship} heave range at ${run}: ${motion.heave} m`);
      assert.ok(motion.roll < .19 && motion.pitch < .17, `${ship} stays upright at ${run}`);
    }
    assert.ok(result.beam.topSpeed < 1.4, `${ship} drifts without an excessive push`);
    assert.ok(result.turn.topSpeed > 2 && result.turn.topSpeed < 11, `${ship} still picks up way`);
    assert.ok(result.turn.heading - result.straight.heading > .08, `${ship} still answers the rudder`);
  }
  assert.deepEqual(h.warnings, []);
});

test('the flared bow gains support deeper in a crest and loses it as the bilge emerges', t => {
  const h = createGameHarness(); t.after(() => h.close());
  const {calm, bowDeep, midshipsDeep, bowEmerging, midshipsEmerging} = h.read(`(() => {
    const bow = waterplane.strips.at(-1).displacement;
    const midships = waterplane.strips[2].displacement;
    return {calm: [-.2, 0, .2].map(bow), bowDeep: bow(2.5), midshipsDeep: midships(2.5),
      bowEmerging: bow(-1.4), midshipsEmerging: midships(-1.4)};
  })()`);
  assert.ok(calm.every(value => value === 0));
  assert.ok(bowDeep > midshipsDeep + .12, 'a deep crest reaches the wider flare');
  assert.ok(bowEmerging > midshipsEmerging + .16, 'the narrower forward bilge loses less displacement than a full-width section');
});
