import * as T3 from '../vendor/three.module.min.js?v=20261210-yacht-lighting';

// Three.js prefilters this equirectangular reflection once per renderer.
const HORIZON = [
  [0, '#758da6'], [.27, '#a3bbc9'], [.43, '#c9d8de'],
  [.50, '#b2c6ca'], [.60, '#698b91'], [.79, '#375864'], [1, '#243e4b'],
];
const CLOUDS = [
  // Azimuth, elevation on the canvas, angular width, height, opacity.
  [.10, .27, .14, .084, .48], [.35, .36, .18, .067, .66],
  [.64, .23, .13, .083, .56], [.88, .35, .18, .062, .55],
];

function harborEnvironment(createCanvas) {
  const canvas = createCanvas();
  if (!canvas) return null;
  const width = canvas.width = 256;
  const height = canvas.height = 128;
  const context = canvas.getContext('2d');
  if (!context) return null;

  const gradient = context.createLinearGradient(0, 0, 0, height);
  for (const [stop, color] of HORIZON) gradient.addColorStop(stop, color);
  context.fillStyle = gradient;
  context.fillRect(0, 0, width, height);

  // Broader light patches keep a curved hull readable as the camera orbits.
  // Wrap each patch over the sky seam when its radius crosses it.
  for (const [u, v, w, h, opacity] of CLOUDS) {
    const copies = u < w ? [u, u + 1] : u + w > 1 ? [u, u - 1] : [u];
    for (const center of copies) {
      context.save();
      context.translate(center * width, v * height);
      context.scale(w * width, h * height);
      const cloud = context.createRadialGradient(0, 0, 0, 0, 0, 1);
      cloud.addColorStop(0, `rgba(250,248,243,${opacity})`);
      cloud.addColorStop(1, 'rgba(250,248,243,0)');
      context.fillStyle = cloud;
      context.fillRect(-1, -1, 2, 2);
      context.restore();
    }
  }

  const texture = new T3.CanvasTexture(canvas);
  texture.name = 'Yacht sky and sea reflection';
  texture.mapping = T3.EquirectangularReflectionMapping;
  texture.colorSpace = T3.SRGBColorSpace;
  texture.minFilter = T3.LinearFilter;
  texture.generateMipmaps = false;
  return texture;
}

function reflectionStrength(material) {
  if (!material?.isMeshStandardMaterial) return 0;
  const authored = material.userData?.yachtReflection;
  if (Number.isFinite(authored)) return Math.min(1, Math.max(0, authored));
  const name = material.name;
  if (!name) return 0; // Unnamed stock finishes may be shared with scenery.
  if (/teak|timber|wood|rubber|antifouling|submerged|nonslip|non-slip|under(side|water)|deck borders|deck markings|landing|canvas|upholstery|pool water|window seals|openings/i.test(name)) return 0;
  if (/windscreen/i.test(name)) return .21;
  if (/glaz|glass|skylight/i.test(name)) return .47;
  if (/hull.paint|hull enamel/i.test(name)) return .49;
  if (/navy painted trim|mast enamel|mast finish/i.test(name)) return .37;
  if (/stainless|exhaust steel|bronze|chrome/i.test(name)) return .42;
  if (/ivory topsides|painted aluminium|superstructure.paint/i.test(name)) return .29;
  if (material.map || material.transparent || material.roughness > .48) return 0;
  // A named custom finish can still get a restrained fill if authored to polish.
  return material.clearcoat >= .28 || material.metalness >= .35 ? .25 : 0;
}

export function createYachtLighting({ createCanvas = () => globalThis.document?.createElement('canvas') } = {}) {
  let environment;
  let night = 0;
  const active = new Map();
  // At dusk the same broad sky response fades without uploading a new texture.
  const gain = () => 1 - .88 * night;

  function attach(yacht) {
    const finishes = new Map();
    yacht?.traverse(mesh => {
      if (!mesh.isMesh) return;
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const material of materials) {
        if (finishes.has(material)) continue;
        const strength = reflectionStrength(material);
        if (strength) finishes.set(material, strength);
      }
    });
    if (finishes.size && environment === undefined) environment = harborEnvironment(createCanvas);
    if (!environment) return;

    for (const [material, settings] of active) {
      if (finishes.has(material)) continue;
      material.envMap = settings.previousMap;
      material.envMapIntensity = settings.previousIntensity;
      material.needsUpdate = true;
      active.delete(material);
    }
    for (const [material, strength] of finishes) {
      if (active.has(material)) continue;
      active.set(material, {
        strength, previousMap:material.envMap, previousIntensity:material.envMapIntensity,
      });
      material.envMap = environment;
      material.envMapIntensity = strength * gain();
      material.needsUpdate = true;
    }
  }

  function setNight(value) {
    if (!Number.isFinite(value)) return;
    const next = Math.min(1, Math.max(0, value));
    if (next === night) return;
    night = next;
    const daylight = gain();
    for (const [material, { strength }] of active) material.envMapIntensity = strength * daylight;
  }

  return { attach, setNight };
}
