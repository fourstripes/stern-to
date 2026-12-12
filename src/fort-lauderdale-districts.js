// A condensed Fort Lauderdale setting. Coordinates are metres east and south
// of the bridge, shared by the renderer, berth assignment and navigation.
import { NORTH_QUAY, SEABREEZE_QUAY, TOWN_LANDING, INSET_GUEST_BERTHS, clearCanalLot, isCanalWater } from './harbour-inlets.js?v=20261212-short-harbour';
import { roundedShore } from './harbour-shoreline.js?v=20261212-enclosed-harbour';
import { NORTH_SHIFT, NORTH_BASIN_SHIFT, northBasinY, northRiverY } from './harbour-stations.js?v=20261212-short-harbour';

const road = (width, points, main = false) => ({ points, width, main });
const parking = (x, z, w, d) => ({ x, z, w, d, type: 'parking', color: '#767b76' });
const green = (x, z, w, d) => ({ x, z, w, d, color: '#89986f' });
const homes = (eastings, northings, angle = 0) => northings.flatMap((z, row) =>
  eastings.map((x, column) => [x + (row % 3 - 1) * 2, z + (column % 3 - 1) * 2,
    29 + (column + row) % 3 * 1.5, 29 + (2 * column + row) % 3, angle]));

export const FORT_LAUDERDALE_GUEST_DOCKS = [
  { id: 'seabreeze', name: 'Seabreeze Marina · Guest quay', ...SEABREEZE_QUAY },
  { id: 'north-quay', name: 'North quay · E5', ...NORTH_QUAY },
  { id: 'inlet', name: 'Inlet Marina · Guest quay', dock: [174, 826], heading: -90, length: 132, side: 1 },
  { id: 'harbour-canal', name: 'Harbour Isles · Town landing', ...TOWN_LANDING },
  ...INSET_GUEST_BERTHS
];

export const FORT_LAUDERDALE_NAVIGATION = [
  [55, SEABREEZE_QUAY.dock[1]], [TOWN_LANDING.dock[0], northBasinY(-1050)], [55, NORTH_QUAY.dock[1]],
  [117, 762], [108, 815], [105, 866],
  [66, -239], [162, -239], [351, -239], [503, -239]
];

export const FORT_LAUDERDALE_ZONES = [
  [98, 735, 451, 910],
  [54, -257, 549, -218]
];

function relocateDistrict(district, station) {
  const point = ([x, y, ...rest]) => [x, station(y), ...rest];
  return {
    ...district,
    plots: district.plots.map(point),
    roads: district.roads.map(street => ({ ...street, points: street.points.map(point) })),
    palms: district.palms.map(point),
    pads: district.pads?.map(pad => ({ ...pad, z: station(pad.z) }))
  };
}

const northMarinaY = y => northBasinY(y) +
  (NORTH_SHIFT - NORTH_BASIN_SHIFT) * Math.max(0, Math.min(1, (-1190 - y) / 100));

