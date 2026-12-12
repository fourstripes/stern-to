// North waterway coordinates are metres east and south of the bridge.
import { coursePose, measureCourse } from './harbour-course.js?v=20261212-compact-harbour';
import { clipBankToCanals, roundedShore, waterMask } from './harbour-shoreline.js?v=20261212-enclosed-harbour';

export const NORTH_SHORE_Y = -1350;
const CITY_SHORE_Y = -780;
const WEST_BANK_X = -120;
const EAST_BANK_X = 112;
const WEST_EDGE = -578;
const EAST_EDGE = 680;
const WEST_CUT_Y = -1050;

function spline(start, curves, segmentLength = 24) {
  const points = [start];
  for (const [p1, p2, end] of curves) {
    const p0 = points.at(-1);
    const distance = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) +
      Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) + Math.hypot(end[0] - p2[0], end[1] - p2[1]);
    const steps = Math.ceil(distance / segmentLength);
    for (let step = 1; step <= steps; step++) {
      const t = step / steps, s = 1 - t;
      points.push(p0.map((x, i) => s ** 3 * x + 3 * s * s * t * p1[i] + 3 * s * t * t * p2[i] + t ** 3 * end[i]));
    }
  }
  return points;
}

// Join the river above Mercedes Canal, behind the shores of Pier North.
const eastJunction = [133, -370];
const eastInbound = spline([0, -125], [
  [[0, -180], [-8, -252], [3, -281]],
  [[19, -338], [73, -370], eastJunction]
], 12);
const eastArm = spline(eastJunction, [
  [[232, -370], [315, -370], [348, -371]],
  [[429, -374], [471, -425], [468, -475]],
  [[465, -521], [429, -541], [432, -594]],
  [[436, -650], [505, -681], [504, -752]],
  [[504, -817], [494, -862], [494, -927]],
  [[494, -1014], [463, -1088], [412, -1088]]
], 12);
const eastExit = spline(eastJunction, [[[49, -370], [-13, -412], [-15, -521]]], 12);
export const EAST_CUT_COURSE = [...eastInbound, ...eastArm.slice(1)];
export const EAST_OUTBOUND_COURSE = [...eastArm.slice().reverse(), ...eastExit.slice(1)];
export const BASIN_TURN = eastArm.at(-1);
export const BASIN_TURN_X = BASIN_TURN[0];

// Give the bow and stern extra sweep room on bends while keeping the reaches
// between them to a single lane.
function eastCanalHalfWidth(x, y) {
  const around = (position, bend, reach) => Math.exp(-(((position - bend) / reach) ** 2));
  return 26 + 13 * around(x, 94, 63) + 23 * around(y, -443, 73) * Math.min(1, x / 375) +
    13 * around(y, -592, 90) + 7 * around(y, -701, 45) + 5 * around(y, -778, 30);
}

const marinaApproach = measureCourse(EAST_CUT_COURSE);
export const INNER_BASIN_START = coursePose(marinaApproach, marinaApproach.length - 296);

export const WEST_CUT_COURSE = Array.from({ length: 17 }, (_, i) => [-35 - i * 19, WEST_CUT_Y]);

const westPocket = spline([-48, -337], [
  [[-103, -337], [-190, -332], [-241, -350]],
  [[-298, -365], [-311, -381], [-318, -420]],
  [[-322, -452], [-361, -482], [-420, -486]]
]);
const southWestInlet = spline([-38, 320], [
  [[-104, 320], [-173, 322], [-233, 318]],
  [[-282, 317], [-304, 374], [-355, 374]],
  [[-393, 374], [-435, 349], [-469, 352]]
]);
const southEastInlet = spline([43, 314], [
  [[111, 312], [181, 303], [247, 305]],
  [[298, 307], [319, 325], [345, 337]],
  [[363, 344], [380, 344], [398, 344]]
]);

// Deep lanes are narrower than navigable water and taper at the back walls.
const depthRoute = (course, width, tail = width) => course.map(([x, y], i) =>
  [x, y, width + (tail - width) * Math.max(0, 1 - (course.length - 1 - i) / 3)]);
