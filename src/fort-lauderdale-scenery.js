// Decorative scenery in fixed world metres. Shorelines and berth clearance are
// managed by the harbour layout. Plots are reserved envelopes, including yards.
const HOUSE_WALLS = ['#eee4d2', '#e8d3b6', '#dce3db', '#e5ded2', '#e7c7b7', '#e0e3d8'];
const HOUSE_ROOFS = ['#ad7960', '#919c98', '#b18f73', '#788580', '#b2775e', '#c0b5a3'];
const LAWNS = ['#93a877', '#8fa477', '#859b6c', '#9cae7d'];
const GLASS = ['#637f88', '#76919a', '#526e78', '#728a92'];
const COMMERCIAL_WALLS = ['#ddd9ca', '#d9dddc', '#e8e1d2', '#dfd5c6'];
const SHOP_AWNINGS = ['#769fa4', '#87977c', '#b58168', '#7d8e97'];
const CAR_PAINT = ['#d7d8d4', '#65717b', '#963e37', '#bbb7a6', '#537585'];
const choose = (list, index) => list[index % list.length];

function hipGeometry(THREE) {
  const positions = [
    -.5, 0, -.5, .5, 0, -.5, .5, 0, .5, -.5, 0, .5,
    -.24, 1, 0, .24, 1, 0
  ];
  // Split the slope into separate planes for the crisp break at the ridge.
  const roof = new THREE.BufferGeometry();
  roof.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  roof.setIndex([0,4,5, 0,5,1, 1,5,2, 2,5,4, 2,4,3, 3,4,0, 0,1,2, 0,2,3]);
  const faces = roof.toNonIndexed();
  roof.dispose();
  faces.computeVertexNormals();
  return faces;
}

function palmGeometry(THREE) {
  const leaf = new THREE.BufferGeometry();
  leaf.setAttribute('position', new THREE.Float32BufferAttribute([
    0, 0, 0, .32, .18, -.5, .72, .045, -.3, 1, -.24, 0,
    .72, .045, .3, .32, .18, .5, .34, .23, 0, .73, .095, 0
  ], 3));
  leaf.setIndex([0,6,1, 0,5,6, 1,6,2, 2,6,7, 2,7,3, 3,7,4, 4,7,6, 4,6,5]);
  leaf.computeVertexNormals();
  return leaf;
}

function createBatches(THREE, group) {
  const shapes = {
    box: [new THREE.BoxGeometry(1, 1, 1), 'Walls, paths and waterfront details'],
    hip: [hipGeometry(THREE), 'Tile and pavilion roofs'],
    cylinder: [new THREE.CylinderGeometry(1, 1, 1, 8), 'Palm trunks and yard fittings'],
    tree: [new THREE.SphereGeometry(1, 6, 4), 'Garden canopies'],
    palm: [palmGeometry(THREE), 'Palm crowns']
  };
  const pieces = Object.fromEntries(Object.keys(shapes).map(key => [key, []]));
  const add = (shape, color, x, y, z, w, h, d, angle = 0) =>
    pieces[shape].push({ color, x, y, z, w, h, d, angle });
  const flush = () => {
    const matrix = new THREE.Matrix4(), object = new THREE.Group(), color = new THREE.Color();
    for (const [key, [geometry, name]] of Object.entries(shapes)) {
      const items = pieces[key];
      if (!items.length) {
        geometry.dispose();
        continue;
      }
      const material = new THREE.MeshStandardMaterial({roughness: .88});
      if (key === 'palm') material.side = THREE.DoubleSide;
      const mesh = new THREE.InstancedMesh(geometry, material, items.length);
      mesh.name = name;
      for (const [i, part] of items.entries()) {
        object.position.set(part.x, part.y, part.z);
        object.rotation.y = -part.angle;
        object.scale.set(part.w, part.h, part.d);
        matrix.compose(object.position, object.quaternion, object.scale);
        mesh.setMatrixAt(i, matrix);
        mesh.setColorAt(i, color.set(part.color));
      }
      mesh.computeBoundingSphere();
      group.add(mesh);
    }
  };
  return { add, flush };
}