const districts = [
  relocateDistrict({
    name: 'Stranahan River parks and promenade', kind: 'park',
    plots: [
      [-124, -734, 38, 44, .04], [-247, -662, 58, 54, .09], [-235, -551, 64, 65, .08], [-206, -428, 43, 57, .13],
      [-299, -26, 83, 39, -.06], [-167, 59, 56, 38, -.18],
      [-170, 219, 33, 58, -.05], [-195, 326, 64, 88, .10], [-211, 433, 62, 59, .15],
      [116, -698, 29, 49], [116, -565, 31, 53], [117, -439, 35, 47],
      [104, -378, 24, 23], [118, 134, 37, 52, -.22], [155, 215, 36, 44, -.43],
      [254, 278, 72, 35, -.32], [360, 337, 76, 38, -.43]
    ],
    roads: [
      road(3.8, [[-133, -819], [-113, -782], [-104, -751], [-111, -672], [-152, -612], [-189, -580]]),
      road(3.8, [[-208, -751], [-201, -684], [-196, -638], [-193, -609], [-189, -568],
        [-185, -532], [-180, -489], [-173, -437], [-166, -391], [-161, -358], [-157, -331]]),
      road(3.6, [[-163, 157], [-152, 197], [-145, 230], [-146, 266], [-156, 319],
        [-168, 364], [-181, 430]]),
      road(3.8, [[95, -760], [94, -674], [94, -600], [91, -487], [90, -409], [94, -364]]),
      road(3.6, [[84, 49], [84, 95], [90, 146], [103, 186], [124, 218],
        [171, 259], [223, 294], [300, 347], [366, 385]])
    ],
    palms: [[-108,-778],[-99,-753],[-98,-724],[-103,-688],[-124,-642],[-150,-607],
      [-207,-727],[-199,-635],[-185,-573],[-179,-472],[-165,-389],[-158,-347],
      [-151,-49],[-122,-19],[-116,16],[-139,66],[-161,194],[-150,246],[-155,288],[-172,347],[-179,395],
      [100,-734],[102,-648],[101,-610],[100,-490],[96,-383],[100,-351],
      [88,57],[89,83],[94,119],[98,156],[116,191],[130,215],[177,257],[232,291],[305,344],[369,378]]
  }, northRiverY),
  relocateDistrict({
    name: 'Lauderdale Harbours', kind: 'residential',
    plots: homes([-515, -465, -366, -317, -269], [-735, -632, -541, -446, -352]),
    roads: [road(12, [[-414, -770], [-414, -590], [-405, -347]], true),
      road(8, [[-550, -587], [-256, -587]]), road(8, [[-550, -407], [-254, -407]])],
    palms: [[-539, -587], [-385, -578], [-398, -512], [-230, -449], [-227, -634]],
    pads: [green(-242, -533, 25, 46), green(-329, -760, 56, 17)]
  }, northRiverY),
  {
    name: 'Harbordale commercial district', kind: 'commercial',
    plots: [
      [-506, -285, 68, 57], [-385, -288, 76, 62], [-514, -204, 74, 54], [-355, -199, 66, 56],
      [-510, -106, 64, 56], [-422, -107, 70, 58], [-348, -94, 55, 53],
      [-501, 83, 75, 64], [-395, 85, 69, 65], [-326, 75, 49, 46],
      [-503, 190, 69, 55], [-419, 195, 62, 49], [-364, 261, 63, 62], [-465, 302, 83, 57]
    ],
    roads: [road(20, [[-552, 19.3], [-290.57, 10.15]], true),
      road(12, [[-407, -347], [-468, -322], [-468, -134], [-466, -22], [-452, 36]], true),
      road(9, [[-548, -151], [-320, -151]]), road(11, [[-552, 137], [-319, 137]]),
      road(12, [[-451, 36], [-453, 145], [-462, 249], [-460, 264]], true)],
    palms: [[-526, 31], [-484, 30], [-432, 27], [-395, 26], [-345, 24], [-349, -51], [-517, 251]],
    pads: [parking(-491, -31, 79, 43), parking(-490, 244, 71, 35), green(-341, 41, 49, 18)]
  },
  {
    name: 'Port Everglades warehouses', kind: 'yard',
    plots: [
      [-494, 386, 87, 65], [-356, 371, 89, 58], [-261, 408, 73, 59],
      [-493, 500, 90, 71], [-358, 516, 74, 66], [-269, 557, 77, 64],
      [-496, 644, 90, 80], [-351, 656, 88, 76], [-272, 702, 64, 60],
      [-496, 812, 88, 62], [-308, 818, 97, 64], [-405, 875, 134, 48]
    ],
    roads: [road(13, [[-425, 342], [-425, 788], [-397, 868]], true),
      road(10, [[-545, 447], [-225, 447]]), road(12, [[-544, 594], [-244, 594]], true),
      road(10, [[-548, 755], [-231, 755]]), road(10, [[-542, 861], [-246, 861]])],
    palms: [[-250, 466], [-224, 472], [-242, 640], [-232, 670], [-537, 883]],
    pads: [parking(-502, 717, 81, 39), parking(-317, 466, 60, 24), parking(-281, 879, 77, 38)]
  },
  relocateDistrict({
    name: 'Harbor Beach', kind: 'residential',
    plots: homes([164, 218, 280, 420, 473, 528, 627], [-743, -641, -546, -451, -355]),
    roads: [road(14, [[594, -758], [584, -609], [584, -263], [587, -215]], true),
      road(10, [[122, -607], [658, -607]]), road(9, [[119, -418], [655, -418]]),
      road(10, [[347, -748], [347, -460], [358, -331]])],
    palms: [[142, -592], [238, -591], [375, -593], [554, -423], [616, -420], [346, -355], [328, -316]],
    pads: [green(331, -699, 31, 43), green(547, -299, 55, 46)]
  }, northRiverY),
  {
    name: 'Causeway hotels and shops', kind: 'commercial',
    plots: [
      [439, -163, 79, 68], [529, -177, 71, 54], [624, -163, 74, 62],
      [429, -55, 61, 47], [529, -57, 65, 48], [646, -53, 53, 50],
      [433, 69, 64, 54], [532, 70, 80, 52], [625, 71, 77, 49],
      [445, 152, 73, 59], [535, 146, 65, 55]
    ],
    roads: [road(20, [[290.57, -10.15], [479, -17], [582, -20.3], [673, -20.3]], true),
      road(11, [[483, -208], [481, -102], [483, 26], [489, 128]]),
      road(13, [[587, -215], [589, -100], [580, -20], [583, 110], [601, 190]], true),
      road(10, [[398, -104], [650, -103]])],
    palms: [[371, -32], [402, 4], [449, -3], [516, -4], [544, -3], [613, -6], [642, -6], [642, 138]],
    pads: [parking(544, -126, 68, 32), parking(525, 112, 74, 23), green(389, -118, 31, 33)]
  },
  {
    name: 'Harbour Inlet homes', kind: 'residential',
    plots: homes([432, 480, 543, 635], [218, 272, 348, 397], Math.PI),
    roads: [road(12, [[601, 190], [596, 303], [588, 457]], true),
      road(9, [[416, 311], [664, 311]])],
    palms: [[451, 310], [505, 321], [558, 319], [614, 321], [512, 376]],
    pads: [green(499, 204, 33, 24), green(570, 376, 31, 35)]
  },
  {
    name: 'Intracoastal service yard', kind: 'yard',
    plots: [
      [322, 479, 83, 57], [426, 480, 74, 56], [521, 498, 48, 60],
      [539, 591, 81, 64], [542, 695, 61, 56],
      [327, 823, 95, 62], [464, 850, 114, 71], [560, 843, 66, 77]
    ],
    roads: [road(15, [[588, 457], [588, 746], [549, 790], [549, 895]], true),
      road(10, [[245, 438], [486, 438], [571, 461]]),
      road(11, [[499, 643], [602, 643]]), road(13, [[282, 773], [574, 773], [603, 774]], true),
      road(11, [[291, 895], [585, 895]])],
    palms: [[218, 441], [272, 443], [329, 440], [482, 722], [604, 740], [272, 792], [258, 836]],
    pads: [parking(524, 538, 47, 38), parking(459, 791, 109, 27), parking(400, 890, 78, 24)]
  },
  relocateDistrict({
    name: 'Harbour Isles and West Cut', kind: 'residential',
    plots: [
      ...homes([-522, -462, -399, -336, -272, -213, -158], [-1317, -1265, -1197, -1145]),
      ...homes([-526, -470, -416, -360, -310, -252, -179], [-949, -890, -824], Math.PI)
    ],
    roads: [
      road(12, [[-548, -1231], [-375, -1231], [-156, -1231]], true),
      road(8, [[-496, -1328], [-496, -1122]]),
      road(9, [[-159, -1328], [-159, -1231]]),
      road(12, [[-550, -918], [-378, -918], [-167, -918]], true),
      road(9, [[-220, -977], [-220, -797]]),
      road(9, [[-550, -861], [-435, -859], [-222, -865]])
    ],
    palms: [[-552, -1117], [-528, -1119], [-477, -1118], [-449, -1117],
      [-220, -1117], [-141, -1150], [-144, -1285], [-545, -978], [-422, -979], [-155, -973]],
    pads: [green(-297, -866, 32, 45), green(-147, -1289, 25, 34)]
  }, northBasinY),
  relocateDistrict({
    name: 'North Quay and Seabreeze Marina', kind: 'marina',
    plots: [[160,-1268,46,54],[239,-1288,72,61],[336,-1290,66,64],[425,-1280,68,58],
      [521,-1277,67,58],[615,-1269,74,71],[237,-1200,60,35],[174,-1163,70,35],
      [179,-926,55,47],[176,-836,68,57],[234,-872,41,43],
      [620,-947,71,55],[627,-861,68,59]],
    roads: [
      road(13, [[130,-1323],[331,-1329],[654,-1328]], true),
      road(10, [[202,-1327],[200,-1222],[215,-1201]]),
      road(10, [[143,-952],[147,-832]]),
      road(10, [[657,-971],[653,-848],[651,-796]])
    ],
    palms: [[126,-1299],[129,-1256],[131,-1216],[131,-1176],[126,-948],[126,-898],[126,-856],
      [272,-957],[278,-904],[563,-925],[567,-864],[666,-971]],
    pads: [parking(325,-1210,45,35),green(234,-933,38,29),green(599,-814,38,25)]
  }, northMarinaY)
];