export const INLET_DEPTH_ROUTES = [
  depthRoute(EAST_CUT_COURSE, 21, 20),
  depthRoute([...WEST_CUT_COURSE, [-381, -1050], [-455, -1040]], 28, 18),
  depthRoute(westPocket, 22, 15), depthRoute(southWestInlet, 21, 13),
  depthRoute(southEastInlet, 25, 16)
];

function channelOutline(track, width) {
  const sides = [-1, 1].map(side => track.map(([x, y], i) => {
    const [ax, ay] = track[Math.max(0, i - 1)], [bx, by] = track[Math.min(track.length - 1, i + 1)];
    const halfWidth = typeof width === 'number' ? width : width(x, y);
    const dx = bx - ax, dy = by - ay, reach = side * halfWidth / Math.hypot(dx, dy);
    return [x - dy * reach, y + dx * reach];
  }));
  return [...sides[0], ...sides[1].reverse()];
}

function cutBeyondFrontage(ring, limit, direction) {
  const beyond = y => (y - limit) * direction >= 0;
  return ring.flatMap(([x, y], i) => {
    const [nx, ny] = ring[(i + 1) % ring.length];
    return [...(beyond(y) ? [[x, y]] : []),
      ...(beyond(y) !== beyond(ny) ? [[x + (nx - x) * (limit - y) / (ny - y), limit]] : [])];
  });
}

// Keep fictional cuts off the surveyed waterfront and its southern approach.
const canalWater = [
  cutBeyondFrontage(channelOutline(EAST_CUT_COURSE, eastCanalHalfWidth), -260, -1),
  cutBeyondFrontage(channelOutline(eastExit, 45), -260, -1),
  cutBeyondFrontage(channelOutline(westPocket, 51), -260, -1),
  cutBeyondFrontage(channelOutline(southWestInlet, 48), 260, 1),
  cutBeyondFrontage(channelOutline(southEastInlet, 48), 260, 1),
  roundedShore([[-485,-553],[-343,-553],[-281,-474],[-331,-417],[-477,-422]], 32),
  roundedShore([[-527,303],[-414,302],[-387,376],[-425,422],[-517,415]], 38),
  roundedShore([[327,293],[453,293],[469,351],[434,408],[320,405],[305,356]], 31),
  roundedShore([[-524,-1073],[-358,-1078],[-320,-1006],[-350,-946],[-520,-940]], 34)
];

export const bankWithInlets = o => clipBankToCanals(o, canalWater);
export const isCanalWater = waterMask(canalWater);

export function clearCanalLot(x, y, w, d, angle = 0) {
  const c = Math.cos(angle), s = Math.sin(angle);
  return [-.5,0,.5].every(u => [-.5,0,.5].every(v =>
    !isCanalWater(x + u*w*c - v*d*s, y + u*w*s + v*d*c)));
}

const quayY = -797;
const marinaApronY = quayY + 5;
const floatingDock = { floating: true };
const breakwaterTipY = -960;
const shelteredEdgeX = 455;
export const inBasinTurningWater = (x, y) => x >= 293 && x < shelteredEdgeX && y >= -1170 && y < breakwaterTipY;
const fingerHalfWidth = 3;
const fingers = [[355, -969], [395, -969], [422, -930]];
const pens = [
  { name: 'Large basin berth', west: fingers[0], east: fingers[1], turnY: -1060 },
  { name: 'Compact basin berth', west: fingers[1], east: fingers[2], turnY: -1018 }
];
const penX = ({ west, east }) => (west[0] + east[0]) / 2;
export const BASIN_BERTH_CENTRES = pens.map(pen => [
  penX(pen), (quayY + Math.max(pen.west[1], pen.east[1])) / 2
]);
export const BASIN_MOORING_CENTRES = [[420, -1165], [556, -1075]];

export function basinBerth(length, beam) {
  const pen = pens[length <= 74 ? 1 : 0], x = penX(pen), y = quayY - length / 2 - 3.2;
  // The 102 m and larger yachts complete the inlet bend before turning in.
  const turnY = length > 100 ? pen.turnY : Math.min(pen.west[1], pen.east[1]) - length / 2 - 9;
  return {
    slip: { name: pen.name, x, y, h: -Math.PI / 2, len: length + 6, wid: beam + 5.5 },
    basinHalfWidth: (pen.east[0] - pen.west[0]) / 2 - fingerHalfWidth,
    approach: [[x, turnY]],
    departure: [[x, -1084], BASIN_TURN],
    service: { x, y: quayY + 2 }
  };
}

