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
    sub: 'Follow the two bends and pass each gate at six knots or less. Leave room for the stern to swing.',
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
