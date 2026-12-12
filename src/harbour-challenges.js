import { SHIPS } from './levels.js?v=20261211-17';

const DEG = Math.PI / 180;
const west = Math.PI, north = -Math.PI / 2;

// Three fuel berths share the same sloping waterfront. The bow may face either way.
const fuelWallX = y => -166 - 29 * (y - 430) / 350;
const fuelHeading = Math.atan2(350, -29);
export const FUEL_QUAY_BERTHS = [[447, 64], [556, 104], [705, 156]].map(([y, length]) => ({
  dock: [fuelWallX(y), y], heading: fuelHeading / DEG, length, side: 1
}));
// The two middle yachts separate the slots. The ends follow the adjacent
// shore sections, so every fuel berth has a yacht ahead and a yacht astern.
const fuelNeighbours = [
  [-166 + 30 * 33 / 186, 400, Math.atan2(186, -33), 26, 6.3],
  [fuelWallX(491), 491, fuelHeading, 21, 5.3],
  [fuelWallX(618), 618, fuelHeading, 17, 4.8],
  [-195 - 20 * 29 / 42, 800, Math.atan2(42, -29), 28, 6.6]
];

// All four marked positions use the working basin of the existing shipyard.
// The 102 m position stays on the original repair quay. The two faces of
// the long centre finger serve the fleet's widest and intermediate yachts.
const yardFaces = [
  { name: 'Shipyard · Slip 1', edge: [402, 682], length: 70, side: 1, rails:[638,684] },
  { name: 'Shipyard · Slip 2', edge: [389, 640], length: 104, side: 1, rails:[638,678] },
  { name: 'Shipyard · Slip 3', edge: [348, 580], length: 120, side: 1, rails:[578,635] },
  { name: 'Shipyard · Slip 4', edge: [354, 633], length: 160, side: -1, rails:[578,635] }
];

const medWall = 204;
const medStations = [438, 530, 490];
// Dedicated stern posts for the fleet's fairlead widths. The whole row is
// always present, including the intermediate pair shared by 74 m, Gow and Ziggy.
export const MED_MOOR_POSTS = [[438, 3.15], [530, 4], [530, 5.23], [490, 5.20]]
  .flatMap(([y, offset]) => [y - offset, y + offset].map(station => ({ x: medWall + 1.1, y: station })));

// Back into the owner marina north of Seabreeze. Longer fingers reach further
// into the turning basin so the bow and stern can each take a line.
const ownerWall = -2180;
const ownerFingers = [[258, 74], [281, 104], [312, 128], [347, 166], [389, 166]];
const ownerX = ownerFingers.slice(1).map(([x], index) => (x + ownerFingers[index][0]) / 2);
const ownerLength = [64, 100, 118, 156];
const ownerNames = ['Inner basin · A1', 'Inner basin · A2', 'Inner basin · A3', 'Inner basin · A4'];
// Larger yachts anchor farther off the same island so the full hull can swing.
const anchoragePositions = [[130, 1900, 28], [72, 1913, 34], [42, 1944, 41], [-38, 1918, 50]];

export const CHALLENGE_BERTH_CENTRES = [
  ...FUEL_QUAY_BERTHS.map(({ dock }) => dock),
  ...yardFaces.map(({ edge }) => edge),
  ...medStations.map(y => [medWall, y]),
  ...ownerX.map((x, index) => [x, ownerWall - ownerLength[index] / 2])
];

export const CHALLENGE_NAVIGATION = [
  ...FUEL_QUAY_BERTHS.map(({ dock }) => [-65, dock[1]]),
  ...medStations.map(y => [-55, y]),
  [20, 467], [46, 544], [83, 620], [130, 656],
  [223, 604], [223, 621], [238, 651], [253, 690], [285, 690],
  [160, -2154], [169, -2260], [184, -2369], [235, -2386],
  ...ownerX.map(x => [x, -2386]),
  [36, 1654], [92, 1760], [140, 1798]
];

function alongside(name, [x, y], h, len, beam, side = 1) {
  const gap = beam / 2 + 1.25;
  return { name, x: x + Math.sin(h) * gap * side, y: y - Math.cos(h) * gap * side,
    h, len, wid: beam + 5.5, either: true };
}

export function challengeLayout(role, shipId) {
  const { L, B } = SHIPS[shipId] ?? SHIPS.super;
  const tier = L <= 60 ? 0 : L <= 92 ? 1 : L <= 115 ? 2 : 3;
  if (role === 'fuel') {
    const { dock, length } = FUEL_QUAY_BERTHS[Math.min(tier, 2)];
    const [x, y] = dock;
    const slip = alongside('Fuel quay', dock, fuelHeading, length, B);
    return { slip, start: [-32, y - 103, 93], service:{x:x-6,y} };
  }
  if (role === 'med') {
    const y = medStations[tier === 3 ? 2 : tier === 0 ? 0 : 1];
    const slip = { name: 'The row', x: medWall - L / 2 - 2.7, y, h: west, len: L + 9, wid: B + 4.5 };
    return { slip, start: [64, y + L + 59, -90] };
  }
  if (role === 'yard') {
    const { name, edge, length, side, rails } = yardFaces[tier];
    const slip = alongside(name, edge, west, length, B, side);
    return { slip, start: [65, slip.y, 0], yardExit: { x: 220, y: slip.y, heading: west, halfWidth: 19 },
      service:{x:edge[0],y:edge[1]-2*side,rails} };
  }
  if (role === 'inner' || role === 'owner') {
    const slip = { name: ownerNames[tier], x: ownerX[tier], y: ownerWall - L / 2 - 2.7,
      h: north, len: ownerLength[tier], wid: B + 5.5 };
    return { slip, start: [140, -2300, 0], service:{x:slip.x,y:ownerWall+2} };
  }
  if (role === 'anchor') {
    const [x, y, radius] = anchoragePositions[tier];
    const slip = { name: 'Anchorage', x, y, h: 0, len: radius * 2, wid: radius * 2, circle: true, either: true };
    return { slip, start: [40, 1740, 90] };
  }
  throw new RangeError('Unknown harbour challenge: ' + role);
}

export function buildChallengeBerths(o) {
  for (const [x, y, heading, length, beam] of fuelNeighbours) {
    const gap = beam / 2 + 1.25;
    o.boat(x + Math.sin(heading) * gap, y - Math.cos(heading) * gap, heading / DEG, length, beam);
  }

  o.land(204, 414, 489, 431);
  o.land(204, 525, 489, 549);
  o.boat(179, 422, 180, 39, 8.4);
  o.boat(179, 546, 180, 39, 8.8);

  o.pier(274, 633, 454, 640);
  o.pier(349, 676, 454, 682);

  for (const [x, length] of ownerFingers) {
    o.pier(x - 3, ownerWall - length, x + 3, ownerWall);
  }
}
