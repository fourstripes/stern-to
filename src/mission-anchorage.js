import { roundedShore } from './harbour-shoreline.js?v=20261212-enclosed-harbour';
import { northY } from './harbour-stations.js?v=20261212-short-harbour';

// The bay opens towards the west. An easterly blows straight out of it.
export const MISSION_ANCHORAGE = { x: 370, y: northY(-1562), radius: 100, windFrom: 90 };
const { x, y } = MISSION_ANCHORAGE;
export const ANCHORAGE_SHORTCUT = [
  ...[[0, -1325], [23, -1390], [83, -1465], [160, -1519], [251, -1553]].map(([east, station]) => [east, northY(station)]), [x, y]
];
export const ANCHORAGE_FAIRWAY_WIDTHS = [28, 31, 44, 53, 71, 82];
export const ANCHORAGE_BAY_WIDTH = 140;

// A recognisable Australian coastline with a broad western inlet. The same
// shoreline is used for collision and the bathymetry raster.
export const ANCHORAGE_ISLAND_OUTLINE = roundedShore([
  [239, -1410], [282, -1410], [316, -1378], [409, -1405], [472, -1444],
  [530, -1429], [588, -1485], [651, -1538], [719, -1583], [758, -1636],
  [735, -1700], [694, -1763], [633, -1830], [589, -1862], [568, -1800],
  [551, -1738], [508, -1756], [468, -1815], [413, -1838], [365, -1798],
  [321, -1806], [280, -1770], [249, -1720], [298, -1701], [397, -1704],
  [460, -1691], [507, -1640], [517, -1560], [501, -1500], [453, -1461],
  [364, -1436], [286, -1431]
].map(([east, station]) => [east, northY(station)]), [21, 12, 18, 0, 16, 12, 12, 16, 17, 20, 0, 0, 0, 16, 0, 0, 0, 0, 14, 0, 0, 0,
  16, 0, 0, 0, 0, 22, 0, 0, 0, 0]);

// Split the inlet's concave perimeter into convex strips for the hull's SAT.
function landStrips(outline) {
  const levels = [...new Set(outline.map(point => point[1]))].sort((a, b) => a - b);
  const edges = outline.flatMap(([ax, ay], i) => {
    const [bx, by] = outline[(i + 1) % outline.length];
    if (by === ay) return [];
    return [{ start: Math.min(ay, by), end: Math.max(ay, by), xAt: y => ax + (bx - ax) * (y - ay) / (by - ay) }];
  });
  const strips = [];
  let previous = [];
  levels.slice(1).forEach((end, i) => {
    const start = levels[i], mid = (start + end) / 2, current = [];
    const active = edges.filter(edge => edge.start < mid && edge.end > mid)
      .sort((a, b) => a.xAt(mid) - b.xAt(mid));
    for (let k = 0; k < active.length; k += 2) {
      const left = active[k], right = active[k + 1];
      const existing = previous.find(strip => strip.left === left && strip.right === right);
      if (existing) {
        existing.points[2] = [right.xAt(end), end];
        existing.points[3] = [left.xAt(end), end];
        current.push(existing);
      } else {
        const points = [[left.xAt(start), start], [right.xAt(start), start], [right.xAt(end), end], [left.xAt(end), end]];
        const strip = { points, left, right };
        strips.push(strip);
        current.push(strip);
      }
    }
    previous = current;
  });
  return strips.map(({ points }) => points.filter(([x, y], index) => {
    const [px, py] = points[(index + 3) % 4];
    return Math.hypot(px - x, py - y) > 1e-6;
  }));
}

export const ANCHORAGE_ISLAND_LAND = landStrips(ANCHORAGE_ISLAND_OUTLINE);

export function anchorageShelter(px, py) {
  const blend = Math.max(0, Math.min(1, (170 - Math.hypot(px - x, py - y)) / 55));
  return blend * blend * (3 - 2 * blend);
}
