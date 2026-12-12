import { PIER_66, PIER_66_BRIDGE_FENDERS } from './pier66.js?v=20261212-fort-lauderdale-docks';
import { clearCanalLot } from './harbour-inlets.js?v=20261212-fort-lauderdale-docks';

const concrete = '#d5d7d1';
const sidewalk = '#b2b7b3';
const asphalt = '#515958';
const paleStripe = '#e9e5d8';
const amberStripe = '#e9b354';

function addPiece(batch, color, x, y, z, width, height, depth, rotation) {
  batch.push({ color, position: [x, y, z], scale: [width, height, depth], rotation });
}

function batchPieces(THREE, parent, name, geometry, pieces) {
  const material = new THREE.MeshStandardMaterial({ roughness: .84 });
  const mesh = new THREE.InstancedMesh(geometry, material, pieces.length);
  const object = new THREE.Group();
  const color = new THREE.Color();
  mesh.name = name;
  pieces.forEach((piece, index) => {
    object.position.set(...piece.position);
    object.scale.set(...piece.scale);
    if (piece.rotation) object.quaternion.copy(piece.rotation);
    else object.quaternion.identity();
    object.updateMatrix();
    mesh.setMatrixAt(index, object.matrix);
    mesh.setColorAt(index, color.set(piece.color));
  });
  mesh.computeBoundingSphere();
  parent.add(mesh);
}

