import * as T3 from '../vendor/three.module.min.js?v=20261210-lagoon-marks';
import { SHIPS } from './levels.js?v=20261211-17';
import { deckSampler, hullSections } from './yacht-geometry.js?v=20261212-perf';

const deckSurface = /^(Closed_main_aft_deck|Closed_forebody_deck|Closed_swim_platform|Recessed_timber_foredeck)/i;

function fitSternTunnel(geometries, hull, outlets) {
  if (!outlets || !geometries.length) return;
  const depth = SHIPS.gow.sternThrusterDepth;
  const alongShift = SHIPS.gow.sternThrusterArm - outlets[0].x;
  const heightShift = -depth - outlets[0].y;
  if (Math.abs(alongShift) < 1e-6 && Math.abs(heightShift) < 1e-6) return;

  // Retain the lip's depth relative to the shell as the aft run gets wider forward.
  const mouthHeight = .1;
  const stations = height => hullSections(hull, [height - mouthHeight, height + mouthHeight]);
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
  if (!hawse[0] || !hawse[1] || !decks.length) throw new Error('The yacht is missing working deck or anchor surfaces');
  const outletHeight = .76, outletX = -32.68, hawseHeight = (hawse[0].y+hawse[1].y)/2;
  const [waterline, submerged, flare, hawseSection, outletSection] = hullSections(hull, [0, -.75, 1.45, hawseHeight, outletHeight]);
  const outletHalfWidth = outletSection.halfWidth(outletX);
  const deck = deckSampler(decks);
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