// Place each ornament in the lot's coordinate system before it is batched.
function plotParts(add, ground, [x,z,w,d,angle = 0]) {
  const cx = Math.cos(angle), cz = Math.sin(angle);
  const local = (shape, color, u, y, v, width, height, depth, turn = 0) =>
    add(shape, color, x + u*cx - v*cz, ground + y, z + u*cz + v*cx, width,height,depth,angle + turn);
  return {
    w, d,
    part: local,
    box: (color,u,y,v,width,height,depth,turn) => local('box',color,u,y,v,width,height,depth,turn)
  };
}

function plant(part, u, v, index, palm = true) {
  if (palm) {
    const height = 3.9 + index % 7 * .41;
    part('cylinder', '#8c806a', u,height / 2,v,.13,height,.13);
    for (let i=0;i<7;i++) {
      const angle = i * Math.PI * 2/7 + index*.52;
      part('palm', i % 2 ? '#688551' : '#4e7849', u,height,v,1.6 + (i + index)%3*.24,.8,.51,angle);
    }
    return;
  }
  const height = 2.4 + index % 4*.46;
  part('cylinder', '#85765b', u,height / 2,v,.19,height,.19);
  part('tree', choose(['#667f54','#768e5b','#598156'],index), u,height,v,1.65,1.37,1.78,index);
}

function house({w,d,part,box}, index) {
  const wall = choose(HOUSE_WALLS,index), roof = choose(HOUSE_ROOFS,index * 7);
  const width = w*.59, depth = d*(index%4===0 ? .48 : .51);
  const height = d >= 25 && index % 4 === 1 ? 6.9 : 4.0 + index % 3*.46;
  const front = -.07*d, glass = choose(GLASS,index + 2);
  box(choose(LAWNS,index),0,.055,0,w*.98,.1,d*.98);
  box('#c6bda9',width*.33,.109,-d*.34,w*.23,.085,d*.32);
  box(wall,0,.1+height/2,front,width,height,depth);
  box('#e3dece',0,height+.115,front,width+.95,.21,depth+.95);
  if (index % 5 === 2) {
    // Low-slung contemporary stucco beside the hipped tile houses.
    box(roof,0,height+.32,front,width+.98,.24,depth+.98);
    box(wall,width*.15,height+.83,front,width*.55,.83,depth*.61);
    box('#9ca8a3',width*.15,height+1.32,front,width*.57,.16,depth*.63);
  } else {
    part('hip',roof,0,height+.22,front,width+.96,1.55 + index % 3*.31,depth+.96);
  }
  const face = front-depth/2-.018, rear = front+depth/2+.018;
  const pane = Math.min(width*.20,3.1);
  for (const u of [-width*.29,width*.25]) {
    box('#c6cbbe',u,2.48,face,pane+.23,1.72,.12);
    box(glass,u,2.53,face-.075,pane,1.45,.075);
    box(glass,u,2.35,rear,pane,1.38,.075);
  }
  box('#786e5a',-.06*width,1.36,face,.98,2.4,.08);
  box('#c5b497',-.06*width,2.86,face-.54,2.2,.16,1.37);
  box(glass,width/2+.028,2.52,front-.07*depth,.08,1.35,depth*.55);
  if (height > 6) {
    box(glass,0,5.46,face,width*.65,1.28,.10);
    box('#dedacc',0,4.72,face-.41,width*.73,.18,.92);
    box('#b1c6c6',0,5.12,face-.84,width*.65,.60,.06);
  }
  if (w >= 20 && d >= 23 && index % 3 !== 1) {
    const poolW = Math.min(w*.48,13), poolD = Math.min(d*.20,6.5);
    box('#d9cbaf',-w*.14,.13,d*.35,poolW+1.6,.12,poolD+1.45);
    box('#569caa',-w*.14,.194,d*.35,poolW,.03,poolD);
    box('#91c2c2',-w*.14-poolW*.36,.213,d*.35,poolW*.23,.019,poolD*.86);
  }
  plant(part,w*.39,d*.29,index,index % 4 !== 2);
  if (w > 27 && index % 2 === 0) plant(part,-w*.39,-d*.37,index+3);
}

