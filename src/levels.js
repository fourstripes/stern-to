/* Stern-To data: the hull outline, the playable yachts, the moored yachts' colours and the harbours.
   Pure data, shared by the game and its tests. */
export const HULL=[[24,0],[23.9,.28],[23.7,.49],[23.3,.8],[19,2.9],[10,4.5],[-5,4.7],[-25,4.3],
  [-25,-4.3],[-5,-4.7],[10,-4.5],[19,-2.9],[23.3,-.8],[23.7,-.49],[23.9,-.28]]; // Finer contact samples follow the round stem.
const STANDARD_102={spec:'15.6 m beam · Twin screw · about 18 kn',L:102,B:15.6,m:3.35e6,tA:630e3,tS:420e3,thr:85e3,bowThrusterArm:33.5,sternThr:60e3,kW:3200,kn:18,asternKnots:9,berthFingerExtension:18};
export const SHIPS={
 // Tunnel layouts list the longitudinal station and depth in metres for each unit.
 // asternKnots is the simulated steady speed at full astern in quiet water.
 super:{spec:'2 × 1,200 kW · about 16 kn',L:50,B:9.4,m:5e5,tA:180e3,tS:125e3,thr:30e3,kW:1200,kn:16,asternKnots:9.5,
   tunnels:{bow:[[20,.83]]}},
 ls:{spec:'2 × 2,000 kW · about 17 kn',L:74,B:12.6,m:1.5e6,tA:360e3,tS:245e3,thr:55e3,sternThr:40e3,kW:2000,kn:17,asternKnots:9.5,
   tunnels:{bow:[[29.6,1.05]],stern:[[-31.08,1.12]]}},
 standard102:{...STANDARD_102,tunnels:{bow:[[34.8,1.24],[32.2,1.97]],stern:[[-44.24,1.15],[-41.44,2.03]]}},
 // Y706 pilot card and trial profile. Shaft positions match the model's fittings.
 // The captain's handling notes inform the astern thrust and small residual walk.
 gow:{name:'M/Y Gow-zilla',spec:'2,658 GT · 2 × 3,492 kW · about 20 kn',L:86.01,B:14.2,maxDraft:3.91,gt:2658,m:2.15e6,
   tA:420e3,tS:360e3,propArm:2.55,propAlong:-36.84,propDepth:2.654,propHandedness:-1,propWalkScale:.10,rudderArm:-38.45,rudderLimitDeg:45,
   thr:56e3,sternThr:40e3,sternThrusterArm:-32,sternThrusterDepth:.4,
   kW:3492,kn:20,asternKnots:10.5,berthFingerExtension:18},
 ziggy:{...STANDARD_102},
 luminance:{name:'M/Y Big Bertha',exploreOnly:true,spec:'138.8 m · 21 m beam · Twin screw',L:138.8,B:21,m:8.1e6,tA:1.12e6,tS:.72e6,thr:135e3,
   propArm:4.45,propAlong:-58.55,propDepth:3.55,rudderArm:-62.7,bowThrusterArm:52.65,bowThrusterDepth:2.15,kW:5600,kn:19,asternKnots:9,
   sternThr:110e3,sternThrusterArm:-56.25,sternThrusterDepth:1.65,sternThrusterHalfWidth:7.77,
   berthFingerExtension:18},
};
export const LOOKS=[
 {hull:'#f3f5f6',side:'#c3ccd2',trim:'#22394a',deck:'#c8a878',s1:'#e4e9ec',s2:'#f6f8f9',s3:'#d9e0e4',wall:'#aeb9c0'},
 {hull:'#2a455b',side:'#14283a',trim:'#0e1c27',deck:'#bfa074',s1:'#e9edf0',s2:'#f6f8f9',s3:'#dfe5e8',wall:'#aeb9c0'},
 {hull:'#e9e4d8',side:'#bdb6a6',trim:'#6d6558',deck:'#b89a6e',s1:'#f2efe8',s2:'#fbfaf6',s3:'#e1dccf',wall:'#b9b3a4'},
 {hull:'#a3adb3',side:'#69757c',trim:'#3d474d',deck:'#c3a57a',s1:'#dfe4e7',s2:'#eef1f3',s3:'#cfd6da',wall:'#a3adb3'}];
export const OWN={hull:'#fbfcfc',side:'#cdd6db',trim:'#0f2a3a',deck:'#d2b07c',s1:'#e8edf0',s2:'#ffffff',s3:'#dde4e8',wall:'#b2bdc4'};
const PIER_66_LEVEL = { wind:[7,270],swell:[.1,165],par:305 };

export const LEVELS=[
  {name:'Fuel quay',role:'fuel',sub:'Come alongside the fuel dock.',
    wind:[5,270],swell:[.2,180],par:140},
  {name:'The row',role:'med',med:true,sub:'Drop both anchors, then back in stern-to.',
    wind:[10,0],swell:[.2,160],par:230},
  {name:'Inner basin',role:'inner',sub:'Pass the breakwater, turn to starboard, then back in.',
    wind:[15,315],swell:[.4,180],par:320},
  {name:'Mission',mission:true,sub:'Fuel · Yard · Owner pickup · Anchorage',
    wind:[10,250],swell:[.3,200],par:1600,
    stops:[
      {name:'Fuel',role:'fuel',dur:9,doing:'Refuelling',done:'Fuel aboard'},
      {name:'Yard',role:'yard',dur:10,doing:'Repairs',done:'Repairs done'},
      {name:'Owner pickup',role:'owner',dur:14,doing:'Owner boarding',done:'Owner aboard'},
      {name:'Anchorage',role:'anchor',anchor:true}
    ]},
  {...PIER_66_LEVEL,pier66:'arrival',name:'Pier 66 Arrival',
    sub:'Pass through the bridge and berth outside Pier 66.'},
  {...PIER_66_LEVEL,pier66:'departure',name:'Pier 66 Departure',par:260,
    sub:'Cast off and head south through the bridge.'},
  {name:'Shipyard',role:'yard',sub:'Enter from the west and berth in your assigned slip.',
    wind:[8,245],swell:[.15,175],par:280}
];
