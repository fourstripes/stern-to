/* Stern-To data: the hull outline, the playable yachts, the moored yachts' colours and the harbours.
   Pure data, shared by the game and its tests. Harbour coordinates are for the 50 m yacht; GEO scales them. */
export const HULL=[[24,0],[23.3,.8],[19,2.9],[10,4.5],[-5,4.7],[-25,4.3],[-25,-4.3],[-5,-4.7],[10,-4.5],[19,-2.9],[23.3,-.8]]; /* the stem is rounded, so contact starts where the bow visibly is */
export const SHIPS={
 super:{spec:'2 × 1,200 kW · about 16 kn',L:50,B:9.4,m:5e5,tA:180e3,tS:125e3,thr:30e3,kW:1200,kn:16},
 ls:{spec:'2 × 2,000 kW · about 17 kn',L:74,B:12.6,m:1.5e6,tA:360e3,tS:245e3,thr:55e3,kW:2000,kn:17,geo:1.45},
 standard102:{spec:'15.6 m beam · Twin screw · about 18 kn',L:102,B:15.6,m:3.35e6,tA:630e3,tS:420e3,thr:85e3,bowThrusterArm:33.5,sternThr:60e3,kW:3200,kn:18,geo:2,missionIsland:[420,307.5],berthFingerExtension:18},
 // Gross tonnage describes enclosed volume. Displacement and engine power are game estimates.
 gow:{name:'M/Y Gow-zilla',spec:'102 m · 4,014 GT · 2 × 3,200 kW · about 18 kn',L:102,B:15.4,m:3.25e6,tA:630e3,tS:420e3,thr:85e3,sternThr:60e3,kW:3200,kn:18,geo:2,missionIsland:[420,307.5],berthFingerExtension:18},
 luminance:{name:'Luminance',spec:'138.8 m · 21 m beam · Twin screw',L:138.8,B:21,m:8.1e6,tA:1.12e6,tS:.72e6,thr:135e3,
   propArm:4.45,propAlong:-58.55,propDepth:3.55,rudderArm:-62.7,bowThrusterArm:52.65,bowThrusterDepth:2.15,kW:5600,kn:19,
   sternThr:110e3,sternThrusterArm:-56.25,sternThrusterDepth:1.65,sternThrusterHalfWidth:7.77,
   geo:2.5,missionIsland:[365,254],missionAnchorage:[300,268],berthFingerExtension:18}
};
export const LOOKS=[
 {hull:'#f3f5f6',side:'#c3ccd2',trim:'#22394a',deck:'#c8a878',s1:'#e4e9ec',s2:'#f6f8f9',s3:'#d9e0e4',wall:'#aeb9c0'},
 {hull:'#2a455b',side:'#14283a',trim:'#0e1c27',deck:'#bfa074',s1:'#e9edf0',s2:'#f6f8f9',s3:'#dfe5e8',wall:'#aeb9c0'},
 {hull:'#e9e4d8',side:'#bdb6a6',trim:'#6d6558',deck:'#b89a6e',s1:'#f2efe8',s2:'#fbfaf6',s3:'#e1dccf',wall:'#b9b3a4'},
 {hull:'#a3adb3',side:'#69757c',trim:'#3d474d',deck:'#c3a57a',s1:'#dfe4e7',s2:'#eef1f3',s3:'#cfd6da',wall:'#a3adb3'}];