function car(box, x, y, z, index, angle = 0) {
  box(choose(CAR_PAINT,index),x,y+.49,z,1.91,.57,4.12,angle);
  box('#667781',x,y+.92,z,1.53,.41,2.28,angle);
  box(choose(CAR_PAINT,index),x,y+1.14,z,1.39,.13,1.48,angle);
}

function parking({ w,d,box }, index, paint = '#737a77') {
  box(paint,0,.06,0,w,.11,d);
  if (w < 9 || d < 9) return;
  const lanes = d > 17 ? [-d*.30,d*.30] : [0];
  const spaces = Math.min(12, Math.floor((w - 2)/3.25));
  for (const z of lanes) {
    for (let i=0;i<spaces;i++) {
      const u = (i - (spaces - 1)/2)*3.25;
      box('#d5d1c1',u-1.625,.12,z,.10,.026,5.2);
      if ((i + index)%3 !== 1) car(box,u,.118,z,i+index);
    }
  }
}

function commercial({w,d,part,box}, index, marina = false) {
  const width = w*.76, depth = d*.54;
  const front = -.04*d, face = front-depth/2;
  const height = marina ? 4.9 + index % 3*1.45 : 6.8 + (index*3)%7*2.03;
  const wall = choose(COMMERCIAL_WALLS,index), glass = choose(GLASS,index);
  const trim = choose(SHOP_AWNINGS,index);
  box('#b6b2a3',0,.06,0,w*.98,.11,d*.98);
  box(wall,0,height/2+.11,front,width,height,depth);
  box('#c4c9c3',0,height+.16,front,width+1.1,.26,depth+1.0);
  if (marina || index % 5 === 4) part('hip',trim,0,height+.29,front,width+1.37,Math.min(3.4,depth*.24),depth+1.22);
  else {
    box('#9eaaa8',width*.19,height+.63,front,width*.25,.82,depth*.43);
    box('#d9d7c9',width*.19,height+1.11,front,width*.29,.22,depth*.49);
  }
  for (let y=2.38;y<height-.9;y+=3.03) {
    for (const sign of [-1,1]) {
      box(glass,0,y,front + sign*(depth/2+.04),width-2.1,1.32,.08);
      box(glass,sign*(width/2+.037),y,front,.08,1.32,depth-1.8);
      if (!marina) box(wall,0,y+1.1,front+sign*(depth/2+.05),width+.26,.22,.18);
    }
    for (let x=-width*.36;x<=width*.41;x+=Math.max(2.7,width*.18)) {
      box('#c8cbc0',x,y,face-.094,.12,1.35,.085);
    }
  }
  box(trim,0,3.28,face-1.02,width*.85,.37,2.12);
  const stalls = Math.min(9,Math.floor(width/3.65));
  for (let i=0;i<stalls;i++) {
    const x = (i-(stalls-1)/2)*3.65, z=d*.36;
    box('#d2cabb',x-1.825,.123,z,.12,.023,4.9);
    if ((i + index) % 3 === 0 && d>16) car(box,x,.12,z,index+i);
  }
  plant(part,w*.44,-d*.37,index,true);
  if (w > 32) plant(part,-w*.43,d*.39,index+3);
}

