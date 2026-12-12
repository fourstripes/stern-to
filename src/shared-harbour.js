import { SHIPS } from './levels.js?v=20261211-17';
import { HARBOUR_CANAL_BANKS } from './harbour-canal-run.js?v=20261211-11';
import { buildChallengeBerths, CHALLENGE_NAVIGATION } from './harbour-challenges.js?v=20261212-perf';
import { PIER_66, buildPier66Harbour, pier66BridgePoint } from './pier66.js?v=20261211-7';
import { buildFortLauderdaleDistricts, FORT_LAUDERDALE_GUEST_DOCKS, FORT_LAUDERDALE_NAVIGATION, FORT_LAUDERDALE_ZONES }
  from './fort-lauderdale-districts.js?v=20261211-10';

// All positions are metres east and south of the 17th Street Bridge opening.
// The original Pier North basin stays intact. The other districts are fictional.
const yardWaypoints = [[95, 658], [205, 657], [285, 653], [350, 634]];
const fuelShoreEdge = [[-166, 430], [-195, 780]];
const fuelHeading = Math.atan2(fuelShoreEdge[1][1] - fuelShoreEdge[0][1],
  fuelShoreEdge[1][0] - fuelShoreEdge[0][0]) * 180 / Math.PI;
const fuelDock = fuelShoreEdge[0].map((value, axis) => (value + fuelShoreEdge[1][axis]) / 2);
const berths = {
  super: { name: 'Inner basin · A1', dock: [119, -1039], heading: -90, length: 64, side: 1 },
  ls: { name: 'Fuel quay · B2', dock: fuelDock, heading: fuelHeading, length: 94, side: 1 },
  standard102: { name: 'Shipyard · C3', dock: [348, 580], heading: 180, length: 120, side: 1 },
  gow: { name: 'Pier 66 · Outside face', dock: [PIER_66.outerDock.x, PIER_66.outerDock.y],
    heading: PIER_66.outerDock.heading, length: 100, side: 1 },
  luminance: { name: 'North quay · E5', dock: [215, -1492], heading: -90, length: 160, side: 1 }
};
const arrivalPoints = {
  super: [18, -739, -90], ls: [-24, 495, 96], standard102: [36, 666, 0],
  gow: [29, 489, -96], luminance: [100, -1172, -90]
};

const landmark = (x, z, w, h, d, color, base=1.6) => ({ x, z, w, h, d, color, base });
const coastalHomes = [];
const palmRows = [];
const walls = ['#e5d8c3','#d9ddcf','#e4d1b8','#d2ded6'];
const roofs = ['#89a9a6','#ae8067','#b6b7a8','#719497'];
for (const [side, shoreline, first, count] of [[1,35,-895,11],[-1,215,-1128,11]]) {
  for (let i=0;i<count;i++) {
    const z=first-i*53, x=shoreline-side*(27+i%3*7);
    const w=20+i%3*4, d=19+i%2*5, h=5.8+i%4*1.15;
    palmRows.push([shoreline-side*6,z-9],[shoreline-side*8,z+14]);
    coastalHomes.push(landmark(x,z,w+13,.16,d+15,'#879773'),
      landmark(x,z,w,h,d,walls[i%4],1.76),
      landmark(x,z,w+1.9,.68,d+1.4,roofs[(i+1)%4],1.76+h),
      landmark(x+side*(w/2+.075),z,.16,1.3,d*.65,'#6c8589',4.1));
    if (i%3===0) coastalHomes.push(landmark(x-side*48,z+12,25,10.8,22,walls[(i+2)%4]),
      landmark(x-side*48,z+12,26,.6,23,roofs[(i+2)%4],12.4));
  }
}
export const SHARED_HARBOUR = {
  harbourZones: [
    PIER_66.harbourZone, [-230, 425, 476, 780], [-622, -1543, -84, -861],
    [25, -2395, 440, -780], ...FORT_LAUDERDALE_ZONES
  ],
  navigation: [
    ...PIER_66.bridgeApproach, [38, 355], [12, 474], [-37, 609], [25, 675],
    [0, -306], [10, -535], [15, -780], [75, -891], [91, -984], [104, -1136],
    [107, -1370], [102, -1574], ...yardWaypoints,
    ...HARBOUR_CANAL_BANKS.map(([x, y]) => [x, y]), [0, 796], [0, 1607], [50, 1731],
    ...FORT_LAUDERDALE_NAVIGATION, ...CHALLENGE_NAVIGATION
  ],
  // Guide yachts through the bascule opening, clear of the approach spans.
  navigationBarriers: [-1, 1].map(side => {
    const { clearWidth, length } = PIER_66.bridge;
    const inner = side * clearWidth / 2, outer = side * length / 2;
    return [[inner, -2], [outer, -2], [outer, 2], [inner, 2]]
      .map(([along, across]) => pier66BridgePoint(along, across));
  }),
  canalCentreline: HARBOUR_CANAL_BANKS.map(([x, y]) => [x, y]),
  palms: [...palmRows,[211,448],[211,477],[211,501],[235,447],[267,442],[298,443],
    [330,444],[370,444],[405,442],[245,748],[289,748],[345,748],[393,748]],
  // Low resort blocks, teal roof caps and working-yard sheds echo Pier North.
  landmarks: [
    landmark(-213, 608, 18, 5.6, 51, '#e5d9c4'),
    landmark(-213, 608, 19, .55, 52, '#78a4a5', 7.2),
    landmark(301, 563, 60, 9.6, 22, '#d7d8ca'),
    landmark(301, 563, 62, .7, 23, '#819f9f', 11.2),
    landmark(415, 563, 47, 7.5, 21, '#d8c9b3'),
    landmark(415, 563, 48, .5, 22, '#6f9195', 9.1),
    landmark(471, 652, 21, 12, 57, '#d7d8ca'),
    landmark(471, 652, 22, .5, 58, '#819f9f', 13.6),
    landmark(283, -862, 32, 7.2, 21, '#e5d9c4'),
    landmark(283, -862, 33, .5, 22, '#78a4a5', 8.8),
    landmark(260, -1477, 47, 12, 60, '#e1d9cc'),
    landmark(260, -1477, 48, .6, 61, '#8a9fa1', 13.6),
    landmark(250, -1565, 26, 8, 41, '#d8c9b3'),
    landmark(250, -1565, 27, .6, 42, '#78a4a5', 9.6),
    ...coastalHomes.filter(home=>!(home.x>215&&((home.z< -1438&&home.z> -1516)||(home.z< -1535&&home.z> -1590))))
  ],
  anchorage: { x: 138, y: 1840, radius: 50 }
};

