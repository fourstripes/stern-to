// The two bends share fixed coordinates with the permanent harbour banks.
// Easing the turns leaves room for the stern to swing as the bow changes course.
export const HARBOUR_CANAL_BANKS = [
  [-156, -866, 44], [-156, -1000, 44], [-156, -1090, 86],
  [-300, -1234, 86], [-300, -1324, 44], [-300, -1535, 44]
];

const START = [-156, -797, -90];
const RADIUS = 150;
const TURN_ANGLE = Math.PI / 4;
const SETBACK = RADIUS * Math.tan(TURN_ANGLE / 2);
const DIAGONAL = SETBACK * Math.sin(TURN_ANGLE);
const [, , [firstX, firstY], [secondX, secondY]] = HARBOUR_CANAL_BANKS;
const turns = [
  [firstX - RADIUS, firstY + SETBACK, firstY - DIAGONAL, firstY + SETBACK, 1],
  [secondX + RADIUS, secondY - SETBACK, secondY - SETBACK, secondY + DIAGONAL, -1]
];
// The middle two straight legs exercise a small yacht without moving the buoys.
// Each gate gives its southing and the largest and smallest centreline allowances.
const gates = [
  [-899, 22, 11], [-1003, 20, 8], [-1162, 22, 10],
  [-1340, 20, 9], [-1424, 20, 8], [-1586, 22, 11]
];
const [canalX, canalEndY, canalHalfWidth] = HARBOUR_CANAL_BANKS.at(-1);
const basinQuayY = -1560;
const basinTurningY = -1830;
const fingerHalfWidth = 3;
const basinFingers = [[-246, -1730], [-204, -1730], [-175, -1660]];
const basinBerths = [
  { name: 'Large basin berth', west: basinFingers[0], east: basinFingers[1] },
  { name: 'Compact basin berth', west: basinFingers[1], east: basinFingers[2] }
];
const berthX = ({ west, east }) => (west[0] + east[0]) / 2;

export const CANAL_BASIN_NAVIGATION = [
  [canalX, basinTurningY],
  ...basinBerths.map(berth => [berthX(berth), basinTurningY])
];
export const CANAL_BASIN_BERTH_CENTRES = basinBerths.map(berth => [
  berthX(berth), (basinQuayY + Math.max(berth.west[1], berth.east[1])) / 2
]);

export function buildCanalBasin(o) {
  // The quay continues the canal's east bank. Both slips open to the turning water.
  o.land(canalX + canalHalfWidth, basinQuayY, 35, canalEndY);
  for (const [x, endY] of basinFingers) {
    o.pier(x - fingerHalfWidth, endY, x + fingerHalfWidth, basinQuayY);
  }
}

export function canalBasinLayout(length, beam) {
  const berth = basinBerths[length <= 74 ? 1 : 0];
  const x = berthX(berth), y = basinQuayY - length / 2 - 3.2;
  const approach = [[canalX, basinTurningY], [x, basinTurningY]];
  return {
    slip: { name: berth.name, x, y, h: -Math.PI / 2, len: length + 6, wid: beam + 5.5 },
    basinHalfWidth: (berth.east[0] - berth.west[0]) / 2 - fingerHalfWidth,
    approach,
    basinDistance: gates.at(-1)[0] - basinTurningY + x - canalX + y - basinTurningY
  };
}

const stagger = [[-1003, 11], [-1424, -11]];
const staggerReach = 58;
const MIN_LENGTH = 50, MAX_LENGTH = 138.8;
const clampUnit = value => Math.max(0, Math.min(1, value));
const smallYachtFactor = length => clampUnit((MAX_LENGTH - length) / (MAX_LENGTH - MIN_LENGTH));

export function harbourCanalSection(y) {
  const aft = HARBOUR_CANAL_BANKS.findIndex(([, station], i) => i > 0 && y >= station);
  const index = aft < 0 ? HARBOUR_CANAL_BANKS.length - 1 : aft;
  const [x0, y0, width0] = HARBOUR_CANAL_BANKS[index - 1];
  const [x1, y1, width1] = HARBOUR_CANAL_BANKS[index];
  const portion = clampUnit((y - y0) / (y1 - y0));
  return {
    x: x0 + (x1 - x0) * portion,
    halfWidth: width0 + (width1 - width0) * portion,
    heading: Math.atan2(y1 - y0, x1 - x0)
  };
}

function centreCourse(y) {
  for (const [cx, cy, low, high, side] of turns) {
    if (y < low || y > high) continue;
    const dy = y - cy;
    const dx = Math.sqrt(RADIUS ** 2 - dy ** 2);
    return { x: cx + side * dx, heading: Math.atan2(-dx, side * dy) };
  }
  return harbourCanalSection(y);
}

export function harbourCanalCourse(y, length = MAX_LENGTH) {
  const centre = centreCourse(y);
  const factor = smallYachtFactor(length);
  for (const [station, offset] of stagger) {
    const phase = (y - station) * Math.PI / staggerReach;
    if (Math.abs(phase) >= Math.PI || !factor) continue;
    const amplitude = factor * offset / 2;
    const slope = Math.cos(centre.heading) / Math.sin(centre.heading)
      - amplitude * Math.sin(phase) * Math.PI / staggerReach;
    return {
      x: centre.x + amplitude * (1 + Math.cos(phase)),
      heading: Math.atan2(-1, -slope)
    };
  }
  return centre;
}

function courseDistance(length) {
  let distance = 0;
  let previousX = START[0];
  const finish = gates.at(-1)[0];
  const interval = .5;
  for (let y = START[1]; y > finish;) {
    const nextY = Math.max(finish, y - interval);
    const { x } = harbourCanalCourse(nextY, length);
    distance += Math.hypot(x - previousX, y - nextY);
    previousX = x;
    y = nextY;
  }
  return distance;
}

export function harbourCanalRun(length = MAX_LENGTH) {
  const factor = smallYachtFactor(length);
  return {
    name: 'Canal run',
    sub: 'Follow the canal gates at six knots or less, then turn in the inner basin and berth stern-to.',
    start: START,
    gates: gates.map(([y, wide, narrow]) => {
      const { x, heading } = harbourCanalCourse(y, length);
      return [x, y, wide + factor * (narrow - wide), heading];
    }),
    distance: courseDistance(length),
    speedLimit: 6
  };
}

export const HARBOUR_CANAL = harbourCanalRun();