function boatyard({w,d,part,box}, index) {
  const wall = choose(['#c3c4b5','#b8bebb','#d7cdbc'],index), roof = choose(['#7e9393','#a8a99d','#81928c'],index);
  const width=w*.80, depth=d*.57, height=6.8 + (index%3)*2;
  box('#a8ac9f',0,.06,0,w*.99,.11,d*.99);
  box(wall,0,.11+height/2,-d*.07,width,height,depth);
  part('hip',roof,0,.11+height,-d*.07,width+1.1,1.83,depth+.9);
  const end = -d*.07+depth/2;
  for (const u of [-width*.30,0,width*.30]) {
    box('#6f8689',u,.33*height,end+.025,width*.19,.66*height,.1);
    box('#8d9b98',u,.54*height,end+.10,width*.18,.14,.055);
    box('#a8b9b6',u,.55*height,end+.13,width*.15,.45,.05);
  }
  box('#c39e67',-.21*w,.86,.38*d,w*.23,1.47,d*.115);
  box('#8b9490',.27*w,.95,.40*d,w*.14,1.63,d*.115);
  if (index % 2===0 && w>35) {
    part('cylinder','#a3afab',w*.44,1.6,d*.09,1.35,3,1.35);
    part('cylinder','#d6d5c4',w*.44,3.19,d*.09,1.42,.18,1.42);
  }
}

function pocketPark({w,d,part,box}, index) {
  box(choose(LAWNS,index),0,.06,0,w,.11,d);
  box('#c6c2ae',0,.12,0,w*.80,.09,1.8);
  box('#c6c2ae',0,.12,0,1.8,.09,d*.82);
  for (let i=0;i<4;i++) {
    const u = (i%2 ? 1 : -1)*w*.32, v = (i<2 ? 1 : -1)*d*.30;
    plant(part,u,v,index+i,i!==1);
    if (w>14 && d>12) {
      box('#a89572',u,.51,Math.sign(v)*2.4,2.6,.18,.50);
      box('#a89572',u,.77,Math.sign(v)*2.7,2.6,.32,.14);
    }
  }
}

const BUILD_PLOT = {
  residential: house,
  commercial,
  marina: (plot,index) => commercial(plot,index,true),
  yard: boatyard,
  park: pocketPark
};

function streetSurface(THREE, buffers, points, width, ground) {
  if (points.length < 2) return;
  const normals = [];
  for (let i=1;i<points.length;i++) {
    const [x,z] = points[i-1], [nextX,nextZ] = points[i];
    const length = Math.hypot(nextX-x,nextZ-z);
    normals.push([(z-nextZ)/length,(nextX-x)/length]);
  }
  const shoulder = .925;
  const half = width/2;
  const sections = points.map(([x,z],i) => {
    const before = normals[Math.max(0,i-1)], after = normals[Math.min(i,normals.length-1)];
    const scale = 1 / Math.max(.65,1 + before[0]*after[0] + before[1]*after[1]);
    return [x,z,(before[0]+after[0])*scale,(before[1]+after[1])*scale];
  });
  // Adjacent strips meet without an underlying coplanar sidewalk. The road
  // surface sits a touch higher so crossings read clearly in elevated views.
  const bands = [
    [half+shoulder,half,.108,'#b1b4a8'],
    [half,-half,.17,'#555e5d'],
    [-half,-half-shoulder,.108,'#b1b4a8']
  ];
  for (const [left,right,height,paint] of bands) {
    const color = new THREE.Color(paint), rgb = [color.r,color.g,color.b];
    const edges = sections.map(([x,z,nx,nz]) => [
      [x+nx*left,ground+height,z+nz*left], [x+nx*right,ground+height,z+nz*right]
    ]);
    for (let i=1;i<edges.length;i++) {
      const [a,b] = edges[i-1], [c,d] = edges[i];
      for (const vertex of [a,c,b,b,c,d]) {
        buffers.positions.push(...vertex);
        buffers.colors.push(...rgb);
      }
    }
  }
}

function roadNetwork(THREE, add, buffers, road, ground) {
  const {points, width, main = false} = road;
  streetSurface(THREE,buffers,points,width,ground);
  if (!main) return;
  for (let i=1;i<points.length;i++) {
    const [x,z] = points[i-1];
    const dx = points[i][0]-x, dz = points[i][1]-z, length = Math.hypot(dx,dz);
    const angle = Math.atan2(dz,dx);
    for (let along=6;along<length-5;along+=10.5) {
      const t=along/length;
      add('box','#dbc178',x+dx*t,ground+.209,z+dz*t,4.1,.034,.14,angle);
    }
  }
}

