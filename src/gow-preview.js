import * as T3 from '../vendor/three.module.min.js?v=20261208-gow-model';

const SOURCE_LENGTH = 86.01;
const SOURCE_WIDTH = 13.9351;
const LENGTH = 102;
const BEAM = 15.4;
const sx = LENGTH / SOURCE_LENGTH;
const sz = BEAM / SOURCE_WIDTH;
const scale = new T3.Matrix4().makeScale(sx, sx, sz);

// The glTF has a flat design waterline. Sample the actual hull before batching
// so running foam and fenders can follow the visual shell.
export function hullSection(geometries, height, {fullLength = true} = {}) {
  const segments = [];
  for (const geometry of geometries) {
    const pos = geometry.getAttribute('position');
    const index = geometry.index;
    const count = index?.count ?? pos.count;
    for (let i = 0; i < count; i += 3) {
      const hits = [];
      for (let j = 0; j < 3; j++) {
        const a = index ? index.getX(i + j) : i + j;
        const b = index ? index.getX(i + (j + 1) % 3) : i + (j + 1) % 3;
        const ya = pos.getY(a), yb = pos.getY(b);
        if ((ya <= height) === (yb <= height)) continue;
        const t = (height - ya) / (yb - ya);
        hits.push([pos.getX(a) + (pos.getX(b) - pos.getX(a)) * t,
                   pos.getZ(a) + (pos.getZ(b) - pos.getZ(a)) * t]);
      }
      if (hits.length === 2) segments.push(hits.sort((a, b) => a[0] - b[0]));
    }
  }
  const bow = Math.max(...segments.map(([, b]) => b[0]));
  const stern = Math.min(...segments.map(([a]) => a[0]));
  if (!(bow > stern) || (fullLength && !(bow > 20 && stern < -20))) {
    throw new Error('The yacht section is incomplete');
  }
  const widthAt = x => {
    let width = 0;
    for (const [[xa, za], [xb, zb]] of segments) {
      if (x < xa || x > xb) continue;
      width = Math.max(width, Math.abs(xb === xa ? Math.max(Math.abs(za), Math.abs(zb))
        : za + (zb - za) * (x - xa) / (xb - xa)));
    }
    return width;
  };
  const count = Math.ceil((bow - stern) * 4) + 1;
  const table = Float32Array.from({length: count}, (_, i) => widthAt(stern + i / (count - 1) * (bow - stern)));
  return {
    bow, stern,
    widths: Float32Array.from({length:64}, (_, i) => widthAt(stern + i / 63 * (bow - stern))),
    halfWidth(x) {
      if (x < stern || x >= bow) return 0;
      const point = (x - stern) * (count - 1) / (bow - stern);
      const index = Math.min(count - 2, Math.floor(point));
      return table[index] + (table[index + 1] - table[index]) * (point - index);
    }
  };
}

// Index walkable surfaces along the yacht. Crew can query the visible deck
// underfoot without ray-casting through the roof, furniture or hull.
export function deckSampler(geometries, includeTriangle = null) {
  const bins = new Map();
  const binAt = x => Math.floor(x / 2);
  for (const geometry of geometries) {
    const pos = geometry.getAttribute('position');
    const index = geometry.index;
    for (let i = 0; i < (index?.count ?? pos.count); i += 3) {
      const ids = index ? [index.getX(i), index.getX(i + 1), index.getX(i + 2)] : [i, i + 1, i + 2];
      const points = ids.map(id => ({x: pos.getX(id), y: pos.getY(id), z: pos.getZ(id)}));
      const [a,b,c] = points;
      const abx = b.x-a.x, abz = b.z-a.z, acx = c.x-a.x, acz = c.z-a.z;
      const area = abx*acz-abz*acx;
      if (Math.abs(area) < 1e-8 || (includeTriangle && !includeTriangle(points, area))) continue;
      const minX = Math.min(a.x,b.x,c.x), maxX = Math.max(a.x,b.x,c.x);
      const triangle = {points, minX, maxX, abx, abz, acx, acz, area};
      for (let bin = binAt(minX); bin <= binAt(maxX); bin++) {
        if (!bins.has(bin)) bins.set(bin, []);
        bins.get(bin).push(triangle);
      }
    }
  }
  return {
    deckHeight(x,z=0) {
      let height = null;
      for (const {points: [a,b,c], minX, maxX, abx, abz, acx, acz, area} of bins.get(binAt(x)) ?? []) {
        if (x < minX || x > maxX) continue;
        const dx = x-a.x, dz = z-a.z;
        const u = (dx*acz-dz*acx)/area, v = (abx*dz-abz*dx)/area;
        if (u < -1e-6 || v < -1e-6 || u+v > 1+1e-6) continue;
        const y = a.y+u*(b.y-a.y)+v*(c.y-a.y);
        height = height === null ? y : Math.max(height,y);
      }
      return height;
    },
    deckEdge(x) {
      let width = 0;
      for (const {points, minX, maxX} of bins.get(binAt(x)) ?? []) {
        if (x < minX || x > maxX) continue;
        for (let i = 0; i < 3; i++) {
          const a = points[i], b = points[(i+1)%3];
          if (x < Math.min(a.x,b.x) || x > Math.max(a.x,b.x)) continue;
          const z = a.x === b.x ? Math.max(Math.abs(a.z),Math.abs(b.z))
            : Math.abs(a.z+(b.z-a.z)*(x-a.x)/(b.x-a.x));
          width = Math.max(width,z);
        }
      }
      return width;
    },
  };
}

