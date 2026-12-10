import * as T3 from '../vendor/three.module.min.js?v=20261208-gow-model';
import { deckSampler, hullSection } from './gow-preview.js?v=20261210-yacht-fleet';

const LENGTH = 138.8;
const BEAM = 21;
const DRAFT = 5.3;
const BOW_TO_GAME = new T3.Matrix4().makeRotationY(Math.PI / 2);
const STOWED_ANCHOR = /^Stowed_anchor/i;
// EquirectangularReflectionMapping in the pinned Three.js build.
const SKY_REFLECTION_MAPPING = 303;

function marinaReflection() {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const sky = ctx.createLinearGradient(0, 0, 0, canvas.height);
  for (const [height, color] of [
    [0, '#708fa6'], [.32, '#a1bac9'], [.47, '#d1dee2'],
    [.50, '#a3b9bc'], [.59, '#43636b'], [1, '#1a3440']
  ]) sky.addColorStop(height, color);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Soft cloud reflections give the polished surfaces a shape when the camera orbits.
  for (const [x, y, width, height] of [[42, 43, 49, 9], [167, 36, 51, 12], [214, 48, 35, 6]]) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(width, height);
    const cloud = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    cloud.addColorStop(0, 'rgba(247,249,250,.77)');
    cloud.addColorStop(1, 'rgba(247,249,250,0)');
    ctx.fillStyle = cloud;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  }

  const reflection = new T3.CanvasTexture(canvas);
  reflection.name = 'Luminance marina sky';
  reflection.mapping = SKY_REFLECTION_MAPPING;
  reflection.colorSpace = T3.SRGBColorSpace;
  return reflection;
}

function reflectionStrength(name) {
  if (/hull_paint/i.test(name)) return .56;
  if (/Midnight navy painted trim/i.test(name)) return .47;
  if (/painted (?:white|aluminium)|aluminium|gelcoat/i.test(name)) return .33;
  if (/glazing|smoked|skylight|windscreen/i.test(name)) return .40;
  if (/stainless|exhaust steel|manganese bronze/i.test(name)) return .46;
  return 0;
}

function fitSurfaceReflections(parts) {
  const strengthByMaterial = new Map();
  for (const {material} of parts) {
    const strength = reflectionStrength(material.name);
    if (strength) strengthByMaterial.set(material, strength);
  }
  const reflection = strengthByMaterial.size && marinaReflection();
  if (!reflection) return undefined;
  for (const [material, strength] of strengthByMaterial) {
    material.envMap = reflection;
    material.envMapIntensity = strength;
    material.needsUpdate = true;
  }
  let lastNight = 0;
  return night => {
    if (night === lastNight) return;
    lastNight = night;
    const daylight = 1 - .88 * night;
    for (const [material, strength] of strengthByMaterial) {
      material.envMapIntensity = strength * daylight;
    }
  };
}

function belongsToHull(object) {
  for (let part = object; part; part = part.parent) {
    if (part.name === 'Hull') return true;
  }
  return false;
}

function isDeckFace([a, b, c], area) {
  if (area >= 0 || Math.min(a.y, b.y, c.y) < .4) return false;
  const ab = [b.x - a.x, b.y - a.y, b.z - a.z];
  const ac = [c.x - a.x, c.y - a.y, c.z - a.z];
  const slope = Math.hypot(ab[1] * ac[2] - ab[2] * ac[1], ab[0] * ac[1] - ab[1] * ac[0]);
  return -area >= .65 * slope;
}

export async function loadLuminanceModel() {
  const url = new URL('../assets/models/luminance.glb?v=20261210-luminance-upper-decks', import.meta.url);
  const {scene} = await new T3.GLTFLoader().loadAsync(url.href);
  return buildLuminanceModel(scene);
}