const townQuayY = -1105;
const townCompactX = -240;
export const TOWN_LANDING = { dock: [-414, townQuayY], heading: 0, length: 158, side: -1 };
export const TOWN_BERTH_CENTRES = [TOWN_LANDING.dock, [townCompactX, townQuayY]];
export function townBerth(length, beam) {
  const small = length <= 74;
  const x = small ? townCompactX : TOWN_LANDING.dock[0];
  return {
    slip: { name: 'Town Landing', x, y: townQuayY + beam / 2 + 1.25, h: Math.PI,
      len: length + (small ? 12 : 18), wid: beam + 5.5, either: true },
    approach: [[x, small ? WEST_CUT_Y : -1028]],
    service: { x, y: townQuayY - 2 }
  };
}

export const INSET_GUEST_BERTHS = [
  { id: 'west-pocket', name: 'West Pocket · Guest quay', dock: [-395,-535], heading: 0, length: 116, side: -1 },
  { id: 'southwest-inlet', name: 'Southwest Inlet · Guest quay', dock: [-461,396], heading: 0, length: 88, side: 1 },
  { id: 'southeast-marina', name: 'Southeast Marina · Guest quay', dock: [393,383], heading: 0, length: 99, side: 1 }
];
const sampleWaypoints = (track, step = 3) => [...track.filter((_, i) => i % step === 0), track.at(-1)];
export const INLET_NAVIGATION = [
  [-21,-840],[-15,-939],[0,-1050],[-12,-1170],[0,-1305],
  ...sampleWaypoints(WEST_CUT_COURSE, 4), [-369,-1050],[-432,-1050],[-454,-1017],
  ...sampleWaypoints(EAST_CUT_COURSE, 6), ...sampleWaypoints(eastExit, 6),
  ...sampleWaypoints(westPocket, 2), ...sampleWaypoints(southWestInlet, 2), ...sampleWaypoints(southEastInlet, 2),
  ...pens.flatMap(pen => [[penX(pen), pen.turnY], [penX(pen), pen.west[1] - 20]])
];

export const NORTH_QUAY = { dock: [EAST_BANK_X, -892], heading: -90, length: 164, side: 1 };
export const SEABREEZE_QUAY = { dock: [EAST_BANK_X, -1238], heading: -90, length: 188, side: 1 };

function addMarina(o) {
  // The dry breakwater protects a continuous floating headwalk. Each finger
  // meets the same headwalk and separates two boats berthed along its length.
  o.land(shelteredEdgeX, quayY, 463, marinaApronY + 3);
  o.bank(roundedShore([[shelteredEdgeX, quayY + 1], [shelteredEdgeX, breakwaterTipY], [463, breakwaterTipY], [463, quayY + 1]], [0, 3.5, 3.5, 0]));
  o.bank(roundedShore([[556, marinaApronY], [534, marinaApronY], [524, -895],
    [532, -954], [556, -989]], [0, 0, 16, 18, 0]));
  o.pier(293, quayY, shelteredEdgeX, marinaApronY, floatingDock);
  for (const [x, endY] of fingers) o.pier(x - fingerHalfWidth, endY, x + fingerHalfWidth, quayY, floatingDock);
  o.pier(303, -1170, 534, -1165, floatingDock);
  o.pier(292, -1146, 296, -931, floatingDock);
  o.pier(552, -1131, 557, -1018, floatingDock);
  // Group full-size visiting yachts along the floating quays, on the
  // outside faces of the fingers, and along the main breakwater.
  for (const boat of [
    [351, -1158.7, 0, 61, 11], [459, -1158.3, 180, 67, 11.5],
    [301.7, -1120, -90, 48, 8.8], [301, -1013, 90, 47, 7.8], [302, -956, 90, 47, 9],
    [345.3, -917, -90, 57, 10.6], [345.8, -850, 90, 49, 10],
    [431.2, -873, -90, 65, 9.8], [469.7, -869, 90, 65, 10.8],
    [545, -1087, -90, 66, 11.7]
  ]) o.boat(...boat);
}