const deckSurface = /^(Closed_main_aft_deck|Closed_forebody_deck|Closed_swim_platform|Recessed_timber_foredeck)/i;

// One small outdoor reflection serves the polished surfaces on this yacht.
// Keep the teak, rubber, underside and pool independent of the coat highlight.
const reflectiveFinishes = new Map([
  ['Deep navy hull enamel', .43],
  ['Ivory topsides', .24],
  ['Blue-black solar glazing', .47],
  ['Smoked hull ribbon glazing', .45],
  ['Cool blue hull porthole glazing', .43],
  ['Smoked stern pool glass', .37],
  ['Satin charcoal mast finish', .26],
  ['Dark slate mast enamel', .26],
  ['Satin stainless steel', .42],
  ['Soft satin chrome rails', .30],
]);

function fitGowReflections(batches) {
  if (typeof document === 'undefined') return;
  const materials = new Map();
  for (const { material } of batches) {
    const strength = reflectiveFinishes.get(material.name);
    if (strength) materials.set(material, strength);
  }
  if (!materials.size) return;

  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const horizon = ctx.createLinearGradient(0, 0, 0, canvas.height);
  for (const [height, color] of [
    [0, '#6888a5'], [.30, '#97b4c5'], [.46, '#cad7dc'],
    [.50, '#9fb7bc'], [.61, '#4a6870'], [1, '#203842'],
  ]) horizon.addColorStop(height, color);
  ctx.fillStyle = horizon;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Broad, soft highlights help show the curved rake and beveled roof edges.
  for (const [x, y, width, height] of [[24, 21, 23, 5.4], [74, 15, 35, 7], [104, 25, 19, 4.2]]) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(width, height);
    const cloud = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    cloud.addColorStop(0, 'rgba(250,248,240,.77)');
    cloud.addColorStop(1, 'rgba(250,248,240,0)');
    ctx.fillStyle = cloud;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  }

  const reflection = new T3.CanvasTexture(canvas);
  reflection.name = 'Gow-zilla sky and sea reflection';
  reflection.mapping = 303; // EquirectangularReflectionMapping in the pinned engine.
  reflection.colorSpace = T3.SRGBColorSpace;
  for (const [material, strength] of materials) {
    material.envMap = reflection;
    material.envMapIntensity = strength;
    material.needsUpdate = true;
  }

  let lastNight = 0;
  return night => {
    if (night === lastNight) return;
    lastNight = night;
    const daylight = 1 - .88 * night;
    for (const [material, strength] of materials) material.envMapIntensity = strength * daylight;
  };
}

