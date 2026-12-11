import { PIER_66, buildPier66Harbour } from './pier66.js?v=20261211-7';

/* Stern-To data: the hull outline, the playable yachts, the moored yachts' colours and the harbours.
   Pure data, shared by the game and its tests. Harbour coordinates are for the 50 m yacht; GEO scales them. */
export const HULL=[[24,0],[23.9,.28],[23.7,.49],[23.3,.8],[19,2.9],[10,4.5],[-5,4.7],[-25,4.3],
  [-25,-4.3],[-5,-4.7],[10,-4.5],[19,-2.9],[23.3,-.8],[23.7,-.49],[23.9,-.28]]; // Finer contact samples follow the round stem.
const STANDARD_102={spec:'15.6 m beam · Twin screw · about 18 kn',L:102,B:15.6,m:3.35e6,tA:630e3,tS:420e3,thr:85e3,bowThrusterArm:33.5,sternThr:60e3,kW:3200,kn:18,geo:2,missionIsland:[420,307.5],berthFingerExtension:18};
export const SHIPS={
 // Tunnel layouts list the longitudinal station and depth in metres for each unit.
 super:{spec:'2 × 1,200 kW · about 16 kn',L:50,B:9.4,m:5e5,tA:180e3,tS:125e3,thr:30e3,kW:1200,kn:16,
   tunnels:{bow:[[20,.83]]}},
 ls:{spec:'2 × 2,000 kW · about 17 kn',L:74,B:12.6,m:1.5e6,tA:360e3,tS:245e3,thr:55e3,sternThr:40e3,kW:2000,kn:17,geo:1.45,
   tunnels:{bow:[[29.6,1.05]],stern:[[-31.08,1.12]]}},
 standard102:{...STANDARD_102,tunnels:{bow:[[34.8,1.24],[32.2,1.97]],stern:[[-44.24,1.15],[-41.44,2.03]]}},
 // Y706 pilot card and trial profile. Shaft positions match the model's fittings.
 // The captain's handling notes inform the astern thrust and small residual walk.
 gow:{name:'M/Y Gow-zilla',spec:'2,658 GT · 2 × 3,492 kW · about 20 kn',L:86.01,B:14.2,gt:2658,m:2.15e6,
   tA:420e3,tS:360e3,propArm:2.55,propAlong:-36.84,propDepth:2.654,propHandedness:-1,propWalkScale:.10,rudderArm:-38.45,rudderLimitDeg:45,
   thr:56e3,sternThr:40e3,sternThrusterArm:-32,sternThrusterDepth:.4,
   kW:3492,kn:20,geo:2,missionIsland:[420,307.5],berthFingerExtension:18},
 ziggy:{...STANDARD_102},
 luminance:{name:'M/Y Big Bertha',spec:'138.8 m · 21 m beam · Twin screw',L:138.8,B:21,m:8.1e6,tA:1.12e6,tS:.72e6,thr:135e3,
   propArm:4.45,propAlong:-58.55,propDepth:3.55,rudderArm:-62.7,bowThrusterArm:52.65,bowThrusterDepth:2.15,kW:5600,kn:19,
   sternThr:110e3,sternThrusterArm:-56.25,sternThrusterDepth:1.65,sternThrusterHalfWidth:7.77,
   geo:2.5,missionIsland:[365,254],missionAnchorage:[300,268],berthFingerExtension:18},
};
export const LOOKS=[
 {hull:'#f3f5f6',side:'#c3ccd2',trim:'#22394a',deck:'#c8a878',s1:'#e4e9ec',s2:'#f6f8f9',s3:'#d9e0e4',wall:'#aeb9c0'},
 {hull:'#2a455b',side:'#14283a',trim:'#0e1c27',deck:'#bfa074',s1:'#e9edf0',s2:'#f6f8f9',s3:'#dfe5e8',wall:'#aeb9c0'},
 {hull:'#e9e4d8',side:'#bdb6a6',trim:'#6d6558',deck:'#b89a6e',s1:'#f2efe8',s2:'#fbfaf6',s3:'#e1dccf',wall:'#b9b3a4'},
 {hull:'#a3adb3',side:'#69757c',trim:'#3d474d',deck:'#c3a57a',s1:'#dfe4e7',s2:'#eef1f3',s3:'#cfd6da',wall:'#a3adb3'}];
export const OWN={hull:'#fbfcfc',side:'#cdd6db',trim:'#0f2a3a',deck:'#d2b07c',s1:'#e8edf0',s2:'#ffffff',s3:'#dde4e8',wall:'#b2bdc4'};
const SHIPYARD_ENTRANCE={x:220,halfWidth:8};
const FUEL_BERTH={x:-60,y:206.6,h:0,len:64,wid:13.5,either:true};
const OWNER_BERTH={x:0,y:-229.5,h:-90,len:58,wid:13.4};
// Northbound from the lagoon. Each station gives easting, southing and the
// horizontal half-width. Widen both bends to give a long hull room to swing.
const CANAL_BANKS=[[112,200,18],[112,107,18],[112,60,29],
                  [32,-20,29],[32,-67,18],[32,-200,18]];