export function createFortLauderdaleScenery(THREE, districts) {
  const group = new THREE.Group();
  group.name = 'Fort Lauderdale districts';
  const {add,flush} = createBatches(THREE,group);
  const roads = {positions:[],colors:[]};
  let variant = 0;
  for (const district of districts) {
    const {kind,ground = 1.6,plots = [],palms = [],pads = []} = district;
    const build = BUILD_PLOT[kind];
    for (const plot of plots) build(plotParts(add,ground,plot),variant++);
    for (const [x,z] of palms) {
      plant(plotParts(add,ground,[x,z]).part,0,0,variant++);
    }
    for (const {x,z,w,d,color,angle = 0,type} of pads) {
      const lot = plotParts(add,ground,[x,z,w,d,angle]);
      if (type==='parking') parking(lot,variant++,color);
      else lot.box(color,0,.058,0,w,.10,d);
    }
    for (const road of district.roads ?? []) roadNetwork(THREE,add,roads,road,ground);
  }
  flush();
  if (roads.positions.length) {
    const streetGeometry = new THREE.BufferGeometry();
    streetGeometry.setAttribute('position',new THREE.Float32BufferAttribute(roads.positions,3));
    streetGeometry.setAttribute('color',new THREE.Float32BufferAttribute(roads.colors,3));
    streetGeometry.computeVertexNormals();
    const street = new THREE.Mesh(streetGeometry, new THREE.MeshStandardMaterial({roughness:.95,vertexColors:true}));
    street.name = 'Streets and sidewalks';
    group.add(street);
  }
  return group;
}

