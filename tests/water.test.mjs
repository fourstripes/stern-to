import assert from 'node:assert/strict';
import test from 'node:test';
import { MISSION_FAR_OCEAN_GAIN, OCEAN_PACE, SWELL_PACE, buildWaves, evaluateWater, oceanExposure, sampleWater, stepDampedSpring, runningWashStrength, foamParameters, waterQuality, WATER_GLSL } from '../src/water.js';
import { createGameHarness } from './helpers/game-harness.mjs';
import { localGowModel, withLocalModelEnvironment } from './helpers/local-gow-model.mjs';
import { loadLuminanceModel } from '../src/luminance-model.js';

const environment = { wk: 18, wFrom: 250, sFrom: 190, sh: 1.2, lam: 48 };
const settings = { shelterX: -25, shelterZ: 18, scale: 1, king: { on: false, d: [.6, .8], pos: 110, A: 4, c: 11 } };
const close = (actual, expected, tolerance = 1e-7) => assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} differs from ${expected}`);

test('running foam follows hull-length-relative speed and stays quiet at docking speeds', () => {
  assert.equal(runningWashStrength(1, 50), 0);
  assert.ok(runningWashStrength(3, 50) < .12);
  assert.ok(runningWashStrength(7.5, 50) > runningWashStrength(7.5, 102));
  close(runningWashStrength(5.5, 50), runningWashStrength(5.5 * Math.sqrt(102 / 50), 102));
});

test('wave parameters obey dispersion and keep storm steepness below overturning', () => {
  for (const height of [0, .2, 1.5, 9, 30]) {
    const waves = buildWaves({ ...environment, sh: height });
    assert.equal(waves.length, 8);
    waves.forEach((wave, i) => {
      close(Math.hypot(wave.dx, wave.dz), 1);
      close(wave.om ** 2, (wave.ocean ? OCEAN_PACE : i < 2 ? SWELL_PACE : 1) ** 2 * 9.81 * wave.k);
    });
    assert.ok(waves.chop * waves.reduce((sum, wave) => sum + (wave.ocean ? 0 : wave.amp * wave.k), 0) <= .60000001);
  }
  const waves = buildWaves({ ...environment, wk: 0, sh: 0 });
  assert.equal(sampleWater(waves, settings, 170, 85, 15).height, 0, 'zero wind and swell make a flat ambient surface');
});

test('world-space height queries invert the displaced Gerstner surface through sheltered and storm seas', () => {
  for (const sh of [.2, 2, 9]) for (const on of [false, true]) {
    const waves = buildWaves({ ...environment, sh });
    const sea = { ...settings, king: { ...settings.king, on } };
    for (const [x, z] of [[0, 0], [45, 0], [-120, 70], [180, 100], [400, -150]]) for (const time of [0, 13.4, 900]) {
      const surface = evaluateWater(waves, sea, x, z, time);
      const sample = sampleWater(waves, sea, surface.x, surface.z, time);
      close(sample.x, surface.x, 2e-7); close(sample.z, surface.z, 2e-7); close(sample.height, surface.height, 2e-7);
      assert.ok(surface.determinant > .2, 'the tested surface remains locally invertible');
    }
  }
});

test('analytic surface derivatives agree with finite differences including the shelter boundary and large set', () => {
  const waves = buildWaves({ ...environment, sh: 3 });
  const sea = { ...settings, king: { ...settings.king, on: true } };
  const epsilon = 1e-4;
  for (const [x, z] of [[10, 5], [100, 75], [180, 100], [-180, -45]]) {
    const p = evaluateWater(waves, sea, x, z, 4.2);
    const xp = evaluateWater(waves, sea, x + epsilon, z, 4.2), xm = evaluateWater(waves, sea, x - epsilon, z, 4.2);
    const zp = evaluateWater(waves, sea, x, z + epsilon, 4.2), zm = evaluateWater(waves, sea, x, z - epsilon, 4.2);
    for (const [field, a, b, value] of [
      ['x', xp, xm, p.jxx], ['z', xp, xm, p.jzx], ['height', xp, xm, p.dyx],
      ['x', zp, zm, p.jxz], ['z', zp, zm, p.jzz], ['height', zp, zm, p.dyz]
    ]) close((a[field] - b[field]) / (2 * epsilon), value, 2e-6);
  }
});

test('world-space slopes and vertical velocity match independent height differences', () => {
  const waves = buildWaves(environment), epsilon = 1e-4;
  for (const [x, z] of [[0, 0], [100, 30], [210, 80]]) {
    const p = sampleWater(waves, settings, x, z, 7.3);
    close(p.slopeX, (sampleWater(waves, settings, x + epsilon, z, 7.3).height - sampleWater(waves, settings, x - epsilon, z, 7.3).height) / (2 * epsilon), 3e-5);
    close(p.slopeZ, (sampleWater(waves, settings, x, z + epsilon, 7.3).height - sampleWater(waves, settings, x, z - epsilon, 7.3).height) / (2 * epsilon), 3e-5);
    close(p.velocityY, (sampleWater(waves, settings, x, z, 7.3 + epsilon).height - sampleWater(waves, settings, x, z, 7.3 - epsilon).height) / (2 * epsilon), 3e-5);
  }
});

test('ocean exposure leaves the reef approach intact and levels off farther offshore', () => {
  const ocean = { x: 90, z: -70, r0: 1180, r1: 1480 };
  const sea = { ...settings, ocean };
  const exposureAt = (x, z) => oceanExposure(sea, x, z);
  for (const [radius, value] of [[800, 0], [1180, 0], [1330, .5], [1480, 1], [1900, 1], [2400, 1.16], [2900, 1.32], [5000, 1.32]]) {
    const x = ocean.x + .6 * radius, z = ocean.z - .8 * radius;
    const sample = exposureAt(x, z);
    close(sample.value, value);
    const e = .001;
    close((exposureAt(x + e, z).value - exposureAt(x - e, z).value) / (2 * e), sample.dx);
    close((exposureAt(x, z + e).value - exposureAt(x, z - e).value) / (2 * e), sample.dz);
    if (radius !== 1330 && radius !== 2400) {
      close(sample.dx, 0); close(sample.dz, 0);
    }
  }
});

test('a sheltered mission approach blends into full swell beyond the reef with a continuous gradient', () => {
  const ocean = { x: 90, z: -70, r0: 1180, r1: 1480, innerScale: .15 };
  const sea = { ...settings, ocean };
  const exposureAt = z => oceanExposure(sea, ocean.x, ocean.z + z);
  for (const [radius, value] of [[1180, 0], [1330, .075], [1480, .15], [1630, .575], [1780, 1], [1900, 1], [2400, 1.16], [2900, 1.32]]) {
    const sample = exposureAt(radius);
    const e = .001;
    close(sample.value, value);
    close(sample.dx, 0);
    close((exposureAt(radius + e).value - exposureAt(radius - e).value) / (2 * e), sample.dz);
    if (radius !== 1330 && radius !== 1630 && radius !== 2400) close(sample.dz, 0);
  }
});

test('the mission rollers build beyond the regular swell without changing the approach', () => {
  const standard = {...settings, ocean: {x: 90, z: -70, r0: 1180, r1: 1480, innerScale: .15}};
  const rollers = {...standard, ocean: {...standard.ocean, farGain: MISSION_FAR_OCEAN_GAIN}};
  const exposureAt = (sea, radius) => oceanExposure(sea, 90 + .6 * radius, -70 + .8 * radius);
  for (const radius of [1100, 1330, 1480, 1740, 1905, 2450, 2900]) {
    assert.deepEqual(exposureAt(rollers, radius), exposureAt(standard, radius));
  }
  for (const [radius, value] of [[2900, 1.32], [3475, 1.82], [4050, 2.32], [6200, 2.32]]) {
    const exposure = exposureAt(rollers, radius);
    const e = .002;
    close(exposure.value, value);
    close((exposureAt(rollers, radius + e).value - exposureAt(rollers, radius - e).value) / (2 * e),
      .6 * exposure.dx + .8 * exposure.dz, 1e-8);
  }

  const waves = buildWaves({...environment, oAmp: 1.75, oFarGain: MISSION_FAR_OCEAN_GAIN});
  close(waves.oceanMaxExposure, 2.32);
  for (const radius of [2900, 3100, 3490, 4049, 4200]) {
    for (const angle of [.2, 1.4, 2.8, -2.4]) for (const t of [0, 5.6, 11, 19]) {
      const water = evaluateWater(waves, rollers, 90 + Math.cos(angle) * radius, -70 + Math.sin(angle) * radius, t);
      assert.ok(water.determinant > .6, 'the stronger swell cannot fold the water surface');
      close(sampleWater(waves, rollers, water.x, water.z, t).height, water.height, 2e-7);
    }
  }
});

test('refracted ocean displacement, normal and velocity agree with independent differences', () => {
  const waves = buildWaves(environment), time = 7.3, e = 1e-3;
  const ocean = { x: 90, z: -70, r0: 1180, r1: 1480 };
  const sea = { ...settings, ocean };
  const points = [[1260, .4], [1350, 1.8], [1570, .9], [1611, -1.58], [1780, -2.3], [1900, 2.6], [2100, 1.1], [2450, -.68], [2900, -.9], [3400, 2.4]];
  for (const innerScale of [1, .15]) for (const [radius, angle] of points) {
    ocean.innerScale = innerScale;
    const x = ocean.x + radius * Math.cos(angle), z = ocean.z + radius * Math.sin(angle);
    const p = evaluateWater(waves, sea, x, z, time);
    const xp = evaluateWater(waves, sea, x + e, z, time), xm = evaluateWater(waves, sea, x - e, z, time);
    const zp = evaluateWater(waves, sea, x, z + e, time), zm = evaluateWater(waves, sea, x, z - e, time);
    close((xp.x - xm.x) / (2 * e), p.jxx, 3e-7);
    close((xp.z - xm.z) / (2 * e), p.jzx, 3e-7);
    close((zp.x - zm.x) / (2 * e), p.jxz, 3e-7);
    close((zp.z - zm.z) / (2 * e), p.jzz, 3e-7);
    const worldX = p.x, worldZ = p.z;
    const heightAt = (x, z, t) => sampleWater(waves, sea, x, z, t, {}, 1e-10).height;
    close((heightAt(worldX + e, worldZ, time) - heightAt(worldX - e, worldZ, time)) / (2 * e), p.slopeX, 3e-7);
    close((heightAt(worldX, worldZ + e, time) - heightAt(worldX, worldZ - e, time)) / (2 * e), p.slopeZ, 3e-7);
    close((heightAt(worldX, worldZ, time + e) - heightAt(worldX, worldZ, time - e)) / (2 * e), p.velocityY, 1e-6);
  }
});

test('the ocean surface stays invertible around the reef and far offshore in normal and short storm seas', () => {
  const ocean = { x: 0, z: 0, r0: 1180, r1: 1480 };
  const sea = { ...settings, ocean };
  const radii = [];
  for (let r = 1190; r < 1930; r += 20) radii.push(r);
  radii.push(2050, 2200, 2400, 2600, 2900, 3800);
  for (const waves of [buildWaves(environment), buildWaves({ ...environment, wk: 26, sh: 7, oAmp: 5, oLam: 110 })]) {
    for (const innerScale of [1, .15]) for (const t of [0, 2.4, 5, 8]) for (let a = -Math.PI; a < Math.PI; a += .12) {
      ocean.innerScale = innerScale;
      for (const r of radii) {
        const x = r * Math.cos(a), z = r * Math.sin(a);
        const p = evaluateWater(waves, sea, x, z, t);
        assert.ok(p.determinant > .2, `ocean surface folds near ${x}, ${z} at ${t}s`);
        const sample = sampleWater(waves, sea, p.x, p.z, t);
        close(sample.x, p.x, 1e-7);
        close(sample.z, p.z, 1e-7);
        close(sample.height, p.height, 2e-7);
      }
    }
  }
});

test('the large set remains unsheltered consistently in CPU height and derivatives', () => {
  const waves = buildWaves({ ...environment, wk: 0, sh: 0 });
  const king = { on: true, d: [1, 0], pos: 0, A: 3.6, c: 11 };
  const inner = sampleWater(waves, { ...settings, shelterX: 0, shelterZ: 0, king }, 10, 0, 0);
  const outer = sampleWater(waves, { ...settings, shelterX: 1000, shelterZ: 1000, king }, 10, 0, 0);
  close(inner.height, outer.height); close(inner.slopeX, outer.slopeX);
});

test('exact vessel spring damping is invariant across display rates and bounded through a stall', () => {
  for (const damping of [.22, .35, .5, 1, 2]) {
    const reference = { y: -.2, v: .6 };
    stepDampedSpring(reference, 'y', 'v', .4, 3.7, damping, 2);
    for (const rate of [30, 60, 120, 144]) {
      const state = { y: -.2, v: .6 };
      for (let i = 0; i < rate * 2; i++) stepDampedSpring(state, 'y', 'v', .4, 3.7, damping, 1 / rate);
      close(state.y, reference.y, 1e-12); close(state.v, reference.v, 1e-12);
    }
    const stalled = { y: 2, v: 8 };
    stepDampedSpring(stalled, 'y', 'v', 0, 3.7, damping, 10);
    assert.ok(Math.abs(stalled.y) < .05 && Math.abs(stalled.v) < .05);
  }
});

test('vessel response to a moving wave target converges across display rates', () => {
  const sample = rate => {
    const state = { y: 0, v: 0 };
    for (let i = 1; i <= rate * 10; i++) stepDampedSpring(state, 'y', 'v', .4 * Math.sin(i / rate * 1.1), 2.85, .5, 1 / rate);
    return state;
  };
  const reference = sample(480);
  for (const rate of [30, 60, 120, 144]) {
    const state = sample(rate);
    close(state.y, reference.y, .009); close(state.v, reference.v, .012);
  }
});

test('foam decay composes in time and its diffusion stencil remains nonnegative', () => {
  close(foamParameters(1 / 30).decay, foamParameters(1 / 60).decay ** 2, 1e-12);
  close(foamParameters(.3).decay, .5, 1e-12);
  for (const dt of [0, 1 / 144, 1 / 60, 1 / 30, .1, 10]) {
    const step = foamParameters(dt);
    assert.ok(step.spread >= 0 && 1 - 4 * step.spread >= 0);
    close(step.decay + step.stampWeight, 1);
  }
});

test('both sea shaders share the tested analytic model and uniform wave parameters', t => {
  const h = createGameHarness(); t.after(() => h.close());
  assert.equal(h.run('seaMaterial.vertexShader.includes(WATER_GLSL)'), true);
  assert.equal(h.run('seaMaterial.fragmentShader.includes(WATER_GLSL)'), true);
  assert.match(WATER_GLSL, /waterSurface/);
  h.run('env.sh=5;setWaves();');
  assert.deepEqual(h.read('U.uW.value.map(w=>w.toArray())'), h.read('WV.map(w=>[w.dx,w.dz,w.k,w.amp])'));
  h.run('syncWavePhase();WV.forEach((w,i)=>{uPh[i]=w.ph;});');
  assert.deepEqual(h.read('U.uPh.value'), h.read('WV.map(w=>w.ph)'));
  close(h.run('U.uChop.value'), h.run('WV.chop'));
  close(h.run('U.uOceanChop.value'), h.run('WV.oceanChop'));
  assert.equal(h.run('sea.children[0].geometry.attributes.normal'), undefined);
  assert.equal(h.run('sea.children[0].geometry.attributes.uv'), undefined);
  assert.deepEqual(h.errors.map(String), []);
});

test('forward way presses a crest under the rounded transom and a stopped stern can overtop', t => {
  const h = createGameHarness(); t.after(() => h.close());
  for (const ship of ['super', 'ls']) {
    h.run(`setShip('${ship}');start();hold=true;env.wk=env.sh=0;KW.on=false;
      RX=S.x;RY=S.y;RP=S.psi;setWaves();sync3D(0);`);
    const heights = h.read(`(() => {
      const {x,y,z,w}=U.uShip.value,L=LEN/2,B=BEAM/2,sc=clamp(SL,.35,1.6);
      const sample=(along,across,height=sternSea)=>height(x+z*along-w*across,y+w*along+z*across);
      const calm=[sample(-L,0),sample(-L,.76*B),sample(-L-sc,0)];
      Object.assign(KW,{on:true,d:[z,w],pos:x*z+y*w-L,A:3.6*sc});
      const stopped=sample(-L,0),largeCrest=sample(-L,0,waveH);
      KW.A=1.2*sc;
      const crest=sample(-L,0,waveH);
      S.u=1.75;sync3D(0);
      const slow=sample(-L,0);
      S.u=6;sync3D(0);
      const face=sample(-L,0),port=sample(-L,-.84*B),starboard=sample(-L,.84*B);
      const clear=sample(-L,B+3*sc),clearCrest=sample(-L,B+3*sc,waveH);
      return {sc,calm,stopped,largeCrest,crest,slow,face,port,starboard,clear,clearCrest};
    })()`);
    heights.calm.forEach(height => close(height, 0));
    assert.ok(heights.stopped > 3.4 * heights.sc);
    close(heights.stopped, heights.largeCrest);
    assert.ok(heights.slow < heights.crest && heights.slow > heights.face);
    assert.ok(heights.face >= 0 && heights.face < .13 * heights.sc);
    assert.ok(heights.port > heights.face);
    close(heights.port, heights.starboard);
    close(heights.clear, heights.clearCrest, .002);
  }
});

test('the wake surface levels immediately astern and releases into the surrounding swell', t => {
  const h = createGameHarness(); t.after(() => h.close());
  h.run(`setShip('super');start();hold=true;env.wk=env.sh=0;
    RX=S.x;RY=S.y;RP=S.psi;S.u=6;setWaves();sync3D(0);`);
  const surface = h.read(`(() => {
    const {x,y,z,w}=U.uShip.value,L=LEN/2,B=BEAM/2;
    Object.assign(KW,{on:true,d:[z,w],pos:x*z+y*w-L,A:1.15});sync3D(0);
    const sample=(aft,span,read=sternSea)=>read(x-z*(L+aft)-w*span,y-w*(L+aft)+z*span);
    return {flat:sample(1.65,0),ambient:sample(1.65,0,waveH),
      outside:sample(4.3,1.4*B),outsideAmbient:sample(4.3,1.4*B,waveH)};
  })()`);
  assert.ok(surface.ambient > 1);
  assert.ok(surface.flat >= 0 && surface.flat < .14);
  close(surface.outside, surface.outsideAmbient, .002);
});

test('diverted swell feeds a short train of geometric rises along the recorded transom path', t => {
  const h = createGameHarness(); t.after(() => h.close());
  const wake = h.read(`(() => {
    setShip('super');start();hold=true;env.wk=env.sh=0;
    const x0=S.x,y0=S.y,L=LEN/2,B=BEAM/2,dt=1/60;
    S.psi=RP=0;S.u=6;setWaves();
    Object.assign(KW,{on:true,d:[1,0],A:1.25});
    for(let i=0;i<220;i++){
      RX=S.x=x0+i*S.u*dt;RY=S.y=y0;T+=dt;KW.pos=RX-L;sync3D(dt);
    }
    const sternX=RX-LEN*.503;
    const read=(d,across=0)=>sternTrackH(sternX-d,y0+across,B,1);
    const rises=[read(6.2),read(13.4),read(21.5)],first=rises[0];
    const shoulders=[read(6.2,-.67*B)/first,read(21.5,-.67*B)/rises[2]];
    const trough=read(9.7),gap=read(1.7),clear=read(29),diverted=U.uStern.value.y;
    const rendered=sternSea(sternX-6.2,y0)-waveH(sternX-6.2,y0);
    S.u=0;S.psi=RP=.7;sync3D(0);
    const retained=read(6.2),sc=LEN*.503+6.2;
    const rotated=sternTrackH(RX-sc*Math.cos(RP),RY-sc*Math.sin(RP),B,1);
    return {rises,shoulders,rendered,trough,gap,clear,diverted,first,retained,rotated,stopped:U.uStern.value.toArray()};
  })()`);
  assert.ok(wake.diverted > .12 && wake.diverted <= .56);
  assert.ok(wake.rises[0] > .50 && wake.rises[0] < .79);
  assert.ok(wake.rises[0] > wake.rises[1] && wake.rises[1] > wake.rises[2] && wake.rises[2] > .10);
  assert.ok(wake.shoulders[1] > 2 * wake.shoulders[0]);
  close(wake.rendered, wake.rises[0], .002);
  assert.ok(wake.trough < 0);
  close(wake.gap, 0);
  close(wake.clear, 0);
  close(wake.retained, wake.first, .005);
  close(wake.rotated, 0);
  assert.deepEqual(wake.stopped, [0, 0]);
});

test('new stern waves spread farther at speed and lift more on the loaded quarter', t => {
  const h = createGameHarness(); t.after(() => h.close());
  const wake = h.read(`(() => {
    setShip('super');start();hold=true;env.wk=env.sh=0;KW.on=false;setWaves();
    const x0=S.x,z0=S.y,B=BEAM/2,dt=.08;
    const run=(speed,sway)=>{
      resetTrail();Object.assign(S,{psi:0,u:speed,v:sway,r:0,stBank:0,stDn:0,stLump:0});
      RY=S.y=z0;RP=0;
      for(let i=0;i<75;i++){
        RX=S.x=x0+i*speed*dt;T+=dt;sync3D(dt);
      }
      const origin=RX-LEN*.503;
      const rise=(d,z=0)=>sternTrackH(origin-d,z0+z,B,1);
      let peak=0,highest=-Infinity;
      for(let d=3;d<10;d+=.15){
        const y=rise(d);
        if(y>highest){highest=y;peak=d;}
      }
      return {peak,side:rise(peak,B*.42)-rise(peak,-B*.42)};
    };
    return {cruise:run(6,0),fast:run(9.5,0),starboard:run(6,2.4),port:run(6,-2.4)};
  })()`);
  assert.ok(wake.fast.peak > wake.cruise.peak + .8, `peak distances: ${JSON.stringify(wake)}`);
  assert.ok(wake.starboard.side > wake.cruise.side + .025, `starboard load: ${JSON.stringify(wake)}`);
  assert.ok(wake.port.side < wake.cruise.side - .025, `port load: ${JSON.stringify(wake)}`);
});

test('both quarter sheets sit on the moving sea and fade before they extend behind the transom', t => {
  const h = createGameHarness(); t.after(() => h.close());
  h.run(`setShip('super');start();hold=true;env.wk=env.sh=0;KW.on=false;
    RX=S.x;RY=S.y;RP=S.psi;setWaves();S.u=6;sync3D(0);`);
  const sheets = h.read(`quarterWave.map(m=>{
    const {position,color}=m.geometry.attributes,i=5+(BW_N-1)*BW_R;
    return {visible:m.visible,first:color.getW(5),middle:color.getW(5+Math.floor(BW_N/2)*BW_R),
      tail:color.getW(i),surface:position.getY(i)-sternSea(position.getX(i),position.getZ(i))};
  })`);
  for (const sheet of sheets) {
    assert.equal(sheet.visible, true);
    assert.ok(sheet.middle > .3);
    close(sheet.first, 0);
    close(sheet.tail, 0);
    close(sheet.surface, 0, 1e-6);
  }
});

test('the running crests and wake attach to the selected yacht waterline', async t => {
  const h = createGameHarness({width:390,height:844,coarse:true});
  t.after(() => h.close());
  h.window.testGow = await localGowModel();
  h.window.testLuminance = await withLocalModelEnvironment(loadLuminanceModel);
  h.run("importedModels.set('gow',testGow);importedModels.set('luminance',testLuminance)");
  for (const id of ['super','ls','standard102','gow','luminance']) {
    const result = h.read(`(() => {
      setShip('${id}');start();hold=true;env.wk=env.sh=0;setWaves();
      RX=S.x;RY=S.y;RP=S.psi=-.57;S.u=6.4/KN;S.bowH=.42;S.washK=.25;sync3D(0);
      const inverse=own.matrixWorld.clone().invert();
      const point=new T3.Vector3();
      let gap=0,roots=0;
      for(const sheet of [...bowWave,...quarterWave]) {
        const {position,color}=sheet.geometry.attributes;
        for(let i=0;i<BW_N*BW_R;i+=BW_R){
          if(color.getW(i)<.3)continue;
          point.fromBufferAttribute(position,i).applyMatrix4(inverse);
          if(Math.abs(point.y)>.10)continue;
          gap=Math.max(gap,Math.abs(Math.abs(point.z)-wetBeam(point.x)));
          roots++;
        }
      }
      const fresh=trailMesh.geometry.attributes.position,cs=Math.cos(RP),sn=Math.sin(RP);
      T+=TR_DT;RX+=S.u*TR_DT*cs;RY+=S.u*TR_DT*sn;sync3D(TR_DT);
      const seams=[1,2,3,4].map(strip=>{
        const j=strip*TR_N*2,dx=(fresh.getX(j)+fresh.getX(j+1))/2-own.position.x;
        const dz=(fresh.getZ(j)+fresh.getZ(j+1))/2-own.position.z;
        return Math.abs(-dx*sn+dz*cs)-wetBeam(dx*cs+dz*sn);
      });
      return {gap,roots,seams,visible:trailFoam.visible};
    })()`);
    assert.ok(result.roots>14 && result.gap<.27, `${id} spray sheets: ${JSON.stringify(result)}`);
    assert.equal(result.visible, true, id);
    result.seams.forEach(gap => close(gap,.06,.003));
  }
});

test('the visible bow sheet keeps its orientation and clears the displaced sea', async t => {
  const h = createGameHarness({width:390,height:844,coarse:true});
  t.after(() => h.close());
  h.window.testGow = await localGowModel();
  h.window.testLuminance = await withLocalModelEnvironment(loadLuminanceModel);
  h.run("importedModels.set('gow',testGow);importedModels.set('luminance',testLuminance)");
  assert.equal(h.read('bowWave.every(sheet => sheet.material.side === T3.FrontSide)'), true);
  for (const [id, swell] of [['gow', 0], ['luminance', 1.8]]) {
    for (const quality of ['low', 'high']) {
      const result = h.read(`(() => {
        gfx='${quality}';applyWaterQuality(false);
        setShip('${id}');pick(3);start();hold=true;
        env.sh=${swell};env.wk=env.sh?30:0;env.wFrom=45;setWaves();
        RX=S.x=420*GEO;RY=S.y=600*GEO;RP=S.psi=.443;S.u=7.2;S.bowH=.75;
        let samples=0,folds=0,clipped=0;
        for(let frame=0;frame<24;frame++){
          T+=.19;RX=S.x+=1.2;RY=S.y+=.2;sync3D(.08);
          for(const {geometry,userData} of bowWave){
            const {position,color}=geometry.attributes;
            const cross=(a,b,c)=>(position.getX(b)-position.getX(a))*(position.getZ(c)-position.getZ(a))-
              (position.getZ(b)-position.getZ(a))*(position.getX(c)-position.getX(a));
            for(let i=0;i<BW_N-1;i++)for(let r=1;r<BW_R-1;r++){
              const v=i*BW_R+r;
              if(color.getW(v)<.25||color.getX(v)<.10)continue;
              const a=cross(v,v+BW_R,v+BW_R+1),b=cross(v,v+BW_R+1,v+1);
              if(Math.max(userData.sd*a,userData.sd*b)>.002)folds++;
              const height=sternSea(position.getX(v),position.getZ(v));
              if(position.getY(v)<height-.02)clipped++;
              samples++;
            }
          }
        }
        return {samples,folds,clipped};
      })()`);
      assert.ok(result.samples > 8_000, `${id} ${quality} active bow surface`);
      assert.equal(result.folds, 0, `${id} ${quality} folded triangles`);
      assert.equal(result.clipped, 0, `${id} ${quality} submerged vertices`);
    }
  }
});

test('distant water behind a moving yacht has no hull-aligned displacement', t => {
  const h = createGameHarness(); t.after(() => h.close());
  for (const ship of ['super', 'ls']) {
    h.run(`setShip('${ship}');start();hold=true;env.wk=env.sh=0;KW.on=false;
      S.u=7.4;RX=S.x;RY=S.y;RP=S.psi;setWaves();sync3D(0);`);
    const offsets = h.read(`[38,44,51,59,68].map(d=>{
      const {x,y,z,w}=U.uShip.value, aft=-(LEN/2+d*SL);
      const px=x+z*aft,pz=y+w*aft;
      return sternSea(px,pz)-waveH(px,pz);
    })`);
    offsets.forEach(offset => close(offset, 0, 1e-6));
  }
});

test('the wake records the actual transom through a turn and keeps old wash when slowing', t => {
  const h = createGameHarness(); t.after(() => h.close());
  h.click('go');
  const result = h.read(`(() => {
    const {position,color}=trailMesh.geometry.attributes;
    const sample=(x,y,heading,speed)=>{
      Object.assign(S,{x,y,psi:heading,u:speed,washK:1});
      own.position.set(x,0,y);RP=heading;T+=TR_DT;updateTrail(TR_DT);
    };
    const centre=i=>[(position.getX(i*2)+position.getX(i*2+1))*.5,
      (position.getZ(i*2)+position.getZ(i*2+1))*.5];
    const width=i=>Math.hypot(position.getX(i*2+1)-position.getX(i*2),position.getZ(i*2+1)-position.getZ(i*2));
    resetTrail();
    sample(3,8,0,7);
    sample(5,9,.5,7);
    sample(6,11,.7,7);
    const first=centre(1),sampleHeading=trail[1].sternPsi;
    const expected=[5-LEN*.503*Math.cos(.5),9-LEN*.503*Math.sin(.5)];
    sample(7,12,.9,.5);
    return {first,expected,sampleHeading,later:centre(2),fresh:color.getW(0),old:color.getW(4),
      birth:width(0)/BEAM,spread:width(2)/BEAM,travel:color.getZ(4)};
  })()`);
  close(result.sampleHeading, .5);
  result.first.forEach((value, i) => close(value, result.expected[i], 1e-5));
  result.later.forEach((value, i) => close(value, result.first[i], 1e-5));
  close(result.fresh, 0);
  assert.ok(result.old > .4);
  close(result.birth, .29, 1e-6);
  assert.ok(result.spread > result.birth && result.travel > 0);
});

test('raised Kelvin profiles share the white ribbon centre and fade along the old track', t => {
  const h = createGameHarness(); t.after(() => h.close());
  h.click('go');
  const result = h.read(`(() => {
    resetTrail();
    const {position,color,aWakeRidge}=trailMesh.geometry.attributes;
    const sample=(x,z,heading,speed)=>{
      Object.assign(S,{x,y:z,psi:heading,u:speed,washK:1});
      own.position.set(x,0,z);RP=heading;T+=TR_DT;updateTrail(TR_DT);
    };
    const profile=(strip,i)=>{
      const a=(strip*TR_N+i)*2,b=a+1;
      const sides=[a,b].map(v=>[position.getX(v),position.getZ(v)]);
      const expanded=sides.map(([x,z],j)=>[x+aWakeRidge.getX(a+j),z+aWakeRidge.getY(a+j)]);
      const centre=([p,q])=>[(p[0]+q[0])*.5,(p[1]+q[1])*.5];
      const width=([p,q])=>Math.hypot(p[0]-q[0],p[1]-q[1]);
      return {foam:centre(sides),ridge:centre(expanded),foamWidth:width(sides),ridgeWidth:width(expanded),
        height:aWakeRidge.getZ(a),side:aWakeRidge.getW(a),opacity:color.getW(a)};
    };
    for(let i=0;i<=64;i++)sample(i*1.75,0,0,7);
    const raised=[1,2,3,4].map(strip=>profile(strip,8));
    const birth=profile(1,0).height,tail=profile(1,60).height,centreline=profile(0,8).height;
    renderWakeRidges();
    const active=U.uWakeRidgeArea.value.w,passes=renderer.renderCalls;
    RP=1.1;S.psi=1.1;updateTrail(0);renderWakeRidges();
    const held=profile(1,8),pausedPasses=renderer.renderCalls-passes;
    const previous=trail[8].t;
    for(let i=0;i<6;i++)sample(S.x,S.y-i*.25,1.1,-2);
    const readPrevious=()=>profile(1,trail.findIndex(q=>q.t===previous));
    const lingering=readPrevious().height;
    const advanceTo=age=>{
      while(T-previous<age)sample(S.x,S.y-.25,1.1,-2);
      return readPrevious();
    };
    const late=advanceTo(27),vanishing=advanceTo(29);
    renderWakeRidges();
    const cleared=U.uWakeRidgeArea.value.w;
    resetTrail();
    return {raised,birth,tail,centreline,held,pausedPasses,active,lingering,late,vanishing,cleared,
      reset:U.uWakeRidgeArea.value.w};
  })()`);
  assert.equal(result.active,1);
  assert.deepEqual(result.raised.map(q=>q.side),[-1,1,-1,1]);
  for(const ridge of result.raised){
    ridge.foam.forEach((value,i)=>close(value,ridge.ridge[i],1e-5));
    assert.ok(ridge.height>.2 && ridge.ridgeWidth>2*ridge.foamWidth);
  }
  assert.ok(result.raised[0].height>result.raised[2].height);
  assert.equal(result.birth,0);
  assert.equal(result.centreline,0);
  assert.ok(result.tail<result.raised[0].height*.25);
  assert.deepEqual(result.held,result.raised[0]);
  assert.equal(result.pausedPasses,0);
  assert.ok(result.lingering>0);
  assert.ok(result.vanishing.foam[1]<result.late.foam[1]-.5, 'the recorded port wake keeps spreading as it fades');
  assert.ok(result.vanishing.foamWidth>result.late.foamWidth);
  assert.ok(result.vanishing.opacity>0 && result.vanishing.opacity<result.late.opacity);
  assert.equal(result.cleared,0);
  assert.equal(result.reset,0);
});

test('foam uses thirty field updates per second at any render rate and skips an empty field', t => {
  const h = createGameHarness(); t.after(() => h.close());
  for (const rate of [30, 60, 120, 144]) {
    h.run('reset();spawn(0,S.x,S.y,0,0,1,5,0);');
    const before = h.renderer.foamPasses;
    h.run(`for(let i=0;i<${rate};i++)foamPass(1/${rate});`);
    assert.equal(h.renderer.foamPasses - before, 30, `field rate at ${rate} Hz`);
    assert.equal(h.run('U.uFoamActive.value'), true);
  }
  h.run('parts=[];foamPass(0);');
  assert.equal(h.run('U.uFoamActive.value'), true, 'paused foam still shades the existing wake');
  h.run('for(let i=0;i<100;i++)foamPass(1/30);');
  assert.equal(h.run('U.uFoamActive.value'), false, 'expired foam no longer samples the field');
  h.run('spawn(0,S.x,S.y,0,0,1,5,0);foamPass(1/30);reset();');
  assert.equal(h.run('U.uFoamActive.value'), false, 'a restart hides the cleared field');
  const before = h.renderer.foamPasses;
  h.run('for(let i=0;i<120;i++)foamPass(1/60);');
  assert.equal(h.renderer.foamPasses, before, 'empty foam does not run an offscreen pass');
  assert.deepEqual(h.errors.map(String), []);
});

test('mobile and reduced detail tiers cut real geometry, texture and shader work', t => {
  const desktop = waterQuality(false, false), mobile = waterQuality(true, false), low = waterQuality(true, true);
  assert.ok(mobile.segments ** 2 < desktop.segments ** 2 / 2);
  assert.equal(mobile.foamResolution ** 2, desktop.foamResolution ** 2 / 4);
  assert.ok(low.rippleOctaves < mobile.rippleOctaves && mobile.rippleOctaves < desktop.rippleOctaves);
  assert.equal(low.foamDetail, 0); assert.equal(low.wakeStride, 2);
  const h = createGameHarness({ coarse: true, width: 844, height: 390 }); t.after(() => h.close());
  const triangles = () => h.run('sea.children.reduce((n,tile)=>n+tile.geometry.index.count/3,0)');
  const originalTriangles = triangles();
  assert.ok(originalTriangles > 2 * mobile.segments ** 2 && originalTriangles < 2.3 * mobile.segments ** 2);
  assert.equal(h.run('rtA.width'), mobile.foamResolution);
  const old = h.run('sea.children.map(tile=>tile.geometry)'); let disposed = 0;
  for (const geometry of old) geometry.addEventListener('dispose', () => { disposed++; });
  h.run('applyWaterQuality(true);');
  assert.equal(disposed, old.length);
  assert.ok(triangles() < .65 * originalTriangles);
  assert.equal(h.run('U.uRippleCount.value'), low.rippleOctaves);
  assert.equal(h.run('U.uFoamDetail.value'), 0);
});

test('the local sea grid resolves wake mounds on both graphics tiers without opening the offshore mesh', t => {
  const h = createGameHarness(); t.after(() => h.close());
  const mesh = h.read(`([false,true].map(low=>{
    const count=waterQuality(low,low).segments,tiles=seaTiles(count),p=tiles[0].geometry.attributes.position;
    const detail=(count+1)**2;
    let area=0;
    for (const {geometry} of tiles) {
      const ix=geometry.index.array;
      for(let i=0;i<ix.length;i+=3){
        const a=ix[i],b=ix[i+1],c=ix[i+2],x=p.getX(a),z=p.getY(a);
        area+=((p.getX(b)-x)*(p.getY(c)-z)-(p.getX(c)-x)*(p.getY(b)-z))*.5;
      }
    }
    return {area,reach:-p.getX(detail),step:p.getX(detail+1)-p.getX(detail)};
  }))`);
  for (const { area, reach, step } of mesh) {
    close(area, 6000 ** 2, .1);
    assert.ok(reach > 65);
    assert.ok(step <= 1.49);
  }
  assert.ok(mesh[0].step < mesh[1].step);
});

test('water tiles follow the camera while the reflection mirrors a shifted lens', t => {
  const h = createGameHarness(); t.after(() => h.close());
  const result = h.read(`(() => {
    gfx='high';applyWaterQuality(false);
    const x=800,z=-650;
    U.uCtr.value.set(x,z);
    camera.position.set(x,15,z);
    camera.aspect=1200/760;
    camera.setViewOffset(1200,760,180,70,1200,760);
    const count=()=>sea.children.reduce((sum,tile)=>sum+(tile.visible?tile.geometry.index.count:0),0);
    const total=count();
    camera.lookAt(x+70,0,z);camera.updateMatrixWorld();cullSea();
    const east=count(),eastTiles=sea.children.map(tile=>tile.visible);
    renderReflection();
    const lens=[camera.projectionMatrix.elements[8],reflCam.projectionMatrix.elements[8]];
    camera.lookAt(x-70,0,z);camera.updateMatrixWorld();cullSea();
    return {east,west:count(),total,lens,revealed:sea.children.some((tile,i)=>tile.visible&&!eastTiles[i])};
  })()`);
  assert.ok(result.revealed, 'previously hidden water is visible when the captain turns the camera');
  for (const count of [result.east, result.west]) assert.ok(count > 0 && count < result.total * .70);
  assert.notEqual(result.lens[0], 0);
  close(result.lens[0], -result.lens[1]);
});

test('underwater lamps follow the yacht and stop lighting from an exposed fitting', t => {
  const h = createGameHarness(); t.after(() => h.close());
  h.run("setShip('super');start();env.wk=0;env.sh=0;setWaves();");
  const result = h.read(`(() => {
    const capture = () => U.uUnderwaterLight.value.map(v=>v.toArray());
    applyNight(0);S.uw=0;sync3D(0);
    const day=U.uUW.value;
    S.uw=.4;sync3D(0);
    const override=U.uUW.value;
    S.uw=0;applyNight(1);sync3D(0);
    const night=U.uUW.value;
    own.position.set(55,0,650);own.rotation.set(0,0,0);own.updateMatrixWorld(true);
    syncUnderwaterLights();
    const resting=capture();
    const normal=U.uUnderwaterFacing.value[0].toArray();
    own.position.set(-20,0,670);own.rotation.set(.08,-.7,.045);own.updateMatrixWorld(true);
    syncUnderwaterLights();
    const moving=capture();
    const direction=U.uUnderwaterFacing.value[0].length();
    own.position.y=5;own.updateMatrixWorld(true);
    syncUnderwaterLights();
    return {day,override,night,resting,moving,normal,direction,exposed:capture().map(v=>v[3])};
  })()`);
  assert.deepEqual([result.day, result.override, result.night], [0, .4, 1]);
  assert.equal(result.resting.length, 12);
  assert.ok(result.resting.every(v => v[3] === 1));
  assert.ok(new Set(result.resting.map(v => v[0])).size >= 6, 'fixtures use separate stations along the hull and transom');
  assert.ok(result.normal[2] < -.85, 'a side lamp points away from the plating');
  close(result.direction, 1);
  assert.ok(result.moving.some((v, i) => Math.abs(v[1] - result.resting[i][1]) > .15), 'heel and trim change the lamp depths');
  assert.ok(result.exposed.every(power => power === 0));
  assert.deepEqual(h.errors.map(String), []);
});

test('wind-blown spray survives reduced detail and makes foam when it reaches the moving water', t => {
  const h = createGameHarness({ coarse: true }); t.after(() => h.close());
  h.run("setShip('super');start();env.wk=20;env.wFrom=270;env.sh=0;setWaves();parts=[];hold=true;");
  const puff = h.run(`(() => {
    const p=puff(S.x,1,S.y+60,false);p.x=S.x;p.z=S.y+60;p.spray=true;p.dr=1;p.g=9.81;
    p.vx=p.vy=p.vz=0;p.life=p.max=5;p.s=.5;return p;
  })()`);
  const initialX = puff.x;
  h.run('applyWaterQuality(true);updateSmoke(1/60);');
  assert.equal(puff.sp.visible, true, 'the low-detail tier retains live spray');
  assert.ok(puff.vx > 0, 'wind pushes the spray downwind');
  h.run('for(let i=0;i<60;i++)updateSmoke(1/60);');
  assert.ok(puff.x > initialX);
  assert.equal(puff.hitWater, true);
  assert.ok(h.run('parts.some(p=>p.k===1)'), 'the landing leaves surface foam');
  const reused = h.run('puff(S.x,1,S.y,false)');
  assert.equal(reused, puff);
  assert.equal(reused.hitWater, false, 'a recycled sprite can splash again');
  assert.deepEqual(h.errors.map(String), []);
});

test('a wave carrying its own running phase matches one worked out from time', () => {
  const waves = buildWaves({ wFrom: 250, sFrom: 200, wk: 18, lam: 40, sh: 1.4 });
  const carried = waves.map(w => ({ ...w, ph: w.om * 37.25 }));
  carried.chop = waves.chop;
  const a = sampleWater(waves, settings, 12, -30, 37.25), b = sampleWater(carried, settings, 12, -30, 37.25);
  close(a.height, b.height, 1e-9); close(a.slopeX, b.slopeX, 1e-9);
});

test('the Mission keeps offshore swell and shelters the final anchorage', t => {
  const h = createGameHarness(); t.after(() => h.close());
  h.click('missionMode');
  h.run("$('cS').value='1.5';$('cS').dispatchEvent(new Event('input'));");
  for (const stage of [0, 1, 2, 3]) {
    h.click(`#mStart [data-k="${stage}"]`);
    h.click('go');
    const first = h.read('({stage:S.stage, local:env.sh, offshore:WV[6].amp, setting:selectedWeather.sh, king:KW.on})');
    assert.deepEqual(first, {stage, local:.3, offshore:stage===0?1.75:.26, setting:1.5, king:false});
    close(h.read('U.uOceanInnerScale.value'), h.read('waterSettings.ocean.innerScale'));
    close(h.read('U.uOceanFarGain.value'), stage===0 ? MISSION_FAR_OCEAN_GAIN : 0);
    close(h.read('U.uOceanFarGain.value'), h.read('waterSettings.ocean.farGain'));
    close(h.read('oceanExposure(waterSettings,0,4050).value'), stage===0 ? 2.32 : 1.32);
    close(h.read('WV[6].amp*oceanExposure(waterSettings,0,southY(1480)).value'), .26, 1e-6);
    if (stage < 3) assert.equal(h.read('oceanExposure(waterSettings,slip.x,slip.y).value'), 0,
      'the three inshore stops stay sheltered');
    if (stage === 0) {
      assert.ok(h.read('oceanExposure(waterSettings,S.x,S.y).value') >= 1, 'the opening pose is in the full offshore swell');
      close(h.read('2*Math.PI/WV[6].k'), 250);
      h.run('S.x=0;S.y=3800;step(FIXED_STEP)');
      assert.equal(h.read('S.offshoreRollersSaid'), true, 'the surprise is discovered out at sea');
      h.run('S.stage=1;setStop(1);setWaves()');
      close(h.read('oceanExposure(waterSettings,0,4050).value'), 1.32);
      assert.deepEqual(h.read('[env.sh,WV[6].amp]'), [.3,.26], 'advancing to the shipyard restores the sheltered mission weather');
    }
    if (stage < 3) h.click('menuBtn');
  }

  h.run(`(() => {
    advanceMissionEnvironment(FIXED_STEP);
    S.x=0; S.y=northY(-1350);
    advanceMissionEnvironment(FIXED_STEP);
    setWaves();
  })()`);
  assert.equal(h.read('KW.on'), true);
  close(h.read('env.sh'), 1.7);
  close(h.read('WV[6].amp'), 2.3);
  h.run('S.x=slip.x;S.y=slip.y;advanceMissionEnvironment(FIXED_STEP);setWaves()');
  assert.equal(h.read('KW.on'), false, 'the set does not enter the bay');
  close(h.read('WV[6].amp'), .04);
  close(h.read('env.sh'), .06);
  close(h.read('env.wk'), 3);
  for(const time of [0,9,48]){
    h.run(`T=${time}`);
    const [x,y]=h.read('windTo()');
    close(x,-1);close(y,0);
  }
  h.click('menuBtn');
  h.click('exploreMode');
  h.run("$('cS').value='1.5';$('cS').dispatchEvent(new Event('input'));");
  h.click('go');
  assert.deepEqual(h.read('[env.sh,WV[6].amp]'), [1.5, 2.3]);
  h.click('menuBtn');
  h.select('challengeSel', 'reef');
  h.click('go');
  assert.deepEqual(h.read('[env.sh,WV[6].amp]'), [1.1, 2.3]);
  assert.deepEqual(h.errors.map(String), []);
});

