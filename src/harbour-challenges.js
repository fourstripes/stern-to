import { SHIPS } from './levels.js?v=20261212-island-anchorage';
import { BASIN_BERTH_CENTRES, BASIN_MOORING_CENTRES, EAST_CUT_COURSE, INNER_BASIN_START, basinBerth, townBerth } from './harbour-inlets.js?v=20261212-short-harbour';
import { ANCHORAGE_SHORTCUT, MISSION_ANCHORAGE } from './mission-anchorage.js?v=20261212-short-harbour';
import { northY } from './harbour-stations.js?v=20261212-short-harbour';

const DEG = Math.PI / 180;
const west = Math.PI;

// The alongside fuel stops share a continuous face on the main waterway,
// like Lauderdale Marina's fuel dock. The approach stays open at both ends.
const fuelWallX = y => -166 - 29 * (y - 430) / 350;
const fuelFaceX = y => fuelWallX(y) + 4;
const fuelHeading = Math.atan2(350, -29);
export const FUEL_QUAY_BERTHS = [[447, 64], [556, 104], [705, 156]].map(([y, length]) => ({
  dock: [fuelFaceX(y), y], heading: fuelHeading / DEG, length, side: 1
}));
// The two middle yachts separate the slots. The ends follow the adjacent
// shore sections, so every fuel berth has a yacht ahead and a yacht astern.
const fuelNeighbours = [
  [-166 + 30 * 33 / 186, 400, Math.atan2(186, -33), 26, 6.3],
  [fuelFaceX(491), 491, fuelHeading, 21, 5.3],
  [fuelFaceX(618), 618, fuelHeading, 17, 4.8],
  [-195 - 20 * 29 / 42, 800, Math.atan2(42, -29), 28, 6.6]
];

// All four marked positions use the working basin of the existing shipyard.
// The 102 m position stays on the original repair quay. The two faces of
// the long centre finger serve the fleet's widest and intermediate yachts.
const yardFaces = [
  { name: 'Shipyard · Slip 1', edge: [402, 682], length: 70, side: 1 },
  { name: 'Shipyard · Slip 2', edge: [389, 640], length: 104, side: 1 },
  { name: 'Shipyard · Slip 3', edge: [348, 580], length: 120, side: 1 },
  { name: 'Shipyard · Slip 4', edge: [354, 633], length: 160, side: -1 }
];
// The yard gantry runs on the dry apron by the sheds. The crew works on the
// assigned dock and the water between the fingers stays free overhead.
const yardGantry = { gantryX: 470, rails: [694, 720] };

const medWall = 204;
const medStations = [438, 530, 490];
// Quarter leads on the three standard hulls use a wider pair than the transom leads.
const standardMedPosts = [['super',0], ['ls',1], ['standard102',1]].map(([id,station])=>
  [medStations[station],4.36*SHIPS[id].B/9.4]);
export const MED_MOOR_POSTS = [[438, 3.15], [530, 4], [530, 5.23], [490, 5.20], ...standardMedPosts]
  .flatMap(([y, offset]) => [y - offset, y + offset].map(station => ({ x: medWall + 1.1, y: station })));

const [[eastX, eastY], [nextX, nextY]] = EAST_CUT_COURSE;
const eastStart = [eastX, eastY, Math.atan2(nextY - eastY, nextX - eastX) / DEG];

export const CHALLENGE_BERTH_CENTRES = [
  ...FUEL_QUAY_BERTHS.map(({ dock }) => dock),
  ...yardFaces.map(({ edge }) => edge),
  ...medStations.map(y => [medWall, y]),
  ...BASIN_BERTH_CENTRES,
  ...BASIN_MOORING_CENTRES,
  ...Object.values(SHIPS).map(({ L, B }) => {
    const { x, y } = townBerth(L, B).slip;
    return [x, y];
  })
];

export const CHALLENGE_NAVIGATION = [
  ...FUEL_QUAY_BERTHS.map(({ dock }) => [-65, dock[1]]),
  ...medStations.map(y => [-55, y]),
  [20, 467], [46, 544], [83, 620], [130, 656],
  [223, 604], [223, 621], [238, 651], [253, 690], [285, 690],
  [0, northY(-1745)], [75, northY(-1780)], [135, northY(-1770)], ...ANCHORAGE_SHORTCUT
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
    const { name, edge, length, side } = yardFaces[tier];
    const slip = alongside(name, edge, west, length, B, side);
    return { slip, start: [65, slip.y, 0], yardExit: { x: 220, y: slip.y, heading: west, halfWidth: 19 },
      service:{x:edge[0],y:edge[1]-2*side,...yardGantry} };
  }
  if (role === 'inner') {
    const [x, y, heading] = INNER_BASIN_START;
    return { ...basinBerth(L, B), start: [x, y, heading / DEG] };
  }
  if (role === 'owner') return { ...basinBerth(L, B), start: eastStart };
  if (role === 'anchor') {
    const { x, y, radius } = MISSION_ANCHORAGE;
    const slip = { name: 'Anchorage', x, y, h: 0, len: radius * 2, wid: radius * 2, circle: true, either: true };
    return { slip, start: [...ANCHORAGE_SHORTCUT[0], -90] };
  }
  throw new RangeError('Unknown harbour challenge: ' + role);
}

export function buildChallengeBerths(o) {
  const first = 420, last = 780;
  o.dock([[fuelWallX(first)-1, first], [fuelFaceX(first), first],
    [fuelFaceX(last), last], [fuelWallX(last)-1, last]], { floating:true });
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

  o.isle(235, northY(-1763), 32);
  o.buoy(230, northY(-1810), 'north');
}