// The traffic yacht shares its metre dimensions with planning and collision.
export function createHarbourTrafficYacht(THREE, length, beam, { name, hullPaint }) {
  const group = new THREE.Group();
  group.name = name;
  const deckPaint = '#b79368';
  const cabinPaint = '#f4f0e6';
  const glassPaint = '#23394b';
  const trim = '#536373';
  const half = beam / 2;
  const shape = [
    [-.5,.75,1.62], [-.46,.91,1.79], [-.28,.99,1.91], [-.09,1,1.97],
    [.12,.96,2.10], [.28,.80,2.32], [.40,.51,2.52], [.47,.23,2.63], [.5,0,2.69]
  ];
  const positions = [], colors = [], indices = [];
  const color = new THREE.Color();
  const vertex = (x, y, z, paint) => {
    positions.push(x, y, z);
    color.set(paint);
    colors.push(color.r, color.g, color.b);
  };
  const quad = (a,b,c,d) => indices.push(a,b,c,c,b,d);
  for (const [station, width, sheer] of shape) {
    const w = width * half, x = station * length;
    vertex(x, sheer, -w, deckPaint);
    vertex(x, sheer - .11, -w, trim);
    vertex(x, sheer - .26, -w * .993, hullPaint);
    vertex(x, -.12, -w * .85, hullPaint);
    vertex(x, -1.48 + (1 - width) * 1.25, 0, '#24303a');
    vertex(x, -.12, w * .85, hullPaint);
    vertex(x, sheer - .26, w * .993, hullPaint);
    vertex(x, sheer - .11, w, trim);
    vertex(x, sheer, w, deckPaint);
  }
  const ring = 9;
  for (let start = ring; start < shape.length * ring; start += ring) {
    for (let side = 0; side < ring; side++) {
      const next = (side + 1) % ring;
      quad(start - ring + side, start + side, start - ring + next, start + next);
    }
  }
  for (let side = 1; side < ring - 1; side++) indices.push(0, side, side + 1);
  const hull = new THREE.BufferGeometry();
  hull.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  hull.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  hull.setIndex(indices);
  hull.computeVertexNormals();
  const hullMesh = new THREE.Mesh(hull,
    new THREE.MeshStandardMaterial({vertexColors:true, roughness:.39}));
  hullMesh.name = 'Raked motor yacht hull';
  group.add(hullMesh);

  const cabin = new THREE.Shape();
  const afterEnd = -.29 * length, frontEnd = .26 * length;
  const cabinWidth = beam * .76;
  cabin.moveTo(afterEnd,1.88);
  cabin.lineTo(frontEnd,2.20);
  cabin.quadraticCurveTo(frontEnd - .34,3.65,frontEnd - 1.30,4.22);
  cabin.lineTo(afterEnd + .80,4.22);
  const bridge = new THREE.Shape();
  const bridgeAft = -.18 * length, bridgeFore = .16 * length;
  bridge.moveTo(bridgeAft,4.20);
  bridge.lineTo(bridgeFore,4.20);
  bridge.quadraticCurveTo(bridgeFore - .35,5.10,bridgeFore - .90,5.38);
  bridge.lineTo(bridgeAft + .55,5.38);
  const shell = (outline, paint, roughness, width, name) => {
    const geometry = new THREE.ExtrudeGeometry(outline, {depth:width,bevelEnabled:false});
    geometry.translate(0, 0, -width / 2);
    const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({color:paint,roughness}));
    mesh.name = name;
    group.add(mesh);
  };
  shell(cabin,cabinPaint,.35,cabinWidth,'Main cabin');
  shell(bridge,glassPaint,.18,cabinWidth*.76,'Raked bridge glazing');

  const cabinRoof = frontEnd - afterEnd - 1.55;
  const roofLength = bridgeFore - bridgeAft - .35;
  const roofX = (bridgeFore + bridgeAft) / 2 - .32;
  const pieces = [
    [(afterEnd + frontEnd) / 2 - .20,4.22,0,cabinRoof,.22,cabinWidth + .30,cabinPaint],
    [roofX,5.43,0,roofLength,.20,cabinWidth*.84,cabinPaint],
    [roofX - .9,5.66,0,1.25,.28,.74,cabinPaint],
    [roofX - .9,6.12,0,.12,.75,.12,trim],
    [roofX - .9,6.52,0,.62,.10,.17,cabinPaint]
  ];
  for (const side of [-1,1]) {
    const cafeWindowLength = (frontEnd - afterEnd - 3.7) / 5;
    for (let pane = 0; pane < 5; pane++) {
      pieces.push([afterEnd + 1.85 + cafeWindowLength * (pane + .5),3.31,side*cabinWidth/2,
        cafeWindowLength-.12,.75,.08,glassPaint]);
    }
    for (const at of [.22,.48,.74]) {
      pieces.push([bridgeAft + at*roofLength,4.80,side*cabinWidth*.38,.085,1.03,.065,cabinPaint]);
    }
    // Leave the teak foredeck and stern terrace visible in the silhouette.
    pieces.push([-.395*length,2.34,side*half*.79,.16*length,.055,.055,trim]);
    for (const station of [-.455,-.395,-.335,.308,.373]) {
      const forward = station > 0;
      const z = (station > .32 ? .47 : .73) * half * side;
      pieces.push([station*length,forward ? 2.70 : 2.10,z,.058,.56,.058,trim]);
    }
  }
  const detail = new THREE.InstancedMesh(new THREE.BoxGeometry(1,1,1),
    new THREE.MeshStandardMaterial({roughness:.48}),pieces.length);
  const matrix = new THREE.Matrix4();
  for (const [i, [x,y,z,w,h,d,paint]] of pieces.entries()) {
    detail.setMatrixAt(i,matrix.makeScale(w,h,d).setPosition(x,y,z));
    detail.setColorAt(i,color.set(paint));
  }
  detail.name = 'Yacht capping, glazing and deck fittings';
  detail.computeBoundingSphere();
  group.add(detail);
  return group;
}
