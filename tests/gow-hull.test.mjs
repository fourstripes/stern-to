import assert from 'node:assert/strict';
import test from 'node:test';
import { Box3, GLTFLoader, Vector3 } from '../vendor/three.module.min.js?v=20261210-lagoon-marks';
import { SHIPS } from '../src/levels.js';
import { hullSection } from '../src/yacht-geometry.js';
import { createVesselPhysics } from '../src/physics.js';
import { createGameHarness } from './helpers/game-harness.mjs';
import { localGowModel, withLocalModelEnvironment } from './helpers/local-gow-model.mjs';

const asset = new URL('../assets/models/gow-zilla-preview.glb', import.meta.url);
const { scene } = await withLocalModelEnvironment(() => new GLTFLoader().loadAsync(asset.href));
scene.updateMatrixWorld(true);
const meshes = [];
scene.traverse(object => {
  if (object.isMesh) meshes.push(object);
});

function within(actual, expected, tolerance, label) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: measured ${actual}, expected ${expected} ± ${tolerance}`);
}

test('Gow-zilla has two inward-turning five-blade screws of the Y706 diameter', () => {
  const blades = meshes.filter(mesh => /^(Port|Starboard)_screw_blade_\d+$/.test(mesh.name));
  const bosses = meshes.filter(mesh => /^(Port|Starboard)_propeller_boss$/.test(mesh.name));
  assert.equal(blades.length, 10);
  assert.equal(bosses.length, 2);

  const point = new Vector3();
  for (const [side, sign] of [['Port', -1], ['Starboard', 1]]) {
    const center = scene.getObjectByName(`${side}_propeller_hub`)?.getWorldPosition(new Vector3());
    assert.ok(center, `${side} screw hub exists`);
    const screw = blades.filter(mesh => mesh.name.startsWith(`${side}_`));
    assert.equal(screw.length, 5);
    within(center.z, sign * 2.55, .005, `${side} shaft offset`);
    let radius = 0;
    for (const mesh of screw) {
      const positions = mesh.geometry.getAttribute('position');
      for (let vertex = 0; vertex < positions.count; vertex++) {
        point.fromBufferAttribute(positions, vertex).applyMatrix4(mesh.matrixWorld);
        radius = Math.max(radius, Math.hypot(point.y - center.y, point.z - center.z));
      }
    }
    within(2 * radius, 2.50, .025, `${side} propeller diameter`);
  }
  assert.equal(createVesselPhysics(SHIPS.gow).propHandedness, -1);
});

test('Gow-zilla keeps its documented hull and overall width at native scale', async () => {
  const hull = meshes.filter(mesh => /^Lofted_hull/.test(mesh.name));
  assert.ok(hull.length, 'the GLB exports the hull plating');
  const moulded = new Box3();
  for (const part of hull) moulded.expandByObject(part, true);
  const overall = new Box3().setFromObject(scene, true).getSize(new Vector3());
  within(moulded.getSize(new Vector3()).z, 13.80, .03, 'moulded beam');
  within(overall.z, 14.20, .06, 'overall beam');
  within(overall.x, 86.01, .05, 'overall length');

  const model = await localGowModel();
  const installed = new Box3().setFromObject(model.group, true).getSize(new Vector3());
  within(installed.z, overall.z, .005, 'installed beam matches the exported model');
  within(model.waterline.bow - model.waterline.stern, 75.01, .06, 'design waterline length');
});

test('Gow-zilla’s hull fairs through midships and blends into the submerged bulb', async () => {
  const model = await localGowModel();
  // A change in the width slope over 0.5 m makes the source drawing's step visible in the plating.
  for (const name of ['waterline', 'submerged', 'flare']) {
    const section = model[name];
    for (let x = -2; x <= 2; x += .5) {
      const change = section.halfWidth(x - .5) - 2 * section.halfWidth(x) + section.halfWidth(x + .5);
      within(change, 0, .012, `${name} fairness at ${x} m from amidships`);
    }
  }
  const section = model.submerged;
  for (let x = 26; x <= 31; x += .25) {
    const wider = section.halfWidth(x + .25) - section.halfWidth(x);
    assert.ok(wider <= .009, `submerged forebody develops a second shoulder at ${x} m from amidships`);
  }
  assert.ok(section.halfWidth(29.5) > .8, 'the round bulb retains its breadth');
});

test('Gow-zilla’s painted forward sections taper without a second shoulder', () => {
  const hull = meshes.filter(mesh => /^Lofted_hull/.test(mesh.name))
    .map(mesh => mesh.geometry.clone().applyMatrix4(mesh.matrixWorld));

  for (const height of [.68, 1.4, 3.25, 4.25]) {
    const section = hullSection(hull, height);
    // Sample below and alongside the raised foredeck, clear of the anchor pockets.
    for (let station = 52; station <= 67; station += .25) {
      const x = station - SHIPS.gow.L / 2;
      const aft = section.halfWidth(x - 1);
      const middle = section.halfWidth(x);
      const forward = section.halfWidth(x + 1);
      assert.ok(aft > middle && middle > forward, 'the plating narrows toward the stem');
      assert.ok((aft + forward) / 2 - middle <= .004,
        `a hollow interrupts the taper at station ${station} m, ${height} m above water`);
    }
  }
  hull.forEach(geometry => geometry.dispose());
});

test('Gow-zilla propeller meshes, wash and simulation share two shaft positions', async () => {
  const model = await localGowModel();
  const physics = createVesselPhysics(SHIPS.gow);
  const washHubs = model.washFittings.propeller;
  assert.equal(model.propellers.length, 2);
  assert.equal(washHubs.length, 2);
  model.group.updateMatrixWorld(true);
  for (const [index, side] of ['Port', 'Starboard'].entries()) {
    const screw = model.propellers[index];
    const native = scene.getObjectByName(`${side}_propeller_hub`).getWorldPosition(new Vector3());
    const installed = screw.getWorldPosition(new Vector3());
    assert.equal(screw.parent, model.group);
    within(installed.distanceTo(native), 0, 1e-5, `${side} visible screw origin`);
    within(installed.distanceTo(new Vector3(...washHubs[index])), 0, 1e-5, `${side} wash origin`);
    within(washHubs[index][2], (index === 0 ? -1 : 1) * physics.propArm, .005, `${side} force arm`);
    within(washHubs[index][0], physics.propAlong, .005, `${side} axial station`);
    within(washHubs[index][1], -SHIPS.gow.propDepth, .005, `${side} immersion`);
  }
});

test('Gow-zilla’s screws turn inward over the top in ahead gear and reverse independently', async t => {
  const model = await localGowModel();
  const game = createGameHarness();
  t.after(() => game.close());
  game.window.gowModel = model;
  game.run("importedModels.set('gow',gowModel);setShip('gow');start()");
  const [ahead, reversePort] = game.read(`(() => {
    const rotation = () => gowModel.propellers.map(propeller => propeller.rotation.x);
    S.rpm=[.4,.4];sync3D(.04);
    const ahead=rotation();
    S.rpm=[-.4,0];sync3D(.04);
    return [ahead,rotation()];
  })()`);
  assert.ok(ahead[0] > 0 && ahead[1] < 0, 'both blade tips at the top turn toward the centreline');
  within(ahead[0], -ahead[1], 1e-8, 'equal shaft orders give equal and opposite turns');
  within(reversePort[0], 0, 1e-8, 'reverse turns the port screw back');
  assert.equal(reversePort[1], ahead[1], 'the neutral starboard screw stays where it was');
});