export const OWN={hull:'#fbfcfc',side:'#cdd6db',trim:'#0f2a3a',deck:'#d2b07c',s1:'#e8edf0',s2:'#ffffff',s3:'#dde4e8',wall:'#b2bdc4'};
const SHIPYARD_ENTRANCE={x:220,halfWidth:8};
export const LEVELS=[
 {name:'Fuel quay',sub:'Side-to in an open basin. Either way round.',wind:[5,270],swell:[.2,180],start:[-30,95,-90],par:170,
  slip:{x:0,y:-33.6,h:0,len:64,wid:13.5,either:true},
  navigation:[[-60,30],[0,30],[60,30]],harbourZones:[[-210,-45,210,55]],
  build(o){o.land(-700,-240,700,-40);o.boat(-62,-34.6,0,38,8);o.boat(64,-34.3,180,44,8.6);o.boat(150,-35,0,30,7);o.boat(-140,-35,0,34,7.4);}},
 {name:'The row',med:true,sub:'Med moor stern-to between two neighbours, wind on the beam. Drop both anchors in the ring, then back in on the chain.',wind:[10,270],swell:[.2,160],start:[115,75,180],par:260,
  slip:{x:0,y:-12,h:90,len:58,wid:14.6},
  navigation:[[0,55],[60,55],[-60,55],[90,85]],harbourZones:[[-110,-45,110,65]],
  build(o){o.land(-700,-240,700,-40);
   [[-12.6,-14,46,9.4],[12.8,-11,54,10],[-25.5,-16,42,8.8],[-38,-18,38,8.2],[26.5,-13,50,9.6],[40,-15,46,9.2],[53,-18,40,8.6]].forEach(b=>o.boat(b[0],b[1],90,b[2],b[3]));}},
 {name:'Inner basin',sub:'Up the channel, turn in the basin, back between the piers.',wind:[15,315],swell:[.4,180],start:[2,205,-90],par:440,
  slip:{x:118,y:-121.5,h:90,len:58,wid:13.4},
  navigation:[[0,160],[0,-70],[40,-85],[118,-85],[180,-85]],harbourZones:[[-20,-155,220,160]],
  build(o,{berthFingerExtension=0}={}){o.land(-700,-190,700,-150);o.land(-700,-150,-18,140);o.land(18,-40,700,140);o.land(215,-150,700,-40);
   [78,94,110,126,142,158].forEach(x=>o.pier(x-1.2,-150,x+1.2,-110+(x===110||x===126?berthFingerExtension:0)));
   o.boat(86,-128,90,34,8);o.boat(102,-127,90,36,8.4);o.boat(134,-126,90,38,8.6);o.boat(150,-129,90,30,7.6);
   o.boat(-13,62,-90,28,7);o.boat(172,-45.2,0,36,8);}},
 // Mission: one island, three stops, sailed in one go. Fuel on the south quay (easy), the yard's dock cut into the east side (medium),
 // then stern-to between the piers of the north basin, behind its breakwater (hard).
 {name:'Mission',mission:true,sub:'In from sea through the reef pass by day for fuel, on to the shipyard by night, dawn as the yard finishes, collect the owner, then anchor off the little island at dusk. One run, one score.',wind:[10,250],swell:[.3,200],start:[-330,300,0],par:1600,
  stops:[{name:'Fuel dock',dur:9,doing:'Taking fuel',done:'Fuel on board',slip:{x:-60,y:206.6,h:0,len:64,wid:13.5,either:true}},
         {name:'Shipyard',dur:10,doing:'Yard crew at work',done:'Repairs done',yardExit:SHIPYARD_ENTRANCE,slip:{x:181,y:0,h:180,len:60,wid:15.4,either:true}},
         {name:"Owner's berth",dur:14,doing:'Owner flying in',done:'Owner aboard',slip:{x:0,y:-229.5,h:-90,len:58,wid:13.4}},
         {name:'Anchorage',dur:3,anchor:true,doing:'Anchor down',done:'Anchored',slip:{x:330,y:332,h:0,len:56,wid:56,either:true,circle:true}}],
  slip:{x:-60,y:206.6,h:0,len:64,wid:13.5,either:true},
  navigation:[[-280,270],[-120,245],[80,245],[270,245],[290,110],[290,0],[260,0],[290,-110],[285,-250],[220,-275],[150,-275],[85,-275],[0,-275],[-70,-275],[-270,-370],[140,-370],[330,300]],
  harbourZones:[[-230,190,235,255],[160,-165,335,165],[-150,-350,240,-195]],
  build(o,{missionIsland:[islandX,islandY]=[492,432],berthFingerExtension=0}={}){
   o.land(-220,-200,150,200);
   o.land(150,-200,SHIPYARD_ENTRANCE.x,-SHIPYARD_ENTRANCE.halfWidth);
   o.land(150,SHIPYARD_ENTRANCE.halfWidth,SHIPYARD_ENTRANCE.x,200);        // the island, with the yard dock cut into its east side
   o.land(-140,-330,90,-322);o.land(-140,-322,-132,-200);                            // breakwater round the north basin
   [-40,-24,-8,8,24].forEach(x=>o.pier(x-1.2,-240-(Math.abs(x)===8?berthFingerExtension:0),x+1.2,-200));
   o.boat(-32,-220,-90,34,8);o.boat(-16,-221,-90,36,8.4);o.boat(16,-222,-90,38,8.6);
   o.boat(-135,205.2,0,38,8);o.boat(15,205.5,180,44,8.6);o.boat(110,205,0,30,7);     // along the fuel quay
   o.boat(225.5,-110,90,40,8.6);o.boat(225.2,120,-90,34,8);                          // alongside the east face
   o.isle(islandX,islandY,36);
   // traffic: a boat crosses the yard entrance as you arrive, another comes into the north basin as you leave with the owner
   o.mover(272,-360,90,30,7,{wp:[[272,-360],[290,-110],[290,110],[280,360]],spd:4.2,stage:1,near:[181,0,190],name:'Coastal launch'});
   o.mover(440,-285,180,34,7.6,{wp:[[440,-285],[220,-285],[80,-285],[-80,-285]],spd:3.4,stage:3,leave:[0,-229.5,14],name:'Inbound launch'});
   // IALA region A lateral marks (red to port entering), plus an east cardinal off the island
   o.buoy(232,22,'red');o.buoy(232,-22,'green');
   o.buoy(110,-212,'red');o.buoy(110,-312,'green');o.buoy(170,-205,'red');o.buoy(170,-318,'green');
   o.buoy(islandX+60,islandY,'east');o.buoy(-190,226,'red');o.buoy(-190,292,'green');o.buoy(240,-70,'east');
  }}
];