const fleetKey = shipId => shipId === 'ziggy' ? 'standard102' : shipId;
function berthForVessel(berth, shipId) {
  const { B } = SHIPS[fleetKey(shipId)] ?? SHIPS.super;
  const angle = berth.heading * Math.PI / 180;
  const clearance = B / 2 + 1.25;
  const [x, y] = berth.dock;
  return { ...berth, dock: [...berth.dock], x: x + Math.sin(angle) * berth.side * clearance,
    y: y - Math.cos(angle) * berth.side * clearance, width: B + 5.5 };
}

export function sharedHarbourBerth(shipId) {
  return berthForVessel(berths[fleetKey(shipId)] ?? berths.super, shipId);
}

export function sharedGuestBerths(shipId) {
  const { L } = SHIPS[fleetKey(shipId)] ?? SHIPS.super;
  return FORT_LAUDERDALE_GUEST_DOCKS.filter(berth => berth.length >= L + 8)
    .map(berth => berthForVessel(berth, shipId));
}

export function sharedHarbourStart(shipId) {
  return [...(arrivalPoints[fleetKey(shipId)] ?? arrivalPoints.super)];
}

function addCanalDistrict(o) {
  // Extra-long straight approaches and eased water widths at both 45-degree bends.
  for (let i = 1; i < HARBOUR_CANAL_BANKS.length; i++) {
    const [x0, y0, w0] = HARBOUR_CANAL_BANKS[i - 1];
    const [x1, y1, w1] = HARBOUR_CANAL_BANKS[i];
    o.bank([[-620, y1], [x1 - w1, y1], [x0 - w0, y0], [-620, y0]]);
    o.bank([[x1 + w1, y1], [35, y1], [35, y0], [x0 + w0, y0]]);
  }
  o.boat(-189, -930, -90, 26, 6.5);
  o.boat(-119, -1004, 90, 28, 6.8);
  o.boat(-334, -1421, -90, 28, 6.8);
  o.boat(-264, -1467, 90, 24, 6);
  // Follow the local Region B convention for the approach from the south.
  for (const [x, y] of [[-156, -838], [-156, -987], [-300, -1372], [-300, -1578]]) {
    o.buoy(x - 32, y, 'green');
    o.buoy(x + 32, y, 'red');
  }
}

function addNorthBasin(o) {
  // Covered seawall between the estate marina and the large-yacht quay.
  o.land(215, -1760, 500, -1110);
  o.land(119, -1110, 500, -1080);
  o.land(256, -1080, 500, -828);
  o.pier(119, -1080, 127, -998);
  o.pier(174, -1080, 182, -1006);
  o.pier(224, -1080, 232, -1008);
  o.boat(136, -1036, -90, 34, 7.6);
  o.boat(164, -1042, 90, 31, 7.4);
  o.boat(191, -1040, -90, 29, 6.7);
  o.boat(215, -1038, 90, 28, 6.5);
  o.boat(241, -1048, -90, 27, 6.4);
  o.boat(247, -965, 90, 40, 8.6);
  o.buoy(75, -911, 'green');
  o.buoy(186, -911, 'red');
}

function addYardAndMedQuay(o) {
  // Two moles form a working basin with a broad entrance and 120 m repair face.
  o.land(222, 549, 489, 580);
  o.land(454, 580, 489, 770);
  o.land(223, 731, 454, 770);
  o.boat(255, 717, 0, 32, 7);
  o.boat(410, 718, 180, 35, 7.5);
  o.buoy(212, 712, 'red');
  o.buoy(212, 594, 'green');
  // Stern-to berths on the apron above the yard, with an open centre position.
  o.land(204, 431, 489, 525);
  o.boat(178, 453, 180, 44, 9.2);
  o.boat(180, 470, 180, 40, 8.6);
  o.boat(179, 510, 180, 42, 9);
}

export function buildSharedHarbour(o) {
  buildPier66Harbour(o);
  addCanalDistrict(o);
  addNorthBasin(o);
  addYardAndMedQuay(o);
  buildFortLauderdaleDistricts(o);
  buildChallengeBerths(o);
  // Both launches use these lanes irrespective of the selected event.
  o.mover?.(-86, 322, -80, 24, 5.5, {
    launch:'pilot',spd:4,wp:[[-86,322],[-60,205],[24,141],[3,76],[0,0],[-6,-71],[-30,-249],[-32,-414]]
  });
  o.mover?.(58, -651, -88, 23, 5.4, {
    launch:'patrol',spd:4,wp:[[58,-651],[60,-764],[99,-899],[101,-1180],[105,-1430],[109,-1730]]
  });
  // The original offshore pass and reef stay open south of the entrance.
  o.isle(264, 1830, 42);
  o.buoy(254, 1762, 'north');
}