test('the shipyard stays sheltered through service completion and the Owner shortcut until the yacht clears the mouth', t => {
  const h = createGameHarness(); t.after(() => h.close());
  h.click('missionMode');
  h.click('go');
  h.run(`(() => {
    S.stage=1; setStop(1);
    Object.assign(S,{x:slip.x,y:slip.y,psi:slip.h});
    tideV=env.wk=0;
    advanceMissionEnvironment(60);
    mooredStart();
    S.svc=stops[1].dur-FIXED_STEP*.5;
    T+=FIXED_STEP; step(FIXED_STEP);
  })()`);
  assert.equal(h.read('S.stage'), 2, 'yard service advances to the owner');

  function assertShelteredInYard() {
    const shelter = h.read(`(() => {
      for(let i=0;i<240;i++)advanceMissionEnvironment(FIXED_STEP);
      waveH(S.x,S.y);
      return {
        yard:stops[1].slip,
        destination:slip,
        water:[waterSettings.shelterX,waterSettings.shelterZ],
        force:shelter(S.x,S.y)
      };
    })()`);
    assert.notEqual(shelter.yard.x, shelter.destination.x);
    close(shelter.water[0], shelter.yard.x, .001);
    close(shelter.water[1], shelter.yard.y, .001);
    close(shelter.force, .22);
  }
  assertShelteredInYard();

  h.click('menuBtn');
  h.click('#mStart [data-k="2"]');
  h.click('go');
  assert.deepEqual(h.read('[shC.x,shC.y]'), h.read('[S.x,S.y]'), 'the shortcut begins sheltered at the berth');
  assertShelteredInYard();

  const cleared = h.read(`(() => {
    const {x,y,heading}=stops[1].yardExit,distance=LEN/2+12;
    Object.assign(S,{x:x+Math.cos(heading)*distance,y:y+Math.sin(heading)*distance});
    for(let i=0;i<240;i++)advanceMissionEnvironment(FIXED_STEP);
    const yard=stops[1].slip,dx=slip.x-yard.x,dy=slip.y-yard.y;
    return ((shC.x-yard.x)*dx+(shC.y-yard.y)*dy)/(dx*dx+dy*dy);
  })()`);
  assert.ok(cleared > .5 && cleared < .75,
    'the shelter centre eases toward the next berth once the yacht is clear');
  assert.deepEqual(h.errors.map(String), []);
});