function addGuestQuays(o) {
  // Riverwalk-style public floats run parallel to the back of each inlet.
  // Short landward gangways and seawall berths leave the turning water open.
  o.pier(-454, -543, -336, -535, floatingDock);
  o.pier(-418, -557, -412, -543);
  o.pier(-446, -558, -440, -543);
  o.pier(-480, -488, -475, -451);
  o.pier(-489, -474, -480, -469);
  o.boat(-470, -469, 90, 30, 6.5);

  o.pier(-506, 396, -414, 403, floatingDock);
  o.pier(-430, 403, -424, 426);
  o.pier(-479, 403, -473, 422);
  o.pier(-522, 343, -517, 376);
  o.pier(-527, 355, -522, 360);
  o.boat(-511.8, 359, 90, 23, 6.1);

  o.pier(340, 383, 456, 391, floatingDock);
  o.pier(431, 391, 437, 414);
  o.pier(458, 322, 463, 357);
  o.pier(463, 335, 469, 340);
  o.boat(452.5, 339, -90, 29, 6.9);
}

export function buildHarbourInlets(o) {
  const { bank, land } = bankWithInlets(o);
  const sculpted = (points, radius) => bank(roundedShore(points, radius));
  // A continuous back shore keeps both branches inshore. Short natural
  // headlands meet the reef shelf so the end passes are the sea entrances.
  sculpted([[WEST_EDGE,NORTH_SHORE_Y],[WEST_BANK_X,NORTH_SHORE_Y],
    [WEST_BANK_X,townQuayY],[WEST_EDGE,townQuayY]], [9,37,32,0]);
  sculpted([[WEST_EDGE,-995],[WEST_BANK_X,-995],[WEST_BANK_X,CITY_SHORE_Y],[WEST_EDGE,CITY_SHORE_Y]],
    [0,27,20,26]);
  sculpted([[-612,-1357],[-540,-1328],[-539,-1084],[-547,-817],[-580,-830],[-605,-1104]], 35);
  sculpted([[-604,-1498],[-566,-1500],[-544,-1437],[-540,-1315],[-601,-1333],[-613,-1436]], 23);
  sculpted([[635,-1497],[679,-1512],[699,-1446],[686,-1306],[628,-1313],[625,-1417]], 27);
  sculpted([[-577,905],[-532,919],[-513,1038],[-540,1130],[-577,1123],[-590,1055]], 24);
  sculpted([[578,914],[609,904],[644,1049],[634,1131],[597,1122],[575,1057]], 27);
  bank([[88,CITY_SHORE_Y],[EAST_BANK_X,-808],[EAST_BANK_X,CITY_SHORE_Y]]);
  sculpted([[EAST_BANK_X,NORTH_SHORE_Y],[EAST_EDGE,NORTH_SHORE_Y],[EAST_EDGE,-1170],[EAST_BANK_X,-1170]],
    [38,0,0,0]);
  land(EAST_BANK_X, -1182, 293, CITY_SHORE_Y);
  land(293, marinaApronY, 556, CITY_SHORE_Y);
  sculpted([[616,-1354],[681,-1355],[703,-1264],[703,-935],[668,-822],[618,-840]], 33);
  land(556, -1180, 680, CITY_SHORE_Y);
  addMarina(o);

  // The public quay is one alongside row with two clear visitor berths.
  for (const [x, length, beam] of [[-519,34,7.8],[-310,42,9.2],[-171,43,9.4]]) {
    o.boat(x,townQuayY+6.5,0,length,beam);
  }
  // Two pairs follow the opposite seawalls, leaving the middle for manoeuvring.
  o.boat(-482,-947,180,35,7.8);
  o.boat(-435,-949,180,43,8.8);
  o.boat(-272,-1001,180,37,8);
  o.boat(-225,-1001,180,35,7.8);
  addGuestQuays(o);

  o.buoy(195, -393, 'green');
  o.buoy(195, -346, 'red');
}