export function canalSection(y){
  const index=CANAL_BANKS.findIndex(([,at],i)=>i>0&&y>=at);
  const i=index<0?CANAL_BANKS.length-1:index;
  const [x0,y0,w0]=CANAL_BANKS[i-1],[x1,y1,w1]=CANAL_BANKS[i];
  const fraction=Math.min(1,Math.max(0,(y-y0)/(y1-y0)));
  return {x:x0+(x1-x0)*fraction,halfWidth:w0+(w1-w0)*fraction,heading:Math.atan2(y1-y0,x1-x0)};
}
const CANAL_START=[112,252,-90],CANAL_END=-250;
const TURN_RADIUS=60,TURN_ANGLE=Math.PI/4,TURN_SETBACK=TURN_RADIUS*Math.tan(TURN_ANGLE/2);
const DIAGONAL_OFFSET=TURN_SETBACK*Math.sin(TURN_ANGLE);
const [, , [FIRST_X,FIRST_Y],[SECOND_X,SECOND_Y]]=CANAL_BANKS;
const CANAL_TURNS=[[FIRST_X-TURN_RADIUS,FIRST_Y+TURN_SETBACK,FIRST_Y-DIAGONAL_OFFSET,FIRST_Y+TURN_SETBACK,1],
                   [SECOND_X+TURN_RADIUS,SECOND_Y-TURN_SETBACK,SECOND_Y-TURN_SETBACK,SECOND_Y+DIAGONAL_OFFSET,-1]];
// Rounded steering line through the two 45° junctions. The quays still have
// defined corners, but the vessel can take each bend in a continuous swing.
export function canalCourse(y){
  for(const [cx,cy,low,high,side] of CANAL_TURNS){
    if(y<low||y>high)continue;
    const dy=y-cy,dx=Math.sqrt(TURN_RADIUS**2-dy**2);
    return {x:cx+side*dx,heading:Math.atan2(-dx,side*dy)};
  }
  return canalSection(y);
}
const canalDistance=CANAL_START[1]-CANAL_BANKS[0][1]+CANAL_BANKS.at(-1)[1]-CANAL_END+
  CANAL_BANKS.slice(1).reduce((length,[x,y],i)=>length+Math.hypot(x-CANAL_BANKS[i][0],y-CANAL_BANKS[i][1]),0)+
  2*(TURN_RADIUS*TURN_ANGLE-2*TURN_SETBACK);
export const CANAL={
 name:'Canal run',
 sub:'Follow the two bends and pass each gate at six knots or less. Leave room for the stern to swing.',
 start:CANAL_START,
 gates:[[180,11],[122,6.6],[20,10],[-104,6.6],[-170,11],[CANAL_END,11]].map(([y,width])=>{
   const {x,heading}=canalSection(y);return [x,y,width,heading];
 }),
 distance:canalDistance,
 speedLimit:6
};

const HARBOUR_ZONES=[[-230,190,235,255],[160,-165,335,165],[-150,-350,240,-195],
                     [-355,-120,-217,160]];

function buildHarbour(o,{missionIsland:[islandX,islandY]=[492,432],berthFingerExtension=0}={}){
  // The canal separates the town from the yard. Its north and south mouths
  // stay open, while the original yard basin still enters from the east.
  const yardHalf=SHIPYARD_ENTRANCE.halfWidth;
  const rows=CANAL_BANKS.map(([,y])=>y).concat(-yardHalf,yardHalf).sort((a,b)=>a-b);
  for(let i=1;i<rows.length;i++){
    const y0=rows[i-1],y1=rows[i],a=canalSection(y0),b=canalSection(y1);
    const west0=a.x-a.halfWidth,west1=b.x-b.halfWidth;
    const east0=a.x+a.halfWidth,east1=b.x+b.halfWidth;
    const outer=y0>=-yardHalf&&y1<=yardHalf?150:SHIPYARD_ENTRANCE.x;
    o.bank([[-220,y0],[west0,y0],[west1,y1],[-220,y1]],1);
    o.bank([[east0,y0],[outer,y0],[outer,y1],[east1,y1]],3);
  }
  o.land(-140,-330,90,-322);
  o.land(-140,-322,-132,-200);
  [-40,-24,-8,8,24].forEach(x=>o.pier(x-1.2,-240-(Math.abs(x)===8?berthFingerExtension:0),x+1.2,-200));
  o.boat(-32,-220,-90,34,8);o.boat(-16,-221,-90,36,8.4);o.boat(16,-222,-90,38,8.6);
  o.boat(-135,205.2,0,38,8);o.boat(15,205.5,180,44,8.6);o.boat(71,205,0,30,7);
  o.boat(225.5,-110,90,40,8.6);o.boat(225.2,120,-90,34,8);

  // Rotate the Med moor row onto the town's west quay, preserving the slip
  // spacing and the existing yacht mix.
  for(const [x,y,l,b] of [[-12.6,-14,46,9.4],[12.8,-11,54,10],[-25.5,-16,42,8.8],[-38,-18,38,8.2],
                           [26.5,-13,50,9.6],[40,-15,46,9.2],[53,-18,40,8.6]])o.boat(-y-260,x+35,180,l,b);

  // The staggered neighbours allow a straight passage but leave little
  // space for the bow or stern to swing while both sides are occupied.
  o.boat(99.4,140,-90,33,7.4);o.boat(124.8,124,90,37,8.4);
  o.boat(19.4,-103,90,32,7.4);o.boat(44.8,-115,-90,35,8.4);
  o.isle(islandX,islandY,36);

  o.mover(272,-360,90,30,7,{wp:[[272,-360],[290,-110],[290,110],[280,360]],spd:4.2,stage:1,near:[181,0,190],name:'Coastal launch'});
  o.mover(440,-285,180,34,7.6,{wp:[[440,-285],[220,-285],[80,-285],[-80,-285]],spd:3.4,stage:3,leave:[0,-229.5,14],name:'Inbound launch'});

  // Region A uses red to port in the conventional direction of buoyage.
  // Place each pair perpendicular to the northbound canal, including the bend.
  for(const y of [214,20,-186]){
    const {x,heading}=canalSection(y),dx=-Math.sin(heading)*15.5,dy=Math.cos(heading)*15.5;
    o.buoy(x-dx,y-dy,'red');o.buoy(x+dx,y+dy,'green');
  }
  o.buoy(232,8,'red');o.buoy(232,-8,'green');
  o.buoy(58,-209,'red');o.buoy(58,-315,'green');o.buoy(170,-205,'red');o.buoy(170,-318,'green');
  o.buoy(islandX,islandY-60,'north');o.buoy(-190,226,'red');o.buoy(-190,292,'green');o.buoy(240,-70,'east');
}

