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
    const heading = offshore || approach ? -Math.PI/2 : slip.h;
    const x = offshore ? 195 : approach ? 0 : slip.x;
    const startZ = offshore ? 1645 : approach ? 118.5 : slip.y;
    const motion = newDyn(), point = new T3.Vector3();
    const peaks = {
      heave: [Infinity, -Infinity],
      pitch: [Infinity, -Infinity],
      bowMinusStern: [Infinity, -Infinity],
    };
    for(let i = 1; i <= 3600; i++){
      T = i * FIXED_STEP;
      const z = startZ - (approach ? 2 * T : 0);
      pose(own,motion,x,z,heading,LEN,BEAM,0,0,FIXED_STEP);
      if(i <= 600) continue;
      const bow = own.localToWorld(point.set(22.5,0,0)).y;
      const stern = own.localToWorld(point.set(-22.5,0,0)).y;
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
    assert.ok(approach.heave < .13, `${ship} at 2 m/s in the inlet: ${approach.heave} m`);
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
