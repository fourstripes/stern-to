import { SHIPS } from './levels.js?v=20261212-bertha-explore';
import { EAST_CUT_COURSE, INLET_NAVIGATION, NORTH_SHORE_Y, bankWithInlets, buildHarbourInlets } from './harbour-inlets.js?v=20261212-short-harbour';
import { buildChallengeBerths, CHALLENGE_NAVIGATION, FUEL_QUAY_BERTHS } from './harbour-challenges.js?v=20261212-short-harbour';
import { PIER_66, buildPier66Harbour, pier66BridgePoint } from './pier66.js?v=20261212-fort-lauderdale-docks';
import { ANCHORAGE_ISLAND_LAND } from './mission-anchorage.js?v=20261212-short-harbour';
import { northBasinY, northRiverY, southY } from './harbour-stations.js?v=20261212-short-harbour';
import { buildFortLauderdaleDistricts, FORT_LAUDERDALE_GUEST_DOCKS, FORT_LAUDERDALE_NAVIGATION, FORT_LAUDERDALE_ZONES }
  from './fort-lauderdale-districts.js?v=20261212-bertha-explore';

// All positions are metres east and south of the 17th Street Bridge opening.
// The original Pier North basin stays intact. The other districts are fictional.
const yardWaypoints = [[95, 658], [205, 657], [285, 653], [350, 634]];
const berths = {
  super: { name: 'Inner basin · West face', dock: [293, northBasinY(-855)], heading: 90, length: 68, side: 1 },
  ls: { name: 'Fuel quay · B2', ...FUEL_QUAY_BERTHS[1] },
  standard102: { name: 'Shipyard · C3', dock: [348, 580], heading: 180, length: 120, side: 1 },
  gow: { name: 'Pier 66 · Outside face', dock: [PIER_66.outerDock.x, PIER_66.outerDock.y],
    heading: PIER_66.outerDock.heading, length: 100, side: 1 }
};
const arrivalPoints = {
  super: [18, northRiverY(-739), -90], ls: [-24, 495, 96], standard102: [36, 666, 0],
  gow: [29, 489, -96], luminance: [0, northBasinY(-1195), 90]
};

const landmark = (x, z, w, h, d, color, base=1.6) => ({ x, z, w, h, d, color, base });
export const SHARED_HARBOUR = {
  harbourZones: [
    PIER_66.harbourZone, [-230, 425, 476, 780], [-650, NORTH_SHORE_Y, 715, northRiverY(-780)], ...FORT_LAUDERDALE_ZONES
  ],
  navigation: [
    ...PIER_66.bridgeApproach, [38, 355], [12, 474], [-37, 609], [25, 675],
    ...[[0, -306], [10, -535], [15, -780]].map(([x,y])=>[x,northRiverY(y)]), ...yardWaypoints,
    ...INLET_NAVIGATION, [0, 796], [0, southY(1510)], [50, southY(1580)],
    ...FORT_LAUDERDALE_NAVIGATION, ...CHALLENGE_NAVIGATION
  ],
  // Guide yachts through the bascule opening, clear of the approach spans.
  navigationBarriers: [-1, 1].map(side => {
    const { clearWidth, length } = PIER_66.bridge;
    const inner = side * clearWidth / 2, outer = side * length / 2;
    return [[inner, -2], [outer, -2], [outer, 2], [inner, 2]]
      .map(([along, across]) => pier66BridgePoint(along, across));
  }),
  canalCentreline: EAST_CUT_COURSE,
  palms: [[211,448],[211,477],[211,501],[235,447],[267,442],[298,443],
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
    landmark(621, northBasinY(-788), 52, 7.2, 12, '#e5d9c4'),
    landmark(621, northBasinY(-788), 53, .6, 13, '#78a4a5', 8.8)
  ],
  anchorage: { x: 138, y: southY(1625), radius: 50 }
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
  if (SHIPS[shipId]?.exploreOnly) return null;
  return berthForVessel(berths[fleetKey(shipId)] ?? berths.super, shipId);
}

export function sharedGuestBerths(shipId) {
  if (SHIPS[shipId]?.exploreOnly) return [];
  const { L } = SHIPS[fleetKey(shipId)] ?? SHIPS.super;
  return FORT_LAUDERDALE_GUEST_DOCKS.filter(berth => berth.length >= L + 8)
    .map(berth => berthForVessel(berth, shipId));
}

export function sharedHarbourStart(shipId) {
  return [...(arrivalPoints[fleetKey(shipId)] ?? arrivalPoints.super)];
}

function addRiverBend(o) {
  // Close the oversized reach above West Pocket while keeping both inlet mouths open.
  const westBank = [[-191, -565], [-138, -609], [-95, -670], [-88, -749], [-97, -801], [-123, -840]]
    .map(([x,y])=>[x,northRiverY(y)]);
  for (let i = 1; i < westBank.length; i++) {
    const [x, y] = westBank[i - 1], [nextX, nextY] = westBank[i];
    o.bank([[-224, y], [x, y], [nextX, nextY], [-224, nextY]]);
  }
}

function addYardAndMedQuay(o) {
  // Two moles form a working basin with a broad entrance and 120 m repair face.
  o.land(222, 549, 489, 580);
  o.land(454, 580, 489, 770);
  o.land(223, 731, 454, 770);
  o.boat(255, 717, 0, 32, 7);
  o.boat(410, 718, 180, 35, 7.5);
  o.buoy(212, 712, 'red');
  o.buoy(212, 605, 'green');
  // Stern-to berths on the apron above the yard, with an open centre position.
  o.land(204, 431, 489, 525);
  o.boat(178, 453, 180, 44, 9.2);
  o.boat(180, 470, 180, 40, 8.6);
  o.boat(179, 510, 180, 42, 9);
}

export function buildSharedHarbour(o) {
  const bank = bankWithInlets(o);
  buildPier66Harbour({ ...bank, bank: (polygon, detail) =>
    bank.bank(polygon.map(([x,y])=>[x,northRiverY(y)]), detail) });
  buildHarbourInlets(o);
  addRiverBend(o);
  addYardAndMedQuay(o);
  buildFortLauderdaleDistricts(bank);
  buildChallengeBerths(o);
  for (const polygon of ANCHORAGE_ISLAND_LAND) o.bank(polygon, { naturalIsland: true });
  // Opposite starboard lanes share a loop with turns in the wider reaches.
  const route = [[42,252],[30,194],[24,137],[16,92],[12,39],[9,-39],
    [10,-82],[9,-137],[7,-198],[22,-253],[33,-294],[23,-323],[-12,-337],
    [-45,-322],[-56,-289],[-48,-244],[-32,-174],[-24,-114],[-14,-69],
    [-10,-30],[-9,31],[-13,70],[-25,117],[-41,171],[-58,228],[-58,268],
    [-35,305],[0,322],[30,305],[46,278]];
  for (const [start, length, beam, delay, name, hullPaint] of [
    [0, 38, 7.6, 0, 'Ivory motor yacht', '#d9dfe0'],
    [14, 42, 8.5, 16, 'Midnight motor yacht', '#263f58']
  ]) {
    const wp = [...route.slice(start), ...route.slice(0, start)];
    const [[x, y], [nextX, nextY]] = wp;
    const heading = Math.atan2(nextY - y, nextX - x) * 180 / Math.PI;
    o.mover?.(x, y, heading, length, beam, { yacht: { name, hullPaint },
      spd: 2.65, wp, loop: true, activationRange: 850, delay });
  }
  // The original offshore pass and reef stay open south of the entrance.
  o.isle(264, southY(1615), 42);
  o.buoy(254, southY(1547), 'north');
}