export function buildLuminanceModel(scene) {
  scene.updateMatrixWorld(true);
  const low = new T3.Vector3(Infinity, Infinity, Infinity);
  const high = new T3.Vector3(-Infinity, -Infinity, -Infinity);
  const parts = [];
  scene.traverse(object => {
    if (!object.isMesh || STOWED_ANCHOR.test(object.name) || STOWED_ANCHOR.test(object.parent?.name)) return;
    const shell = belongsToHull(object);
    const {material} = object;
    const geometry = object.geometry.clone();
    geometry.applyMatrix4(new T3.Matrix4().multiplyMatrices(BOW_TO_GAME, object.matrixWorld));
    if (shell) {
      geometry.computeBoundingBox();
      low.min(geometry.boundingBox.min);
      high.max(geometry.boundingBox.max);
    }
    parts.push({geometry, material, shell, name:object.name});
  });
  const centre = new T3.Vector3().addVectors(low, high).multiplyScalar(.5);
  const dimensions = new T3.Vector3().subVectors(high, low);
  if (Math.abs(dimensions.x - LENGTH) > .22 || Math.abs(dimensions.z - BEAM) > .15 || Math.abs(low.y + DRAFT) > .22) {
    throw new Error('Luminance needs a 138.8 m × 21 m hull with a 5.3 m draft below Y=0');
  }
  const setReflectionNight = fitSurfaceReflections(parts);
  const gameOrigin = new T3.Matrix4().makeTranslation(-centre.x, 0, -centre.z);
  const worldToGame = gameOrigin.clone().multiply(BOW_TO_GAME);
  const group = new T3.Group();
  group.name = 'Luminance · 138.8 m exterior';
  const hull = [], teak = [], glass = new Set();
  let triangles = 0, highest = [0,-Infinity,0];
  for (const {geometry, material, shell, name} of parts) {
    geometry.applyMatrix4(gameOrigin);
    geometry.computeBoundingSphere();
    const position = geometry.getAttribute('position');
    for (let j = 0; j < position.count; j++) {
      if (position.getY(j) > highest[1]) highest = [position.getX(j),position.getY(j),position.getZ(j)];
    }
    if (shell) hull.push(geometry);
    if (/teak|deck[_ ]?wood/i.test(material.name)) {
      teak.push(geometry);
      for (const map of [material.map, material.normalMap, material.roughnessMap]) {
        if (map) map.anisotropy = 8;
      }
    }
    if (material.emissive && /(?:glazing|tinted[_ ]?glass)/i.test(material.name)) glass.add(material);
    const mesh = new T3.Mesh(geometry, material);
    mesh.name = name;
    group.add(mesh);
    triangles += (geometry.index?.count ?? position.count) / 3;
  }

  const sections = new Map();
  const sectionAt = y => {
    if (!sections.has(y)) sections.set(y, hullSection(hull, y));
    return sections.get(y);
  };
  const waterline = sectionAt(0);
  const flare = sectionAt(1.45);
  const hullDeck = deckSampler(hull, isDeckFace);
  const teakDeck = deckSampler(teak, isDeckFace);
  function deckHeight(x, z = 0) {
    const hullY = hullDeck.deckHeight(x, z);
    if (hullY === null) return null;
    const teakY = teakDeck.deckHeight(x, z);
    return teakY !== null && Math.abs(teakY - hullY) < .095 ? Math.max(hullY, teakY) : hullY;
  }
  if (deckHeight(-55, 4.2) === null || deckHeight(50, 1.5) === null) {
    throw new Error('Luminance is missing the working deck at the bow or stern');
  }
  const mount = (name, fallback) => {
    const marker = scene.getObjectByName(name);
    return marker ? marker.getWorldPosition(new T3.Vector3()).applyMatrix4(worldToGame).toArray() : fallback;
  };
  const pairedOutlets = end => {
    const sides = ['Port','Starboard'].map(side => [1,2].map(number =>
      mount(`${side}_${end}_thruster_outlet_${number}`, null)));
    if (sides.some(outlets => outlets.includes(null))) return undefined;
    return sides.sort((a,b) => a[0][2] - b[0][2]);
  };
  const anchors = [-1,1].map(side => {
    const [x,y] = mount(side < 0 ? 'Port_hawse_seat' : 'Starboard_hawse_seat', [52.87,3.16,0]);
    return [x,y,side * (sectionAt(y).halfWidth(x) + .035)];
  });
  const [anchorX, anchorY] = anchors[0];
  const hawseSection = sectionAt(anchorY);
  const foreSlope = (hawseSection.halfWidth(anchorX + .25) - hawseSection.halfWidth(anchorX - .25)) / .5;
  const flareSlope = (sectionAt(anchorY + .18).halfWidth(anchorX) -
    sectionAt(anchorY - .18).halfWidth(anchorX)) / .36;
  const stowedAnchorTilt = Math.atan(flareSlope / Math.hypot(1, foreSlope));
  const outletX = -56, outletY = 1;
  const outletWidth = sectionAt(outletY).halfWidth(outletX);
  const lightX = 16, lightEdge = hullDeck.deckEdge(lightX);
  const lightHeight = deckHeight(lightX, lightEdge - .2) ?? 9;
  return {
    group, waterline, flare, hawseSection, stowedAnchorTilt, glass:[...glass], triangles, setReflectionNight,
    tunnelOutlets:{bow:pairedOutlets('bow'),stern:pairedOutlets('stern')},
    point:(x,y,z) => [x,y,z],
    mastheadLight:mount('Masthead_light_mount', highest),
    anchorPoleMount:mount('Anchor_pole_mount', highest),
    sidelights(side) {
      const [x,y,z] = mount(side < 0 ? 'Port_navigation_light' : 'Starboard_navigation_light',
        [lightX,lightHeight + .12,lightEdge + .04]);
      return [x,y,side * Math.abs(z)];
    },
    sternlight:mount('Stern_navigation_light', [-64,(deckHeight(-64) ?? 2) + .18,0]),
    deckHeight,
    deckEdge:hullDeck.deckEdge,
    hawsePoint:side => anchors[side < 0 ? 0 : 1],
    outletPoint:side => [outletX,outletY,side * (outletWidth + .05)],
  };
}