function roadBanks(street) {
  const pieces = [], margin = street.width * .65;
  let run = [];
  const flush = () => {
    if (run.length > 1) {
      const points = run.filter(([x, y], index) => {
        if (index === 0 || index === run.length - 1) return true;
        const [ax, ay] = run[index - 1], [bx, by] = run[index + 1];
        return Math.abs((x - ax) * (by - y) - (y - ay) * (bx - x)) > 1e-7;
      });
      pieces.push({ ...street, points });
    }
    run = [];
  };
  for (let i = 1; i < street.points.length; i++) {
    const [x, y] = street.points[i - 1], [endX, endY] = street.points[i];
    const dx = endX - x, dy = endY - y, distance = Math.hypot(dx, dy);
    if (!distance) continue;
    const steps = Math.ceil(distance / 8), shiftX = -dy * margin / distance, shiftY = dx * margin / distance;
    for (let j = i === 1 ? 0 : 1; j <= steps; j++) {
      const px = x + dx * j / steps, py = y + dy * j / steps;
      if (!isCanalWater(px, py) && !isCanalWater(px + shiftX, py + shiftY) &&
          !isCanalWater(px - shiftX, py - shiftY)) run.push([px,py]);
      else flush();
    }
  }
  flush();
  return pieces;
}

export const FORT_LAUDERDALE_DISTRICTS = districts.map(district => ({
  ...district,
  plots: district.plots.filter(plot => clearCanalLot(...plot)),
  pads: (district.pads ?? []).filter(pad => clearCanalLot(pad.x, pad.z, pad.w, pad.d, pad.angle)),
  palms: district.palms.filter(([x, z]) => clearCanalLot(x, z, 1.5, 1.5)),
  roads: district.roads.flatMap(roadBanks)
}));

