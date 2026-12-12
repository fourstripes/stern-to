// North waterway coordinates are metres east and south of the bridge.
export const NORTH_SHORE_Y = -1350;
const CITY_SHORE_Y = -780;
const WEST_BANK_X = -120;
const EAST_BANK_X = 112;
const WEST_EDGE = -620;
const EAST_EDGE = 680;
const WEST_CUT_Y = -1050;
const WEST_CUT_HALF_WIDTH = 55;
const EAST_CUT_HALF_WIDTH = 74;

const eastStations = [
  [20, -1050], [112, -1050], [230, -1066], [320, -1091],
  [415, -1116], [485, -1122], [548, -1109], [610, -1082],
  [680, -1044], [755, -1025]
];

function stationSlope(index) {
  const [ax, ay] = eastStations[Math.max(0, index - 1)];
  const [bx, by] = eastStations[Math.min(eastStations.length - 1, index + 1)];
  return (by - ay) / (bx - ax);
}

// Keep a continuous heading between the plotted stations for both bank and
// route geometry, including the flare back into open water at the east exit.
export function eastCutY(x) {
  const next = eastStations.findIndex(([station]) => station > x);
  if (next < 0) return eastStations.at(-1)[1];
  if (next === 0) return eastStations[0][1];
  const [ax, ay] = eastStations[next - 1], [bx, by] = eastStations[next];
  const t = (x - ax) / (bx - ax);
  const t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * ay
    + (t3 - 2 * t2 + t) * (bx - ax) * stationSlope(next - 1)
    + (-2 * t3 + 3 * t2) * by
    + (t3 - t2) * (bx - ax) * stationSlope(next);
}

export const WEST_CUT_COURSE = Array.from({ length: 35 }, (_, i) => [-35 - i * 20, WEST_CUT_Y]);
export const EAST_CUT_COURSE = Array.from({ length: 50 }, (_, i) => {
  const x = 20 + i * 15;
  return [x, eastCutY(x)];
});

export const BASIN_TURN_X = 340;
export const BASIN_TURN = [BASIN_TURN_X, eastCutY(BASIN_TURN_X)];
const quayY = -797;
const fingerHalfWidth = 3;
const fingers = [[353, -969], [397, -969], [427, -903]];
const pens = [
  { name: 'Large basin berth', west: fingers[0], east: fingers[1], turnY: -1058 },
  { name: 'Compact basin berth', west: fingers[1], east: fingers[2], turnY: -1032 }
];
const penX = ({ west, east }) => (west[0] + east[0]) / 2;
const penApproach = pen => {
  const x = penX(pen);
  return [[x, eastCutY(x)], [x, pen.turnY]];
};

export const BASIN_BERTH_CENTRES = pens.map(pen => [
  penX(pen), (quayY + Math.max(pen.west[1], pen.east[1])) / 2
]);

export function basinBerth(length, beam) {
  const pen = pens[length <= 74 ? 1 : 0];
  const x = penX(pen), y = quayY - length / 2 - 3.2;
  return {
    slip: { name: pen.name, x, y, h: -Math.PI / 2, len: length + 6, wid: beam + 5.5 },
    basinHalfWidth: (pen.east[0] - pen.west[0]) / 2 - fingerHalfWidth,
    approach: penApproach(pen),
    departure: [[x, pen.turnY], [225, eastCutY(225)]],
    service: { x, y: quayY + 2 }
  };
}

export const INLET_NAVIGATION = [
  [-21, -840], [-15, -939], [0, -1050], [-12, -1170], [0, -1305],
  ...WEST_CUT_COURSE.filter((_, i) => i % 5 === 0), WEST_CUT_COURSE.at(-1),
  ...EAST_CUT_COURSE.filter((_, i) => i % 5 === 0), EAST_CUT_COURSE.at(-1),
  ...pens.flatMap(pen => [...penApproach(pen), [penX(pen), pen.west[1] - 20]])
];

export const NORTH_QUAY = { dock: [EAST_BANK_X, -892], heading: -90, length: 164, side: 1 };
export const SEABREEZE_QUAY = { dock: [EAST_BANK_X, -1238], heading: -90, length: 188, side: 1 };
export const TOWN_LANDING = { dock: [-491, WEST_CUT_Y - WEST_CUT_HALF_WIDTH], heading: 0, length: 88, side: -1 };

const eastFace = (x, side) => eastCutY(x) + side * EAST_CUT_HALF_WIDTH;

function eastBank(o, start, end, side) {
  const count = Math.ceil((end - start) / 35);
  const coast = side < 0 ? NORTH_SHORE_Y : CITY_SHORE_Y;
  for (let i = 0; i < count; i++) {
    const a = start + (end - start) * i / count;
    const b = start + (end - start) * (i + 1) / count;
    o.bank([[a, eastFace(a, side)], [b, eastFace(b, side)], [b, coast], [a, coast]]);
  }
}

function addMarina(o) {
  // The inlet is an opening in the curved cut's south bank. The short
  // breakwaters and back quay enclose the turning water and the two pens.
  const westLips = [276, 293], eastLips = [549, 570];
  for (const [a, b] of [westLips, eastLips]) {
    o.bank([[a, eastFace(a, 1)], [b, eastFace(b, 1)], [b, quayY], [a, quayY]]);
  }
  o.land(westLips[0], quayY, eastLips[1], CITY_SHORE_Y);
  for (const [x, endY] of fingers) {
    o.pier(x - fingerHalfWidth, endY, x + fingerHalfWidth, quayY);
  }
  o.boat(343, -914, -90, 44, 8);
  o.boat(436, -858, 90, 36, 7);
  o.boat(302, -958, 90, 43, 8.2);
  o.boat(540, -945, -90, 45, 8.5);
}

export function buildHarbourInlets(o) {
  o.land(WEST_EDGE, NORTH_SHORE_Y, WEST_BANK_X, WEST_CUT_Y - WEST_CUT_HALF_WIDTH);
  o.land(WEST_EDGE, WEST_CUT_Y + WEST_CUT_HALF_WIDTH, WEST_BANK_X, CITY_SHORE_Y);
  o.bank([[88, CITY_SHORE_Y], [EAST_BANK_X, -808], [EAST_BANK_X, CITY_SHORE_Y]]);
  eastBank(o, EAST_BANK_X, EAST_EDGE, -1);
  eastBank(o, EAST_BANK_X, 276, 1);
  eastBank(o, 570, EAST_EDGE, 1);
  addMarina(o);
  // Alongside neighbours stay outside the swept centre of the working cuts.
  o.boat(-246, -1098, 0, 30, 6.8);
  o.boat(-389, -1002, 180, 26, 6.2);
  o.boat(205, eastFace(205, 1) - 7, -9, 28, 6.7);
  o.boat(500, eastFace(500, -1) + 7, 7, 30, 6.5);
  // Marks are assigned for travel from the outer water towards the harbour.
  o.buoy(-650, WEST_CUT_Y - 39, 'green');
  o.buoy(-650, WEST_CUT_Y + 39, 'red');
  o.buoy(-149, WEST_CUT_Y - 38, 'green');
  o.buoy(-149, WEST_CUT_Y + 38, 'red');
  o.buoy(146, eastCutY(146) - 47, 'red');
  o.buoy(146, eastCutY(146) + 47, 'green');
  o.buoy(711, eastCutY(711) - 44, 'red');
  o.buoy(711, eastCutY(711) + 44, 'green');
}