export async function loadGowPreview() {
  const url = new URL('../assets/models/gow-zilla-preview.glb?v=20261210-gow-long-taper', import.meta.url);
  const {scene} = await new T3.GLTFLoader().loadAsync(url.href);
  const group = new T3.Group(), batches = new Map(), hull = [], decks = [];
  group.name = 'Gow-zilla • Y706 exterior';
  scene.updateMatrixWorld(true);
  const markerPosition = name => scene.getObjectByName(name)?.getWorldPosition(new T3.Vector3()).applyMatrix4(scale);
  const markerPair = suffix => {
    const port = markerPosition('Port_' + suffix), starboard = markerPosition('Starboard_' + suffix);
    if (port && starboard && port.z * starboard.z < 0) return [port, starboard].sort((a, b) => a.z - b.z);
  };
  const seats = markerPair('hawse_seat');
  const hawse = seats ?? [];
  scene.traverse(object => {
    if (!object.isMesh || /^Navigation_lamp/i.test(object.name)) return;
    const geometry = object.geometry.clone();
    geometry.applyMatrix4(new T3.Matrix4().multiplyMatrices(scale, object.matrixWorld));
    if (/^Lofted_hull/i.test(object.name)) hull.push(geometry);
    if (deckSurface.test(object.name) || deckSurface.test(object.parent.name)) decks.push(geometry);
    if (!seats && /^Dark_anchor_recess/i.test(object.name)) {
      geometry.computeBoundingBox();
      const center = geometry.boundingBox.getCenter(new T3.Vector3());
      hawse[center.z < 0 ? 0 : 1] = center;
    }
    const material = object.material;
    const key = [material.uuid, !!geometry.index, ...Object.keys(geometry.attributes).sort()].join(':');
    if (!batches.has(key)) batches.set(key, {material, geometries: []});
    batches.get(key).geometries.push(geometry);
  });
  const setReflectionNight = fitGowReflections(batches.values());
  const waterline = hullSection(hull, 0);
  const flare = hullSection(hull, 1.45);
  const deck = deckSampler(decks);
  if (!hawse[0] || !hawse[1] || !decks.length) throw new Error('The yacht is missing working deck or anchor surfaces');
  const hawseSection = hullSection(hull, (hawse[0].y+hawse[1].y)/2);
  const outletHeight = .9, outletX = -38.75, outletHalfWidth = hullSection(hull, outletHeight).halfWidth(outletX);
  const glass = [];
  let triangles = 0;
  for (const {material, geometries} of batches.values()) {
    const geometry = geometries.length === 1 ? geometries[0] : T3.mergeGeometries(geometries);
    if (!geometry) throw new Error('Could not combine yacht geometry');
    geometry.computeBoundingSphere();
    if (geometries.length > 1) geometries.forEach(part => part.dispose());
    if (/glazing/i.test(material.name)) glass.push(material);
    if (/teak/i.test(material.name)) {
      for (const map of [material.map, material.normalMap, material.roughnessMap]) {
        if (map) map.anisotropy = 8;
      }
    }
    group.add(new T3.Mesh(geometry, material));
    triangles += (geometry.index?.count ?? geometry.getAttribute('position').count) / 3;
  }
  const point = (x, y, z) => [x * sx, y * sx, z * sz];
  const mountPoint = (name, fallback) => markerPosition(name)?.toArray() ?? point(...fallback);
  const washPair = suffix => markerPair(suffix)?.map(position => position.toArray());
  const washFittings = {
    bow: washPair('bow_thruster_outlet'),
    stern: washPair('stern_thruster_outlet'),
    propeller: washPair('propeller_hub'),
  };
  const outletMaterial = new T3.MeshStandardMaterial({color:0x101b24,roughness:.52});
  for (const side of [-1,1]) {
    const outlet = new T3.Mesh(new T3.BoxGeometry(.60,.21,.045),outletMaterial);
    outlet.position.set(outletX,outletHeight,side*(outletHalfWidth+.027));
    group.add(outlet);
  }
  return {
    group, waterline, flare, hawseSection, glass, point, triangles, washFittings, setReflectionNight,
    mastheadLight: mountPoint('Masthead_light_mount', [-8.51, 25.04, 0]),
    anchorPoleMount: mountPoint('Anchor_pole_mount', [-8.8, 17, 0]),
    ...deck,
    hawsePoint: side => hawse[side < 0 ? 0 : 1].toArray(),
    outletPoint: side => [outletX,outletHeight,side*(outletHalfWidth+.054)],
  };
}