const PIER_66_LEVEL = {
  wind:[7,270],swell:[.1,165],par:305,
  start:PIER_66.arrivalStart,slip:PIER_66.outerDock,
  navigation:PIER_66.bridgeApproach,harbourZones:[PIER_66.harbourZone],build:buildPier66Harbour
};

export const LEVELS=[
 {name:'Fuel quay',sub:'Side-to on the town’s south quay. Either way round.',wind:[5,270],swell:[.2,180],start:[-100,295,-90],par:170,
  slip:FUEL_BERTH,navigation:[[-120,260],[-60,245],[0,250],[65,250]],harbourZones:HARBOUR_ZONES,build:buildHarbour},
 {name:'The row',med:true,sub:'Med moor stern-to on the west quay. Drop both anchors in the ring, then back in between the neighbouring yachts.',wind:[10,0],swell:[.2,160],start:[-335,150,270],par:260,
  slip:{x:-248,y:35,h:180,len:58,wid:14.6},
  navigation:[[-330,150],[-325,110],[-325,35],[-285,35],[-325,-70]],harbourZones:HARBOUR_ZONES,build:buildHarbour},
 {name:'Inner basin',sub:'Enter from the east, turn inside the breakwater and back between the fingers.',wind:[15,315],swell:[.4,180],start:[148,-278,180],par:440,
  slip:OWNER_BERTH,navigation:[[145,-278],[90,-277],[42,-276],[0,-276],[0,-254]],harbourZones:HARBOUR_ZONES,build:buildHarbour},
 // The same harbour in a single four-stop voyage, from the reef to the anchorage.
 {name:'Mission',mission:true,sub:'In from sea through the reef pass by day for fuel, on to the shipyard by night, dawn as the yard finishes, collect the owner, then anchor off the little island at dusk. One run, one score.',wind:[10,250],swell:[.3,200],start:[-330,300,0],par:1600,
  stops:[{name:'Fuel dock',dur:9,doing:'Taking fuel',done:'Fuel on board',slip:FUEL_BERTH},
         {name:'Shipyard',dur:10,doing:'Yard crew at work',done:'Repairs done',yardExit:SHIPYARD_ENTRANCE,slip:{x:181,y:0,h:180,len:60,wid:15.4,either:true}},
         {name:"Owner's berth",dur:14,doing:'Owner flying in',done:'Owner aboard',slip:OWNER_BERTH},
         {name:'Anchorage',dur:3,anchor:true,doing:'Anchor down',done:'Anchored',slip:{x:330,y:332,h:0,len:56,wid:56,either:true,circle:true}}],
  slip:FUEL_BERTH,
  navigation:[[-280,270],[-120,245],[80,245],[270,245],[290,110],[290,0],[260,0],[290,-110],[285,-250],[220,-275],[150,-275],[85,-275],[0,-275],[-70,-275],[-270,-370],[140,-370],[330,300]],
  harbourZones:HARBOUR_ZONES,build:buildHarbour},
 {...PIER_66_LEVEL,pier66:'arrival',name:'Pier 66 Arrival',
  sub:'Run north through the open 17th Street Bridge, then come alongside the outside face dock.'},
 {...PIER_66_LEVEL,pier66:'departure',name:'Pier 66 Departure',par:260,
  sub:'Let go from the outside face dock, then steer south through the open bridge and clear the channel.'}
];