function buildBridge(THREE, parent) {
  const { bridge } = PIER_66;
  const group = new THREE.Group();
  group.name = 'SE 17th Street Causeway Bridge';
  group.position.set(bridge.x, 0, bridge.y);
  group.rotation.y = -bridge.angle;
  parent.add(group);
  const boxes = [];
  const xAxis = new THREE.Vector3(1, 0, 0);
  const orient = new THREE.Group();
  const beam = (batch, color, from, to, height, width) => {
    const delta = new THREE.Vector3(...to).sub(new THREE.Vector3(...from));
    const length = delta.length();
    const rotation = orient.quaternion.clone().setFromUnitVectors(xAxis, delta.normalize());
    addPiece(batch, color, ...from.map((value, axis) => (value + to[axis]) / 2),
      length, height, width, rotation);
  };
  const top = bridge.closedClearance + 1.6;
  const roadHalf = bridge.carriagewayWidth * .5;
  const approachEnd = bridge.length / 2;
  const crowns = [[bridge.hingeOffset, top], [90, top - .6], [152, 13.7],
    [214, 8.7], [approachEnd, 1.8]];
  const leaves = [];

  for (const side of [-1, 1]) {
    const cabinet = side * (bridge.hingeOffset + 9.3);
    for (const z of [-8.65, 8.65]) {
      for (let i = 1; i < crowns.length; i++) {
        const [x0, y0] = crowns[i - 1];
        const [x1, y1] = crowns[i];
        const span = (color, lift, shift, height, width) =>
          beam(boxes, color, [side * x0, y0 + lift, z + shift],
            [side * x1, y1 + lift, z + shift], height, width);
        span(concrete, -.83, 0, 1.6, bridge.carriagewayWidth);
        span(asphalt, .02, 0, .15, bridge.carriagewayWidth - 3.4);
        span(amberStripe, .16, -4.7, .022, .13);
        span(paleStripe, .16, 4.35, .022, .14);
        for (let x = x0 + 3; x < x1 - 3; x += 7.5) {
          const y = y0 + (y1 - y0) * (x - x0) / (x1 - x0);
          addPiece(boxes, paleStripe, side * x, y + .16, z - .15, 2.9, .025, .16);
        }
        for (const edge of [-1, 1]) {
          span(sidewalk, .16, edge * (roadHalf - .7), .28, 1.2);
          span(concrete, .66, edge * (roadHalf - .17), .46, .32);
        }
      }
      for (const station of [68, 104, 164, 223, 271]) {
        const y = station <= 90 ? top - 1 : top - 1 - (station - 90) * .081;
        addPiece(boxes, concrete, side * station, (y - .3) / 2, z, 2.8, y + .3, 2.7);
        addPiece(boxes, sidewalk, side * station, y - .7, z, 4.5, 1.0, 6.1);
      }

      const pivot = new THREE.Group();
      pivot.position.set(side * bridge.hingeOffset, bridge.closedClearance, z);
      pivot.name = 'Bascule leaf';
      group.add(pivot);
      const leaf = [];
      const centre = -side * bridge.hingeOffset / 2;
      // Steel soffit defines the closed clearance. Recess the surrounding concrete from its face.
      addPiece(leaf, concrete, centre, .84, 0, bridge.hingeOffset, 1.48, bridge.carriagewayWidth);
      addPiece(leaf, '#46575e', centre, .2, 0, bridge.hingeOffset - .8, .4, 9.7);
      addPiece(leaf, asphalt, centre, 1.61, 0, bridge.hingeOffset, .15, bridge.carriagewayWidth - 3.4);
      addPiece(leaf, amberStripe, centre, 1.74, -4.7, bridge.hingeOffset, .025, .13);
      addPiece(leaf, paleStripe, centre, 1.74, 4.35, bridge.hingeOffset, .025, .14);
      for (const edge of [-1, 1]) {
        addPiece(leaf, sidewalk, centre, 1.74, edge * (roadHalf - .72), bridge.hingeOffset, .26, 1.25);
        addPiece(leaf, concrete, centre, 2.19, edge * (roadHalf - .19), bridge.hingeOffset, .32, .3);
      }
      batchPieces(THREE, pivot, 'Road and parapets', new THREE.BoxGeometry(1, 1, 1), leaf);
      leaves.push({ pivot, side });
    }
    // Three concrete delta ribs carry each pair of roadway decks.
    for (const z of [-14.2, 0, 14.2]) {
      const foot = [side * 31, .3, z];
      beam(boxes, concrete, foot, [side * 23.5, top - 1.0, z], 3.1, 2.1);
      beam(boxes, concrete, foot, [side * 47.5, top - 1.1, z], 3.3, 2.1);
      addPiece(boxes, concrete, side * 35.4, top - 2.1, z, 24.5, 2.3, 2.7);
    }
    addPiece(boxes, concrete, side * 31.4, 1.05, 0, 8.4, 2.1, bridge.deckWidth);
    for (const z of [-13.8, 13.8]) {
      addPiece(boxes, '#4d5455', cabinet, top + .7, z, .27, 1.4, .35);
      addPiece(boxes, '#c94843', cabinet, top + 1.4, z, .6, .35, .65);
    }
  }

  // The tender's house sits next to the east set of leaves.
  addPiece(boxes, '#e2ded2', 43, top + 2.0, -15.9, 6.6, 4.0, 5.2);
  addPiece(boxes, '#719397', 43, top + 2.75, -18.53, 5.6, 1.0, .09);
  addPiece(boxes, '#719397', 39.66, top + 2.75, -15.9, .09, 1.0, 4.5);
  addPiece(boxes, '#96aaa9', 43, top + 4.2, -15.9, 7.1, .4, 5.65);
  batchPieces(THREE, group, 'Concrete spans and trestles', new THREE.BoxGeometry(1, 1, 1), boxes);

  const fenderMaterial = new THREE.MeshStandardMaterial({ color: '#3d3a31', roughness: .95 });
  PIER_66_BRIDGE_FENDERS.forEach(polygon => {
    const shape = new THREE.Shape();
    polygon.forEach(([x, z], i) => i ? shape.lineTo(x, -z) : shape.moveTo(x, -z));
    shape.closePath();
    const geometry = new THREE.ExtrudeGeometry(shape, { depth: 1.45, bevelEnabled: false });
    geometry.rotateX(-Math.PI / 2);
    geometry.translate(0, -.3, 0);
    const fender = new THREE.Mesh(geometry, fenderMaterial);
    fender.name = 'Bridge protection fender';
    group.add(fender);
  });

  return fraction => {
    for (const { pivot, side } of leaves) {
      pivot.rotation.z = -side * bridge.raisedAngle * Math.min(1, Math.max(0, fraction));
    }
  };
}

function addWaterfrontParking(boxes) {
  const colours = ['#d2d1c7','#7d8d91','#82736b','#5f696d'];
  // Small bays beside the shore path give the approaches a familiar metre-scale reference.
  for (const [lot, [x,z]] of [[109,103],[129,196],[-172,171]].entries()) {
    if (!clearCanalLot(x, z, 16.1, 13.6)) continue;
    addPiece(boxes,'#777d76',x,1.69,z,16.1,.17,13.6);
    for (let bay = -2; bay <= 2; bay++) {
      const station = x + bay * 2.65;
      addPiece(boxes,'#d5d1c3',station-1.325,1.79,z+3,.10,.02,5.1);
      if ((bay + 2 + lot) % 3 === 1) continue;
      const paint = colours[(bay + 2 + lot) % colours.length];
      addPiece(boxes,'#3a4241',station,1.98,z+2.9,1.81,.38,4.25);
      addPiece(boxes,paint,station,2.38,z+2.9,1.81,.50,4.35);
      addPiece(boxes,'#5a727a',station,2.84,z+3.12,1.61,.42,2.34);
      addPiece(boxes,paint,station,3.077,z+3.22,1.53,.084,1.65);
    }
    addPiece(boxes,'#d5d1c3',x+6.625,1.79,z+3,.10,.02,5.1);
  }
}