test('the swell keeps its natural speed when the sea builds and eases late in a long mission', t => {
  const h = createGameHarness(); t.after(() => h.close());
  h.run("openMenu();setShip('super');pick(3);state='play';obstacles=[];jumpStage(3);");
  const r = h.read(`(()=>{T=600;S.t=600;const a=[S.x,S.y],b=[slip.x,slip.y];let worst=0,prev=null,lo=1e9,hi=0,n=0;
    for(let i=0;i<60*110;i++){const f=i/(60*110);S.x=a[0]+(b[0]-a[0])*f;S.y=a[1]+(b[1]-a[1])*f;S.u=S.v=S.r=0;T+=1/60;step(1/60);syncWavePhase();
      const w=WV[0];lo=Math.min(lo,env.sh);hi=Math.max(hi,env.sh);
      if(prev){n++;let d=-((w.k*(w.dx*prev.x+w.dz*prev.y)-w.ph)-prev.ph);d=((d+Math.PI)%(2*Math.PI)+2*Math.PI)%(2*Math.PI)-Math.PI;worst=Math.max(worst,Math.abs(d*60/w.om-1));}
      prev={x:S.x,y:S.y,k:w.k,ph:w.k*(w.dx*S.x+w.dz*S.y)-w.ph};}
    return {worst,n,range:hi-lo};})()`);
  assert.ok(r.range > .5 && r.n > 6000, 'the last leg builds and eases the sea');
  assert.ok(r.worst < .02, 'crests pass at their natural speed, not ' + (1 + r.worst).toFixed(2) + 'x');
  assert.deepEqual(h.errors.map(String), []);
});
