import { nearNorthReef, northReefShelfDepth } from './reef-layout.js?v=20261212-enclosed-harbour';

// World y increases southward. These stations run from the town to open water.
export const NORTH_REEF_PASS = [
  [0, -1250], [0, -1370], [13, -1440], [34, -1507],
  [32, -1571], [13, -1631], [0, -1740]
];
export const NORTH_REEF_HALF_WIDTH = 50;
export const NORTH_REEF_AHEAD_Y = -1320;
export const NORTH_REEF_OFFSHORE_Y = NORTH_REEF_PASS.at(-1)[1];

const clampUnit = t => Math.max(0, Math.min(1, t));
const channels = NORTH_REEF_PASS.slice(1).map(([bx, by], index) => {
  const [x, y] = NORTH_REEF_PASS[index], dx = bx - x, dy = by - y;
  return { x, y, dx, dy, inverseLengthSq: 1 / (dx * dx + dy * dy) };
});

// On this entrance the inbound heading is south. Region B red is to starboard.
export const NORTH_REEF_MARKS = [1, 3, 5].flatMap(index => {
  const [x, y] = NORTH_REEF_PASS[index];
  const [beforeX, beforeY] = NORTH_REEF_PASS[index - 1];
  const [afterX, afterY] = NORTH_REEF_PASS[index + 1];
  const dx = afterX - beforeX, dy = afterY - beforeY;
  const scale = 33 / Math.hypot(dx, dy);
  return [[x + dy * scale, y - dx * scale, 'red'], [x - dy * scale, y + dx * scale, 'green']];
});

export function northReefChannelEdge(x, y) {
  let nearestSq = Infinity;
  for (const { x: ax, y: ay, dx, dy, inverseLengthSq } of channels) {
    const px = x - ax, py = y - ay;
    const t = clampUnit((px * dx + py * dy) * inverseLengthSq);
    nearestSq = Math.min(nearestSq, (px - t * dx) ** 2 + (py - t * dy) ** 2);
  }
  const ragged = 4 * Math.sin(x * .051 + y * .029) + 4 * Math.sin(x * .119 - y * .083);
  return Math.sqrt(nearestSq) - NORTH_REEF_HALF_WIDTH - ragged;
}

// Positive signed clearance means solid reef. Negative means open water.
// The broad north shelf is broken by the same fairway in collision and rendering.
export function northReefDepth(x, y) {
  if (!nearNorthReef(x, y)) return -100;
  return Math.min(northReefShelfDepth(x, y), northReefChannelEdge(x, y));
}

const glslNumber = number => Number.isInteger(number) ? number.toFixed(1) : String(number);
// Bake the seven points into a few segment tests, without per-frame uniform updates.
export const NORTH_REEF_GLSL = `
float northPassLegSq(vec2 p,vec2 a,vec2 b){
  vec2 offset=p-a,leg=b-a;
  vec2 nearest=offset-leg*clamp(dot(offset,leg)/dot(leg,leg),0.,1.);
  return dot(nearest,nearest);
}
float northReefChannelEdge(vec2 p){
  float nearestSq=1e10;
  ${NORTH_REEF_PASS.slice(1).map((point,index)=>
    `nearestSq=min(nearestSq,northPassLegSq(p,vec2(${NORTH_REEF_PASS[index].map(glslNumber).join(',')}),vec2(${point.map(glslNumber).join(',')})));`
  ).join('\n  ')}
  float ragged=4.*sin(p.x*.051+p.y*.029)+4.*sin(p.x*.119-p.y*.083);
  return sqrt(nearestSq)-${glslNumber(NORTH_REEF_HALF_WIDTH)}-ragged;
}
float northReefDepth(vec2 p){
  return min(reefShelfDepth(p,true),northReefChannelEdge(p));
}`;
