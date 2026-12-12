import { nearNorthReef, northReefShelfDepth } from './reef-layout.js?v=20261212-short-harbour';
import { ANCHORAGE_BAY_WIDTH, ANCHORAGE_FAIRWAY_WIDTHS, ANCHORAGE_SHORTCUT, MISSION_ANCHORAGE }
  from './mission-anchorage.js?v=20261212-short-harbour';
import { NORTH_SHIFT, northY } from './harbour-stations.js?v=20261212-short-harbour';

// World y increases southward. These stations run from the town to open water.
export const NORTH_REEF_PASS = [
  [0, -1250], [0, -1370], [13, -1440], [34, -1507],
  [32, -1571], [13, -1631], [0, -1740]
].map(([x, y]) => [x, northY(y)]);
export const NORTH_REEF_HALF_WIDTH = 50;
export const NORTH_REEF_AHEAD_Y = northY(-1320);
export const NORTH_REEF_OFFSHORE_Y = NORTH_REEF_PASS.at(-1)[1];

const clampUnit = t => Math.max(0, Math.min(1, t));
const channels = NORTH_REEF_PASS.slice(1).map(([bx, by], index) => {
  const [x, y] = NORTH_REEF_PASS[index], dx = bx - x, dy = by - y;
  return { x, y, dx, dy, inverseLengthSq: 1 / (dx * dx + dy * dy) };
});
const shortcut = ANCHORAGE_SHORTCUT.slice(1).map(([bx, by], index) => {
  const [x, y] = ANCHORAGE_SHORTCUT[index], dx = bx - x, dy = by - y;
  return { x, y, dx, dy, inverseLengthSq: 1 / (dx * dx + dy * dy),
    width: ANCHORAGE_FAIRWAY_WIDTHS[index], growth: ANCHORAGE_FAIRWAY_WIDTHS[index + 1] - ANCHORAGE_FAIRWAY_WIDTHS[index] };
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
  const originalY = y - NORTH_SHIFT;
  const ragged = 4 * Math.sin(x * .051 + originalY * .029) + 4 * Math.sin(x * .119 - originalY * .083);
  let distance = Math.sqrt(nearestSq) - NORTH_REEF_HALF_WIDTH - ragged;
  if (x < -35 || x > MISSION_ANCHORAGE.x + ANCHORAGE_BAY_WIDTH + 8) return distance;
  for (const { x: ax, y: ay, dx, dy, inverseLengthSq, width, growth } of shortcut) {
    const t = clampUnit(((x - ax) * dx + (y - ay) * dy) * inverseLengthSq);
    distance = Math.min(distance, Math.hypot(x - ax - dx * t, y - ay - dy * t) - width - growth * t);
  }
  return Math.min(distance, Math.hypot(x - MISSION_ANCHORAGE.x, y - MISSION_ANCHORAGE.y) - ANCHORAGE_BAY_WIDTH);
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
float anchoragePassLeg(vec2 p,vec2 a,vec2 b,vec2 width){
  vec2 offset=p-a,leg=b-a;
  float t=clamp(dot(offset,leg)/dot(leg,leg),0.,1.);
  return length(offset-t*leg)-mix(width.x,width.y,t);
}
float northReefChannelEdge(vec2 p){
  float nearestSq=1e10;
  ${NORTH_REEF_PASS.slice(1).map((point,index)=>
    `nearestSq=min(nearestSq,northPassLegSq(p,vec2(${NORTH_REEF_PASS[index].map(glslNumber).join(',')}),vec2(${point.map(glslNumber).join(',')})));`
  ).join('\n  ')}
  float originalY=p.y-${glslNumber(NORTH_SHIFT)};
  float ragged=4.*sin(p.x*.051+originalY*.029)+4.*sin(p.x*.119-originalY*.083);
  float distance=sqrt(nearestSq)-${glslNumber(NORTH_REEF_HALF_WIDTH)}-ragged;
  if(p.x< -35.||p.x>${glslNumber(MISSION_ANCHORAGE.x + ANCHORAGE_BAY_WIDTH + 8)})return distance;
  ${ANCHORAGE_SHORTCUT.slice(1).map(([bx, by], i) => {
    const [x, y] = ANCHORAGE_SHORTCUT[i];
    const width = ANCHORAGE_FAIRWAY_WIDTHS.slice(i, i + 2).map(glslNumber).join(',');
    return `distance=min(distance,anchoragePassLeg(p,vec2(${glslNumber(x)},${glslNumber(y)}),vec2(${glslNumber(bx)},${glslNumber(by)}),vec2(${width})));`;
  }).join('\n  ')}
  return min(distance,length(p-vec2(${glslNumber(MISSION_ANCHORAGE.x)},${glslNumber(MISSION_ANCHORAGE.y)}))-${glslNumber(ANCHORAGE_BAY_WIDTH)});
}
float northReefDepth(vec2 p){
  return min(reefShelfDepth(p,true),northReefChannelEdge(p));
}`;
