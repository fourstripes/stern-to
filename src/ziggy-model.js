import * as T3 from '../vendor/three.module.min.js?v=20261210-lagoon-marks';
import { deckSampler, hullSection, hullSections } from './yacht-geometry.js?v=20261212-perf';

const HALF_LENGTH = 51;
const HAWSE_X = 40.0;
const HAWSE_Y = 5.05;
const OUTLET_X = -43.75;
const OUTLET_Y = .82;
const SIDELIGHT_X = 14.50;
const SIDELIGHT_Y = 10.94;
const HAWSE_ROWS = [[-.48, .26], [-.39, .47], [-.18, .52], [0, .52], [.18, .52], [.39, .47], [.48, .26]];

function deckFace([a, b, c], projectedArea) {
  if (projectedArea >= 0 || Math.min(a.y, b.y, c.y) < .4) return false;
  const u = [b.x - a.x, b.y - a.y, b.z - a.z];
  const v = [c.x - a.x, c.y - a.y, c.z - a.z];
  const slope = Math.hypot(u[1] * v[2] - u[2] * v[1], u[0] * v[1] - u[1] * v[0]);
  return -projectedArea >= slope * .65;
}

// A low-profile anchor seat follows the raked hull so there is no floating
// plate, and the movable anchor can sit against its face between uses.
function hawseSeats(sectionAt) {
  const offsets = [-1, -.5, 0, .5, 1];
  const positions = [], indices = [];
  for (const side of [-1, 1]) {
    const start = positions.length / 3;
    for (const [dy, width] of HAWSE_ROWS) {
      const y = HAWSE_Y + dy;
      const section = sectionAt(y);
      for (const u of offsets) {
        const x = HAWSE_X + dy * .34 + width * u;
        positions.push(x, y, side * (section.halfWidth(x) + .035));
      }
    }
    const n = offsets.length;
    for (let row = 0; row < HAWSE_ROWS.length - 1; row++) {
      for (let col = 0; col < n - 1; col++) {
        const a = start + row * n + col, b = a + 1, c = a + n, d = c + 1;
        indices.push(...(side < 0 ? [a, c, b, b, c, d] : [a, b, c, b, d, c]));
      }
    }
  }
  const geometry = new T3.BufferGeometry();
  geometry.setAttribute('position', new T3.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export async function loadZiggyModel() {
  const url = new URL('../assets/models/ziggy.glb?v=20261210-fleet-refinement', import.meta.url);
  const {scene} = await new T3.GLTFLoader().loadAsync(url.href);
  return buildZiggyModel(scene);
}

export function buildZiggyModel(scene) {
  const group = new T3.Group();
  group.name = 'Project Ziggy · 102 m exterior';
  const origin = new T3.Matrix4().makeTranslation(-HALF_LENGTH, 0, 0);
  const glass = [], hull = [], teak = [], superstructure = [];
  let triangles = 0;

  scene.updateMatrixWorld(true);
  scene.traverse(object => {
    if (!object.isMesh) return;
    const {material} = object;
    const geometry = object.geometry.clone();
    geometry.applyMatrix4(new T3.Matrix4().multiplyMatrices(origin, object.matrixWorld));
    geometry.computeBoundingSphere();
    if (material.name === 'hull_paint') hull.push(geometry);
    if (material.name === 'teak_deck') {
      teak.push(geometry);
      if (material.map) material.map.anisotropy = 4;
    }
    if (material.name === 'tinted_glass') glass.push(material);
    if (material.name === 'superstructure_paint') superstructure.push(geometry);
    const mesh = new T3.Mesh(geometry, material);
    mesh.name = object.name;
    group.add(mesh);
    triangles += (geometry.index?.count ?? geometry.getAttribute('position').count) / 3;
  });

  const elevations = [0, -.75, 1.45, ...HAWSE_ROWS.map(([dy]) => HAWSE_Y + dy), OUTLET_Y];
  const sampled = hullSections(hull, elevations);
  const sections = new Map(elevations.map((y, i) => [y, sampled[i]]));
  const [waterline, submerged, flare] = sampled;
  const sectionAt = height => sections.get(height);
  const hawseSection = sectionAt(HAWSE_Y);
  const hullDeck = deckSampler(hull, deckFace);
  const teakDeck = deckSampler(teak, deckFace);
  const sidelightWidth = hullSection(superstructure, SIDELIGHT_Y, {fullLength:false}).halfWidth(SIDELIGHT_X);
  if (!(sidelightWidth > 0)) throw new Error('The Ziggy model is missing its sidelight mounts');
  function deckHeight(x, z = 0) {
    const hullY = hullDeck.deckHeight(x, z);
    if (hullY === null) return null;
    const teakY = teakDeck.deckHeight(x, z);
    // The higher teak terraces share the same material. Crew work at the
    // height of the hull's deck and the thin teak that sits directly on it.
    return teakY !== null && Math.abs(teakY - hullY) < .095 ? Math.max(hullY, teakY) : hullY;
  }
  if (deckHeight(-39.5, 2.95) === null || deckHeight(37.5, 1.5) === null) {
    throw new Error('The Ziggy model is missing working deck surfaces');
  }

  const fittings = new T3.MeshStandardMaterial({color:0x18242d, roughness:.56, metalness:.18});
  const seats = new T3.Mesh(hawseSeats(sectionAt), fittings);
  seats.name = 'Ziggy anchor seats';
  group.add(seats);
  const foreSlope = (hawseSection.halfWidth(HAWSE_X + .25) - hawseSection.halfWidth(HAWSE_X - .25)) / .5;
  const flareSlope = (sectionAt(HAWSE_Y + .18).halfWidth(HAWSE_X) -
    sectionAt(HAWSE_Y - .18).halfWidth(HAWSE_X)) / .36;
  const stowedAnchorTilt = Math.atan(flareSlope / Math.hypot(1, foreSlope));
  const outletWidth = sectionAt(OUTLET_Y).halfWidth(OUTLET_X);
  const outletGeometry = new T3.BoxGeometry(.59, .21, .055);
  for (const side of [-1, 1]) {
    const outlet = new T3.Mesh(outletGeometry, fittings);
    outlet.position.set(OUTLET_X, OUTLET_Y, side * (outletWidth + .02));
    group.add(outlet);
  }
  triangles += seats.geometry.index.count / 3 + 2 * outletGeometry.index.count / 3;

  return {
    group, waterline, submerged, flare, hawseSection, stowedAnchorTilt, glass, triangles,
    point: (x, y, z) => [x, y, z],
    mastheadLight: [-13.20, 24.64, 0],
    anchorPoleMount: [-12, 19.59, 0],
    sidelights: side => [SIDELIGHT_X, SIDELIGHT_Y, side * (sidelightWidth + .055)],
    sternlight: [-49.1, 1.22, 0],
    deckHeight,
    deckEdge: hullDeck.deckEdge,
    hawsePoint: side => [HAWSE_X, HAWSE_Y, side * (hawseSection.halfWidth(HAWSE_X) + .035)],
    outletPoint: side => [OUTLET_X, OUTLET_Y, side * (outletWidth + .05)],
  };
}
