import * as T3 from '../vendor/three.module.min.js?v=20261210-lagoon-marks';
import { SHIPS } from './levels.js?v=20261211-3';

// The glTF has a flat design waterline. Sample the actual hull before batching
// so running foam and fenders can follow the visual shell.
export function hullSection(geometries, height, {fullLength = true} = {}) {
  const segments = [];
  for (const geometry of geometries) {
    const pos = geometry.getAttribute('position');
    const index = geometry.index;
    const count = index?.count ?? pos.count;
    for (let i = 0; i < count; i += 3) {
      const a = index ? index.getX(i) : i;
      const b = index ? index.getX(i + 1) : i + 1;
      const c = index ? index.getX(i + 2) : i + 2;
      const ya = pos.getY(a), yb = pos.getY(b), yc = pos.getY(c);
      if (Math.max(ya,yb,yc) <= height || Math.min(ya,yb,yc) > height) continue;
      const hits = [];
      const vertices = [a,b,c], heights = [ya,yb,yc];
      for (let j = 0; j < 3; j++) {
        const k = (j + 1) % 3, from = vertices[j], to = vertices[k];
        const y0 = heights[j], y1 = heights[k];
        if ((y0 <= height) === (y1 <= height)) continue;
        const t = (height - y0) / (y1 - y0);
        const x0 = pos.getX(from), z0 = pos.getZ(from);
        hits.push([x0 + (pos.getX(to) - x0) * t, z0 + (pos.getZ(to) - z0) * t]);
      }
      if (hits.length === 2) segments.push(hits.sort((a, b) => a[0] - b[0]));
    }
  }
  const bow = Math.max(...segments.map(([, b]) => b[0]));
  const stern = Math.min(...segments.map(([a]) => a[0]));
  if (!(bow > stern) || (fullLength && !(bow > 20 && stern < -20))) {
    throw new Error('The yacht section is incomplete');
  }
  const length = bow - stern;
  function sampleWidths(count) {
    const table = new Float32Array(count), last = count - 1;
    for (const [[xa, za], [xb, zb]] of segments) {
      // A hull edge contributes only to the samples between its two stations.
      const start = Math.floor((xa - stern) / length * last);
      const end = Math.ceil((xb - stern) / length * last);
      for (let i = start; i <= end; i++) {
        const x = stern + i / last * length;
        if (x < xa || x > xb) continue;
        const width = Math.abs(xb === xa ? Math.max(Math.abs(za), Math.abs(zb))
          : za + (zb - za) * (x - xa) / (xb - xa));
        if (width > table[i]) table[i] = width;
      }
    }
    return table;
  }
  const count = Math.ceil(length * 4) + 1;
  const table = sampleWidths(count);
  return {
    bow, stern,
    widths: sampleWidths(64),
    halfWidth(x) {
      if (x < stern || x >= bow) return 0;
      const point = (x - stern) * (count - 1) / length;
      const index = Math.min(count - 2, Math.floor(point));
      return table[index] + (table[index + 1] - table[index]) * (point - index);
    }
  };
}

// Index the same walkable triangles by deck cell, and their edges by station.
// Crew can query either surface without rescanning both sides of the vessel.
export function deckSampler(geometries, includeTriangle = null) {
  const stations = new Map();
  const binAt = value => Math.floor(value / 2);
  const tolerance = 1e-6;
  const empty = [];
  function station(bin) {
    let entry = stations.get(bin);
    if (!entry) {
      entry = { rows: new Map(), edges: [] };
      stations.set(bin, entry);
    }
    return entry;
  }
  for (const geometry of geometries) {
    const pos = geometry.getAttribute('position');
    const index = geometry.index;
    const seenEdges = index ? new Set() : null;
    const count = index?.count ?? pos.count;
    for (let i = 0; i < count; i += 3) {
      const ids = index ? [index.getX(i), index.getX(i + 1), index.getX(i + 2)] : [i, i + 1, i + 2];
      const points = ids.map(id => ({x: pos.getX(id), y: pos.getY(id), z: pos.getZ(id)}));
      const [a,b,c] = points;
      const abx = b.x-a.x, abz = b.z-a.z, acx = c.x-a.x, acz = c.z-a.z;
      const area = abx*acz-abz*acx;
      if (Math.abs(area) < 1e-8 || (includeTriangle && !includeTriangle(points, area))) continue;
      const minX = Math.min(a.x,b.x,c.x), maxX = Math.max(a.x,b.x,c.x);
      const minZ = Math.min(a.z,b.z,c.z), maxZ = Math.max(a.z,b.z,c.z);
      // Keep the same edge tolerance when a triangle straddles a cell boundary.
      const margin = 2 * tolerance * (maxZ - minZ) + 1e-9;
      const triangle = {a, dyB:b.y-a.y, dyC:c.y-a.y, minX, maxX, abx, abz, acx, acz, area};
      for (let column = binAt(minX); column <= binAt(maxX); column++) {
        const {rows} = station(column);
        for (let row = binAt(minZ-margin); row <= binAt(maxZ+margin); row++) {
          let cell = rows.get(row);
          if (!cell) rows.set(row, cell = []);
          cell.push(triangle);
        }
      }
      for (let side = 0; side < 3; side++) {
        const next = (side + 1) % 3, id = ids[side], other = ids[next];
        if (seenEdges) {
          const key = Math.min(id,other) * pos.count + Math.max(id,other);
          if (seenEdges.has(key)) continue;
          seenEdges.add(key);
        }
        const p = points[side], q = points[next];
        const edge = {p, q, minX:Math.min(p.x,q.x), maxX:Math.max(p.x,q.x)};
        for (let column = binAt(edge.minX); column <= binAt(edge.maxX); column++) {
          station(column).edges.push(edge);
        }
      }
    }
  }
  return {
    deckHeight(x,z=0) {
      let height = null;
      for (const {a, dyB, dyC, minX, maxX, abx, abz, acx, acz, area}
        of stations.get(binAt(x))?.rows.get(binAt(z)) ?? empty) {
        if (x < minX || x > maxX) continue;
        const dx = x-a.x, dz = z-a.z;
        const u = (dx*acz-dz*acx)/area, v = (abx*dz-abz*dx)/area;
        if (u < -tolerance || v < -tolerance || u+v > 1+tolerance) continue;
        const y = a.y+u*dyB+v*dyC;
        height = height === null ? y : Math.max(height,y);
      }
      return height;
    },
    deckEdge(x) {
      let width = 0;
      for (const {p, q, minX, maxX} of stations.get(binAt(x))?.edges ?? empty) {
        if (x < minX || x > maxX) continue;
        const z = p.x === q.x ? Math.max(Math.abs(p.z),Math.abs(q.z))
          : Math.abs(p.z+(q.z-p.z)*(x-p.x)/(q.x-p.x));
        width = Math.max(width,z);
      }
      return width;
    },
  };
}

