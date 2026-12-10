import assert from 'node:assert/strict';
import test from 'node:test';
import { localZiggyModel } from './helpers/local-ziggy-model.mjs';

const ziggy = await localZiggyModel();

test('Ziggy stays metre-scale with a centred hull and a fine waterline bow', () => {
  const hull = ziggy.group.getObjectByName('hull_paint');
  hull.geometry.computeBoundingBox();
  const {min, max} = hull.geometry.boundingBox;
  assert.ok(Math.abs(min.x + 51) < .01 && Math.abs(max.x - 51) < .01);
  assert.ok(Math.abs(min.y + 4.2) < .01);
  assert.ok(Math.abs(max.z - 7.8) < .01 && Math.abs(min.z + 7.8) < .01);
  assert.ok(ziggy.waterline.bow > 39 && ziggy.waterline.bow < 40);
  assert.ok(ziggy.waterline.halfWidth(33.5) > 1 && ziggy.waterline.halfWidth(33.5) < 2);
  assert.equal(ziggy.waterline.halfWidth(40.8), 0);
});

test('Ziggy work areas follow the main deck and anchors have mirrored seats', () => {
  assert.ok(ziggy.deckHeight(-39.5, 2.95) > 4 && ziggy.deckHeight(-39.5, 2.95) < 5);
  assert.ok(ziggy.deckHeight(37.5, 1.5) > 7.9 && ziggy.deckHeight(37.5, 1.5) < 8.3);
  assert.ok(ziggy.deckHeight(0) < 9, 'the upper terraces are not crew walking surfaces');
  assert.equal(ziggy.deckHeight(49, 2.95), null);
  const [x, y, z] = ziggy.hawsePoint(1);
  assert.deepEqual(ziggy.hawsePoint(-1), [x, y, -z]);
  assert.ok(Math.abs(z - ziggy.hawseSection.halfWidth(x) - .035) < 1e-6);
  assert.ok(ziggy.stowedAnchorTilt > .45 && ziggy.stowedAnchorTilt < .65);
  assert.ok(ziggy.outletPoint(1)[2] > 6);
  assert.ok(ziggy.sidelights(1)[2] > 5);
});

test('Ziggy loads the teak finish and separate porthole glass and bezels', () => {
  const meshes = new Map(ziggy.group.children.map(mesh => [mesh.material?.name, mesh]));
  assert.ok(meshes.get('teak_deck').material.map);
  for (const name of ['porthole_glass', 'porthole_trim', 'window_mullions']) {
    const {geometry} = meshes.get(name);
    geometry.computeBoundingBox();
    const {min, max} = geometry.boundingBox;
    assert.ok(min.z < 0 && max.z > 0);
    assert.ok(Math.abs(min.z + max.z) < .001, name);
  }
});
