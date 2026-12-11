// Metres from the centre of the 17th Street opening, east and south positive.
// Dock edges are estimated from the marina aerial and the scaled satellite view.
// Bridge dimensions are from James M. Phillips III's 2000 construction paper.
const outerDockNorth = [42, -204];
const outerDockSouth = [75, -59];
const dockDx = outerDockNorth[0] - outerDockSouth[0];
const dockDy = outerDockNorth[1] - outerDockSouth[1];
const bridge = {
  x: 0,
  y: 0,
  angle: -2 * Math.PI / 180,
  clearWidth: 38.1,
  closedClearance: 55 * .3048,
  deckWidth: 33.6,
  carriagewayWidth: 16.295,
  hingeOffset: 35,
  length: 581.5,
  fenderHalfLength: 45,
  raisedAngle: 82 * Math.PI / 180
};

export const PIER_66 = {
  bridge,
  outerDock: {
    x: (outerDockNorth[0] + outerDockSouth[0]) / 2,
    y: (outerDockNorth[1] + outerDockSouth[1]) / 2,
    length: Math.hypot(dockDx, dockDy),
    heading: Math.atan2(dockDy, dockDx) * 180 / Math.PI
  },
  arrivalStart: [38, 355, -96],
  departureFinish: [38, 355],
  bridgeApproach: [[24, 185], [3, 76], [0, 0], [-6, -71], [23, -120]],
  harbourZone: [-185, -490, 165, 470],
  // The triangles on the ICW's western edge are to starboard when heading south.
  channelMarks: [
    [2, 209, 'red'], [57, 205, 'green'],
    [-29, 86, 'red'], [29, 86, 'green'],
    [-38, -104, 'red'], [34, -104, 'green'],
    [-65, -293, 'red'], [15, -293, 'green']
  ]
};

// Converts coordinates along the bridge and across the road to the water map.
export function pier66BridgePoint(along, across) {
  const cs = Math.cos(bridge.angle);
  const sn = Math.sin(bridge.angle);
  return [bridge.x + along * cs - across * sn, bridge.y + along * sn + across * cs];
}

const insideFender = bridge.clearWidth / 2;
export const PIER_66_BRIDGE_FENDERS = [-1, 1].map(side => [
  [side * (insideFender + 5.5), -bridge.fenderHalfLength],
  [side * (insideFender + 8.4), -bridge.fenderHalfLength],
  [side * (insideFender + 8.4), bridge.fenderHalfLength],
  [side * (insideFender + 5.5), bridge.fenderHalfLength],
  [side * insideFender, 27],
  [side * insideFender, -27]
]);

// Keep the land pieces individually convex. Navigation and contact share these banks.
function addShore(o, edge, inlandX) {
  for (let i = 1; i < edge.length; i++) {
    const [x0, y0] = edge[i - 1], [x1, y1] = edge[i];
    const west = inlandX < x0;
    o.bank(west ? [[inlandX, y0], [x0, y0], [x1, y1], [inlandX, y1]]
      : [[x0, y0], [inlandX, y0], [inlandX, y1], [x1, y1]]);
  }
}

function addDock(o, a, b, width) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const scale = width / Math.hypot(dx, dy);
  const nx = -dy * scale, ny = dx * scale;
  o.dock([a, b, [b[0] + nx, b[1] + ny], [a[0] + nx, a[1] + ny]]);
}

export function buildPier66Harbour(o) {
  // Mainland shoreline and the recesses around the marinas opposite Pier North.
  addShore(o, [
    [-203, -780], [-171, -475], [-144, -301], [-110, -177], [-101, -145],
    [-180, -134], [-196, -70], [-88, -55], [-67, -42], [-72, 0],
    [-77, 55], [-115, 88], [-173, 110], [-151, 169], [-133, 244], [-166, 430],
    [-195, 780]
  ], -560);
  // North homes, marina property, and Harbour Inlet south of the bridge.
  addShore(o, [[88, -780], [82, -383], [88, -330], [99, -277], [111, -257]], 680);
  addShore(o, [[189, -218], [180, -205], [147, -173], [130, -148], [125, -130],
    [119, -110], [105, -92], [92, -75], [76, -58], [76, -38], [76, 5]], 680);
  addShore(o, [[72, 22], [71, 85], [77, 137], [90, 184], [110, 222],
    [178, 275], [267, 335], [353, 383], [390, 414]], 680);
  // Face dock and smaller slips seen behind it on the inner side of Pier North.
  // All widths are metres. The outside face stays free for the player's yacht.
  const faceWidth = 8.5;
  o.dock([outerDockNorth, [outerDockNorth[0] + faceWidth, outerDockNorth[1]],
    [outerDockSouth[0] + faceWidth, outerDockSouth[1]], outerDockSouth]);
  addDock(o, [185, -210], [63, -211], 5);
  addDock(o, [174, -192], [116, -169], 4);
  addDock(o, [137, -154], [87, -131], 4);
  addDock(o, [102, -102], [76, -83], 4);
  addDock(o, [77, 58], [104, 149], 5.5);
  addDock(o, [-106, -133], [-157, -98], 4.5);
  addDock(o, [-89, -69], [-111, -97], 4.2);
  addDock(o, [-78, 54], [-106, 112], 5);

  for (const fender of PIER_66_BRIDGE_FENDERS) {
    o.structure(fender.map(([x, y]) => pier66BridgePoint(x, y)));
  }
  // Leave the opening span itself clear and keep yachts away from the high ramps.
  for (const along of [-68, 69]) {
    const halfDeck = bridge.deckWidth / 2;
    o.structure([[-3.3, -halfDeck], [3.3, -halfDeck], [3.3, halfDeck], [-3.3, halfDeck]]
      .map(([x, y]) => pier66BridgePoint(along + x, y)));
  }

  // Moor the smaller boats inside the face dock and on the opposite bank.
  for (const boat of [
    [81, -185, -105, 28, 6.3], [101, -157, -110, 26, 6.2],
    [152, -200, -159, 26, 6.0], [115, -189, -160, 22, 5.6],
    [85, -113, -120, 22, 5.3], [-121, -80, 60, 29, 6.8],
    [-164, -106, 142, 25, 6.2], [-60, -40, -84, 30, 7.0],
    [65, 94, 79, 32, 7.0], [-93, 127, 55, 27, 6.3]
  ]) o.boat(...boat);
}