const deckSurface = /^(Closed_main_aft_deck|Closed_forebody_deck|Closed_swim_platform|Recessed_timber_foredeck)/i;

function fitSternTunnel(geometries, hull, outlets) {
  if (!outlets || !geometries.length) return;
  const depth = SHIPS.gow.sternThrusterDepth;
  const alongShift = SHIPS.gow.sternThrusterArm - outlets[0].x;
  const heightShift = -depth - outlets[0].y;
  if (Math.abs(alongShift) < 1e-6 && Math.abs(heightShift) < 1e-6) return;

  // Retain the lip's depth relative to the shell as the aft run gets wider forward.
  const mouthHeight = .1;
  const stations = height => [
    hullSection(hull, height - mouthHeight),
    hullSection(hull, height + mouthHeight),
  ];
  const source = stations(outlets[0].y);
  const target = Math.abs(heightShift) > 1e-6 ? stations(-depth) : source;
  const lowerHeight = outlets[0].y - mouthHeight;
  const position = new T3.Vector3();
  const fit = point => {
    const x = point.x, newX = x + alongShift;
    const lower = target[0].halfWidth(newX) - source[0].halfWidth(x);
    const upper = target[1].halfWidth(newX) - source[1].halfWidth(x);
    const fraction = (point.y - lowerHeight) / (2 * mouthHeight);
    const offset = lower + (upper - lower) * fraction;
    point.set(newX, point.y + heightShift, point.z + Math.sign(point.z) * offset);
  };
  for (const geometry of geometries) {
    const vertices = geometry.getAttribute('position');
    for (let i = 0; i < vertices.count; i++) {
      position.fromBufferAttribute(vertices, i);
      fit(position);
      vertices.setXYZ(i, position.x, position.y, position.z);
    }
    geometry.computeVertexNormals();
    if (geometry.boundingBox) geometry.computeBoundingBox();
  }
  outlets.forEach(fit);
}

