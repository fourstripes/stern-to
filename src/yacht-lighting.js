import * as T3 from '../vendor/three.module.min.js?v=20261210-lagoon-marks';

// Three.js prefilters this equirectangular reflection once per renderer.
const HORIZON = [
  [0, '#758da6'], [.27, '#a3bbc9'], [.43, '#c9d8de'], [.48, '#d1ddde'],
  [.52, '#aebfc1'], [.60, '#698b91'], [.79, '#375864'], [1, '#243e4b'],
];
const CLOUDS = [
  // Azimuth, elevation on the canvas, angular width, height, opacity.
  [.10, .27, .14, .084, .48], [.35, .36, .18, .067, .66],
  [.64, .23, .13, .083, .56], [.88, .35, .18, .062, .55],
];

// A broad, pale horizon reflects along the shell and catches the glazing.
// The satin map keeps more fill below the horizon for darker topsides.
const SATIN_HORIZON = [
  [0, '#909dac'], [.24, '#a9b9c9'], [.40, '#c1cbcc'], [.48, '#d6dcd8'],
  [.55, '#afc0c2'], [.69, '#8b9ea5'], [.85, '#667d86'], [1, '#465e69'],
];
const SATIN_CLOUDS = [
  [.10, .32, .22, .12, .56], [.48, .36, .24, .14, .68], [.81, .28, .20, .13, .55],
];

function harborEnvironment(createCanvas, horizon, clouds) {
  const canvas = createCanvas();
  if (!canvas) return null;
  const width = canvas.width = 256;
  const height = canvas.height = 128;
  const context = canvas.getContext('2d');
  if (!context) return null;

  const gradient = context.createLinearGradient(0, 0, 0, height);
  for (const [stop, color] of horizon) gradient.addColorStop(stop, color);
  context.fillStyle = gradient;
  context.fillRect(0, 0, width, height);

  // Broader light patches keep a curved hull readable as the camera orbits.
  // Wrap each patch over the sky seam when its radius crosses it.
  for (const [u, v, w, h, opacity] of clouds) {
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

function reflectionStrength(material, satin) {
  if (!material?.isMeshStandardMaterial) return 0;
  const authored = material.userData?.yachtReflection;
  if (Number.isFinite(authored)) return Math.min(1, Math.max(0, authored));
  const name = material.name;
  if (!name) return 0; // Unnamed stock finishes may be shared with scenery.
  if (/teak|timber|wood|rubber|antifouling|submerged|nonslip|non-slip|under(side|water)|deck borders|deck markings|landing|canvas|upholstery|pool water|window seals|openings/i.test(name)) return 0;
  if (/windscreen/i.test(name)) return .21;
  if (/glaz|glass|skylight/i.test(name)) return .47;
  if (/hull.paint|hull enamel/i.test(name)) return satin ? .63 : .49;
  if (/navy painted trim|mast enamel|mast finish/i.test(name)) return satin ? .43 : .37;
  if (/stainless|exhaust steel|bronze|chrome/i.test(name)) return .42;
  if (/ivory topsides|painted aluminium|superstructure.paint/i.test(name)) return satin ? .26 : .29;
  if (material.map || material.transparent || material.roughness > .48) return 0;
  // A named custom finish can still get a restrained fill if authored to polish.
  return material.clearcoat >= .28 || material.metalness >= .35 ? .25 : 0;
}

export function createYachtLighting({ createCanvas = () => globalThis.document?.createElement('canvas') } = {}) {
  let classicEnvironment, satinEnvironment;
  let night = 0;
  const active = new Map();
  // At dusk the same broad sky response fades without uploading a new texture.
  const gain = () => 1 - .88 * night;

  function attach(yacht) {
    const satin = yacht?.userData.yachtFinish === 'satin';
    const finishes = new Map();
    let reflective = false;
    yacht?.traverse(mesh => {
      if (!mesh.isMesh) return;
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const material of materials) {
        if (finishes.has(material)) continue;
        const strength = reflectionStrength(material, satin);
        // Shared matte materials need just one classification too.
        finishes.set(material, strength);
        reflective ||= strength > 0;
      }
    });
    if (reflective) {
      if (satin && satinEnvironment === undefined) satinEnvironment = harborEnvironment(createCanvas, SATIN_HORIZON, SATIN_CLOUDS);
      if (!satin && classicEnvironment === undefined) classicEnvironment = harborEnvironment(createCanvas, HORIZON, CLOUDS);
    }
    const environment = satin ? satinEnvironment : classicEnvironment;

    for (const [material, settings] of active) {
      if (environment && finishes.get(material) > 0) continue;
      if (material.envMap !== settings.previousMap) {
        material.envMap = settings.previousMap;
        material.needsUpdate = true;
      }
      material.envMapIntensity = settings.previousIntensity;
      active.delete(material);
    }
    if (!environment) return;
    const daylight = gain();
    for (const [material, strength] of finishes) {
      if (!strength) continue;
      const settings = active.get(material) ?? {previousMap:material.envMap, previousIntensity:material.envMapIntensity};
      settings.strength = strength;
      active.set(material, settings);
      if (material.envMap !== environment) {
        material.envMap = environment;
        material.needsUpdate = true;
      }
      material.envMapIntensity = strength * daylight;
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
