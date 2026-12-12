import { PIER_66, pier66BridgePoint } from './pier66.js?v=20261212-fort-lauderdale-docks';
import { BASIN_BERTH_CENTRES, EAST_CUT_COURSE } from './harbour-inlets.js?v=20261212-short-harbour';
import { NORTH_REEF_PASS, NORTH_REEF_HALF_WIDTH } from './north-reef.js?v=20261212-short-harbour';
import { ANCHORAGE_BAY_WIDTH, ANCHORAGE_FAIRWAY_WIDTHS, ANCHORAGE_SHORTCUT, MISSION_ANCHORAGE }
  from './mission-anchorage.js?v=20261212-short-harbour';
import { northBasinY, northRiverY, northY, southY } from './harbour-stations.js?v=20261212-short-harbour';

const texel = 4;
const shoreFade = 12;
const clampUnit = value => Math.max(0, Math.min(1, value));
const ease = value => {
  const t = clampUnit(value);
  return t * t * (3 - 2 * t);
};
const bridgeWidth = PIER_66.bridge.clearWidth / 2 - 1.5;
const bridge = station => [...pier66BridgePoint(0, station), bridgeWidth];

// The bridge opening is the narrowest part of the river. These stations are
// paint widths in metres, not additional collision bounds.
const river = [
  ...[[-12, -1170, 49], [0, -1050, 51], [-15, -939, 48]].map(([x,y,width])=>[x,northBasinY(y),width]),
  ...[[-21, -840, 48], [15, -780, 52], [10, -535, 45]].map(([x,y,width])=>[x,northRiverY(y),width]), [-24, -290, 46],
  [-12, -175, 36], [-6, -71, 24], bridge(-45), bridge(0), bridge(45),
  [3, 76, 24], [24, 185, 37], [38, 355, 44], [30, 520, 51],
  [6, 608, 52], [0, southY(800), 45]
];
const yard = [[35, 639, 31], [134, 647, 31], [218, 657, 24], [270, 659, 18], [315, 661, 11]];
const pierNorth = [[-8, -85, 23], [0, -111, 26], [29, -146, 23], [33, -167, 13]];
const basinApproaches = BASIN_BERTH_CENTRES.map(([x, y], i) => [
  [...EAST_CUT_COURSE.at(-3), 26], [x + (i === 0 ? 14 : 7), northBasinY(-1080), 21],
  [x, northBasinY(-1042), 16], [x, y - 48, 12]
]);

function routeSegments(route) {
  let length = 0;
  const segments = [];
  for (let i = 1; i < route.length; i++) {
    const [x, y, width] = route[i - 1];
    const [bx, by, endWidth] = route[i];
    const dx = bx - x, dy = by - y, lengthSq = dx * dx + dy * dy;
    if (!lengthSq) continue;
    const span = Math.sqrt(lengthSq);
    segments.push({ x, y, width, endWidth, dx, dy, lengthSq, span, start: length });
    length += span;
  }
  return { segments, length };
}

function boxOf(points) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y, w = 0] of points) {
    minX = Math.min(minX, x - w);
    minY = Math.min(minY, y - w);
    maxX = Math.max(maxX, x + w);
    maxY = Math.max(maxY, y + w);
  }
  return [minX, minY, maxX, maxY];
}

function plotDepth(grid, points, startFade, endFade) {
  const { minX, minY, width, height, data } = grid;
  const { segments, length } = routeSegments(points);
  for (const { x, y, width: from, endWidth: to, dx, dy, lengthSq, span, start } of segments) {
    const reach = Math.max(from, to);
    const firstX = Math.max(0, Math.floor((x + Math.min(dx, 0) - reach - minX) / texel));
    const lastX = Math.min(width - 1, Math.floor((x + Math.max(dx, 0) + reach - minX) / texel));
    const firstY = Math.max(0, Math.floor((y + Math.min(dy, 0) - reach - minY) / texel));
    const lastY = Math.min(height - 1, Math.floor((y + Math.max(dy, 0) + reach - minY) / texel));
    for (let j = firstY; j <= lastY; j++) {
      const py = minY + (j + .5) * texel - y;
      for (let i = firstX; i <= lastX; i++) {
        const px = minX + (i + .5) * texel - x;
        const t = clampUnit((px * dx + py * dy) / lengthSq);
        const halfWidth = from + (to - from) * t;
        const across = ((px - dx * t) ** 2 + (py - dy * t) ** 2) / (halfWidth * halfWidth);
        if (across >= 1) continue;
        const along = start + t * span;
        const edge = 1 - ease((across - .035) / .965);
        const taper = ease(along / startFade) * ease((length - along) / endFade);
        const index = j * width + i;
        data[index] = Math.max(data[index], Math.round(255 * edge * taper));
      }
    }
  }
}