export async function loadGowPreview() {
  const url = new URL('../assets/models/gow-zilla-preview.glb?v=20261211-gow-faired-hull', import.meta.url);
  const {scene} = await new T3.GLTFLoader().loadAsync(url.href);
  const group = new T3.Group(), batches = new Map(), hull = [], decks = [], sternTunnel = [];
  group.name = 'Gow-zilla • Y706 exterior';
  group.userData.yachtFinish = 'satin';
  scene.updateMatrixWorld(true);
  // The revised model is in metres with separate shell, overhang and shaft dimensions.
  const markerPosition = name => scene.getObjectByName(name)?.getWorldPosition(new T3.Vector3());
  const markerPair = suffix => {
    const port = markerPosition('Port_' + suffix), starboard = markerPosition('Starboard_' + suffix);
    if (port && starboard && port.z * starboard.z < 0) return [port, starboard].sort((a, b) => a.z - b.z);
  };
  const seats = markerPair('hawse_seat');
  const sternFittings = markerPair('stern_thruster_outlet');
  const shaftHubs = markerPair('propeller_hub');
  const shaftParts = shaftHubs?.map(hub => ({hub, geometries: [], material: null}));
  const hawse = seats ?? [];
  const stabiliserPockets = [];
  scene.traverse(object => {
    if (!object.isMesh || /^Navigation_lamp/i.test(object.name)) return;
    const geometry = object.geometry.clone().applyMatrix4(object.matrixWorld);
    const screw = shaftParts && /^(Port|Starboard)_(?:screw_blade|propeller_boss)/i.exec(object.name);
    if (screw) {
      const shaft = shaftParts[screw[1].toLowerCase() === 'port' ? 0 : 1];
      // The solid bronze uses only position and normals. Boss and blades have different UV layouts.
      const part = geometry.index ? geometry.toNonIndexed() : geometry;
      for (const attribute of Object.keys(part.attributes)) {
        if (attribute !== 'position' && attribute !== 'normal') part.deleteAttribute(attribute);
      }
      if (part !== geometry) geometry.dispose();
      shaft.geometries.push(part);
      shaft.material = object.material;
      return;
    }
    if (/^Lofted_hull/i.test(object.name)) hull.push(geometry);
    if (/^(Port|Starboard)_stern_tunnel_/i.test(object.name)) sternTunnel.push(geometry);
    if (deckSurface.test(object.name) || deckSurface.test(object.parent.name)) decks.push(geometry);
    if (!seats && /^Dark_anchor_recess/i.test(object.name)) {
      geometry.computeBoundingBox();
      const center = geometry.boundingBox.getCenter(new T3.Vector3());
      hawse[center.z < 0 ? 0 : 1] = center;
    }
    if (/^(Port|Starboard)_stabilizer_pocket_seam/i.test(object.name)) {
      geometry.computeBoundingBox();
      const center = geometry.boundingBox.getCenter(new T3.Vector3());
      stabiliserPockets[center.z < 0 ? 0 : 1] = center.toArray();
    }
    const material = object.material;
    const key = [material.uuid, !!geometry.index, ...Object.keys(geometry.attributes).sort()].join(':');
    if (!batches.has(key)) batches.set(key, {material, geometries: []});
    batches.get(key).geometries.push(geometry);
  });
  fitSternTunnel(sternTunnel, hull, sternFittings);
  const waterline = hullSection(hull, 0);
  const submerged = hullSection(hull, -.75);
  const flare = hullSection(hull, 1.45);
  const deck = deckSampler(decks);
  if (!hawse[0] || !hawse[1] || !decks.length) throw new Error('The yacht is missing working deck or anchor surfaces');
  const hawseSection = hullSection(hull, (hawse[0].y+hawse[1].y)/2);
  const outletHeight = .76, outletX = -32.68, outletHalfWidth = hullSection(hull, outletHeight).halfWidth(outletX);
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
  const propellers = shaftParts?.map(({hub, geometries, material}, index) => {
    const geometry = geometries.length && T3.mergeGeometries(geometries);
    if (!geometry) throw new Error('Could not assemble the yacht propeller');
    geometry.translate(-hub.x, -hub.y, -hub.z);
    geometry.computeBoundingSphere();
    geometries.forEach(part => part.dispose());
    const propeller = new T3.Mesh(geometry, material);
    propeller.name = `${index === 0 ? 'Port' : 'Starboard'} main propeller`;
    propeller.position.copy(hub);
    group.add(propeller);
    triangles += (geometry.index?.count ?? geometry.getAttribute('position').count) / 3;
    return propeller;
  });
  const point = (x, y, z) => [x, y, z];
  // The aft openings of the stern chocks clear the centre rib.
  const sternFairlead = [-1, 1].map(side => point(-42.16, 1.46169, side * 4.69));
  const mountPoint = (name, fallback) => markerPosition(name)?.toArray() ?? point(...fallback);
  const washPair = suffix => markerPair(suffix)?.map(position => position.toArray());
  const washFittings = {
    bow: washPair('bow_thruster_outlet'),
    stern: sternFittings?.map(position => position.toArray()),
    propeller: shaftHubs?.map(position => position.toArray()),
  };
  const outletMaterial = new T3.MeshStandardMaterial({color:0x101b24,roughness:.52});
  for (const side of [-1,1]) {
    const outlet = new T3.Mesh(new T3.BoxGeometry(.60,.21,.045),outletMaterial);
    outlet.position.set(outletX,outletHeight,side*(outletHalfWidth+.027));
    group.add(outlet);
  }
  return {
    group, waterline, submerged, flare, hawseSection, glass, point, triangles, washFittings, sternFairlead, propellers,
    stabiliserPockets: stabiliserPockets[0] && stabiliserPockets[1] ? stabiliserPockets : undefined,
    mastheadLight: mountPoint('Masthead_light_mount', [-8.51, 25.04, 0]),
    anchorPoleMount: mountPoint('Anchor_pole_mount', [-8.8, 17, 0]),
    ...deck,
    hawsePoint: side => hawse[side < 0 ? 0 : 1].toArray(),
    outletPoint: side => [outletX,outletHeight,side*(outletHalfWidth+.054)],
  };
}