function addSouthMarina(o) {
  // Landward street connections preserve the open mouths at the river.
  o.land(200, 5, 680, 22);
  o.land(549, -257, 680, -218);
  o.bank([[489, 414], [680, 414], [616, 542], [489, 542]]);
  o.land(489, 542, 616, 774);
  o.bank(roundedShore([[245,770],[616,770],[616,912],[245,912]], 28));
  o.bank(roundedShore([[-560,780],[-235,780],[-235,909],[-560,909]], 28));
  o.bank([[-235, 780], [-195, 780], [-224, 822], [-235, 822]]);
  // A through face for larger yachts and an inside leisure-boat basin.
  // Feed the small-craft slips from the shoreward headwalk. The entrance
  // faces the river to the north, away from the shallows at the south end.
  const floating = { floating:true };
  o.pier(174, 754, 182, 894, floating);
  o.pier(182, 866, 255, 876, floating);
  o.pier(239, 790, 247, 866, floating);
  for (const y of [805, 830, 855]) o.pier(219, y, 239, y + 2.5, floating);
  for (const [x,y,heading,length,beam] of [
    [228, 800.75, 180, 18, 5.6],
    [228, 813, 180, 19, 5.5],
    [228, 838, 180, 20, 5.8]
  ]) o.boat(x, y, heading, length, beam);
}

export function buildFortLauderdaleDistricts(o) {
  addSouthMarina(o);
}