function buildWaterfront(THREE, group, extraPalmSpots) {
  const boxes = [];
  const cylinders = [];
  const triangles = [];
  const orient = new THREE.Group();
  const roof = '#7ca9a9';
  const cream = '#e5d9c4';
  const windows = '#668690';
  const lawns = [
    [278, -170, 124, 61, '#82936d'], [407, -150, 115, 76, '#889975'],
    [185, -66, 140, 35, '#9b9e78'], [195, 111, 106, 86, '#82986e'],
    [283, 212, 144, 67, '#889775'], [171, -290, 93, 30, '#83976e'],
    [-211, -174, 94, 53, '#8a9775'], [-288, -89, 137, 73, '#85926e'],
    [-149, -21, 111, 47, '#8b9a76'], [-247, 166, 121, 57, '#8c9b74'],
    [-285, 250, 132, 52, '#879873'], [-321, -271, 130, 33, '#889772']
  ];
  for (const [x, z, width, depth, color] of lawns) {
    if (clearCanalLot(x, z, width, depth)) addPiece(boxes, color, x, 1.62, z, width, .15, depth);
  }
  addWaterfrontParking(boxes);
  const buildings = [
    [143, -84, 33, 15, 6.1, roof, cream],
    [195, -110, 48, 21, 9.3, roof, cream],
    [227, -88, 25, 20, 5.5, '#9dafa6', '#d7d7cd'],
    [265, -158, 53, 36, 17.0, '#a4aa9b', '#c7ccbc'],
    [340, -179, 39, 52, 16.0, '#a9b4ad', cream],
    [294, -66, 54, 31, 15.0, '#a2b0ac', '#e3dccd'],
    [156, 62, 50, 37, 9.0, '#b0b4a4', '#d5d9cc'],
    [188, 130, 44, 32, 11.9, '#b3a18e', '#ddcdb4'],
    [143, 169, 31, 23, 8.5, '#8fa8a5', '#ddd9c8'],
    [-109, -33, 28, 15, 7.5, '#98a09b', '#d5d9cc'],
    [-126, 25, 35, 25, 9.0, '#93a0a3', '#e2d9c8'],
    [-151, -191, 28, 22, 7.2, '#b38d76', '#ddd2c1'],
    [-125, 80, 16, 18, 8.5, '#999682', '#d8cfb8'],
    [-188, 116, 23, 26, 12.0, '#729290', '#d9d9c9'],
    [143, -319, 22, 20, 8.2, '#b78973', '#e7dac1'],
    [185, -306, 25, 16, 6.2, '#a8947d', '#e4d7c0'],
    [226, -321, 17, 27, 7.9, '#ac8d72', '#e5d7c4'],
    [278, -336, 27, 18, 8.6, '#9b8972', '#ded7c3'],
    [311, -358, 22, 18, 6.9, '#ac8d75', '#dbd3b8'],
    [330, 123, 35, 27, 9.8, '#879295', '#d4d7c8'],
    [371, 169, 28, 23, 10.4, '#aa8d76', '#d8cabc'],
    [262, 213, 43, 26, 11.4, '#909e9d', '#cbcdbf'],
    [-232, -175, 43, 33, 13.5, '#95a2a2', '#d9d8c9'],
    [-270, -247, 54, 36, 17.0, '#8f9b9c', '#c7cfc9'],
    [-205, -256, 25, 26, 10.8, '#9d8f82', '#dfd6c5'],
    [-225, 138, 46, 25, 12.1, '#9a8e81', '#ddd4be'],
    [-275, 180, 33, 28, 14.3, '#a2adad', '#dbdacc'],
    [-289, 249, 41, 34, 9.5, '#a78b73', '#ded2be']
  ];
  for (const [x, z, width, depth, height, topColor, walls] of buildings) {
    if (!clearCanalLot(x, z, width + 1, depth + 1)) continue;
    addPiece(boxes, walls, x, 1.6 + height * .5, z, width, height, depth);
    addPiece(boxes, topColor, x, 1.72 + height, z, width + 1.0, .35, depth + 1.0);
    for (let floor = 3.9; floor < height + .6; floor += 3.1) {
      addPiece(boxes, windows, x, floor, z - depth * .5 - .02, width - 3, .85, .06);
      addPiece(boxes, windows, x - width * .5 - .02, floor, z, .06, .85, depth - 3);
    }
  }

  // Rounded resort tower and the teal-roofed pavilion at the marina head.
  addPiece(boxes, '#ddded0', 334, 3.3, -103, 39, 3.5, 35);
  addPiece(cylinders, '#c6cec4', 334, 31, -103, 13.3, 57.5, 11.5);
  for (let floor = 5.5; floor < 57; floor += 3.3) {
    addPiece(cylinders, '#667d86', 334, floor, -103, 13.45, .90, 11.65);
    addPiece(cylinders, '#dde0d5', 334, floor + .65, -103, 13.83, .23, 11.97);
  }
  addPiece(cylinders, '#dce2d9', 334, 59.8, -103, 13.5, 2.5, 11.7);
  addPiece(cylinders, '#ced4cb', 334, 64.0, -103, 9.9, 6.3, 8.6);
  addPiece(cylinders, '#e4e7dc', 334, 67.29, -103, 10.2, .51, 8.85);
  addPiece(cylinders, '#d2dcd5', 334, 68.25, -103, 7.3, 1.4, 6.6);
  for (let i = 0; i < 12; i++) {
    const angle = i * Math.PI / 6;
    orient.rotation.set(0, -angle, 0);
    const rotation = orient.quaternion.clone();
    addPiece(boxes, '#e6e7df', 334 + Math.cos(angle) * 9.5, 63,
      -103 + Math.sin(angle) * 8.35, 2.8, .32, .5, rotation);
  }
  addPiece(boxes, cream, 49, 2.55, -198.6, 6.2, 2.7, 9.5);
  addPiece(boxes, windows, 45.87, 2.95, -198.6, .07, .76, 7.4);
  addPiece(boxes, roof, 49, 4.15, -198.6, 6.9, .46, 10.3);

  const palmSpots = [
    [105, -70], [113, -78], [123, -82], [140, -75], [171, -81], [180, -97],
    [199, -96], [212, -97], [215, -127], [224, -139], [242, -104],
    [269, -102], [280, -134], [309, -151], [357, -124], [369, -112],
    [92, 48], [104, 75], [116, 96], [142, 114], [165, 166], [183, 184],
    [-91, -36], [-102, -31], [-114, 53], [-142, -192], [-180, -147],
    [118, -304], [131, -294], [159, -291], [206, -287],
    ...extraPalmSpots
  ];
  palmSpots.forEach(([x, z], index) => {
    if (!clearCanalLot(x, z, 1, 1)) return;
    const height = 3.5 + (index * 7 % 11) * .29;
    const lift = 1.6 + height;
    addPiece(cylinders, '#827b61', x, 1.6 + height / 2, z, .17, height, .17);
    for (let leaf = 0; leaf < 6; leaf++) {
      const angle = leaf * Math.PI / 3 + index;
      orient.rotation.set(0, -angle, -.25, 'YXZ');
      const rotation = orient.quaternion.clone();
      addPiece(boxes, leaf % 2 ? '#567d48' : '#466c41', x + Math.cos(angle),
        lift + .12, z + Math.sin(angle), 2.26, .18, .46, rotation);
    }
  });

  for (const [x, z, color] of PIER_66.channelMarks) {
    addPiece(cylinders, '#5b5545', x, 1.62, z, .15, 3.35, .15);
    if (color === 'red') {
      addPiece(triangles, '#f1e9da', x, 3.27, z, .88, .94, 1);
      addPiece(triangles, '#b63c37', x, 3.29, z, .76, .77, 1.12);
      addPiece(triangles, '#efc749', x, 3.26, z, .25, .25, 1.24);
    } else {
      addPiece(boxes, '#f0eade', x, 3.28, z, 1.42, 1.38, .07);
      addPiece(boxes, '#247b57', x, 3.28, z, 1.24, 1.18, .095);
      addPiece(boxes, '#efc749', x, 3.28, z, .45, .42, .12);
    }
  }

  batchPieces(THREE, group, 'Marina and resort detail', new THREE.BoxGeometry(1, 1, 1), boxes);
  batchPieces(THREE, group, 'Tower, palms and piles', new THREE.CylinderGeometry(1, 1, 1, 12), cylinders);
  const dayboard = new THREE.CylinderGeometry(1, 1, .045, 3).rotateX(-Math.PI / 2);
  batchPieces(THREE, group, 'Intracoastal triangles', dayboard, triangles);
}

export function createPier66Scene(THREE, extraPalmSpots = []) {
  const group = new THREE.Group();
  group.name = 'Pier Sixty-Six and the Intracoastal';
  const setOpen = buildBridge(THREE, group);
  setOpen(1);
  buildWaterfront(THREE, group, extraPalmSpots);
  return { group, setOpen };
}
