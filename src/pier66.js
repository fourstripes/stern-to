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
    [-38, -104, 'red'],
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

function addPierNorth(o) {
  // The outside berth keeps its surveyed outline. All inner slips use its axis.
  const faceWidth = 8.5;
  o.dock([outerDockNorth, [outerDockNorth[0] + faceWidth, outerDockNorth[1]],
    [outerDockSouth[0] + faceWidth, outerDockSouth[1]], outerDockSouth]);
  const ux = -dockDx / PIER_66.outerDock.length, uy = -dockDy / PIER_66.outerDock.length;
  const inner = (along, shoreward) => [
    outerDockNorth[0] + ux * along + uy * shoreward,
    outerDockNorth[1] + uy * along - ux * shoreward
  ];
  // Reaching from shore, the fingers stop short of the inside fairway.
  for (const [station, tip, root] of [[26, 37, 147], [60, 37, 93], [92, 32, 68], [122, 24, 44]]) {
    o.dock([inner(station - 2, tip), inner(station - 2, root),
      inner(station + 2, root), inner(station + 2, tip)]);
  }
  for (const [station, offset, length, beam] of [
    [43, 44, 28, 6.3], [44, 72, 26, 6.5], [76, 44, 26, 6.2],
    [76, 61, 22, 5.6], [106, 36, 22, 5.3]
  ]) o.boat(...inner(station, offset), PIER_66.outerDock.heading, length, beam);
}

function addShoreDocks(o) {
  // Small recesses on the mainland use straight, shore-rooted fingers.
  for (const [left, top, right, bottom] of [
    [-202, -122, -119, -118], [-200, -85, -119, -81],
    [-181, 107, -111, 111], [-174, 152, -111, 156],
    [69, 62, 79, 130]
  ]) o.dock([[left, top], [right, top], [right, bottom], [left, bottom]]);
  for (const [x, y, length, beam] of [
    [-162, -101, 29, 6.8], [-136, -101, 25, 6.2],
    [-143, 135, 30, 7.0], [-122, 136, 27, 6.3],
    [63.5, 96, 32, 7.0]
  ]) o.boat(x, y, -90, length, beam);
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
  addPierNorth(o);
  addShoreDocks(o);

  for (const fender of PIER_66_BRIDGE_FENDERS) {
    o.structure(fender.map(([x, y]) => pier66BridgePoint(x, y)));
  }
  // Leave the opening span itself clear and keep yachts away from the high ramps.
  for (const along of [-68, 69]) {
    const halfDeck = bridge.deckWidth / 2;
    o.structure([[-3.3, -halfDeck], [3.3, -halfDeck], [3.3, halfDeck], [-3.3, halfDeck]]
      .map(([x, y]) => pier66BridgePoint(along + x, y)));
  }
}
