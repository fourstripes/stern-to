import assert from 'node:assert/strict';
import test from 'node:test';
import * as T3 from '../vendor/three.module.min.js?v=20261210-performance-pass';
import { createYachtLighting } from '../src/yacht-lighting.js';

function canvasFixture() {
  const gradient = () => ({ addColorStop() {} });
  return {
    getContext: () => ({
      createLinearGradient: gradient, createRadialGradient: gradient,
      fillRect() {}, save() {}, translate() {}, scale() {}, restore() {},
    }),
  };
}

function yachtWith(...materials) {
  const group = new T3.Group();
  group.add(new T3.Mesh(new T3.BoxGeometry(1, 1, 1), materials));
  return group;
}

const finish = (name, roughness = .25) => new T3.MeshStandardMaterial({ name, roughness });

test('the shared yacht environment is built once and tracks the current yacht and daylight', () => {
  let builds = 0;
  const lighting = createYachtLighting({ createCanvas: () => { builds++; return canvasFixture(); } });
  const stockPaint = finish('Yacht hull enamel', .45);
  const glass = finish('Yacht tinted glass', .12);
  const teak = finish('Yacht teak deck', .86);
  const pool = finish('Pool water');
  const sharedScenery = finish('', .1);
  const stock = yachtWith(stockPaint, glass, teak, pool, sharedScenery);
  const importedPaint = finish('hull_paint');
  const imported = yachtWith(importedPaint);

  lighting.attach(stock);
  const env = stockPaint.envMap;
  assert.equal(builds, 1);
  assert.deepEqual([env.image.width, env.image.height], [256, 128]);
  assert.equal(T3.EquirectangularReflectionMapping, 303);
  assert.equal(env.mapping, T3.EquirectangularReflectionMapping);
  assert.equal(env.colorSpace, T3.SRGBColorSpace);
  assert.equal(glass.envMap, env);
  assert.equal(teak.envMap, null);
  assert.equal(pool.envMap, null);
  assert.equal(sharedScenery.envMap, null);

  const beforeDusk = { glow: glass.envMapIntensity, version: glass.version };
  lighting.setNight(1);
  assert.ok(glass.envMapIntensity > 0 && glass.envMapIntensity < beforeDusk.glow * .2);
  assert.equal(glass.version, beforeDusk.version);
  assert.equal(glass.roughness, .12);
  lighting.attach(imported);
  assert.equal(importedPaint.envMap, env);
  assert.ok(importedPaint.envMapIntensity < .1);
  assert.equal(stockPaint.envMap, null);
  assert.equal(glass.envMap, null);
  lighting.attach(stock);
  assert.equal(stockPaint.envMap, env);
  assert.equal(builds, 1);
});

test('detaching restores the material environment and preserves an explicit matte finish', () => {
  const lighting = createYachtLighting({ createCanvas: canvasFixture });
  const paint = finish('Yacht superstructure paint');
  const matte = finish('Yacht hull enamel');
  matte.userData.yachtReflection = 0;
  const priorTexture = new T3.CanvasTexture(canvasFixture());
  paint.envMap = priorTexture;
  paint.envMapIntensity = .37;
  const yacht = yachtWith(paint, matte);
  lighting.attach(yacht);
  assert.notEqual(paint.envMap, priorTexture);
  assert.equal(matte.envMap, null);
  lighting.attach(null);
  assert.equal(paint.envMap, priorTexture);
  assert.equal(paint.envMapIntensity, .37);

  lighting.attach(yacht);
  paint.userData.yachtReflection = 0;
  lighting.attach(yacht);
  assert.equal(paint.envMap, priorTexture);
  assert.equal(paint.envMapIntensity, .37);
});

test('the latest yachts opt into one softer environment and leave the classic finish available', () => {
  let builds = 0;
  const lighting = createYachtLighting({ createCanvas: () => { builds++; return canvasFixture(); } });
  const paint = finish('hull_paint');
  const teak = finish('Weathered natural teak');
  const standard = yachtWith(paint, teak);
  const satin = yachtWith(paint, teak);
  satin.userData.yachtFinish = 'satin';

  lighting.attach(standard);
  const classicEnvironment = paint.envMap;
  const classicStrength = paint.envMapIntensity;
  lighting.attach(satin);
  const satinEnvironment = paint.envMap;
  const satinStrength = paint.envMapIntensity;
  assert.notEqual(satinEnvironment, classicEnvironment);
  assert.ok(satinStrength > classicStrength);
  assert.equal(teak.envMap, null);

  lighting.setNight(1);
  assert.ok(paint.envMapIntensity < satinStrength * .2);
  lighting.setNight(0);
  lighting.attach(standard);
  assert.equal(paint.envMap, classicEnvironment);
  assert.equal(paint.envMapIntensity, classicStrength);
  lighting.attach(satin);
  assert.equal(paint.envMap, satinEnvironment);
  assert.equal(builds, 2);
  lighting.attach(null);
  assert.equal(paint.envMap, null);
});

test('yacht materials still load when a drawing context is unavailable', () => {
  const hull = finish('hull_paint');
  createYachtLighting({ createCanvas: () => ({ getContext: () => null }) }).attach(yachtWith(hull));
  assert.equal(hull.envMap, null);
});