function dryDistanceSq(x, y, outline) {
  let inside = false, closest = Infinity;
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
    const [ax, ay] = outline[j], [bx, by] = outline[i];
    const dx = bx - ax, dy = by - ay, lengthSq = dx * dx + dy * dy;
    if ((ay > y) !== (by > y) && x < ax + dx * (y - ay) / dy) inside = !inside;
    if (!lengthSq) continue;
    const t = clampUnit(((x - ax) * dx + (y - ay) * dy) / lengthSq);
    closest = Math.min(closest, (x - ax - t * dx) ** 2 + (y - ay - t * dy) ** 2);
  }
  return inside ? 0 : closest;
}

function clipAtShore(grid, outline) {
  const { minX, minY, width, height, data } = grid;
  const [x0, y0, x1, y1] = boxOf(outline);
  const firstX = Math.max(0, Math.floor((x0 - shoreFade - minX) / texel));
  const lastX = Math.min(width - 1, Math.floor((x1 + shoreFade - minX) / texel));
  const firstY = Math.max(0, Math.floor((y0 - shoreFade - minY) / texel));
  const lastY = Math.min(height - 1, Math.floor((y1 + shoreFade - minY) / texel));
  for (let j = firstY; j <= lastY; j++) {
    const y = minY + (j + .5) * texel;
    for (let i = firstX; i <= lastX; i++) {
      const index = j * width + i;
      if (!data[index]) continue;
      const x = minX + (i + .5) * texel;
      const d2 = dryDistanceSq(x, y, outline);
      if (d2 < shoreFade ** 2) {
        const wet = ease((Math.sqrt(d2) - 1.5) / (shoreFade - 1.5));
        data[index] = Math.min(data[index], Math.round(255 * wet));
      }
    }
  }
}

export function rasterHarbourBathymetry({ land, inlets, reefDepth, southPass, southWidth }) {
  const north = [...NORTH_REEF_PASS].reverse().map(([x, y]) => [x, y, NORTH_REEF_HALF_WIDTH + 4]);
  const fairway = [...north, ...river, ...southPass.slice(1).map(([x, y]) => [x, y, southWidth(y)]), [0, southY(1600), 43]];
  // Retain a continuous deeper route on both sides of the south pass's outer coral.
  const outerCoral = [-1, 1].map(side => [
    [0, 1230, 39], [side * 22, 1268, 43], [side * 32, 1330, 35],
    [side * 22, 1390, 38], [0, 1445, 40]
  ].map(([x,y,width])=>[x,southY(y),width]));
  const branches = [yard, pierNorth, ...inlets].map(route => {
    const [mouthX, mouthY, mouthWidth] = route[0];
    const i = fairway.findIndex(([, y]) => y >= mouthY);
    const [ax, ay] = fairway[i - 1], [bx, by] = fairway[i];
    const riverX = ax + (bx - ax) * (mouthY - ay) / (by - ay);
    return Math.abs(riverX - mouthX) > 1 ? [[riverX, mouthY, mouthWidth], ...route] : route;
  });
  const anchoragePass = ANCHORAGE_SHORTCUT.map(([x, y], i) => [x, y, ANCHORAGE_FAIRWAY_WIDTHS[i]]);
  const { x, y } = MISSION_ANCHORAGE;
  const anchorageBasin = [[x - 90, y, 90], [x, y, ANCHORAGE_BAY_WIDTH], [x + 56, y, 97]];
  const paths = [fairway, ...outerCoral, ...branches, ...basinApproaches, anchoragePass, anchorageBasin];
  const [x0, y0, x1, y1] = boxOf(paths.flat());
  const minX = Math.floor(x0 / texel) * texel - 2 * texel;
  const minY = Math.floor(y0 / texel) * texel - 2 * texel;
  const width = Math.ceil((x1 - minX) / texel) + 2;
  const height = Math.ceil((y1 - minY) / texel) + 2;
  const data = new Uint8Array(width * height);
  const grid = { minX, minY, width, height, data };
  plotDepth(grid, fairway, 96, 144);
  for (const path of paths.slice(1)) plotDepth(grid, path, 20, 34);
  for (const polygon of land) clipAtShore(grid, polygon);
  // Taper towards actual shoals rather than drawing colour across a coral head.
  for (let j = 0; j < height; j++) {
    const y = minY + (j + .5) * texel;
    if (y > northY(-1290) && y < southY(820)) continue;
    for (let i = 0; i < width; i++) {
      const index = j * width + i;
      if (!data[index]) continue;
      const x = minX + (i + .5) * texel;
      data[index] = Math.round(data[index] * ease((-reefDepth(x, y) - 1) / 13));
    }
  }
  return grid;
}

export function buildHarbourBathymetry(THREE, layout) {
  const { data, width, height, minX, minY } = rasterHarbourBathymetry(layout);
  const texture = new THREE.DataTexture(data, width, height, THREE.RedFormat, THREE.UnsignedByteType);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return { texture, bounds: new THREE.Vector4(minX, minY, 1 / (width * texel), 1 / (height * texel)) };
}
