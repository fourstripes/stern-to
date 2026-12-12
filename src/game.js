import * as T3 from '../vendor/three.module.min.js?v=20261210-lagoon-marks';
import { FIXED_STEP, MAX_FRAME_TIME, planSimulationSteps, renderPixelRatio, AdaptiveQuality } from './runtime.js';
import { createVesselPhysics, propellerThrust, vesselForces, bodyAcceleration, resolveContact } from './physics.js?v=20261211-12';
import { planTrafficStep, planWaterRoute, segmentClear, navigationAdvice } from './navigation.js?v=20261212-perf';
import { buildWaves, oceanExposure, oceanWrap, sampleWater, stepDampedSpring, runningWashStrength, foamParameters, waterQuality, WATER_GLSL, MISSION_FAR_OCEAN_GAIN } from './water.js?v=20261212-compact-harbour';
import { HULL, SHIPS, LOOKS, OWN, LEVELS } from './levels.js?v=20261212-island-anchorage';
import { harbourCanalRun, harbourCanalGuide } from './harbour-canal-run.js?v=20261212-fort-lauderdale-docks';
import { measureCourse, coursePoint, coursePose, courseProgress } from './harbour-course.js?v=20261212-compact-harbour';
import { challengeLayout, CHALLENGE_BERTH_CENTRES, MED_MOOR_POSTS } from './harbour-challenges.js?v=20261212-island-anchorage';
import { EAST_CUT_COURSE, EAST_OUTBOUND_COURSE, INNER_BASIN_START, INNER_BASIN_MOUTH, INLET_DEPTH_ROUTES, inBasinTurningWater } from './harbour-inlets.js?v=20261212-fort-lauderdale-docks';
import { NORTH_REEF_PASS, NORTH_REEF_AHEAD_Y, NORTH_REEF_OFFSHORE_Y, NORTH_REEF_HALF_WIDTH, NORTH_REEF_MARKS, northReefChannelEdge, northReefDepth } from './north-reef.js?v=20261212-island-anchorage';
import { MISSION_ANCHORAGE, ANCHORAGE_SHORTCUT, ANCHORAGE_ISLAND_OUTLINE, anchorageShelter } from './mission-anchorage.js?v=20261212-island-anchorage';
import { southReefShelfDepth, reefShelfSeawardY } from './reef-layout.js?v=20261212-enclosed-harbour';
import { buildHarbourBathymetry } from './harbour-bathymetry.js?v=20261212-island-anchorage';
import { createYachtLighting } from './yacht-lighting.js?v=20261211-evening-render';
import { hullSections } from './yacht-geometry.js?v=20261212-perf';
import { standardYachtProportions, standardUpperHeight } from './standard-yacht-proportions.js?v=20261212-compact-harbour';
import { PIER_66, pier66BridgePoint } from './pier66.js?v=20261212-fort-lauderdale-docks';
import { createPier66Scene } from './pier66-scene.js?v=20261212-fort-lauderdale-docks';
import { SHARED_HARBOUR, buildSharedHarbour, sharedHarbourBerth, sharedGuestBerths, sharedHarbourStart } from './shared-harbour.js?v=20261212-island-anchorage';
import { FORT_LAUDERDALE_DISTRICTS, FORT_LAUDERDALE_GUEST_DOCKS } from './fort-lauderdale-districts.js?v=20261212-fort-lauderdale-docks';
import { createFortLauderdaleScenery, createHarbourLaunch } from './fort-lauderdale-scenery.js?v=20261211-12';
import { SKY_VERT, SKY_FRAG, SEA_VERT, SEA_FRAG, FLOW_SHEET_VERT, FLOW_SHEET_FRAG, FOAM_FADE_VERT, FOAM_FADE_FRAG, FOAM_STAMP_VERT, FOAM_STAMP_FRAG, TRAIL_FOAM_VERT, TRAIL_FOAM_FRAG, WAKE_RIDGE_VERT, WAKE_RIDGE_FRAG, THRUST_WASH_VERT, THRUST_WASH_FRAG } from './shaders.js?v=20261212-island-anchorage';

export function startGame(lifecycle = {}) {
const $=id=>document.getElementById(id);
const app=$('app'),glc=$('gl'),cv=glc,viewToggle=$('viewT');
const KN=1.94384,D2R=Math.PI/180,TAU=Math.PI*2;
const clamp=(v,a,b)=>v<a?a:v>b?b:v, sgn=Math.sign, rnd=(a,b)=>a+Math.random()*(b-a);
const reduceMotion=matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------- ship ---------- */
/* EX: optional visual details, each switchable */
const EX={lamps:1,buoyFlash:1,boatWindows:1,cloudShadow:1,shallows:1,rocks:1,quarter:1};
// Hull length, beam, mass and mooring gear scale independently of the chart.
const GEO=1;
let shipId='super',LEN,BEAM,SL,SB,MR,LK,physics,anchorGear,lineGear,stockTunnelOutlets;
const importedModels=new Map();
const previewHull=()=>importedModels.get(shipId);
const helmRudderLimit=()=>Number.isFinite(physics.rudderLimitDeg)?physics.rudderLimitDeg:35;
const importedDeckLayout=()=>previewHull()&&DECK_LAYOUTS[shipId];
function setShipParams(id){
  const q=SHIPS[id];shipId=id;LEN=q.L;BEAM=q.B;SL=LEN/50;SB=BEAM/9.4;MR=q.m/5e5;LK=Math.pow(MR,.67);
  physics=createVesselPhysics(q);
  stockTunnelOutlets=null;
  const gearScale=Math.sqrt(SL);
  anchorGear={capacity:Math.round(14*SL)*10,scope:Math.ceil(18*SL),depth:7*gearScale,
    payout:2.2*gearScale,idlePayout:.6*gearScale,runningPayout:2.6*gearScale,heave:.8*gearScale,
    linkScale:Math.pow(MR,.20),anchorScale:.62*Math.pow(MR,.18),sockets:[[19.4*SL,-2.4*SB],[19.4*SL,2.4*SB]]};
  // A heavier yacht carries thicker, longer lines. The throw distance stays with the crew.
  lineGear={handlingReach:30*gearScale,length:45*gearScale,stretch:gearScale,radius:.045*Math.sqrt(LK)};
}
setShipParams('super');
function poly(x,y,psi,l,b){const cs=Math.cos(psi),sn=Math.sin(psi),sl=l/50,sb=b/9.4;return HULL.map(([a,d])=>{a*=sl;d*=sb;return[x+a*cs-d*sn,y+a*sn+d*cs];});}

/* ---------- berths ---------- */
let explore=false,reefRun=false,canalRun=false,westCutRun=false,exploreBerthId='';
let tideV=0; // Metres per second. Positive sets south toward Port Everglades on the Pier 66 map.
let buoys=[],obstacles=[],lvI=0,LV=LEVELS[0],slip,stops=null,allSlips=[];
let layout,canalRoute,harbourMap;
const pierBridgeRequired=()=>Boolean(LV.pier66)||(explore&&!exploreBerthId&&shipId==='gow');
/* ---------- the reef and the way out to sea ----------
   The southern pass leads from the Intracoastal into the offshore swell. */
let worldEdge=true; // Open-water handling tests switch off reef contact and tide.
const reefEnabled=()=>worldEdge;
const EXIT_A=Math.PI/2,REEF_HW=38,OCEAN_R0=1180,OCEAN_R1=1480;
const REEF_CH=[[0,800],[0,920],[20,1000],[46,1080],[20,1160],[0,1240],[0,1440]]; /* straight, then one gentle hump to port and back: a camel's back */
const northFairway=measureCourse(NORTH_REEF_PASS);
const northApproach=coursePoint(northFairway,53);
const anchorageCourse=measureCourse(ANCHORAGE_SHORTCUT);
const marinaArrival=measureCourse(EAST_CUT_COURSE);
const marinaDeparture=measureCourse(EAST_OUTBOUND_COURSE);
const marinaMouthStation=courseProgress(marinaArrival,...INNER_BASIN_MOUTH);
const innerDepartureEnd=courseProgress(marinaDeparture,INNER_BASIN_START[0],INNER_BASIN_START[1]);
const RUN_A=[0,700,90];
const SOUTH_REEF_FINISH_Y=1780;
const MISSION_A=[0,SOUTH_REEF_FINISH_Y,-90]; // Offshore of the southern reef.
const REEF_KNOB=[-1,1080,20],KNOB_MARK={x:22,y:1080,t:'red'};
/* a small reef standing in the middle of the pass, with the channel opened out either side: east and west cardinal marks,
   pass either side of it */
const MID_REEF=[0,1330,12],MID_Y=1330,MID_W=34; /* a coral knob on the inside of the hump, marked red: she has to follow the hump round it */ /* the channel's centreline (x east, y south) */
const chHW=y=>REEF_HW+MID_W*Math.exp(-(((y-MID_Y)/85)**2)); /* the pass opens out round the mid-channel reef */
const reefChD=(x,y)=>{let m=1e9;for(let i=0;i<REEF_CH.length-1;i++){const a=REEF_CH[i],b=REEF_CH[i+1],ex=b[0]-a[0],ey=b[1]-a[1],t=Math.max(0,Math.min(1,((x-a[0])*ex+(y-a[1])*ey)/(ex*ex+ey*ey)));m=Math.min(m,Math.hypot(x-a[0]-ex*t,y-a[1]-ey*t));}return m;};
const reefWob=(x,y)=>6*Math.sin(x*.05+y*.031)+4*Math.sin(x*.13-y*.09); /* ragged reef edges; the channel narrows and widens with it */
/* the tide runs along the channel, strongest where the pass is narrow, nothing on the open sea or in the harbour */
function tideAt(x,y,out){
  out[0]=out[1]=0;
  if(!tideV||!worldEdge)return out;
  if(y<NORTH_REEF_AHEAD_Y&&y>NORTH_REEF_OFFSHORE_Y&&Math.abs(x)<150){
    const at=courseProgress(northFairway,x,y),[cx,cy,heading]=coursePose(northFairway,at);
    const reach=ssm(55,155,at)*(1-ssm(northFairway.length-112,northFairway.length-25,at));
    const speed=-tideV*reach*Math.exp(-((Math.hypot(x-cx,y-cy)/(NORTH_REEF_HALF_WIDTH*1.6))**2));
    out[0]=Math.cos(heading)*speed;out[1]=Math.sin(heading)*speed;
    return out;
  }
  if(y<760&&y>-780){
    const bend=.11,across=x-y*bend;
    const channel=1-.64*ssm(30,116,Math.abs(across));
    const throat=.72+.28*Math.exp(-((y/116)**2));
    const reach=1-ssm(440,760,Math.abs(y));
    const speed=tideV*channel*throat*reach/Math.hypot(1,bend);
    out[0]=speed*bend;out[1]=speed;
    return out;
  }
  const r=Math.hypot(x,y);if(r<700||r>1520)return out;
  let m=1e9,dx=0,dy=1;for(let i=0;i<REEF_CH.length-1;i++){const a=REEF_CH[i],b=REEF_CH[i+1],ex=b[0]-a[0],ey=b[1]-a[1],L=Math.hypot(ex,ey),t=Math.max(0,Math.min(1,((x-a[0])*ex+(y-a[1])*ey)/(L*L))),d=Math.hypot(x-a[0]-ex*t,y-a[1]-ey*t);if(d<m){m=d;dx=ex/L;dy=ey/L;}}
  const g=Math.exp(-((m/(REEF_HW*1.6))**2))*Math.min(1,(r-700)/80)*Math.min(1,(1520-r)/80);out[0]=dx*tideV*g;out[1]=dy*tideV*g;return out;}
const tideP=[0,0];
const REEF_P=(()=>{let seed=11;const R=()=>(seed=(seed*16807)%2147483647)/2147483647,out=[REEF_KNOB,MID_REEF];
  const segD=(x,y,a,b)=>{const ex=b[0]-a[0],ey=b[1]-a[1],t=Math.max(0,Math.min(1,((x-a[0])*ex+(y-a[1])*ey)/(ex*ex+ey*ey)));return Math.hypot(x-a[0]-ex*t,y-a[1]-ey*t);};
  // Keep the scattered heads clear of the harbour approach as well as the marked pass.
  for(let k=0;k<600&&out.length<8;k++){const a=EXIT_A+(R()-.5)*.9,r=900+R()*220,x=Math.cos(a)*r,y=Math.sin(a)*r,rad=22+R()*24;
    if(reefChD(x,y)>chHW(y)+rad+16&&segD(x,y,[250,770],REEF_CH[0])>rad+70&&out.every(q=>Math.hypot(q[0]-x,q[1]-y)>q[2]+rad+30))out.push([x,y,rad]);}return out;})(); /* coral heads scattered inside the barrier */
/* how far onto the reef a point is, in metres: positive on the reef, negative over open water (the sea shader uses the same sum) */
function reefD(x,y){if(y<-1240)return northReefDepth(x,y);
  const w=reefWob(x,y);
  let d=Math.min(southReefShelfDepth(x,y),reefChD(x,y)-chHW(y)-w);
  for(const q of REEF_P)d=Math.max(d,q[2]-Math.hypot(x-q[0],y-q[1])+w*.5);return d;}
// The entry pair is outside the barrier so a long stern can swing past the
// mid-channel reef before it reaches the narrower line of the lateral marks.
const REEF_GATE_STATIONS=[860,1450],REEF_GATE_HALF=30;
const REEF_BUOYS=[...REEF_GATE_STATIONS.flatMap(y=>[{x:-REEF_GATE_HALF,y,t:'red'},{x:REEF_GATE_HALF,y,t:'green'}]),
  KNOB_MARK,{x:MID_REEF[0]+15,y:MID_Y,t:'east'},{x:MID_REEF[0]-15,y:MID_Y,t:'west'}];
const MISSION_NIGHT=.85;
const medZone=()=>LV.med&&!stops?{x:slip.x+Math.cos(slip.h)*LEN*1.4,y:slip.y+Math.sin(slip.h)*LEN*1.4,r:LEN*.42}:null; /* where to drop for a Med moor */ /* how dark the mission's opening night run is (1 = the full anchorage night) */
let navigationPolygons=[],navigationJunctions=[],trafficPolygons=[],navCache={key:'',path:[],index:0,check:0,advice:{text:'',speedLimit:null},blocked:false,finalTarget:null};
/* mooring: fairleads on the yacht (body coords), bollards on the dock, two dockhands */
// kind: 1 leads forward, -1 leads aft, 2 forward spring (leads aft from forward of midships), -2 aft spring (leads forward from the quarter)
const LINE_DEF=[['Port bow',21,-1.9,1],['Starboard bow',21,1.9,1],['Port stern',-24,-3.9,-1],['Starboard stern',-24,3.9,-1],['Forward spring',9,0,2],['Aft spring',-11,0,-2]];
let lines=[],bollards=[],hands=[],shoreCrewAreas=[];
const isQuayStrip=p=>p.length===4&&p[0][1]===p[1][1]&&p[2][1]===p[3][1];
function quayStrip(p){
  const [[x0,y0],[x1], [right,y1],[left]]=p;
  return {x0,y0,x1,y1,leftSlope:(left-x0)/(y1-y0),rightSlope:(right-x1)/(y1-y0)};
}
const quayLeft=(area,y)=>area.x0+area.leftSlope*(y-area.y0);
const quayRight=(area,y)=>area.x1+area.rightSlope*(y-area.y0);
function shoreCrewArea(x,y){
  return shoreCrewAreas.find(area=>y>=area.y0&&y<=area.y1&&x>=quayLeft(area,y)&&x<=quayRight(area,y));
}
function insetCrewPoint(area,x,y){
  const z=clamp(y,area.y0+.42,area.y1-.42);
  return [clamp(x,quayLeft(area,z)+.42,quayRight(area,z)-.42),z];
}
function bollardStand(b,area){
  // Stand beside the bollard, parallel to the edge of the pier or quay.
  const side=Math.min(b.x-quayLeft(area,b.y),quayRight(area,b.y)-b.x)<Math.min(b.y-area.y0,area.y1-b.y);
  return insetCrewPoint(area,b.x+(side?0:.72),b.y+(side?.72:0));
}
function shoreCrewRoute(hand,b){
  const start=shoreCrewArea(hand.x,hand.y),end=shoreCrewAreas.find(area=>area.dock===b.dock);
  if(!start||!end)return null;
  const target=bollardStand(b,end),queue=[start],routes=new Map([[start,[]]]);
  // Quays and fingers are convex decks. Each leg stays inside one deck,
  // passing through a shared edge before entering the next one.
  for(const area of queue){
    const points=routes.get(area);
    if(area===end)return [...points,target];
    for(const next of shoreCrewAreas){
      if(routes.has(next))continue;
      const y0=Math.max(area.y0,next.y0),y1=Math.min(area.y1,next.y1);
      if(y0>y1)continue;
      const my=Math.min(.42,(y1-y0)/2),y=clamp(target[1],y0+my,y1-my);
      const x0=Math.max(quayLeft(area,y),quayLeft(next,y)),x1=Math.min(quayRight(area,y),quayRight(next,y));
      if(x0>x1||Math.max(x1-x0,y1-y0)<.84)continue;
      const mx=Math.min(.42,(x1-x0)/2),portal=[clamp(target[0],x0+mx,x1-mx),y];
      // Step inboard on either side of the seam before turning along a quay.
      routes.set(next,[...points,insetCrewPoint(area,...portal),portal,insetCrewPoint(next,...portal)]);
      queue.push(next);
    }
  }
  return null;
}
const sendHand=b=>{
  if(hands.some(h=>h.post===b))return;
  let best=null,bestRoute=null,bestDistance=Infinity;
  for(const hand of hands){
    if(lines.some(l=>(l.state==='throw'||l.state==='haul')&&l.bol===hand.post))continue;
    const route=shoreCrewRoute(hand,b);
    if(!route)continue;
    let distance=0,x=hand.x,y=hand.y;
    for(const [nx,ny] of route){distance+=Math.hypot(nx-x,ny-y);x=nx;y=ny;}
    if(distance<bestDistance){best=hand;bestRoute=route;bestDistance=distance;}
  }
  if(best){best.post=b;best.route=bestRoute;}
};
let sel=-1,haul=0,anchorHold=null,mooringSection=null; // line haul and anchor windlass have separate input owners
const FENDX=[-.78,-.5,-.2,.1],GOW_FENDX=[...FENDX,.39,.64],FENDL=['','Port','Starboard','Both'];
const FEND_R=.42,FEND_LENGTH=2.3,BOW_FENDER_R=.69;
const fenderScale=()=>SB**.35;
const fenderStations=()=>previewHull()?GOW_FENDX:FENDX;
const fenderX=i=>fenderStations()[i]*LEN/2;
const fenderRadius=i=>(i===GOW_FENDX.length-1?BOW_FENDER_R:FEND_R)*fenderScale();
const fenderOut=(i,sd)=>i+1<=S.fendN[sd]+.001&&!S.fPop[i*2+sd];
const fendOK=(sd,count=fenderStations().length)=>{let n=0;for(let i=0;i<count;i++)if(fenderOut(i,sd))n++;return n;};
const sideFenders=sd=>fendOK(sd,FENDX.length)>=3;
function forwardFenderAt(sd,x){
  if(!previewHull())return false;
  for(let i=FENDX.length;i<GOW_FENDX.length;i++){
    if(fenderOut(i,sd)&&Math.abs(x-fenderX(i))<3*fenderScale())return true;
  }
  return false;
}
function convexOutline(points){
  const turn=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
  const edge=points=>{const chain=[];
    for(const p of points){while(chain.length>=2&&turn(chain.at(-2),chain.at(-1),p)<=0)chain.pop();chain.push(p);}
    return chain.slice(0,-1);
  };
  points.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
  return [...edge(points),...edge(points.reverse())];
}
const sectionOutlines=new WeakMap();
function sectionOutline(section){
  let outline=sectionOutlines.get(section);
  if(outline)return outline;
  const {stern,bow,widths}=section,points=[];
  const spacing=(bow-stern)/(widths.length-1);
  // Sample the tight transom curve before thinning out the rest of the hull.
  for(let offset=.25;offset<3*spacing;offset+=.25){
    const x=stern+offset,z=section.halfWidth(x);
    points.push([x,z],[x,-z]);
  }
  for(let i=0;i<widths.length;i+=3){
    const x=stern+i*spacing,z=widths[i];
    points.push([x,z],[x,-z]);
  }
  outline=convexOutline(points);
  sectionOutlines.set(section,outline);
  return outline;
}
function ownPoly(withFenders=true){
  const cs=Math.cos(S.psi),sn=Math.sin(S.psi),model=previewHull();
  const section=model&&(withFenders?model.flare:model.waterline);
  let outline=section?sectionOutline(section):HULL.map(([a,d])=>[a*SL,d*SB]);
  if(withFenders){
    const pad=fenderRadius(0)*1.8,fp=sideFenders(0)?pad:0,fs=sideFenders(1)?pad:0;
    if(fp||fs)outline=outline.map(([a,d])=>[a,d+(a<12*SL?(d>0?fs:d<0?-fp:0):0)]);
    if(model){
      const pads=[];
      for(let i=FENDX.length;i<GOW_FENDX.length;i++)for(let sd=0;sd<2;sd++){
        if(fenderOut(i,sd)){
          const x=fenderX(i),reach=section.halfWidth(x)+fenderRadius(i)*1.8;
          pads.push([x,(sd?1:-1)*reach]);
        }
      }
      if(fp||fs||pads.length)outline=convexOutline([...outline,...pads]);
    }
  }
  return outline.map(([x,z])=>[S.x+x*cs-z*sn,S.y+x*sn+z*cs]);
}
function popFender(sd,px,py){
  const a=(px-S.x)*Math.cos(S.psi)+(py-S.y)*Math.sin(S.psi);let best=-1,bd=1e9;
  for(let i=0;i<fenderStations().length;i++)if(fenderOut(i,sd)){const d=Math.abs(fenderX(i)-a);if(d<bd){bd=d;best=i;}}
  if(best<0)return;
  S.fPop[best*2+sd]=.001;S.fStress[sd]=1.1;S.shake=.9;S.kick=1.2;S.boom={x:px,y:py};S.popT=S.t;toast('FENDER BURST',2200);
  for(let i=0;i<18;i++)spawn(1,px+rnd(-1,1),py+rnd(-1,1),rnd(-3,3),rnd(-3,3),rnd(.5,1),rnd(1,2.4),.7);
}
function setFenders(value){if(state!=='play'||!Number.isInteger(value)||value<0||value>3)return;S.fend=value;updateMooringUI();toast(['Fenders in','Fenders to port','Fenders to starboard','Fenders both sides'][S.fend],1200);}
function toggleFend(){if(state==='play')setFenders((S.fend+1)%4);}
function lineClick(i){
  if(state!=='play')return;const ln=lines[i];
  releaseMooringInputs('haul');
  if(ln.state!=='stowed'){sel=sel===i?-1:i;updateMooringUI();return;} /* tap a working line to single it out, tap again for all */
  const [best,bd,near]=pickBol(ln);
  if(!best){toast(near<60?'Too far to throw · '+Math.round(near)+' m to a bollard':'No clear bollard in reach',1500);return;}
  ln.bol=best;ln.dist=bd;ln.reach=bd;ln.good=true;ln.state='throw';ln.t=0;ln.ten=ln.tl=ln.strain=0;sendHand(best);toast(ln.name+' line away',1100);
}
function bollardSide(q,cs,sn,fallback){
  const lat=-(q.x-S.x)*sn+(q.y-S.y)*cs;
  return Math.abs(lat)<BEAM*.25?fallback:Math.sign(lat);
}
/* which side of the hull a line leaves from is fixed when it is thrown, so it never jumps across the transom */
function lineSide(ln){
  const side=Math.sign(ln.b)||1;
  ln.side=ln.aft?side:bollardSide(ln.bol,Math.cos(S.psi),Math.sin(S.psi),side);
}
function berthFingers(cs,sn){
  const amidships=[S.x,S.y];
  const halfWidth=canalRun?canalRoute.basinHalfWidth:(stops?.[S.stage]??layout)?.basinHalfWidth;
  const basinReach=halfWidth&&Math.abs(S.x-slip.x)<halfWidth?halfWidth+Math.abs(S.x-slip.x)+1:0;
  const reach=Math.max(BEAM/2+8,basinReach);
  const docks={};
  for(const side of [-1,1]){
    const end=[S.x-sn*side*reach,S.y+cs*side*reach];
    let nearest=Infinity;
    for(const o of obstacles){
      if(o.kind!=='pier')continue;
      const across=(-(o.cx-S.x)*sn+(o.cy-S.y)*cs)*side;
      if(across<=0||across>=nearest||segmentClear(amidships,end,[o.p]))continue;
      docks[side]=o;
      nearest=across;
    }
  }
  return docks[-1]&&docks[1]?docks:null;
}
function aftFairlead(side){
  const exit=ownModel?.userData.fairleads?.find(f=>f.station===-24&&f.side===side&&f.aft)?.exit;
  return exit?[exit.position.x*ownModel.scale.x,exit.position.z*ownModel.scale.z]:[-24.38*SL,side*3.15*SB];
}
function updateLineOrigin(ln,cs,sn){
  const station=ln.aft?.[0]??ln.a,offset=ln.aft?.[1]??ln.b;
  ln.fx=S.x+station*cs-offset*sn;ln.fy=S.y+station*sn+offset*cs;
}
function pickBol(ln){
  const cs=Math.cos(S.psi),sn=Math.sin(S.psi),spring=Math.abs(ln.kind)===2;
  const preferred=Math.sign(LINE_DEF[ln.i][2])||1,fingers=berthFingers(cs,sn);
  const quarters=ln.kind===-1&&ownModel?.userData.aftQuarterFairleads?[-1,1].map(aftFairlead):null;
  const quarterSlope=quarters?STOCK_QUARTER_SLOPE*SB/SL:0;
  const beamOffset=importedDeckLayout()?Math.max(0,previewHull().deckEdge(ln.a)-.22):spring?4.5*SB:Math.abs(ln.b);
  const lead=side=>{
    const [station,offset]=quarters?.[side>0?1:0]??[ln.a,beamOffset*side];
    return [S.x+station*cs-offset*sn,S.y+station*sn+offset*cs];
  };
  const setLead=(side,aft=quarters?.[side>0?1:0]??null)=>{ln.side=side;ln.b=beamOffset*side;ln.aft=aft;updateLineOrigin(ln,cs,sn);};
  // The bollard sits on its own dock, which may be a post shared by both faces of a finger.
  const clear=(from,q)=>segmentClear(from,[q.x,q.y],obstacles.filter(o=>o!==q.dock).map(o=>o.p));
  // A lead must leave the quarter on the water side of its local hull tangent.
  const clearsQuarter=(ahead,across,side)=>!quarters||across*side>=ahead*quarterSlope;
  const used=new Set(lines.filter(l=>l!==ln&&l.state!=='stowed'&&l.bol).map(l=>l.bol));
  ln.aft=null;
  let best=null,bs=Infinity,bd=Infinity,near=Infinity,bestSide=preferred;
  const consider=(q,d,score,side)=>{
    // The last bollard is a fallback when the other suitable posts are occupied or out of reach.
    const repeat=q===ln.bol,bestRepeats=best===ln.bol;
    if(best&&(repeat!==bestRepeats?repeat:score>=bs))return;
    best=q;bs=score;bd=d;bestSide=side;
  };
  if(ln.kind===-1&&!fingers){
    const socket=aftFairlead(preferred),[station,offset]=socket;
    const from=[S.x+station*cs-offset*sn,S.y+station*sn+offset*cs];
    for(const q of bollards){
      if(used.has(q)||!(q.outX*cs+q.outY*sn>=.65))continue;
      const dx=q.x-from[0],dy=q.y-from[1];
      const aft=-dx*cs-dy*sn,lateral=-dx*sn+dy*cs;
      if(aft<.35||(offset+lateral)*preferred<.1||Math.abs(lateral)>Math.max(8,BEAM*.8)||!clearsQuarter(-aft,lateral,preferred))continue;
      const d=Math.hypot(dx,dy);
      if(d>=60||!clear(from,q))continue;
      near=Math.min(near,d);
      if(d<=24)consider(q,d,Math.abs(lateral)*3+aft,preferred);
    }
    if(best){setLead(preferred,socket);return [best,bd,near];}
    // At the Med berth both stern lines belong on the quay astern and stay on their respective side.
    const isBackingIntoRow=LV.med&&cs*Math.cos(slip.h)+sn*Math.sin(slip.h)>.8&&
      Math.hypot(S.x-slip.x,S.y-slip.y)<slip.len*.6;
    if(isBackingIntoRow)return [null,bd,near];
  }
  // The large yachts' bow ropes should lead forward to the two fingers of the pen.
  const bowToFinger=fingers&&ln.kind===1&&SHIPS[shipId].berthFingerExtension>0;
  const bowLead=bowToFinger?7:-2;
  for(const q of bollards){
    if(used.has(q))continue;
    let side=bollardSide(q,cs,sn,preferred);
    if(fingers&&(q.dock?.kind==='pier'||bowToFinger)){
      // In a pen, keep bow and stern lines on their side and allow springs to use either adjoining finger.
      if(q.dock===fingers[-1])side=-1;else if(q.dock===fingers[1])side=1;else continue;
      if(!spring&&side!==preferred)continue;
    }
    const from=lead(side),dx=q.x-from[0],dy=q.y-from[1],d=Math.hypot(dx,dy);
    const al=dx*cs+dy*sn;
    if(!clearsQuarter(al,-dx*sn+dy*cs,side))continue;
    if(LV.med&&spring&&al*ln.kind>0)continue; // A reversed spring would lead through the yacht toward the quay.
    if(d>=60||!clear(from,q))continue;
    near=Math.min(near,d);
    if(d>(spring?30:24))continue;
    let sc=d;
    if(ln.kind===1&&al<bowLead)sc+=(bowLead-al)*(bowToFinger?2:1.5);else if(ln.kind===-1&&al>2)sc+=(al-2)*1.5;
    else if(ln.kind===2)sc+=al>-7?(al+7)*3:0;else if(ln.kind===-2)sc+=al<7?(7-al)*3:0;
    consider(q,d,sc,side);
  }
  if(best)setLead(bestSide);
  return [best,bd,near];
}
/* mission skip: she starts still moored at the stop before, fenders out on the quay side and every line that reaches made fast */
function mooredStart(){
  const cs=Math.cos(S.psi),sn=Math.sin(S.psi),hit=[0,0];
  for(const q of bollards){const al=(q.x-S.x)*cs+(q.y-S.y)*sn,la=-(q.x-S.x)*sn+(q.y-S.y)*cs;if(Math.abs(al)<LEN*.55&&Math.abs(la)<BEAM*.5+8)hit[la<0?0:1]++;}
  const fenderCount=fenderStations().length;
  S.fend=(hit[0]?1:0)|(hit[1]?2:0);S.fendN[0]=hit[0]?fenderCount:0;S.fendN[1]=hit[1]?fenderCount:0; /* a pen gets fenders both sides */
  for(const ln of lines){const [best,bd]=pickBol(ln);
    if(best){ln.bol=best;ln.dist=ln.reach=bd;ln.good=true;ln.state='fast';ln.prog=1;
      ln.L0=bd+.4;}}
}
// Every anchor command uses the selected sides; accepted crew work keeps its own side snapshot.
const hawseFor=sd=>{
  const [x,z]=anchorGear.sockets[sd>0?1:0];
  return [x,sd?z:0];
};
const anchSides=()=>S.anchSel===2?[-1,1]:[S.anchSel===0?-1:1];
const selectedAnchors=()=>S.anchors.filter(a=>anchSides().includes(a.side));
const preferredAnchor=()=>selectedAnchors()[0]||S.anchors[0]; // goal display only; never an operation target
function setAnchorSelection(value){
  if(!canDrive()||!Number.isInteger(value)||value<0||value>2)return;
  releaseMooringInputs('anchor');S.anchSel=value;updateMooringUI();
}
function cycleAnchSel(){
  if(!canDrive())return;
  setAnchorSelection((S.anchSel+1)%3);toast(['Port anchor','Starboard anchor','Both anchors'][S.anchSel],900);
}
/* Anchoring works like a real foredeck: Drop lets the anchor go and the crew pay the chain out under the brake as
   she falls back; Lock puts the brake on; Up heaves it in. Each is one tap. */
function dropAnchors(){
  if(!canDrive())return;releaseMooringInputs('anchor');
  const addSides=anchSides().some(sd=>!S.anchors.some(a=>a.side===sd)&&!(S.dropSides||[]).includes(sd));
  /* adding a missing anchor leaves the one already down as it is; otherwise Drop eases the brake and pays out more */
  const resume=addSides?[]:selectedAnchors().filter(A=>!A.paying&&A.L0<anchorGear.capacity);
  for(const A of selectedAnchors()){A.held=true;A.weighing=false;A.tapHeave=false;if(resume.includes(A)){A.paying=true;A.scopeSaid=false;}}
  if(resume.length)toast('Paying out chain · tap Lock to hold it',1600);
  const pending=S.dropSides||[],missing=anchSides().filter(sd=>!S.anchors.some(a=>a.side===sd)&&!pending.includes(sd));
  if(!missing.length){updateMooringUI();return;}
  S.dropSides=[...pending,...missing];S.anchorCmd=true;updateMooringUI();toast('Anchor party to the bow',1300);
}
function lockAnchors(){
  if(!canDrive())return;releaseMooringInputs('anchor');
  const anchors=selectedAnchors();if(!anchors.length)return;
  for(const A of anchors){A.held=true;A.weighing=false;A.paying=false;A.tapHeave=false;}
  updateMooringUI();toast('Chain locked · '+Math.floor(Math.max(...anchors.map(a=>a.L0)))+' m out',1500);
}
function bringInAnchors(){
  if(!canDrive())return;releaseMooringInputs('anchor');
  const anchors=selectedAnchors();if(!anchors.length)return;
  const stop=anchors.some(a=>a.weighing);
  for(const A of anchors){A.held=true;A.weighing=!stop;A.paying=false;A.tapHeave=false;}
  updateMooringUI();toast(stop?'Chain held':anchors.length>1?'Bringing in both anchors':'Bringing in anchor',1500);
}
function letGo(){if(state!=='play')return;
  releaseMooringInputs('haul');
  if(sel>=0&&lines[sel].state!=='stowed'){lines[sel].state='stowed';toast(lines[sel].name+' line let go',1200);sel=-1;updateMooringUI();return;}
  let n=0;for(const ln of lines)if(ln.state!=='stowed'){ln.state='stowed';n++;}if(n)toast('All lines let go',1200);sel=-1;updateMooringUI();}
const env={wk:5,wFrom:270,sh:.2,sFrom:180,T:5.5,lam:48};
// Menu choices are the baseline. Mission weather may temporarily change env.
let selectedWeather={wk:env.wk,wFrom:env.wFrom,sh:env.sh,sFrom:env.sFrom};
const MISSION_SMALL_SWELL=.3,MISSION_APPROACH_OFFSHORE=1.75,MISSION_SMALL_OFFSHORE=.26,MISSION_STORM_OFFSHORE=2.3;
const missionStartSwell=()=>Math.min(selectedWeather.sh,MISSION_SMALL_SWELL);
function setMissionOcean(stage){
  const approach=stops&&stage===0;
  env.oAmp=stops?(approach?MISSION_APPROACH_OFFSHORE:MISSION_SMALL_OFFSHORE):undefined;
  env.oFrom=stops&&stage===3?0:undefined;
  // The first leg has a full sea offshore and the existing smaller swell in the pass.
  const innerScale=approach?MISSION_SMALL_OFFSHORE/MISSION_APPROACH_OFFSHORE:1;
  env.oFarGain=approach?MISSION_FAR_OCEAN_GAIN:0;
  if(waterSettings.ocean){
    waterSettings.ocean.innerScale=innerScale;
    waterSettings.ocean.farGain=env.oFarGain;
  }
  U.uOceanInnerScale.value=innerScale;
  U.uOceanFarGain.value=env.oFarGain;
}
const sharedSlip=({name,x,y,heading,length,width})=>
  ({name,x,y,h:heading*D2R,len:length,wid:width,either:true});
function exploreSlip(){
  const guest=sharedGuestBerths(shipId).find(berth=>berth.id===exploreBerthId);
  if(!guest)exploreBerthId='';
  return sharedSlip(guest??sharedHarbourBerth(shipId));
}
function buildLevel(i){
  lvI=i;LV=LEVELS[i];
  if(!harbourMap)harbourMap=buildHarbourMap();
  ({obstacles,buoys,navigationPolygons,trafficPolygons,navigationJunctions,shoreCrewAreas,bollards,allSlips}=harbourMap);
  worldEdge=true;
  layout=LV.role?challengeLayout(LV.role,shipId):null;
  canalRoute=canalRun?harbourCanalRun(LEN,BEAM,westCutRun):null;
  stops=LV.mission&&!explore&&!reefRun&&!canalRun?LV.stops.map(stop=>({...stop,...challengeLayout(stop.role,shipId)})):null;
  slip=canalRun?canalRoute.slip:explore?exploreSlip():LV.pier66?pier66Berth():stops?stops[0].slip:layout?.slip;
  if(reefRun){
    const [x,y]=RUN_A;
    slip={x,y,h:0,len:1,wid:1,hidden:true};
  }
}
function scenarioStart(){
  if(LV.pier66==='departure')return [slip.x,slip.y,slip.h/D2R+180];
  if(LV.pier66)return PIER_66.arrivalStart;
  if(reefRun)return RUN_A;
  if(canalRun)return canalRoute.start;
  if(explore)return sharedHarbourStart(shipId);
  if(stops)return MISSION_A;
  return layout.start;
}
function buildHarbourMap(){
  obstacles=[];buoys=[];let n=0;
  allSlips=[
    ...['super','ls','standard102','gow','luminance'].map(id=>sharedSlip(sharedHarbourBerth(id))),
    ...FORT_LAUDERDALE_GUEST_DOCKS.map(({dock:[x,y]})=>({x,y})),
    ...CHALLENGE_BERTH_CENTRES.map(([x,y])=>({x,y}))
  ];
  const add=(kind,p,extra)=>{let cx=0,cy=0;p.forEach(v=>{cx+=v[0];cy+=v[1];});cx/=p.length;cy/=p.length;let r=0;p.forEach(v=>r=Math.max(r,Math.hypot(v[0]-cx,v[1]-cy)));obstacles.push({kind,p,cx,cy,r,...extra});};
  buildSharedHarbour({
    land:(a,b,d,e)=>add('land',[[a,b],[d,b],[d,e],[a,e]]),
    bank:(p,detail)=>add('land',p,detail),
    dock:(p,detail)=>add('pier',p,detail),
    structure:p=>add('structure',p),
    pier:(a,b,d,e,detail)=>add('pier',[[a,b],[d,b],[d,e],[a,e]],detail),
    isle:(x,y,r)=>{const P=[];for(let k=0;k<12;k++){const a=k/12*TAU;P.push([x+Math.cos(a)*r,y+Math.sin(a)*r]);}add('isle',P,{ix:x,iy:y,ir:r});},
    boat:(x,y,h,l,b)=>add('boat',poly(x,y,h*D2R,l,b),{x,y,psi:h*D2R,l,b,look:LOOKS[n++%LOOKS.length]}),
    mover:(x,y,h,l,b,data)=>{
      const tr={...data,id:'traffic-'+n,origin:{x,y,psi:h*D2R},st:'wait',i:1,v:0,stopT:0,memory:{}};
      add('boat',poly(x,y,h*D2R,l,b),{x,y,psi:h*D2R,l,b,look:LOOKS[n++%LOOKS.length],tr});
    },
    buoy:(x,y,t)=>buoys.push({x,y,t})
  });
  for(const b of REEF_BUOYS){
    // Inbound through the offshore pass in Florida, red is to starboard.
    const t=b.t==='red'?'green':b.t==='green'?'red':b.t;
    buoys.push({...b,t});
  }
  for(const [x,y,t] of NORTH_REEF_MARKS)buoys.push({x,y,t});
  navigationPolygons=obstacles.filter(o=>!o.tr).map(o=>o.p);
  navigationPolygons.push(...SHARED_HARBOUR.navigationBarriers);
  trafficPolygons=navigationPolygons;
  navigationJunctions=SHARED_HARBOUR.navigation;
  shoreCrewAreas=obstacles.filter(o=>!o.naturalIsland&&(o.kind==='land'||o.kind==='pier')&&isQuayStrip(o.p)).map(dock=>({
    ...quayStrip(dock.p),dock,height:dock.kind==='pier'?1.2:1.6,
  }));
  // Stern posts for all the Med berths exist together on the same seawall.
  bollards=MED_MOOR_POSTS.flatMap(({x,y})=>{
    const dock=obstacles.find(o=>o.kind==='land'&&inside([x,y],o.p)&&!inside([x-2.6,y],o.p));
    return dock?[{x,y,h:.55,dock,outX:-1,outY:0}]:[];
  });
  // Bollards along every quay and pier edge near the fixed berths.
  for(const o of obstacles){
    if(o.naturalIsland||(o.kind!=='land'&&o.kind!=='pier'))continue;const P=o.p;
    for(let i=0;i<P.length;i++){
      const a=P[i],b=P[(i+1)%P.length],ex=b[0]-a[0],ey=b[1]-a[1],L=Math.hypot(ex,ey);if(L<6)continue;
      let nx=-ey/L,ny=ex/L;if((o.cx-(a[0]+b[0])/2)*nx+(o.cy-(a[1]+b[1])/2)*ny<0){nx=-nx;ny=-ny;}
      let lo=1e9,hi=-1e9;for(const v of P){const d=v[0]*nx+v[1]*ny;lo=Math.min(lo,d);hi=Math.max(hi,d);}
      const ins=Math.min(1.1,(hi-lo)/2),sp=o.kind==='pier'?10:8;
      for(let d=sp/2;d<L;d+=sp){
        const x=a[0]+ex/L*d+nx*ins,y=a[1]+ey/L*d+ny*ins;
        const ox=x-nx*(ins+1.5),oy=y-ny*(ins+1.5); // no bollards on an edge that backs onto more land
        if(allSlips.some(q=>Math.hypot(x-q.x,y-q.y)<230)&&!obstacles.some(o2=>o2!==o&&o2.kind!=='boat'&&inside([ox,oy],o2.p))&&!bollards.some(q=>Math.hypot(q.x-x,q.y-y)<.6))bollards.push({x,y,h:o.kind==='pier'?.4:.55,dock:o,outX:-nx,outY:-ny});
      }
    }
  }
  return {obstacles,buoys,navigationPolygons,trafficPolygons,navigationJunctions,shoreCrewAreas,bollards,allSlips};
}

function pier66Berth(){
  const dock=PIER_66.outerDock,h=dock.heading*D2R;
  const gap=BEAM*.5+1.25;
  return {x:dock.x+Math.sin(h)*gap,y:dock.y-Math.cos(h)*gap,h,
    len:dock.length-2,wid:BEAM+5.5,either:true};
}
function rollPier66Current(){
  return (Math.random()<.5?-1:1)*rnd(.40,1.50)/KN;
}

/* ---------- state ---------- */
let S,state='menu',T=0,parts=[],toastT=0,reefSurfTime=0;
/* wash particles: 0 aerated water (soft, long lived), 1 foam clumps, 2 contact rings */
const MAXP=innerWidth<600?2600:4500;
const spawn=(k,x,y,vx,vy,size,life,g,w)=>{if(parts.length<MAXP){const o={k,x,y,vx,vy,size,life,max:life,g,w:w||0,s:Math.random()*6.28,v:(Math.random()*4)|0,sw:0};parts.push(o);return o;}return null;};
const sprite=draw=>{const n=64,s=document.createElement('canvas');s.width=s.height=n;draw(s.getContext('2d'),n);return s;};
function reset(keepTraffic=false){
  releaseControls();resetFrameClock();
  toast.q=[];clearTimeout(toast.h);toast.h=null;toastT=0;$('toast').classList.add('off');
  $('fade').classList.remove('on');banner='';T=reefSurfTime=0;KW.on=false;
  nightEnv0=null;Object.assign(env,selectedWeather);
  setMissionOcean(0);
  if(stops)env.sh=missionStartSwell();
  if(U.uNight.value)applyNight(0);
  physGood=null;physWarned=false;
  const departure=LV.pier66==='departure';
  const [x,y,heading]=scenarioStart();
  tideV=explore?.85/KN:LV.pier66?rollPier66Current():(Math.random()<.5?-1:1)*(.45+.5*Math.random());
  S={x,y,stage:0,svc:null,dmgBank:0,mode:departure?'depart':'arrive',voyage:false,legT0:0,legHits0:0,passing:false,fend:0,fendN:[0,0],fStress:[0,0],fSq:[0,0],fPop:Array(fenderStations().length*2).fill(0),boom:null,bowX:previewHull()?importedBowHome():19.5,bowSide:-1,weigh:{'-1':0,'0':0,'1':0},anchors:[],anchSel:0,anchorCmd:false,fire:null,done:false,wreck:false,psi:heading*D2R,u:0,v:0,r:0,lever:[0,0],rpm:[0,0],gear:[0,0],clutch:[0,0],shiftTarget:[0,0],bumpOwned:[false,false],thr:0,thrSet:0,thrAct:0,sternThr:0,sternThrAct:0,rud:0,
     damage:0,hits:0,t:0,hold:0,inPos:false,lastTouch:-9,roll:0,shake:0,basinApproach:0,basinExit:0,marinaCourseDone:false,marinaEntered:false,
     enginesRunning:true,stabilisersOut:false,stabiliserTravel:0};
  if(canalRun)S.canalGate=0;
  if(reefRun)S.reefGate=0;
  parts=[];$('rud').value=0;cam.x=S.x;cam.y=S.y;
  lines=LINE_DEF.map((d,i)=>({i,name:d[0],kind:d[3],a:d[1]*SL,b:d[2]*SB,state:'stowed',bol:null,L0:0,t:0,ten:0,strain:0,fx:S.x,fy:S.y,ready:false,dist:999,prog:0,reach:0,good:false}));S.bowY=0;sel=-1;haul=0;anchorHold=null;$('result').hidden=true;
  setMooringSection(null);
  if(stops){slip=stops[0].slip;buildSlipMarker();S.night=0;applyNight(0);}
  setWaves();
  if(!keepTraffic)resetTraffic();
  resetNavigation();homeHands();if(departure)mooredStart();resetVisuals();resetTrail();
}
function resetTraffic(){
  for(const o of obstacles)if(o.tr){
    const tr=o.tr;Object.assign(tr,{st:'wait',i:1,v:0,stopT:0,yield:false,said:false,memory:{},notice:'',noticeT:0});
    Object.assign(o,tr.origin);o.cx=o.x;o.cy=o.y;o.p=poly(o.x,o.y,o.psi,o.l,o.b);o.dyn=null;
  }
}
function resetNavigation(){
  navCache={key:'',path:[],index:0,check:0,advice:{text:'',speedLimit:null},blocked:false,finalTarget:null};updateNavigation(0);
}
function homeHands(){
  hands=[];
  for(const post of [...bollards].sort((p,q)=>Math.hypot(p.x-slip.x,p.y-slip.y)-Math.hypot(q.x-slip.x,q.y-slip.y))){
    if(hands.length>=2)break;
    if(hands.some(h=>Math.hypot(h.post.x-post.x,h.post.y-post.y)<6))continue;
    const area=shoreCrewAreas.find(area=>area.dock===post.dock);
    if(!area)continue;
    const [x,y]=bollardStand(post,area);
    hands.push({x,y,post,route:[]});
  }
}
function setStop(i){
  releaseMooringInputs('haul');sel=-1;
  Object.assign(S,{stage:i,svc:null,inPos:false,hold:0,basinApproach:0,basinExit:0,
    marinaCourseDone:false,bridgeAligned:false,fuelClear:false,yardAligned:false,yardWarning:null});
  setMissionOcean(i);
  slip=stops[i].slip;
  buildSlipMarker();homeHands();resetNavigation();hudLast=-Infinity;
}
// Leave the two working boats at the yard entrance astern before turning.
const yardTurnClearance=()=>Math.max(100,Math.hypot(LEN,BEAM)/2+18);
function yardMouthWaypoint(exit){
  const distance=yardTurnClearance()+12;
  return [exit.x+distance*Math.cos(exit.heading),exit.y+distance*Math.sin(exit.heading)];
}
function yardArrivalPoint(berth){
  const exit=berth?.yardExit;
  if(!exit||S.mode!=='arrive'||S.yardAligned)return null;
  const cs=Math.cos(exit.heading),sn=Math.sin(exit.heading);
  const x=S.x-exit.x,y=S.y-exit.y;
  if(x*cs+y*sn<yardTurnClearance()+16&&Math.abs(y*cs-x*sn)<5){S.yardAligned=true;return null;}
  return yardMouthWaypoint(exit);
}
function fuelStandOff({x,y,h}){
  const cs=Math.cos(h),sn=Math.sin(h);
  const dx=S.x-x,dy=S.y-y,clearance=LEN*.5+5;
  return {along:dx*cs+dy*sn,across:dx*sn-dy*cs,clearance,point:[x+sn*clearance,y-cs*clearance]};
}
function fuelArrivalPoint(berth){
  if(!stops||berth.role!=='fuel'||S.fuelAligned)return null;
  const {along,across,clearance,point}=fuelStandOff(berth.slip);
  if(Math.abs(along)<7&&across<clearance+7){S.fuelAligned=true;return null;}
  return point;
}
function fuelDeparturePoint(){
  const previous=stops?.[S.stage-1];
  if(previous?.role!=='fuel'||S.fuelClear)return null;
  const {along,across,clearance,point}=fuelStandOff(previous.slip);
  if(across>=clearance-3||Math.abs(along)>previous.slip.len*.55){S.fuelClear=true;return null;}
  return point;
}
function yardDeparture(requireTurningRoom=true){
  const previous=stops?.[S.stage-1]??(S.mode==='depart'?layout:null),exit=previous?.yardExit;
  if(!exit)return null;
  const cs=Math.cos(exit.heading),sn=Math.sin(exit.heading);
  const outward=(x,y)=>(x-exit.x)*cs+(y-exit.y)*sn;
  const along=outward(S.x,S.y);
  const across=-(S.x-exit.x)*sn+(S.y-exit.y)*cs;
  const start=outward(previous.slip.x,previous.slip.y)-.6*previous.slip.len;
  const clearance=requireTurningRoom?yardTurnClearance():Math.hypot(LEN,BEAM)/2+3;
  if(along<start||along>clearance||Math.abs(across)>exit.halfWidth+BEAM/2)return null;
  if(!requireTurningRoom&&ownPoly().every(([x,y])=>outward(x,y)>3))return null;
  return previous;
}
const yardAhead=exit=>Math.cos(S.psi-exit.heading)>0;
const yardExitDirection=exit=>yardAhead(exit)?'Go straight out ahead':'Back straight out';
function warnYardDeparture(){
  const berth=yardDeparture();
  if(!berth)return;
  const order=shaftOrder(S.lever[0])+shaftOrder(S.lever[1]);
  if(Math.abs(order)<.08)return;
  const warning=lines.some(line=>line.state!=='stowed')?'Lines still ashore · release the remaining lines before leaving the yard':
    (order>0)!==yardAhead(berth.yardExit)?'Follow the yard entrance · '+yardExitDirection(berth.yardExit):null;
  if(warning&&S.yardWarning!==warning)toast(warning,3200);
  S.yardWarning=warning;
}
const playerContact=()=>{
  const c=Math.cos(S.psi),s=Math.sin(S.psi),[tx,ty]=tideAt(S.x,S.y,tideP);
  return{id:'player',x:S.x,y:S.y,heading:S.psi,length:LEN,beam:BEAM,vx:S.u*c-S.v*s+tx,vy:S.u*s+S.v*c+ty};
};
const trafficContact=o=>({id:o.tr.id,x:o.x,y:o.y,heading:o.psi,length:o.l,beam:o.b,speed:o.tr.st==='go'?o.tr.v:0});
const inHarbour=(x,y)=>SHARED_HARBOUR.harbourZones
  .some(([x0,y0,x1,y1])=>x>=x0&&x<=x1&&y>=y0&&y<=y1);
const offshoreRejoinRadius=2250;
const outsideIslandRing=()=>Math.hypot(S.x,S.y)>=offshoreRejoinRadius-85;
function offshoreApproach(destination){
  const {x,y}=S,across=Math.abs(x);
  const northSea=y<NORTH_REEF_OFFSHORE_Y+6,southSea=y>1530;
  if(across<735&&!northSea&&!southSea){S.reefEntryAligned=false;return null;}
  const north=northSea||!southSea&&y< -60;
  if(north?destination[1]<=NORTH_REEF_AHEAD_Y:destination[1]>=1000)return null;
  if(across<22)S.reefEntryAligned=true;
  if(S.reefEntryAligned&&across<145)return null;
  S.reefEntryAligned=false;
  // Come around the end of the shelf before lining up with the entrance.
  const seaLine=north?NORTH_REEF_OFFSHORE_Y-170:1790;
  const seaward=north?y<seaLine+25:y>seaLine-25;
  if(seaward)return [0,y];
  return [Math.sign(x)*Math.max(across,960),seaLine];
}
function reefGuide(direction){
  if(direction<0&&outsideIslandRing()){
    const bearing=Math.atan2(S.y,S.x);
    const turn=Math.atan2(Math.sin(EXIT_A-bearing),Math.cos(EXIT_A-bearing));
    // Stay outside the ridges until the yacht lines up with the southern entrance.
    if(Math.abs(turn)>.12){
      const next=bearing+clamp(turn,-.16,.16);
      return [Math.cos(next)*offshoreRejoinRadius,Math.sin(next)*offshoreRejoinRadius];
    }
  }
  const outward=direction>0;
  const ahead=S.y+(outward?35:28)*direction;
  if(direction>0&&ahead>=1515)return runFin().slice(0,2);
  if(direction<0&&ahead<800)return [0,700];
  const y=clamp(ahead,800,1515);
  // Ease along the bends so the bow and stern stay clear. Keep the western
  // passage available when the player is already on that side of the cardinal marks.
  const side=S.y>1215&&S.y<1460&&S.x< -10?-1:1;
  const bend=44*Math.exp(-(((y-1080)/(outward?102:95))**2));
  const coralCentre=MID_Y+(outward?16:0);
  const coral=33*Math.exp(-(((y-coralCentre)/85)**2))*ssm(1180,1240,y);
  return [bend+side*coral,y];
}
function innerBasinArrival(){
  return LV.role==='inner'&&S.mode==='arrive'&&!S.done&&!S.wreck;
}
function innerBasinStage(){
  if(!innerBasinArrival())return '';
  return !S.marinaEntered?'inlet':S.basinApproach<layout.approach.length?'turn':'berth';
}
function basinApproachPoint(berth){
  const { approach, basinHalfWidth }=berth;
  // A skipper already inside the approach lane can pick up the berth cue directly.
  const inLane=basinHalfWidth&&Math.abs(S.x-slip.x)<basinHalfWidth-BEAM/2&&S.y>=approach.at(-1)[1]&&S.y<=slip.y;
  if(inLane)S.basinApproach=approach.length;
  const next=approach[S.basinApproach];
  if(next&&Math.hypot(S.x-next[0],S.y-next[1])<19)S.basinApproach++;
  return approach[S.basinApproach];
}
function basinDeparturePoint(){
  const waypoints=(stops?.[S.stage-1]??(S.mode==='depart'?layout:null))?.departure;
  if(!waypoints||S.marinaCourseDone)return null;
  if(S.y<NORTH_REEF_AHEAD_Y){S.marinaCourseDone=true;return null;}
  if(S.basinExit===0&&S.y<=waypoints[0][1]+1&&Math.abs(S.x-waypoints[0][0])<BEAM*.5+6)S.basinExit=1;
  const next=waypoints[S.basinExit];
  if(next&&S.basinExit>0&&Math.hypot(S.x-next[0],S.y-next[1])<14)S.basinExit++;
  const point=waypoints[S.basinExit];
  const end=LV.role==='inner'?innerDepartureEnd:marinaDeparture.length;
  return point?{point,follow:false}:inletCourseCue(marinaDeparture,end);
}
function inletCourseCue(course,end=course.length){
  if(S.marinaCourseDone)return null;
  const along=courseProgress(course,S.x,S.y),centre=coursePoint(course,along);
  const near=Math.hypot(S.x-centre[0],S.y-centre[1])<28+BEAM*.25;
  if(near&&course===marinaArrival&&innerBasinArrival()&&along>=marinaMouthStation-8)S.marinaEntered=true;
  if(near&&along>=end-14){S.marinaCourseDone=true;return null;}
  if(!near)return {point:coursePoint(course,0),follow:false};
  const point=coursePoint(course,Math.min(end,along+Math.min(39,20+LEN*.12)));
  const follow=segmentClear([S.x,S.y],point,navigationPolygons,BEAM*.5+.6);
  return {point:follow?point:centre,follow};
}
function anchorageCourseCue(){
  const along=courseProgress(anchorageCourse,S.x,S.y);
  const centre=coursePoint(anchorageCourse,along);
  if(Math.hypot(S.x-centre[0],S.y-centre[1])>25+BEAM*.5){
    return {point:ANCHORAGE_SHORTCUT[0],phase:'anchorage-entry'};
  }
  const point=coursePoint(anchorageCourse,along+Math.min(44,20+LEN*.18));
  const phase=Math.hypot(S.x-slip.x,S.y-slip.y)<slip.len/2+LEN*.28?'anchorage-bay':'anchorage-shortcut';
  return {point,phase,follow:segmentClear([S.x,S.y],point,navigationPolygons,BEAM*.5+.6)};
}
function bridgeAcross(px,py){
  const {x,y,angle}=PIER_66.bridge;
  return -(px-x)*Math.sin(angle)+(py-y)*Math.cos(angle);
}
function bridgeOffset(px,py){
  const {x,y,angle}=PIER_66.bridge;
  return (px-x)*Math.cos(angle)+(py-y)*Math.sin(angle);
}
const bridgeProtectedDistance=()=>PIER_66.bridge.fenderHalfLength+LEN*.5+5;
// Keep the approach on the bridge axis until the whole yacht has cleared
// its protection fenders. A centre crossing only validates the challenge gate.
function bridgeNavigation(destination,required){
  if(S.mode==='free')return null;
  const {clearWidth}=PIER_66.bridge;
  const side=bridgeAcross(S.x,S.y),direction=Math.sign(bridgeAcross(...destination));
  const clear=bridgeProtectedDistance(),approach=Math.max(77,clear+8);
  const forward=side*direction;
  if(S.bridgeDirection!==direction||forward>=clear)S.bridgeAligned=false;
  S.bridgeDirection=direction;
  if(!direction||(!required&&forward>=0&&!S.bridgeAligned))return null;
  const offset=Math.abs(bridgeOffset(S.x,S.y));
  if(!S.bridgeAligned&&forward<=0&&forward> -approach-15&&offset<(clearWidth-BEAM)*.20)S.bridgeAligned=true;
  return S.bridgeAligned?{point:pier66BridgePoint(0,direction*approach),phase:'bridge'}:
    {point:pier66BridgePoint(0,-direction*approach),phase:'bridge-align'};
}
function pier66CastOff(){
  if(!LV.pier66||S.mode!=='depart'||S.pierBridgeCleared||S.pierCastOff)return null;
  const berthStation=bridgeAcross(slip.x,slip.y);
  if(Math.abs(bridgeOffset(S.x,S.y))<3||Math.abs(bridgeAcross(S.x,S.y)-berthStation)>(slip.len+LEN)/2){
    S.pierCastOff=true;
    return null;
  }
  return pier66BridgePoint(0,berthStation);
}
function updateNavigation(dt=0){
  if(!S)return;
  if(reefRun){
    const gate=REEF_GATE_STATIONS[S.reefGate];
    const missed=gate!==undefined&&S.y>=gate;
    navCache.path=[missed?(S.y>gate+45?reefGuide(-1):[0,gate-38]):reefGuide(1)];
    navCache.index=0;navCache.key='reef';return;
  }
  if(canalRun){
    let point;
    if(canalGatePending()){
      point=harbourCanalGuide(canalRoute,S.canalGate,S.x,S.y);
    }else point=basinApproachPoint(canalRoute)||[slip.x,slip.y];
    navCache.path=[point];navCache.index=0;navCache.key='canal';
    navCache.advice=navigationAdvice(playerContact(),[],{harbour:inHarbour(S.x,S.y),speedLimit:canalRoute.speedLimit});
    return;
  }
  const mz=S.mode!=='depart'&&!S.anchors.length&&!S.anchorCmd?medZone():null;
  const toBridge=pierBridgeRequired()&&!S.pierBridgeCleared&&S.mode!=='free';
  const berth=stops?.[S.stage]??layout;
  const basinExit=basinDeparturePoint();
  const anchorage=berth?.anchor&&!basinExit?anchorageCourseCue():null;
  const enterBasin=S.mode!=='depart'&&berth?.approach;
  if(innerBasinArrival()&&inBasinTurningWater(S.x,S.y))S.marinaEntered=S.marinaCourseDone=true;
  const arrival=enterBasin?inletCourseCue(marinaArrival):null;
  const basin=enterBasin&&!arrival?basinApproachPoint(berth):null;
  const yardEntry=yardArrivalPoint(berth);
  const fuelEntry=fuelArrivalPoint(berth);
  const destination=toBridge?pier66BridgePoint(0,S.mode==='depart'?69:-69):
    S.mode==='depart'?departureGoal():mz?[mz.x,mz.y]:fuelEntry||yardEntry||arrival?.point||basin||anchorage?.point||[slip.x,slip.y];
  const fuelOff=fuelDeparturePoint();
  const yard=yardDeparture()?.yardExit;
  const bridgeHolding=S.bridgeAligned&&Math.abs(bridgeAcross(S.x,S.y))<bridgeProtectedDistance();
  if(!toBridge&&!bridgeHolding&&!yard&&(arrival?.follow||basinExit?.follow||anchorage?.follow)){
    const key=anchorage?.phase||(basinExit?'marina-exit-channel':'marina-approach-channel');
    navCache.check-=dt;
    if(navCache.key!==key||navCache.check<=0){
      navCache.advice=navigationAdvice(playerContact(),obstacles.filter(o=>o.tr).map(trafficContact),{harbour:true,speedLimit:6});
      navCache.check=.5;
    }
    navCache.path=[(basinExit||arrival||anchorage).point];navCache.index=0;navCache.key=key;navCache.blocked=false;return;
  }
  const seaApproach=!yard&&!basinExit&&offshoreApproach(destination);
  if(seaApproach){
    navCache.path=[seaApproach];navCache.index=0;navCache.key='offshore-rejoin';
    navCache.finalTarget=destination;navCache.blocked=false;return;
  }
  const northOutbound=destination[1]<NORTH_REEF_OFFSHORE_Y&&S.y>NORTH_REEF_OFFSHORE_Y+6;
  const northInbound=destination[1]>NORTH_REEF_AHEAD_Y&&S.y<NORTH_REEF_AHEAD_Y;
  if(!yard&&!basinExit&&(northInbound||northOutbound&&S.y<=northApproach[1]+14&&Math.abs(S.x)<NORTH_REEF_HALF_WIDTH)){
    const along=courseProgress(northFairway,S.x,S.y);
    const lineUp=northInbound&&S.y<NORTH_REEF_OFFSHORE_Y+45&&Math.abs(S.x)>NORTH_REEF_HALF_WIDTH*.65;
    navCache.path=[lineUp?[0,Math.min(S.y,NORTH_REEF_OFFSHORE_Y+26)]:
      coursePoint(northFairway,along+(northInbound?-32:38))];
    navCache.index=0;navCache.key='north-reef';navCache.finalTarget=destination;navCache.blocked=false;return;
  }
  const approachingFromSea=S.y>1000||(S.y>760&&Math.abs(S.x)<65)||(S.y> -150&&outsideIslandRing());
  const inbound=destination[1]<780&&approachingFromSea;
  const outbound=destination[1]>1550&&S.y<1515;
  if(!basinExit&&(inbound||(outbound&&S.y>=750))){
    navCache.path=[reefGuide(inbound?-1:1)];navCache.index=0;navCache.key=inbound?'reefin':'reefout';
    navCache.finalTarget=destination;navCache.blocked=false;return;
  }
  const pierOff=pier66CastOff();
  const bridge=!(fuelOff||yard||basinExit||northOutbound||outbound||pierOff)&&bridgeNavigation(destination,toBridge);
  const goal=fuelOff||(yard&&yardMouthWaypoint(yard))||
    basinExit?.point||pierOff||bridge?.point||(northOutbound?northApproach:outbound?[0,758]:destination);
  const phase=fuelOff?'fuel-off-dock':yard?'yard':yardEntry?'yard-align':fuelEntry?'fuel-align':basinExit?'marina-exit-'+S.basinExit:pierOff?'pier-off-dock':(bridge?.phase||
    (northOutbound?'north-approach':outbound?'reef-out':mz?'z':arrival?'marina-approach':basin?'basin-'+S.basinApproach:anchorage?.phase||'b'));
  const key=lvI+'|'+shipId+'|'+S.stage+'|'+S.mode+'|'+phase;
  const here=[S.x,S.y],clearance=BEAM*.5+.6;
  navCache.check-=dt;
  if(navCache.key!==key||navCache.check<=0){
    const current=navCache.path[navCache.index];
    if(navCache.key!==key||!current||!segmentClear(here,current,navigationPolygons,clearance)){
      navCache.path=planWaterRoute(here,goal,navigationJunctions,navigationPolygons,clearance);navCache.index=0;navCache.key=key;
      navCache.blocked=!navCache.path.length;navCache.waitAt=[...here];
    }
    navCache.finalTarget=goal;navCache.check=.5;
    // A visible next leg can be taken directly; never cut a corner through land.
    while(navCache.index<navCache.path.length-1&&segmentClear(here,navCache.path[navCache.index+1],navigationPolygons,clearance))navCache.index++;
    navCache.advice=navigationAdvice(playerContact(),obstacles.filter(o=>o.tr).map(trafficContact),{harbour:inHarbour(S.x,S.y),speedLimit:6});
  }
}
const windTo=()=>{
  const shelter=stops?.[S.stage]?.anchor?anchorageShelter(S.x,S.y):0;
  const a=(env.wFrom+180)*D2R+.12*Math.sin(T*.17)*(1-shelter);
  return[Math.sin(a),-Math.cos(a)];
};
const windSpd=()=>env.wk/KN*(1+.22*Math.sin(T*.31+1.3)+.1*Math.sin(T*.83));
const swellTo=()=>{const a=(env.sFrom+180)*D2R;return[Math.sin(a),-Math.cos(a)];};

/* ---------- collision (SAT on convex polygons) ---------- */
function sat(A,B){
  let best=1e9,bn=null;
  for(const P of [A,B])for(let i=0;i<P.length;i++){
    const p=P[i],q=P[(i+1)%P.length];let nx=q[1]-p[1],ny=p[0]-q[0];const l=Math.hypot(nx,ny);if(l<1e-9)continue;nx/=l;ny/=l;
    let a0=1e9,a1=-1e9,b0=1e9,b1=-1e9;
    for(const v of A){const d=v[0]*nx+v[1]*ny;if(d<a0)a0=d;if(d>a1)a1=d;}
    for(const v of B){const d=v[0]*nx+v[1]*ny;if(d<b0)b0=d;if(d>b1)b1=d;}
    const back=a1-b0,forward=b1-a0;if(back<=0||forward<=0)return null;
    const overlap=Math.min(back,forward);
    if(overlap<best){best=overlap;const dir=back<forward?-1:1;bn=[nx*dir,ny*dir];}
  }
  return{n:bn,depth:best};
}
function inside(pt,P){let s=0;for(let i=0;i<P.length;i++){const a=P[i],b=P[(i+1)%P.length];const cr=(b[0]-a[0])*(pt[1]-a[1])-(b[1]-a[1])*(pt[0]-a[0]);if(cr!==0){if(s===0)s=sgn(cr);else if(sgn(cr)!==s)return false;}}return true;}
function edgeOverlapCenter(hull,obstacle){
  let x=0,y=0,hits=0;
  for(let i=0;i<hull.length;i++){
    const a=hull[i],b=hull[(i+1)%hull.length],ax=b[0]-a[0],ay=b[1]-a[1];
    for(let j=0;j<obstacle.length;j++){
      const c=obstacle[j],d=obstacle[(j+1)%obstacle.length],bx=d[0]-c[0],by=d[1]-c[1];
      const cross=ax*by-ay*bx;
      if(Math.abs(cross)<1e-9)continue;
      const dx=c[0]-a[0],dy=c[1]-a[1];
      const t=(dx*by-dy*bx)/cross,u=(dx*ay-dy*ax)/cross;
      if(t<0||t>1||u<0||u>1)continue;
      x+=a[0]+t*ax;y+=a[1]+t*ay;hits++;
    }
  }
  return hits?[x/hits,y/hits]:null;
}
const REEF_OB={kind:'reef'};
function collide(){
  let touching=false,hull=null;
  for(const o of obstacles){
    const dx=o.cx-S.x,dy=o.cy-S.y,range=o.r+LEN/2+2;
    if(dx*dx+dy*dy>range*range)continue;
    const hp=hull??=ownPoly(),m=sat(hp,o.p);if(!m)continue;
    touching=true;const[nx,ny]=m.n;
    let px=0,py=0,k=0;
    for(const v of hp)if(inside(v,o.p)){px+=v[0];py+=v[1];k++;}
    for(const v of o.p)if(inside(v,hp)){px+=v[0];py+=v[1];k++;}
    if(k){px/=k;py/=k;}
    else{
      // A crossing edge can have no vertex inside either shape. Use the
      // overlap itself so the impulse acts at the correct station.
      const overlap=edgeOverlapCenter(hp,o.p);
      if(overlap)[px,py]=overlap;
      else{let mn=1e9;for(const v of hp){const d=v[0]*nx+v[1]*ny;if(d<mn){mn=d;px=v[0];py=v[1];}}}
    }
    contactAt(o,nx,ny,m.depth,px,py);
    hull=null; // The contact has moved the yacht off the obstacle.
  }
  /* the reef: the hull point furthest onto it is pushed back off, as a hard grounding */
  if(reefEnabled()&&Math.hypot(S.x,S.y)>720){let best=0,bx=0,by=0;for(const v of ownPoly(false)){const d=reefD(v[0],v[1]);if(d>best){best=d;bx=v[0];by=v[1];}}
    if(best>0){const e=.6,gx=reefD(bx+e,by)-reefD(bx-e,by),gy=reefD(bx,by+e)-reefD(bx,by-e),gl=Math.hypot(gx,gy)||1;touching=true;contactAt(REEF_OB,-gx/gl,-gy/gl,Math.min(best,4),bx,by);}}
  return touching;
}
function cutMainEngines(){
  const running=S.lever.some(Boolean)||S.rpm.some(Boolean)||S.gear.some(Boolean);
  clearEngineOrders();
  S.rpm.fill(0);S.gear.fill(0);S.clutch.fill(0);S.shiftTarget.fill(0);
  return running;
}
function contactAt(o,nx,ny,depth,px,py){
    const cs=Math.cos(S.psi),sn=Math.sin(S.psi);
    const rx=px-S.x,ry=py-S.y,a=rx*cs+ry*sn,b=-rx*sn+ry*cs;
    const [tx,ty]=tideAt(S.x,S.y,tideP);
    S.x+=nx*depth;S.y+=ny*depth;
    const otherSpeed=o.tr&&o.tr.st==='go'?o.tr.v:0;
    const reef=o.kind==='reef',side=b>0?1:0,relativeHeading=(o.psi||0)-S.psi;
    const prot=!reef&&(((!previewHull()||a<12*SL)&&sideFenders(side))||forwardFenderAt(side,a));
    const contact=resolveContact(physics,S,{a,b,nx:nx*cs+ny*sn,ny:-nx*sn+ny*cs,
      otherU:Math.cos(relativeHeading)*otherSpeed-tx*cs-ty*sn,
      otherV:Math.sin(relativeHeading)*otherSpeed+tx*sn-ty*cs,restitution:prot?.05:.15});
    if(contact.impact>0){
      S.u=contact.u;S.v=contact.v;S.r=contact.r;
      const hit=contact.impact;
      if(o.tr&&o.tr.st==='go'){o.tr.stopT=4;o.tr.v=0;S.u*=.25;S.v*=.25;S.r*=.25;} // both boats come to a stop
      const tied=lines.filter(l=>l.state==='fast').length>=2;
      if(prot){S.fSq[side]=Math.min(1,S.fSq[side]+hit*1.2+.03);S.fStress[side]+=Math.max(0,hit-(tied?.45:.12))*3;if(S.fStress[side]>2.2)popFender(side,px,py);}
      const soft=reef?.04:prot?(tied?.95:.55):.18;
      if(hit>soft){
        const cut=cutMainEngines();
        S.listV=clamp((S.listV||0)+(side?1:-1)*(hit-soft)*.07,-.14,.14);
        S.damage=Math.min(100,S.damage+((hit-soft)*45+2)*(reef?1.6:prot?.7:1.2));
        if((hit>1.1||S.damage>=70)&&!S.fire){S.fire={a:a*.8,b:b*.8};toast('Fire on board',2200);}
        S.hits++;S.shake=Math.min(1,hit);S.kick=hit;
        if(cut||S.t-(S.popT||-9)>1.5){
          const where=reef?'On the reef':'Hard contact',speed=(hit*KN).toFixed(1)+' kn';
          toast(where+' · '+speed+(cut?' · engines neutral':''),cut?2400:1600);
        }
        for(let i=0;i<10;i++)spawn(1,px,py,rnd(-2,2),rnd(-2,2),rnd(.7,1.2),rnd(1.2,2.4),.5);
        wakeDrop(px,py,Math.min(1.6,.4+hit*.3));S.sprayQ={t:0,k:Math.min(1.6,hit*.5),bias:side?-1:1,dur:.3,peak:.7};
      }
      else if(S.t-S.lastTouch>3&&hit>.03)toast(reef?'Scraping the reef':prot?'On the fenders':'Touching · no fenders that side',1100);
    }
    S.lastTouch=S.t;
}

/* ---------- physics ---------- */
function updateTraffic(dt){
  if(state!=='play'||dt<=0)return;
  const moving=obstacles.filter(o=>o.tr);
  if(!moving.length)return;
  const snapshot=moving.map(trafficContact),player=playerContact(),plans=[];
  for(const o of moving){const tr=o.tr;
    if(tr.st==='wait'){
      const go=Math.hypot(S.x-o.x,S.y-o.y)<(tr.activationRange??220);
      if(go){tr.st='go';tr.v=0;tr.memory={};}
    }
    if(tr.st!=='go')continue;
    let tg=tr.wp[tr.i],d=Math.hypot(tg[0]-o.x,tg[1]-o.y);
    while(tr.i<tr.wp.length-1&&d<Math.max(8,o.l*.45)){tr.i++;tg=tr.wp[tr.i];d=Math.hypot(tg[0]-o.x,tg[1]-o.y);tr.memory.replan=0;}
    const last=tr.i===tr.wp.length-1;
    if(last&&d<3&&tr.v<.5){tr.st='done';tr.v=0;tr.memory={};continue;}
    tr.stopT=Math.max(0,tr.stopT-dt);
    const cruise=Math.min(tr.spd,inHarbour(o.x,o.y)?6/KN:Infinity,last?Math.sqrt(Math.max(0,d-2)*1.1):Infinity);
    const vessel={...trafficContact(o),cruiseSpeed:tr.stopT>0?0:cruise};
    const plan=planTrafficStep({vessel,goal:tg,contacts:[player,...snapshot.filter(q=>q.id!==tr.id)],obstacles:trafficPolygons,dt,memory:tr.memory});
    plans.push([o,plan]);
  }
  // All vessels plan against the same snapshot, so array order grants no priority.
  for(const [o,plan] of plans){const tr=o.tr;
    if(o.x!==plan.x||o.y!==plan.y||o.psi!==plan.heading){
      o.x=o.cx=plan.x;o.y=o.cy=plan.y;o.psi=plan.heading;o.p=poly(o.x,o.y,o.psi,o.l,o.b);
    }
    tr.v=plan.speed;tr.memory=plan.memory;tr.yield=plan.reason!=='following';
    tr.noticeT=Math.max(0,(tr.noticeT||0)-dt);
    const notice=navigationAdvice(player,[trafficContact(o)]);
    if(notice.risk&&notice.kind!==tr.notice&&tr.noticeT===0){tr.notice=notice.kind;tr.noticeT=12;toast(notice.text,3200);}
    else if(!notice.risk&&tr.noticeT===0)tr.notice='';
    const sp=tr.v;
    if(sp>.6&&Math.random()<dt*22)spawn(1,o.x-Math.cos(o.psi)*o.l*.5+rnd(-1,1),o.y-Math.sin(o.psi)*o.l*.5+rnd(-1,1),-Math.cos(o.psi)*1.5,-Math.sin(o.psi)*1.5,rnd(.6,1.1),rnd(2,4),.5);
    if(sp>.6&&Math.random()<dt*10){const sd=Math.random()<.5?-1:1;spawn(1,o.x+Math.cos(o.psi)*o.l*.45-Math.sin(o.psi)*sd*o.b*.5,o.y+Math.sin(o.psi)*o.l*.45+Math.cos(o.psi)*sd*o.b*.5,-Math.sin(o.psi)*sd,Math.cos(o.psi)*sd,.5,rnd(1.5,3),.35);}
  }
}
// Even with a nearly still centre, the bow and stern must be moving slowly.
const settledForMooring=(speed,yawRate)=>speed<.2&&Math.abs(yawRate)*LEN*.5<25*.6*D2R;
function anchorageStatus(){
  const active=!!stops?.[S.stage]?.anchor;
  const insideDrop=a=>active&&Math.hypot(a.dropX-slip.x,a.dropY-slip.y)<=slip.len/2;
  const inside=S.anchors.some(insideDrop);
  const landed=S.anchors.some(a=>a.landed&&insideDrop(a));
  const complete=active&&S.done;
  const status=complete||landed?'Anchor down':S.anchorCmd?'Preparing anchor':inside?'Anchor falling':
    S.anchors.length?'Outside circle · raise and retry':'Drop inside the circle';
  return {inside,landed,complete,status};
}
function propellerJet(i){
  const rpm=S.rpm[i],direction=sgn(rpm),offset=(i===0?-1:1)*physics.propArm;
  const thrust=propellerThrust(physics,rpm,S.u-offset*S.r)*direction;
  const bollard=rpm<0?physics.thrustAstern:physics.thrustAhead;
  return direction*Math.min(Math.abs(rpm),Math.sqrt(Math.max(0,thrust)/bollard));
}
const MAX_THRUST_WASH=560; // Retain the dispersed tails while both screws and both thruster groups are active.
function shedThrustBubbles(q,scale,side){
  const spread=q.surfaceRadius*.42*side;
  const patch=spawn(1,q.surfaceX-q.ay*spread,q.surfaceY+q.ax*spread,
    q.surfaceVX-q.ay*.21*side,q.surfaceVY+q.ax*.21*side,(.25+.17*q.power)*scale,rnd(1.9,3.1),.08);
  if(patch){patch.jet=true;patch.weight=(.38+.24*q.power)*(q.source>=2?.8:1)*(q.streamScale??1);patch.sw=q.spin*.19;}
}
function updateThrustWash(jets,dt,currentX,currentY){
  const wash=S.thrustWash??=[],clocks=S.thrustWashClocks??=[0,0,0,0],orders=S.thrustWashOrders??=[0,0,0,0];
  const runTime=S.thrustWashRunTime??=[0,0,0,0];
  const scale=Math.sqrt(SL),cx=Math.cos(S.psi),sx=Math.sin(S.psi);
  const {washFittings,tunnelOutlets=stockTunnelOutlets}=previewHull()??{};
  for(let i=wash.length-1;i>=0;i--){
    const q=wash[i],tunnel=q.source>=2;
    const streamScale=q.streamScale??1;
    const plumeScale=scale*streamScale*(tunnel?.67:1),surfaceScale=scale*streamScale*(tunnel?.78:1);
    q.age+=dt;
    if(q.age>=q.life){
      wash.splice(i,1);
      continue;
    }
    // Rudder deflection builds just behind the blades. The expanding roll then curls around that path.
    const spread=1-Math.exp(-Math.max(0,q.age-.09)/1.18);
    const angle=q.heading+q.bend*(1-Math.exp(-Math.max(0,q.age-.075)/.42))
      +.27*spread*Math.sin(q.phase*.63);
    q.ax=Math.cos(angle);q.ay=Math.sin(angle);
    const speed=q.speed*(.105+.895*Math.exp(-q.age/1.89)),drift=Math.exp(-q.age/2.15);
    q.vx=q.ax*speed+q.driftX*drift;
    q.vy=q.ay*speed+q.driftY*drift;
    q.cx+=(q.vx+currentX)*dt;
    q.cy+=(q.vy+currentY)*dt;

    // The jet grows from a compact core into a rolling cap as it entrains still water.
    q.phase+=q.spin*dt/(1+.72*q.age);
    const roll=(.065+(1.03+.60*q.power)*spread)*plumeScale;
    const across=roll*Math.sin(q.phase),risePhase=Math.cos(q.phase);
    q.x=q.cx-q.ay*across;
    q.y=q.cy+q.ax*across;
    q.radius=q.initialRadius+(1.17+.87*q.power)*spread*plumeScale;
    q.spread=spread;
    const tail=1-ssm(q.life*.45,q.life,q.age);
    q.strength=q.density*(.67+.33*ssm(0,.23,q.age))*Math.exp(-q.age/q.decayTime)*tail;
    // Air rises out of an upper lobe. The turbulent water still moves below that lobe after it vents.
    q.level=Math.max(.42*plumeScale,q.level-(.39+.65*q.power+.40*ssm(.13,.88,q.age))*scale*dt);
    q.depth=Math.max(.23*plumeScale,q.level-.43*roll*risePhase);

    if(q.surfaceAge>=0){
      q.surfaceAge+=dt;
      const slow=Math.exp(-dt*(.67+.61*ssm(0,2.8,q.surfaceAge)));
      q.surfaceVX*=slow;q.surfaceVY*=slow;
      q.surfaceX+=(q.surfaceVX+currentX)*dt;q.surfaceY+=(q.surfaceVY+currentY)*dt;
      q.surfaceRadius=(.52+(.31+.19*q.power)*ssm(0,1.9,q.surfaceAge))*surfaceScale;
      q.surfaceStrength=(.15+.31*q.power)*ssm(0,.43,q.surfaceAge)*(1-ssm(1.2,3.85,q.surfaceAge))
        *(1-ssm(q.life-1.25,q.life,q.age))*(tunnel?.8:1)*streamScale;
      if(q.power>.44&&q.surfaceAge>=q.shedAgainAt){
        shedThrustBubbles(q,surfaceScale,-q.ventSide);
        q.shedAgainAt=Infinity;
      }
      continue;
    }
    const rise=q.level-(.63+.14*risePhase)*roll*ssm(.33,.86,q.age);
    if(rise>0||q.age<q.ventAfter||q.age>q.life-.45)continue;
    const front=q.radius*.26,flank=q.ventSide*q.radius*.40;
    const airX=q.x+q.ax*front-q.ay*flank,airY=q.y+q.ay*front+q.ax*flank;
    const dx=airX-S.x,dy=airY-S.y,along=cx*dx+sx*dy,sideways=Math.abs(cx*dy-sx*dx);
    if(along>waterHull.stern&&along<waterHull.bow&&sideways<wetBeam(along)+.12*scale)continue;
    q.surfaceX=airX;q.surfaceY=airY;
    q.surfaceVX=q.vx*.64-q.ay*q.ventSide*.45*scale;
    q.surfaceVY=q.vy*.64+q.ax*q.ventSide*.45*scale;
    q.surfaceAge=0;q.surfaceRadius=.52*surfaceScale;
    shedThrustBubbles(q,surfaceScale,q.ventSide);
  }

  const tunnelAuthority=clamp(1-Math.abs(S.u)/4,0,1),hasSternThruster=physics.sternThrusterForce>0;
  const ship=SHIPS[shipId];
  const cruise=ssm(1.2,6,Math.hypot(S.u,S.v));
  for(let i=0;i<(hasSternThruster?4:3);i++){
    const tunnel=i>=2;
    const jet=tunnel?(i===2?S.thrAct:S.sternThrAct)*tunnelAuthority:jets[i];
    const power=Math.abs(jet),order=power>.062?sgn(jet):0;
    if(order!==orders[i]){orders[i]=order;clocks[i]=0;runTime[i]=0;}
    if(!order)continue;
    runTime[i]=Math.min(5,runTime[i]+dt);
    clocks[i]-=dt;
    if(clocks[i]>0)continue;
    // The emitted parcel keeps its own lifetime when the lever is released or reversed.
    const sustained=power*ssm(.65,5,runTime[i]);
    const life=5.1+1.55*power+sustained*(tunnel?1.75:6.5+2.3*cruise);
    const decayTime=3+.4*power+.72*sustained;
    const side=tunnel?-order:i===0?-1:1;
    const end=i===2?'bow':'stern',sideIndex=side<0?0:1;
    const fittings=tunnel?washFittings?.[end]:washFittings?.propeller;
    const paired=tunnel?tunnelOutlets?.[end]?.[sideIndex]:undefined;
    const outlets=paired??[fittings?.[sideIndex]];
    if(wash.length+outlets.length>MAX_THRUST_WASH)continue;
    // A pair shares the group order and its total visual wash.
    const streamScale=1/Math.sqrt(outlets.length);
    const defaultAlong=tunnel?(i===2?physics.thrusterArm:physics.sternThrusterArm):physics.propAlong;
    const tunnelWidth=i===3?ship.sternThrusterHalfWidth:undefined;
    const defaultDepth=tunnel?(i===2?ship.bowThrusterDepth:ship.sternThrusterDepth):ship.propDepth;
    for(const fitting of outlets){
      const along=(fitting?.[0]??defaultAlong)+(!tunnel&&order<0?1.9*SL:0);
      const width=fitting?fitting[2]:side*(tunnel?(tunnelWidth??wetBeam(along)):physics.propArm);
      const lateral=width+(tunnel?side*.10:0);
      const heading=S.psi+(tunnel?side*Math.PI/2:order>0?Math.PI:side*.13)+rnd(-.057,.057);
      const bend=tunnel?rnd(-.25,.25):order>0?-.78*(.72+.28*power)*S.rud/35+side*.082:side*.59;
      const ax=Math.cos(heading),ay=Math.sin(heading);
      const x=S.x+along*cx-lateral*sx,y=S.y+along*sx+lateral*cx;
      const shaftDepth=fitting?-fitting[1]:defaultDepth;
      const depth=shaftDepth==null?(tunnel?rnd(.75,.91):rnd(1.39,1.71))*scale:shaftDepth*rnd(.90,1.10);
      const initialRadius=rnd(.27,.36)*scale*streamScale*(tunnel?.82:1);
      const speed=(tunnel?1.95+3.60*power:2.+5.05*power)*rnd(.85,1.14);
      const densityScale=streamScale*(tunnel?.84:1);
      const sway=(S.v+S.r*along)*.23,carry=S.u*.27;
      const spin=(tunnel?-order:-side*order*physics.propHandedness)*rnd(2.15,3.14);
      const ventSide=Math.random()<.5?-1:1;
      wash.push({x,y,cx:x,cy:y,ax,ay,vx:ax*speed,vy:ay*speed,heading,bend,spin,
        phase:rnd(0,TAU),power,speed,driftX:carry*cx-sway*sx,driftY:carry*sx+sway*cx,
        level:depth,depth,initialRadius,radius:initialRadius,spread:0,density:(.45+1.45*power)*densityScale,strength:(.30+.96*power)*densityScale,
        source:i,order,age:0,life,decayTime,ventSide,ventAfter:rnd(.48,.73),shedAgainAt:rnd(.35,.67),
        surfaceAge:-1,surfaceStrength:0,streamScale});
    }
    clocks[i]+=rnd(.86,1.14)/((5.7+(tunnel?3.9:4.4)*power)*streamScale);
  }
}
const FIRST_GEAR_ORDER = .02;
const engineOrder = lever => Math.abs(lever) < FIRST_GEAR_ORDER ? 0 : lever;
function shaftOrder(lever){
  const order=engineOrder(lever);
  if(order<=0)return order;
  // The clutch engages at idle. Additional lever travel progressively opens the throttle.
  const throttle=(order-FIRST_GEAR_ORDER)/(1-FIRST_GEAR_ORDER);
  return physics.idleAheadShaft+(1-physics.idleAheadShaft)*throttle**2;
}
function step(dt){
  if(S.passing&&advancePassage(dt))return;
  S.t+=dt;
  const finTarget=Number(S.stabilisersOut);
  S.stabiliserTravel+=clamp(finTarget-S.stabiliserTravel,-dt/2,dt/2);
  advanceMissionEnvironment(dt);setWaves();advanceDeckWork(dt);
  updateTraffic(dt);
  warnYardDeparture();
  for(let i=0;i<2;i++){S.fStress[i]=Math.max(0,S.fStress[i]-.12*dt);S.fSq[i]*=Math.max(0,1-4*dt);}
  const thrustDt=dt*physics.thrustResponse;
  for (let i = 0; i < 2; i++) {
    const order = S.enginesRunning ? shaftOrder(S.lever[i]) : 0, want = sgn(order);
    const dockingBump = S.bumpOwned[i] && Math.abs(S.u) < 2; // Through-water speed below about 4 kn.
    if (S.gear[i] !== want) {
      const rundown = .9 * thrustDt;
      S.rpm[i] -= clamp(S.rpm[i], -rundown, rundown);
      if (S.rpm[i] !== 0) continue;
      S.gear[i] = 0;
      if (S.shiftTarget[i] !== want) {
        S.clutch[i] = 0;
        S.shiftTarget[i] = want;
      }
      if (!want) continue;
      const dwell = dockingBump ? .12 : .45;
      S.clutch[i] += thrustDt;
      if (S.clutch[i] > dwell) {
        S.gear[i] = want;
        S.clutch[i] = 0;
      }
      continue;
    }
    S.clutch[i] = 0;
    S.shiftTarget[i] = 0;
    // A docking nudge takes up the shaft promptly, then builds the rest of the order.
    const pickup = .54 * order;
    const pickingUp = dockingBump && Math.abs(S.rpm[i]) < Math.abs(pickup);
    const target = pickingUp ? pickup : order;
    // Build ahead power gradually and use the quicker ramp for braking orders.
    const buildingAhead = order > 0 && order > S.rpm[i];
    const rate = dockingBump ? (pickingUp ? 4 : 1.35) * Math.abs(order) : buildingAhead ? .38 : .5;
    S.rpm[i] = want ? S.rpm[i] + clamp(target - S.rpm[i], -rate * thrustDt, rate * thrustDt) : 0;
  }
  const tunnelStep=2.5*thrustDt;
  S.thrAct+=clamp(S.thr-S.thrAct,-tunnelStep,tunnelStep);
  const sternActual=S.sternThrAct??0;
  S.sternThrAct=physics.sternThrusterForce?sternActual+clamp((S.sternThr??0)-sternActual,-tunnelStep,tunnelStep):0;
  const cs=Math.cos(S.psi),sn=Math.sin(S.psi),u=S.u,v=S.v,r=S.r;
  const S2=SL*SL;
  let {X,Y,N}=vesselForces(physics,S);
  // Hydrodynamics and foam use velocity through the water; wind and shore gear use velocity over ground.
  const [tx,ty]=tideAt(S.x,S.y,tideP),waterVx=u*cs-v*sn,waterVy=u*sn+v*cs;
  const vx=waterVx+tx,vy=waterVy+ty,groundSpeed=Math.hypot(vx,vy);
  // wind on the topsides, centre of effort forward of midships
  const wd=windTo(),ws=windSpd();
  const ax=wd[0]*ws-vx,ay=wd[1]*ws-vy,wu=ax*cs+ay*sn,wv=-ax*sn+ay*cs;
  const yw=242*S2*wv*Math.abs(wv);
  X+=41*SB*SB*wu*Math.abs(wu);Y+=yw;N+=3.5*SL*yw;
  // The dominant shared wave supplies the forcing phase. Acceleration is down
  // its slope; short visual chop is filtered out of this planar hull model.
  syncWavePhase();const sw=WV[0],sd=[sw.dx,sw.dz],ph=sw.k*(sd[0]*S.x+sd[1]*S.y)-sw.ph,seaShelter=shelter(S.x,S.y);
  const fs=(-60e3*env.sh*Math.cos(ph)+2500*env.sh*env.sh)*MR*seaShelter*1.65,su=sd[0]*cs+sd[1]*sn,sv=-sd[0]*sn+sd[1]*cs;
  X+=fs*su;Y+=fs*sv;N+=5e5*MR*SL*env.sh*Math.sin(ph)*2*su*sv*seaShelter*1.2;
  /* the long ocean swell outside the reef pushes her too: surging her along and setting her sideways as each crest goes
     through, with a slow drift in the way the swell runs. Where the deep-water swell runs onto the shallows at the
     reef's outer edge it shoals, steepening and pushing harder, strongest right at the edge and in the mouth of the pass */
  if(reefEnabled()&&waterSettings.ocean){const ow=WV[6],oc=waterSettings.ocean,od=Math.hypot(S.x-oc.x,S.y-oc.z),ex=oceanExposure(waterSettings,S.x,S.y,oceanForceExposure).value;
    if(oc.farGain&&ex>=2&&!S.offshoreRollersSaid){
      S.offshoreRollersSaid=true;toast('Put a lid on your coffee',2800);
    }
    if(ow&&ex>0)for(const w of [ow,WV[7]]){if(!w)continue;const wr=oceanWrap(waterSettings,w.dx,w.dz,S.x,S.y,_owr),oph=w.k*wr.s-w.ph,shoal=1+.9*Math.exp(-(((od-1430)/110)**2)),A=w.amp*ex*shoal,mg=physics.mx*9.81;
      const of=-.18*mg*A*w.k*Math.cos(oph)+.004*mg*A*A*w.k,ou=wr.gx*cs+wr.gz*sn,ov=-wr.gx*sn+wr.gz*cs; /* pushed along the swell's own, bent, line of travel */
      X+=of*ou;Y+=of*ov;N+=.15*mg*A*w.k*LEN*Math.sin(oph)*ou*ov;}}
  if(KW.on){KW.pos+=KW.c*dt;const xb=kingX(S.x,S.y);
    if(xb<100&&xb>0&&!S.kingSaid){S.kingSaid=1;toast('Here it comes · bow into it!',2600);}
    // push along its travel, strongest on the face, at bow and stern separately so a beam-on boat gets slewed round
    const kd=KW.d,push=(px,py)=>{const hh=kingH(px,py),sl=kingS(px,py);return physics.mx*9.81*(Math.max(0,-sl)*.55+hh/40*.6);};
    const bx=S.x+cs*LEN*.4,by=S.y+sn*LEN*.4,ax=S.x-cs*LEN*.4,ay=S.y-sn*LEN*.4,Pb=push(bx,by),Pa=push(ax,ay);
    const fu=kd[0]*cs+kd[1]*sn,fv=-kd[0]*sn+kd[1]*cs;X+=(Pb+Pa)*.5*fu;Y+=(Pb+Pa)*.5*fv;N+=(Pb-Pa)*fv*LEN*.4*.6;
    if(Math.abs(xb)<6&&!S.kingHit){S.kingHit=true;S.shake=.8;S.kick=1.4;S.sprayQ={t:0,k:1.6,bias:clamp(-fv,-1,1),dur:.6,peak:1.3};}
    if(xb<-320)KW.on=false;}
  S.roll=env.sh*Math.cos(ph)*sv*.07*seaShelter-wv*Math.abs(wv)*.00012;

  // mooring lines: thrown on a tap; the selected one is heaved in or slacked while a button is held
  // heaving on all lines evens the load: slack lines come in quickly, the hard ones are eased a touch
  for(const ln of lines)updateLineOrigin(ln,cs,sn);
  const allH=haul>0&&(sel<0||lines[sel].state!=='fast'),fastL=lines.filter(l=>l.state==='fast'),avgT=fastL.length?fastL.reduce((q,l)=>q+(l.ten||0),0)/fastL.length:0,
    lenOf=l=>Math.hypot(l.bol.x-l.fx,l.bol.y-l.fy),avgD=fastL.length?fastL.reduce((q,l)=>q+lenOf(l),0)/fastL.length:1;
  for(const ln of lines){
    const {fx,fy}=ln;ln.tl=ln.ten;ln.ten=0;
    if(ln.state==='throw'){
      ln.t+=dt/.9;sendHand(ln.bol);
      if(ln.t>=1){ln.state='haul';ln.prog=0;}
    }else if(ln.state==='haul'){
      const d=Math.hypot(ln.bol.x-fx,ln.bol.y-fy);ln.prog=Math.min(1,ln.prog+.6*dt);
      if(d>lineGear.handlingReach){ln.state='stowed';toast(ln.name+' line lost',1400);}
      else if(ln.prog>=1){ln.state='fast';ln.L0=d+2;toast(ln.name+' line on · hold Heave in',1700);}
    }else if(ln.state==='fast'){
      const dx=ln.bol.x-fx,dy=ln.bol.y-fy,d=Math.hypot(dx,dy)||1;
      if(d>lineGear.length){if(sel===ln.i){releaseMooringInputs('haul');sel=-1;}ln.state='stowed';toast(ln.name+' line let go',1400);continue;}
      if(haul&&(sel<0||sel===ln.i||lines[sel].state!=='fast')){
        if(haul<0)ln.L0=clamp(ln.L0+.9*dt,2.5,lineGear.length);
        else{const t=ln.tl||0;
          if(t<50e3*LK){let rate=.5;if(allH&&fastL.length>1){const tgt=Math.max(avgT,8e3*LK),share=t<tgt*.85?1.2:t>tgt*1.15?-.16:.4;rate=.5*clamp(Math.pow(d/Math.max(avgD,.1),1.6),.25,2.4)*share;}ln.L0=clamp(ln.L0-rate*dt,2.5,lineGear.length);}}
      }
      let ext=d-ln.L0;
      if(ext>0){
        const maxStretch=1.5*lineGear.stretch;
        if(ext>maxStretch){ln.L0=d-maxStretch;ext=maxStretch;}
        const open=-((vx-r*(fy-S.y))*dx+(vy+r*(fx-S.x))*dy)/d;
        const tn=Math.max(0,45e3*ext/lineGear.stretch+25e3*open)*LK;ln.ten=tn;
        const Fx=tn*dx/d,Fy=tn*dy/d;X+=Fx*cs+Fy*sn;Y+=-Fx*sn+Fy*cs;
        N+=(fx-S.x)*Fy-(fy-S.y)*Fx;
      }
      // held near its limit a line goes red, then parts with a bang
      const forcing=Math.abs(S.rpm[0])+Math.abs(S.rpm[1])>.3||Math.abs(S.thrAct)>.6||Math.abs(S.sternThrAct)>.6||groundSpeed>.7;
      ln.strain=ln.ten>60e3*LK&&forcing?(ln.strain||0)+dt:Math.max(0,(ln.strain||0)-dt*1.5);
      if(ln.strain>2.2){
        ln.state='stowed';ln.strain=0;if(sel===ln.i){releaseMooringInputs('haul');sel=-1;}
        if(!ln.side)lineSide(ln);
        S.snap={ax:fx,ay:fy,bx:ln.bol.x,by:ln.bol.y,top:ln.bol.top||1.6,a:ln.a,side:ln.side,aft:Boolean(ln.aft),t:0};
        S.shake=1;S.kick=1.6;S.damage=Math.min(100,S.damage+4);toast(ln.name.toUpperCase()+' LINE PARTED',2400);
        for(let i=0;i<28;i++){const q=Math.random();spawn(1,fx+dx*q+rnd(-1,1),fy+dy*q+rnd(-1,1),rnd(-3,3),rnd(-3,3),rnd(.6,1.2),rnd(1.2,2.8),.7);}
        wakeDrop(fx+dx*.5,fy+dy*.5,1.4);
      }
    }
  }
  const weighed=[],{capacity,scope,depth,payout,idlePayout,runningPayout,heave}=anchorGear;
  for(const A of S.anchors){
    const wasDrag=A.drag;A.drag=false;A.load=0;
    const manual=anchorHold&&anchorHold.targets.includes(A)?anchorHold.direction:0;
    if(manual){A.held=true;A.weighing=false;if(manual>0)A.paying=false;if(S.t>=anchorHold.after)A.L0=clamp(A.L0+(manual>0?-heave:payout)*dt,2,capacity);}
    else if(A.weighing){A.held=true;A.paying=false;A.L0=Math.max(2,A.L0-heave*dt);}
    const ha=hawseFor(A.side),fx=S.x+ha[0]*cs-ha[1]*sn,fy=S.y+ha[0]*sn+ha[1]*cs;let dx=A.x-fx,dy=A.y-fy,d=Math.hypot(dx,dy)||1;
    const retrieving=A.tapHeave||(manual?manual>0:A.weighing);A.tapHeave=false;
    if(retrieving&&A.L0<=2.05&&d<=2.5){weighed.push(A);continue;}
    if(retrieving&&A.L0<3&&d<3)A.set=false;
    if(A.paying&&!(manual>0)&&!A.weighing){ /* a hand on the brake: the anchor runs to the bottom, then the chain is eased out slowly,
                                             a little faster if she falls back on it, and the brake goes on at a good scope */
      A.held=true;const need=Math.hypot(d,depth)+1;
      /* the hand keeps a few metres of slack out and lets it run with her as she falls back or backs in, until you press Lock */
      if(!manual){const base=A.L0>=need+3?0:dt*idlePayout;A.L0=Math.min(capacity,A.L0+(A.L0<depth?dt*payout:Math.max(base,Math.min(Math.max(0,need-A.L0),dt*runningPayout))));}
      if(A.med&&S.inPos&&groundSpeed<.35&&!S.medLockSaid){S.medLockSaid=true;toast('In the berth · tap Lock to hold her off the quay, then stern lines',3000);}
      if(!stops?.[S.stage]?.anchor&&A.L0>=depth&&!A.bottomSaid&&groundSpeed<.3&&A.L0<scope){A.bottomSaid=true;toast('Anchor on the bottom · back away, the chain runs out with her',2400);}
      if(A.L0>=capacity){A.paying=false;toast('All the chain is out · locked',1600);}}
    if(!retrieving&&A.L0>=depth)A.landed=true;
    const inAnchorage=!!(stops&&stops[S.stage].anchor&&Math.hypot(A.x-slip.x,A.y-slip.y)<=slip.len/2);
    const readyToSet=!retrieving&&A.held&&!A.paying&&A.L0>=scope;
    if(A.paying&&!A.med&&A.L0>=scope&&!A.scopeSaid){A.scopeSaid=true;toast('Enough chain out · tap Lock to hold it',2200);}
    A.settle=inAnchorage&&readyToSet&&settledForMooring(groundSpeed,r)?(A.settle||0)+dt:0;
    if(!A.set&&readyToSet&&(inAnchorage?A.settle>=.75:d>=Math.min(A.L0-1.2,scope*.8))){A.set=true;toast('Anchor holding · '+Math.floor(A.L0)+' m out',1800);}
    if(!retrieving&&A.held&&!A.paying&&!A.set&&A.L0<scope&&S.t-(A.warnT||-9)>8){A.warnT=S.t;toast('Short on chain · tap Pay out for more',2200);}
    if(!A.held){A.run=(A.run||0)+dt;if(A.run>.9&&A.run<4.4)A.L0+=4*(1-(A.run-.9)/3.5)*SL*dt;A.L0=Math.min(capacity,Math.max(A.L0,d+1));} /* free chain rumbles out to the sea bed */
    else{let ext=d-A.L0;if(ext<=0&&!A.paying&&!retrieving){A.dragV=(A.dragV||0)*Math.exp(-dt/1.2);A.drag=wasDrag&&A.dragV>.06;}if(ext>0){
      const cap=A.set?3:.5;let mv=Math.max(0,ext-cap);if(mv>0){A.x-=dx/d*mv;A.y-=dy/d*mv;ext=cap;} // overloaded or not yet set: she drags
      const open=-((vx-r*(fy-S.y))*dx+(vy+r*(fx-S.x))*dy)/d;let tn=Math.max(0,30e3*ext+25e3*open)*LK;
      /* holding power: a set anchor on a good scope holds hard; on a short scope the shank lifts and it ploughs out */
      const hold=(A.set?120e3:30e3)*Math.pow(clamp(A.L0/scope,.3,1),2)*LK;
      if(tn>hold){const slip=Math.min(.6,(tn-hold)/(30e3*LK))*dt*2.5;A.x-=dx/d*slip;A.y-=dy/d*slip;mv+=slip;tn=hold+(tn-hold)*.35;}
      A.dragV=(A.dragV||0)+(mv/Math.max(dt,1e-4)-(A.dragV||0))*(1-Math.exp(-dt/1.2)); /* how fast the anchor is ploughing across the bottom */
      if(A.set&&mv>.005)A.dragV=Math.max(A.dragV,.2); /* a set anchor torn out is dragging at once */
      A.load=clamp(tn/(60e3*LK),0,1.5); /* 1 = chain bar tight */
      if(!A.paying&&!retrieving)A.drag=A.dragV>(wasDrag?.06:.12);
      const Fx=tn*dx/d,Fy=tn*dy/d,bx=Fx*cs+Fy*sn,by=-Fx*sn+Fy*cs;X+=bx;Y+=by;N+=ha[0]*by-ha[1]*bx;}}
    const al=(A.x-S.x)*cs+(A.y-S.y)*sn,la=-(A.x-S.x)*sn+(A.y-S.y)*cs;
    if(al<ha[0]-3&&al>-LEN/2&&Math.abs(la)<BEAM*.55){
      // Check the load after applying tension. Slow manoeuvres on the chain are safe.
      const severity=clamp((groundSpeed-1.5)/3,0,1.5);
      if(severity>0){
        const cap=groundSpeed>4&&A.load>.5?100:55;
        if(S.damage<cap)S.damage=Math.min(cap,S.damage+dt*severity**2*(.6+2.4*clamp(A.load,0,1)));
      }
      if(S.t-(A.scrT||-9)>6&&groundSpeed>.4){A.scrT=S.t;toast(severity>0?'Chain under the hull · ease off or it will mark her':'Chain leading under the hull',1800);}
    }
  }
  if(weighed.length){
    S.anchors=S.anchors.filter(a=>!weighed.includes(a));
    if(![...inputSources.values()].some(c=>c.kind==='anchor'&&c.targets.some(a=>S.anchors.includes(a))))releaseMooringInputs('anchor');else applyHeldInputs();
    for(const a of weighed)S.weigh[a.side]=1;toast(weighed.length>1?'Anchors up and stowed':'Anchor up and stowed',1400);
  }
  const acceleration=bodyAcceleration(physics,S,{X,Y,N});
  S.u+=acceleration.u*dt;S.v+=acceleration.v*dt;S.r+=acceleration.r*dt;
  const groundVx=S.u*cs-S.v*sn+tx,groundVy=S.u*sn+S.v*cs+ty;
  const previousX=S.x,previousY=S.y;
  S.x+=groundVx*dt;S.y+=groundVy*dt;S.psi+=S.r*dt;
  if(S.y>=760&&Math.hypot(tx,ty)>.15&&!S.tideSaid){S.tideSaid=true;toast((tideV>0?'Tide setting out':'Tide flooding in')+' through the pass · '+(Math.abs(tideV)*KN).toFixed(1)+' kn',2600);}
  reefRunCheck(previousX,previousY);
  collide();
  canalRunCheck(previousX,previousY);
  checkPier66Bridge(previousX,previousY);
  updateNavigation(dt);

  // Running foam follows hull speed, while the screw and tunnel wash follow thrust.
  const PS=Math.max(.5,Math.pow(SL,.8)),emit=(k,a,b,du,dv,size,life,g,w)=>spawn(k,S.x+a*SL*cs-b*SB*sn,S.y+a*SL*sn+b*SB*cs,waterVx*.3+du*cs-dv*sn+rnd(-.3,.3),waterVy*.3+du*sn+dv*cs+rnd(-.3,.3),size*PS,life,g,w);
  const bow=waterHull.bow/SL,stern=waterHull.stern/SL;
  const emitHull=(k,a,side,gap,du,dv,size,life,g)=>{
    a=clamp(a,stern+.14,bow-.14);
    return emit(k,a,side*(wetBeam(a*SL)/SB+gap),du,dv,size,life,g);
  };
  const cnt=q=>{const n=Math.floor(q);return n+(Math.random()<q-n?1:0);},jets=[propellerJet(0),propellerJet(1)];
  updateThrustWash(jets,dt,tx,ty);
  const sp=Math.hypot(u,v);
  const washTarget=runningWashStrength(sp,waterHull.bow-waterHull.stern),wash=S.washK||0;
  S.washK=wash+(washTarget-wash)*(1-Math.exp(-dt/(washTarget>wash?5:2.5)));
  if(sp>.3){
    for(let sd2=-1;sd2<=1;sd2+=2){
      for(let j=cnt(sp*5*(.16+.84*S.washK)*Math.sqrt(SL)*dt);j--;)emitHull(1,bow-rnd(.35,3.1),sd2,.14,-u*.15,sd2*(.2+sp*.12)*rnd(.7,1.15),.27+sp*.036,rnd(1.2,2.2),.18);
      for(let j=cnt(sp*1.5*dt);j--;)emitHull(1,rnd(stern+1,16),sd2,.16,-u*.1,sd2*rnd(.05,.25),.28,rnd(.6,1.2),.12);
      if(EX.quarter&&u>1.5)for(let j=cnt((u-1.5)*2.2*dt);j--;){
        emitHull(1,stern+rnd(1,8),sd2,rnd(.20,.66),-u*.13,sd2*rnd(.12,.43),rnd(.30,.56),rnd(1.2,2.3),.17);
      }
    }
    if(u>0){
      const wake=ssm(.8,4,u)*(.35+.65*S.washK);
      for(let j=cnt((2+2*u)*wake*dt);j--;){
        const y=rnd(-1.05,1.05);
        emit(0,stern-rnd(.1,1.3),y,-u*rnd(.16,.28),y*rnd(.12,.34),rnd(.55,.95),rnd(2.7,4.4),.22);
      }
    }else for(let j=cnt(-u*(5+6*S.washK)*dt);j--;)emit(0,bow+.1,rnd(-2.8,2.8),-u*.25,0,1.4,rnd(3.5,6.5),.33);
  }
  /* under way: white water pushed off the sides and bow shoulders and a churn behind the transom, all growing with speed.
     The long wake and the Kelvin lines are ribbons laid along her track (updateTrail). */
  if(sp>1.1&&S.washK>.01){const k=S.washK*Math.sqrt(SL);
    for(let sd2=-1;sd2<=1;sd2+=2){
      for(let j=cnt(k*19*dt);j--;){
        const a=rnd(stern+3,bow-4),af=clamp((bow-4-a)/(bow-stern-7),0,1);
        const flicker=.82+.18*Math.sin((trOdo+a)*.49+sd2*2.2);
        emitHull(1,a,sd2,rnd(.13,.56),-u*rnd(.12,.23),sd2*(.07+(.18+sp*.11)*af*af)*rnd(.65,1.25),
          (rnd(.25,.48)+.23*af)*flicker,rnd(1.75,3.5),.11+.14*af);
      }
      for(let j=cnt(k*12*dt);j--;)emitHull(1,bow-rnd(1,5),sd2,rnd(.15,.45),-u*.1,sd2*(.2+sp*.1)*rnd(.7,1.2),rnd(.45,.7),rnd(2,3.5),.2);}
    if(u>1.1)for(let j=cnt(k*13*dt);j--;){
      const mid=Math.random()<.48,sd3=Math.random()<.5?-1:1,x=stern+(mid?rnd(-6.7,-3.7):rnd(-2.5,.9));
      const y=mid?rnd(-1.35,1.35):sd3*(wetBeam((stern+.55)*SL)/SB+rnd(-.38,.42)+.16*Math.max(0,stern-x));
      emit(1,x,y,-u*rnd(.16,.30),mid?y*rnd(.17,.32):sd3*rnd(.20,.63),rnd(.27,.55),rnd(2.2,4.2),mid?.12:.19);
    }}
  if(Math.abs(v)>.2){const sd2=sgn(v);
    for(let j=cnt(Math.abs(v)*6*dt);j--;)emitHull(1,rnd(stern+1,bow-3),sd2,.15,0,sd2*rnd(.1,.4),.38,rnd(.6,1.2),.18);
  }
  // Foam from swell crests slapping the weather side.
  const slap=env.sh*Math.pow(Math.max(0,Math.sin(ph)),3)*Math.abs(sv);S.slapK=slap;S.slapSv=sv;
  for(let j=cnt(slap*70*dt);j--;){const side=-sgn(sv),a=rnd(stern+1,bow-2);
    if(Math.random()<.12)emitHull(1,a,side,.18,0,side*.25,.32,rnd(.5,1),.12);
    if(Math.random()<.1)emitHull(0,a,side,.13,0,side*rnd(.05,.15),.8,rnd(1.2,2),.15);}

  // Explore still has working lines and a marked berth. Scoring belongs to the challenges.
  if(explore){checkForWreck();return;}
  // berth check
  const ch=Math.cos(slip.h),sh=Math.sin(slip.h);let ok=true;
  for(const p of poly(S.x,S.y,S.psi,LEN,BEAM)){const dx=p[0]-slip.x,dy=p[1]-slip.y;if(Math.abs(dx*ch+dy*sh)>slip.len/2||Math.abs(-dx*sh+dy*ch)>slip.wid/2){ok=false;break;}}
  let he=Math.abs(Math.atan2(Math.sin(S.psi-slip.h),Math.cos(S.psi-slip.h)));if(slip.either)he=Math.min(he,Math.PI-he);
  const settledSpeed=Math.hypot(S.u*cs-S.v*sn+tx,S.u*sn+S.v*cs+ty);
  const lined=ok&&he<7*D2R&&!canalGatePending()&&(!LV.pier66||S.pierBridgeCleared),still=settledForMooring(settledSpeed,S.r);
  const nFast=lines.filter(l=>l.state==='fast').length;
  const anchStop=stops&&stops[S.stage].anchor;
  if(anchStop){
    S.inPos=anchorageStatus().landed;
    if(S.inPos&&!S.done&&S.damage<100){S.done=true;S.cineT=0;startNight();}
    checkForWreck();return;
  }
  S.inPos=lined;
  {const mz=medZone();if(mz&&!S.done&&state==='play'){const inZ=Math.hypot(S.x+Math.cos(S.psi)*LEN*.4-mz.x,S.y+Math.sin(S.psi)*LEN*.4-mz.y)<mz.r;
    if(inZ&&!S.anchors.length&&!S.anchorCmd&&!S.medZoneSaid){S.medZoneSaid=true;toast('In the drop zone · pick Both and Drop, then back in',3000);}
    if(S.anchors.length&&!S.medBackSaid&&S.anchors.every(a=>!a.paying||a.L0>8)){S.medBackSaid=true;toast('Anchors away · back her in, the chain runs out with you',2800);}
    if(lined&&nFast>=2&&!S.anchors.length&&!S.medNoneSaid){S.medNoneSaid=true;toast('Lines ashore but no anchor out · the bow is free to swing',2800);}}}
  if(S.secureReady&&!reefRun){const okNow=nFast>=2&&settledSpeed<.8&&(lined||Math.hypot(S.x-slip.x,S.y-slip.y)<Math.max(4,LEN*.12));
    S.secureLost=okNow?0:(S.secureLost||0)+dt;if(nFast<2||S.secureLost>2.5){S.secureReady=false;S.secureLost=0;}} /* a surge on the lines is fine; only properly out, or a line gone, ends it */
  if(lined&&still&&nFast>=2&&!S.done){S.hold=Math.min(3.5,S.hold+dt);if(S.hold>=3){if(!stops){if(!S.secureReady&&S.mode!=='depart'){S.secureReady=true;S.secureT=S.t;if(!S.secureSaid){S.secureSaid=true;toast('Made fast · trim the lines and anchors, then tap All secure',3400);}}}else if(S.svc==null){S.svc=0;toast(stops[S.stage].doing,2600);}}}
  else{if(lined&&S.t-toastT>6){toast(still?'In the box · get two lines ashore':'In the box · take the way off',1800);toastT=S.t;}S.hold=Math.max(0,S.hold-dt*2);}
  if(S.svc!=null){
    if(lined&&still&&nFast>=2){
      S.svc+=dt;if(S.stage===1){S.listV=(S.listV||0)*Math.max(0,1-dt*.6);const repaired=Math.min(S.damage,dt*100/stops[1].dur);S.damage-=repaired;S.dmgBank+=repaired;S.fire=null;S.wreck=false;} // retain repaired damage in the score across interrupted visits
      if(S.svc>=stops[S.stage].dur){
        const was=stops[S.stage];
        setStop(S.stage+1);toast(was.done,2600);
      }
    }else{S.svc=null;toast('Make fast to resume service',2000);}
  }
  if(S.mode==='depart'&&!S.passing){
    const [exitX,exitY]=departureGoal(),free=!lines.some(l=>l.state!=='stowed')&&!S.anchors.length;
    const distance=Math.hypot(exitX-S.x,exitY-S.y);
    const reached=LV.pier66?S.pierBridgeCleared&&distance<38:layout?.departure?S.marinaCourseDone:
      distance<DEPARTURE_EXIT_RADIUS||Math.hypot(slip.x-S.x,slip.y-S.y)>DEPARTURE_BERTH_RANGE;
    if(reached){
      if(free){if(S.voyage)passage();else{S.mode='free';if(LV.pier66)S.done=true;finish('dep');}}
      else if(S.t-toastT>5){toast('Still attached · let go the lines'+(S.anchors.length?' and weigh anchor':''),2000);toastT=S.t;}
    }
  }
  checkForWreck();
}

function checkForWreck(){
  if(S.damage>=100&&!S.wreck){cutMainEngines();S.wreck=true;if(!S.fire)S.fire={a:0,b:0};finish(false);}
}

/* the reef run course: rings to drive through, A to B, from the mouth out through the pass to the open sea */
const RUN_START=[RUN_A[0],RUN_A[1],52],runFin=()=>[0,SOUTH_REEF_FINISH_Y,65];
function reefRunCheck(previousX,previousY){
  if(!reefRun||state!=='play'||S.done||S.wreck)return;
  const gate=REEF_GATE_STATIONS[S.reefGate];
  if(gate!==undefined&&previousY<gate&&S.y>=gate){
    const cross=previousX+(S.x-previousX)*(gate-previousY)/(S.y-previousY);
    if(Math.abs(cross)<=REEF_GATE_HALF-BEAM/2)S.reefGate++;
    else toast('Missed the marked pass · turn back to the channel marks',2600);
  }
  if(S.reefGate!==REEF_GATE_STATIONS.length)return;
  const q=runFin();
  if(!S.runDone&&Math.hypot(S.x-q[0],S.y-q[1])<q[2]){S.runDone=true;S.secureReady=true;S.secureT=S.t;toast('Well done · clear of the reef. Sign it off: Safe passage',3200);}
}
const canalGatePending=()=>canalRun&&S.canalGate<canalRoute.gates.length;
const activeCanalGate=()=>canalRoute.gates[S.canalGate];
function canalRunCheck(previousX,previousY){
  if(!canalGatePending()||state!=='play'||S.done||S.wreck)return;
  const [x,y,halfWidth,heading]=activeCanalGate(),fx=Math.cos(heading),fy=Math.sin(heading);
  const before=(previousX-x)*fx+(previousY-y)*fy,after=(S.x-x)*fx+(S.y-y)*fy;
  if(before>=0||after<0)return;
  const fraction=before/(before-after);
  const across=fy*(previousX+(S.x-previousX)*fraction-x)-fx*(previousY+(S.y-previousY)*fraction-y);
  if(Math.abs(across)>halfWidth){
    toast('Gate missed · back up and pass between the marks',2500);
    return;
  }
  S.canalGate++;
  if(!canalGatePending()){
    toast(westCutRun?'Town quay ahead · come alongside and make fast':'In the marina · turn in the basin, then back into your slip',3500);
  }
}
const departureGoal=()=>LV.pier66?PIER_66.departureFinish:layout.start.slice(0,2);
function checkPier66Bridge(previousX,previousY){
  if(!pierBridgeRequired()||S.pierBridgeCleared||S.done||S.wreck||S.mode==='free')return;
  const {x,y,angle,clearWidth}=PIER_66.bridge,cs=Math.cos(angle),sn=Math.sin(angle);
  const direction=S.mode==='depart'?1:-1;
  if(bridgeAcross(previousX,previousY)*direction>=0||bridgeAcross(S.x,S.y)*direction<0)return;
  // Only a crossing through the measured bridge opening advances the task.
  // Verify that the yacht's outline fits between the fenders at the crossing.
  if(ownPoly().some(([px,py])=>Math.abs((px-x)*cs+(py-y)*sn)>clearWidth*.5))return;
  S.pierBridgeCleared=true;
  toast('Hold the centreline until the stern clears the bridge',2800);
}

/* ---------- results ---------- */
const fmt=t=>Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0');
// where the arrow points: the berth, or the way out when leaving
const target=()=>navCache.path[navCache.index]||navCache.waitAt||navCache.finalTarget||[slip.x,slip.y];
const nextName=()=>LEVELS[(lvI+1)%3].name;
let banner='';
function allSecure(){if(state!=='play'||!S.secureReady||S.done)return;S.done=true;S.secureReady=false;finish(canalRun?'canal':reefRun?'reef':true);}
function medAnchors(){const cs=Math.cos(S.psi),sn=Math.sin(S.psi);
  return S.anchors.filter(a=>a.held&&!a.paying&&!a.weighing&&!a.drag&&(a.x-S.x)*cs+(a.y-S.y)*sn>LEN*.45).length;}
function routeDistance(start,finish){
  const course=planWaterRoute(start,finish,navigationJunctions,navigationPolygons,BEAM/2+.6);
  let from=start,distance=0;
  for(const point of course.length?course:[finish]){
    distance+=Math.hypot(point[0]-from[0],point[1]-from[1]);from=point;
  }
  return distance;
}
const DEPARTURE_EXIT_RADIUS=70,DEPARTURE_BERTH_RANGE=300;
function scoredLegTime(departure){
  if(LV.pier66)return LV.par;
  if(stops&&!departure){
    const [fuel,yard,owner]=stops;
    const start=coursePoint(marinaArrival,0),end=coursePoint(marinaDeparture,marinaDeparture.length);
    const berth=[owner.slip.x,owner.slip.y];
    const marinaIn=measureCourse([coursePoint(marinaArrival,marinaArrival.length),...owner.approach,berth]).length;
    const marinaOut=measureCourse([berth,...owner.departure,coursePoint(marinaDeparture,0)]).length;
    const connections=[[0,700],[fuel.slip.x,fuel.slip.y],[yard.slip.x,yard.slip.y],start];
    const transit=connections.slice(1).reduce((sum,to,i)=>sum+routeDistance(connections[i],to),0)+
      marinaArrival.length+marinaIn+marinaOut+marinaDeparture.length+routeDistance(end,ANCHORAGE_SHORTCUT[0])+anchorageCourse.length;
    return LV.par+transit*KN/6;
  }
  if(!layout)return LV.par;
  const berth=[slip.x,slip.y],approach=layout.start.slice(0,2);
  const transit=routeDistance(approach,berth);
  return departure?120+Math.max(0,Math.min(transit-DEPARTURE_EXIT_RADIUS,DEPARTURE_BERTH_RANGE))*KN/6:
    LV.par+transit*KN/6;
}
function finish(won){
  banner=won==='dep'||won==='mission'||won==='reef'||won==='canal'?won:won?'won':'lost';

  const t=((banner==='won'||banner==='canal')&&S.secureT!=null?S.secureT:S.t)-S.legT0,hits=S.hits-S.legHits0;
  const medN=medZone()&&banner==='won'?medAnchors():-1,medAdj=medN<0?0:medN>=2?8:medN===1?0:-12;
  const overdue=Math.max(0,t-scoredLegTime(banner==='dep'));
  const score=banner==='lost'?0:banner==='mission'?Math.max(0,Math.round(100-(S.dmgBank+S.damage)*.8-hits*5-overdue*.05)):Math.min(100,Math.max(0,Math.round(100-S.damage*1.5-hits*6-overdue*.15+medAdj)));
  let best=0;if(banner==='won')try{const b=JSON.parse(localStorage.getItem('sternto-best')||'{}');best=b[lvI]||0;if(score>best){b[lvI]=score;localStorage.setItem('sternto-best',JSON.stringify(b));}}catch(e){}
  $('rEyebrow').textContent=banner==='mission'?'Mission complete · fuel, yard, owner, anchorage':(banner==='dep'?'Departure · ':banner==='won'?'Lines ashore · ':'Out of service · ')+LV.name;
  $('rTitle').textContent=banner==='mission'?(score>=85?'Owner delighted':score>=60?'Owner aboard':'Owner has notes'):banner==='lost'?'Call the yard':banner==='dep'?(score>=85?'Clear away':'Away, more or less'):score>=90?'Made fast':score>=70?'Alongside':'Paint owed';
  $('rText').textContent=banner==='mission'?'Four stops in one run. '+(score>=85?'Not a mark on her.':score>=60?'A few scuffs along the way.':'The yard bill and the clock both ran up.'):banner==='lost'?'The hull has taken too much and she is alight. Nobody is stopping you, though. Restart when you have had enough.'
    :banner==='dep'?(score>=85?'Lines in, clear of the berth and out into open water without a mark.':'She is out, though the neighbours may want a word.')
    :medN>=2&&score>=85?'Two anchors out ahead and lines ashore: a textbook Med moor.'
    :medN===0?'On the berth, but with no anchor out the bow is free to swing.'+(best>score?' Your best here is '+best+'.':'')
    :score>=90?'Clean landing.'
    :score>=70?'On the berth. Come in a little slower next time.'
    :'On the berth, minus some paint.'+(best>score?' Your best here is '+best+'.':'');
  if(banner==='reef'){const sc=Math.max(0,Math.min(100,Math.round(100-S.damage*1.5-hits*6-Math.max(0,t-150)*.12)));
    let bst=0;try{const b=JSON.parse(localStorage.getItem('sternto-best')||'{}');bst=b.reef||0;if(sc>bst){b.reef=sc;localStorage.setItem('sternto-best',JSON.stringify(b));}}catch(e){}
    $('rEyebrow').textContent='Reef run · '+(tideV>0?'tide setting out':'tide flooding in');$('rTitle').textContent=sc>=90?'Clean through the pass':sc>=70?'Out to sea':'Out, with scars';
    $('rText').textContent=(sc>=90?'Through the reef and out into the swell without a mark.':sc>=70?'Clear of the reef and out to sea.':'She made it out, but the reef left its marks.')+(bst>sc?' Your best is '+bst+'.':'');
    $('rTime').textContent=fmt(t);$('rHits').textContent=hits;$('rScore').textContent=sc;$('rKeep').textContent='Keep playing';$('rNext').hidden=true;$('result').hidden=false;syncPlayerPresence();return;}
  if(banner==='canal'){
    const par=(canalRoute.distance+canalRoute.basinDistance)*KN/4.8+(westCutRun?90:125);
    const canalScore=clamp(Math.round(100-S.damage*1.5-hits*6-Math.max(0,t-par)*.12),0,100);
    $('rEyebrow').textContent=canalRoute.name;
    $('rTitle').textContent=westCutRun?'Made fast at Town Landing':'Made fast in the basin';
    $('rText').textContent='All '+canalRoute.gates.length+(westCutRun?' gates cleared and secured alongside.':' gates cleared and secured stern-to.');
    $('rTime').textContent=fmt(t);$('rHits').textContent=hits;$('rScore').textContent=canalScore;
    $('rKeep').textContent='Keep playing';$('rNext').hidden=true;$('result').hidden=false;syncPlayerPresence();return;
  }
  if(canalRun)$('rEyebrow').textContent='Out of service · '+canalRoute.name;
  $('rTime').textContent=fmt(t);$('rHits').textContent=hits;$('rScore').textContent=score;
  $('rKeep').textContent=banner==='won'?'Practice leaving':banner==='dep'?'Dock again':'Keep playing';
  $('rNext').hidden=lvI>=3||banner==='lost'||banner==='mission';$('rNext').textContent='Next: '+nextName();
  $('result').hidden=false;syncPlayerPresence();
}
// leaving: let everything go and take her out to the arrow; on a voyage that leads straight to the next harbour
function startDepart(voyage){
  if(LV.pier66){S.pierBridgeCleared=false;S.bridgeAligned=false;S.pierCastOff=false;S.done=false;tideV=rollPier66Current();}
  S.mode='depart';S.basinExit=0;S.marinaCourseDone=false;S.voyage=voyage;S.legT0=S.t;S.legHits0=S.hits;$('result').hidden=true;syncPlayerPresence();
  toast(voyage?'Let go, take her out and follow the arrow to '+nextName():'Let go the lines and take her out to the arrow',3600);
}
function passage(){
  if(S.passing)return;S.passing=true;S.passageRemaining=.7;$('fade').classList.add('on');
}
function advancePassage(dt){
  if(!S.passing)return false;
  S.passageRemaining=Math.max(0,S.passageRemaining-dt);if(S.passageRemaining>1e-9)return false;
  releaseControls();
  const keep={x:S.x,y:S.y,psi:S.psi,u:S.u,v:S.v,r:S.r,damage:S.damage,hits:S.hits,t:S.t,fend:S.fend,fendN:S.fendN,fPop:S.fPop,fStress:S.fStress,fire:S.fire,wreck:S.wreck,lever:S.lever,rpm:S.rpm,gear:S.gear,
    enginesRunning:S.enginesRunning,stabilisersOut:S.stabilisersOut,stabiliserTravel:S.stabiliserTravel};
  pick((lvI+1)%3,false,true);Object.assign(S,keep);S.legT0=S.t;S.legHits0=S.hits;
  cam.x=S.x;cam.y=S.y;resetNavigation();resetVisuals();resetTrail();
  toast(LV.name+' ahead · '+LV.sub,3800);return true;
}
/* toasts: small, under the top bar, held longer; an important one is never cut off by the next */
function toast(msg,ms){const t=$('toast'),on=!t.classList.contains('off');toast.q=toast.q||[];
  if(ms>=1e8){toast.q=[];toastShow(msg,ms);return;}
  if(on&&t.textContent===msg){clearTimeout(toast.h);toast.h=setTimeout(toastNext,toast.hold);return;}
  toast.q=toast.q.filter(e=>e[1]>=2400&&e[0]!==msg);
  if(!on||!toast.imp){if(!toast.q.length){toastShow(msg,ms);return;}toast.q.push([msg,ms]);toastNext();return;}
  toast.q.push([msg,ms]);if(toast.q.length>3)toast.q.shift();
  const left=Math.max(2600,Math.min(toast.hold,3600))-(performance.now()-toast.at);clearTimeout(toast.h);toast.h=setTimeout(toastNext,Math.max(0,left));}
function toastShow(msg,ms){const t=$('toast');t.textContent=msg;t.classList.remove('off');
  toast.at=performance.now();toast.imp=ms>=2400&&ms<1e8;toast.hold=ms<1e8?Math.round(ms*1.6+600):ms;clearTimeout(toast.h);
  toast.h=setTimeout(toastNext,toast.q&&toast.q.length&&toast.imp?3200:toast.q&&toast.q.length?1800:toast.hold);}
function toastNext(){const q=toast.q&&toast.q.shift();if(q)toastShow(q[0],q[1]);else $('toast').classList.add('off');}

/* ---------- 3D scene (three.js) ---------- */

let AW=0,AH=0,qual=1,rotv=0,yawE=0,pitch=.27,pitchE=.27,zoomMul=1,chase=false,topDown=false,camD=220;
const cam={x:0,y:0};
let yachtCamera=null,overviewBounds=null,camLookY=4,snapYachtCamera=false;
// Hex and CSS colours are converted to linear working space by modern Three.js.
const col=h=>new T3.Color(h);
const renderer=new T3.WebGLRenderer({canvas:glc,antialias:true});
// Preserve the run when a device temporarily loses its graphics context.
glc.addEventListener('webglcontextlost',e=>{
  e.preventDefault();contextUnavailable=true;cancelAnimationFrame(rafId);rafId=0;
  clearYachtJoin();
  setPaused(true,false);resetFrameClock();lifecycle.onContextLost?.();
});
glc.addEventListener('webglcontextrestored',()=>{
  try{resetVisuals();contextUnavailable=false;resetFrameClock();projectionDirty=true;
    lifecycle.onContextRestored?.();refreshModalState();invalidateFrame();
    if(lifecycle.claimSharedYacht&&state==='play')withYachtSlot(()=>{});
  }catch(error){lifecycle.onError?.(error);}
});
renderer.toneMapping=T3.ACESFilmicToneMapping;renderer.toneMappingExposure=1.1;renderer.outputColorSpace=T3.SRGBColorSpace;
const overviewFov=38,exploreFov=42;
const scene3=new T3.Scene(),camera=new T3.PerspectiveCamera(overviewFov,1,1,7000);
const wingAftCamera=new T3.PerspectiveCamera(overviewFov,1,.30,camera.far);
// Advance the shared scene graph once before rendering the camera views.
scene3.matrixWorldAutoUpdate=false;
const FOG=new T3.Color(.3,.345,.375),SUN=new T3.Vector3(-.68,.67,-.30).normalize(); // Keep the afternoon sun west-north-west and high enough to light the decks.
scene3.fog=new T3.FogExp2(FOG,.0007);
// r155 removed the old internal PI multiplier for these lights. Preserve the art direction.
const LIGHT_SCALE=Math.PI;
const DAYLIGHT={sun:new T3.Color(1,.965,.923),sky:new T3.Color(.78,.83,.87),
  water:new T3.Color(.04,.054,.066),key:.91,fill:.76};
const MOONLIGHT={sun:new T3.Color(.75,.82,1),sky:new T3.Color(.32,.40,.58),
  water:col(0x161d22),key:.30,fill:.16};
const hemiL=new T3.HemisphereLight(DAYLIGHT.sky,DAYLIGHT.water,DAYLIGHT.fill*LIGHT_SCALE);scene3.add(hemiL);
const sunL=new T3.DirectionalLight(DAYLIGHT.sun,DAYLIGHT.key*LIGHT_SCALE);
const yachtLighting=createYachtLighting({createCanvas:()=>document.createElement('canvas')});
const shadowCenter=new T3.Vector3(),shadowBounds=new T3.Box3(),shadowSize=new T3.Vector3();
let shadowRadius=30,shadowResolution=0;
sunL.shadow.bias=-.00018;
sunL.shadow.normalBias=.05;
scene3.add(sunL,sunL.target);

function updateYachtShadow(){
  const target=sunL.target.position.copy(shadowCenter).applyMatrix4(own.matrixWorld);
  const distance=shadowRadius*2;
  sunL.position.copy(target).addScaledVector(SUN,distance);
  const map=renderer.shadowMap,shadow=sunL.shadow;
  sunL.castShadow=shadowResolution>0;
  if(!sunL.castShadow){map.enabled=false;return;}
  map.enabled=true;map.autoUpdate=false;
  // The reflection and main view share the same yacht shadow for this frame.
  map.needsUpdate=true;
  const satin=ownModel?.userData.yachtFinish==='satin',night=U.uNight.value;
  // Use a small penumbra in metres so it feels similar across vessel sizes.
  shadow.radius=satin ? clamp(.32*shadowResolution/(2*shadowRadius),2.1,4.2) : 1.65;
  shadow.intensity=satin ? .62-.26*night : .72-.29*night;
  shadow.mapSize.setScalar(shadowResolution);
  const camera=shadow.camera;
  if(camera.right!==shadowRadius){
    camera.left=camera.bottom=-shadowRadius;
    camera.right=camera.top=shadowRadius;
    camera.near=shadowRadius*.8;camera.far=shadowRadius*3.2;
    camera.updateProjectionMatrix();
  }
}

/* waves: one definition drives the sea surface, the lighting and how the boats ride */
const waterCoarse=matchMedia('(pointer: coarse)').matches||innerWidth<600;
let waterTier=waterQuality(waterCoarse,false);
const WV=buildWaves(env);
const uW=WV.map(()=>new T3.Vector4()),uPh=WV.map(()=>0);
let waveWFrom,waveSFrom,waveKn,waveLength,waveHeight,waveOceanFrom,waveOceanLength,waveOceanHeight,waveOceanFarGain;
/* Each wave carries its own running phase, advanced by its own frequency as time passes. Working the phase out as
   frequency x total time made the swell race (or run backwards) whenever a building or easing sea changed its
   wavelength late in a long run, because every small change was multiplied by the whole elapsed time. */
let wavePhT=0;
function syncWavePhase(){
  const d=T-wavePhT;if(d===0)return;
  for(const w of WV)w.ph=d<0||!Number.isFinite(w.ph)?(w.om*T)%TAU:(w.ph+w.om*d)%TAU;
  wavePhT=T;
}
function setWaves(){
  syncWavePhase();
  if(waveWFrom===env.wFrom&&waveSFrom===env.sFrom&&waveKn===env.wk&&waveLength===env.lam&&waveHeight===env.sh&&
    waveOceanFrom===env.oFrom&&waveOceanLength===env.oLam&&waveOceanHeight===env.oAmp&&waveOceanFarGain===env.oFarGain)return;
  waveWFrom=env.wFrom;waveSFrom=env.sFrom;waveKn=env.wk;waveLength=env.lam;waveHeight=env.sh;
  waveOceanFrom=env.oFrom;waveOceanLength=env.oLam;waveOceanHeight=env.oAmp;waveOceanFarGain=env.oFarGain;
  const px=S?.x??0,pz=S?.y??0;
  const spatialPhase=w=>w.k*(w.ocean?oceanWrap(waterSettings,w.dx,w.dz,px,pz,_owr).s:w.dx*px+w.dz*pz);
  const old=WV.map(spatialPhase);
  buildWaves(env,WV);
  /* a changed wavelength or direction keeps the sea where it is around the yacht: no jump at the point you are watching */
  WV.forEach((w,i)=>{w.ph=Number.isFinite(w.ph)?(w.ph+spatialPhase(w)-old[i])%TAU:(w.om*T)%TAU;});
  WV.forEach((w,i)=>{uW[i].set(w.dx,w.dz,w.k,w.amp);uPh[i]=w.ph;});
  const wa=(env.wFrom+180)*D2R,wf=clamp(env.wk/22,0,1.4);
  U.uChop.value=WV.chop;U.uOceanChop.value=WV.oceanChop;U.uWind.value.set(Math.sin(wa),-Math.cos(wa));U.uDet.value=.5+wf*1.1;
}
// king wave: one long-crested ridge with a steep front face, travelling along KW.d
const KW={on:false,d:[1,0],pos:0,A:0,c:11};
const kingX=(x,z)=>x*KW.d[0]+z*KW.d[1]-KW.pos;
const kingH=(x,z)=>{if(!KW.on)return 0;const X=kingX(x,z),W=X>0?11:24;return KW.A*Math.exp(-X*X/(W*W));};
const kingS=(x,z)=>{if(!KW.on)return 0;const X=kingX(x,z),W=X>0?11:24;return KW.A*Math.exp(-X*X/(W*W))*(-2*X/(W*W));}; // slope along the travel direction
const waterSettings={shelterX:0,shelterZ:0,scale:1,king:KW,ocean:{x:0,z:0,r0:OCEAN_R0,r1:OCEAN_R1,
  north0:-NORTH_REEF_AHEAD_Y+50,north1:-NORTH_REEF_OFFSHORE_Y-20}},waterProbe={};
const oceanForceExposure={};
function waveSampleAt(x,z){
  if(T!==wavePhT)syncWavePhase();
  waterSettings.shelterX=shC.x;waterSettings.shelterZ=shC.y;waterSettings.scale=GEO;
  return sampleWater(WV,waterSettings,x,z,T,waterProbe,1e-3); /* a millimetre is far finer than anything on screen, and saves an iteration or two on every sample */
}
const waveH=(x,z)=>waveSampleAt(x,z).height;
const U={uStern:{value:new T3.Vector2()},uHullPl:{value:new T3.Vector4()},uOcean:{value:new T3.Vector4(0,0,OCEAN_R0,OCEAN_R1)},uNorthOcean:{value:new T3.Vector2(waterSettings.ocean.north0,waterSettings.ocean.north1)},uOceanInnerScale:{value:1},uOceanFarGain:{value:0},uReefCh:{value:REEF_CH.map(q=>new T3.Vector2(q[0],q[1]))},uReefP:{value:Array.from({length:8},(_,i)=>REEF_P[i]?new T3.Vector4(REEF_P[i][0],REEF_P[i][1],REEF_P[i][2],0):new T3.Vector4())},uReefWidth:{value:REEF_HW},tRefl:{value:null},uReflMat:{value:new T3.Matrix4()},uRefl:{value:0},uT:{value:0},uSun:{value:SUN},uFog:{value:FOG},uW:{value:uW},uPh:{value:uPh},uChop:{value:WV.chop},uOceanChop:{value:WV.oceanChop},uWind:{value:new T3.Vector2(1,0)},uDet:{value:1},uCtr:{value:new T3.Vector2()},uFogK:{value:.0007},uLow:{value:waterCoarse?1:0},uRippleCount:{value:waterTier.rippleOctaves},uWakeStride:{value:waterTier.wakeStride},uFoamDetail:{value:waterTier.foamDetail},uSlop:{value:0},uNight:{value:0},uUW:{value:0},uKing:{value:new T3.Vector4(1,0,-9999,0)},uWake:{value:[]},uWakeB:{value:new T3.Vector3(0,0,-1)},uIsle:{value:new T3.Vector3(0,0,0)},uCloud:{value:1},uQuarter:{value:1},uLand:{value:Array.from({length:24},()=>new T3.Vector4())},uLandSlope:{value:Array.from({length:24},()=>new T3.Vector2())},uLandN:{value:0},uSlip:{value:new T3.Vector3(0,0,1)},uShip:{value:new T3.Vector4(0,0,1,0)},uHull:{value:new T3.Vector4(25,4.7,0,0)},tFoam:{value:null},uFoamC:{value:new T3.Vector3(0,0,240)}};
U.uFoamActive={value:false};
let bathymetry;
U.tBathymetry={value:null};U.uBathymetryArea={value:new T3.Vector4()};
U.uWaterHull={value:new T3.Vector3()};U.uWaterHullWidths={value:new Float32Array(64)};
U.tThrustWash={value:null};U.uThrustWashArea={value:new T3.Vector4(0,0,0,0)};U.uThrustWashBounds={value:new T3.Vector4()};
// A short geometric wake uses the newest transom positions from the foam trail.
const STERN_TRACK_N=24,sternTrack=Array.from({length:STERN_TRACK_N},()=>new T3.Vector4());
const sternTrackBank=new Float32Array(STERN_TRACK_N);
U.uSternTrack={value:sternTrack};U.uSternTrackN={value:0};U.uSternTrackBox={value:new T3.Vector4()};
U.uSternTrackBank={value:sternTrackBank};
const WAKE_RIDGE_SPAN=340,WAKE_RIDGE_RES=512;
U.tWakeRidge={value:null};U.uWakeRidgeArea={value:new T3.Vector4()};U.uWakeRidgeBounds={value:new T3.Vector4()};
U.uWakeRidgeTexel={value:WAKE_RIDGE_SPAN/WAKE_RIDGE_RES};
// shelter: full sea outside, about a fifth of it by the berth
const shC={x:0,y:0};
const shelter=(x,z)=>{const t=clamp((Math.hypot(x-shC.x,z-shC.y)-45*GEO)/(165*GEO),0,1);return .22+.78*t*t*(3-2*t);};
for(let i=0;i<32;i++)U.uWake.value.push(new T3.Vector4(0,0,0,0));
let wkI=0,wkX=0,wkY=0,wkT=0;
/* a bounding circle round every live wake ring lets the sea shader skip the ring loop elsewhere */
function updateWakeBounds(){let x0=1e9,y0=1e9,x1=-1e9,y1=-1e9;
  for(const w of U.uWake.value){if(w.w<=0)continue;const age=T-w.z;if(age<0||age>48)continue;const r=1.15*age+6;x0=Math.min(x0,w.x-r);y0=Math.min(y0,w.y-r);x1=Math.max(x1,w.x+r);y1=Math.max(y1,w.y+r);}
  if(x0>x1)U.uWakeB.value.set(0,0,-1);else U.uWakeB.value.set((x0+x1)/2,(y0+y1)/2,Math.hypot(x1-x0,y1-y0)/2);}
const wakeDrop=(x,y,amp)=>{U.uWake.value[wkI].set(x,y,T,amp);wkI=(wkI+1)%32;};


const skyM=new T3.Mesh(new T3.SphereGeometry(5000,32,16),new T3.ShaderMaterial({uniforms:U,side:T3.BackSide,depthWrite:false,fog:false,
  vertexShader:SKY_VERT,
  fragmentShader:SKY_FRAG}));
skyM.frustumCulled=false;skyM.layers.set(1);scene3.add(skyM);
function seaTiles(segments){
  const span=3000,stride=segments+1,middle=segments/2;
  const radius=Math.ceil(middle*Math.cbrt(72/span)),start=middle-radius,end=middle+radius;
  const axes=Float32Array.from({length:stride},(_,i)=>span*(2*i/segments-1)**3);
  const reach=axes[end]-6,step=segments>=384?1:segments>=256?1.25:1.48;
  const inSegments=Math.ceil(2*reach/step),insideStride=inSegments+1,insideOffset=stride*stride;
  const inside=Float32Array.from({length:insideStride},(_,i)=>reach*(2*i/inSegments-1));
  const positions=new T3.BufferAttribute(new Float32Array((insideOffset+insideStride*insideStride)*3),3);
  const tiles=[],size=64;
  const tile=(indices,bounds)=>{
    if(!indices.length)return;
    const geometry=new T3.BufferGeometry();
    geometry.setAttribute('position',positions);geometry.setIndex(indices);
    // Supply a sort centre without scanning the full shared vertex buffer per tile.
    const [x0,z0,x1,z1]=bounds;
    geometry.boundingSphere=new T3.Sphere(new T3.Vector3((x0+x1)*.5,0,(z0+z1)*.5),Math.hypot(x1-x0,z1-z0)*.5);
    tiles.push({geometry,bounds});
  };
  function patch(axis,offset,cutout){
    const row=axis.length,last=row-1;
    for(let j=0;j<row;j++)for(let i=0;i<row;i++)positions.setXYZ(offset+j*row+i,axis[i],axis[j],0);
    for(let y=0;y<last;y+=size)for(let x=0;x<last;x+=size){
      const x1=Math.min(x+size,last),y1=Math.min(y+size,last),indices=[];
      for(let j=y;j<y1;j++)for(let i=x;i<x1;i++){
        if(cutout&&i>=start&&i<end&&j>=start&&j<end)continue;
        const id=offset+j*row+i;
        indices.push(id,id+1,id+row+1,id,id+row+1,id+row);
      }
      tile(indices,[axis[x],axis[y],axis[x1],axis[y1]]);
    }
  }
  patch(axes,0,true);
  patch(inside,insideOffset,false);
  // Four transition strips join the dense hull patch to the original offshore grid.
  const indices=[];
  const edges=(offset,row,low,high)=>{
    const position=(x,y)=>offset+y*row+x,edge=[[],[],[],[]];
    for(let i=low;i<=high;i++){
      const backwards=high+low-i;
      edge[0].push(position(i,low));edge[1].push(position(high,i));
      edge[2].push(position(backwards,high));edge[3].push(position(low,backwards));
    }
    return edge;
  };
  const outer=edges(0,stride,start,end),inner=edges(insideOffset,insideStride,0,inSegments);
  for(let side=0;side<4;side++){
    const a=outer[side],b=inner[side],dim=side%2;
    const coordinate=id=>dim?positions.getY(id):positions.getX(id);
    const progress=(edge,i)=>(coordinate(edge[i])-coordinate(edge[0]))/(coordinate(edge.at(-1))-coordinate(edge[0]));
    let i=0,j=0;
    while(i<a.length-1||j<b.length-1){
      if(j===b.length-1||(i<a.length-1&&progress(a,i+1)<progress(b,j+1))){indices.push(a[i],a[i+1],b[j]);i++;}
      else{indices.push(a[i],b[j+1],b[j]);j++;}
    }
  }
  tile(indices,[axes[start],axes[start],axes[end],axes[end]]);
  return tiles;
}
const sea=new T3.Group(),seaMaterial=new T3.ShaderMaterial({uniforms:U,fog:false,side:T3.DoubleSide,
  vertexShader:SEA_VERT,fragmentShader:SEA_FRAG});
sea.renderOrder=1; // Opaque hulls and quays can depth-reject the water behind them.
function buildSea(segments){
  for(const tile of sea.children)tile.geometry.dispose();
  sea.clear();
  for(const {geometry,bounds} of seaTiles(segments)){
    const tile=new T3.Mesh(geometry,seaMaterial);
    tile.userData.bounds=bounds;tile.frustumCulled=false;tile.layers.set(1);sea.add(tile);
  }
}
const seaViewProjection=new T3.Matrix4(),seaPlanes=new Float64Array(24);
function cullSea(viewCamera=camera){
  const m=seaViewProjection.multiplyMatrices(viewCamera.projectionMatrix,viewCamera.matrixWorldInverse).elements;
  // The vertex shader shifts the whole grid and displaces each point. Test
  // expanded world-space bounds against the six homogeneous clip planes.
  for(let axis=0;axis<3;axis++)for(let sign=-1;sign<=1;sign+=2){
    const i=axis*8+(sign+1)*2;
    seaPlanes[i]=m[3]+sign*m[axis];seaPlanes[i+1]=m[7]+sign*m[4+axis];
    seaPlanes[i+2]=m[11]+sign*m[8+axis];seaPlanes[i+3]=m[15]+sign*m[12+axis];
  }
  let amplitude=U.uKing.value.w;
  for(const wave of WV)amplitude+=wave.amp*(wave.ocean?WV.oceanMaxExposure:1);
  // Allow for refracted horizontal displacement, stern wake and reef crests.
  const horizontal=2*amplitude+1,vertical=1.5*amplitude+7,centre=U.uCtr.value;
  for(const tile of sea.children){
    const [x0,z0,x1,z1]=tile.userData.bounds;
    const cx=centre.x+(x0+x1)*.5,cz=centre.y+(z0+z1)*.5;
    const dx=(x1-x0)*.5+horizontal,dz=(z1-z0)*.5+horizontal;
    tile.visible=true;
    for(let i=0;i<seaPlanes.length;i+=4){
      const x=seaPlanes[i],y=seaPlanes[i+1],z=seaPlanes[i+2],w=seaPlanes[i+3];
      if(x*cx+z*cz+w+Math.abs(x)*dx+Math.abs(y)*vertical+Math.abs(z)*dz<0){tile.visible=false;break;}
    }
  }
}
buildSea(waterTier.segments);scene3.add(sea);
/* Graphics: Auto adapts to the device and the frame rate; High, Medium and Low hold a fixed level. */
const GFX_MODES=['auto','high','medium','low'],GFX_TIER={high:{coarse:false,low:false,scale:1},medium:{coarse:true,low:false,scale:.85},low:{coarse:true,low:true,scale:.7}};
let gfx='auto';try{const g=localStorage.getItem('sternto-gfx');if(GFX_MODES.includes(g))gfx=g;}catch(e){}
const yachtShadowResolution=(coarse,low)=>low?0:coarse?1024:2048;
shadowResolution=yachtShadowResolution(waterCoarse,false);
function applyWaterQuality(low){
  const t=GFX_TIER[gfx],coarse=t?t.coarse:waterCoarse;if(t)low=t.low;
  shadowResolution=yachtShadowResolution(coarse,low);
  const next=waterQuality(coarse,low);
  if(next.segments!==waterTier.segments)buildSea(next.segments);
  waterTier=next;U.uLow.value=coarse||low?1:0;
  U.uRippleCount.value=next.rippleOctaves;U.uWakeStride.value=next.wakeStride;U.uFoamDetail.value=next.foamDetail;
}

/* geometry helpers: shapes are drawn in plan (x forward/east, y starboard/south) and extruded upward */
const matC={},sharedMaterials=new Set();
const M=(hex,r,em)=>{const k=hex+'|'+r+'|'+(em||0);if(!matC[k]){const o={color:col(hex),roughness:r,metalness:.05};if(em)o.emissive=col(em);matC[k]=new T3.MeshStandardMaterial(o);sharedMaterials.add(matC[k]);}return matC[k];};
const slabG=(shape,top,bot,steps=1)=>{const g=new T3.ExtrudeGeometry(shape,{depth:top-bot,bevelEnabled:false,curveSegments:10,steps});g.rotateX(Math.PI/2);g.translate(0,top,0);return g;};
/* Plan of the hull. A broader cap keeps the tangent square across the
   centreline, then meets the original shoulders without a knuckle. */
const NOSE=.16;
const hullShape=(sx,sy,nose=NOSE)=>{const h=25*sx,w=4.7*sy,s=new T3.Shape(),P0=[h,0],P1=[h*.8,w*.55],P2=[h*.5,w*.98],P3=[h*.1,w];
  let E=P0,e=P1,c=P2,C=P0,tip=h;
  if(nose>0){const L=(a,b)=>[a[0]+(b[0]-a[0])*nose,a[1]+(b[1]-a[1])*nose],a=L(P0,P1),b=L(P1,P2);c=L(P2,P3);const d=L(a,b);e=L(b,c);E=L(d,e);
    const dx=e[0]-E[0],dy=e[1]-E[1],dl=Math.hypot(dx,dy)||1,sl=.6*Math.hypot(E[0]-h,E[1]);C=[E[0]-dx/dl*sl,E[1]-dy/dl*sl];tip=C[0];}
  const shoulder=[E[0]+(C[0]-E[0])*2/3,E[1]+(C[1]-E[1])*2/3],cap=C[1]*.94;
  s.moveTo(tip,0);if(nose>0)s.bezierCurveTo(tip,cap,shoulder[0],shoulder[1],E[0],E[1]);s.bezierCurveTo(e[0],e[1],c[0],c[1],P3[0],P3[1]);
  s.lineTo(-h*.9,w*.93);s.quadraticCurveTo(-h,w*.92,-h,w*.7);s.lineTo(-h,-w*.7);s.quadraticCurveTo(-h,-w*.92,-h*.9,-w*.93);s.lineTo(h*.1,-w);
  s.bezierCurveTo(c[0],-c[1],e[0],-e[1],E[0],-E[1]);if(nose>0)s.bezierCurveTo(shoulder[0],-shoulder[1],tip,-cap,tip,0);return s;};
const rrShape=(x,y,w,h,r)=>{const s=new T3.Shape();s.moveTo(x+r,y);s.lineTo(x+w-r,y);s.quadraticCurveTo(x+w,y,x+w,y+r);s.lineTo(x+w,y+h-r);s.quadraticCurveTo(x+w,y+h,x+w-r,y+h);s.lineTo(x+r,y+h);s.quadraticCurveTo(x,y+h,x,y+h-r);s.lineTo(x,y+r);s.quadraticCurveTo(x,y,x+r,y);return s;};
const polyShape=P=>{const s=new T3.Shape();P.forEach((v,i)=>i?s.lineTo(v[0],v[1]):s.moveTo(v[0],v[1]));return s;};
// the yacht, built once at 50 x 9.4 m and scaled for the neighbours
/* Hull sheer and the taper, rake and camber of the deckhouse. */
const FORM={bow:1.57,aft:.7,taper:.22,taperAft:.1,rake:.22,brow:.17,camber:.07};
const ssm=(a,b,x)=>{const t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t);};
const formPoint=(x,y,z)=>{const f=ssm(-1,14.5,x),b=ssm(-1,-17.5,x),h=Math.max(0,y-3);
  const crown=1-clamp(Math.abs(z)/3.9,0,1)**2,bowLean=h*(FORM.rake+.006*h);
  // Ease the deckhouses inward as they rise. The glazing and fascia share the same curved surface.
  const rise=clamp(h/7.6,0,1),inset=rise*rise;
  const along=x+(FORM.brow*crown-bowLean)*f+(FORM.rake*.35*h-.10*crown)*b;
  return [along*(.983-.018*inset),
    y-.015*h+SHEER(x)+FORM.camber*crown*(.72*f+.28*b),
    z*(1-FORM.taper*Math.pow(f,1.6)-FORM.taperAft*b*b)*(.978-.036*inset)];};
const BOW_TIP=hullShape(1,1).getPoints(2)[0].x;
// Draw in the topsides through the fore shoulder, with smooth joins at the boot and rounded stem.
function forebodyTaper(x,y){
  if(x<=12.5||x>=BOW_TIP-.6||y<=.32)return 1;
  return 1-.065*ssm(12.5,19.6,x)*(1-ssm(BOW_TIP-3.2,BOW_TIP-.6,x))*ssm(.32,2.6,y);
}
const rrD=(...a)=>new T3.Shape(rrShape(...a).getSpacedPoints(140).slice(0,-1)); /* the last spaced point repeats the first */
function canopyG(outline,top,bottom){
  // Round the fascia inside the existing outline so the overhang still fits each tier.
  const round=.07;
  const geometry=new T3.ExtrudeGeometry(outline,{depth:top-bottom-2*round,bevelThickness:round,bevelSize:.11,bevelOffset:-.11,bevelSegments:3});
  return geometry.rotateX(Math.PI/2).translate(0,top-round,0);
}
// Give the two curves at the stem their own samples. Even spacing around
// the whole hull leaves too few faces to shade the small radius smoothly.
function hullD(sx,sy,nose=NOSE){
  const plan=hullShape(sx,sy,nose),divisions=280,points=plan.getSpacedPoints(divisions).slice(0,-1);
  if(nose<=0)return new T3.Shape(points);
  const lengths=plan.getCurveLengths(),last=plan.curves.length-1,step=lengths[last]/divisions;
  const sides=points.filter((_,i)=>i*step>lengths[0]&&i*step<lengths[last-1]);
  const fromTip=plan.curves[0].getSpacedPoints(14);
  const toTip=plan.curves[last].getSpacedPoints(14).slice(0,-1);
  return new T3.Shape([...fromTip,...sides,...toTip]);
}
/* the teak deck's plan: the hull outline drawn in by an even margin, so it runs aft to within half a metre of the transom */
const DECK_FWD=.95,DECK_AFT=.978,DECK_Y=.87,deckPts=hullShape(1,1).getSpacedPoints(400).slice(0,-1).map(p=>{
  const x=p.x*(p.x>0?DECK_FWD:DECK_AFT);
  return new T3.Vector2(x,p.y*DECK_Y*forebodyTaper(x,3.38));
});
const widthFn=pts=>{const q=pts.filter(p=>p.y>=0);return x=>{let w=0;for(let i=0;i<q.length-1;i++){const a=q[i],b=q[i+1];if(a.x!==b.x&&(a.x-x)*(b.x-x)<=0)w=Math.max(w,a.y+(b.y-a.y)*(x-a.x)/(b.x-a.x));}return w;};};
const DECK_W=widthFn(deckPts),DECK_HA=25*DECK_AFT;
/* smooth shading across a curved wall, keeping hard edges (where faces meet at more than ~60 degrees) crisp. Hair-thin
   slivers (a swept cap leaves them along its edges) have meaningless normals, so they never tilt a neighbour's shading. */
function smoothNormals(g,cosT=.5){
  if(g.index)return;const p=g.attributes.position,n=p.count,Un=new Float32Array(n*3),ok=new Uint8Array(n),groups=new Map();
  for(let t=0;t+2<n;t+=3){const ax=p.getX(t),ay=p.getY(t),az=p.getZ(t),ux=p.getX(t+1)-ax,uy=p.getY(t+1)-ay,uz=p.getZ(t+1)-az,vx=p.getX(t+2)-ax,vy=p.getY(t+2)-ay,vz=p.getZ(t+2)-az;
    const wx=uy*vz-uz*vy,wy=uz*vx-ux*vz,wz=ux*vy-uy*vx,l=Math.hypot(wx,wy,wz),
      e2=ux*ux+uy*uy+uz*uz+vx*vx+vy*vy+vz*vz+(vx-ux)**2+(vy-uy)**2+(vz-uz)**2,q=e2?3.464*l/e2:0; /* 1 for an equilateral face, near 0 for a sliver */
    for(let k=t;k<t+3;k++){if(l){Un[k*3]=wx/l;Un[k*3+1]=wy/l;Un[k*3+2]=wz/l;}ok[k]=q>.05?1:0;}}
  for(let i=0;i<n;i++){const k=Math.round(p.getX(i)*400)+','+Math.round(p.getY(i)*400)+','+Math.round(p.getZ(i)*400);let a=groups.get(k);if(!a)groups.set(k,a=[]);a.push(i);}
  const out=new Float32Array(n*3);
  for(const idx of groups.values())for(const i of idx){const ax=Un[i*3],ay=Un[i*3+1],az=Un[i*3+2];let sx=0,sy=0,sz=0;
    for(const j of idx)if(ok[j]&&ax*Un[j*3]+ay*Un[j*3+1]+az*Un[j*3+2]>cosT){sx+=Un[j*3];sy+=Un[j*3+1];sz+=Un[j*3+2];}
    if(!sx&&!sy&&!sz){sx=ax;sy=ay;sz=az;}const l=Math.hypot(sx,sy,sz)||1;out[i*3]=sx/l;out[i*3+1]=sy/l;out[i*3+2]=sz/l;}
  g.setAttribute('normal',new T3.Float32BufferAttribute(out,3));
}
const BOOT_STRIPE_LENGTH_SCALE=1.003;
const stockSignalMast=new T3.CylinderGeometry(.42,.56,2.1,16).scale(1,1,.72).rotateZ(.2).translate(-.7,11.6,0);
const YG=[
 [slabG(hullD(1,1),3.3,-1.6,44),'hull'],[slabG(hullD(BOOT_STRIPE_LENGTH_SCALE,1.012),.32,-.3,2),'trim'],[slabG(new T3.Shape(deckPts),3.38,3.2),'deckEdge'],
 [slabG(rrD(-15.5,-3.4,29,6.8,2.3),5.9,3.0,2),'s1'],[slabG(rrD(-15.6,-3.46,29.2,6.92,2.35),5.3,4.2,2),'glass'],[canopyG(rrD(-17,-3.8,31.5,7.6,2.5),6.05,5.9),'s2'],
 [slabG(rrD(-11.5,-2.75,20,5.5,2.1),8.5,6.05,2),'s2'],[slabG(rrD(-11.6,-2.81,20.2,5.62,2.15),7.9,6.9,2),'glass'],[canopyG(rrD(-13.5,-3.1,23,6.2,2.3),8.65,8.5),'s2'],
 [slabG(rrD(-5.5,-2.1,10,4.2,1.8),10.4,8.65,2),'s3'],[slabG(rrD(-5.6,-2.16,10.2,4.32,1.85),9.9,9.2,2),'glass'],[canopyG(rrD(-7,-2.4,12.5,4.8,2),10.60,10.40),'s2'],
 [slabG(rrShape(-21.5,-1.5,3.2,3,.5),3.43,3.3),'pool'],
 [stockSignalMast,'trim'],[new T3.SphereGeometry(.62,14,10).translate(-3.6,11.32,1.45),'s2'],[new T3.SphereGeometry(.62,14,10).translate(-3.6,11.32,-1.45),'s2'],[new T3.CylinderGeometry(.22,.28,.5,10).translate(-3.6,10.85,1.45),'s3'],[new T3.CylinderGeometry(.22,.28,.5,10).translate(-3.6,10.85,-1.45),'s3'],[new T3.CylinderGeometry(.08,.12,.6,8).translate(2.6,10.9,0),'s2']];
// sheer: the deck line sweeps up toward the bow, about a metre at the stem
const SHEER=x=>{const t=Math.max(0,Math.min(1,(x-5)/20)),a=Math.max(0,Math.min(1,(-6-x)/19));return FORM.bow*t*t-FORM.aft*a*a;};
const RADAR_G=new T3.BoxGeometry(2.3,.13,.3);
const HULL_SIDE=(()=>{const pts=hullShape(1,1).getPoints(120).filter(p=>p.y>=0);const exact=x=>{let w=0;for(let i=0;i<pts.length-1;i++){const a=pts[i],b=pts[i+1];if(a.x!==b.x&&(a.x-x)*(b.x-x)<=0)w=Math.max(w,a.y+(b.y-a.y)*(x-a.x)/(b.x-a.x));}return w;};
  /* the plan is fixed, so read it from a fine table (1 cm steps) instead of walking the whole outline on every call: spray
     and droplets ask for it thousands of times a frame */
  const X0=-27,X1=BOW_TIP+1,ST=.01,n=Math.ceil((X1-X0)/ST)+1,tab=new Float32Array(n);for(let i=0;i<n;i++)tab[i]=exact(X0+i*ST);
  return x=>{if(x>=BOW_TIP)return 0;const f=(x-X0)/ST;if(!(f>=0&&f<n-1))return exact(x);const i=f|0,t=f-i;return tab[i]+(tab[i+1]-tab[i])*t;};})();
/* superstructure levels and the gear on top follow the same taper, rake and deck sweep, so they stay aligned */
YG.forEach(([g,key],i)=>{if(i<3||key==='pool')return;const pa=g.attributes.position;
  for(let k=0;k<pa.count;k++){const [x,y,z]=formPoint(pa.getX(k),pa.getY(k),pa.getZ(k));pa.setXYZ(k,x,y,z);}pa.needsUpdate=true;g.computeVertexNormals();});
/* below the waterline the hull narrows into a soft V, so a rolling or pitching yacht shows a shaped bottom, not a flat slab */
/* round bilge, as on a Lürssen or Abeking & Rasmussen displacement yacht: the sides run down nearly plumb, turn through a
   generous radius and sweep in under her to a narrow keel, a quarter superellipse rather than a V or a flat floor */
/* forward the sections draw into a V: the bilge still rounds, but the bottom comes to a fine, sharp keel line under the bow
   (rounder, flatter-floored sections aft) */
const vBowK=x=>{const f=clamp((x-(BOW_TIP-24))/24,0,1);return f*f*(3-2*f);};
const HULL_DRAFT=1.6;
function bilgeWidth(x,draftFraction){
  const flare=vBowK(x),power=2.4-1.3*flare,keel=.14-.13*flare;
  return keel+(1-keel)*Math.pow(1-Math.pow(Math.min(1,draftFraction),power),1/power);
}
const vBottomBow=g=>{const pa=g.attributes.position;for(let k=0;k<pa.count;k++){const y=pa.getY(k);
  if(y<0)pa.setZ(k,pa.getZ(k)*bilgeWidth(pa.getX(k),-y/HULL_DRAFT));}pa.needsUpdate=true;};
vBottomBow(YG[1][0]);
// Blend a rounded waterline entry into the existing flare. Close to the
// tip, half-width grows as sqrt(2 * radius * setback), giving a shared
// tangent across the centreline. Farther aft it follows the fine entry.
const STEM_TAPER=.55,STEM_RADIUS=.36,STEM_BLEND_LENGTH=6;
function stemFine(x,tipRadius=STEM_RADIUS){
  const d=BOW_TIP-x;
  if(d<=0||d>=STEM_BLEND_LENGTH)return 1;
  const width=HULL_SIDE(x);
  if(width<=1e-4)return 1;
  const radius=tipRadius*(1-ssm(.72,3.6,d));
  const entry=Math.sqrt(d*(2*radius+d*STEM_TAPER*STEM_TAPER));
  const blend=.16*ssm(.04,.9,d);
  const halfWidth=(width+entry-Math.hypot(width-entry,blend))*.5;
  return 1-(1-clamp(halfWidth/width,0,1))*(1-ssm(3.2,STEM_BLEND_LENGTH,d));
}
const stemK=y=>ssm(3.3,.25,y);
const forebodyWidthScale=(x,y,tipRadius)=>(1-(1-stemFine(x,tipRadius))*stemK(y))*forebodyTaper(x,y);
function shapeForebody(g,lengthScale=1){
  const p=g.attributes.position;
  for(let i=0;i<p.count;i++){
    const x=p.getX(i)/lengthScale;
    if(x>12.5)p.setZ(i,p.getZ(i)*forebodyWidthScale(x,p.getY(i)));
  }
  p.needsUpdate=true;
}
shapeForebody(YG[1][0],BOOT_STRIPE_LENGTH_SCALE);
/* the forefoot: the keel runs on deep right forward (a touch deeper under the bow, as on an explorer hull), then the stem
   carries on down past the waterline and turns in one big, round radius into the keel: a full, deep forefoot, not a floor
   that sweeps up early and stops */
const FORE_RX=7.5,foreK=x=>{const d=BOW_TIP-x,deep=1+.6*ssm(BOW_TIP-28,BOW_TIP-9,x);if(d>=FORE_RX)return deep;
  const u=1-Math.max(0,d)/FORE_RX;return Math.max(.06,deep*Math.pow(1-Math.pow(u,2.4),1/2.4));};
const HULL_WL=x=>HULL_SIDE(x)*stemFine(x);
const hullHalfAt=(x,yu,tipRadius)=>HULL_SIDE(x)*forebodyWidthScale(x,yu,tipRadius);
function submergedHullHalfWidth(x,y){
  const depth=y<-.3?.3+(-y-.3)/(1.1*foreK(x)):-y;
  return hullHalfAt(x,y)*bilgeWidth(x,depth/HULL_DRAFT);
}
/* The hull top and the teak deck are rebuilt as fine fore-and-aft strips that follow the sheer exactly. Large extruded caps
   only bend at their corners, and with a strong sheer the hull cap poked up through the deck. */
const dropTopCap=(g,top,low=false)=>{const pa=g.attributes.position,keep=[];for(let t=0;t<pa.count;t+=3){let up=0;for(let k=0;k<3;k++)if(low?pa.getY(t+k)<top+1e-4:pa.getY(t+k)>top-1e-4)up++;if(up<3)keep.push(t);}
  const out=new T3.BufferGeometry();for(const name of Object.keys(g.attributes)){const a=g.attributes[name],n=a.itemSize,arr=new Float32Array(keep.length*3*n);
    keep.forEach((t,i)=>arr.set(a.array.subarray(t*n,(t+3)*n),i*3*n));out.setAttribute(name,new T3.Float32BufferAttribute(arr,n));}return out;};
function applyHullSheer(geometry){
  const positions=geometry.attributes.position;
  for(let i=0;i<positions.count;i++){
    const x=positions.getX(i),y=positions.getY(i);
    if(y>0)positions.setY(i,y+SHEER(x)*Math.min(1,y/3.2));
  }
  positions.needsUpdate=true;
  geometry.computeVertexNormals();
}
function shapeHullShell(geometry){
  vBottomBow(geometry);
  shapeForebody(geometry);
  // Deepen the black bottom below the stripe, then replace the top with the fitted deck.
  const positions=geometry.attributes.position;
  for(let i=0;i<positions.count;i++){
    const y=positions.getY(i);
    if(y<-.3)positions.setY(i,-.3+(y+.3)*1.1*foreK(positions.getX(i)));
  }
  const shell=dropTopCap(geometry,3.3);
  geometry.dispose();
  applyHullSheer(shell);
  return shell;
}
YG[0][0]=shapeHullShell(YG[0][0]);
YG[2][0]=dropTopCap(dropTopCap(YG[2][0],3.38),3.2,true); /* the deck edge's hidden underside spans the bow in long chords that poked up through the teak once swept */
applyHullSheer(YG[1][0]);
applyHullSheer(YG[2][0]);
for(const [geometry,key] of YG)if(key==='pool')applyHullSheer(geometry);
/* Speed: draw each yacht with one mesh per material instead of one per part. The anchor pockets stay separate. */
function mergeGeometries(list){
  const parts=list.map(g=>g.index?g.toNonIndexed():g);let n=0;for(const g of parts)n+=g.attributes.position.count;
  const pos=new Float32Array(n*3),nor=new Float32Array(n*3);let o=0;
  for(const g of parts){pos.set(g.attributes.position.array,o*3);if(!g.attributes.normal)g.computeVertexNormals();nor.set(g.attributes.normal.array,o*3);o+=g.attributes.position.count;}
  const m=new T3.BufferGeometry();m.setAttribute('position',new T3.Float32BufferAttribute(pos,3));m.setAttribute('normal',new T3.Float32BufferAttribute(nor,3));m.computeBoundingSphere();return m;
}
/* Ease forward through the rounded stem and sweep the transom inward above the boot stripe. */
function rakeX(x,y){
  const rise=y*ssm(0,.55,y);
  const stemLean=rise*(.31-.014*rise);
  return x+stemLean*ssm(18,24,x)+(.14*y+.23*rise)*ssm(-20,-25,x);
}
function hullPlanX(x,y){
  if(x>=-20&&x<=18)return x;
  let plan=x;
  for(let i=0;i<4;i++)plan+=x-rakeX(plan,y);
  return plan;
}
const rakeG=g=>{const pa=g.attributes.position;let moved=false;for(let k=0;k<pa.count;k++){const x=pa.getX(k);if(x<-20||x>18){pa.setX(k,rakeX(x,pa.getY(k)));moved=true;}}if(moved)pa.needsUpdate=true;g.userData.raked=moved;return g;};
YG.forEach(([g])=>{if(rakeG(g).userData.raked)g.computeVertexNormals();});
YG.forEach(([g])=>smoothNormals(g));

/* Rounded, shallow fittings follow the hull face through the bow flare and the stern rake. */
const deckBandX=1.004,deckBandZ=1.012;
const fittingHull=(x,y)=>hullHalfAt(x,y/(1+SHEER(x)/3.2));
const fittingBand=(x,y)=>HULL_SIDE(x/deckBandX)*deckBandZ*forebodyTaper(x/deckBandX,y/(1+SHEER(x)/3.2));
const FITTING_FACE=.014;
function hullFitting(x,y,w,h,r,sd,surface,seat=[0,0]){
  const outline=rrShape(-w/2,-h/2,w,h,r).getPoints(5).slice(0,-1);
  const count=outline.length;
  const point=(dx,dy,lift)=>[rakeX(x+dx,y+dy),y+dy,sd*(surface(x+dx,y+dy)+lift)];
  const ring=(scale,lift)=>outline.flatMap(p=>point(p.x*scale,p.y*scale,lift));
  const inner=.86;
  const face=ring(inner,FITTING_FACE);
  for(const p of outline)face.push(...point((p.x*inner+seat[0])*.5,(p.y*inner+seat[1])*.5,FITTING_FACE));
  face.push(...point(...seat,FITTING_FACE));
  const rim=[...ring(1,.006),...ring(.93,.029),...ring(inner,FITTING_FACE)];
  const mesh=(verts,indices)=>{
    if(sd<0)for(let i=0;i<indices.length;i+=3)[indices[i+1],indices[i+2]]=[indices[i+2],indices[i+1]];
    const g=new T3.BufferGeometry();
    g.setAttribute('position',new T3.Float32BufferAttribute(verts,3));
    g.setIndex(indices);g.computeVertexNormals();return g;
  };
  const faceIndices=[],rimIndices=[];
  for(let i=0;i<count;i++){
    const j=(i+1)%count,a=count+i,b=count+j,c=2*count+i,d=2*count+j;
    faceIndices.push(a,i,j,a,j,b,2*count,a,b);
    rimIndices.push(a,i,j,a,j,b,c,a,b,c,b,d);
  }
  return [mesh(face,faceIndices),mesh(rim,rimIndices)];
}
function addStockTunnels(group,tunnels){
  const faces=[],rims=[],outlets={};
  for(const [end,tunnelsAtEnd] of Object.entries(tunnels)){
    outlets[end]=[-1,1].map(side=>tunnelsAtEnd.map(([along,depth])=>{
      const y=-depth/SL,x=hullPlanX(along/SL,y);
      const [face,rim]=hullFitting(x,y,.66,.66,.32,side,submergedHullHalfWidth);
      faces.push(face);rims.push(rim);
      return [along,-depth,side*(submergedHullHalfWidth(x,y)+FITTING_FACE)*SB];
    }));
  }
  const mouths=new T3.Mesh(mergeGeometries(faces),M('#101820',.78));
  const rings=new T3.Mesh(mergeGeometries(rims),M('#343e47',.63));
  mouths.name='Thruster tunnel mouths';rings.name='Thruster tunnel rims';
  group.add(mouths,rings);
  faces.forEach(geometry=>geometry.dispose());rims.forEach(geometry=>geometry.dispose());
  return outlets;
}
const HAWSE={x:19.2,y:2.05,yaw:.28,seat:[.07,.48]};
const hawseFittings=[-1,1].map(sd=>hullFitting(HAWSE.x,HAWSE.y,1.24,1.32,.2,sd,fittingHull,HAWSE.seat));
const anchorPocketGeometries=hawseFittings.map(([face])=>face);
const hawseSocketX=HAWSE.x+HAWSE.seat[0],hawseSocketY=HAWSE.y+HAWSE.seat[1];
const hawseSocketZ=fittingHull(hawseSocketX,hawseSocketY)+FITTING_FACE;
const FAIRLEAD_AFT=-23.5,STOCK_QUARTER=-23,fairleadHeight=x=>2.92+SHEER(x);
const FAIRLEAD_STATIONS=[21,-24,9,-11];
function stockFairlead(x,side,sl,sb,surface=fittingHull){
  const y=fairleadHeight(x);
  return [rakeX(x,y)*sl,y*sl,side*(surface(x,y)+FITTING_FACE)*sb];
}
const STOCK_QUARTER_SLOPE=(()=>{
  const [a,,near]=stockFairlead(STOCK_QUARTER-.1,1,1,1);
  const [b,,far]=stockFairlead(STOCK_QUARTER+.1,1,1,1);
  return (far-near)/(b-a);
})();
const WET_OUTLET={x:-19,y:.46};
const wetOutletX=rakeX(WET_OUTLET.x,WET_OUTLET.y),wetOutletZ=fittingHull(WET_OUTLET.x,WET_OUTLET.y)+FITTING_FACE;
const exhaustFittings=[-1,1].map(sd=>hullFitting(WET_OUTLET.x,WET_OUTLET.y,.95,.29,.12,sd,fittingHull));
function hullFittingBatch(surface,hasQuarterFittings){
  const stations=hasQuarterFittings?FAIRLEAD_STATIONS.filter(station=>station!==-24):FAIRLEAD_STATIONS;
  const fairleads=stations.flatMap(station=>[-1,1].map(sd=>{
    const x=station===-24?FAIRLEAD_AFT:station;
    return hullFitting(x,fairleadHeight(x),.78,.34,.16,sd,surface);
  }));
  const fittings=[...exhaustFittings,...fairleads];
  const batch=[mergeGeometries(fittings.map(([face])=>face)),mergeGeometries([...hawseFittings,...fittings].map(([,rim])=>rim))];
  fairleads.flat().forEach(geometry=>geometry.dispose());
  return batch;
}
const hullFittingBatches=[hullFittingBatch(fittingHull,false),hullFittingBatch(fittingBand,false)];
const stockFittingBatch=hullFittingBatch(fittingHull,true);
const stockQuarterGeometry=(()=>{
  const parts=[-1,1].flatMap(side=>hullFitting(STOCK_QUARTER,fairleadHeight(STOCK_QUARTER),.56,.22,.10,side,fittingHull));
  const geometry=mergeGeometries(parts);
  parts.forEach(part=>part.dispose());
  return geometry;
})();
for(const face of anchorPocketGeometries)YG.push([face,'pocket']);
function topStrip(W,hA,hB,y){const pos=[],uv=[],idx=[],xs=[];for(let x=-hA;x<hB;x+=x<-hA+2.2||x>hB-2.2?.1:.4)xs.push(x);xs.push(hB); /* finer at the ends, where the transom corner turns */
  xs.forEach((x,i)=>{const w=x<=-hA+1e-6?W(-hA+1e-3):W(x),yy=y+SHEER(x)*Math.min(1,y/3.2);pos.push(x,yy,-w,x,yy,w);uv.push(x/4.8,-w/1.2,x/4.8,w/1.2);if(i)idx.push(2*i-2,2*i-1,2*i,2*i-1,2*i+1,2*i);});
  const g=new T3.BufferGeometry();g.setAttribute('position',new T3.Float32BufferAttribute(pos,3));g.setAttribute('uv',new T3.Float32BufferAttribute(uv,2));g.setIndex(idx);g.computeVertexNormals();
  const n=g.attributes.normal;for(let k=0;k<n.count;k++)if(n.getY(k)<.5)n.setXYZ(k,0,1,0);return g;}
const DECK_HB=BOW_TIP*DECK_FWD,DECK_TOP=topStrip(DECK_W,DECK_HA,DECK_HB,3.38);DECK_TOP.userData.keep=true;
/* The gunwale is only the rim between the deck edge and the hull side; a full-width cap 8 cm under the teak fought it for depth */
function rimStrip(y,Wo=x=>hullHalfAt(x,3.3),Wi=DECK_W,h=25,hiA=DECK_HA,hiB=DECK_HB){const pos=[],idx=[];let xs=[];for(let x=-h;x<h;x+=Math.abs(x)>h-2.2?.1:.4)xs.push(x);xs.push(h);
  xs=[...new Set([...xs,-hiA-1e-3,-hiA,hiB,hiB+1e-3].filter(x=>x>=-h&&x<=h))].sort((p,q)=>p-q); /* step exactly where the deck ends, so the rim never slides under it */
  xs.forEach((x,i)=>{const o=x<=-h+1e-6?Wo(-h+1e-3):Wo(x),w=Math.max(0,Math.min(o,Wi(x))),yy=y+SHEER(x)*Math.min(1,y/3.2);
    pos.push(x,yy,-o,x,yy,-w,x,yy,w,x,yy,o);if(i){const a=4*(i-1),b=4*i;idx.push(a,a+1,b,a+1,b+1,b, a+2,a+3,b+2,a+3,b+3,b+2);}});
  const g=new T3.BufferGeometry();g.setAttribute('position',new T3.Float32BufferAttribute(pos,3));g.setIndex(idx);g.computeVertexNormals();
  const n=g.attributes.normal;for(let k=0;k<n.count;k++)if(n.getY(k)<.5)n.setXYZ(k,0,1,0);return g;} /* faces up; the pinched ends get a plain up normal */
rakeG(DECK_TOP);const RIM=rakeG(rimStrip(3.3));RIM.userData.keep=true;YG.push([RIM,'rim'],[DECK_TOP,'deck']);
/* teak: planks running fore and aft with dark caulking and staggered butt joints */
const teakTex=new T3.CanvasTexture((()=>{const n=256,c=document.createElement('canvas');c.width=c.height=n;const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,n,n);
  for(let i=0;i<8;i++){const y=i*32,v=235+Math.floor(Math.random()*20);g.fillStyle=`rgb(${v},${v-6},${v-14})`;g.fillRect(0,y+2,n,30);g.fillStyle='rgba(70,48,26,.6)';g.fillRect(0,y,n,2);
    const off=(i*97)%n;g.fillRect(off,y,2,32);g.fillRect((off+128)%n,y,2,32);}return c;})());
teakTex.wrapS=teakTex.wrapT=1000;teakTex.colorSpace=T3.SRGBColorSpace;teakTex.anisotropy=4;
function batchYachtGeometry(parts){
  const byKey=new Map(),out=[];
  for(const [geometry,key] of parts){
    if(anchorPocketGeometries.includes(geometry)||geometry.userData.keep){out.push([geometry,key]);continue;}
    if(!byKey.has(key))byKey.set(key,[]);
    byKey.get(key).push(geometry);
  }
  for(const [key,list] of byKey)out.push([list.length>1?mergeGeometries(list):list[0],key]);
  return out;
}
const YG_DRAW=batchYachtGeometry(YG);
const sharedGeometries=new Set([...YG.map(([geometry])=>geometry),...YG_DRAW.map(([geometry])=>geometry),...hullFittingBatches.flat(),...stockFittingBatch,stockQuarterGeometry,RADAR_G]);
// The fleet reuses yacht geometry and cached materials; only dispose resources owned by this group.
function disposeTransientGroup(group){
  const geometries=new Set(),materials=new Set();
  group.removeFromParent();
  group.traverse(object=>{
    if(object.isInstancedMesh)object.dispose();
    if(object.geometry&&!sharedGeometries.has(object.geometry))geometries.add(object.geometry);
    const list=Array.isArray(object.material)?object.material:object.material?[object.material]:[];
    for(const material of list)if(!sharedMaterials.has(material))materials.add(material);
  });
  geometries.forEach(geometry=>geometry.dispose());materials.forEach(material=>material.dispose());
  group.clear();
}
const STEM_X=()=>previewHull()?.waterline.bow??BOW_TIP*SL; /* the yachts' rounded stem sits a little inside LEN/2 */
const sheerAt=xm=>SHEER(xm/SL)*SL;
const crewDeck=xm=>deckY+sheerAt(xm);
const GOW_DRAWING_LENGTH=86.01;
const gowStation=x=>(x-GOW_DRAWING_LENGTH/2)*LEN/GOW_DRAWING_LENGTH;
// These imported working-deck stations are in metres from midships.
const DECK_LAYOUTS={
  ziggy:{bowHome:24,bowVisible:28,bowLane:1.8,bowExitStart:28,bowExitEnd:34,
    bowAnchor:39,bowLine:42.84,aftHome:-39.5,aftDoor:-31,aftZ:3.1,aftPassageStart:-39,aftPassageEnd:-34},
  luminance:{bowHome:34,bowVisible:38,bowLane:2.1,bowExitStart:38,bowExitEnd:47,
    bowAnchor:50,bowLine:58.3,aftHome:-55,aftDoor:-43,aftZ:4.2,aftPassageStart:-54,aftPassageEnd:-49}
};
const importedBowHome=()=>(importedDeckLayout()?.bowHome??gowStation(67))/SL;
let stockWaterSections,waterHull;
function setWaterHull(model){
  const sx=model?1:SL,sz=model?1:SB;
  if(!model&&!stockWaterSections){
    const shell=[YG[0][0],YG[1][0]];
    const [waterline,submerged,flare]=hullSections(shell,[0,-.75,1.45]);
    stockWaterSections={waterline,submerged,flare};
  }
  const {waterline,submerged,flare}=model??stockWaterSections;
  const scale=section=>({stern:section.stern*sx,bow:section.bow*sx,halfWidth:x=>section.halfWidth(x/sx)*sz});
  waterHull={...scale(waterline),lower:scale(submerged),upper:scale(flare),lowerY:-.75*sx,upperY:1.45*sx};
  U.uWaterHull.value.set(waterHull.stern,waterHull.bow,63/(waterHull.bow-waterHull.stern));
  U.uWaterHullWidths.value.set(waterline.widths.map(width=>width*sz));
}
const wetBeam=x=>waterHull.halfWidth(x);
// L&S: gunmetal hull with a white sheer band and boot stripe, white superstructure, dark mast with domes
const LS_LOOK={hull:'#2a3640',rim:'#eef1f3',side:'#1d262d',trim:'#e9edef',deck:'#c8a878',s1:'#f3f5f6',s2:'#f8f9fa',s3:'#eef1f3',wall:'#c3ccd2'};
function makeLS(){
  const g=makeYacht(LS_LOOK,LEN,true),wh=Object.assign(M('#eef1f3',.35),{side:T3.DoubleSide});
  const band=dropTopCap(dropTopCap(slabG(hullD(deckBandX,deckBandZ),3.36,2.62),3.36),2.62,true),pa=band.attributes.position; /* open ring: its caps poked through the teak and zig-zagged along the hull side */
  for(let k=0;k<pa.count;k++){
    const x=pa.getX(k),y=pa.getY(k);
    pa.setY(k,y+SHEER(x));pa.setZ(k,pa.getZ(k)*forebodyTaper(x/deckBandX,y));
  }
  rakeG(band);band.computeVertexNormals();smoothNormals(band);
  g.add(new T3.Mesh(band,wh));
  const bandRim=rimStrip(3.36,x=>fittingBand(x,3.36+SHEER(x)),x=>hullHalfAt(x,3.3)-.01,25.1,25,BOW_TIP);
  g.add(new T3.Mesh(rakeG(bandRim),wh));
  const dk=M('#22303a',.45);
  const mast=new T3.Mesh(new T3.BoxGeometry(1.1,3.4,.7).translate(-1.6,12.3,0),dk);mast.rotation.z=.12;
  g.add(mast);return g;
}
const GOW_LOOK={...OWN,hull:'#132736',rim:'#dce5e8',trim:'#304a59',deck:'#bf9d6c',s1:'#e7ecee',s2:'#f7fafb',s3:'#d8e2e6'};
function makeGow(){
  const g=makeYacht(GOW_LOOK,LEN,false,true);
  const radar=g.userData.radar,{x,y,z}=radar.position;
  // The raised scanner has a tapered foot and two short angled braces.
  const mastG=mergeGeometries([
    new T3.CylinderGeometry(.11,.22,1.00,10).translate(x,y+.23,z),
    new T3.CylinderGeometry(.045,.075,.92,8).rotateX(.28).translate(x,y+.07,z+.16),
    new T3.CylinderGeometry(.045,.075,.92,8).rotateX(-.28).translate(x,y+.07,z-.16)
  ]);
  g.add(new T3.Mesh(mastG,M(GOW_LOOK.s3,.44)));
  radar.position.y+=.78;
  return g;
}
/* portholes at a real-world size and spacing, so a bigger yacht shows more of them (one cached strip per length) */
const portholeCache=new Map();
/* every yacht's bottom is black antifoul below the waterline stripe: it shows when she rolls or pitches in a big sea */
const antifoulC=new Map();
function antifoul(hex){if(antifoulC.has(hex))return antifoulC.get(hex);
  const m=new T3.MeshStandardMaterial({color:col(hex),roughness:.45,metalness:.05,side:T3.DoubleSide});
  m.onBeforeCompile=sh=>{sh.vertexShader='varying float vHullY;\n'+sh.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvHullY=position.y;');
    sh.fragmentShader='varying float vHullY;\n'+sh.fragmentShader.replace('#include <color_fragment>','#include <color_fragment>\ndiffuseColor.rgb=mix(diffuseColor.rgb,vec3(.018,.02,.024),step(vHullY,-.29));');};
  m.customProgramCacheKey=()=>'antifoul';sharedMaterials.add(m);antifoulC.set(hex,m);return m;}
function portholeGeo(L){const key=Math.round(L);if(portholeCache.has(key))return portholeCache.get(key);
  const k=50/L,step=2.4*k,list=[];for(let x=-12;x<=12.01;x+=step)for(const sd of [-1,1])list.push(new T3.CylinderGeometry(.5,.5,.06,10).rotateX(Math.PI/2).scale(.38*k*1.3,.3*k*1.3,1).translate(x,1.75,sd*(HULL_SIDE(x)+.015)));
  const g=mergeGeometries(list);portholeCache.set(key,g);sharedGeometries.add(g);return g;}
const upperMaterials=new Set(['s1','s2','s3','glass']);
const standardHullParts=YG_DRAW.filter(([,key])=>key!=='trim'&&!upperMaterials.has(key));
const standardYachtDetails=new Map();
const deckLevels=[
  {base:3,top:5.9,roof:6.05,sill:4.2,lintel:5.3,paint:'s1'},
  {base:6.05,top:8.5,roof:8.65,sill:6.9,lintel:7.9,paint:'s2'},
  {base:8.65,top:10.4,roof:10.60,sill:9.2,lintel:9.9,paint:'s3'}
];
function standardDeckhouse([aft,fore,half,radius],{base,top,roof,sill,lintel,paint}){
  const length=fore-aft;
  return [
    [slabG(rrD(aft,-half,length,2*half,radius),top,base,2),paint],
    [slabG(rrD(aft-.10,-half-.055,length+.20,2*half+.11,radius+.045),lintel,sill,2),'glass'],
    [canopyG(rrD(aft-1.35,-half-.34,length+2.25,2*half+.68,radius+.18),roof,top),'s2']
  ];
}
function standardYachtDetail(proportions){
  if(standardYachtDetails.has(proportions))return standardYachtDetails.get(proportions);
  const {decks,breadth}=proportions,roof=deckLevels[decks.length-1].roof;
  const [aft,fore,half]=decks.at(-1),length=fore-aft,mid=(aft+fore)/2;
  const mastX=mid-length*.08,domeX=mid-length*.22,scannerX=mid+length*.22,domeZ=half*.54;
  const profilePoint=(x,y,z)=>{
    const [along,height,across]=formPoint(x,y,z);
    return [along,standardUpperHeight(height,SHEER(along),proportions),across*breadth];
  };
  const roofPoint=(x,height,z=0)=>profilePoint(x,roof+height,z);
  const upper=decks.flatMap((deck,index)=>standardDeckhouse(deck,deckLevels[index]));
  upper.push([new T3.CylinderGeometry(.37,.51,1.83,16).scale(1,1,.72).rotateZ(.18).translate(mastX,roof+.78,0),'trim']);
  for(const side of [-1,1]){
    upper.push([new T3.CylinderGeometry(.19,.23,.42,10).translate(domeX,roof+.15,side*domeZ),'s3']);
    upper.push([new T3.SphereGeometry(.53,14,10).translate(domeX,roof+.75,side*domeZ),'s2']);
  }
  upper.push([new T3.CylinderGeometry(.08,.12,.62,8).translate(scannerX,roof+.22,0),'s2']);
  for(const [geometry] of upper){
    const position=geometry.attributes.position;
    for(let i=0;i<position.count;i++) position.setXYZ(i,...profilePoint(position.getX(i),position.getY(i),position.getZ(i)));
    geometry.computeVertexNormals();smoothNormals(geometry);
  }
  const parts=batchYachtGeometry([[YG[1][0],'trim'],...upper]);
  for(const [geometry] of parts)sharedGeometries.add(geometry);
  const [lowerAft,lowerFore,lowerHalf]=decks[0],lowerRoof=deckLevels[0].roof;
  const fittings={
    radar:roofPoint(scannerX,.58),
    bridge:roofPoint(fore-.55,.72),
    wing:roofPoint(mid+length*.22,.12),
    funnel:roofPoint(mastX-.16,1.81),
    aftDoor:profilePoint(lowerAft+.55,3.38,0)[0],
    runningLights:{
      side:profilePoint(lowerFore-3,lowerRoof+.07,lowerHalf+.32),
      mast:roofPoint(scannerX,1),
      stern:profilePoint(lowerAft-.7,lowerRoof+.05,0),
      anchor:roofPoint(mid-length*.34,.04)
    }
  };
  const details={geometry:[...standardHullParts,...parts],fittings};
  standardYachtDetails.set(proportions,details);
  return details;
}
function makeYacht(k,L=50,band=false,player=false,proportions,beam=9.4){
  const g=new T3.Group(),mats={hull:antifoul(k.hull),rim:Object.assign(M(k.rim||k.hull,.45),{side:T3.DoubleSide}),trim:Object.assign(M(k.trim,.5),{side:T3.DoubleSide}),deck:Object.assign(M(k.deck,.85),{side:T3.DoubleSide,map:teakTex}),deckEdge:Object.assign(M(k.rim||k.hull,.45),{side:T3.DoubleSide}),s1:M(k.s1,.5),s2:M(k.s2,.45),s3:M(k.s3,.5),pocket:M('#141a20',.5),glass:Object.assign(M('#0c1821',.12,'#1c2633'),{side:T3.DoubleSide}),pool:M('#3fb6cf',.2,'#0b3a44')};
  if(player){
    const hull=mats.hull;
    mats.hull=hull.clone();
    mats.hull.name='Yacht hull enamel';mats.hull.roughness=.33;
    mats.hull.onBeforeCompile=hull.onBeforeCompile;
    mats.hull.customProgramCacheKey=hull.customProgramCacheKey;
    for(const key of ['rim','trim','deckEdge','s1','s2','s3']){
      mats[key]=mats[key].clone();
      mats[key].name='Yacht superstructure paint';mats[key].roughness=.34;
    }
    mats.glass=ownGlass;
  }
  const details=proportions?standardYachtDetail(proportions):null;
  for(const [geo,key] of details?.geometry??YG_DRAW)g.add(new T3.Mesh(geo,mats[key]));
  const hasQuarterFittings=proportions?.aftQuarterFairleads;
  const [fittingFaces,fittingRims]=hasQuarterFittings?stockFittingBatch:hullFittingBatches[band?1:0];
  g.add(new T3.Mesh(fittingFaces,mats.pocket),new T3.Mesh(fittingRims,M('#3c464e',.55)));
  if(hasQuarterFittings){
    const fitting=new T3.Mesh(stockQuarterGeometry,M('#141a20',.5));
    fitting.name='Aft quarter fairleads';g.add(fitting);
    g.userData.aftQuarterFairleads=true;
  }
  g.add(new T3.Mesh(portholeGeo(L),mats.pocket));
  const rd=new T3.Mesh(RADAR_G,mats.s2);rd.position.set(...(details?.fittings.radar??formPoint(2.6,11.27,0)));
  if(details){
    rd.scale.set(Math.sqrt(50/L),Math.sqrt(50/L),Math.sqrt(9.4/beam));
    g.userData.standardYacht=details.fittings;
  }
  rd.rotation.y=Math.random()*6;g.add(rd);g.userData.radar=rd;
  return g;
}
const nearbyYachts=new Map();
const peerModelRetry=new Map(),peerDrawDistance=1500;
const onlineFlagGeometry=new T3.SphereGeometry(.36,4,2);
const onlineFlagMaterial=new T3.MeshBasicMaterial({color:col(0x78e9df)});
sharedGeometries.add(onlineFlagGeometry);sharedMaterials.add(onlineFlagMaterial);
function removeNearbyYacht(yacht){
  // Imported peers share the geometry and materials used by the local model.
  if(yacht.imported)yacht.hull.removeFromParent();
  disposeTransientGroup(yacht.mesh);
}
function showNearbyYachts(peers){
  const activeIds=new Set();
  for(const peer of peers){
    if(!Object.hasOwn(SHIPS,peer.ship))continue;
    activeIds.add(peer.id);
    let yacht=nearbyYachts.get(peer.id);
    if(yacht?.ship!==peer.ship){
      if(yacht)removeNearbyYacht(yacht);
      const mesh=new T3.Group();mesh.rotation.order='YZX';mesh.visible=false;
      const flag=new T3.Mesh(onlineFlagGeometry,onlineFlagMaterial);
      flag.position.y=2;mesh.add(flag);scene3.add(mesh);
      yacht={ship:peer.ship,mesh,flag,hull:null,imported:false,dyn:newDyn(),x:peer.x,y:peer.y,heading:peer.heading};
      nearbyYachts.set(peer.id,yacht);
    }
    if(Math.hypot(yacht.x-peer.x,yacht.y-peer.y)>140){
      Object.assign(yacht,{x:peer.x,y:peer.y,heading:peer.heading});
    }
    yacht.pose=peer;
  }
  for(const [id,yacht] of nearbyYachts){
    if(activeIds.has(id))continue;
    removeNearbyYacht(yacht);nearbyYachts.delete(id);
  }
  if(state==='play')invalidateFrame();
}
function fitNearbyYacht(yacht,spec){
  if(yacht.hull)return;
  let hull;
  if(spec.name){
    const model=importedModels.get(yacht.ship);
    if(!model){
      // Keep the presence marker while the same exterior used by the helm loads.
      if(modelLoaders[yacht.ship]&&!modelRequests.has(yacht.ship)&&performance.now()>=(peerModelRetry.get(yacht.ship)??0)){
        requestVesselModel(yacht.ship).then(()=>{
          peerModelRetry.delete(yacht.ship);invalidateFrame();
        }).catch(()=>peerModelRetry.set(yacht.ship,performance.now()+30_000));
      }
      return;
    }
    hull=new T3.Group();hull.name=model.group.name;
    for(const part of model.group.children)if(part.isMesh)hull.add(part.clone());
    yacht.imported=true;
  }else{
    hull=makeYacht(OWN,spec.L,false,false,standardYachtProportions(yacht.ship),spec.B);
    hull.scale.set(spec.L/50,spec.L/50,spec.B/9.4);
  }
  yacht.flag.position.y=new T3.Box3().setFromObject(hull).max.y+1.1;
  yacht.mesh.add(hull);yacht.hull=hull;
}
function yachtBounds(x,y,heading,length,beam){
  return {x,y,c:Math.cos(heading),s:Math.sin(heading),halfLength:length*.5+.25,halfBeam:beam*.5+.25};
}
function yachtBoundsOverlap(a,b){
  const dx=b.x-a.x,dy=b.y-a.y;
  const parallel=Math.abs(a.c*b.c+a.s*b.s),cross=Math.abs(a.c*b.s-a.s*b.c);
  return Math.abs(dx*a.c+dy*a.s)<a.halfLength+b.halfLength*parallel+b.halfBeam*cross&&
    Math.abs(-dx*a.s+dy*a.c)<a.halfBeam+b.halfLength*cross+b.halfBeam*parallel&&
    Math.abs(dx*b.c+dy*b.s)<b.halfLength+a.halfLength*parallel+a.halfBeam*cross&&
    Math.abs(-dx*b.s+dy*b.c)<b.halfBeam+a.halfLength*cross+a.halfBeam*parallel;
}
function drawNearbyYachts(dt){
  if(!nearbyYachts.size)return;
  const blend=1-Math.exp(-dt*4);
  const shown=[yachtBounds(RX,RY,RP,LEN,BEAM)];
  // Coincident starts and assigned berths belong to the local yacht on this screen.
  // Process remote IDs in a fixed order so coincident peers do not flicker as snapshots arrive.
  for(const id of [...nearbyYachts.keys()].sort()){
    const yacht=nearbyYachts.get(id),{x,y,heading}=yacht.pose,spec=SHIPS[yacht.ship],{L,B}=spec;
    yacht.x+=(x-yacht.x)*blend;yacht.y+=(y-yacht.y)*blend;
    const turn=heading-yacht.heading;yacht.heading+=Math.atan2(Math.sin(turn),Math.cos(turn))*blend;
    const close=Math.hypot(yacht.x-camera.position.x,yacht.y-camera.position.z)<peerDrawDistance;
    const bounds=close&&yachtBounds(yacht.x,yacht.y,yacht.heading,L,B);
    const visible=close&&!shown.some(occupied=>yachtBoundsOverlap(occupied,bounds));
    const revealed=visible&&!yacht.mesh.visible;
    yacht.mesh.visible=visible;
    if(!visible)continue;
    shown.push(bounds);fitNearbyYacht(yacht,spec);
    pose(yacht.mesh,yacht.dyn,yacht.x,yacht.y,yacht.heading,L,B,0,0,dt,1,revealed);
  }
}
function makeFigure(shirt){
  const g=new T3.Group();
  const legs=new T3.Mesh(new T3.CylinderGeometry(.26,.26,.8,8),M('#1c2b38',.8));legs.position.y=.4;
  const body=new T3.Mesh(new T3.CylinderGeometry(.34,.3,.8,8),M(shirt,.7));body.position.y=1.2;
  const head=new T3.Mesh(new T3.SphereGeometry(.25,10,8),M('#e9bd95',.7));head.position.y=1.85;
  g.add(legs,body,head);g.scale.setScalar(.7);return g;
}
function makeGowDeckhand(){
  const body=new T3.Group(),uniform=M('#e5e9e9',.83),pants=M('#263443',.88),boots=M('#151d24',.86),skin=M('#cfa17d',.75);
  const legs=makeDeckhandLimbs(body,pants,boots,skin,uniform);
  const shirt=new T3.Mesh(new T3.CylinderGeometry(.225,.254,.63,10),uniform);
  shirt.scale.x=.72;shirt.position.y=1.17;
  const head=new T3.Mesh(new T3.SphereGeometry(.207,12,10),skin);
  head.scale.y=1.13;head.position.y=1.78;
  body.add(shirt,head);body.userData.legs=legs;
  return body;
}
function makeDeckhandLimbs(body,pants,boots,skin,uniform){
  return [-1,1].map(side=>{
    const pivot=new T3.Group();pivot.position.set(0,.86,side*.13);
    const leg=new T3.Mesh(new T3.CylinderGeometry(.105,.08,.74,8),pants);
    leg.position.y=-.37;
    const boot=new T3.Mesh(new T3.BoxGeometry(.26,.13,.18),boots);
    boot.position.set(.055,-.795,0);pivot.add(leg,boot);
    const arm=new T3.Mesh(new T3.CylinderGeometry(.068,.05,.61,8),uniform);
    arm.position.set(.017,1.13,side*.28);arm.rotation.x=-side*.10;
    const hand=new T3.Mesh(new T3.SphereGeometry(.056,8,6),skin);
    hand.position.set(.017,.814,side*.31);
    body.add(pivot,arm,hand);
    return pivot;
  });
}
const own=new T3.Group();own.rotation.order='YZX';scene3.add(own);
const stabiliserFins=(()=>{
  const foil=new T3.Shape();
  foil.moveTo(-.52,0);foil.lineTo(.48,0);foil.lineTo(.18,1);
  foil.quadraticCurveTo(.12,1.05,.06,1);foil.lineTo(-.29,.93);foil.closePath();
  const geometry=slabG(foil,.034,-.034),finish=M('#2d3b42',.48);
  return [-1,1].map(side=>{
    const fin=new T3.Mesh(geometry,finish);
    fin.name=side<0?'Port stabiliser':'Starboard stabiliser';
    fin.visible=false;own.add(fin);
    return fin;
  });
})();
function wetOutletPoint(side,p){
  const outlet=previewHull()?.outletPoint(side)??[wetOutletX*SL,WET_OUTLET.y*SL,side*wetOutletZ*SB];
  return p.set(...outlet).applyMatrix4(own.matrixWorld);
}
const crew=Array.from({length:3},()=>{
  const person=makeFigure('#f6f8f9');
  own.add(person);
  return person;
});
/* Raised water surfaces at the bow and quarters. The shader lights the rounded crest and carries foam aft. */
const BW_N=34,BW_R=12;
const bowWaveMat=new T3.ShaderMaterial({
  uniforms:{uStrength:{value:0},uLow:U.uLow,uNight:U.uNight,uT:U.uT,uSun:U.uSun,uFog:U.uFog,uFogK:U.uFogK},
  vertexShader:FLOW_SHEET_VERT,fragmentShader:FLOW_SHEET_FRAG,vertexColors:true,
  // The crest hides its underside at water level. Blending both faces in
  // mesh index order shows alternating triangles at a grazing angle.
  transparent:true,depthWrite:false,
});
const makeWaveSheet=sd=>{const geo=new T3.BufferGeometry(),uv=[],idx=[];
  for(let i=0;i<BW_N;i++)for(let r=0;r<BW_R;r++)uv.push(i/(BW_N-1),r/(BW_R-1));
  for(let i=0;i<BW_N-1;i++)for(let r=0;r<BW_R-1;r++){const a=i*BW_R+r,b=a+BW_R;
    if(sd>0)idx.push(a,b,b+1,a,b+1,a+1);else idx.push(a,b+1,b,a,a+1,b+1);}
  geo.setAttribute('position',new T3.Float32BufferAttribute(new Float32Array(BW_N*BW_R*3),3).setUsage(T3.DynamicDrawUsage));geo.setAttribute('uv',new T3.Float32BufferAttribute(uv,2).setUsage(T3.DynamicDrawUsage));geo.setIndex(idx);
  geo.setAttribute('normal',new T3.Float32BufferAttribute(new Float32Array(BW_N*BW_R*3),3).setUsage(T3.DynamicDrawUsage));
  geo.setAttribute('color',new T3.Float32BufferAttribute(new Float32Array(BW_N*BW_R*4).fill(1),4).setUsage(T3.DynamicDrawUsage));
  const m=new T3.Mesh(geo,bowWaveMat);m.frustumCulled=false;m.visible=false;m.userData.sd=sd;m.layers.set(1);scene3.add(m);return m;};
const bowWave=[-1,1].map(makeWaveSheet),quarterWave=[-1,1].map(makeWaveSheet);
function refreshWaveSheet(m){
  const g=m.geometry;
  g.attributes.position.needsUpdate=g.attributes.uv.needsUpdate=g.attributes.color.needsUpdate=true;
  g.computeVertexNormals();
}
/* Wake ribbons. The yacht's recent track (four samples a second, about half a minute) carries the transom wake and the
   four thin Kelvin lines that peel off the bow shoulders and the stern quarters at about 19.5 degrees. Each is a strip
   laid on the sea; its foam texture is pinned to the water by the distance run, so the white water stays where it was
   left while she sails on, and the lines curve with her track through a turn. Five strips, one draw call. */
const TR_N=120,TR_DT=.25,TR_STRIPS=5,trail=[];let trAcc=0,trOdo=0,crestOdo=0;
const wakeRidgeFootprint=new T3.Vector4();
let wakeRidgesVisible=false;
/* The trail texture varies the foam over broad patches. The trail shader breaks up the wash, and the sea shader
   resolves the smaller lace and bubbles in world space. */
const trailTex=new T3.CanvasTexture((()=>{const w=512,h=64,c=document.createElement('canvas');c.width=w;c.height=h;const g=c.getContext('2d');
  g.fillStyle='rgba(255,255,255,.55)';g.fillRect(0,0,w,h);
  for(let i=0;i<46;i++){const x=Math.random()*w,y=h*(.2+.6*Math.random()),rx=30+Math.random()*90,ry=h*(.12+.25*Math.random()),a=(Math.random()<.45?-1:1)*(.12+.3*Math.random());
    for(const ox of [0,-w,w]){const rg=g.createRadialGradient(0,0,0,0,0,1);rg.addColorStop(0,`rgba(255,255,255,${Math.abs(a)})`);rg.addColorStop(1,'rgba(255,255,255,0)');
      g.save();g.translate(x+ox,y);g.scale(rx,ry);g.globalCompositeOperation=a<0?'destination-out':'source-over';g.fillStyle=rg;g.fillRect(-1,-1,2,2);g.restore();}}
  g.globalCompositeOperation='destination-in';const vg=g.createLinearGradient(0,0,0,h);vg.addColorStop(0,'rgba(0,0,0,0)');vg.addColorStop(.28,'rgba(0,0,0,.85)');vg.addColorStop(.5,'rgba(0,0,0,1)');vg.addColorStop(.72,'rgba(0,0,0,.85)');vg.addColorStop(1,'rgba(0,0,0,0)');g.fillStyle=vg;g.fillRect(0,0,w,h);return c;})());
trailTex.wrapS=1000;trailTex.colorSpace=T3.SRGBColorSpace;
const trailMesh=(()=>{const n=TR_STRIPS*TR_N*2,g=new T3.BufferGeometry(),idx=[];
  g.setAttribute('position',new T3.Float32BufferAttribute(new Float32Array(n*3),3).setUsage(T3.DynamicDrawUsage));
  g.setAttribute('uv',new T3.Float32BufferAttribute(new Float32Array(n*2),2).setUsage(T3.DynamicDrawUsage));
  g.setAttribute('color',new T3.Float32BufferAttribute(new Float32Array(n*4),4).setUsage(T3.DynamicDrawUsage));
  g.setAttribute('aWakeRidge',new T3.Float32BufferAttribute(new Float32Array(n*4),4).setUsage(T3.DynamicDrawUsage));
  // One index prefix covers the populated track across all five strips.
  for(let i=0;i<TR_N-1;i++)for(let s2=0;s2<TR_STRIPS;s2++){const a=(s2*TR_N+i)*2;idx.push(a,a+2,a+1,a+1,a+2,a+3);}
  g.setIndex(idx);g.setDrawRange(0,0);
  const m=new T3.Mesh(g);m.visible=false;return m;})(); /* Shared geometry for the foam and wake-height passes. */
function resetTrail(){
  trail.length=0;trAcc=0;crestOdo=0;U.uSternTrackN.value=0;
  trailMesh.geometry.setDrawRange(0,0);
  wakeRidgesVisible=false;U.uWakeRidgeArea.value.w=0;
  if(typeof trailFoam!=='undefined')trailFoam.visible=false;
}
function updateSternTrack(head){
  const sc=clamp(SL,.35,1.6),pad=BEAM*.76;
  const release=waterHull.stern-.075*SL;
  let count=0,minX=Infinity,minZ=Infinity,maxX=-Infinity,maxZ=-Infinity;
  for(let i=0;i<trail.length&&count<STERN_TRACK_N;i++){
    const q=i===0?head:trail[i],age=T-q.t;
    if(age>7.5)break;
    const x=q.x+release*Math.cos(q.sternPsi),z=q.y+release*Math.sin(q.sternPsi);
    if(count>0){
      const previous=sternTrack[count-1],step=Math.hypot(x-previous.x,z-previous.y);
      if(step<.065)continue;
    }
    const phase=head.crestOdo-q.crestOdo;
    const weight=q.sternHeight*(1-ssm(4,7.5,age));
    sternTrackBank[count]=q.sternBank;
    sternTrack[count++].set(x,z,phase,weight);
    minX=Math.min(minX,x);minZ=Math.min(minZ,z);maxX=Math.max(maxX,x);maxZ=Math.max(maxZ,z);
    if(phase>26.5*sc)break;
  }
  U.uSternTrackN.value=count;
  if(count>1)U.uSternTrackBox.value.set(minX-pad,minZ-pad,maxX+pad,maxZ+pad);
}
function updateTrail(dt){
  const on=(state==='play'||state==='menu')&&!S.passing;if(!on){resetTrail();return;}
  const u=S.u,k=S.washK||0,sc=clamp(SL,.35,1.6);
  const wakeK=(.16+.84*k)*ssm(1.3,3.7,u);
  const lifted=ssm(6.1,9.4,u),driven=(.19+.42*ssm(2.4,7.6,u)+.18*lifted)*sc;
  const sternHeight=Math.min((.78+.16*lifted)*sc,driven+.67*U.uStern.value.y)*ssm(1.1,4.4,u);
  const advance=Math.max(0,u)*dt,sternBank=S.stBank||0;
  // Integrate one wake phase along the run. Higher speed stretches the new
  // crests along the track without snapping the existing ones to a new spacing.
  const spacing=.78+.22*ssm(1.2,6,u)+.24*lifted;
  trOdo+=advance;crestOdo+=advance/spacing;trAcc+=dt;
  {const a=1-Math.exp(-dt/2.5);if(!trail.length||!Number.isFinite(S.trPsi)||!Number.isFinite(S.trU)){S.trPsi=S.psi;S.trU=u;}S.trPsi+=Math.atan2(Math.sin(S.psi-S.trPsi),Math.cos(S.psi-S.trPsi))*a;S.trU+=(u-S.trU)*a;}
  if(trAcc>=TR_DT||!trail.length){trAcc%=TR_DT;trail.unshift({x:S.x,y:S.y,psi:S.trPsi,sternPsi:S.psi,u:S.trU,k,wakeK,sternHeight,sternBank,odo:trOdo,crestOdo,t:T});if(trail.length>TR_N)trail.pop();}
  if(trail.length>1&&Math.hypot(trail[0].x-trail[1].x,trail[0].y-trail[1].y)>40){resetTrail();return;} /* a restart or mission skip moved her */
  const head={x:own.position.x,y:own.position.z,psi:RP,sternPsi:RP,u,k,wakeK,sternHeight,sternBank,odo:trOdo,crestOdo,t:T};
  updateSternTrack(head);
  const g=trailMesh.geometry,samples=trail.length;
  // A quiet hull still records its recent track. Only visible wake needs a ribbon.
  trailFoam.visible=samples>1&&(k>0||wakeK>0||trail.some(q=>q.k>0||q.wakeK>0));
  if(!trailFoam.visible){g.setDrawRange(0,0);wakeRidgesVisible=false;return;}
  g.setDrawRange(0,(samples-1)*TR_STRIPS*6);
  const P=g.attributes.position.array,UV=g.attributes.uv.array,C=g.attributes.color.array;
  const A=g.attributes.aWakeRidge.array,life=TR_N*TR_DT,widthScale=Math.sqrt(SL);
  let minX=Infinity,minZ=Infinity,maxX=-Infinity,maxZ=-Infinity;
  const texLen=52*Math.max(.6,SL); /* long, so its slow swells never read as a repeat */
  /* strip 0: the wake, from the transom; strips 1-4: Kelvin lines from each bow shoulder and stern quarter */
  const bowStart=waterHull.bow-.08*LEN,quarterStart=waterHull.stern+.025*LEN;
  const bowHalf=wetBeam(bowStart)+.06,quarterHalf=wetBeam(quarterStart)+.06;
  const defs=[[waterHull.stern-.075*SL,0,0,1],[bowStart,bowHalf,-1,0],[bowStart,bowHalf,1,0],
    [quarterStart,quarterHalf,-1,0],[quarterStart,quarterHalf,1,0]];
  for(let s2=0;s2<TR_STRIPS;s2++){const [ax,bz,sd,wake]=defs[s2];
    const sternQuarter=s2>=3;
    const sternFoam=wake ? 1 : sternQuarter ? .42 : 0;
    for(let i=0;i<samples;i++){const q=i===0?head:trail[i],tau=T-q.t;
      // The wash starts where the transom was at each sample, even as the yacht swings through a turn.
      const cs=Math.cos(q.sternPsi),sn=Math.sin(q.sternPsi);
      // The fresh Kelvin arms spread at their original angle, then slow into
      // an outward drift that continues until the foam has faded.
      const spreadTime=.78*7*(1-Math.exp(-tau/7))+.22*tau;
      const drift=wake?0:sd*Math.max(0,q.u)*.354*spreadTime;
      const travel=wake?(head.crestOdo-q.crestOdo)/sc:0;
      const shoulderWidth=sternQuarter ? .40+.029*tau : .45+.04*tau;
      const hw=wake?BEAM*(.145+.30*ssm(1,22,travel)+.19*ssm(.3,10.5,tau)):shoulderWidth*widthScale;
      const birth=wake?.38:0,fade=Math.pow(Math.max(0,1-tau/life),wake?1.9:2)*(birth+(1-birth)*ssm(0,.62,tau));
      // Rotate the release point with the hull, then let the shed crest follow the smoothed wake direction.
      const cx=q.x+ax*cs-sd*bz*sn-drift*Math.sin(q.psi),cy=q.y+ax*sn+sd*bz*cs+drift*Math.cos(q.psi);
      const al=fade*(wake?.86*q.wakeK:(sternQuarter ? .72 : 1.15)*q.k),o=(s2*TR_N+i)*2;
      // The white trace sits on the crest. Extend the water profile out beyond the foam on each side.
      const extraWidth=wake?0:Math.max(2.3*widthScale,hw*3.25)-hw;
      const crest=wake?0:(sternQuarter?.30:.43)*sc*q.k*ssm(2.2,5.8,q.u)*fade*ssm(.45,1.4,tau)*(1-ssm(8,18,tau));
      for(let e=0;e<2;e++){const sg=e?1:-1,px=cx-sg*hw*sn,pz=cy+sg*hw*cs,v=o+e;
        P[v*3]=px;P[v*3+1]=0;P[v*3+2]=pz;UV[v*2]=(q.odo+(wake?0:s2*37))/texLen;UV[v*2+1]=e;
        C[v*4]=sternFoam;C[v*4+1]=Math.min(1,tau/30);C[v*4+2]=travel;C[v*4+3]=al;
        const edgeX=-sg*extraWidth*sn,edgeZ=sg*extraWidth*cs;
        A[v*4]=edgeX;A[v*4+1]=edgeZ;A[v*4+2]=crest;A[v*4+3]=sd;
        if(crest>.002){
          minX=Math.min(minX,px+edgeX);minZ=Math.min(minZ,pz+edgeZ);
          maxX=Math.max(maxX,px+edgeX);maxZ=Math.max(maxZ,pz+edgeZ);
        }
      }
    }
  }
  wakeRidgesVisible=minX<Infinity;
  if(wakeRidgesVisible)wakeRidgeFootprint.set(minX-5,minZ-5,maxX+5,maxZ+5);
  g.attributes.position.needsUpdate=g.attributes.uv.needsUpdate=g.attributes.color.needsUpdate=g.attributes.aWakeRidge.needsUpdate=true;
}
// Offsets in crest heights: fore and aft, across, and up. The crest stands about a third of the way out.
const BW_SEC=[
  [0,0,-.045],[0,.045,.20],[.004,.10,.45],[.01,.175,.70],[.018,.26,.90],[.02,.36,1],
  [.01,.48,.97],[-.01,.61,.81],[-.04,.76,.59],[-.08,.91,.34],[-.14,1.08,.12],[-.21,1.28,-.07],
];
/* what the bow pushed up, recorded over the last few seconds; each point down the sheet shows the push from the moment
   that water passed the stem, so a surge rides aft at the speed of the water and spreads out as it goes */
const BW_HZ=30,bwHist=new Float32Array(150);let bwHi=0,bwAcc=0;
const BOW_WASH=1.8; /* strength of the white water climbing the bow: height, reach and mist all scale with it */
// Reuse the cross-section scratch space for both bow sides and both quarters.
const bwX=new Float64Array(BW_R),bwZ=new Float64Array(BW_R),bwAcross=new Float64Array(BW_R);
const flowGauss=(x,z)=>Math.exp(-x*x-z*z);
function sampledWaterBeam(x){
  const outline=U.uWaterHull.value,widths=U.uWaterHullWidths.value;
  const station=clamp((x-outline.x)*outline.z,0,63),i=Math.min(62,Math.floor(station));
  return widths[i]+(widths[i+1]-widths[i])*(station-i);
}
/* Matches sternCrestDrop in the sea shader. Keep a smooth limit for extreme spray. */
function sternCrestDrop(excess,scale){
  const crest=Math.max(0,excess-.065*scale),limit=1.55*scale,knee=.30*scale;
  const blend=Math.max(0,1-Math.abs(crest-limit)/knee);
  return (Math.min(crest,limit)-.25*knee*blend*blend)*ssm(0,.16*scale,crest);
}
function sternMound(along,span,peakX,peakZ,radiusX,radiusZ){
  const dome=Math.max(0,1-((along-peakX)/radiusX)**2-((span-peakZ)/radiusZ)**2);
  return dome*dome;
}
function sternTrackH(x,z,beam,scale){
  const count=U.uSternTrackN.value,box=U.uSternTrackBox.value;
  if(count<2||x<box.x||z<box.y||x>box.z||z>box.w)return 0;
  let closest=1e5,along=0,span=0,strength=0,overrun=0,bank=0;
  for(let i=1;i<count;i++){
    const a=sternTrack[i-1],b=sternTrack[i],ex=b.x-a.x,ez=b.y-a.y,dx=x-a.x,dz=z-a.y;
    const rr=ex*ex+ez*ez,raw=(dx*ex+dz*ez)/rr,t=clamp(raw,0,1),d2=(dx-t*ex)**2+(dz-t*ez)**2;
    if(d2<closest){
      const length=Math.sqrt(rr);
      closest=d2;along=(a.z+t*(b.z-a.z))/scale;strength=a.w+t*(b.w-a.w);
      span=(ex*dz-ez*dx)/(length*beam);overrun=(raw-t)*length;
      bank=sternTrackBank[i-1]+t*(sternTrackBank[i]-sternTrackBank[i-1]);
    }
  }
  if(along<2.65||along>28.1||Math.abs(span)>1.45||strength<=0)return 0;
  const travel=along-.83*span*span+1.1*bank*span;
  // Keep these lobes in step with the sea shader. The first crest lifts in
  // the middle and curls into two little shoulders before the train opens.
  const profile=sternMound(travel,span,6.15,.035,3.25,.76)
    +.17*sternMound(travel,span,5,-.38,2.15,.34)+.17*sternMound(travel,span,5.65,.39,2.10,.33)
    +.66*sternMound(travel,span,13.35,-.12,4,1.0)+.38*sternMound(travel,span,21.5,.14,4.35,1.22)
    -.205*sternMound(travel,span,9.72,-.04,2.22,.77)-.107*sternMound(travel,span,17.62,.085,2.65,.89);
  const fade=Math.max(0,1-(overrun/(2.8*scale))**2)**2;
  return strength*fade*profile*(1+bank*span);
}
/* Same hull displacement as the sea shader, for sheets, spray and the outlets at the waterline. */
function sternSea(x,z){
  let y=waveH(x,z);
  const P=U.uHullPl.value;
  if(P.w<.5)return y;
  const ship=U.uShip.value,hull=U.uHull.value,L=hull.x,B=hull.y,dx=x-ship.x,dz=z-ship.y;
  if(dx*dx+dz*dz>L*L*36)return y;
  const lx=dx*ship.z+dz*ship.w,ly=-dx*ship.w+dz*ship.z,span=Math.abs(ly),sc=clamp(L/25,.35,1.6);
  const {stern,bow}=waterHull,u=hull.z,v=hull.w,back=u<0?lx-stern:bow-lx,aft=stern-lx;
  y+=Math.min(.5,.03*u*u)*sc*flowGauss((back+1)/(4.5*sc),ly/(B*1.6));
  if(Math.abs(v)>.001&&Math.abs(lx)<1.1*L&&span<B+10*sc){
    const side=Math.sign(v)*(sampledWaterBeam(lx)+1.2*sc);
    y+=Math.min(.3,.45*v*v)*sc*flowGauss((ly-side)/(2.2*sc),0)*(1-ssm(L*.6,L*1.1,Math.abs(lx)));
  }
  if(u>.7&&lx<=-.38*L&&lx>=stern-8*sc&&span<=B*2.6){
    const run=ssm(.7,2.5,u),width=sampledWaterBeam(lx);
    y+=U.uQuarter.value*run*Math.min(.2,.009*u*u)*sc*flowGauss((lx-stern-L*.17)/(4.6*sc),(span-width-.48*sc)/(1.25*sc));
  }
  if(u<0)y-=Math.min(.22,.012*u*u)*sc*flowGauss((lx-bow-3*sc)/(6.5*sc),ly/(B*.95));

  const way=U.uStern.value.x,excess=y-(P.x+P.y*lx+P.z*ly);
  if(way>0&&excess>.065*sc&&lx<=-.34*L&&lx>=stern-2.65*sc&&span<=B+2.65*sc){
    const rim=Math.max(span-sampledWaterBeam(lx),aft);
    const contact=(1-ssm(-.68*L,-.34*L,lx))*(1-ssm(0,2.65*sc,rim));
    y-=way*sternCrestDrop(excess,sc)*contact;
  }
  const distance=aft/sc,lateral=span/B;
  const flat=way*ssm(.015,.5,distance)*(1-ssm(2.15,4.6,distance+.9*lateral*lateral))*(1-ssm(.51,.99,lateral));
  const dip=.09*sc*ssm(1.7,2.7,distance)*(1-ssm(2.7,4.4,distance))*(1-ssm(.18,.65,lateral));
  const level=clamp(P.x+stern*P.y+.30*P.z*ly-dip-y,-.80*sc,.80*sc)*flat*.93;
  return y+level+(1-flat)*sternTrackH(x,z,B,sc);
}
function bwSlice(arr,ua,i,x,sd,hp,out,spread,u,c,sn,ox,oz,ca,fa,pose,isBow=false){
  const zb=sd*wetBeam(x);
  const rootX=ox+x*c-zb*sn,rootZ=oz+x*sn+zb*c;
  const rootHeight=sternSea(rootX,rootZ);
  const shoulder=2,crest=5,face=7,skirt=9,end=BW_R-1,outer=BW_SEC[end][1];
  for(let r=0;r<BW_R;r++){
    const [along,across,up]=BW_SEC[r],dx=x+along*hp;
    const reach=across*hp*out+spread*(across/outer)**2;
    bwAcross[r]=reach;
    if(isBow&&r>crest){
      // Continue away from the crest. Projecting the falling skirt onto
      // the narrowing flare again can fold it back over the visible face.
      const along=dx-(x+BW_SEC[crest][0]*hp),clear=sd*(reach-bwAcross[crest]);
      bwX[r]=bwX[crest]+along*c-clear*sn;
      bwZ[r]=bwZ[crest]+along*sn+clear*c;
      continue;
    }
    // Resolve the plating at the water's height, then apply the yacht's pitch and heel.
    const m=pose,half=wetBeam(dx),z=sd*(half+reach+.035);
    const y=(rootHeight+hp*up-m[13]-m[1]*dx-m[9]*z)/m[5];
    const section=y<0?waterHull.lower:waterHull.upper,sectionY=y<0?waterHull.lowerY:waterHull.upperY;
    const station=(dx-waterHull.stern)/(waterHull.bow-waterHull.stern);
    const sectionX=section.stern+station*(section.bow-section.stern);
    const blend=clamp(y/sectionY,0,1),hullX=dx+(sectionX-dx)*blend;
    const dz=z+sd*(section.halfWidth(sectionX)-half)*blend;
    bwX[r]=m[12]+m[0]*hullX+m[4]*y+m[8]*dz;
    bwZ[r]=m[14]+m[2]*hullX+m[6]*y+m[10]*dz;
    if(isBow&&r>0){
      // Keep the curl on its own fore-and-aft station. Separate height
      // sections of a raked stem can otherwise shear adjacent rows across
      // one another, even while their outboard clearances are increasing.
      const skew=(bwX[r]-bwX[0])*c+(bwZ[r]-bwZ[0])*sn-along*hp;
      bwX[r]-=c*skew;bwZ[r]-=sn*skew;
      const outwards=sd*((bwZ[r]-bwZ[r-1])*c-(bwX[r]-bwX[r-1])*sn);
      const gap=(reach-bwAcross[r-1])*.5-outwards;
      if(gap>0){bwX[r]-=sn*sd*gap;bwZ[r]+=c*sd*gap;}
    }
  }
  const rootMoved=Math.abs(bwX[0]-rootX)+Math.abs(bwZ[0]-rootZ)>.10;
  const h0=rootMoved?sternSea(bwX[0],bwZ[0]):rootHeight;
  const hc=sternSea(bwX[crest],bwZ[crest]),he=sternSea(bwX[end],bwZ[end]);
  const width=bwAcross[end]-bwAcross[crest];
  const hs=(isBow?width>1.3:width>2.4&&U.uLow.value<.5)?sternSea(bwX[skirt],bwZ[skirt]):
    hc+(he-hc)*(bwAcross[skirt]-bwAcross[crest])/Math.max(.001,width);
  // Sample both faces of the curl. A single chord between the root, crest
  // and skirt can drop the film through a passing wave.
  const sampleFace=isBow&&bwAcross[skirt]-bwAcross[crest]>1.2;
  let from=0,to=isBow?shoulder:crest,low=h0,high=isBow?sternSea(bwX[shoulder],bwZ[shoulder]):hc;
  for(let r=0;r<BW_R;r++){
    if(isBow&&r===shoulder+1){from=shoulder;to=crest;low=high;high=hc;}
    if(r===crest+1){from=crest;to=sampleFace?face:skirt;low=hc;high=sampleFace?sternSea(bwX[face],bwZ[face]):hs;}
    if(sampleFace&&r===face+1){from=face;to=skirt;low=high;high=hs;}
    if(r===skirt+1){from=skirt;to=end;low=hs;high=he;}
    const t=clamp((bwAcross[r]-bwAcross[from])/Math.max(.001,bwAcross[to]-bwAcross[from]),0,1);
    const v=i*BW_R+r,o=v*3;
    const lift=BW_SEC[r][2]*hp-(r===end?.045:0);
    const edge=r/(BW_R-1);
    // Keep a slim clearance above the independently triangulated sea under
    // the translucent face. Let the two surfaces meet in the faded border.
    const clearance=isBow?.10*ssm(0,.20,edge)*(1-ssm(.64,.92,edge))*ssm(0,.24,hp):0;
    const surface=isBow&&r===end-1&&bwAcross[end]-bwAcross[skirt]>1
      ?sternSea(bwX[r],bwZ[r]):low+(high-low)*t;
    arr[o]=bwX[r];
    arr[o+1]=surface+lift+clearance;
    arr[o+2]=bwZ[r];
    ua[v*2]=u;
    ca[v*4]=isBow?lift+clearance:1;
    ca[v*4+3]=fa;
  }
}
const lampP=new T3.Mesh(new T3.SphereGeometry(.28,8,6),new T3.MeshBasicMaterial({color:0xff4030}));
const lampS=new T3.Mesh(new T3.SphereGeometry(.28,8,6),new T3.MeshBasicMaterial({color:0x30ff80}));own.add(lampP,lampS);
const lampM=new T3.Mesh(new T3.SphereGeometry(.22,8,6),new T3.MeshBasicMaterial({color:0xfff6e0})),lampA=lampM.clone();own.add(lampM,lampA);
const glowTex=new T3.CanvasTexture(sprite((g,n)=>{const r=g.createRadialGradient(n/2,n/2,0,n/2,n/2,n/2);r.addColorStop(0,'rgba(255,255,255,1)');r.addColorStop(.25,'rgba(255,255,255,.5)');r.addColorStop(1,'rgba(255,255,255,0)');g.fillStyle=r;g.fillRect(0,0,n,n);}));
const navGlow=[[lampP,0xff4030],[lampS,0x30ff80],[lampM,0xfff3d8],[lampA,0xfff3d8]].map(([l,c])=>{const g=new T3.Sprite(new T3.SpriteMaterial({map:glowTex,color:c,transparent:true,depthWrite:false,blending:T3.AdditiveBlending,opacity:0}));g.scale.set(1.3,1.3,1);l.add(g);return g;});
const anchMast=new T3.Group();{const pole=new T3.Mesh(new T3.CylinderGeometry(.06,.08,3,6).translate(0,1.5,0),new T3.MeshStandardMaterial({color:col('#c3ccd2'),roughness:.5}));anchMast.add(pole);}
const anchLamp=new T3.Mesh(new T3.SphereGeometry(.2,8,6),new T3.MeshBasicMaterial({color:0xffffff}));anchLamp.position.y=3.1;
{const g=new T3.Sprite(new T3.SpriteMaterial({map:glowTex,color:0xfff8e8,transparent:true,depthWrite:false,blending:T3.AdditiveBlending,opacity:.6}));g.scale.set(1.8,1.8,1);anchLamp.add(g);}
anchMast.add(anchLamp);anchMast.visible=false;own.add(anchMast);
const ownGlass=new T3.MeshStandardMaterial({color:col('#0c1821'),roughness:.12,metalness:.05,emissive:col('#1c2633'),side:T3.DoubleSide}),discoL=new T3.PointLight(0xffffff,0,110);discoL.position.set(0,9,0);own.add(discoL);
ownGlass.name='Yacht tinted glass';sharedMaterials.add(ownGlass);
// Point lights now use inverse-square attenuation. Calibrate the accent around the deck, 6 m away.
const PARTY_LIGHT_SCALE=LIGHT_SCALE*6*6;
const fenderG=new T3.Group();own.add(fenderG);
const fendMat=[0,1].map(()=>new T3.MeshStandardMaterial({color:col('#20262b'),roughness:.6,emissive:new T3.Color(0,0,0)})),fendRed=new T3.MeshBasicMaterial({color:0xff2a1a});
const fenderLineMaterial=M('#303a40',.89);
const GOW_STOWED_ANCHOR_SCALE=.34,GOW_STOWED_ANCHOR_TILT=.394;
const ANCHOR_EYE_Y=1.15,anchorEye=new T3.Group();anchorEye.name='anchor-eye';anchorEye.position.y=ANCHOR_EYE_Y;
const anchorM=new T3.Group();{const am=M('#3a4148',.35); // stockless (hall-type) anchor: shank into the hawse, flat crown and flukes against the hull
  const sh=new T3.Mesh(new T3.BoxGeometry(.2,1.5,.16),am);sh.position.y=.45;
  const cr=new T3.Mesh(new T3.BoxGeometry(.95,.3,.2),am);cr.position.y=-.32;
  const f1=new T3.Mesh(new T3.BoxGeometry(.3,.85,.14),am);f1.position.set(-.34,-.68,0);f1.rotation.z=-.22;
  const f2=new T3.Mesh(new T3.BoxGeometry(.3,.85,.14),am);f2.position.set(.34,-.68,0);f2.rotation.z=.22;
  const sh2=new T3.Mesh(new T3.BoxGeometry(.5,.12,.16),am);sh2.position.y=ANCHOR_EYE_Y;
  anchorM.add(sh,cr,f1,f2,sh2,anchorEye);}own.add(anchorM);const anchorM2=anchorM.clone();own.add(anchorM2);
const anchorModels=[anchorM,anchorM2],anchorEyes=[anchorEye,anchorM2.getObjectByName('anchor-eye')],anchorHawse=[new T3.Group(),new T3.Group()];own.add(...anchorHawse);
let ownModel=null,ownModelImported=false,deckY=3.38;
function fairleadChock(){
  const shape=rrShape(-.50,-.235,1,.47,.20);
  shape.holes.push(rrShape(-.36,-.145,.72,.29,.13));
  // The open mouth is behind the rope origin. Its lower flange sits on the deck edge.
  const throat=new T3.ExtrudeGeometry(shape,{depth:.14,bevelEnabled:true,bevelThickness:.025,bevelSize:.026,bevelSegments:2,curveSegments:7}).translate(0,0,-.19);
  const foot=new T3.BoxGeometry(1.02,.05,.31).translate(0,-.228,-.16);
  const body=mergeGeometries([throat,foot]);
  throat.dispose();foot.dispose();
  return body;
}
function fitFairleads(group,model){
  if(group.userData.fairleads)return;
  const fittings=[],hasQuarterFittings=group.userData.aftQuarterFairleads;
  let chock;
  const size=model?Math.min(1.45,Math.sqrt(SL)):1;
  const add=(station,side,aft,point,yaw,draw=true,throatLength=0)=>{
    const exit=new T3.Group();exit.name='Mooring fairlead exit';exit.position.set(...point);
    if(draw&&yaw!=null){
      const fitting=new T3.Mesh(chock??=fairleadChock(),M('#929a9e',.35));fitting.name='Mooring fairlead';
      fitting.rotation.y=yaw;fitting.scale.setScalar(size);exit.add(fitting);
    }
    const throat=throatLength?new T3.Vector3(Math.sin(yaw),0,Math.cos(yaw)).multiplyScalar(throatLength):null;
    const fitting={station,side,aft,exit,throat,radius:draw?.10*size:.025};
    group.add(exit);fittings.push(fitting);
    return fitting;
  };
  for(const side of [-1,1]){
    for(const station of FAIRLEAD_STATIONS){
      const stern=station===-24;
      if(!model){
        const quarter=stern&&hasQuarterFittings;
        const x=quarter?STOCK_QUARTER:stern?FAIRLEAD_AFT:station;
        const fitting=add(station,side,false,stockFairlead(x,side,1,1),null,!quarter);
        // Alongside and stern-to ropes share the same physical fairlead.
        if(quarter){
          fitting.throat=new T3.Vector3(0,0,side*.12*SB);
          fittings.push({...fitting,aft:true});
        }
        continue;
      }
      const built=stern&&model.sternFairlead?.[side>0?1:0];
      if(built){add(station,side,false,built,side<0?Math.PI:0,false,.8);continue;}
      const x=station*SL,edge=Math.max(model.deckEdge(x),model.flare.halfWidth(x));
      const deck=model.deckHeight(x,side*Math.max(0,edge-.48))??model.deckHeight(x)??1.45;
      const slope=(model.deckEdge(x+.3)-model.deckEdge(x-.3))/.6;
      add(station,side,false,[x,deck+.23*size,side*(edge+.14*size)],Math.atan2(-slope,side),true,stern?.54:0);
    }
    if(model){
      const aft=waterHull.stern+.16*size,edge=Math.max(model.deckEdge(aft),model.waterline.halfWidth(aft));
      const z=side*edge*.68,deck=model.deckHeight(aft,z)??model.deckHeight(aft+.75,z)??.70;
      add(-24,side,true,[waterHull.stern-.16*size,deck+.23*size,z],-Math.PI/2);
    }else if(!hasQuarterFittings){
      const y=2.60;
      add(-24,side,true,[rakeX(-25,y)-.16,y,side*3.15],-Math.PI/2);
    }
  }
  group.userData.fairleads=fittings;
}
function buildOwn(){
  const model=previewHull(),hs=SL,proportions=standardYachtProportions(shipId);
  if(ownModel){
    yachtLighting.attach(null);
    if(ownModelImported)ownModel.removeFromParent();
    else disposeTransientGroup(ownModel);
  }
  ownModelImported=Boolean(model);
  if(model) ownModel=model.group;
  else{
    ownModel=shipId==='gow'?makeGow():makeYacht(OWN,proportions?LEN:50,false,true,proportions,BEAM);
    ownModel.scale.set(SL,hs,SB);
    const tunnels=SHIPS[shipId].tunnels;
    if(tunnels)stockTunnelOutlets=addStockTunnels(ownModel,tunnels);
  }
  setWaterHull(model);
  const finStation=-LEN*.055,finSpan=BEAM*.18;
  const finRoot=waterHull.lower.halfWidth(finStation)-finSpan*.12;
  stabiliserFins.forEach((fin,i)=>{
    const side=i===0?-1:1,pocket=model?.stabiliserPockets?.[i];
    if(pocket)fin.position.set(pocket[0],pocket[1],pocket[2]-side*finSpan*.12);
    else fin.position.set(finStation,waterHull.lowerY,side*finRoot);
    fin.scale.x=LEN*.042;
    fin.scale.y=Math.sqrt(hs);
    fin.visible=false;
  });
  fitFairleads(ownModel,model);
  yachtLighting.attach(ownModel);
  shadowBounds.setFromObject(ownModel).getCenter(shadowCenter);
  shadowRadius=.5*shadowBounds.getSize(shadowSize).length()+1;
  ownModel.traverse(mesh=>{
    if(!mesh.isMesh) return;
    const surfaces=Array.isArray(mesh.material)?mesh.material:[mesh.material];
    mesh.castShadow=mesh.receiveShadow=surfaces.some(surface=>surface.isMeshStandardMaterial&&!surface.transparent);
  });
  own.add(ownModel);deckY=3.38*hs;
  crew.forEach(f=>{
    f.scale.setScalar(model?.group ? .82 : .7);f.visible=true;f.rotation.set(0,0,0);
    if(model&&!f.userData.deckhand){
      f.userData.deckhand=makeGowDeckhand();
      f.add(f.userData.deckhand);
    }
    const deckhand=f.userData.deckhand;
    for(const part of f.children)part.visible=model?part===deckhand:part!==deckhand;
  });
  setAftCrew();
  for(const anchor of anchorModels)anchor.visible=true;
  lampP.scale.setScalar(1);lampS.scale.setScalar(1);lampM.scale.setScalar(1);lampA.scale.setScalar(1);
  if(model){
    for(const [lamp,side] of [[lampP,-1],[lampS,1]])lamp.position.set(...(model.sidelights?.(side)??model.point(11.445,10.57,side*5.529)));
    lampM.position.set(...model.mastheadLight);
    lampA.position.set(...(model.sternlight??model.point(-38.28,3.29,0)));lampA.scale.setScalar(.68);
    for(const [eye,side] of [[anchorHawse[0],-1],[anchorHawse[1],1]]){
      eye.position.set(...model.hawsePoint(side));eye.position.z+=side*.07;
      const {x}=eye.position,section=model.hawseSection;
      const slope=(section.halfWidth(x+.25)-section.halfWidth(x-.25))/.5;
      eye.userData.yaw=-side*Math.atan(slope);
    }
    anchMast.position.set(...model.anchorPoleMount);
  }else{
    const mounts=ownModel.userData.standardYacht?.runningLights;
    const fp=mounts?.side??formPoint(13,6.3,3.9),lightAcross=fp[2]*SB;
    lampP.position.set(fp[0]*SL,fp[1]*hs,-lightAcross);lampS.position.set(fp[0]*SL,fp[1]*hs,lightAcross);
    const hx=rakeX(hawseSocketX,hawseSocketY)*SL,hy=hawseSocketY*hs,hz=hawseSocketZ*SB;
    anchorHawse[0].position.set(hx,hy,-hz);anchorHawse[1].position.set(hx,hy,hz);
    anchorHawse[0].userData.yaw=-HAWSE.yaw;anchorHawse[1].userData.yaw=HAWSE.yaw;
    const fm=mounts?.mast??formPoint(2.6,11.75,0),fa=mounts?.stern??formPoint(-17.15,5.95,0),ap=mounts?.anchor??[-8,10.65];
    lampM.position.set(fm[0]*SL,fm[1]*hs,0);lampA.position.set(fa[0]*SL,fa[1]*hs,0);
    anchMast.position.set(ap[0]*SL,ap[1]*hs,0);
  }
  anchorGear.sockets=anchorHawse.map(({position:{x,z}})=>[x,z]);
  anchMast.scale.x=anchMast.scale.z=1;
  while(fenderG.children.length){const ch=fenderG.children[0];fenderG.remove(ch);ch.traverse(part=>part.geometry?.dispose());}
  const stations=fenderStations();
  stations.forEach((fx,i)=>{
    for(const side of [-1,1]){
      const radius=fenderRadius(i),ball=i===GOW_FENDX.length-1,length=ball?2*radius:FEND_LENGTH*Math.sqrt(SL);
      const geo=ball?new T3.SphereGeometry(radius,18,12):new T3.CylinderGeometry(radius,radius,length,12);
      const fender=new T3.Mesh(geo,fendMat[side>0?1:0]);
      let x=fx*LEN/2, z=side*BEAM*.5*(fx<-.7?.95:1)+side*radius*.95;
      if(model){
        const width=model.flare.halfWidth(x),slope=(model.flare.halfWidth(x+.25)-model.flare.halfWidth(x-.25))/.5;
        // The sphere touches the flare above its centre at the bow shoulder.
        const standOff=radius*(ball?.70:.95)/Math.hypot(1,slope);
        z=side*(width+standOff);x-=slope*standOff;
      }
      fender.name=(ball?'Bow ball fender':'Cylindrical fender')+` ${i+1} ${side<0?'port':'starboard'}`;
      fender.position.set(x,length/2+.12,z);fender.userData.b=fender.position.clone();fenderG.add(fender);
      if(model){
        const tieZ=side*Math.max(0,model.deckEdge(x)-.10),height=model.deckHeight(x,tieZ);
        if(height!==null){
          const start=new T3.Vector3(0,length/2-.02,0);
          const end=new T3.Vector3(0,height+.22-fender.position.y,tieZ-z);
          const fall=end.clone().sub(start),rope=new T3.Mesh(new T3.CylinderGeometry(.025,.025,fall.length(),5),fenderLineMaterial);
          rope.position.copy(start).lerp(end,.5);
          rope.quaternion.setFromUnitVectors(new T3.Vector3(0,1,0),fall.normalize());
          fender.add(rope);fender.userData.hanger=rope;
        }
      }
    }
  });
}
function setAftCrew(){
  const model=previewHull(),deck=importedDeckLayout();
  for(const [person,side] of [[crew[1],-1],[crew[2],1]]){
    if(model){
      const [x,,z]=deck?model.point(deck.aftHome,0,side*deck.aftZ):model.point(-31.7,0,side*2.95);
      person.visible=placeImportedDeckhand(person,x,z,true,false);
    }
    else person.position.set(-22.5*SL,crewDeck(-22.5*SL),side*2.8*SB);
  }
}
function placeImportedDeckhand(person,x,z,exposed,walk){
  const model=previewHull(),height=model.deckHeight(x,z);
  // Both boots need deck under them, including when approaching an edge or aperture.
  if(!Number.isFinite(height)||model.deckHeight(x,z-.20)===null||model.deckHeight(x,z+.20)===null)return false;
  const dx=x-person.position.x,dz=z-person.position.z;
  const walking=walk&&Math.hypot(dx,dz)>.001;
  if(walking){
    const turn=Math.atan2(-dz,dx)-person.rotation.y;
    person.rotation.y+=.24*Math.atan2(Math.sin(turn),Math.cos(turn));
  }
  const gait=walking?.34*Math.sin(S.t*TAU*1.45):0;
  const legs=person.userData.deckhand.userData.legs;
  legs[0].rotation.z=gait;legs[1].rotation.z=-gait;
  person.position.set(x,height+.014,z);
  person.visible=exposed;
  return true;
}
function updateBowCrew(walk){
  const x=S.bowX*SL,z=S.bowY*SB,model=previewHull();
  if(!model){crew[0].position.set(x,crewDeck(x),z);return;}
  // The foredeck party emerges from below the canopy on a side of the deck recess.
  const deck=importedDeckLayout(),exitStart=deck?.bowExitStart??gowStation(73.52),
    exitEnd=deck?.bowExitEnd??gowStation(75.15),visibleFrom=deck?.bowVisible??gowStation(69.52);
  const [, , laneZ]=model.point(0,0,S.bowSide*(deck?.bowLane??1.49));
  const centre=clamp((x-exitStart)/(exitEnd-exitStart),0,1);
  if(!placeImportedDeckhand(crew[0],x,laneZ+(z-laneZ)*centre,x>=visibleFrom,walk))crew[0].visible=false;
}
// smoke and flame for the bad days
const puffs=[];
/* Spray, as it really comes off a hull (bow-sheet studies, Dai, Hsiang & Faeth): a thin sheet of water peels off the
   plating, its leading rim frays into fingers (ligaments) that pinch off into droplets, and holes tear through the
   sheet itself; fine mist is only the last of it. So the spray is drawn as torn sheets and droplet clusters stretched
   along their flight, which break up as they fly, plus a little ragged mist; no round puffs. Travel is along +x. */
const sprayCanvas=(n,draw)=>{const c=document.createElement('canvas');c.width=c.height=n;draw(c.getContext('2d'),n);return c;};
const sheetTex=[0,1,2].map(v=>new T3.CanvasTexture(sprayCanvas(128,(g,n)=>{const R=()=>Math.random();
  /* the sheet: a ragged, thin translucent body, brighter towards its leading rim, with fine striations along the flow */
  const top=[],bot=[];for(let i=0;i<=16;i++){const a=i/16,sw=Math.pow(Math.sin(Math.PI*Math.min(1,a*1.15)),.7);top.push([10+56*a,64-(16+8*R())*sw-2*R()]);bot.push([10+56*a,64+(15+8*R())*sw+2*R()]);}
  g.beginPath();g.moveTo(top[0][0],top[0][1]);for(const q of top)g.lineTo(q[0],q[1]);for(const q of bot.reverse())g.lineTo(q[0],q[1]);g.closePath();
  const lg=g.createLinearGradient(10,0,70,0);lg.addColorStop(0,'rgba(255,255,255,.05)');lg.addColorStop(.55,'rgba(255,255,255,.4)');lg.addColorStop(1,'rgba(255,255,255,.62)');g.fillStyle=lg;g.fill();
  g.strokeStyle='rgba(255,255,255,.22)';for(let i=0;i<10;i++){const y=48+32*R();g.lineWidth=.5+R()*.9;g.beginPath();g.moveTo(16+22*R(),y);g.quadraticCurveTo(46,y+(R()-.5)*3,64+6*R(),y+(R()-.5)*5);g.stroke();}
  /* fingers growing out of the leading rim, each a smooth tapering ligament that pinches off into a bead and droplets */
  const nf=5+Math.floor(R()*5);
  for(let i=0;i<nf;i++){const y0=46+36*(i+.5)/nf+(R()-.5)*7,x0=50+10*R(),len=14+52*Math.pow(R(),.8),x1=Math.min(118,x0+len),y1=y0+(y0-64)*(.2+.5*R())+(R()-.5)*8,w0=1+2.2*R();
    const c1x=x0+len*.35,c1y=y0+(R()-.5)*7,c2x=x0+len*.7,c2y=y1+(R()-.5)*7,lg2=g.createLinearGradient(x0,0,x1,0);lg2.addColorStop(0,'rgba(255,255,255,.75)');lg2.addColorStop(.6,'rgba(255,255,255,.5)');lg2.addColorStop(1,'rgba(255,255,255,.8)');g.fillStyle=lg2;
    g.beginPath();g.moveTo(x0,y0-w0);g.bezierCurveTo(c1x,c1y-w0*.7,c2x,c2y-w0*.3,x1,y1-.4);g.lineTo(x1,y1+.4);g.bezierCurveTo(c2x,c2y+w0*.3,c1x,c1y+w0*.7,x0,y0+w0);g.closePath();g.fill();
    g.fillStyle='rgba(255,255,255,.9)';
    g.beginPath();g.arc(x1,y1,1.1+1.2*R(),0,TAU);g.fill();
    for(let k=0,m=1+Math.floor(R()*3);k<m;k++){g.beginPath();g.ellipse(Math.min(125,x1+4+9*R()),y1+(R()-.5)*5,.8+1.2*R(),.6+.6*R(),0,0,TAU);g.fill();}}
  /* holes torn through the sheet */
  g.globalCompositeOperation='destination-out';for(let i=0,m=2+Math.floor(R()*3);i<m;i++){const x=22+30*R(),y=52+24*R(),r=2.5+5*R(),rg=g.createRadialGradient(x,y,0,x,y,r);rg.addColorStop(0,'rgba(0,0,0,.85)');rg.addColorStop(.7,'rgba(0,0,0,.6)');rg.addColorStop(1,'rgba(0,0,0,0)');g.fillStyle=rg;g.fillRect(x-r,y-r,2*r,2*r);}})));
const dropTex=[0,1,2].map(v=>new T3.CanvasTexture(sprayCanvas(128,(g,n)=>{const R=()=>Math.random(),gs=()=>(R()+R()+R()-1.5)/1.5;
  {const rg=g.createRadialGradient(64,64,0,64,64,48);rg.addColorStop(0,'rgba(255,255,255,.1)');rg.addColorStop(1,'rgba(255,255,255,0)');g.save();g.translate(64,64);g.scale(1,.6);g.translate(-64,-64);g.fillStyle=rg;g.fillRect(0,0,n,n);g.restore();} /* a soft haze between the drops */
  for(let i=0;i<110;i++){const x=64+gs()*46,y=64+gs()*24,r=.5+Math.pow(R(),3)*2.4,st=1+R()*1.6;g.fillStyle=`rgba(255,255,255,${.5+.5*R()})`;g.beginPath();g.ellipse(x,y,r*st,r,0,0,TAU);g.fill();}})));
const mistTex=[0,1,2].map(v=>new T3.CanvasTexture(sprayCanvas(128,(g,n)=>{const R=()=>Math.random();
  for(let i=0;i<26;i++){const x=24+80*R(),y=40+48*R(),r=8+16*R(),rg=g.createRadialGradient(x,y,0,x,y,r);rg.addColorStop(0,`rgba(255,255,255,${.12+.16*R()})`);rg.addColorStop(1,'rgba(255,255,255,0)');g.fillStyle=rg;g.fillRect(x-r,y-r,2*r,2*r);}
  g.globalCompositeOperation='destination-out';for(let i=0;i<40;i++){const x=128*R(),y=128*R(),r=3+9*R(),rg=g.createRadialGradient(x,y,0,x,y,r);rg.addColorStop(0,'rgba(0,0,0,.6)');rg.addColorStop(1,'rgba(0,0,0,0)');g.fillStyle=rg;g.fillRect(x-r,y-r,2*r,2*r);}
  g.globalCompositeOperation='destination-in';const eg=g.createRadialGradient(64,64,10,64,64,62);eg.addColorStop(0,'rgba(0,0,0,1)');eg.addColorStop(1,'rgba(0,0,0,0)');g.fillStyle=eg;g.fillRect(0,0,n,n);})));
[...sheetTex,...dropTex,...mistTex].forEach(t=>{t.colorSpace=T3.SRGBColorSpace;});
const anyOf=a=>a[Math.floor(Math.random()*a.length)];
/* style one spray particle: 'sheet' tears into droplets as it flies, 'drops' is a droplet cluster, 'mist' a ragged wisp */
function sprayKind(q,kind){q.kind=kind;q.broke=false;q.mist=kind==='mist';q.streak=kind!=='mist';q.sp.material.map=kind==='sheet'?anyOf(sheetTex):kind==='drops'?anyOf(dropTex):anyOf(mistTex);
  q.sp.material.rotation=kind==='mist'?Math.random()*TAU:0;q.spin=kind==='mist'?rnd(-.6,.6):0;q.aniso=kind==='mist'?rnd(1.2,1.8):1;}
/* Fine droplets: thousands of tiny drops in a single draw, so spray reads as a dense, fine burst of water instead of a few
   big puffs. Each is a soft disc stretched a little along its flight. A drop too small to see from afar keeps about a
   pixel on screen but fades to match, so distant spray reads as fine haze rather than vanishing or turning blocky. */
const DROP_MAX=MAXP<3000?2000:4500,DROP_W=11,dS=new Float32Array(DROP_MAX*DROP_W);let dN=0;
const dGeo=new T3.InstancedBufferGeometry();dGeo.setAttribute('position',new T3.Float32BufferAttribute([-.5,-.5,0,.5,-.5,0,.5,.5,0,-.5,.5,0],3));dGeo.setIndex([0,1,2,0,2,3]);
const dP=new T3.InstancedBufferAttribute(new Float32Array(DROP_MAX*4),4).setUsage(T3.DynamicDrawUsage),dV=new T3.InstancedBufferAttribute(new Float32Array(DROP_MAX*4),4).setUsage(T3.DynamicDrawUsage);
dGeo.setAttribute('aP',dP);dGeo.setAttribute('aV',dV);dGeo.instanceCount=0;
const dropMat=new T3.ShaderMaterial({uniforms:{uNight:U.uNight,uFog:U.uFog,uFogK:U.uFogK,uPx:{value:400}},transparent:true,depthWrite:false,
  vertexShader:`attribute vec4 aP,aV;uniform float uPx,uFogK;varying vec2 vQ;varying float vA,vL,vF;
void main(){vec4 mv=modelViewMatrix*vec4(aP.xyz,1.);vec2 vv=(modelViewMatrix*vec4(aV.xyz,0.)).xy;float sp=length(vv);
  vec2 dir=sp>1e-3?vv/sp:vec2(1.,0.),nr=vec2(-dir.y,dir.x);
  float px=aP.w*projectionMatrix[1][1]*uPx/max(.1,-mv.z),g=max(1.,1.1/max(px,1e-4)),w=aP.w*g,l=w+aP.w*min(sp,30.)*.03;
  mv.xy+=dir*position.x*l+nr*position.y*w;vQ=position.xy;vL=l/w;vA=aV.w/g;vF=1.-exp(-uFogK*uFogK*dot(mv.xyz,mv.xyz));gl_Position=projectionMatrix*mv;}`,
  fragmentShader:`uniform float uNight;uniform vec3 uFog;varying vec2 vQ;varying float vA,vL,vF;
void main(){float hx=max(0.,abs(vQ.x)*vL-(vL-1.)*.5)*2.,r=length(vec2(hx,vQ.y*2.)),a=smoothstep(1.,.35,r)*vA;if(a<.004)discard;
  vec3 c=mix(vec3(.95,.97,.98),vec3(.3,.35,.42),uNight);gl_FragColor=vec4(mix(c,uFog,vF),a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`});
const dropMesh=new T3.Mesh(dGeo,dropMat);dropMesh.frustumCulled=false;dropMesh.renderOrder=3;scene3.add(dropMesh);
const gj=()=>(Math.random()+Math.random()+Math.random()-1.5)*.8;
/* A fixed floor is cheap for fine spray. Omit it for droplets that must meet the moving sea. */
function drops(x,y,z,vx,vy,vz,n,spread,size,life,floor){
  for(let i=0;i<n&&dN<DROP_MAX;i++){const o=dN*DROP_W,sz=size*(.45+1.3*Math.pow(Math.random(),2.2));
    dS[o]=x+gj()*.25;dS[o+1]=y+gj()*.15;dS[o+2]=z+gj()*.25;dS[o+3]=vx+gj()*spread;dS[o+4]=vy+gj()*spread*.8;dS[o+5]=vz+gj()*spread;
    dS[o+6]=dS[o+7]=life*rnd(.6,1.3);dS[o+8]=sz;dS[o+9]=floor??0;dS[o+10]=floor===undefined?dS[o+6]:-1;dN++;}
}
function updateDrops(dt,waterCeiling=Infinity){
  const wd=windTo(),ws=windSpd(),wvx=wd[0]*ws,wvz=wd[1]*ws,P=dP.array,V=dV.array;
  const hc=Math.cos(S.psi),hs=Math.sin(S.psi),hullR2=(LEN*.55+4)**2,hullBeamR=BEAM*.62+.3; /* only drops inside her widest beam need the exact hull test */
  for(let i=0;i<dN;){const o=i*DROP_W;dS[o+6]-=dt;
    const life=dS[o+6],y=dS[o+1],vy=dS[o+4],nextProbe=dS[o+10];
    let landed=nextProbe<0&&vy<0&&y<dS[o+9];
    if(vy<0&&y<waterCeiling&&nextProbe>=life&&life>0){
      const gap=y-sternSea(dS[o],dS[o+2]);
      landed=gap<=.025;
      // Recheck sooner as the air gap closes, allowing for a rising crest.
      dS[o+10]=Math.max(0,life-clamp(.72*gap/(-vy+4),0,.12));
    }
    if(life<=0||landed){dN--;if(i<dN)dS.copyWithin(o,dN*DROP_W,dN*DROP_W+DROP_W);continue;}
    const dr=.5/(.5+dS[o+8]*4); /* the smallest drops lose their speed to the air soonest */
    dS[o+4]-=9.8*dt;dS[o+3]+=(wvx-dS[o+3])*dr*dt;dS[o+5]+=(wvz-dS[o+5])*dr*dt;
    dS[o]+=dS[o+3]*dt;dS[o+1]+=dS[o+4]*dt;dS[o+2]+=dS[o+5]*dt;
    {const rx=dS[o]-own.position.x,rz=dS[o+2]-own.position.z;
      if(rx*rx+rz*rz<hullR2){const lz=-rx*hs+rz*hc;if(Math.abs(lz)<hullBeamR){
        const lx=rx*hc+rz*hs,yu=Math.max(0,dS[o+1]-own.position.y)/SL,xl=hullPlanX(lx/SL,yu);
        if(xl>-25.6&&xl<BOW_TIP&&dS[o+1]<deckY+sheerAt(xl*SL)+.5){const half=(xl>-25?hullHalfAt(xl,yu):HULL_SIDE(-25))*SB+.05;
          if(Math.abs(lz)<half){const sd=lz<0?-1:1,nz=sd*half;dS[o]=own.position.x+lx*hc-nz*hs;dS[o+2]=own.position.z+lx*hs+nz*hc;
            const vn=-dS[o+3]*hs*sd+dS[o+5]*hc*sd;if(vn<0){dS[o+3]-=vn*-hs*sd*1.3;dS[o+5]-=vn*hc*sd*1.3;}}}}}}
    const f=dS[o+6]/dS[o+7],j=i*4;P[j]=dS[o];P[j+1]=dS[o+1];P[j+2]=dS[o+2];P[j+3]=dS[o+8];
    V[j]=dS[o+3];V[j+1]=dS[o+4];V[j+2]=dS[o+5];V[j+3]=.85*Math.min(1,f*3)*Math.min(1,(dS[o+7]-dS[o+6])*20);i++;}
  dGeo.instanceCount=dN;dropMat.uniforms.uPx.value=AH*.5;
  if(dN){dP.clearUpdateRanges();dP.addUpdateRange(0,dN*4);dP.needsUpdate=true;dV.clearUpdateRanges();dV.addUpdateRange(0,dN*4);dV.needsUpdate=true;}
}
function puff(x,y,z,fire){
  let q=puffs.find(o=>o.life<=0);
  if(!q){if(puffs.length>=260)return null;q={life:0,sp:new T3.Sprite(new T3.SpriteMaterial({map:foamTex,transparent:true,depthWrite:false}))};scene3.add(q.sp);puffs.push(q);}
  q.life=q.max=fire?rnd(.45,.9):rnd(3,5.5);q.fire=fire;q.x=x+rnd(-1,1);q.y=y;q.z=z+rnd(-1,1);q.vy=fire?rnd(2,4.5):rnd(1.6,3.2);q.s=fire?rnd(1.6,2.8):rnd(1.6,2.6);
  q.spray=false;q.surf=false;q.mist=false;q.streak=false;q.hitWater=false;q.exh=false;q.dk=false;q.faint=false;q.dr=0;q.g=9.8;q.sp.material.map=foamTex;q.sp.material.rotation=0;q.sp.material.blending=fire?T3.AdditiveBlending:T3.NormalBlending;q.sp.material.color.setHex(fire?0xff6a14:0x17191b);q.sp.visible=true;q.ex=false;q.bright=false;q.hull=false;q.kind=null;q.broke=false;q.spin=0;q.aniso=1;q.bowImpact=null;q.crestMist=false;return q;
}
const cnt2=q=>{const n=Math.floor(q);return n+(Math.random()<q-n?1:0);};let puffLive=0;
/* Spray thrown off the hull must never pass back into it: as she drives on, anything the plating would run through is
   moved out to just clear of her side, by the sprite's own size, and turned outward so it streams away aft and out. */
const ownInv=new T3.Matrix4(),hullV=new T3.Vector3();
function keepOffHull(q){
  hullV.set(q.x,q.y,q.z).applyMatrix4(ownInv);
  const yu=Math.max(0,hullV.y)/SL,xl=hullPlanX(hullV.x/SL,yu);
  if(xl<-25.8||xl>BOW_TIP+.4||hullV.y>deckY+sheerAt(xl*SL)+.8)return;
  const f=q.life/q.max,size=q.streak?q.s*2:q.s*(1+(1-f)*(q.mist?2.4:1.4)),half=(xl>-25?hullHalfAt(xl,yu):HULL_SIDE(-25))*SB,need=half+size*.45+.2;
  if(Math.abs(hullV.z)>=need)return;
  const sd=Math.sign(hullV.z)||1;hullV.z=sd*need;hullV.applyMatrix4(own.matrixWorld);q.x=hullV.x;q.z=hullV.z;
  const c0=Math.cos(S.psi),s0=Math.sin(S.psi),nx=-s0*sd,nz=c0*sd,vn=q.vx*nx+q.vz*nz;if(vn<1){q.vx+=(1-vn)*nx;q.vz+=(1-vn)*nz;}
}
function settleBowSpray(q){
  const {scale,strength,fx,fz,ox,oz}=q.bowImpact;
  const impact=ssm(1.5,9,-q.vy)*(.64+.36*strength/2.6);
  const vx=q.vx*.16-fx*.52,vz=q.vz*.16-fz*.52;
  const patch=spawn(1,q.x,q.z,vx,vz,(.65+.77*impact)*scale,rnd(1.5,2.6)+impact*.45,.16*scale);
  if(patch){patch.bowWash=true;patch.weight=1.15+1.65*impact;patch.sw=rnd(-.42,.42);}
  if(impact>.32){
    // The edge of a stronger strike scatters sideways. The small fleck
    // drifts away from the landing patch, and a few droplets skip off it.
    const across=rnd(.32,.72)*scale,aft=rnd(.3,.95)*scale;
    const fleck=spawn(1,q.x+ox*across-fx*aft,q.z+oz*across-fz*aft,
      vx+ox*.72-fx*.32,vz+oz*.72-fz*.32,(.39+.39*impact)*scale,rnd(.9,1.55),.24*scale);
    if(fleck){fleck.bowWash=true;fleck.weight=.72+impact*.62;}
    drops(q.x+ox*.18*scale,q.y+.11*scale,q.z+oz*.18*scale,
      vx+ox*1.65*scale,(.72+1.26*impact)*scale,vz+oz*1.65*scale,4,.7*scale,.016*scale,.48);
  }
}
/* surf on the reef either side of the pass: as each swell pitches over at the drop-off (the same line the sea shader
   breaks it on) it throws up a burst of spray that blows in over the reef. Never in the channel itself. */
const SURF_STEP=9,_owr={};
function reefSurf(){
  const dt=T-reefSurfTime;reefSurfTime=T;
  if(dt<=0)return; // Crest crossings follow the fixed simulation clock, even at high refresh rates.
  const ow=WV[6],amp=(ow?.amp??0)*U.uOceanInnerScale.value;
  if(!reefEnabled()||!(amp>.3)||puffLive>220)return;
  const cx=camera.position.x,cz=camera.position.z,north=cz<0;
  if(Math.abs(cz-(north?-1690:1370))>900)return;
  const j0=Math.round(cx/SURF_STEP),nt=U.uNight.value,lit=1-.62*nt;let made=0;
  for(let j=Math.max(-91,j0-80);j<=Math.min(91,j0+80)&&made<14;j++){
    const x=(j+(Math.sin(j*12.9898)*43758.5453%1)*.6)*SURF_STEP,z=reefShelfSeawardY(x,north);
    if((x-cx)**2+(z-cz)**2>700*700)continue;
    const edge=north?northReefChannelEdge(x,z):reefChD(x,z)-chHW(z)-reefWob(x,z);
    const m=ssm(70,190,edge)*ssm(0,75,825-Math.abs(x));
    if(m<.25)continue;
    /* metres ahead of the crest now and a frame ago: spray goes up as the crest reaches the lip */
    const ph=ow.k*oceanWrap(waterSettings,ow.dx,ow.dz,x,z,_owr).s-ow.ph,fa=q=>(((q-Math.PI/2+Math.PI)%(2*Math.PI))+2*Math.PI)%(2*Math.PI)-Math.PI,f1=fa(ph)/ow.k,f0=fa(ph+ow.om*dt)/ow.k;
    if(!(f0>0&&f1<=0))continue;
    const A=amp*m,y=waveH(x,z)+.6*A,big=Math.sqrt(A/2.4);made++;
    for(let k=0;k<5;k++){const q=puff(x+rnd(-5,5),y,z+rnd(-5,5),false);if(!q)break;const mist=k<3;
      q.spray=true;q.bright=true;q.surf=true;sprayKind(q,mist?'mist':'sheet');q.sp.material.color.setHex(0xf3f7f8).multiplyScalar(lit);
      const fw=rnd(2,5)*big;q.vx=_owr.gx*fw;q.vz=_owr.gz*fw;q.vy=(mist?rnd(2.5,4.5):rnd(4,7.5))*big;
      q.dr=mist?.7:.35;q.g=mist?1.4:9.8;q.s=(mist?rnd(2.2,3.6):rnd(.7,1.2))*big;q.life=q.max=mist?rnd(2.4,3.6):rnd(1,1.5);}}
}
function updateSmoke(dt){
  if(dt<=0)return;
  reefSurf();
  ownInv.copy(own.matrixWorld).invert();
  // The scripted king wave and hard collisions retain their own effects.
  if(S.sprayQ&&!hold){const Q=S.sprayQ;Q.t+=dt;
    const c0=Math.cos(S.psi),s0=Math.sin(S.psi),bvx=S.u*c0-S.v*s0,bvz=S.u*s0+S.v*c0,pPort=.5+.42*Q.bias;
    /* the moment she punches in: a patch of white water bursts out across the surface from both bow shoulders */
    if(!Q.foam){/* the moment she punches in, a fan of fine spray is driven forward and out ahead of the stem */
      for(let i=0,n=Math.round(30*Q.k);i<n;i++){const sd=Math.random()<pPort?-1:1,xm=STEM_X()-rnd(0,2.5)*SL;v3a.set(xm,rnd(0,.5)*SL,sd*(HULL_SIDE(xm/SL)*SB+.35)).applyMatrix4(own.matrixWorld);
        const f=rnd(.8,2.8)*Q.k*Math.sqrt(SL),o=rnd(.5,2.4)*(.6+.6*Q.k),u=rnd(1.2,3.3)*Q.peak*(.6+.6*Q.k);
        drops(v3a.x,v3a.y,v3a.z,bvx+c0*f-s0*sd*o,u,bvz+s0*f+c0*sd*o,6,.7,.014*Math.sqrt(SL),rnd(.9,1.5),v3a.y-1.5);}
      Q.foam=true;for(let i=0,n=Math.round(36*Q.k);i<n;i++){const sd=Math.random()<pPort?-1:1,xm=STEM_X()-rnd(.3,9)*SL;v3a.set(xm,0,sd*(hullHW(xm)+.3)).applyMatrix4(own.matrixWorld);
      const sea=clamp(env.sh/1.6,0,1),o=rnd(.6,2.4)*(.7+.3*Q.k)*(.3+.7*sea);spawn(1,v3a.x,v3a.z,bvx*.75-s0*sd*o,bvz*.75+c0*sd*o,rnd(.5,1)*Math.sqrt(SL)*(.6+.4*sea),rnd(2.5,4.5),.25);}} /* the bow driving down presses the water out white along her shoulders: the main white she makes */
    for(let i=0,n=cnt2((6+26*Q.k*Q.k)*dt/Q.dur);i<n;i++){
      const sd=Math.random()<pPort?-1:1,weather=(sd<0)===(Q.bias>0),ph=Math.pow(Math.random(),.7)*Math.min(1,Q.t/Q.dur);
      const xm=STEM_X()-(.4+Math.pow(Math.random(),.8)*5)*SL,lift=.2+ph*2.2*SL*Q.peak*rnd(.5,1);
      v3a.set(xm,lift,sd*(hullHW(xm)+.6)).applyMatrix4(own.matrixWorld);const q=puff(v3a.x,v3a.y,v3a.z,false);if(!q)break;q.x=v3a.x;q.z=v3a.z;q.hull=true;
      const sheet=Math.random()<.12,mist=false,side=weather?1.25:.55; /* some of it is a curtain flung off the flare */
      const amp=.55+.9*Math.min(1.6,Q.k)*Q.peak; /* the harder she plunges, the further the spray is thrown out, up and over */
      const out=(sheet?rnd(1.4,3.6)*(.6+.4*Q.k):rnd(.3,1.3))*side*amp,up=(sheet?rnd(1.5,3.4)*Q.peak:rnd(.8,2.5)+ph*2*Q.peak)*(.7+.3*Q.k)*side*amp;
      q.spray=true;q.bright=true;const kd=sheet?'sheet':'drops';sprayKind(q,kd);q.dr=kd==='mist'?rnd(1.2,2):rnd(.3,.7);q.g=kd==='mist'?3:9.8;
      q.sp.material.color.setHex(kd==='mist'?0xe7eef1:0xf4f8f9);q.life=q.max=sheet?rnd(.9,1.4):kd==='mist'?rnd(1.2,2):rnd(.6,1);q.s=(sheet?rnd(.1,.18):rnd(.05,.1))*(.75+.35*Math.min(1.4,Q.k))*Math.sqrt(SL);
      const fq=rnd(.3,1.8)*Q.k*(1-ph*.5)*Math.sqrt(SL); /* driven forward as she dives, then streaming aft */
      q.vx=bvx+c0*fq-s0*sd*out;q.vz=bvz+s0*fq+c0*sd*out;q.vy=up*(mist?.7:1);
      drops(q.x,q.y,q.z,q.vx,up,q.vz,Math.round(22+22*Math.min(1.4,Q.k)),.7*(.7+.3*Q.k)*amp,(.014+.008*Math.min(1.4,Q.k))*Math.sqrt(SL),rnd(.9,1.4),v3a.y-lift-.8);}
    if(Q.t>Q.dur)S.sprayQ=null;}
  /* a swell crest slapping the weather side bounces up the hull as a burst of spray, bigger in a bigger sea */
  if(state==='play'&&!hold&&(S.slapK||0)>.12&&puffLive<170){const c0=Math.cos(S.psi),s0=Math.sin(S.psi),sd=-sgn(S.slapSv||1);
    for(let j=0,m=cnt2((S.slapK-.12)*14*dt);j<m;j++){const xm=rnd(-22,14)*SL;v3a.set(xm,.3,sd*(hullHW(xm)+.5)).applyMatrix4(own.matrixWorld);const q=puff(v3a.x,v3a.y,v3a.z,false);if(!q)break;q.x=v3a.x;q.z=v3a.z;q.hull=true;
      const mist=false,up=rnd(1.4,3.2)*Math.sqrt(env.sh)*(1+.3*S.slapK),out=rnd(.3,1.4);q.spray=true;q.bright=true;sprayKind(q,mist?'mist':Math.random()<.4?'sheet':'drops');q.dr=mist?rnd(1,1.6):rnd(.4,.8);q.g=mist?6:9.8;
      q.sp.material.color.setHex(0xeef3f5);q.life=q.max=mist?rnd(.8,1.3):rnd(.55,.85);q.s=rnd(.1,.2)*Math.sqrt(SL);
      q.vx=S.u*c0-s0*sd*out;q.vz=S.u*s0+c0*sd*out;q.vy=up;
      drops(q.x,q.y,q.z,q.vx,up*.9,q.vz,10,.6,.03*Math.sqrt(SL),rnd(.7,1.1),v3a.y-.8);}}
  // exhaust outlets low on each side, aft: bubbles when a sea covers them; one subtle black plume when the throttles hit full
  if(state==='play'&&!hold&&S.enginesRunning){const c0=Math.cos(S.psi),s0=Math.sin(S.psi),n0=Math.abs(S.rpm[0]),n1=Math.abs(S.rpm[1]),nMax=Math.max(n0,n1);
    const ox=-s0,oy=c0; /* outlets on the hull sides; (ox,oy) points out to starboard */
    for(let i=0;i<2;i++){const n=i?n1:n0,sd=i?1:-1;wetOutletPoint(sd,v3a);
      if(v3a.y<sternSea(v3a.x,v3a.z)+.12)for(let j=0,m=cnt2(dt*(4+22*n));j<m;j++){const o=rnd(.3,1.2),a=rnd(.2,1.4);
        spawn(Math.random()<.6?1:0,v3a.x+sd*ox*o-c0*a,v3a.z+sd*oy*o-s0*a,sd*ox*rnd(.4,1)-c0*rnd(.2,.8)+S.u*c0*.5,sd*oy*rnd(.4,1)-s0*rnd(.2,.8)+S.u*s0*.5,rnd(.18,.36)*(.7+.5*n),rnd(.6,1.3),.35);}}
    if(nMax<.7)S.plumeArm=true;
    if(S.plumeArm&&nMax>.92){S.plumeArm=false;S.plumeT=0;S.plumeSide=n0>.92&&n1>.92?-(S.plumeSide||1):n0>.92?-1:1;} /* one plume, from the side whose engine hit full (alternating when both do) */
    if(S.plumeT!=null){S.plumeT+=dt;if(S.plumeT>.8)S.plumeT=null;
      else if(Math.random()<dt*16){const sd=S.plumeSide;wetOutletPoint(sd,v3a);v3a.x+=sd*ox*.15;v3a.y+=.04*SL;v3a.z+=sd*oy*.15;
        if(v3a.y>=sternSea(v3a.x,v3a.z)){const q=puff(v3a.x,v3a.y,v3a.z,false);
          if(q){q.x=v3a.x;q.z=v3a.z;q.ex=true;q.exh=true;q.dk=true;const out=rnd(1.2,2);q.vx=sd*ox*out-c0*rnd(.2,.6)+(S.u*c0-S.v*s0)*.6;q.vz=sd*oy*out-s0*rnd(.2,.6)+(S.u*s0+S.v*c0)*.6;q.vy=rnd(.7,1.1);
            q.s=rnd(.55,.85)*Math.sqrt(SL);q.life=q.max=rnd(2.2,3.2);q.sp.material.color.setHex(0x1b1d20);}}}}}
  if(state==='play'&&!hold&&Math.random()<dt*.6){
    const funnel=ownModel.userData.standardYacht?.funnel;
    if(funnel)v3a.set(...funnel).applyMatrix4(ownModel.matrixWorld);
    else v3a.set(-.95*SL,12.75*SL,0).applyMatrix4(own.matrixWorld);
    const q=puff(v3a.x,v3a.y,v3a.z,false);
    if(q){q.x=v3a.x;q.z=v3a.z;q.ex=true;q.exh=true;q.faint=true;q.vx=0;q.vz=0;q.vy=rnd(.6,1);q.s=rnd(.4,.6);q.life=q.max=rnd(2,3);q.sp.material.color.setHex(0xa9b1b6);}}
  /* spray from the stern and from thrust (drawn only: the bursts themselves are timed in the simulation step) */
  if(state==='play'&&!hold){const c0=Math.cos(S.psi),s0=Math.sin(S.psi),q=Math.sqrt(SL);
    /* tiny splashes right at the waterline, wrapping round the bow and the stern corners: the sea working against the
       plating, a few at idle, more with way on or a sea running */
    {const sp2=Math.hypot(S.u,S.v),rate=(4+10*Math.min(1,sp2/5)+14*Math.min(1,env.sh))*(.5+.5*q);
      for(let j=cnt2(rate*dt);j--;){const bow=Math.random()<.55,sd=Math.random()<.5?-1:1;let x,z;
        if(bow){x=waterHull.bow-Math.max(.06,Math.pow(Math.random(),1.6)*7)*SL;z=sd*(wetBeam(x)+.08);}
        else{const tr=Math.random()<.4;x=waterHull.stern+(tr?-.2:Math.random()*6)*SL;z=tr?rnd(-1,1)*wetBeam(waterHull.stern+.08*SL)*.95:sd*(wetBeam(x)+.08);}
        v3a.set(x,0,z).applyMatrix4(own.matrixWorld);const wy=sternSea(v3a.x,v3a.z),out=rnd(.2,.7),up=rnd(.4,1.3)*(.6+.4*Math.min(1,sp2/4));
        const ox=-s0*sd,oz=c0*sd,ax=x<waterHull.stern?-c0:c0*(bow?.3:0),az=x<waterHull.stern?-s0:s0*(bow?.3:0);
        drops(v3a.x,wy+.05,v3a.z,S.u*c0+ox*out+ax*out,up,S.u*s0+oz*out+az*out,3,.25,.016*q,rnd(.3,.6),wy-.4);}}
  }
  if(state==='play'&&!hold){const c0=Math.cos(S.psi),s0=Math.sin(S.psi),q=Math.sqrt(SL);
    /* at speed, fine flicks of spray come off the transom corners */
    if(S.u>3)for(const sd of [-1,1])for(let j=cnt2((S.u-3)*6*dt);j--;){const x=waterHull.stern+.08*SL;v3a.set(x,.15,sd*wetBeam(x)).applyMatrix4(own.matrixWorld);
      drops(v3a.x,v3a.y,v3a.z,c0*S.u*.35-s0*sd*rnd(.5,1.5),rnd(.4,1.3),s0*S.u*.35+c0*sd*rnd(.5,1.5),8,.4,.018*q,rnd(.4,.8),-.8);}}
  updateCoolingWater(dt);
  if(S.boom){for(let i=0;i<8;i++)puff(S.boom.x,1+rnd(0,1.8),S.boom.y,true);for(let i=0;i<7;i++)puff(S.boom.x,1.6,S.boom.y,false);S.boom=null;}
  if(S.fire&&state==='play'){
    v3a.set(S.fire.a,deckY+.6,S.fire.b).applyMatrix4(own.matrixWorld);const k=Math.max(.6,Math.min(1.6,SL));
    if(Math.random()<dt*14)puff(v3a.x,v3a.y+1,v3a.z,false);if(Math.random()<dt*26)puff(v3a.x,v3a.y,v3a.z,true);
    for(const q of puffs)if(q.life===q.max)q.s*=k;
  }
  const wd=windTo(),wsA=windSpd(),ws=wsA*.6,wvx=wd[0]*wsA,wvz=wd[1]*wsA;
  let waterCeiling=KW.on?KW.A:0;for(const wave of WV)waterCeiling+=wave.amp*(wave.ocean?WV.oceanMaxExposure:1);
  puffLive=0;for(const q of puffs){if(q.life<=0)continue;q.life-=dt;if(q.life<=0){q.sp.visible=false;continue;}puffLive++;
    if(q.spray){const dr=q.dr||0,age=q.max-q.life,impact=q.bowImpact;
      q.vy-=(q.g||9.8)*dt;q.vx+=(wvx-q.vx)*dr*dt;q.vz+=(wvz-q.vz)*dr*dt;
      if(impact){const sweep=(1.2+.48*impact.strength)*ssm(.12,.54,age)*dt;
        q.vx-=impact.fx*sweep;q.vz-=impact.fz*sweep;}
      q.vy*=1-dr*.25*dt;q.x+=q.vx*dt;q.y+=q.vy*dt;q.z+=q.vz*dt;
      if(q.hull)keepOffHull(q);
      if(!q.hitWater&&q.vy<0&&q.y<=waterCeiling+(impact?.6*impact.scale:.05)){
        const surface=impact||q.crestMist?sternSea(q.x,q.z):waveH(q.x,q.z);
        if(q.y<=surface+.03){
          q.hitWater=true;q.life=Math.min(q.life,.15);
          if(impact){q.y=surface;settleBowSpray(q);}
          else if(!q.crestMist)spawn(1,q.x,q.z,q.vx*.1,q.vz*.1,clamp(q.s*.35,.12,.45),.7,.2);
        }
      }
      const f=q.life/q.max;q.sp.position.set(q.x,q.y,q.z);
      if(q.streak){v3a.set(q.x,q.y,q.z).project(camera);v3b.set(q.x+q.vx*.06,q.y+q.vy*.06,q.z+q.vz*.06).project(camera);
        const dx=(v3b.x-v3a.x)*AW,dy=(v3b.y-v3a.y)*AH,spd=Math.hypot(q.vx,q.vy,q.vz);q.sp.material.rotation=Math.atan2(dy,dx);
        if(q.kind==='sheet'&&!q.broke&&(impact?age>q.bowTear:f<.55)){q.broke=true;q.sp.material.map=anyOf(dropTex);} /* the sheet tears into droplets */
        const sheet=q.kind==='sheet'&&!q.broke,L=q.s*(sheet?1.5+spd*.22:1.25+spd*.28)*(1+(1-f)*.7);
        const W=q.s*(sheet?1.05:.95)*(1+(1-f)*(sheet?.8:1.5)),op=(sheet?.82:.9)*Math.min(1,f*2.4)*Math.min(1,(q.max-q.life)*12);
        q.sp.scale.set(L,W,1);q.sp.material.opacity=op;}
      else{const sc=q.s*(1+(1-f)*(q.mist?2.4:1.4));q.sp.scale.set(sc*q.aniso,sc/Math.sqrt(q.aniso),1);if(q.spin)q.sp.material.rotation+=q.spin*dt;
        const opacity=q.crestMist?.25:q.mist?(q.kind==='mist'?.3:.22):.6;
        q.sp.material.opacity=opacity*(q.bright?1.7:1)*(q.surf?1.5:1)*Math.min(1,f*2.5)*Math.min(1,(q.max-q.life)*8);}
      continue;}
    if(q.exh){q.vx+=(wvx-q.vx)*.9*dt;q.vz+=(wvz-q.vz)*.9*dt;q.x+=q.vx*dt;q.y+=q.vy*dt;q.z+=q.vz*dt;const f=q.life/q.max,sc=q.s*(1+(1-f)*(q.faint?2:1.8));
      q.sp.position.set(q.x,q.y,q.z);q.sp.scale.set(sc,sc,1);q.sp.material.opacity=(q.faint?.07:q.dk?.3:.22)*f*Math.min(1,(q.max-q.life)*4);continue;}
    q.y+=q.vy*dt;q.x+=wd[0]*ws*dt;q.z+=wd[1]*ws*dt;const f=q.life/q.max,sc=q.s*(q.fire?.6+f:1+(1-f)*3.2);
    q.sp.position.set(q.x,q.y,q.z);q.sp.scale.set(sc,sc,1);q.sp.material.opacity=Math.min(1,(q.fire?f*.9:.6*f*Math.min(1,(q.max-q.life)*3))*(q.ex?(q.dk?.5:.32):1)*(q.bright?1.55:1));}
  updateDrops(dt,waterCeiling+1.2*SL);
}
const handF=[makeFigure('#ff8a3d'),makeFigure('#ff8a3d')];handF.forEach(f=>scene3.add(f));
// mooring lines
const ropeM=new T3.MeshBasicMaterial({color:col(0xf1ece0)}),ropeRed=new T3.MeshBasicMaterial({color:col(0xff2a1a)});
const mkRope=()=>{const m=new T3.Mesh(new T3.BufferGeometry(),ropeM);m.visible=false;m.frustumCulled=false;scene3.add(m);return m;};
const ropes=[0,1,2,3,4,5].map(mkRope),leads=[0,1,2,3,4,5].map(mkRope);
const ROPE_WHITE=col(0xf1ece0),ROPE_AMBER=col(0xffb547),ROPE_RED=col(0xff2a1a);ropes.forEach(r=>{r.material=new T3.MeshBasicMaterial({color:ROPE_WHITE.clone()});});
/* ropes keep at least about a pixel and a half of thickness on screen, so a distant line never breaks up into dashes */
let ropePx=.0008;const ropeRad=(base,p)=>Math.max(base,camera.position.distanceTo(p)*ropePx); /* never thinner than about 1.5 px on screen */
const whip=[mkRope(),mkRope()];whip.forEach(w=>w.material=ropeRed);
const LINK_MAX=220,chainLinks=new T3.InstancedMesh(new T3.TorusGeometry(.085,.028,5,10).scale(1.75,1,1),new T3.MeshStandardMaterial({color:0xffffff,roughness:.45,metalness:.55}),LINK_MAX);
/* at night the chain glows softly in its own colours (paint marks included) so it stays readable against dark water */
chainLinks.material.emissive.setRGB(0,0,0);
chainLinks.material.onBeforeCompile=sh=>{sh.fragmentShader=sh.fragmentShader.replace('#include <emissivemap_fragment>','#include <emissivemap_fragment>\n#ifdef USE_COLOR\n totalEmissiveRadiance*=vColor.rgb*.7+.3;\n#endif');};
chainLinks.instanceMatrix.setUsage(T3.DynamicDrawUsage);
chainLinks.instanceColor=new T3.InstancedBufferAttribute(new Float32Array(LINK_MAX*3).fill(.4),3).setUsage(T3.DynamicDrawUsage);chainLinks.frustumCulled=false;chainLinks.count=0;scene3.add(chainLinks);const _lm=new T3.Matrix4(),_lc=new T3.Color();
function uploadActive(attribute,count){
  if(count<=0)return;
  attribute.clearUpdateRanges();attribute.addUpdateRange(0,count*attribute.itemSize);attribute.needsUpdate=true;
}
const MARKS=['#ff3b30','#ffd60a','#2f7bff','#ffffff','#34c759'],markC=MARKS.map(h=>new T3.Color(h)),chainC=new T3.Color(0x5a636a),chainL=new T3.Color(0x6b747b);
function ropeGeo(N,R,colors){const g=new T3.BufferGeometry(),pos=new Float32Array((N+1)*R*3),idx=[];
  for(let i=0;i<N;i++)for(let j=0;j<R;j++){const a=i*R+j,b=i*R+(j+1)%R,c=(i+1)*R+j,d=(i+1)*R+(j+1)%R;idx.push(a,c,b,b,c,d);}
  g.setAttribute('position',new T3.BufferAttribute(pos,3).setUsage(T3.DynamicDrawUsage));if(colors)g.setAttribute('color',new T3.BufferAttribute(new Float32Array((N+1)*R*3),3).setUsage(T3.DynamicDrawUsage));g.setIndex(idx);g.userData.rope={N,R};return g;}
const _t=new T3.Vector3(),_n=new T3.Vector3(),_b=new T3.Vector3(),_up=new T3.Vector3(0,1,0),_q=new T3.Vector3();
const throatEnd=new T3.Vector3(),throatControl=new T3.Vector3(),ropeControl=new T3.Vector3();
// Fill a rope from a to b, using c to control the slack.
function setTube(m,a,c,b,rad,N,R){N=N||14;R=R||5;let g=m.geometry;
  if(!g.userData.rope||g.userData.rope.N!==N||g.userData.rope.R!==R){g.dispose();g=m.geometry=ropeGeo(N,R,m.userData.colors);}
  tubeFill(g.attributes.position.array,0,a,c,b,rad,N,R,m.userData.throat,m.userData.startRadius);g.attributes.position.needsUpdate=true;return g;}
/* write one rope (N segments, R sides) along the curve a -> c -> b into pos, starting at vertex o0 */
function tubeFill(pos,o0,a,c,b,rad,N,R,throat=null,startRadius=rad){
  const throatRings=throat?2:0;
  if(throat){
    const lead=Math.min(1,a.distanceTo(b)*1.5);
    throatEnd.copy(a).addScaledVector(throat,lead);
    throatControl.copy(throatEnd).addScaledVector(throat,lead*.65);
    ropeControl.copy(b).lerp(c,2/3);
  }
  for(let i=0;i<=N;i++){
    const t=(i-throatRings)/(N-throatRings),u=1-t;
    if(!throat){
      _q.set(u*u*a.x+2*u*t*c.x+t*t*b.x,u*u*a.y+2*u*t*c.y+t*t*b.y,u*u*a.z+2*u*t*c.z+t*t*b.z);
      _t.set(2*u*(c.x-a.x)+2*t*(b.x-c.x),2*u*(c.y-a.y)+2*t*(b.y-c.y),2*u*(c.z-a.z)+2*t*(b.z-c.z)).normalize();
    }else if(i<=throatRings){
      _q.lerpVectors(a,throatEnd,i/throatRings);_t.copy(throat).normalize();
    }else{
      // The rest of the rope leaves the straight throat with a matching tangent.
      _q.copy(throatEnd).multiplyScalar(u*u*u).addScaledVector(throatControl,3*u*u*t).addScaledVector(ropeControl,3*u*t*t).addScaledVector(b,t*t*t);
      _t.subVectors(throatControl,throatEnd).multiplyScalar(u*u)
        .addScaledVector(_n.subVectors(ropeControl,throatControl),2*u*t)
        .addScaledVector(_n.subVectors(b,ropeControl),t*t).normalize();
    }
    _n.crossVectors(_t,_up);if(_n.lengthSq()<1e-6)_n.set(1,0,0);_n.normalize();_b.crossVectors(_t,_n);
    const radius=rad-Math.max(0,rad-startRadius)*(1-clamp((i-throatRings)/2,0,1));
    for(let j=0;j<R;j++){const an=j/R*TAU,ca=Math.cos(an)*radius,sa=Math.sin(an)*radius,o=(o0+i*R+j)*3;
      pos[o]=_q.x+_n.x*ca+_b.x*sa;pos[o+1]=_q.y+_n.y*ca+_b.y*sa;pos[o+2]=_q.z+_n.z*ca+_b.z*sa;}}}

// The generator's discharge starts at the fitting and falls to the local moving water.
const COOLING_STEPS=9,COOLING_SIDES=5;
const coolingGeo=ropeGeo(COOLING_STEPS,COOLING_SIDES),coolingColors=new Float32Array(coolingGeo.attributes.position.count*4).fill(1);
for(let ring=0;ring<=COOLING_STEPS;ring++){
  const alpha=1-.8*ssm(.6,1,ring/COOLING_STEPS);
  for(let side=0;side<COOLING_SIDES;side++)coolingColors[(ring*COOLING_SIDES+side)*4+3]=alpha;
}
coolingGeo.setAttribute('color',new T3.BufferAttribute(coolingColors,4));
const coolingJet=new T3.Mesh(coolingGeo,new T3.MeshBasicMaterial({color:0xbdd9df,vertexColors:true,transparent:true,depthWrite:false}));
coolingJet.frustumCulled=false;coolingJet.visible=false;coolingJet.renderOrder=3;scene3.add(coolingJet);
function updateCoolingWater(dt){
  coolingJet.visible=false;
  if(state!=='play'||hold)return;
  const from=wetOutletPoint(1,v3a);
  const velocity=v3b.set(0,-.085,1).transformDirection(own.matrixWorld).multiplyScalar(1.4);
  if(from.y-sternSea(from.x,from.z)<.02)return;
  const end=v3c;
  const clearance=time=>{
    end.copy(from).addScaledVector(velocity,time);
    end.y-=4.9*time*time;
    return end.y-sternSea(end.x,end.z);
  };
  let lo=0,hi=.72;
  const lands=clearance(hi)<=0;
  if(lands){
    for(let i=0;i<8;i++){const mid=(lo+hi)/2;if(clearance(mid)>0)lo=mid;else hi=mid;}
    const gap=clearance(hi);end.y-=gap;
  }
  const bend=v3d.copy(from).addScaledVector(velocity,hi/2),scale=Math.sqrt(SL);
  setTube(coolingJet,from,bend,end,.035*scale,COOLING_STEPS,COOLING_SIDES);
  coolingJet.material.opacity=.57-.26*U.uNight.value;
  coolingJet.visible=true;
  if(lands&&Math.random()<dt*3){
    const fleck=spawn(1,end.x,end.z,velocity.x*.16,velocity.z*.16,.24*scale,.8,.06);
    if(fleck){fleck.jet=true;fleck.weight=.42;}
  }
}
// wash: flat soft quads riding the surface
const foamTex=new T3.CanvasTexture(sprite((g,n)=>{const r=g.createRadialGradient(n/2,n/2,0,n/2,n/2,n/2);r.addColorStop(0,'rgba(255,255,255,1)');r.addColorStop(.5,'rgba(255,255,255,.45)');r.addColorStop(1,'rgba(255,255,255,0)');g.fillStyle=r;g.fillRect(0,0,n,n);}));
// one atlas, three looks: soft cloud (sediment), foam lace, spiral eddy
const MAXW=4200,washTex=new T3.CanvasTexture((()=>{
  const n=128,t=document.createElement('canvas');t.width=n*4;t.height=n;const g=t.getContext('2d');
  const fade=(ox,inner)=>{g.globalCompositeOperation='destination-in';const r=g.createRadialGradient(ox+n/2,n/2,n*inner,ox+n/2,n/2,n*.5);r.addColorStop(0,'rgba(0,0,0,1)');r.addColorStop(1,'rgba(0,0,0,0)');g.fillStyle=r;g.fillRect(ox,0,n,n);g.globalCompositeOperation='source-over';};
  // 0 soft cloud, slightly mottled
  for(let i=0;i<26;i++){const x=n*(.2+Math.random()*.6),y=n*(.2+Math.random()*.6),r=n*(.12+Math.random()*.2),q=g.createRadialGradient(x,y,0,x,y,r);q.addColorStop(0,'rgba(255,255,255,.3)');q.addColorStop(1,'rgba(255,255,255,0)');g.fillStyle=q;g.fillRect(0,0,n,n);}
  fade(0,.15);
  // 1 foam lace: bubble rims with open water between
  g.save();g.beginPath();g.rect(n,0,n,n);g.clip();
  for(let i=0;i<70;i++){const x=n+n*Math.random(),y=n*Math.random(),r=2+Math.random()*9;g.strokeStyle='rgba(255,255,255,'+(.35+Math.random()*.6)+')';g.lineWidth=.8+Math.random()*1.8;g.beginPath();g.arc(x,y,r,0,6.2832);g.stroke();}
  for(let i=0;i<60;i++){g.fillStyle='rgba(255,255,255,'+(.4+Math.random()*.6)+')';g.beginPath();g.arc(n+n*Math.random(),n*Math.random(),.6+Math.random()*1.6,0,6.2832);g.fill();}
  g.restore();fade(n,.22);
  // 2 eddy: spiral arms of foam
  g.save();g.beginPath();g.rect(n*2,0,n,n);g.clip();g.lineCap='round';
  for(let arm=0;arm<3;arm++)for(let pass=0;pass<3;pass++){g.beginPath();const a0=arm*2.094+Math.random()*.4;
    for(let i=0;i<=60;i++){const u=i/60,r=n*(.05+.4*u),a=a0+u*5.2,x=n*2.5+Math.cos(a)*r,y=n/2+Math.sin(a)*r;i?g.lineTo(x,y):g.moveTo(x,y);}
    g.strokeStyle='rgba(255,255,255,'+[.18,.32,.6][pass]+')';g.lineWidth=[9,5,1.8][pass];g.stroke();}
  g.restore();fade(n*2,.25);
  // 3 crisp foam clumps
  for(let i=0;i<90;i++){const a=Math.random()*6.28,d=Math.pow(Math.random(),.7)*n*.4,r=1.5+Math.random()*n*.07*(1-d/(n*.45));g.fillStyle='rgba(255,255,255,'+(.35+Math.random()*.65)+')';g.beginPath();g.arc(n*3.5+Math.cos(a)*d,n/2+Math.sin(a)*d,r,0,6.2832);g.fill();}
  /* soften every stamp: they set where the foam is, and the sea shader draws its texture, which never repeats */
  const b=document.createElement('canvas');b.width=t.width;b.height=t.height;const bg=b.getContext('2d');if(bg){bg.filter='blur(3px)';bg.drawImage(t,0,0);return b;}
  return t;})());
const FW=340,FR=waterTier.foamResolution,FOAM_STEP=1/30,mkRT=()=>new T3.WebGLRenderTarget(FR,FR,{minFilter:T3.LinearFilter,magFilter:T3.LinearFilter,depthBuffer:false,stencilBuffer:false});
let foamAccumulator=0,foamLife=0;
let rtA=mkRT(),rtB=mkRT();const fC=new T3.Vector2(),fPrev=new T3.Vector2(),fScene=new T3.Scene(),fCam=new T3.Camera();
// pass 1: carry last frame's foam forward (shifted as the window follows the boat), spread it a touch and let it die away
const fadeMat=new T3.ShaderMaterial({uniforms:{tPrev:{value:null},uShift:{value:new T3.Vector2()},uDecay:{value:.9},uTexel:{value:1/FR},uSpread:{value:0}},depthTest:false,depthWrite:false,
  vertexShader:FOAM_FADE_VERT,
  fragmentShader:FOAM_FADE_FRAG});
const fQuad=new T3.Mesh(new T3.PlaneGeometry(2,2),fadeMat);fQuad.frustumCulled=false;fScene.add(fQuad);
// pass 2: stamp every wash particle in (red = foam, green = dark churned water)
const sGeo=new T3.InstancedBufferGeometry();sGeo.setAttribute('position',new T3.Float32BufferAttribute([-1,-1,0,1,-1,0,1,1,0,-1,1,0],3));
sGeo.setAttribute('uv',new T3.Float32BufferAttribute([0,0,1,0,1,1,0,1],2));sGeo.setIndex([0,1,2,0,2,3]);
const sP=new T3.InstancedBufferAttribute(new Float32Array(MAXW*4),4).setUsage(T3.DynamicDrawUsage),sC=new T3.InstancedBufferAttribute(new Float32Array(MAXW*3),3).setUsage(T3.DynamicDrawUsage);
sGeo.setAttribute('aP',sP);sGeo.setAttribute('aC',sC);
const stampMat=new T3.ShaderMaterial({uniforms:{map:{value:washTex},uC:{value:new T3.Vector3(0,0,FW)}},blending:T3.AdditiveBlending,transparent:true,depthTest:false,depthWrite:false,
  vertexShader:FOAM_STAMP_VERT,
  fragmentShader:FOAM_STAMP_FRAG});
const stamps=new T3.Mesh(sGeo,stampMat);stamps.frustumCulled=false;stamps.renderOrder=1;fScene.add(stamps);
/* pass 2b: the wake and Kelvin-line ribbons, stamped as foam density with their streak texture */
const trailFoamMat=new T3.ShaderMaterial({uniforms:{map:{value:trailTex},uC:{value:new T3.Vector3(0,0,FW)},uW:{value:0},uL:{value:52}},vertexColors:true,blending:T3.AdditiveBlending,transparent:true,depthTest:false,depthWrite:false,side:T3.DoubleSide,
  vertexShader:TRAIL_FOAM_VERT,
  fragmentShader:TRAIL_FOAM_FRAG});
const trailFoam=new T3.Mesh(trailMesh.geometry,trailFoamMat);trailFoam.frustumCulled=false;trailFoam.renderOrder=2;trailFoam.visible=false;fScene.add(trailFoam);
const TRAIL_FOAM=.56;
// Rebuild the moving wave profile from the same world-space strips. Foam can linger, but the heights never accumulate.
const wakeRidgeRT=new T3.WebGLRenderTarget(WAKE_RIDGE_RES,WAKE_RIDGE_RES,{
  minFilter:T3.LinearFilter,magFilter:T3.LinearFilter,depthBuffer:false,stencilBuffer:false,
});
U.tWakeRidge.value=wakeRidgeRT.texture;
const wakeRidgeScene=new T3.Scene(),wakeRidgeClear=new T3.Color();
const wakeRidgeMat=new T3.ShaderMaterial({uniforms:{uC:{value:new T3.Vector3(0,0,WAKE_RIDGE_SPAN)}},
  vertexShader:WAKE_RIDGE_VERT,fragmentShader:WAKE_RIDGE_FRAG,
  blending:T3.AdditiveBlending,transparent:true,depthTest:false,depthWrite:false,side:T3.DoubleSide,toneMapped:false,
});
const wakeRidgeMesh=new T3.Mesh(trailMesh.geometry,wakeRidgeMat);
wakeRidgeMesh.frustumCulled=false;wakeRidgeScene.add(wakeRidgeMesh);
let wakeRidgeTime=-Infinity;
function renderWakeRidges(){
  const area=U.uWakeRidgeArea.value;
  if(!wakeRidgesVisible){area.w=0;return;}
  if(area.w&&T-wakeRidgeTime<1/30-1e-6)return;
  const texel=U.uWakeRidgeTexel.value,b=wakeRidgeFootprint;
  const x=Math.round((b.x+b.z)/(2*texel))*texel,z=Math.round((b.y+b.w)/(2*texel))*texel;
  wakeRidgeMat.uniforms.uC.value.set(x,z,WAKE_RIDGE_SPAN);
  const previousTarget=renderer.getRenderTarget(),previousAlpha=renderer.getClearAlpha();
  renderer.getClearColor(wakeRidgeClear);
  try{
    renderer.setRenderTarget(wakeRidgeRT);renderer.setClearColor(0x000000,0);renderer.clear(true,false,false);
    renderer.render(wakeRidgeScene,fCam);
    area.set(x,z,1/WAKE_RIDGE_SPAN,1);U.uWakeRidgeBounds.value.copy(b);wakeRidgeTime=T;
  }finally{
    renderer.setClearColor(wakeRidgeClear,previousAlpha);renderer.setRenderTarget(previousTarget);
  }
}
function foamPass(dt){
  // Keep the previous world-space foam field frozen while paused, including during camera movement.
  if(!(dt>0)||!Number.isFinite(dt))return;
  foamAccumulator+=Math.min(MAX_FRAME_TIME,dt);
  const ticks=Math.min(4,Math.floor((foamAccumulator+1e-9)/FOAM_STEP));
  foamAccumulator=Math.max(0,foamAccumulator-ticks*FOAM_STEP);
  for(let tick=0;tick<ticks;tick++)advanceFoam();
}
function advanceFoam(){
  const {decay:keep,stampWeight:add,spread}=foamParameters(FOAM_STEP),tx=FW/FR;
  fC.set(Math.round(cam.x/tx)*tx,Math.round(cam.y/tx)*tx);
  fadeMat.uniforms.tPrev.value=rtA.texture;fadeMat.uniforms.uShift.value.set((fC.x-fPrev.x)/FW,(fC.y-fPrev.y)/FW);fadeMat.uniforms.uDecay.value=keep;
  fadeMat.uniforms.uSpread.value=spread*(FR/512)**2;
  let n=0;
  for(const q of parts){if(q.k===2||q.k===3||n>=MAXW)continue;
    // Small jet or spray fragments must cover a texel even on the coarse foam field.
    const size=q.jet||q.bowWash?Math.max(q.size,tx*.71):q.size,coverage=Math.sqrt(q.size/size);
    const f=q.life/q.max,a=Math.min(1,(q.max-q.life)*(q.k===1?5:2))*f*add*(q.jet?(.35+.65*f)*.55:1)*(q.weight??1)*coverage;
    sP.setXYZW(n,q.x,q.y,size,q.k===4?q.s+q.w*(q.max-q.life):q.s);
    if(q.k===0)sC.setXYZ(n,.3*a,0,0);else if(q.k===1)sC.setXYZ(n,.95*a,0,3);else if(q.k===4)sC.setXYZ(n,.12*a,1.1*a,2);else sC.setXYZ(n,.1*a,.8*a,1);
    n++;}
  sGeo.instanceCount=n;stamps.visible=n>0;uploadActive(sP,n);uploadActive(sC,n);stampMat.uniforms.uC.value.set(fC.x,fC.y,FW);
  trailFoamMat.uniforms.uC.value.set(fC.x,fC.y,FW);trailFoamMat.uniforms.uW.value=add*TRAIL_FOAM;trailFoamMat.uniforms.uL.value=52*Math.max(.6,SL);
  if(n||trailFoam.visible)foamLife=3;
  else if(foamLife>0){foamLife=Math.max(0,foamLife-FOAM_STEP);if(!foamLife){clearFoamField();return;}}
  else return;
  const previousTarget=renderer.getRenderTarget();
  try{renderer.setRenderTarget(rtB);renderer.render(fScene,fCam);}finally{renderer.setRenderTarget(previousTarget);}
  const t=rtA;rtA=rtB;rtB=t;fPrev.copy(fC);U.tFoam.value=rtA.texture;U.uFoamC.value.set(fC.x,fC.y,FW);
  U.uFoamActive.value=true;
}
// RG store shallow and deep bubbles, B stores surface foam, and A identifies bow bubbles.
const THRUST_WASH_MIN_SPAN=160,THRUST_WASH_SPAN_STEP=32,THRUST_WASH_RES=320,THRUST_WASH_MARGIN=6;
const thrustWashRT=new T3.WebGLRenderTarget(THRUST_WASH_RES,THRUST_WASH_RES,{
  minFilter:T3.LinearFilter,magFilter:T3.LinearFilter,depthBuffer:false,stencilBuffer:false,
});
U.tThrustWash.value=thrustWashRT.texture;
const thrustWashScene=new T3.Scene(),thrustWashGeometry=new T3.InstancedBufferGeometry();
thrustWashGeometry.setAttribute('position',new T3.Float32BufferAttribute([-1,-1,0,1,-1,0,1,1,0,-1,1,0],3));
thrustWashGeometry.setIndex([0,1,2,0,2,3]);
thrustWashGeometry.instanceCount=0;
const thrustWashParcels=new T3.InstancedBufferAttribute(new Float32Array(MAX_THRUST_WASH*4),4).setUsage(T3.DynamicDrawUsage);
const thrustWashAxes=new T3.InstancedBufferAttribute(new Float32Array(MAX_THRUST_WASH*4),4).setUsage(T3.DynamicDrawUsage);
const thrustWashFlow=new T3.InstancedBufferAttribute(new Float32Array(MAX_THRUST_WASH*4),4).setUsage(T3.DynamicDrawUsage);
const thrustWashSurface=new T3.InstancedBufferAttribute(new Float32Array(MAX_THRUST_WASH*4),4).setUsage(T3.DynamicDrawUsage);
thrustWashGeometry.setAttribute('aParcel',thrustWashParcels);
thrustWashGeometry.setAttribute('aAxis',thrustWashAxes);
thrustWashGeometry.setAttribute('aFlow',thrustWashFlow);
thrustWashGeometry.setAttribute('aSurface',thrustWashSurface);
const thrustWashMat=new T3.ShaderMaterial({uniforms:{uArea:U.uThrustWashArea},
  vertexShader:THRUST_WASH_VERT,fragmentShader:THRUST_WASH_FRAG,
  // Add all four data channels independently. Alpha carries bow density, not opacity.
  blending:T3.AdditiveBlending,premultipliedAlpha:true,transparent:true,depthWrite:false,depthTest:false,toneMapped:false,
});
const thrustWashMesh=new T3.Mesh(thrustWashGeometry,thrustWashMat),thrustWashClear=new T3.Color();
thrustWashMesh.frustumCulled=false;thrustWashScene.add(thrustWashMesh);
let thrustWashTime=-Infinity;
function resetUnderwaterWash(){
  U.uThrustWashArea.value.set(0,0,0,0);
  thrustWashGeometry.instanceCount=0;
  thrustWashTime=-Infinity;
}
function renderUnderwaterWash(){
  const wash=S.thrustWash,area=U.uThrustWashArea.value;
  if(!wash?.length){resetUnderwaterWash();return;}
  // The field is unchanged between simulation ticks and can refresh at 30 Hz at reduced detail.
  if(area.w&&(T===thrustWashTime||(U.uLow.value>.5&&T-thrustWashTime<1/30-1e-6)))return;
  let count=0,minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
  for(const q of wash){
    if(count===MAX_THRUST_WASH)break;
    const surface=q.surfaceStrength??0;
    if(q.strength<.002&&surface<.002)continue;
    const along=q.radius*(1.16+.66*(1-q.spread));
    const across=q.radius*(.94+.15*Math.cos(q.phase)+.46*q.spread);
    const rx=Math.abs(q.ax)*along+Math.abs(q.ay)*across;
    const ry=Math.abs(q.ay)*along+Math.abs(q.ax)*across;
    minX=Math.min(minX,q.x-rx);minY=Math.min(minY,q.y-ry);
    maxX=Math.max(maxX,q.x+rx);maxY=Math.max(maxY,q.y+ry);
    const airX=surface>.002?q.surfaceX:q.x,airY=surface>.002?q.surfaceY:q.y;
    const airSize=surface>.002?q.surfaceRadius:0;
    minX=Math.min(minX,airX-airSize);minY=Math.min(minY,airY-airSize);
    maxX=Math.max(maxX,airX+airSize);maxY=Math.max(maxY,airY+airSize);
    thrustWashParcels.setXYZW(count,q.x,q.y,q.depth,q.strength);
    thrustWashAxes.setXYZW(count,q.ax,q.ay,along,across);
    thrustWashFlow.setXYZW(count,q.phase,clamp(q.spin/3,-1,1),q.spread,q.source===2?1:0);
    thrustWashSurface.setXYZW(count,airX,airY,airSize,surface);
    count++;
  }
  if(!count){resetUnderwaterWash();return;}
  thrustWashGeometry.instanceCount=count;
  uploadActive(thrustWashParcels,count);uploadActive(thrustWashAxes,count);uploadActive(thrustWashFlow,count);uploadActive(thrustWashSurface,count);
  // Fit the texture to the drifting history, with room for refraction and bilinear sampling.
  const span=extent=>Math.max(THRUST_WASH_MIN_SPAN,Math.ceil((extent+2*(THRUST_WASH_MARGIN+2))/THRUST_WASH_SPAN_STEP)*THRUST_WASH_SPAN_STEP);
  const spanX=span(maxX-minX),spanY=span(maxY-minY),texelX=spanX/THRUST_WASH_RES,texelY=spanY/THRUST_WASH_RES;
  const centreX=Math.round((minX+maxX)/(2*texelX))*texelX,centreY=Math.round((minY+maxY)/(2*texelY))*texelY;
  area.set(centreX,centreY,1/spanX,1/spanY);
  U.uThrustWashBounds.value.set(minX-THRUST_WASH_MARGIN,minY-THRUST_WASH_MARGIN,maxX+THRUST_WASH_MARGIN,maxY+THRUST_WASH_MARGIN);
  const previousTarget=renderer.getRenderTarget(),previousAlpha=renderer.getClearAlpha();
  renderer.getClearColor(thrustWashClear);
  try{
    renderer.setClearColor(0x000000,0);
    renderer.setRenderTarget(thrustWashRT);
    // The stamp shader supplies clip coordinates. Only the stamp mesh is submitted.
    renderer.render(thrustWashScene,camera);
    thrustWashTime=T;
  }finally{
    renderer.setClearColor(thrustWashClear,previousAlpha);
    renderer.setRenderTarget(previousTarget);
  }
}

const MARKER_LIFT=.65,MARKER_STEP=3;
const markerWaterUniforms=Object.fromEntries([
  'uW','uPh','uChop','uOceanChop','uOceanInnerScale','uOceanFarGain','uSlip','uKing','uOcean','uNorthOcean'
].map(name=>[name,U[name]]));
function floatingMarkerMaterial(material){
  material.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,markerWaterUniforms);
    shader.vertexShader=WATER_GLSL+shader.vertexShader.replace('#include <project_vertex>',`
      vec4 markerWorld=modelMatrix*vec4(transformed,1.);
      vec2 grid=markerWorld.xz;
      vec3 surface,tx,tz;
      // Recover the height at the chart position without drifting the marker sideways.
      for(int i=0;i<2;i++){
        waterSurface(grid,surface,tx,tz);
        vec2 error=surface.xz-markerWorld.xz;
        float determinant=tx.x*tz.z-tx.z*tz.x;
        if(abs(determinant)>.001)grid-=vec2(tz.z*error.x-tz.x*error.y,tx.x*error.y-tx.z*error.x)/determinant;
      }
      waterSurface(grid,surface,tx,tz);
      markerWorld.y+=surface.y;
      vec4 mvPosition=viewMatrix*markerWorld;
      gl_Position=projectionMatrix*mvPosition;
    `);
  };
  material.customProgramCacheKey=()=> 'floating-course-marker';
  return material;
}
const markerSegments=radius=>Math.min(224,Math.max(48,Math.ceil(TAU*radius/MARKER_STEP)));
function markerDisc(outer,inner=0,scale=1){
  const rings=Math.max(1,Math.ceil((outer-inner)*scale/MARKER_STEP)),segments=markerSegments(outer*scale);
  const positions=new Float32Array((rings+1)*segments*3),indices=[];
  for(let ring=0;ring<=rings;ring++){
    const radius=inner+(outer-inner)*ring/rings;
    for(let i=0;i<segments;i++){
      const index=ring*segments+i,angle=i*TAU/segments;
      positions[index*3]=radius*Math.cos(angle);
      positions[index*3+2]=radius*Math.sin(angle);
      if(!ring)continue;
      const next=ring*segments+(i+1)%segments;
      indices.push(index-segments,next,index);
      if(ring>1||inner>0)indices.push(index-segments,next-segments,next);
    }
  }
  const geometry=new T3.BufferGeometry();
  geometry.setAttribute('position',new T3.BufferAttribute(positions,3));geometry.setIndex(indices);
  return geometry;
}
function markerLines(points,step){
  const segments=[];
  for(let i=0;i<points.length;i+=2){
    const a=points[i],b=points[i+1],count=Math.max(1,Math.ceil(a.distanceTo(b)/step));
    for(let j=0;j<count;j++)segments.push(a.clone().lerp(b,j/count),a.clone().lerp(b,(j+1)/count));
  }
  return new T3.BufferGeometry().setFromPoints(segments);
}
function markerDashes(radius){
  const points=[],count=48;
  for(let i=0;i<count;i+=2){
    for(const n of [i,i+1]){
      const a=n*TAU/count;
      points.push(new T3.Vector3(Math.cos(a),0,Math.sin(a)));
    }
  }
  return markerLines(points,MARKER_STEP/radius);
}
const slipG=new T3.Group(),slipFill=floatingMarkerMaterial(new T3.MeshBasicMaterial({color:0xffb547,transparent:true,opacity:.14,depthWrite:false,fog:false})),slipLine=floatingMarkerMaterial(new T3.LineBasicMaterial({color:0xffb547,fog:false}));
const anchorageRim=floatingMarkerMaterial(new T3.MeshBasicMaterial({color:0xffb547,fog:false}));
scene3.add(slipG);slipG.layers.set(1);
/* Med moor drop zone: a dashed ring with an anchor mark on the water, the same amber as the berth */
const runFaint=floatingMarkerMaterial(new T3.LineBasicMaterial({color:0xffb547,transparent:true,opacity:.35,fog:false})),runLine=floatingMarkerMaterial(new T3.LineBasicMaterial({color:0xffb547,fog:false})),runFill=floatingMarkerMaterial(new T3.MeshBasicMaterial({color:0xffb547,transparent:true,opacity:.14,depthWrite:false,fog:false}));
const runG=(()=>{const g=new T3.Group();
  for(const [x,y,radius] of [RUN_START,runFin()]){
    const ring=new T3.Group();ring.add(new T3.LineSegments(markerDashes(radius),runLine),new T3.Mesh(markerDisc(1,0,radius),runFill));
    ring.position.set(x,MARKER_LIFT,y);g.add(ring);
  }
  g.visible=false;g.traverse(o=>o.layers.set(1));scene3.add(g);return g;})();
const canalGateVisual=(()=>{
  const group=new T3.Group(),marks=[];
  for(let i=0;i<12;i+=2)marks.push(new T3.Vector3(i/6-1,0,0),new T3.Vector3((i+1)/6-1,0,0));
  const line=new T3.LineSegments(markerLines(marks,.05),
    floatingMarkerMaterial(new T3.LineBasicMaterial({color:0xffb547,fog:false})));
  const post=new T3.CylinderGeometry(.27,.38,2.8,8);
  const posts=[-1,1].map(()=>new T3.Mesh(post,new T3.MeshBasicMaterial({color:0xffb547,fog:false})));
  group.add(line,...posts);group.visible=false;group.traverse(o=>o.layers.set(1));scene3.add(group);
  return {group,line,posts};
})();
const basinGuide=new T3.Mesh(new T3.TorusGeometry(6.9,.6,4,32).rotateX(-Math.PI/2),
  floatingMarkerMaterial(new T3.MeshBasicMaterial({color:0xffb547,fog:false})));
basinGuide.layers.set(1);basinGuide.visible=false;scene3.add(basinGuide);
function markerAnchorGlyph(size,scale=1){
  /* anchor mark: shackle ring at the top, stock across, shank down to a curved crown with flukes */
  const P=(x,z)=>new T3.Vector3(x*size,0,z*size),ap=[P(0,.62),P(0,-.85),P(-.38,.42),P(.38,.42)];
  for(let k=0;k<14;k++){const a0=Math.PI*(1.12+k/14*.76),a1=Math.PI*(1.12+(k+1)/14*.76);ap.push(P(Math.cos(a0)*.62,-.25+Math.sin(a0)*.62),P(Math.cos(a1)*.62,-.25+Math.sin(a1)*.62));}
  const fl=(sx)=>{const a=Math.PI*(sx<0?1.12:1.88),x=Math.cos(a)*.62,z=-.25+Math.sin(a)*.62;ap.push(P(x,z),P(x+sx*.14,z+.16),P(x,z),P(x-sx*.04,z+.2));};fl(-1);fl(1);
  for(let k=0;k<12;k++){const a0=k/12*TAU,a1=(k+1)/12*TAU,r=.11;ap.push(P(Math.cos(a0)*r,.73+Math.sin(a0)*r),P(Math.cos(a1)*r,.73+Math.sin(a1)*r));}
  return new T3.LineSegments(markerLines(ap,MARKER_STEP/scale),slipLine);
}
const medG=(()=>{const g=new T3.Group(),radius=Math.max(...Object.values(SHIPS).map(ship=>ship.L))*.42;
  g.add(new T3.LineSegments(markerDashes(radius),slipLine),new T3.Mesh(markerDisc(1,0,radius),slipFill),markerAnchorGlyph(.36,radius));
  g.visible=false;g.traverse(o=>o.layers.set(1));scene3.add(g);return g;})();
let lvG=null,pirate=null,mooringLines=null;
let lampSpots=[],glowSpots=[];
/* Quay detail along every water-facing edge near the harbour: a dark weed line at the waterline and timber fenders
   down the face, all in one instanced draw. A faint wash shows at the foot of the wall only when a wave crest reaches it. */
const lapMat=new T3.ShaderMaterial({uniforms:U,transparent:true,depthWrite:false,fog:false,side:T3.DoubleSide,
  vertexShader:`uniform float uT;`+WATER_GLSL+`attribute float aAlong;varying vec2 vL;varying float vH,vA;
  void main(){vec3 o,tx,tz;waterSurface(position.xz,o,tx,tz);float a=0.;for(int i=0;i<${uW.length};i++)a+=uW[i].w;vA=a*waterShelter(position.xz).x;
    vH=o.y;vL=vec2(aAlong,uv.y);gl_Position=projectionMatrix*viewMatrix*vec4(position.x,o.y+.04,position.z,1.);}`,
  fragmentShader:`uniform float uT,uNight;varying vec2 vL;varying float vH,vA;
  float h1(float x){return fract(sin(x*127.1)*43758.5);}
  float n1(float x){float i=floor(x),f=fract(x);return mix(h1(i),h1(i+1.),f*f*(3.-2.*f));}
  void main(){float hit=smoothstep(.5,.95,vH/max(vA,.02))*smoothstep(.07,.32,vA);if(hit<=0.)discard;
    float br=n1(vL.x*.9+uT*.6)*n1(vL.x*2.3-uT*.4+vL.y*3.);
    gl_FragColor=vec4(vec3(.86,.92,.94)*(1.-.62*uNight),pow(1.-vL.y,2.6)*hit*(.35+.65*br)*.42);}`});
/* the island's hill: a low, uneven mound of scrub and grass with bare rock showing near the top, set back from the beach */
function makeIsleHill(o){
  const R=o.ir*.74,H=Math.min(11,o.ir*.3),cx=o.ix+o.ir*.2,cz=o.iy+o.ir*.1,RINGS=12,SEG=44,pos=[],colA=[],idx=[];
  const nz=(a,t)=>.55*Math.sin(a*3+1.3)+.3*Math.sin(a*7+t*4+.4)+.18*Math.sin(a*13-t*6+2.1);
  const grass=new T3.Color('#5c7444'),scrub=new T3.Color('#4a5d38'),rock=new T3.Color('#8a8678'),sandC=new T3.Color('#cdbb8f'),c=new T3.Color();
  pos.push(cx,1.4+H*(1+.06*nz(0,0)),cz);colA.push(rock.r,rock.g,rock.b);
  for(let i=1;i<=RINGS;i++){const t=i/RINGS;for(let j=0;j<SEG;j++){const a=j/SEG*TAU,rr=R*t*(1+.16*nz(a,t)),h=H*Math.pow(.5+.5*Math.cos(Math.PI*Math.min(1,t)),1.15)*(1+.12*nz(a+1,t));
    pos.push(cx+Math.cos(a)*rr,1.4+h,cz+Math.sin(a)*rr);
    const k=Math.max(0,Math.sin(a*5+t*9)*.5+.5);c.copy(grass).lerp(scrub,k*.7);if(t<.35&&nz(a*2,t)>.15)c.lerp(rock,.75);if(t>.9)c.lerp(sandC,(t-.9)*7);colA.push(c.r,c.g,c.b);}}
  for(let j=0;j<SEG;j++)idx.push(0,1+(j+1)%SEG,1+j);
  for(let i=1;i<RINGS;i++)for(let j=0;j<SEG;j++){const a=1+(i-1)*SEG+j,b=1+(i-1)*SEG+(j+1)%SEG,c2=a+SEG,d=b+SEG;idx.push(a,b,d,a,d,c2);}
  const g=new T3.BufferGeometry();g.setAttribute('position',new T3.Float32BufferAttribute(pos,3));g.setAttribute('color',new T3.Float32BufferAttribute(colA,3));g.setIndex(idx);g.computeVertexNormals();
  return new T3.Mesh(g,new T3.MeshStandardMaterial({vertexColors:true,roughness:.95,side:T3.DoubleSide}));
}
function makeAnchorageIsland(){
  const {x,y:z}=MISSION_ANCHORAGE;
  const outline=ANCHORAGE_ISLAND_OUTLINE.map(([px,pz])=>[px-x,pz-z]);
  const base=slabG(polyShape(outline),.61,-2.2),cap=base.groups[0];
  const edges=outline.map(([ax,az],i)=>{
    const [bx,bz]=outline[(i+1)%outline.length],dx=bx-ax,dz=bz-az;
    return {ax,az,dx,dz,lengthSq:dx*dx+dz*dz};
  });
  const sand=new T3.Color('#d7c49a'),grass=new T3.Color('#6f824c'),ochre=new T3.Color('#ab7651'),color=new T3.Color();
  const points=base.attributes.position,position=[],colors=[],indices=[],vertices=new Map(),steps=12;
  function vertex(px,pz){
    const key=`${Math.round(px*1024)},${Math.round(pz*1024)}`;
    if(vertices.has(key))return vertices.get(key);
    let shore=Infinity;
    for(const {ax,az,dx,dz,lengthSq} of edges){
      if(!lengthSq)continue;
      const u=px-ax,v=pz-az,t=clamp((u*dx+v*dz)/lengthSq,0,1);
      shore=Math.min(shore,(u-t*dx)**2+(v-t*dz)**2);
    }
    const inland=Math.sqrt(shore),relief=ssm(2,100,inland);
    const ridge=.56+.19*Math.sin(px*.035+pz*.024)+.16*Math.cos(px*.016-pz*.032);
    const height=.65+relief*(7+31*ridge);
    color.copy(grass).lerp(ochre,ssm(13,90,inland)*(.48+.45*ridge)).lerp(sand,1-ssm(4,20,inland));
    const index=position.length/3;
    position.push(px,height,pz);colors.push(color.r,color.g,color.b);vertices.set(key,index);
    return index;
  }
  for(let a=cap.start;a<cap.start+cap.count;a+=3){
    if(points.getY(a)<.6)continue;
    const b=a+1,c=a+2;
    const ax=points.getX(a),az=points.getZ(a),ux=points.getX(b)-ax,uz=points.getZ(b)-az,
      vx=points.getX(c)-ax,vz=points.getZ(c)-az;
    if(Math.abs(ux*vz-uz*vx)<.001)continue;
    const rows=Array.from({length:steps+1},(_,i)=>Array.from({length:steps+1-i},(_,j)=>
      vertex(ax+(ux*i+vx*j)/steps,az+(uz*i+vz*j)/steps)));
    for(let i=0;i<steps;i++)for(let j=0;j<steps-i;j++){
      indices.push(rows[i][j],rows[i+1][j],rows[i][j+1]);
      if(j+1<steps-i)indices.push(rows[i][j+1],rows[i+1][j],rows[i+1][j+1]);
    }
  }
  const meshGeometry=new T3.BufferGeometry();
  meshGeometry.setAttribute('position',new T3.Float32BufferAttribute(position,3));
  meshGeometry.setAttribute('color',new T3.Float32BufferAttribute(colors,3));
  meshGeometry.setIndex(indices);meshGeometry.computeVertexNormals();
  const island=new T3.Group();island.name='Anchorage island';island.position.set(x,0,z);
  island.add(new T3.Mesh(base,M('#d7c49a',.95)),
    new T3.Mesh(meshGeometry,new T3.MeshStandardMaterial({vertexColors:true,roughness:.95})));
  return island;
}
// The Q characteristics flash at 60 per minute during each group.
const quickFlashes=(time,count)=>time<count&&time%1<.3;
const BUOY_LIGHTS={
  red:{height:2.48,color:0xff3b2e,shows:t=>t%4<.5},
  green:{height:2.48,color:0x38ff78,shows:t=>(t+2)%4<.5},
  north:{height:3.18,color:0xffffff,shows:t=>t%1<.3},
  east:{height:3.18,color:0xffffff,shows:t=>quickFlashes(t%10,3)},
  south:{height:3.18,color:0xffffff,shows:t=>{
    const phase=t%15;
    return quickFlashes(phase,6)||(phase>=6&&phase<8);
  }},
  west:{height:3.18,color:0xffffff,shows:t=>quickFlashes(t%15,9)},
  danger:{height:3.18,color:0xffffff,shows:t=>t%5<.5||(t%5>=1&&t%5<1.5)},
  safe:{height:3.2,color:0xffffff,shows:t=>t%10<2},
};
function addBuoyGlows(){
  if(!EX.buoyFlash)return;
  for(const q of buoys){
    const light=BUOY_LIGHTS[q.t];
    glowSpots.push({q,size:2,color:light.color,light});
  }
}
/* Night glows share one instanced, camera-facing draw. Buoys take priority over shore lamps. */
const glowIM=new T3.InstancedMesh(new T3.PlaneGeometry(1,1),new T3.MeshBasicMaterial({map:glowTex,transparent:true,depthWrite:false,blending:T3.AdditiveBlending,fog:false}),160);
glowIM.instanceColor=new T3.InstancedBufferAttribute(new Float32Array(160*3).fill(1),3);glowIM.frustumCulled=false;glowIM.count=0;scene3.add(glowIM);
const _gm2=new T3.Matrix4(),_gp2=new T3.Vector3(),_gs2=new T3.Vector3(),_gc2=new T3.Color(),_glowFacing=new T3.Vector3();
function updateGlows(viewCamera=camera){
  const n=U.uNight.value;glowIM.visible=n>.05&&glowSpots.length>0;if(!glowIM.visible)return;glowIM.material.opacity=Math.min(.8,n*.85);
  _glowFacing.set(0,0,1).applyQuaternion(viewCamera.quaternion);
  let k=0;
  for(const g of glowSpots){
    if(k>=160)break;
    if(g.light){
      if(!g.light.shows(T))continue;
      const buoy=g.q.m;
      _gp2.set(0,g.light.height,0).applyQuaternion(buoy.quaternion).add(buoy.position).addScaledVector(_glowFacing,.18);
    }else _gp2.set(g.x,g.y,g.z);
    _gs2.setScalar(g.size);_gm2.compose(_gp2,viewCamera.quaternion,_gs2);
    glowIM.setMatrixAt(k,_gm2);glowIM.setColorAt(k,_gc2.setHex(g.color));k++;
  }
  glowIM.count=k;glowIM.instanceMatrix.needsUpdate=true;glowIM.instanceColor.needsUpdate=true;
}
function buildHarbourExtras(rand){
  const isle=obstacles.find(o=>o.kind==='isle');U.uIsle.value.set(isle&&EX.shallows?isle.ix:0,isle?isle.iy:0,isle&&EX.shallows?isle.ir:0);
  addBuoyGlows();
  /* quay lamp posts */
  if(EX.lamps&&lampSpots.length){const post=new T3.InstancedMesh(new T3.CylinderGeometry(.07,.1,4.6,6).translate(0,2.3,0),M('#3a4248',.5),lampSpots.length),head=new T3.InstancedMesh(new T3.BoxGeometry(.5,.22,.5).translate(0,4.7,0),M('#2b3136',.4,'#000000'),lampSpots.length),m=new T3.Matrix4();
    lampSpots.forEach((q,i)=>{m.makeTranslation(q[0],q[1],q[2]);post.setMatrixAt(i,m);head.setMatrixAt(i,m);glowSpots.push({x:q[0],y:q[1]+4.5,z:q[2],size:1.5,color:0xd9b27a});});lvG.add(post,head);}
  /* boulders round the island's waterline */
  if(EX.rocks&&isle){const rocks=new T3.InstancedMesh(new T3.SphereGeometry(1,5,4),Object.assign(new T3.MeshStandardMaterial({roughness:.95,flatShading:true}),{}),16),m=new T3.Matrix4(),r=new T3.Matrix4(),cc=new T3.Color();
    for(let i=0;i<16;i++){const a=i/16*TAU+rand()*.3,rr=isle.ir*(1.02+rand()*.1),s=1+rand()*1.8;m.makeRotationY(rand()*6).multiply(r.makeScale(s*(1+rand()*.6),s*.7,s));m.setPosition(isle.ix+Math.cos(a)*rr,-.2+s*.3,isle.iy+Math.sin(a)*rr);rocks.setMatrixAt(i,m);const v=.34+.12*rand();rocks.setColorAt(i,cc.setRGB(v,v*.97,v*.92));}
    lvG.add(rocks);}
}
function buildQuayDetail(){
  const box=[],ribbon=[],along=[],uvs=[],idx=[],near=(x,y,r)=>allSlips.some(q=>Math.hypot(x-q.x,y-q.y)<r);
  for(const o of obstacles){if(o.naturalIsland||(o.kind!=='land'&&o.kind!=='pier'))continue;const P=o.p,top=o.kind==='land'?1.6:1.2;
    for(let i=0;i<P.length;i++){const a=P[i],b=P[(i+1)%P.length],ex=b[0]-a[0],ey=b[1]-a[1],L=Math.hypot(ex,ey);if(L<4)continue;
      let nx=-ey/L,ny=ex/L;if((o.cx-(a[0]+b[0])/2)*nx+(o.cy-(a[1]+b[1])/2)*ny>0){nx=-nx;ny=-ny;} /* (nx,ny) points out into the water */
      const ux=ex/L,uy=ey/L,ang=-Math.atan2(uy,ux),canal=i===o.canalEdge;
      /* walk the edge in pieces, keeping only stretches that face open water near the harbour */
      let run=null;const flush=()=>{if(!run)return;const [s0,s1]=run,len=s1-s0,mx=a[0]+ux*(s0+s1)/2,my=a[1]+uy*(s0+s1)/2;
        box.push([mx+nx*.04,.12,my+ny*.04,len,.85,.1,ang,.17,.19,.15]);               /* weed line */
        {const base=ribbon.length/3;let k=0;for(let d=s0;d<=s1+.01;d+=3,k++){const t=Math.min(d,s1),x=a[0]+ux*t+nx*.05,y=a[1]+uy*t+ny*.05;
          ribbon.push(x,0,y,x+nx*1.4,0,y+ny*1.4);along.push(t,t);uvs.push(0,0,0,1);if(k)idx.push(base+2*k-2,base+2*k-1,base+2*k+1,base+2*k-2,base+2*k+1,base+2*k);}}
        if(o.kind==='land')for(let d=s0+12;d<s1-6;d+=26){const lx=a[0]+ux*d-nx*4.2,ly=a[1]+uy*d-ny*4.2;if(inside([lx,ly],P)&&!lampSpots.some(q=>Math.hypot(q[0]-lx,q[2]-ly)<14))lampSpots.push([lx,top,ly]);}
        for(let d=s0+3;d<s1-1;d+=6.5)box.push([a[0]+ux*d+nx*.14,top-.85,a[1]+uy*d+ny*.14,.32,1.5,.26,ang,.16,.13,.1]); /* timber fenders */
        run=null;};
      for(let d=0;d<L;d+=4){const x=a[0]+ux*(d+2)+nx*2,y=a[1]+uy*(d+2)+ny*2;
        const ok=(canal||near(x,y,460))&&!obstacles.some(q=>q!==o&&q.kind!=='boat'&&q.kind!=='isle'&&inside([x,y],q.p));
        if(ok){if(run)run[1]=Math.min(L,d+4);else run=[d,Math.min(L,d+4)];}else flush();}
      flush();}}
  if(box.length){const bm=new T3.InstancedMesh(new T3.BoxGeometry(1,1,1),new T3.MeshStandardMaterial({roughness:.92}),box.length),m=new T3.Matrix4(),r=new T3.Matrix4(),cc=new T3.Color();
    box.forEach((q,i)=>{m.makeRotationY(q[6]).multiply(r.makeScale(q[3],q[4],q[5]));m.setPosition(q[0],q[1],q[2]);bm.setMatrixAt(i,m);bm.setColorAt(i,cc.setRGB(q[7],q[8],q[9]));});lvG.add(bm);}
  if(ribbon.length){const g=new T3.BufferGeometry();g.setAttribute('position',new T3.Float32BufferAttribute(ribbon,3));g.setAttribute('aAlong',new T3.Float32BufferAttribute(along,1));g.setAttribute('uv',new T3.Float32BufferAttribute(uvs,2));g.setIndex(idx);
    const lap=new T3.Mesh(g,lapMat);lap.frustumCulled=false;lap.renderOrder=2;lap.layers.set(1);lvG.add(lap);}
}
/* the neighbours' lines are real rope: each has a little slack at rest, so as the boat surges on the swell it sags and
   comes taut again, just like our own lines */
const ML_N=12,ML_R=5;
function updateMooringLines(){
  if(!mooringLines)return;const pos=mooringLines.geometry.attributes.position.array;let k=0;
  for(const o of obstacles){
    if(!o.lines?.length)continue;
    // The sockets are in boat space. The render pass will update the child meshes.
    o.mesh.updateWorldMatrix(true,false);const sc=o.l/50;
    for(const l of o.lines){const [socket,b]=l;v3a.set(...socket).applyMatrix4(o.mesh.matrixWorld);v3b.set(b.x,(b.top||1.6)+.55,b.y);
      const d=v3a.distanceTo(v3b);if(!l.L0)l.L0=d*1.03;v3c.addVectors(v3a,v3b).multiplyScalar(.5);v3c.y=Math.max(.2,v3c.y-Math.min(3,Math.sqrt(Math.max(0,l.L0-d)*d)*.35));
      tubeFill(pos,k*(ML_N+1)*ML_R,v3a,v3c,v3b,ropeRad(.035*Math.max(.8,sc),v3c),ML_N,ML_R);k++;}}
  mooringLines.geometry.attributes.position.needsUpdate=true;
}
function sceneryMooring(boat){
  const cs=Math.cos(boat.psi),sn=Math.sin(boat.psi),sl=boat.l/50,sb=boat.b/9.4;
  const nearSide=side=>{
    const z=(boat.b/2+3)*side,x=boat.x-sn*z,y=boat.y+cs*z;
    return obstacles.some(o=>(o.kind==='land'||o.kind==='pier')&&inside([x,y],o.p));
  };
  const side=nearSide(1)?1:nearSide(-1)?-1:0;
  const blockers=obstacles.filter(o=>o!==boat);
  const rig=(x,side,along,across,compatible,reach)=>{
    const socket=stockFairlead(x,side,1,1);
    const from=[boat.x+socket[0]*sl*cs-socket[2]*sb*sn,boat.y+socket[0]*sl*sn+socket[2]*sb*cs];
    const tx=boat.x+cs*along-sn*across,ty=boat.y+sn*along+cs*across;
    let best=null,distance=reach;
    for(const post of bollards){
      if(!compatible(post,socket))continue;
      const d=Math.hypot(post.x-tx,post.y-ty);
      if(d>=distance||!segmentClear(from,[post.x,post.y],blockers.filter(o=>o!==post.dock).map(o=>o.p)))continue;
      distance=d;best=post;
    }
    return best?[[socket,best]]:[];
  };
  if(side){
    const outboard=(post,socket)=>((post.y-boat.y)*cs-(post.x-boat.x)*sn-socket[2]*sb)*side>0;
    const leads=[[21,21*1.35],[FAIRLEAD_AFT,-24*1.35],[9,-3],[-11,2]];
    return leads.flatMap(([x,target])=>rig(x,side,target*sl,0,outboard,28));
  }
  // Stern-to slips have a quay behind the transom, outside the alongside test.
  const afterTransom=post=>(post.x-boat.x)*cs+(post.y-boat.y)*sn<=-boat.l/2;
  return [-1,1].flatMap(side=>rig(FAIRLEAD_AFT,side,-boat.l/2-3,side*boat.b*.85,afterTransom,8));
}
const markBlack=0x181c21,markYellow=0xf4c52e,markRed=0xd33934,markGreen=0x239e52,markWhite=0xeae9df;
// Cardinal bands and topmarks are listed from the waterline up.
const cardinalMarks={
  north:{bands:[markYellow,markBlack],pointsUp:[true,true]},
  east:{bands:[markBlack,markYellow,markBlack],pointsUp:[false,true]},
  south:{bands:[markBlack,markYellow],pointsUp:[false,false]},
  west:{bands:[markYellow,markBlack,markYellow],pointsUp:[true,false]},
};
const buoyMaterial=new T3.MeshStandardMaterial({vertexColors:true,roughness:.59,metalness:.05});
sharedMaterials.add(buoyMaterial);
const buoyShapes=new Map();
function buoyShape(type){
  if(buoyShapes.has(type))return buoyShapes.get(type);
  const parts=[];
  const part=(geometry,height,color)=>parts.push([geometry.translate(0,height,0),color]);
  const cylinder=(top,base,length,height,color)=>part(new T3.CylinderGeometry(top,base,length,12),height,color);
  const sphere=(radius,height,color)=>part(new T3.SphereGeometry(radius,12,8),height,color);
  const cardinal=cardinalMarks[type];
  if(cardinal||type==='danger'){
    const bands=cardinal?.bands??[markBlack,markRed,markBlack],length=2.2/bands.length;
    cylinder(1.43,1.43,.36,.18,bands[0]);
    cylinder(.72,1.43,.29,.505,bands[0]);
    bands.forEach((color,i)=>{
      const base=.72-.21*i/bands.length,top=.72-.21*(i+1)/bands.length;
      cylinder(top,base,length,.65+length*(i+.5),color);
    });
    cylinder(.06,.09,2.42,4.06,markBlack);
    if(cardinal)cardinal.pointsUp.forEach((up,i)=>{
      const cone=new T3.ConeGeometry(.41,.74,12);
      if(!up)cone.rotateX(Math.PI);
      part(cone,3.99+i*1.15,markBlack);
    });
    else {
      sphere(.41,4.02,markBlack);
      sphere(.41,5.25,markBlack);
    }
  }else if(type==='safe'){
    for(let i=0;i<8;i++){
      part(new T3.CylinderGeometry(.56,.77,2.65,2,1,false,i*Math.PI/4,Math.PI/4),1.325,i%2?markWhite:markRed);
    }
    cylinder(.08,.13,1.17,3.23,markRed);
    sphere(.44,4.03,markRed);
  }else{
    const red=type==='red',paint=red?markRed:markGreen;
    cylinder(.58,.76,2.24,1.12,paint);
    cylinder(.08,.1,.65,2.55,paint);
    if(red)cylinder(.5,.5,.85,3.17,paint);
    else part(new T3.ConeGeometry(.54,1.08,12),3.28,paint);
  }
  sphere(.14,BUOY_LIGHTS[type].height,markWhite);
  const geometry=mergeGeometries(parts.map(([g])=>g));
  const colors=new Float32Array(geometry.attributes.position.count*3);
  let offset=0;
  for(const [source,paint] of parts){
    const color=new T3.Color(paint);
    const count=source.index?.count??source.attributes.position.count;
    for(let i=0;i<count;i++){
      color.toArray(colors,offset);
      offset+=3;
    }
  }
  geometry.setAttribute('color',new T3.BufferAttribute(colors,3));
  sharedGeometries.add(geometry);
  buoyShapes.set(type,geometry);
  return geometry;
}
let shoreMasks=[],shoreMaskX=Infinity,shoreMaskY=Infinity;
function updateShoreMasks(x,y){
  if(Math.hypot(x-shoreMaskX,y-shoreMaskY)<120)return;
  shoreMaskX=x;shoreMaskY=y;
  const limit=U.uLand.value.length;
  // Long waterways can exceed the shader's strip budget. Mask the closest quays.
  const distance=({left,right,top,bottom})=>Math.max(left-x,x-right,0)**2+Math.max(top-y,y-bottom,0)**2;
  const masks=shoreMasks.length>limit
    ?[...shoreMasks].sort((a,b)=>distance(a)-distance(b)):shoreMasks;
  const count=Math.min(limit,masks.length);
  for(let i=0;i<count;i++){
    U.uLand.value[i].set(...masks[i].bounds);
    U.uLandSlope.value[i].set(...masks[i].slopes);
  }
  U.uLandN.value=count;
}
const marinaCruiser={rise:1.65,breadth:1,decks:[[-11.5,12,3.34,2.6]]};
const marinaMotorYacht={rise:1.08,breadth:1.02,decks:[[-15.2,13.4,3.48,2.45],[-6.4,7.8,2.54,2.05]]};

const marinaHulls=[];
let distantMarinaHull;
function selectMarinaHullDetail(cameraPosition, pixelsPerRadian){
  const full=YG[0][0];
  for(const {hull,length} of marinaHulls){
    const distance=Math.max(1,hull.parent.position.distanceTo(cameraPosition)-length*.5);
    const size=length*pixelsPerRadian/distance;
    // A small dead band avoids toggling detail as the moored boat rolls in a swell.
    const threshold=hull.geometry===full?125:140;
    if(size>=threshold){
      hull.geometry=full;
      continue;
    }
    if(!distantMarinaHull){
      // Same plan stations and finishes as the full hull, with fewer vertical rows.
      distantMarinaHull=shapeHullShell(slabG(hullD(1,1),3.3,-1.6,14));
      rakeG(distantMarinaHull);
      distantMarinaHull.computeVertexNormals();
      smoothNormals(distantMarinaHull);
      sharedGeometries.add(distantMarinaHull);
    }
    hull.geometry=distantMarinaHull;
  }
}
function build3D(){
  if(lvG){
    buildSlipMarker();
    return;
  }
  lvG=new T3.Group();scene3.add(lvG);
  // Bake shared channel colour once using the same shore outlines and reef contact.
  bathymetry=buildHarbourBathymetry(T3,{
    land:[...obstacles.filter(o=>o.kind!=='boat'&&!o.naturalIsland).map(o=>o.p),ANCHORAGE_ISLAND_OUTLINE],
    inlets:INLET_DEPTH_ROUTES,reefDepth:reefD,southPass:REEF_CH,southWidth:y=>.94*chHW(y)
  });
  U.tBathymetry.value=bathymetry.texture;
  U.uBathymetryArea.value.copy(bathymetry.bounds);
  let seed=7;const rand=()=>(seed=(seed*16807)%2147483647)/2147483647;
  lampSpots=[];glowSpots=[];
  // Protect the north basins while keeping the exposed transition at the southern reef.
  const oceanCentre=-900;
  U.uOcean.value.set(0,oceanCentre,OCEAN_R0-oceanCentre,OCEAN_R1-oceanCentre);
  if(waterSettings.ocean)Object.assign(waterSettings.ocean,{z:oceanCentre,r0:U.uOcean.value.z,r1:U.uOcean.value.w});
  const waterfront=SHARED_HARBOUR.landmarks;
  lvG.add(createPier66Scene(T3,SHARED_HARBOUR.palms).group,
    createFortLauderdaleScenery(T3,FORT_LAUDERDALE_DISTRICTS),makeAnchorageIsland());
  for(const o of obstacles){
    if(o.naturalIsland)continue;
    if(o.kind==='boat'){
      if(o.tr)o.mesh=createHarbourLaunch(T3,o.l,o.b,o.tr.launch);
      else{
        const proportions=o.l<30?marinaCruiser:marinaMotorYacht;
        o.mesh=makeYacht(o.look,o.l,false,false,proportions,o.b);
        o.mesh.scale.set(o.l/50,o.l/50,o.b/9.4);
        marinaHulls.push({hull:o.mesh.children.find(mesh=>mesh.geometry===YG[0][0]),length:o.l});
        o.lines=sceneryMooring(o);
      }
      o.mesh.rotation.order='YZX';lvG.add(o.mesh);
      continue;}
    if(o.kind==='isle'){ // sand shelving into the water, a grassy top
      const sg=new T3.CylinderGeometry(o.ir*.86,o.ir*1.12,3.4,32),gg=new T3.CylinderGeometry(o.ir*.55,o.ir*.7,.5,32);
      const sand=new T3.Mesh(sg,M('#d9c79c',.95));sand.position.set(o.ix,-.1,o.iy);lvG.add(sand);gg.dispose();
      lvG.add(makeIsleHill(o));continue;}
    if(o.kind==='structure')continue;
    /* where another quay's corner lies on this one's edge, add it as a vertex so the two surfaces meet without hairline cracks */
    const P=[];for(let i=0;i<o.p.length;i++){const a=o.p[i],b=o.p[(i+1)%o.p.length],ex=b[0]-a[0],ey=b[1]-a[1],L2=ex*ex+ey*ey;P.push(a);
      const on=[];for(const q of obstacles){if(q===o||(q.kind!=='land'&&q.kind!=='pier'))continue;for(const v of q.p){const t=((v[0]-a[0])*ex+(v[1]-a[1])*ey)/L2;
        if(t>1e-4&&t<1-1e-4&&Math.abs((v[0]-a[0])*ey-(v[1]-a[1])*ex)/Math.sqrt(L2)<1e-3)on.push([t,v]);}}
      on.sort((x,y)=>x[0]-y[0]).forEach(([t])=>{const v=[a[0]+t*ex,a[1]+t*ey],l=P[P.length-1];if(Math.hypot(l[0]-v[0],l[1]-v[1])>1e-3)P.push(v);});}
    // Shoreline cuts can leave long, narrow pieces. Keep their vertices close
    // to the mesh origin so Float32 metre coordinates retain the cap width.
    const land=o.kind==='land',ox=o.cx,oz=o.cy;
    let g=slabG(polyShape(P.map(([x,z])=>[x-ox,z-oz])),land?1.6:1.2,land?-4:-.4);
    /* drop the walls where this quay butts against another: hidden anyway, they flicker along the seam */
    {const seams=[];for(let i=0;i<P.length;i++){const a=P[i],b=P[(i+1)%P.length],m=[(a[0]+b[0])/2,(a[1]+b[1])/2];
       if(obstacles.some(q=>q!==o&&(q.kind==='land'||q.kind==='pier')&&inside(m,q.p)))seams.push([a,b]);}
     if(seams.length){const pa=g.attributes.position,onSeam=(x,z)=>seams.some(([a,b])=>{const ex=b[0]-a[0],ez=b[1]-a[1],L=Math.hypot(ex,ez),t=((x-a[0])*ex+(z-a[1])*ez)/(L*L);return t>-1e-3&&t<1+1e-3&&Math.abs((x-a[0])*ez-(z-a[1])*ex)/L<1e-3;});
       const keep=[];for(let t=0;t<pa.count;t+=3){const flat=Math.abs(pa.getY(t)-pa.getY(t+1))<1e-4&&Math.abs(pa.getY(t)-pa.getY(t+2))<1e-4; /* caps always stay; only vertical wall faces on a seam go */
         let n=0;if(!flat)for(let k=0;k<3;k++)if(onSeam(pa.getX(t+k)+ox,pa.getZ(t+k)+oz))n++;if(n<3)keep.push(t);}
       if(keep.length*3<pa.count){const ng=new T3.BufferGeometry();for(const name of Object.keys(g.attributes)){const at=g.attributes[name],sz=at.itemSize,arr=new Float32Array(keep.length*3*sz);keep.forEach((t,i)=>arr.set(at.array.subarray(t*sz,(t+3)*sz),i*3*sz));ng.setAttribute(name,new T3.Float32BufferAttribute(arr,sz));}g.dispose();g=ng;}}}
    {const color=land?'#a5a88f':o.floating?'#b9b9af':'#8f7550';
     const qm=new T3.Mesh(g,M(color,land?.95:.9));qm.position.set(ox,0,oz);qm.userData.quay=o;lvG.add(qm);}
  }
  pirate=null;
  for(const q of buoys){
    const mesh=new T3.Mesh(buoyShape(q.t),buoyMaterial);
    mesh.name=q.t+' navigation mark';
    mesh.position.set(q.x,0,q.y);
    lvG.add(mesh);
    q.m=mesh;
  }
  const isle=obstacles.find(o=>o.kind==='isle');
  if(isle){
    const trunkM=M('#8a6a45',.9),leafM=Object.assign(M('#3f7a3a',.8),{side:T3.DoubleSide});
    const seg=new T3.CylinderGeometry(.22,.3,2.4,7),leaf=new T3.BoxGeometry(3.4,.06,.75).translate(1.7,0,0);
    /* a few palms on the beach facing the anchorage; the hill rises behind them */
    const spots=[[2.55,.3],[2.95,-.25],[3.4,.45],[3.8,-.1]].map(([ang,lean])=>[Math.cos(ang)*23,Math.sin(ang)*23,lean]);
    spots.forEach(([dx,dy,lean],n)=>{
      const pg=new T3.Group();pg.position.set(isle.ix+dx*isle.ir/30,1.9,isle.iy+dy*isle.ir/30);pg.rotation.y=n*1.3;
      let y=0,x=0;for(let k=0;k<4;k++){const m=new T3.Mesh(seg,trunkM);x+=lean*.45*k;m.position.set(x,y+1.2,0);m.rotation.z=-lean*(.25+k*.12);pg.add(m);y+=2.25;}
      for(let k=0;k<8;k++){const f=new T3.Mesh(leaf,leafM);f.position.set(x,y+.2,0);f.rotation.set(0,k/8*TAU+n,-.35-.2*(k%2));pg.add(f);}
      lvG.add(pg);});

  }
  if(waterfront.length){
    const boxes=new T3.InstancedMesh(new T3.BoxGeometry(1,1,1),new T3.MeshStandardMaterial({roughness:.88}),waterfront.length);
    const matrix=new T3.Matrix4(),color=new T3.Color();
    waterfront.forEach(({x,z,w,h,d,base,color:hex},i)=>{
      matrix.makeScale(w,h,d).setPosition(x,base+h/2,z);
      boxes.setMatrixAt(i,matrix);
      boxes.setColorAt(i,color.set(hex));
    });
    boxes.name='Fort Lauderdale waterfront buildings';
    lvG.add(boxes);
  }
  shoreMasks=[];
  for(const o of obstacles){
    if(o.naturalIsland||o.kind==='boat'||o.kind==='structure')continue;
    // Only horizontal-ended shore strips can mask land in the water shader.
    if(o.kind!=='isle'&&!isQuayStrip(o.p))continue;
    let bounds,slopes;
    if(o.kind==='isle'){
      const r=o.ir*.7;bounds=[o.ix-r,o.iy-r,o.ix+r,o.iy+r];
      slopes=[0,0];
    }else{
      const area=quayStrip(o.p),inset=o.canalEdge==null?.6:0,y0=area.y0+inset;
      bounds=[quayLeft(area,y0)+.6,y0,quayRight(area,y0)-.6,area.y1-inset];
      slopes=[area.leftSlope,area.rightSlope];
    }
    shoreMasks.push({bounds,slopes,left:Math.min(...o.p.map(p=>p[0])),right:Math.max(...o.p.map(p=>p[0])),
      top:bounds[1],bottom:bounds[3]});
  }
  shoreMaskX=shoreMaskY=Infinity;updateShoreMasks(slip.x,slip.y);
  buildQuayDetail();
  buildHarbourExtras(rand);
  {const n=obstacles.reduce((k,o)=>k+(o.lines?o.lines.length:0),0);mooringLines=null;
   if(n){const g=new T3.BufferGeometry(),per=(ML_N+1)*ML_R,idx=[];g.setAttribute('position',new T3.Float32BufferAttribute(new Float32Array(n*per*3),3).setUsage(T3.DynamicDrawUsage));
     for(let r=0;r<n;r++)for(let i=0;i<ML_N;i++)for(let j=0;j<ML_R;j++){const a=r*per+i*ML_R+j,b=r*per+i*ML_R+(j+1)%ML_R,c=a+ML_R,d=b+ML_R;idx.push(a,c,b,b,c,d);}g.setIndex(idx);
     mooringLines=new T3.Mesh(g,new T3.MeshBasicMaterial({color:col(0xe9e0c6)}));mooringLines.frustumCulled=false;lvG.add(mooringLines);}}
  if(bollards.length){const bm=new T3.InstancedMesh(new T3.CylinderGeometry(.24,.3,.7,8),M('#22282d',.5),bollards.length),m=new T3.Matrix4();
    bollards.forEach((q,i)=>{q.top=q.h<.5?1.2:1.6;m.makeTranslation(q.x,q.top+.35,q.y);bm.setMatrixAt(i,m);});lvG.add(bm);}
  shC.x=slip.x;shC.y=slip.y;buildSlipMarker();
}
function buildSlipMarker(){
  while(slipG.children.length){const ch=slipG.children[0];slipG.remove(ch);ch.geometry.dispose();}
  if(slip.hidden)return;
  const L=slip.len/2,Wd=slip.wid/2;
  if(slip.circle){
    const inset=L-Math.max(1,L*.014);
    slipG.add(new T3.Mesh(markerDisc(inset),slipFill),new T3.Mesh(markerDisc(L,inset),anchorageRim));
    slipG.add(markerAnchorGlyph(Math.min(L*.34,24)));
  }else{
    const w=Math.ceil(slip.len/MARKER_STEP),h=Math.ceil(slip.wid/MARKER_STEP);
    slipG.add(new T3.Mesh(new T3.PlaneGeometry(slip.len,slip.wid,w,h).rotateX(-Math.PI/2),slipFill));
    const corners=[[-L,-Wd],[L,-Wd],[L,Wd],[-L,Wd]].map(([x,y])=>new T3.Vector3(x,0,y));
    const sides=corners.flatMap((point,i)=>[point,corners[(i+1)%corners.length]]);
    slipG.add(new T3.LineSegments(markerLines(sides,MARKER_STEP),slipLine));
    if(!slip.either){const a=[];for(let i=0;i<2;i++){const x=L-6-i*5;a.push(new T3.Vector3(x-3.5,0,-3.2),new T3.Vector3(x,0,0),new T3.Vector3(x,0,0),new T3.Vector3(x-3.5,0,3.2));}
      slipG.add(new T3.LineSegments(markerLines(a,MARKER_STEP),slipLine));}
  }
  slipG.position.set(slip.x,MARKER_LIFT,slip.y);slipG.rotation.y=slip.circle?0:-slip.h;
  slipG.children.forEach(child=>child.layers.set(1));
}
const newDyn=()=>({y:0,vy:0,rx:0,vrx:0,rz:0,vrz:0,pu:0,acc:0});
function sectionDisplacement(x,halfWidth){
  const keelScale=1.1*foreK(x),bottom=-.3-(HULL_DRAFT-.3)*keelScale,top=2.8;
  const area=new Float32Array(65),dy=(top-bottom)/(area.length-1);
  const width=y=>{
    const unscaledY=y<-.3?-.3+(y+.3)/keelScale:y;
    const bilge=unscaledY<0?bilgeWidth(x,-unscaledY/HULL_DRAFT):1;
    return bilge*hullHalfAt(x,y,0)/halfWidth;
  };
  let prev=width(bottom);
  for(let i=1;i<area.length;i++){
    const next=width(bottom+i*dy);
    area[i]=area[i-1]+.5*dy*(prev+next);
    prev=next;
  }
  const at=y=>{
    const index=(clamp(y,bottom,top)-bottom)/dy;
    const i=Math.min(Math.floor(index),area.length-2),f=index-i;
    return area[i]+f*(area[i+1]-area[i]);
  };
  const atRest=at(0);
  return immersion=>{
    // Cap the contribution from flare above the sampled hull section.
    const contact=Math.min(immersion,top);
    const correction=at(contact)-atRest-contact;
    return ssm(.28,.9,Math.abs(immersion))*clamp(correction,-.68,.68);
  };
}
// Five Gauss–Legendre strips over the waterline, with two probes across each strip.
// The hull's width sets each strip's area. Water height and its moments give the
// equilibrium heave, pitch and roll of a plane fitted to the whole waterplane.
// The stem's plating radius is local. Use the underlying section for the
// forward strip so that small fillet isn't counted over the strip's full span.
const waterplane=(()=>{
  const nodes=[-.906179846,-.538469310,0,.538469310,.906179846];
  const weights=[.236926885,.478628670,.568888889,.478628670,.236926885];
  const strips=nodes.map((node,i)=>{
    const x=25*node,halfWidth=hullHalfAt(x,0,0);
    return {x,z:halfWidth/Math.sqrt(3),area:weights[i]*halfWidth,displacement:sectionDisplacement(x,halfWidth)};
  });
  const area=strips.reduce((sum,strip)=>sum+strip.area,0);
  for(const strip of strips)strip.area/=area;
  const centre=strips.reduce((sum,strip)=>sum+strip.area*strip.x,0);
  const pitchMoment=strips.reduce((sum,strip)=>sum+strip.area*(strip.x-centre)**2,0);
  const rollMoment=strips.reduce((sum,strip)=>sum+strip.area*strip.z**2,0);
  return {strips,centre,pitchMoment,rollMoment};
})();
function pose(g,st,x,z,psi,l,b,roll,pitch,dt,gn,settle=false){gn=gn||1;
  if(dt>0||settle){
    const cs=Math.cos(psi),sn=Math.sin(psi),lengthScale=l/50,beamScale=b/9.4;
    const useSections=g===own,hullPitch=Math.tan(st.rz),hullRoll=-Math.tan(st.rx)/Math.cos(st.rz);
    let height=0,pitchMoment=0,rollMoment=0;
    for(const strip of waterplane.strips){
      const along=strip.x*lengthScale,across=strip.z*beamScale;
      const px=x+cs*along,pz=z+sn*along;
      let port=waveH(px+sn*across,pz-cs*across),starboard=waveH(px-sn*across,pz+cs*across);
      if(useSections){
        const centreHeight=st.y+hullPitch*along,heel=hullRoll*across;
        const portImmersion=(port-centreHeight+heel)/lengthScale;
        const starboardImmersion=(starboard-centreHeight-heel)/lengthScale;
        // Preserve the small-motion waterplane fit. Deep immersion and exposed
        // bilges then change lift locally as each side meets or leaves the crest.
        port+=strip.displacement(portImmersion)*lengthScale;
        starboard+=strip.displacement(starboardImmersion)*lengthScale;
      }
      const lift=strip.area*(port+starboard)*.5;
      height+=lift;
      pitchMoment+=(strip.x-waterplane.centre)*lift;
      rollMoment+=strip.area*strip.z*(starboard-port)*.5;
    }
    const pitchSlope=pitchMoment/waterplane.pitchMoment;
    const rollSlope=rollMoment/(waterplane.rollMoment*beamScale);
    const heave=.86*(height-pitchSlope*waterplane.centre);
    const stabilisation=useSections?(S?.stabiliserTravel??0):0;
    const rollGain=(Math.min(1,22/l)*.6+.3)*1.1*gn*(1-.58*stabilisation);
    const rollTarget=-Math.atan(rollSlope)*rollGain-roll,pitchTarget=Math.atan(pitchSlope/lengthScale)*gn*.9+pitch;
    if(settle){
      st.rx=rollTarget;st.rz=pitchTarget;st.y=heave;st.vrx=st.vrz=st.vy=0;
    }else{
      // The springs integrate actual hull velocity rather than following short chop.
      const wr=TAU/Math.max(2.6,.92*b),wp=TAU/Math.max(1.2,.46*Math.sqrt(l)),wh=TAU/Math.max(1.2,.42*Math.sqrt(l));
      stepDampedSpring(st,'rx','vrx',rollTarget,wr,.28+.43*stabilisation,dt);
      stepDampedSpring(st,'rz','vrz',pitchTarget,wp,.72,dt);
      stepDampedSpring(st,'y','vy',heave,wh,.82,dt);
    }
  }
  g.position.set(x,st.y,z);g.rotation.set(st.rx,-psi,st.rz);
}
const ownDyn=newDyn();
const resetClearColor=new T3.Color();
function resetVisuals(){
  Object.assign(ownDyn,newDyn());ownDyn.pu=S.u;
  if(stops&&S.stage===0&&missionStart===0&&Math.hypot(S.x,S.y)>OCEAN_R1){
    pose(own,ownDyn,S.x,S.y,S.psi,LEN,BEAM,0,0,0,1,true);
  }else{own.position.set(S.x,0,S.y);own.rotation.set(0,-S.psi,0);}
  crew.forEach(person=>{person.visible=true;});updateBowCrew(false);
  setAftCrew();
  own.updateMatrixWorld(true);
  for(const obstacle of obstacles)if(obstacle.kind==='boat')obstacle.dyn=newDyn();
  for(const puff of puffs){puff.life=0;puff.sp.visible=false;}dN=0;dGeo.instanceCount=0;coolingJet.visible=false;
  for(const wake of U.uWake.value)wake.set(0,0,0,0);
  wkI=0;wkX=S.x;wkY=S.y;wkT=T;
  chainLinks.count=0;[...ropes,...leads,...whip,hose].forEach(mesh=>{mesh.visible=false;});
  sGeo.instanceCount=0;stamps.visible=false;foamAccumulator=0;foamLife=0;fC.set(cam.x,cam.y);fPrev.copy(fC);
  U.uFoamC.value.set(fC.x,fC.y,FW);U.tFoam.value=rtA.texture;
  shC.x=slip.x;shC.y=slip.y;
  clearFoamField();
  U.uWakeRidgeArea.value.w=0;
  resetUnderwaterWash();
}
function clearFoamField(){
  // Clear both ping-pong targets so old wash cannot bleed into a restarted berth.
  U.uFoamActive.value=false;
  if(renderer.getContext().isContextLost())return;
  const previousTarget=renderer.getRenderTarget(),previousAlpha=renderer.getClearAlpha();
  renderer.getClearColor(resetClearColor);
  try{
    renderer.setClearColor(0x000000,0);
    renderer.setRenderTarget(rtA);renderer.clear(true,false,false);
    renderer.setRenderTarget(rtB);renderer.clear(true,false,false);
  }finally{
    renderer.setClearColor(resetClearColor,previousAlpha);renderer.setRenderTarget(previousTarget);
  }
}
/* Reflections (High graphics, or Auto on a capable screen): the scene above the water, minus the sea, sky and white
   water, drawn from a camera mirrored in the sea surface into a half-size target, which the sea shader samples. */
const reflRT=new T3.WebGLRenderTarget(4,4,{minFilter:T3.LinearFilter,magFilter:T3.LinearFilter}),reflCam=new T3.PerspectiveCamera();
const reflClip=[{normal:new T3.Vector3(0,1,0),constant:0}],reflBias=new T3.Matrix4().set(.5,0,0,.5,0,.5,0,.5,0,0,.5,.5,0,0,0,1);
const reflV=new T3.Vector3(),reflT=new T3.Vector3(),reflM=new T3.Matrix4(),reflSize=new T3.Vector2();
camera.layers.enable(1);wingAftCamera.layers.enable(1);U.tRefl.value=reflRT.texture;
const reflectionsOn=()=>gfx==='high'||(gfx==='auto'&&!waterCoarse&&!qualityController.low&&qual>=.95);
function renderReflection(viewCamera=camera,split=null){
  const on=reflectionsOn();U.uRefl.value=on?1:0;if(!on)return;
  // Reuse the reflection target for both panes. Project into it just before the matching sea pass.
  renderer.getDrawingBufferSize(reflSize);
  const w=Math.max(4,Math.round(reflSize.x/(split&&!split.stacked?4:2)));
  const h=Math.max(4,Math.round(reflSize.y/(split?.stacked?4:2)));
  if(reflRT.width!==w||reflRT.height!==h)reflRT.setSize(w,h);
  reflM.extractRotation(viewCamera.matrixWorld);
  reflV.setFromMatrixPosition(viewCamera.matrixWorld);reflCam.position.set(reflV.x,-reflV.y,reflV.z);
  reflT.set(0,0,-1).applyMatrix4(reflM).add(reflV);reflT.y=-reflT.y;
  reflCam.up.set(0,1,0).applyMatrix4(reflM);reflCam.up.y=-reflCam.up.y;reflCam.lookAt(reflT);
  reflCam.near=viewCamera.near;reflCam.far=viewCamera.far;reflCam.updateMatrixWorld();reflCam.projectionMatrix.copy(viewCamera.projectionMatrix);
  // Reflection reverses the horizontal lens shift used beside the landscape helm.
  reflCam.projectionMatrix.elements[8]*=-1;
  reflCam.projectionMatrixInverse.copy(reflCam.projectionMatrix).invert();
  U.uReflMat.value.copy(reflBias).multiply(reflCam.projectionMatrix).multiply(reflCam.matrixWorldInverse);
  const prevTarget=renderer.getRenderTarget(),prevAlpha=renderer.getClearAlpha();renderer.getClearColor(resetClearColor);
  renderer.setRenderTarget(reflRT);renderer.setClearColor(0x000000,0);renderer.clippingPlanes=reflClip;
  try{renderer.render(scene3,reflCam);}finally{renderer.clippingPlanes=[];renderer.setRenderTarget(prevTarget);renderer.setClearColor(resetClearColor,prevAlpha);}
}
function resize(){
  AW=Math.max(1,app.clientWidth);AH=Math.max(60,app.clientHeight-topH);glc.style.top=topH+'px';glc.style.height=AH+'px';
  const pr=renderPixelRatio(AW,AH,devicePixelRatio||1,qual);
  if(bufferWidth!==AW||bufferHeight!==AH||bufferRatio!==pr){
    bufferWidth=AW;bufferHeight=AH;bufferRatio=pr;renderer.setPixelRatio(pr);renderer.setSize(AW,AH,false);
  }
  projectionDirty=true;
}
const v3a=new T3.Vector3(),v3b=new T3.Vector3(),v3c=new T3.Vector3(),v3d=new T3.Vector3();
/* mission set pieces: a fuel truck, the yard's gantry and crew, and the owner's jet */
const fxG=new T3.Group();scene3.add(fxG);
const box=(w,h,d,hex,r)=>new T3.Mesh(new T3.BoxGeometry(w,h,d),M(hex,r||.6));
const truck=new T3.Group();{
  const cab=box(2.3,2.4,2.4,'#c8372d');cab.position.set(3.4,1.7,0);
  const tank=new T3.Mesh(new T3.CylinderGeometry(1.25,1.25,6.2,14).rotateZ(Math.PI/2),M('#c9d0d4',.3));tank.position.set(-.6,2,0);
  const bed=box(8.4,.4,2.3,'#22282d');bed.position.set(.2,.75,0);truck.add(cab,tank,bed);
  for(const x of [-3,-1.4,3.2])for(const z of [-1.1,1.1]){const w=new T3.Mesh(new T3.CylinderGeometry(.5,.5,.4,10).rotateX(Math.PI/2),M('#14181b',.8));w.position.set(x,.5,z);truck.add(w);}
  fxG.add(truck);}
const hose=mkRope();hose.material=new T3.MeshBasicMaterial({color:col(0x1b1f22)});
const crane=new T3.Group();{
  for(const z of [-11.5,11.5]){const leg=box(.9,17,.9,'#2f6fb0');leg.position.set(0,10.1,z);const foot=box(4,.6,1.4,'#244f7c');foot.position.set(0,1.9,z);crane.add(leg,foot);}
  const beam=box(1.4,1.2,25,'#2f6fb0');beam.position.set(0,18.6,0);const hoist=box(1.6,1,1.6,'#f0c23a');hoist.position.set(0,17.4,0);
  const wire=box(.12,5,.12,'#14181b');wire.position.set(0,14.6,0);crane.add(beam,hoist,wire);fxG.add(crane);}
const yardCrew=Array.from({length:3},()=>{const figure=makeFigure('#ffd23f');fxG.add(figure);return figure;});
const jet=new T3.Group();{
  const wh='#f4f6f7',fus=new T3.Mesh(new T3.CylinderGeometry(.95,.95,11,14).rotateZ(Math.PI/2),M(wh,.35));
  const nose=new T3.Mesh(new T3.ConeGeometry(.95,3,14).rotateZ(-Math.PI/2),M(wh,.35));nose.position.x=7;
  const tailc=new T3.Mesh(new T3.ConeGeometry(.95,3.4,14).rotateZ(Math.PI/2),M(wh,.35));tailc.position.x=-7.2;
  const wing=box(2.6,.22,14.5,wh,.4);wing.position.set(-.6,-.5,0);
  const fin=box(2.4,2.8,.2,'#0f2a3a',.4);fin.position.set(-6.6,1.9,0);const stab=box(1.6,.16,5,wh,.4);stab.position.set(-7,3.2,0);
  const win=box(8,.34,1.94,'#0c1821',.15);win.position.set(.8,.35,0);
  jet.add(fus,nose,tailc,wing,fin,stab,win);
  for(const z of [-1.5,1.5]){const e=new T3.Mesh(new T3.CylinderGeometry(.42,.42,2.4,10).rotateZ(Math.PI/2),M('#aeb9c0',.3));e.position.set(-4.6,.7,z);jet.add(e);}
  for(const [x,z] of [[4.5,0],[-1,-1.6],[-1,1.6]]){const g=box(.25,1.1,.25,'#14181b');g.position.set(x,-1.4,z);jet.add(g);}
  jet.rotation.order='YZX';jet.visible=false;fxG.add(jet);}
const ownerF=makeFigure('#f7f3e8');ownerF.scale.setScalar(.85);ownerF.visible=false;fxG.add(ownerF);
function placeScriptedShoreCrew(figure,homeX,homeY,x,y){
  const area=shoreCrewArea(homeX,homeY);
  figure.visible=!!area;
  if(area){const [u,v]=insetCrewPoint(area,x,y);figure.position.set(u,area.height,v);}
}
function fxUpdate(dt){
  fxG.visible=!!stops;const party=!!stops&&(S.stage>=3||(S.done&&S.stage>=2));
  // party lights once the owner is aboard
  const pk=S.partyK==null?1:S.partyK;
  if(party&&pk>0){ownGlass.emissive.setHSL((T*.25)%1,.7,.45).multiplyScalar((.42+.12*Math.sin(T*4))*pk).lerp(col('#3d5470'),1-pk);discoL.color.setHSL((T*.25+.3)%1,.7,.5);discoL.intensity=(.35+.15*Math.sin(T*3))*pk*PARTY_LIGHT_SCALE;}
  else if(party){ownGlass.emissive.copy(col('#3d5470'));discoL.intensity=0;}
  else{ownGlass.emissive.copy(col('#1c2633'));discoL.intensity=0;}
  const model=previewHull();
  if(model)for(const window of model.glass)window.emissive.copy(ownGlass.emissive).multiplyScalar(.58);
  hose.visible=false;if(!stops)return;
  const svc=S.svc!=null;
  // Service props use the same fixed quays as the challenge berths.
  {
    const {slip:fuel,service}=stops[0],cs=Math.cos(fuel.h),sn=Math.sin(fuel.h);
    const active=S.stage===0&&(S.inPos||svc);
    const aft=active?(Math.cos(S.psi-fuel.h)>0?-1:1)*LEN*.46:-fuel.len*.45;
    const x=service.x+cs*aft,y=service.y+sn*aft;
    const area=shoreCrewArea(service.x,service.y);
    const [tx,ty]=area?insetCrewPoint(area,x,y):[x,y];
    if(truck.userData.berth!==fuel){
      truck.userData.berth=fuel;
      truck.position.set(tx,1.6,ty);
    }
    const dx=tx-truck.position.x,dy=ty-truck.position.z,d=Math.hypot(dx,dy);
    if(d>.3){
      const travel=Math.min(d,11*dt)/d;
      truck.position.x+=dx*travel;truck.position.z+=dy*travel;
      truck.rotation.y=-Math.atan2(dy,dx);
    }
    if(S.stage===0&&svc&&d<1){
      hose.visible=true;v3a.set(truck.position.x,3.1,truck.position.z);
      const qs=bollardSide({x:truck.position.x,y:truck.position.z},Math.cos(S.psi),Math.sin(S.psi),1);
      const stern=-LEN*.48,z=qs*BEAM*.4;
      const deckHeight=importedDeckLayout()?model.deckHeight(stern,z):null;
      v3b.set(stern,(deckHeight??deckY)+.5,z).applyMatrix4(own.matrixWorld);
      v3c.addVectors(v3a,v3b).multiplyScalar(.5);v3c.y=Math.max(v3a.y,v3b.y)+1.7+.12*Math.sin(T*6);setTube(hose,v3a,v3c,v3b,.11);
    }
  }
  {
    const {x,y,gantryX=x,rails:[low,high]}=stops[1].service,work=S.stage===1&&svc;
    crane.position.set(gantryX+(work?7*Math.sin(T*.36):0),0,(low+high)/2);
    crane.scale.z=(high-low)/23;
    yardCrew.forEach((figure,i)=>{
      const station=x+(i-1)*11;
      placeScriptedShoreCrew(figure,x,y,station+(work?3*Math.sin(T*1.3+i*2):0),y);
    });
    if(work&&Math.random()<dt*16){const sd=Math.random()<.5?-1:1;puff(S.x+rnd(-20,20)*SL,2+rnd(0,2.5),S.y+sd*BEAM*.55,true);}
  }
  {
    const {x,y}=stops[2].service,t=S.stage===2&&svc?S.svc:0;
    jet.visible=t>0&&t<7;
    if(jet.visible){
      const q=t/7;
      jet.position.set(x-330+720*q,28+50*(q-.5)**2,y-60);
      jet.rotation.z=.12*(q-.5);
    }
    ownerF.visible=t>=8&&t<13.4;
    if(ownerF.visible){
      const q=clamp((t-8)/5.2,0,1);
      placeScriptedShoreCrew(ownerF,x,y,x,y+12*(1-q));
    }
  }
}
// night: the sun sets into a moonlit, glassy calm
const SUN0=SUN.clone(),MOON=new T3.Vector3(.42,.36,-.83).normalize(),FOG0=FOG.clone(),FOGN=new T3.Color(.03,.045,.075);
let nightEnv0=null;
function applyNight(n){
  const e=n*n*(3-2*n);U.uNight.value=e;
  {const gm=M('#0c1821',.12,'#1c2633');if(EX.boatWindows)gm.emissive.setRGB(.11+.3*e,.15+.2*e,.2+.05*e);else gm.emissive.set('#1c2633');}chainLinks.material.emissive.setScalar(.95*e);
  SUN.copy(SUN0).lerp(MOON,e).normalize();
  sunL.intensity=(DAYLIGHT.key+(MOONLIGHT.key-DAYLIGHT.key)*e)*LIGHT_SCALE;
  sunL.color.copy(DAYLIGHT.sun).lerp(MOONLIGHT.sun,e);
  hemiL.intensity=(DAYLIGHT.fill+(MOONLIGHT.fill-DAYLIGHT.fill)*e)*LIGHT_SCALE;
  hemiL.color.copy(DAYLIGHT.sky).lerp(MOONLIGHT.sky,e);
  hemiL.groundColor.copy(DAYLIGHT.water).lerp(MOONLIGHT.water,e);
  FOG.copy(FOG0).lerp(FOGN,e);scene3.fog.color.copy(FOG);
  if(nightEnv0){env.wk=nightEnv0.wk*(1-e);env.sh=nightEnv0.sh*(1-e);}
}
function startNight(){if(S.nightOn)return;S.nightOn=true;S.night=S.night||0;nightEnv0={wk:env.wk,sh:env.sh};}
// safety net: if a bad number ever gets into the physics, put her back where she last was rather than lose the picture
let physGood=null,physWarned=false;
function physGuard(){
  const ok=isFinite(S.x+S.y+S.u+S.v+S.r+S.psi+S.roll);
  if(ok){physGood={x:S.x,y:S.y,psi:S.psi};return;}
  if(!physWarned){physWarned=true;try{console.warn('Stern-To physics recovered',JSON.stringify({lines:lines.map(l=>[l.state,l.L0,l.tl,l.strain]),anchors:S.anchors,fend:[S.fend,S.fendN,S.fStress],rpm:S.rpm,thr:S.thrAct,rud:S.rud}));}catch(e){}}
  const [x,y,heading]=scenarioStart();
  const g=physGood||{x,y,psi:heading*D2R};
  S.x=g.x;S.y=g.y;S.psi=g.psi;S.u=S.v=S.r=0;S.roll=0;S.thrAct=0;S.sternThrAct=0;S.rpm=S.rpm.map(v=>isFinite(v)?v:0);
  for(const l of lines){if(!isFinite(l.L0))l.L0=10;if(!isFinite(l.ten))l.ten=0;if(!isFinite(l.tl))l.tl=0;if(!isFinite(l.strain))l.strain=0;}
  S.anchors=S.anchors.filter(a=>isFinite(a.x+a.y+a.L0));
  toast('Steadied · something jumped in the physics',1600);
}
const hullHW=xm=>{const x=xm/SL;if(previewHull()||x>=21)return wetBeam(xm);
  const P=[[25,0],[19,2.9],[10,4.5],[-5,4.7],[-25,4.3]];if(x<=-25)return 4.3*SB;
  for(let i=0;i<P.length-1;i++)if(x<=P[i][0]&&x>=P[i+1][0]){const t=(P[i][0]-x)/(P[i][0]-P[i+1][0]),width=(P[i][1]+(P[i+1][1]-P[i][1])*t)*SB;
    return x>19?width+(wetBeam(xm)-width)*ssm(19,21,x):width;}
  return 4.5*SB;};
// Render the lines from the fairlead faces while keeping their force application points in the simulation.
function fairleadOrigin(xm,sd,aft=false){
  const station=Math.round(xm/SL);
  const fitting=ownModel.userData.fairleads.find(item=>item.station===station&&item.side===sd&&item.aft===aft);
  v3a.copy(fitting.exit.position).applyMatrix4(ownModel.matrixWorld);
  return fitting;
}
function aimMooringTube(mesh,fitting){
  const data=mesh.userData;
  data.startRadius=fitting.radius;
  data.throat=fitting.throat?(data.throat??new T3.Vector3()).copy(fitting.throat).applyQuaternion(own.quaternion):null;
}
// Weather and mission clocks advance with the simulation, including during frame catch-up.
const ANCHORAGE_REVEAL_TIME=4.5;
/* The mission opens in daylight: in from sea through the reef pass to the fuel dock. Dusk falls while she takes fuel,
   the run to the shipyard is in the dark, and dawn breaks while the yard works on her. The final leg runs on into dusk
   and night as before. */
function missionDawn(){
  if(!stops||S.nightOn)return null;
  const sv=S.svc!=null?clamp(S.svc/stops[S.stage].dur,0,1):null,sm=t=>t*t*(3-2*t);
  if(S.stage===0){if(sv!=null)S.duskK=Math.max(S.duskK||0,sv);return MISSION_NIGHT*sm(S.duskK||0);}
  if(S.stage===1){if(sv!=null)S.dawnK=Math.max(S.dawnK||0,sv);return MISSION_NIGHT*(1-sm(S.dawnK||0));}
  return S.stage===2?0:null;} /* the anchorage leg runs its own dusk */
function advanceMissionEnvironment(dt){
  {const n=missionDawn();if(n!=null&&Math.abs(n-(S.night||0))>1e-4){
    S.night=n;applyNight(n);if(S.stage===0&&n>MISSION_NIGHT*.3&&!S.duskSaid){S.duskSaid=true;toast('Night falling over the fuel quay',2400);}if(S.stage===1&&S.dawnK>0&&n<MISSION_NIGHT*.8&&!S.dawnSaid){S.dawnSaid=true;toast('Dawn breaking over the yard',2400);}}}
  if(stops&&stops[S.stage].anchor&&!S.nightOn&&state==='play'){
    const d=Math.hypot(slip.x-S.x,slip.y-S.y);
    if(!S.leg0)S.leg0={d:Math.max(d,80),wk:env.wk,wFrom:env.wFrom,sh:env.sh,peakSh:Math.min(selectedWeather.sh*6.5,1.7)};
    const f=clamp(1-d/S.leg0.d,0,1),ss=(a,b,x)=>{const t=clamp((x-a)/(b-a),0,1);return t*t*(3-2*t);},up=ss(0,.3,f),down=ss(.55,1,f);
    const sheltered=anchorageShelter(S.x,S.y),storm=up*(1-down);
    if(!S.kingDone&&sheltered===0&&S.y<NORTH_REEF_AHEAD_Y&&f>.38&&f<.62&&storm>.6){S.kingDone=true;KW.d=[0,1];KW.A=3.6*SL**.25;KW.pos=S.x*KW.d[0]+S.y*KW.d[1]-260;KW.on=true;S.kingSaid=0;toast('Larger swell ahead',2200);}
    env.sh=(S.leg0.sh+(S.leg0.peakSh-S.leg0.sh)*up)*(1-down)+S.leg0.sh*.08*down;
    env.oAmp=MISSION_SMALL_OFFSHORE+(MISSION_STORM_OFFSHORE-MISSION_SMALL_OFFSHORE)*storm;
    env.wk=Math.min(S.leg0.wk*(1+1.9*up),Math.max(S.leg0.wk,30))*(1-down)+6*down; /* capped so max weather stays big but sailable */
    const turn=((MISSION_ANCHORAGE.windFrom-S.leg0.wFrom+540)%360)-180;
    env.wFrom=(S.leg0.wFrom+turn*sheltered+360)%360;
    env.wk+=sheltered*(3-env.wk);
    env.sh+=sheltered*(.06-env.sh);
    env.oAmp+=sheltered*(.04-env.oAmp);
    if(KW.on&&sheltered>.7)KW.on=false;
    S.night=.85*ss(.3,1,f);applyNight(S.night);S.uw=ss(.6,1,f);S.partyK=1-ss(.3,.65,f);S.legF=f;
  }
  if(S.nightOn&&S.night<1){S.night=Math.min(1,S.night+dt/6);applyNight(S.night);}
  if(S.nightOn){S.uw=Math.min(1,(S.uw||0)+dt/3);S.partyK=Math.max(0,(S.partyK==null?1:S.partyK)-dt/3);}
  if(S.cineT!=null){
    if(!S.cineView){
      S.cineView={pitch,zoomMul,rotv,topDown,chase,x:camOff.x,y:camOff.y,targetX:(slip.x-S.x)*.25,targetY:(slip.y-S.y)*.25};
      if(!reduceMotion){topDown=false;chase=false;}
      allStop();releaseControls();refreshModalState();
      toast('Anchorage secured · mission complete',4500);
    }
    S.cineT+=dt;
    if(S.cineT>=(reduceMotion?0:ANCHORAGE_REVEAL_TIME)&&!S.cineDone){S.cineDone=true;finish('mission');refreshModalState();}
  }
  if(S.nightOn&&S.night>=1)S.calmT=(S.calmT||0)+dt;
  const shelteredBerth=yardDeparture(false)?.slip??slip,blend=1-Math.exp(-dt*.3);
  shC.x+=(shelteredBerth.x-shC.x)*blend;shC.y+=(shelteredBerth.y-shC.y)*blend;U.uSlip.value.set(shC.x,shC.y,GEO);
}
/* a single gull wheels wide over the harbour by day: one instanced draw, wings flap and glide */
const GULLS=1,gullGeo=new T3.BufferGeometry();gullGeo.setAttribute('position',new T3.Float32BufferAttribute([0,0,.1, -.15,.02,-.15, 0,0,-.05, 0,0,.1, 0,0,-.05, .15,.02,-.15, -.15,.02,-.15, -.85,.18,-.05, -.05,0,-.02, .15,.02,-.15, .05,0,-.02, .85,.18,-.05],3));gullGeo.computeVertexNormals();
const gulls=new T3.InstancedMesh(gullGeo,new T3.MeshBasicMaterial({color:0xe9eef0,side:T3.DoubleSide}),GULLS);gulls.frustumCulled=false;scene3.add(gulls);
const gullState=Array.from({length:GULLS},(_,i)=>({a:i*2.7+.8,r:70+i*40,h:22+i*6,w:.07,ph:i*2.1})),_gm=new T3.Matrix4(),_gr=new T3.Matrix4(),_gs=new T3.Vector3(),_gp=new T3.Vector3();
function updateGulls(dt){
  const show=(S?.night||0)<.35&&env.sh<1.1;gulls.visible=show;if(!show)return;
  const cx=cam.x,cy=cam.y;
  gullState.forEach((g,i)=>{g.a+=g.w*dt*(i%2?-1:1);const flap=Math.max(0,Math.sin(T*1.7+g.ph))>.2?Math.sin(T*9+g.ph):0;
    _gp.set(cx+Math.cos(g.a)*g.r,g.h+Math.sin(T*.4+g.ph)*1.5,cy+Math.sin(g.a)*g.r);
    _gs.set(1.6,1+.9*flap,1.6);_gm.makeRotationY((i%2?Math.PI:0)-g.a).multiply(_gr.makeRotationZ(Math.sin(T*.7+g.ph)*.25)).scale(_gs).setPosition(_gp);gulls.setMatrixAt(i,_gm);});
  gulls.instanceMatrix.needsUpdate=true;
}
// Two rows of strips approximate the curved flare. Each strip is clipped against
// the local water tangent, so an angled crest can wet one shoulder before the other.
const BOW_STRIPS=[
  {aft:.65,weight:.13},{aft:1.9,weight:.20},{aft:3.8,weight:.25},
  {aft:6.3,weight:.24},{aft:9,weight:.18}
].map(({aft,weight})=>{
  const x=BOW_TIP-aft,y0=.06,y1=1.50;
  return {x,weight,y0,y1,z0:hullHalfAt(x,y0),z1:hullHalfAt(x,y1),
    taper:(HULL_WL(x+.25)-HULL_WL(x-.25))*2};
});
const bowLower=new T3.Vector3(),bowUpper=new T3.Vector3();
function sampleBowContact(){
  const contact=S.bowContact??= {
    time:-Infinity, quiet:.35, armed:true, slam:null,
    sides:[-1,1].map(side=>({side,load:0,power:0,strips:BOW_STRIPS.map(()=>({wet:0,gap:0,x:0,z:0}))}))
  };
  const elapsed=T-contact.time;
  if(elapsed===0)return contact;
  const continuous=elapsed>0&&elapsed<=.12;
  const scale=Math.sqrt(SL),way=ssm(.75,3.8,S.u);
  const cs=Math.cos(RP),sn=Math.sin(RP);
  const blend=continuous?1-Math.exp(-elapsed/.10):1;
  for(const side of contact.sides){
    let energy=0,x=0,y=0,z=0,nx=0,nz=0;
    for(let i=0;i<BOW_STRIPS.length;i++){
      const {x:along,weight,y0,y1,z0,z1}=BOW_STRIPS[i],p=side.strips[i],model=previewHull();
      let taper=BOW_STRIPS[i].taper;
      if(model){
        const distance=(BOW_TIP-along)*SL, x=model.waterline.bow-distance, upper=model.flare.bow-distance;
        bowLower.set(x,.025,side.side*wetBeam(x));
        bowUpper.set(upper,1.45,side.side*model.flare.halfWidth(upper));
        taper=(wetBeam(x+.25)-wetBeam(x-.25))*2*SL/SB;
      }else{
        bowLower.set(rakeX(along,y0)*SL,y0*SL,side.side*z0*SB);
        bowUpper.set(rakeX(along,y1)*SL,y1*SL,side.side*z1*SB);
      }
      bowLower.applyMatrix4(own.matrixWorld);bowUpper.applyMatrix4(own.matrixWorld);
      const water=waveSampleAt(bowLower.x,bowLower.z);
      const gap=water.height-bowLower.y;
      const rise=bowUpper.y-bowLower.y-water.slopeX*(bowUpper.x-bowLower.x)-water.slopeZ*(bowUpper.z-bowLower.z);
      const wet=clamp(gap/Math.max(.3*SL,rise),0,1);
      if(continuous&&Math.hypot(bowLower.x-p.x,bowLower.z-p.z)<1.8+elapsed*Math.hypot(S.u,S.v)){
        const closing=clamp((gap-p.gap)/elapsed-.20*scale,0,3.4*scale);
        const grown=clamp((wet-p.wet)/elapsed,0,2.5);
        // Growth measures how much new plating the crest meets. Closing speed
        // gives added weight to a sharp hit and little weight to a slow wetting.
        const work=weight*grown*closing/scale;
        const out=-taper*SB/SL,n=Math.hypot(out,1);
        energy+=work;
        x+=(bowLower.x+(bowUpper.x-bowLower.x)*wet)*work;
        y+=(bowLower.y+(bowUpper.y-bowLower.y)*wet)*work;
        z+=(bowLower.z+(bowUpper.z-bowLower.z)*wet)*work;
        nx+=(cs*out-sn*side.side)/n*work;
        nz+=(sn*out+cs*side.side)/n*work;
      }
      p.gap=gap;p.wet=wet;p.x=bowLower.x;p.z=bowLower.z;
    }
    if(energy>1e-5){
      side.x=x/energy;side.y=y/energy;side.z=z/energy;
      const n=Math.hypot(nx,nz);
      side.nx=nx/n;side.nz=nz/n;
    }
    side.power=energy*way;
    side.load+=(clamp(side.power,0,2.4)-side.load)*blend;
  }
  contact.time=T;
  if(!continuous)contact.quiet=.35;
  return contact;
}
function updateBowSlam(dt,contact){
  if(state!=='play'||hold)return;
  const [port,starboard]=contact.sides;
  const load=Math.max(port.load,starboard.load);
  contact.quiet=load<.12?contact.quiet+dt:0;
  if(contact.quiet>.28&&!contact.slam)contact.armed=true;
  if(S.sprayQ){contact.slam=null;return;} // Collision and mission effects have their own burst.
  if(contact.armed&&load>.36&&Math.max(port.power,starboard.power)>.48){
    const cs=Math.cos(RP),sn=Math.sin(RP);
    contact.armed=false;
    contact.slam={age:0,stage:0,fx:cs,fz:sn,vx:S.u*cs-S.v*sn,vz:S.u*sn+S.v*cs,
      lobes:contact.sides.filter(side=>side.power>.15).map(side=>({
        x:side.x,y:side.y,z:side.z,nx:side.nx,nz:side.nz,side:side.side,strength:clamp(.54*side.power+.46*side.load,.22,2.6)
      }))};
  }
  const slam=contact.slam;
  if(!slam)return;
  slam.age+=dt;
  // Launch a broad sheet off the flare, then tear a finer fan from its edge.
  // The airborne sheet pieces stamp their own white water on touchdown.
  const phase=slam.age>=.085?2:1;
  for(;slam.stage<phase;slam.stage++){
    for(const {x,y,z,nx,nz,side,strength} of slam.lobes){
      const scale=Math.sqrt(SL),reach=scale*(.7+.85*Math.sqrt(strength));
      const ox=-slam.fz*side,oz=slam.fx*side;
      const peelX=.38*nx+.62*ox,peelZ=.38*nz+.62*oz;
      if(slam.stage===0){
        const impact={scale,strength,fx:slam.fx,fz:slam.fz,ox:peelX,oz:peelZ};
        for(let i=0,n=Math.round(4+6*strength);i<n;i++){
          const fan=rnd(-2.1,1.2)*scale,out=rnd(.34,.88)*scale;
          const px=x+peelX*out+slam.fx*fan,pz=z+peelZ*out+slam.fz*fan;
          const py=Math.max(y,sternSea(px,pz))+.12*scale;
          const q=puff(px,py,pz,false);if(!q)break;
          q.x=px;q.z=pz;q.spray=true;q.hull=true;q.bright=true;sprayKind(q,'sheet');
          q.sp.material.color.setHex(0xeef7f8);
          const throwSpeed=rnd(3.6,5.8)*reach,aft=fan*.48-rnd(.18,.9)*reach;
          q.vx=slam.vx*.43+peelX*throwSpeed+slam.fx*aft;
          q.vz=slam.vz*.43+peelZ*throwSpeed+slam.fz*aft;
          // The outer part of the fan stays low, while the closer sheets
          // lift higher and break up in the air.
          const low=ssm(.34,.88,out/scale);
          q.vx+=peelX*low*.8*reach;q.vz+=peelZ*low*.8*reach;
          q.vy=rnd(3.15,4.35)*reach*(1-.22*low);q.dr=rnd(.34,.56);q.g=9.8;
          q.life=q.max=.62+2*q.vy/q.g;q.s=rnd(.23,.43)*reach;
          q.bowImpact=impact;q.bowTear=rnd(.23,.41)-.045*low;
        }
      }else{
        for(let i=0;i<Math.round(5+7*strength);i++){
          const out=rnd(.7,1.55)*reach,fan=rnd(-2.3,1.6)*scale;
          const px=x+peelX*out+slam.fx*fan,pz=z+peelZ*out+slam.fz*fan;
          const throwSpeed=rnd(3,6.4)*reach,aft=fan*.5-rnd(.44,2.1)*reach,wy=sternSea(px,pz);
          drops(px,Math.max(y,wy)+rnd(.3,.75)*reach,pz,slam.vx*.34+peelX*throwSpeed+slam.fx*aft,rnd(2.7,4.75)*reach,
            slam.vz*.34+peelZ*throwSpeed+slam.fz*aft,Math.round(8+6*strength),1.28*reach,.017*scale,rnd(.85,1.55));
        }
      }
    }
  }
  if(slam.age>=.23)contact.slam=null;
}

/* The aft waterline probes keep little local splashes around the flat plating
   and transom corners. Their response is independent of a bow contact. */
const HP=[6,-20,-24.4].flatMap(x=>[-1,1].map(sd=>({x,sd,eta:0,hy:0,ok:false,imp:0})));
function updateHullImpacts(dt){
  const on=(state==='play'||state==='menu')&&!S.passing&&dt>0;
  if(!on){
    for(const p of HP)p.ok=false;
    if(S.bowContact)S.bowContact.time=-Infinity;
    if(S.passing&&S.bowContact)S.bowContact.slam=null;
    return;
  }
  updateBowSlam(dt,sampleBowContact());
  const c0=Math.cos(S.psi),s0=Math.sin(S.psi),k=Math.sqrt(SL),spd=Math.hypot(S.u,S.v),sw=windTo(),ws=windSpd()*.35;
  const slow=clamp((spd-.5)/4,0,1),lo=.3+.7*slow,big=k*1.25;
  const fitted=shipId==='gow'&&previewHull();
  for(const p of HP){
    const x=fitted?clamp(p.x*SL,waterHull.stern+.55,waterHull.bow-.55):p.x*SL;
    const width=fitted?wetBeam(x):(p.x<-24?HULL_SIDE(-24)*.8:HULL_WL(p.x))*SB;
    v3a.set(x,0,p.sd*width).applyMatrix4(own.matrixWorld);const eta=waveH(v3a.x,v3a.z),hy=v3a.y;
    let imp=0;
    if(p.ok&&dt<.1&&Math.hypot(v3a.x-p.wx,v3a.z-p.wz)<spd*dt*3+2){
      const relV=(eta-p.eta-hy+p.hy)/dt,wet=ssm(-.55*k,.2*k,eta-hy);
      imp=clamp((relV-.45*k)*.32/k,0,2.5)*wet;
    }
    p.imp+=(imp-p.imp)*(1-Math.exp(-dt/.08));p.eta=eta;p.hy=hy;p.wx=v3a.x;p.wz=v3a.z;p.ok=true;
    if(p.imp<.06||state!=='play'||hold)continue;
    const slope=fitted?wetBeam(x+.5)-wetBeam(x-.5)
      :(HULL_WL(clamp(p.x+.5,-25,25))-HULL_WL(clamp(p.x-.5,-25,25)))*SB/SL;
    const normal=Math.hypot(slope,1),nx=-slope/normal,nz=p.sd/normal;
    const hit=Math.min(1.6,p.imp),boost=.6+.35*p.imp;
    const ox=nx*c0-nz*s0,oz=nx*s0+nz*c0,grow=(.18+.1*hit)*(.45+.55*slow);
    for(let j=cnt2(p.imp*5*lo*dt*(puffLive<190?1:.3));j--;){
      const q=puff(v3a.x,Math.max(hy,eta)+.15,v3a.z,false);if(!q)break;
      const sheet=Math.random()<.3,tg=rnd(-.7,.7);
      const out=rnd(1.1,3.5)*boost*big*(sheet?.85:1)*(.15+.85*slow);
      q.spray=true;q.bright=true;sprayKind(q,sheet?'sheet':'drops');q.dr=sheet?rnd(.25,.5):rnd(.35,.7);
      q.sp.material.color.setHex(0xf1f6f7);q.life=q.max=sheet?rnd(.75,1.15):rnd(.6,1);
      q.s=(sheet?rnd(.25,.45):rnd(.18,.34))*big*grow;
      const clr=.5+q.s*.6;q.x=v3a.x+ox*clr;q.z=v3a.z+oz*clr;q.hull=true;
      q.vx=S.u*c0+ox*out-oz*tg*1.4+sw[0]*ws;q.vz=S.u*s0+oz*out+ox*tg*1.4+sw[1]*ws;
      q.vy=rnd(1.5,4.2)*boost*big*.75*(.35+.65*slow);
    }
    for(let j=cnt2(p.imp*40*lo*dt);j--;){
      const out=rnd(.9,3.5)*boost*big*(.15+.85*slow),up=rnd(1.2,4.2)*boost*big*.7*(.35+.65*slow),tg=rnd(-.9,.9);
      drops(v3a.x+ox*.6,Math.max(hy,eta)+.2,v3a.z+oz*.6,S.u*c0+ox*out-oz*tg*1.6+sw[0]*ws,up,
        S.u*s0+oz*out+ox*tg*1.6+sw[1]*ws,4,.5*boost,.018*k,rnd(.8,1.3),eta-.8);
    }
    const sea=ssm(.2,1.6,p.imp),reach=.3+.7*sea,near=(.25+.75*slow)*reach;
    for(let j=cnt2(p.imp*8*lo*dt);j--;){
      const out=rnd(.8,2.4)*boost*k*reach*(.04+.96*slow*slow);
      spawn(1,v3a.x+ox*rnd(.2,.8)*near,v3a.z+oz*rnd(.2,.8)*near,S.u*c0*.5+ox*out+rnd(-.4,.4)*near,
        S.u*s0*.5+oz*out+rnd(-.4,.4)*near,rnd(.45,.85)*big*(.4+.6*slow)*(.6+.4*sea),rnd(2,3.5)*(.5+.5*slow),.22*near);
    }
  }
}
function emitBowCrestMist(position,sd,speed,scale,dt){
  // Only a few small wisps leave the ordinary crest. The existing flare
  // spray handles the much larger bursts when the bow meets a swell.
  const strength=ssm(1.7,4.8,speed);
  const fx=Math.cos(RP),fz=Math.sin(RP),ox=-fz*sd,oz=fx*sd;
  for(let i=cnt2(7*strength*dt);i>0;i--){
    const station=rnd(.12,.47)*(BW_N-1),left=Math.floor(station);
    const crest=left*BW_R+5,weight=station-left;
    const sample=axis=>position[3*crest+axis]+(position[3*(crest+BW_R)+axis]-position[3*crest+axis])*weight;
    const x=sample(0)+ox*.18*scale,z=sample(2)+oz*.18*scale;
    const y=sample(1)+.12*scale;
    const q=puff(x,y,z,false);
    if(!q)return;
    q.x=x;q.z=z;q.spray=q.hull=q.crestMist=true;sprayKind(q,'mist');
    q.sp.material.color.setHex(0xe6f2f4).multiplyScalar(1-.55*U.uNight.value);
    q.vx=fx*speed*.47+ox*.55;q.vz=fz*speed*.47+oz*.55;
    q.vy=rnd(.36,.63)*scale;q.g=1.9;q.dr=1.4;
    q.s=rnd(.48,.72)*scale;q.life=q.max=rnd(.48,.67);
  }
}
function updateBowWave(dt){
  /* Built in world space on the real water surface, so the curl rides the waves instead of the hull. Its foam streams
     aft at the speed the water passes the hull. */
  const spd=S.u,sc=clamp(Math.sqrt(SL)*1.1,.45,1.35),k=state==='play'||state==='menu'?clamp((spd-.8)/3,0,1):0;
  v3a.set(STEM_X()-.8*SL,0,0).applyMatrix4(own.matrixWorld);
  const relativeWaterline=waveH(v3a.x,v3a.z)-v3a.y;
  const dive=Math.max(0,relativeWaterline-.08),[port,starboard]=S.bowContact?.sides??[null,null];
  const contactPush=Math.max(port?.load??0,starboard?.load??0);
  /* the bow riding the swell: how deep she sits in the sea right now (negative as she lifts clear over a crest or into a
     trough) and how fast she is plunging, both eased so the white water swells as she drives in and drains as she lifts */
  {const rq=Math.sqrt(SL),rv=dt>0&&S.bowRel!=null?(relativeWaterline-S.bowRel)/dt:0;S.bowRel=relativeWaterline;
    const ti=clamp(1+relativeWaterline*1.05/rq,.3,1.9),i0=S.bowImm??1;S.bowImm=i0+(ti-i0)*(1-Math.exp(-dt*(ti>i0?5:2.2)));
    const tp=clamp(rv/(1.3*rq),0,1.5),p0=S.bowPl||0;S.bowPl=p0+(tp-p0)*(1-Math.exp(-dt*(tp>p0?9:2.6)));
    const tl=clamp(-rv/(1.3*rq),0,1.2),l0=S.bowLo||0;S.bowLo=l0+(tl-l0)*(1-Math.exp(-dt*(tl>l0?6:2.2)));}
  {const tgt=Math.min(1.8,dive*1.7/Math.sqrt(SL)+contactPush*.75),p0=S.bowPush||0;
    S.bowPush=p0+(tgt-p0)*(1-Math.exp(-dt*(tgt>p0?7:1.8)));}
  bwAcc+=dt;while(bwAcc>=1/BW_HZ){bwAcc-=1/BW_HZ;bwHi=(bwHi+1)%bwHist.length;bwHist[bwHi]=S.bowPush;}
  const pushAt=d=>{
    const n=Math.min(bwHist.length-1,d/Math.max(spd,.6)*BW_HZ),lo=Math.floor(n);
    const a=bwHist[(bwHi-lo+bwHist.length)%bwHist.length],b=bwHist[(bwHi-lo-1+bwHist.length)%bwHist.length];
    return a+(b-a)*(n-lo);
  };
  bowWaveMat.uniforms.uStrength.value=k;bowWave.forEach(m=>{m.visible=k>.01;});quarterWave.forEach(m=>{m.visible=k>.01&&!!EX.quarter;});if(k<=.01)return;
  {const tgt=Math.min(1.8,.024*spd*spd)*sc*BOW_WASH,h1=S.bowH||0;S.bowH=h1+(tgt-h1)*(1-Math.exp(-dt*2.5));}
  const h0=S.bowH,Lw=LEN*(.11+.22*clamp(spd/8,0,1)),crestLimit=1.65*sc;
  const c=Math.cos(RP),sn=Math.sin(RP),ox=own.position.x,oz=own.position.z,pose=own.matrixWorld.elements;
  const bow=waterHull.bow;
  for(const m of bowWave){const sd=m.userData.sd,{position,uv,color}=m.geometry.attributes,arr=position.array;
    const side=clamp(1+sd*(S.v*.7+S.r*LEN*.25)/Math.max(spd,1),.45,1.6);
    const imm=S.bowImm??1,pl=S.bowPl||0,impact=clamp((sd<0?port:starboard)?.load??0,0,1.6);
    const h=h0*side*imm*(1+.19*pl);
    for(let i=0;i<BW_N;i++){
      const t=i/(BW_N-1),distance=t*Lw,x=bow-.42*SL-distance;
      const profile=1.50*(1-Math.exp(-t/.09))*Math.pow(1-t,1.55),push=pushAt(bow-x);
      const flow=distance-trOdo+sd*13.7;
      // Slow eddies alter the crest and its outward reach together as they pass down the hull.
      const ripple=1+.08*Math.sin(flow*.43)+.045*Math.sin(flow*1.13+1.3)+.02*Math.sin(flow*2.71+4.2);
      const strike=impact*(1-ssm(2*SL,9*SL,distance))*ssm(0,.035,t);
      const hp=crestLimit*Math.tanh((h*(profile+.31*push*Math.sqrt(profile))+.32*strike*sc)/crestLimit)*ripple;
      const reach=(1+.40*push+.18*pl+.21*strike)*(1+.075*Math.sin(flow*.71+2.2));
      const spread=.32*sc+distance*(.105+.06*push);
      const presence=ssm(0,.075,t)*(1-ssm(.58,1,t));
      bwSlice(arr,uv.array,i,x,sd,hp,reach,spread,flow,c,sn,ox,oz,color.array,presence,pose,true);
    }
    refreshWaveSheet(m);
    // Fine spray comes off the ordinary running crest; a breaking wave uses
    // the staged flare burst above. Water left on the flare falls as she lifts.
    if(state==='play'&&!hold&&dt>0){
      if(!S.bowContact?.slam&&!S.sprayQ)emitBowCrestMist(arr,sd,spd,sc,dt);
      const c0=Math.cos(S.psi),s0=Math.sin(S.psi),ox=-s0*sd,oz=c0*sd;
      const rate=Math.pow(Math.max(0,spd-1.6),1.23)*18*sc*BOW_WASH;
      for(let j=cnt2(rate*dt);j--;){
        const i=1+Math.floor(Math.pow(Math.random(),1.5)*(BW_N-6)),o=(i*BW_R+5)*3;
        const out=rnd(.3,1.3),up=rnd(.25,.95),fw=S.u*rnd(.15,.5);
        drops(arr[o],arr[o+1]+.08,arr[o+2],c0*fw+ox*out,up,s0*fw+oz*out,3,.3,.012*sc,rnd(.35,.75),arr[o+1]-.7);
      }
      for(let j=cnt2((S.bowLo||0)*11*sc*ssm(1.4,2.8,spd)*dt);j--;){
        const xm=STEM_X()-rnd(.3,6)*SL,ym=rnd(.4,1.6)*SL;
        const model=previewHull();
        if(model)v3a.set(xm,Math.min(1.45,ym),sd*(model.flare.halfWidth(xm)+.13));
        else v3a.set(rakeX(xm/SL,ym/SL)*SL,ym,sd*(hullHalfAt(xm/SL,ym/SL)*SB+.13));
        v3a.applyMatrix4(own.matrixWorld);
        const out=rnd(.2,.65),fw=S.u*.85;
        drops(v3a.x,v3a.y,v3a.z,c0*fw+ox*out,rnd(-.4,.05),s0*fw+oz*out,2,.15,.011*sc,rnd(.4,.8),waveH(v3a.x,v3a.z)-.4);
      }
    }
  }
  /* A low shoulder thins into the surface before the hull's corner turns in to the transom. */
  if(EX.quarter){const hq=Math.min(.42,.005*spd*spd)*sc,x0=waterHull.stern+LEN*.24,Lq=LEN*.24-.15*SL;
    for(const m of quarterWave){const sd=m.userData.sd,arr=m.geometry.attributes.position.array,ua=m.geometry.attributes.uv.array;
      const side=clamp(1+sd*(S.v*.6+S.r*LEN*.2)/Math.max(spd,1),.58,1.42),h=hq*side;
      for(let i=0;i<BW_N;i++){
        const t=i/(BW_N-1),distance=t*Lq,x=x0-distance,flow=distance+LEN*.37-trOdo+sd*9.1;
        const rise=ssm(0,.43,t),fall=1-ssm(.48,.94,t);
        const roll=1+.09*Math.sin(flow*.5)+.055*Math.sin(flow*1.4+2.1);
        bwSlice(arr,ua,i,x,sd,h*rise*fall*roll,1,.34*sc+.52*sc*t,flow,c,sn,ox,oz,m.geometry.attributes.color.array,rise*fall*.64,pose);
      }
      refreshWaveSheet(m);
      /* A few fine droplets peel off the part still in contact with the hull. */
      if(spd>2&&state==='play'&&!hold){const c0=Math.cos(S.psi),s0=Math.sin(S.psi),ox2=-s0*sd,oz2=c0*sd;
        for(let j=0,mm=cnt2((spd-2)*6*sc*dt);j<mm;j++){const i=Math.floor(BW_N*(.30+.37*Math.random())),o=(i*BW_R+5)*3;
          drops(arr[o],arr[o+1]+.05,arr[o+2],S.u*c0*.6+ox2*rnd(.2,.9),rnd(.2,.8),S.u*s0*.6+oz2*rnd(.2,.9),3,.25,.012*sc,rnd(.3,.6),arr[o+1]-.6);}}}}
}
// Flush fittings in the bilge and across the transom. The angles follow the
// local plating so the bow and stern lamps fan out with the shape of the yacht.
const underwaterFixtures=[
  ...[-20.6,-10.7,-.7,9.2,17.4].flatMap(x=>{
    const y=-.92,section=along=>submergedHullHalfWidth(along,y);
    const beam=section(x),ahead=(section(x-.2)-section(x+.2))/.4;
    return [-1,1].map(side=>({x:rakeX(x,y),y,z:side*(beam+.06),ahead,side}));
  }),
  ...[-1,1].map(side=>({x:rakeX(-25,-.96)-.06,y:-.96,z:side*1.62,ahead:-1,side:side*.22}))
];
U.uUnderwaterLight={value:underwaterFixtures.map(()=>new T3.Vector4())};
U.uUnderwaterFacing={value:underwaterFixtures.map(()=>new T3.Vector3())};
function syncUnderwaterLights(){
  if(U.uUW.value<=0)return;
  underwaterFixtures.forEach(({x,y,z,ahead,side},i)=>{
    v3a.set(x*SL,y*SL,z*SB).applyMatrix4(own.matrixWorld);
    const wet=ssm(.025,.43,waveH(v3a.x,v3a.z)-v3a.y);
    U.uUnderwaterLight.value[i].set(v3a.x,v3a.y,v3a.z,wet);
    U.uUnderwaterFacing.value[i].set(ahead*SB/SL,-.14,side).normalize().applyQuaternion(own.quaternion);
  });
}
function sync3D(dt,viewHeight=AH){
  if(pirate){pirate.arm.rotation.z=-.4+Math.sin(T*6)*.9;pirate.arm.rotation.x=Math.sin(T*3)*.3;pirate.g.position.y=1.9+Math.abs(Math.sin(T*3))*.25;}
  // The camera and lights follow the fixed-step mission state.
  {const q=S.cineT==null?0:clamp((S.cineT-1.2)/2.2,0,1);anchMast.scale.y=Math.max(.001,q);anchMast.visible=q>0;anchLamp.visible=q>=1;}
  {const nv=U.uNight.value;navGlow.forEach(g=>{g.material.opacity=nv*.55;g.visible=nv>.02;});}
  yachtLighting.setNight(U.uNight.value);
  U.uUW.value=Math.max(S.uw||0,ssm(.4,.75,U.uNight.value)); /* the yacht's underwater lights come on after dark */
  ropePx=.75*2*Math.tan(camera.fov*D2R/2)/Math.max(200,viewHeight||720);
  U.uT.value=T;if(state!=='play'||hold)setWaves(); /* in play only the fixed sim step rebuilds the sea, so the swell is identical at any refresh rate */
  syncWavePhase();WV.forEach((w,i)=>{uPh[i]=w.ph;});updateWakeBounds();U.uCloud.value=EX.cloudShadow?1:0;U.uQuarter.value=EX.quarter?1:0;U.uKing.value.set(KW.d[0],KW.d[1],KW.pos,KW.on?KW.A:0);U.uSlip.value.set(shC.x,shC.y,GEO);
  // heel in the turn, trim with the throttle, and a lurch when she hits something
  ownDyn.acc+=((S.u-ownDyn.pu)/Math.max(dt,.001)-ownDyn.acc)*(1-Math.exp(-dt*3));ownDyn.pu=S.u;
  if(S.kick){ownDyn.vrx+=(Math.random()<.5?-1:1)*Math.min(.25,S.kick*.12);ownDyn.vrz-=.04*Math.min(2,S.kick);S.kick=0;}
  /* Displacement yachts heel outward in a turn (centripetal load below a high centre of gravity) and trim a little
     by the stern as they approach hull speed. */
  const fr=Math.max(0,S.u)/Math.sqrt(9.81*LEN),ac=S.u*S.r,ss=(a,b,x)=>{const t=clamp((x-a)/(b-a),0,1);return t*t*(3-2*t);};
  const heel=clamp(ac*.055,-.07,.07);
  const trim=clamp(ownDyn.acc*.03,-.04,.04)+.012*ss(.12,.4,fr);
  if(!isFinite(ownDyn.y+ownDyn.rx+ownDyn.rz+ownDyn.acc))Object.assign(ownDyn,newDyn());
  pose(own,ownDyn,RX,RY,RP,LEN,BEAM,S.roll*.6+heel-(S.listV||0),trim,dt);
  stabiliserFins.forEach((fin,i)=>{
    fin.visible=S.stabiliserTravel>.001;
    if(fin.visible)fin.scale.z=(i===0?-1:1)*BEAM*.18*S.stabiliserTravel;
  });
  const c0=Math.cos(RP),s0=Math.sin(RP);
  U.uShip.value.set(own.position.x,own.position.z,c0,s0);
  U.uSlop.value=Math.min(.22,Math.abs(ownDyn.vy)*.45+Math.abs(ownDyn.vrx)*1.4);
  U.uHull.value.set(LEN/2,BEAM/2,S.u,S.v);
  /* Use the boot-stripe plane as the contact height. The displaced crest
     feeds the first few rises recorded along the path of the transom. */
  // Water probes only read the hull pose. Update its fittings with the rest of the scene.
  {own.updateWorldMatrix(true,false);v3a.set(0,1,0).applyQuaternion(own.quaternion);
    U.uHullPl.value.set(own.position.y,-(v3a.x*c0+v3a.z*s0)/v3a.y,(v3a.x*s0-v3a.z*c0)/v3a.y,1);
    const sc=clamp(SL,.35,1.6),way=ssm(.6,3.4,S.u);
    let pressed=0,across=0;
    if(way>0)for(let side=-1;side<=1;side++){
      const x=waterHull.stern+.24*sc;
      v3a.set(x,0,side*Math.min(BEAM*.26,wetBeam(x)*.78)).applyMatrix4(own.matrixWorld);
      const displaced=way*sternCrestDrop(waveH(v3a.x,v3a.z)-v3a.y,sc);
      pressed+=displaced*(side===0?.5:.25);
      across-=side*displaced;
    }
    // The path runs aft, so its positive cross-track direction is local port.
    const sternSway=S.v-S.r*LEN*.42;
    const sideLoad=way*clamp(.38*across/sc-.32*sternSway/Math.max(2,S.u),-.38,.38);
    S.stBank=(S.stBank||0)+(sideLoad-(S.stBank||0))*(1-Math.exp(-dt*5));
    S.stDn=(S.stDn||0)+(pressed-(S.stDn||0))*(1-Math.exp(-dt*8));
    const lift=Math.min(S.stDn*.62,.56*sc);
    S.stLump=(S.stLump||0)+(lift-(S.stLump||0))*(1-Math.exp(-dt/.58));
    U.uStern.value.set(way,Math.min(S.stLump,.56*sc*way));
  }
  syncUnderwaterLights();
  updateTrail(dt);updateHullImpacts(dt);updateBowWave(dt);
  if(ownModel&&ownModel.userData.radar)ownModel.userData.radar.rotation.y+=dt*2.6;
  if(state==='play'&&!hold&&dt>0){
    // Viewed from aft, the tops of both screws turn toward the centreline in ahead gear.
    previewHull()?.propellers?.forEach((propeller,i)=>{
      propeller.rotation.x=(propeller.rotation.x+(i===0?-1:1)*physics.propHandedness*S.rpm[i]*16*dt)%TAU;
    });
  }
  updateGulls(dt);
  for(const o of obstacles)if(o.kind==='boat'&&o.mesh.userData.radar)o.mesh.userData.radar.rotation.y+=dt*2.2;
  for(const q of buoys)if(q.m){const water=waveSampleAt(q.x,q.y);q.m.position.y=water.height-.2;q.m.rotation.x=clamp(-Math.atan(water.slopeZ),-.25,.25);q.m.rotation.z=clamp(Math.atan(water.slopeX),-.25,.25);}
  updateGlows();
  for(const o of obstacles)if(o.kind==='boat'){o.dyn=o.dyn||newDyn();
    // moored boats surge on their lines with each swell, and roll and pitch more freely than a boat under way
    const moving=o.tr&&o.tr.st==='go',w0=WV[0],sg=moving?0:w0.amp*shelter(o.x,o.y)*1.6*Math.sin(w0.k*(w0.dx*o.x+w0.dz*o.y)-w0.ph-.8);
    pose(o.mesh,o.dyn,o.x+w0.dx*sg,o.y+w0.dz*sg,o.psi,o.l,o.b,0,0,dt,moving?1:2.4);}
  updateMooringLines();
  updateBowCrew(dt>0);
  if(!previewHull()){
    crew[1].position.y=crewDeck(crew[1].position.x);
    crew[2].position.y=crewDeck(crew[2].position.x);
  }
  const fittedPocket=Boolean(previewHull()?.hawseSection);
  const stowedTilt=previewHull()?.stowedAnchorTilt??GOW_STOWED_ANCHOR_TILT;
  {
    const workingScale=anchorGear.anchorScale;
    for(let i=0;i<2;i++){
      const m=anchorModels[i],side=i?1:-1,hawse=anchorHawse[i],socket=hawse.position;
      const anchor=S.anchors.find(a=>a.side===side);
      const workingY=socket.y-ANCHOR_EYE_Y*workingScale;
      const retrieving=!anchor&&S.weigh[side]>0;
      let drop=0;
      if(anchor){
        anchor.t=(anchor.t??2)+dt;
        drop=Math.min(1,anchor.t/.9)**2;
      }else if(retrieving){
        S.weigh[side]=Math.max(0,S.weigh[side]-dt/1.2);
        drop=S.weigh[side];
      }
      // Fit the stowed anchor to the pocket face. Ease out to the working pose as the chain takes its weight.
      const seated=fittedPocket?1-ssm(0,.16,drop):0;
      const scale=workingScale+(GOW_STOWED_ANCHOR_SCALE-workingScale)*seated;
      const y=workingY-drop*(socket.y+2.5)+(socket.y-.015-workingY)*seated;
      const z=socket.z+(fittedPocket?side*(.16*ssm(0,.32,drop)-.03*seated):0);
      if(retrieving&&y>-.3&&y<workingY-.4&&Math.random()<dt*30){
        v3a.set(socket.x,y,z).applyMatrix4(own.matrixWorld);
        const q=puff(v3a.x,v3a.y,v3a.z,false);
        if(q){q.spray=true;q.sp.material.color.setHex(0xdfe8ec);q.life=q.max=rnd(.5,.9);q.s=rnd(.25,.45);q.vx=rnd(-.3,.3);q.vz=rnd(-.3,.3);q.vy=rnd(-.5,.3);}
      }
      m.visible=!anchor||drop<1;
      m.scale.setScalar(scale);
      m.position.set(socket.x,y,z);
      m.rotation.set(side*stowedTilt*seated,hawse.userData.yaw,0,'YXZ');
    }
  }
  hands.forEach((h,i)=>{
    const area=shoreCrewArea(h.x,h.y),figure=handF[i];
    figure.visible=!!area;
    if(area)figure.position.set(h.x,area.height,h.y);
  });
  for(let i=hands.length;i<2;i++)handF[i].visible=false;
  own.updateMatrixWorld();fxUpdate(dt);
  // fenders squash on contact, glow red as they are overloaded, and a burst one flies off
  fenderG.children.forEach((m,i)=>{const sd=i&1,out=(i>>1)+1<=S.fendN[sd]+.001,pt=S.fPop[i],b=m.userData.b;
    if(m.userData.hanger)m.userData.hanger.visible=pt===0;
    if(pt>0){S.fPop[i]=pt+dt;m.visible=out&&pt<1.3;m.material=fendRed;m.position.set(b.x,b.y+11*pt-12*pt*pt,b.z+(sd?1:-1)*7*pt);m.rotation.set(pt*14,0,pt*9);m.scale.setScalar(Math.max(.2,1-pt*.6));}
    else{const q=S.fSq[sd];m.visible=out;m.material=fendMat[sd];m.position.copy(b);m.rotation.set(0,0,0);m.scale.set(1+q*.35,1,1-q*.5);}});
  for(let i=0;i<2;i++){const k=clamp((S.fStress[i]-.9)/1.1,0,1);fendMat[i].color.setRGB(.014+.9*k,.02,.024);fendMat[i].emissive.setRGB(.5*k*(.6+.4*Math.sin(T*18)),0,0);}
  let nLinks=0;
  for(let i=0;i<2;i++){const sd=i?1:-1,A=S.anchors.find(a=>a.side===sd),movingEye=A?A.t<.95:S.weigh[sd]>0;if(!A&&!movingEye)continue;
    const settled=movingEye?0:ssm(.95,1.36,A.t);
    const hp=anchorHawse[i].position;anchorHawse[i].getWorldPosition(v3a);
    // Both ends inherit their real object transforms, including hull scale, heel and pitch.
    if(movingEye){
      const eye=anchorEyes[i];
      // The first links are inside the pocket until the shackle clears the opening.
      if(fittedPocket&&v3b.copy(eye.position).applyMatrix4(anchorModels[i].matrix).y>=hp.y)continue;
      eye.getWorldPosition(v3b);
    }
    let taut=1;
    if(!movingEye){
      /* The chain leaves the hawse at the angle a hanging chain would take: straight up and down while the
         anchor is under the bow, opening out progressively as she falls back, and pulling straight when tight. */
      const dh=Math.hypot(A.x-v3a.x,A.y-v3a.z),rise=Math.max(.5,v3a.y)+anchorGear.depth;
      const slack=Math.max(0,A.L0-Math.hypot(dh,rise));const ld=clamp(A.load||0,0,1);taut=Math.max(clamp(1-slack/(rise*.8+2),0,1),ld);
      const tanA=dh/rise*Math.pow(taut,1.3)*(1+.8*ld),drop=Math.max(.5,v3a.y+2.5)*(1-.35*ld); /* under load the chain lifts and runs flatter towards the anchor */
      v3d.set(A.x,v3a.y,A.y);own.worldToLocal(v3d);let lx=v3d.x-hp.x,lz=v3d.z-hp.z;const ll=Math.hypot(lx,lz);
      const out=Math.min(drop*tanA,dh);lx=ll>1e-4?lx/ll*out:0;lz=ll>1e-4?lz/ll*out:0;
      { /* hang just clear of the hull side: when the chain leads aft, where the hull widens, push it out far enough to clear it */
        const section=previewHull()?.hawseSection,hz0=Math.abs(hp.z),xe=hp.x+lx,xm=hp.x+lx*.5;
        const clr=x=>(section?section.halfWidth(x):HULL_SIDE(clamp(x/SL,-25,25))*SB)+.3*anchorGear.linkScale-hz0;
        const need=Math.max(.35,clr(xe),2*clr(xm),clr(hp.x+lx*.25)*4);if(lz*sd<need)lz=sd*need;}
      v3b.set(hp.x+lx,hp.y-drop,hp.z+lz);own.localToWorld(v3b);v3b.y=-2.5;
      if(settled<1){anchorEyes[i].getWorldPosition(v3d);v3b.lerpVectors(v3d,v3b,settled);taut=1+(taut-1)*settled;}
    }
    const span=v3a.distanceTo(v3b);if(span<1e-5)continue;
    /* slack chain drops from the hawse before curving away; tight chain runs straight */
    v3c.addVectors(v3a,v3b).multiplyScalar(.5);if(!movingEye){v3c.x+=(v3a.x-v3c.x)*(1-taut)*.6;v3c.z+=(v3a.z-v3c.z)*(1-taut)*.6;
      const ld=clamp(A.load||0,0,1.5);if(ld>.5)v3c.y+=Math.sin(T*38+i*2)*.05*(ld-.5); /* a bar-tight chain shivers */
      if(ld>.85&&!(A.snapT>T-1.2)&&(A.ldPrev||0)<=.85){A.snapT=T;v3d.copy(v3a).lerp(v3b,.92); /* snatching tight: water jumps off the chain where it enters the sea */
        for(let k=0;k<6;k++)spawn(1,v3d.x+rnd(-.6,.6),v3d.z+rnd(-.6,.6),rnd(-1,1),rnd(-1,1),rnd(.4,.8),rnd(.8,1.6),.5);
        for(let k=0;k<5;k++){const q=puff(v3d.x,Math.max(.2,v3d.y+.3),v3d.z,false);if(!q)break;q.spray=true;q.mist=Math.random()<.6;q.bright=true;q.dr=1.2;q.g=9.8;q.sp.material.color.setHex(0xeef3f5);
          q.life=q.max=rnd(.5,.9);q.s=rnd(.2,.4);q.vx=rnd(-.8,.8);q.vz=rnd(-.8,.8);q.vy=rnd(1.5,3);}}
      A.ldPrev=ld;}
    /* links ride on the chain itself: as chain pays out or heaves in they slide out of / back into the pocket, and the paint marks travel with them */
    const Lc=v3a.distanceTo(v3c)+v3c.distanceTo(v3b),ls=anchorGear.linkScale,P=.2*ls;
    const V=movingEye?Lc:Lc+Math.max(0,A.L0-Lc)*settled,limit=Math.min(LINK_MAX,nLinks+LINK_MAX/2); /* keep a link budget for each hawse */
    // Draw from the pocket downward, so a full pool can only shorten the submerged tail.
    for(let j=Math.ceil(V/P),j0=Math.max(0,Math.ceil((V-Lc)/P));j>=j0&&nLinks<limit;j--){
      const c=j*P,t=clamp((V-c)/Lc,0,1),u=1-t;
      _q.set(u*u*v3a.x+2*u*t*v3c.x+t*t*v3b.x,u*u*v3a.y+2*u*t*v3c.y+t*t*v3b.y,u*u*v3a.z+2*u*t*v3c.z+t*t*v3b.z);
      _t.set(2*u*(v3c.x-v3a.x)+2*t*(v3b.x-v3c.x),2*u*(v3c.y-v3a.y)+2*t*(v3b.y-v3c.y),2*u*(v3c.z-v3a.z)+2*t*(v3b.z-v3c.z)).normalize();
      if(c>V)_q.addScaledVector(_t,V-c); // the next link slides inside the pocket; the visible run never floats clear of it
      _n.crossVectors(_t,_up);if(_n.lengthSq()<1e-6)_n.set(1,0,0);_n.normalize();_b.crossVectors(_t,_n);
      if(j%2)_lm.makeBasis(_t,_b,_n.negate());else _lm.makeBasis(_t,_n,_b);_lm.scale(v3d.set(ls,ls,ls));_lm.setPosition(_q);
      chainLinks.setMatrixAt(nLinks,_lm);const kk=Math.floor(c/10),m=c-kk*10;
      chainLinks.setColorAt(nLinks,kk>=1&&m<2?markC[(kk-1)%5]:(j%2?chainC:chainL));nLinks++;}
  }
  chainLinks.count=nLinks;uploadActive(chainLinks.instanceMatrix,nLinks);if(chainLinks.instanceColor)uploadActive(chainLinks.instanceColor,nLinks);
  lines.forEach((ln,i)=>{
    const r=ropes[i],ld=leads[i],st=ln.state;r.visible=st==='haul'||st==='fast';ld.visible=st==='throw'||st==='haul';
    if(!r.visible&&!ld.visible)return;
    if(!ln.side)lineSide(ln);
    const fitting=fairleadOrigin(ln.a,ln.side,Boolean(ln.aft));
    if(r.visible)aimMooringTube(r,fitting);
    if(ld.visible)aimMooringTube(ld,fitting);
    v3b.set(ln.bol.x,(ln.bol.top||1.6)+.5,ln.bol.y);
    if(st==='throw'){
      if(!ln.good){const d=ln.dist||1;v3b.set(ln.fx+(ln.bol.x-ln.fx)/d*ln.reach,.2,ln.fy+(ln.bol.y-ln.fy)/d*ln.reach);}
      const t=Math.min(1,ln.t),arc=Math.sin(Math.PI*t)*5;v3b.lerpVectors(v3a,v3b,t);v3b.y+=arc*.4;v3c.addVectors(v3a,v3b).multiplyScalar(.5);v3c.y+=arc;
      setTube(ld,v3a,v3c,v3b,.03);
    }else if(st==='haul'){
      const qTop=(ln.bol.top||1.6)+.3;v3c.addVectors(v3a,v3b).multiplyScalar(.5);v3c.y=Math.max(qTop,v3c.y-1.2);setTube(ld,v3a,v3c,v3b,ropeRad(.02,v3c));
      const t=Math.max(.03,ln.prog),u1=1-t;v3d.copy(v3a).multiplyScalar(u1*u1).addScaledVector(v3c,2*u1*t).addScaledVector(v3b,t*t);
      v3c.lerpVectors(v3a,v3c,t);setTube(r,v3a,v3c,v3d,ropeRad(lineGear.radius,v3c));r.material.color.copy(ROPE_WHITE);
    }else{
      const d=Math.hypot(ln.bol.x-ln.fx,ln.bol.y-ln.fy);v3c.addVectors(v3a,v3b).multiplyScalar(.5);v3c.y=Math.max((ln.bol.top||1.6)+.3,v3c.y-Math.min(3,Math.sqrt(Math.max(0,ln.L0-d)*d)*.35)); /* at worst it rests on the quay edge, never through it */
      const sx=ln.strain||0;v3c.y+=Math.sin(T*70)*sx*.3;setTube(r,v3a,v3c,v3b,ropeRad(lineGear.radius+Math.min(.06,sx*.05),v3c));
      ln.loadS=(ln.loadS||0)+((ln.ten||0)/(50e3*LK)-(ln.loadS||0))*(1-Math.exp(-dt/.8));ln.redS=(ln.redS||0)+((sx>.35?1:0)-(ln.redS||0))*(1-Math.exp(-dt/.4));
      r.material.color.copy(ROPE_WHITE).lerp(ROPE_AMBER,clamp((ln.loadS-.75)/.5,0,1)).lerp(ROPE_RED,clamp(ln.redS,0,1)); /* eases white to amber to red, no flicker */
    }
  });
  // a parted line whips back from both ends
  if(S.snap){const sn=S.snap;sn.t+=dt;const q=sn.t/1.1;whip[0].visible=whip[1].visible=q<1;
    if(q<1){const e=1-q,w=Math.sin(sn.t*16)*7*e,mx=(sn.ax+sn.bx)/2,mz=(sn.ay+sn.by)/2;
      aimMooringTube(whip[0],fairleadOrigin(sn.a,sn.side,sn.aft));
      v3b.set(v3a.x+(mx-v3a.x)*e+w*.5,v3a.y+2+6*e*Math.abs(Math.sin(sn.t*11)),v3a.z+(mz-v3a.z)*e-w*.5);v3c.set((v3a.x+v3b.x)/2-w,v3a.y+5*e,(v3a.z+v3b.z)/2+w);setTube(whip[0],v3a,v3c,v3b,.13);
      v3a.set(sn.bx,sn.top+.5,sn.by);v3b.set(sn.bx+(mx-sn.bx)*e-w*.5,sn.top+1+6*e*Math.abs(Math.cos(sn.t*11)),sn.by+(mz-sn.by)*e+w*.5);v3c.set((v3a.x+v3b.x)/2+w,sn.top+5*e,(v3a.z+v3b.z)/2-w);setTube(whip[1],v3a,v3c,v3b,.13);}
    else S.snap=null;}
  else whip[0].visible=whip[1].visible=false;
  const innerStage=innerBasinStage();
  slipG.visible=!(stops&&S.done)&&!canalGatePending()&&!(LV.pier66&&S.mode!=='arrive')&&
    (!innerStage||innerStage==='berth');
  basinGuide.visible=state==='play'&&(innerStage==='inlet'||innerStage==='turn');
  if(basinGuide.visible){
    const [x,y]=innerStage==='inlet'?INNER_BASIN_MOUTH:layout.approach[0];
    basinGuide.position.set(x,MARKER_LIFT,y);
  }
  const canalMarker=canalGateVisual;
  canalMarker.group.visible=canalGatePending()&&!S.wreck;
  if(canalMarker.group.visible){
    const [x,y,width,heading]=activeCanalGate(),rotation=-heading-Math.PI/2;
    canalMarker.group.position.set(x,MARKER_LIFT,y);canalMarker.line.scale.x=width;
    canalMarker.group.rotation.y=rotation;
    canalMarker.posts.forEach((post,i)=>{
      const side=(i?1:-1)*width,height=waveH(x+side*Math.cos(rotation),y-side*Math.sin(rotation));
      post.position.set(side,height+1.4-MARKER_LIFT,0);
    });
  }
  {runG.visible=reefRun;if(runG.visible){const ok=!!S.runDone,hex=ok?0x3ddc84:0xffb547;runLine.color.setHex(hex);runFill.color.setHex(hex);runFill.opacity=ok?.3:.14;
    runG.children.forEach((g,i)=>{const fin=i>0,q=fin?runFin():RUN_START;g.position.set(q[0],MARKER_LIFT,q[1]);g.children[1].visible=fin;g.scale.setScalar(q[2]*(fin&&!ok?1+.04*Math.sin(T*3):1));g.children[0].material=fin?runLine:runFaint;});}} /* start circle faint, finish circle filled and pulsing */
  {const mz=medZone(),show=!!mz&&!S.done&&S.mode!=='depart'&&!medAnchors();medG.visible=show;if(show){medG.position.set(mz.x,MARKER_LIFT,mz.y);medG.scale.setScalar(mz.r);medG.rotation.y=-slip.h-Math.PI/2; /* the anchor's crown points away from the berth */}}
  const hex=S.inPos?0x3ddc84:0xffb547;slipFill.color.setHex(hex);slipLine.color.setHex(hex);anchorageRim.color.setHex(hex);slipFill.opacity=S.inPos?.16+.25*S.hold/3:.13;
  foamPass(dt);
  renderWakeRidges();
  renderUnderwaterWash();
}

/* ---------- readouts ---------- */
const PTS=['N','NNE','NE','ENE','E','ESE','SE','SSE','S','SSW','SW','WSW','W','WNW','NW','NNW'];
const pt=d=>PTS[Math.round(d/22.5)%16];
const lat=v=>Math.abs(v)<.05?'0.0':(v<0?'◀\uFE0E ':'')+Math.abs(v).toFixed(1)+(v>0?' ▶\uFE0E':'');
const lv=[$('lvP'),$('lvS')],LV_TRACK=lv.map(e=>e.querySelector('.track')),LV_K=lv.map(e=>e.querySelector('.knob')),LV_R=lv.map(e=>e.querySelector('.rpm')),LV_V=LV_K.map(e=>e.querySelector('.knob-value')),LV_CAPS=lv.map(e=>[e.querySelector('.bmp[data-d="1"]'),e.querySelector('.bmp[data-d="-1"]')]),FEND_BTNS=[...document.querySelectorAll('[data-fender]')],ANCH_BTNS=[...document.querySelectorAll('[data-anchor]')],ACT_METER=$('actBox').querySelector('.meter'),lnBtns=[...document.querySelectorAll('.ln')],hullMeter=document.querySelector('.dmg');
const RUD=$('rud'),THRUSTERS=['bowThr','sternThr'].map(id=>({input:$(id),row:$(id+'Row'),readout:$(id+'Pct')}));
const helmSide=value=>value<0?'port':value>0?'starboard':'neutral';
function setReadoutText(element,text){
  if(element.textContent!==text)element.textContent=text;
}
function setReadoutAttribute(element,name,value){
  const text=String(value);
  if(element.getAttribute(name)!==text)element.setAttribute(name,text);
}
function paintHelmRail(row,value){
  setReadoutAttribute(row,'data-side',helmSide(value));
  row.style.setProperty('--helm-pos',(value+1)*50+'%');
}
function measureThrottle(track,i){
  const {top,height}=track.getBoundingClientRect(),localHeight=track.offsetHeight,grip=LV_K[i].offsetHeight;
  const scale=localHeight&&height?height/localHeight:1;
  const [ahead,astern]=LV_CAPS[i].map(cap=>cap.getBoundingClientRect());
  return {grip,scale,travel:Math.max(1,localHeight-grip),ahead:(ahead.bottom-top)/scale,astern:(astern.top-top)/scale};
}
let hudKey='',throttleGeometry=[];
function hudFast(){
  const shaftPercent=S.rpm.map(n=>sgn(n)*Math.round(Math.abs(n)*100));
  const key=[shipId,S.enginesRunning,...S.lever,...S.bumpOwned,...shaftPercent,S.thr,S.sternThr,S.rud,sync].join('|');
  if(key===hudKey)return;hudKey=key;
  const stern=THRUSTERS[1],hasStern=physics.sternThrusterForce>0;
  if(stern.row.hidden===hasStern){
    stern.row.hidden=!hasStern;stern.input.disabled=!hasStern;
    $('dock').classList.toggle('has-stern',hasStern);invalidateLayout();
  }
  for(let i=0;i<2;i++){
    const l=engineOrder(S.lever[i]),el=lv[i],orderPercent=Math.round(Math.abs(l)*100);
    const {grip,travel,ahead,astern}=throttleGeometry[i]??measureThrottle(LV_TRACK[i],i);
    const halfTravel=travel/2,center=grip/2+halfTravel,position=center-l*halfTravel;
    LV_K[i].style.top=position+'px';el.classList.toggle('neutral',l===0);
    LV_CAPS[i][0].disabled=!S.enginesRunning||(!S.bumpOwned[i]&&l>0&&position-grip/2<=ahead);
    LV_CAPS[i][1].disabled=!S.enginesRunning||(!S.bumpOwned[i]&&l<0&&position+grip/2>=astern);
    setReadoutAttribute(LV_TRACK[i],'aria-disabled',!S.enginesRunning);
    const actual=shaftPercent[i],fill=Math.abs(actual)*halfTravel/100,r=LV_R[i];
    r.style.height=fill+'px';r.style.top=(actual>0?center-fill:center)+'px';
    setReadoutText(LV_V[i],Math.abs(actual)+'%');
    setReadoutAttribute(LV_TRACK[i],'aria-valuenow',Math.round(l*100));
    setReadoutAttribute(LV_TRACK[i],'aria-valuetext',!S.enginesRunning?'Engines stopped':l===0?'Neutral':l>0&&l<=.05?'Idle ahead':(l>0?'Ahead ':'Astern ')+orderPercent+' percent');
  }
  for(const [{input,row,readout},value] of [[THRUSTERS[0],S.thr],[stern,S.sternThr]]){
    const percent=Math.round(value*100);
    if(input.value!==String(percent))input.value=percent;
    setReadoutText(readout,Math.abs(percent)+'%');
    setReadoutAttribute(input,'aria-valuetext',percent===0?'Neutral':Math.abs(percent)+' percent '+helmSide(percent));
    paintHelmRail(row,percent/100);
  }
  $('rudG').style.transform='rotate('+S.rud+'deg)';
  $('syncBtn').classList.toggle('on',sync);setReadoutAttribute($('syncBtn'),'aria-pressed',sync);
  setReadoutAttribute(RUD,'aria-valuetext',S.rud===0?'Midships':Math.round(Math.abs(S.rud))+' degrees '+helmSide(S.rud));
  paintHelmRail(RUD.parentElement,S.rud/helmRudderLimit());
}
function updateAnchorageGoal(){
  const box=$('anchorGoal'),show=state==='play'&&stops&&stops[S.stage].anchor&&!S.done;
  box.toggleAttribute('hidden',!show);if(!show)return;
  setReadoutText($('anchorHint'),anchorageStatus().status);
}
function updateMooringUI(){
  updateAnchorageGoal();
  const finState=S.stabilisersOut?(S.stabiliserTravel>=.999?'Deployed':'Deploying'):
    (S.stabiliserTravel>.001?'Retracting':'Retracted');
  setReadoutText($('enginesState'),S.enginesRunning?'On':'Off');
  setReadoutText($('stabilisersState'),finState);
  setReadoutAttribute($('enginesT'),'aria-pressed',S.enginesRunning);
  setReadoutAttribute($('stabilisersT'),'aria-pressed',S.stabilisersOut);
  setReadoutAttribute($('stabilisersT'),'aria-label','Stabilisers, '+finState.toLowerCase());
  const machineryStatus=!S.enginesRunning?'Engines off':finState==='Retracted'?'':'Fins '+finState.toLowerCase();
  setReadoutText($('gearStatus'),machineryStatus);
  const gearButton=$('gearT');
  gearButton.classList.toggle('has-equipment',Boolean(machineryStatus));
  setReadoutAttribute(gearButton,'data-engines',S.enginesRunning?'on':'off');
  lnBtns.forEach((b,i)=>{const st=lines[i].state;
    const cls='ln'+(i>3?' sp':'')+(st==='throw'||st==='haul'?' t':st==='fast'?' f':'')+(sel===i?' sel':''),tx=st==='fast'?'✓':st==='stowed'?'+':'…',mark=b.querySelector('.line-state');
    if(b.className!==cls)b.className=cls;if(mark&&mark.textContent!==tx)mark.textContent=tx;
    setReadoutAttribute(b,'aria-pressed',sel===i);
    setReadoutAttribute(b,'aria-label',LINE_DEF[i][0]+' line: '+(st==='fast'?'made fast':st==='stowed'?'stowed':'working')+(sel===i?', selected':''));});
  for(const button of FEND_BTNS){
    const value=+button.dataset.fender,side=value===1||value===2,chosen=side?!!(S.fend&value):value===S.fend;
    button.classList.toggle('on',chosen);setReadoutAttribute(button,'aria-pressed',chosen);
    if(!side)continue;
    const full=fenderStations().length,index=value===1?0:1,n=S.fendN[index];
    const working=Math.abs(n-(chosen?full:0))>.001,count=fendOK(index);
    const mark=button.querySelector('.equipment-state'),text=count||working?`${count}/${full}`:'In';
    if(mark&&mark.textContent!==text)mark.textContent=text;
    button.classList.toggle('deployed',count>0);button.classList.toggle('working',working);
    setReadoutAttribute(button,'aria-label',`${index?'Starboard':'Port'} fenders: ${count} of ${full} out`+(working?', '+(chosen?'rigging':'stowing'):''));
  }
  const out=lines.filter(l=>l.state!=='stowed'),fast=out.filter(l=>l.state==='fast'),a=S.anchors[0];
  const dragging=S.anchors.some(anchor=>anchor.drag);
  const statuses={anchors:dragging?'Dragging':S.anchorCmd?'Working':S.anchors.some(a=>a.weighing)?'Weighing':S.anchors.length>1?'Both':a?(a.side<0?'Port':a.side>0?'Starboard':'Bow'):'',lines:out.length?out.length+' '+(fast.length===out.length?'fast':'out'):'',fenders:FENDL[S.fend]||(S.fendN.some(n=>n>0)?'Stowing':'')};
  for(const section of ['anchors','lines','fenders']){const text=statuses[section],status=$(section+'Status');if(status.textContent!==text)status.textContent=text;$(section+'T').classList.toggle('has-equipment',!!text);}
  $('anchorsT').classList.toggle('alarm',dragging);
  {const diagram=$('anchorDiagram'),mode='paired';
    if(diagram.dataset.mode!==mode)diagram.dataset.mode=mode;
    for(const button of ANCH_BTNS){
      const value=+button.dataset.anchor,chosen=S.anchSel===2||S.anchSel===value;
      button.hidden=button.disabled=false;
      button.classList.toggle('on',chosen);setReadoutAttribute(button,'aria-pressed',chosen);
      if(value===2)continue;
      const side=value===0?-1:1,A=S.anchors.find(anchor=>anchor.side===side),pending=(S.dropSides||[]).includes(side),working=pending||!!A?.weighing;
      const label=button.querySelector('.equipment-label'),name=value===0?'Port':'Starboard';
      if(value===0&&label&&label.textContent!==name)label.textContent=name;
      const mark=button.querySelector('.equipment-state'),text=working?'…':A?.drag?'!':A?'Out':'In';
      if(mark&&mark.textContent!==text)mark.textContent=text;
      button.classList.toggle('deployed',!!A);button.classList.toggle('working',working);button.classList.toggle('dragging',!!A?.drag);
      setReadoutAttribute(button,'aria-label',name+' anchor: '+(pending?'preparing':A?.weighing?'bringing in':A?.drag?'dragging':A?.set?'holding':A?'down':'stowed'));
    }
    const sides=anchSides(),anchors=selectedAnchors(),pending=(S.dropSides||[]).filter(sd=>sides.includes(sd)),retrieving=anchors.some(a=>a.weighing);
    const drop=$('anchDrop'),weigh=$('anchWeigh'),lock=$('anchLock'),missing=sides.some(sd=>!S.anchors.some(a=>a.side===sd)&&!pending.includes(sd));
    const paying=anchors.some(a=>a.paying),locked=anchors.length>0&&anchors.every(a=>a.held&&!a.paying&&!a.weighing);
    drop.toggleAttribute('disabled',!missing&&!anchors.some(a=>!a.paying&&a.L0<anchorGear.capacity));
    const dropText=pending.length?'Drop…':missing?'Drop':'Pay out';if(drop.textContent!==dropText)drop.textContent=dropText;drop.classList.toggle('on',paying);
    lock.toggleAttribute('disabled',!anchors.length);lock.classList.toggle('on',locked);setReadoutAttribute(lock,'aria-pressed',locked);
    weigh.toggleAttribute('disabled',!anchors.length);setReadoutText(weigh,retrieving?'Stop':'Bring in');weigh.classList.toggle('on',retrieving);
    $('chIn').toggleAttribute('disabled',!anchors.length);$('chOut').toggleAttribute('disabled',!anchors.length);
    const length=A=>(Math.floor(A.L0*10+1e-8)/10).toFixed(1)+' m',chain=$('anchorChain');
    const chainText=sides.length===1?(anchors[0]?length(anchors[0]).replace(' m',''):'—'):sides.map(sd=>{const A=anchors.find(a=>a.side===sd);return(sd<0?'P':'S')+(A?length(A).replace(' m',''):'—');}).join('\n');
    if(chain.textContent!==chainText)chain.textContent=chainText;
    setReadoutAttribute(chain,'aria-label',sides.map(sd=>{const A=anchors.find(a=>a.side===sd);return(sd<0?'Port':sd>0?'Starboard':'Bow')+': '+(A?length(A)+' of chain out':'stowed');}).join('; '));
    const tx=$('scopeTx'),dragging=anchors.some(a=>a.drag),holding=anchors.length&&anchors.every(a=>a.set&&!a.drag),sc=anchorGear.scope;
    const text=pending.length?'Preparing anchor'+(pending.length>1?'s':''):paying?'Paying out':retrieving?'Bringing in':dragging?'Dragging':!anchors.length?'Stowed':holding?(anchors.some(a=>(a.load||0)>.8)?'Holding · chain tight':'Holding'):anchors.some(a=>a.L0<sc)?'Locked · pay out more':'Locked';
    setReadoutText(tx,text);setReadoutAttribute(tx,'class','lt'+(holding?' ok':dragging?' bad':''));
  }
  const selectedLine=sel>=0&&lines[sel].state!=='stowed'?lines[sel]:null;
  const one=selectedLine?.state==='fast'?selectedLine:null,hd=mooringSection==='lines'&&fast.length>0,ab=$('actBox');
  if(!hd&&!ab.hidden)releaseMooringInputs('haul');if(ab.hidden!==!hd)ab.hidden=!hd;
  if(hd){const tn=one?one.ten:Math.max(...lines.map(l=>l.state==='fast'?l.ten:0)),tx=one?one.name:'All lines';
    const release=selectedLine?'Let go selected line':'Let go all lines',releaseButton=$('lgBtn');
    if(releaseButton.getAttribute('aria-label')!==release){releaseButton.setAttribute('aria-label',release);releaseButton.title=release;}
    ACT_METER.hidden=false;
    $('actFill').style.width=Math.min(100,tn/(67e3*LK)*100)+'%';$('actFill').style.background=lines.some(l=>l.strain>.35)?'var(--port)':'var(--accent)';const nm=$('actName');if(nm.textContent!==tx)nm.textContent=tx;
    $('hvBtn').classList.toggle('on',haul>0);$('slBtn').classList.toggle('on',haul<0);}
}
function missionNavCue(marinaCue){
  const key=navCache.key,stop=stops[S.stage],attached=lines.some(line=>line.state!=='stowed');
  if(S.done)return 'Anchor down';
  if(S.svc!=null)return stop.doing;
  if(key.endsWith('|fuel-off-dock'))return attached?'Release lines, then ease off':'Ease clear before turning';
  const yard=yardDeparture();
  if(yard){
    const direction=yardExitDirection(yard.yardExit);
    return attached?'Release lines, then '+direction.toLowerCase():direction;
  }
  if(S.inPos&&!stop.anchor)return 'Make fast with two lines';
  if(navCache.blocked)return 'Rejoin the fairway';
  if(key==='reefin'||key==='offshore-rejoin')return 'South reef pass';
  if(key.endsWith('|bridge-align'))return 'Line up for the bridge';
  if(key.endsWith('|bridge'))return 'Hold the centreline';
  if(key.endsWith('|fuel-align'))return 'Line up off the dock';
  if(key.endsWith('|yard-align'))return 'Line up outside the yard';
  if(marinaCue)return attached&&key.includes('marina-exit-')?'Release lines, then head out':marinaCue;
  if(attached&&S.stage>0)return 'Release lines';
  if(stop.anchor){
    if(S.anchors.length||S.anchorCmd||key.endsWith('anchorage-bay'))return anchorageStatus().status;
    return 'Follow the reef shortcut';
  }
  if(stop.role==='yard')return 'Enter '+slip.name.split(' · ').at(-1);
  return stop.role==='fuel'?'Ease alongside':'Back in stern-to';
}
function showMissionGuidance(cue){
  const guidance=$('missionGuidance'),show=Boolean(stops&&state==='play');
  if(guidance.hidden===show){guidance.hidden=!show;invalidateLayout();}
  if(!show)return;
  setReadoutText($('missionStage'),`${S.stage+1}/${stops.length} · ${stops[S.stage].name}`);
  setReadoutText($('missionCue'),cue);
  const progress=$('missionProgress');
  progress.hidden=S.svc==null;
  if(!progress.hidden)setReadoutText(progress,Math.floor(S.svc/stops[S.stage].dur*100)+'%');
}
function hud(){
  {const sb=$('secureBtn'),lbl=reefRun?'Safe passage':'All secure';if(sb.textContent!==lbl)sb.textContent=lbl;const show=state==='play'&&!!S.secureReady&&!S.done&&S.mode!=='depart';if(sb.hidden===show){sb.hidden=!show;invalidateLayout&&invalidateLayout();}}
  hudFast();const now=performance.now();if(now-hudLast<1000/15)return;hudLast=now;
  setReadoutText($('bTime'),fmt(S.t));$('dmgBar').style.width=(100-S.damage)+'%';$('dmgBar').style.background=S.damage>60?'var(--port)':S.damage>25?'var(--accent)':'var(--stbd)';setReadoutAttribute(hullMeter,'aria-valuenow',Math.round(100-S.damage));
  const {vx,vy}=playerContact();
  const speed=Math.hypot(vx,vy)*KN,speedReadout=$('iSpd');
  const speedLimit=!reefRun&&inHarbour(S.x,S.y)?navCache.advice.speedLimit:null;
  setReadoutText(speedReadout.firstChild,speed.toFixed(1));
  speedReadout.toggleAttribute('data-over-limit',speedLimit!=null&&speed>speedLimit+.3);
  setReadoutAttribute(speedReadout,'title',speedLimit==null?'Speed over ground':`Speed over ground · ${speedLimit} kn harbour advisory`);
  setReadoutText($('iBow'),lat((S.v+S.r*20*SL)*KN));setReadoutText($('iStern'),lat((S.v-S.r*22*SL)*KN));
  setReadoutText($('iRud'),Math.round(Math.abs(S.rud))+'°'+(S.rud<0?' P':S.rud>0?' S':''));$('rudN').style.transform='rotate('+S.rud+'deg)';setReadoutAttribute($('rudN'),'data-side',S.rud<0?'port':S.rud>0?'stbd':'');
  setReadoutText($('iHdg'),String(Math.round((((S.psi/D2R+90)%360)+360)%360)%360).padStart(3,'0')+'°');
  setReadoutText($('iWind'),String(Math.round(windSpd()*KN)));$('wArrow').style.transform='rotate('+(env.wFrom+180+yawE/D2R)+'deg)';$('nMark').style.transform='rotate('+yawE/D2R+'deg)';
  const pier=Boolean(LV.pier66);
  $('pierCurrent').hidden=false;
  {
    const [cx,cy]=tideAt(S.x,S.y,tideP);
    const bearing=(Math.atan2(cx,-cy)/D2R+360)%360;
    const speed=Math.hypot(cx,cy)*KN;
    setReadoutText($('pierCurrentValue'),pt(bearing)+' '+speed.toFixed(1)+' kn');
  }
  const leavingPier=pier&&S.mode==='depart';
  const toGate=canalGatePending(),toBasin=canalRun&&!toGate&&S.basinApproach<canalRoute.approach.length;
  const innerStage=innerBasinStage();
  const innerTarget=innerStage==='inlet'?INNER_BASIN_MOUTH:innerStage==='turn'?layout.approach[0]:null;
  const [readoutX,readoutY]=leavingPier?departureGoal():toGate?activeCanalGate():innerTarget||(toBasin?target():[slip.x,slip.y]);
  setReadoutText($('iDist').firstChild,String(Math.round(Math.hypot(readoutX-S.x,readoutY-S.y))));
  setReadoutText($('distanceLabel'),leavingPier?'To exit':toGate?'To gate':innerStage==='inlet'?'To entrance':
    innerStage==='turn'||toBasin&&!westCutRun?'To basin':'To berth');
  {const tg=target(),dx=tg[0]-S.x,dz=tg[1]-S.y,c0=Math.cos(yawE),s0=Math.sin(yawE);
    $('navA').style.transform='rotate('+Math.atan2(dx*c0-dz*s0,-dx*s0-dz*c0)+'rad)';
    const cueDistance=innerTarget?Math.hypot(innerTarget[0]-S.x,innerTarget[1]-S.y):Math.hypot(dx,dz);
    const turning=cueDistance<Math.max(36,LEN*.52);
    const backingIntoBasin=(stops?.[S.stage]??layout)?.basinHalfWidth&&S.basinApproach>0&&S.mode!=='depart';
    const berthTurn=turning?'Slow · turn to back in':'Turning basin';
    const marinaCue=navCache.key.endsWith('|marina-exit-0')?(turning?'Slow · turn to starboard':'Straight out'):
      navCache.key.endsWith('|marina-exit-1')?'Slow · turn to starboard':
      navCache.key.includes('marina-exit-')?'Marina exit':
      navCache.key.includes('marina-approach')?'East S-bend':navCache.key.includes('|basin-')?berthTurn:
      backingIntoBasin&&!S.inPos?'Back in stern-to':'';
    const yardLineup=navCache.key.endsWith('|yard-align');
    let label=navCache.key.endsWith('|z')?'Drop zone':yardLineup?'Line up outside the shipyard':'Berth';
    if(stops)label=missionNavCue(marinaCue);
    else if(reefRun)label='The pass';
    else if(canalRun)label=toGate?'Gate '+(S.canalGate+1)+'/'+canalRoute.gates.length:
      westCutRun?slip.name:toBasin?berthTurn:S.inPos?slip.name:'Back in stern-to';
    else if(innerStage)label=innerStage==='inlet'?'Harbour entrance':innerStage==='turn'?berthTurn:'Back in stern-to';
    else if(navCache.key==='offshore-rejoin')label='Reef entrance';
    else if(navCache.key.endsWith('|pier-off-dock'))label='Ease off the quay';
    else if(navCache.key.endsWith('|bridge')||navCache.key.endsWith('|bridge-align'))label='17th Street Bridge';
    else if(pier||explore)label=S.mode==='free'?'Clear':
      leavingPier?'South channel':explore?slip.name:'Face dock';
    else if(marinaCue)label=marinaCue;
    else if(S.mode==='depart')label=S.voyage?'To '+nextName():'Way out';
    if(state==='play'&&label.startsWith('Slow ·')&&label!==S.marinaTurnNotice){
      S.marinaTurnNotice=label;
      toast(label,3600);
    }
    const nl=$('navL');
    setReadoutText(nl,label);
    showMissionGuidance(label);
    if(label==='Ease off the quay')setReadoutAttribute(nl,'data-compact','Off quay');
    else if(innerStage)setReadoutAttribute(nl,'data-compact',innerStage==='inlet'?'Inlet':innerStage==='turn'?'Turn':'Slip');
    else if(yardLineup&&!stops)setReadoutAttribute(nl,'data-compact','Line up');
    else if(nl.hasAttribute('data-compact'))nl.removeAttribute('data-compact');
    const metres=Math.round(cueDistance);
    const distance=$('navD');
    setReadoutText(distance,stops&&navCache.blocked?'—':metres+' m');
    if(toGate){
      setReadoutAttribute(distance,'data-gate',(S.canalGate+1)+'/'+canalRoute.gates.length);
      setReadoutAttribute(distance,'aria-label',label+' · '+metres+' m');
    }else{
      delete distance.dataset.gate;
      if(innerStage)setReadoutAttribute(distance,'aria-label',label+' · '+metres+' m');
      else if(distance.hasAttribute('aria-label'))distance.removeAttribute('aria-label');
    }
  }
  updateMooringUI();
  setReadoutText($('rudV'),S.rud===0?'midships':Math.round(Math.abs(S.rud))+'° '+(S.rud<0?'port':'stbd'));
}

/* ---------- loop ---------- */
let last=performance.now(),acc=0,topH=0,botH=0,viewOffsetX=0,RX=0,RY=0,RP=0,hudLast=-Infinity;
let rafId=0,renderUntil=0,frameEpoch=0,initialFrameDrawn=false,contextUnavailable=false,drawingFrame=false;
let layoutDirty=true,projectionDirty=true,bufferWidth=0,bufferHeight=0,bufferRatio=0;
const qualityController=new AdaptiveQuality();
function resetFrameClock(){
  last=performance.now();acc=0;frameEpoch++;hudLast=-Infinity;qualityController.resetTiming();
  if(S){S.px=S.x;S.py=S.y;S.ppsi=S.psi;}
}
function invalidateFrame(){
  renderUntil=performance.now()+750;
  if(!rafId&&!drawingFrame&&!document.hidden&&!contextUnavailable){last=performance.now();rafId=requestAnimationFrame(frame);}
}
function invalidateLayout(){layoutDirty=true;invalidateFrame();}
function syncMooringLayout(){
  const wide=!!mooringSection&&app.clientWidth>=560&&app.clientWidth>app.clientHeight&&app.clientHeight<=520;
  if(app.classList.contains('mooring-split')!==wide)releaseControls();
  app.classList.toggle('mooring-wide',wide);app.classList.toggle('mooring-split',wide);
}
function measureLayout(){
  if(!layoutDirty)return;layoutDirty=false;
  syncMooringLayout();
  topH=hudEl.offsetHeight;const ar=app.getBoundingClientRect(),dr=$('dock').getBoundingClientRect();
  botH=Math.max(0,Math.round(app.clientHeight-dr.top+ar.top));
  // In short landscape, frame the boat over the helm side, clear of the open equipment card.
  viewOffsetX=app.classList.contains('mooring-split')?Math.round(app.clientWidth/2-(dr.left-ar.left+dr.width/2)):0;
  app.style.setProperty('--bot',botH+'px');app.style.setProperty('--top',topH+'px');resize();
  throttleGeometry=LV_TRACK.map(measureThrottle);hudKey='';
}
function frame(now){
  rafId=0;if(document.hidden||contextUnavailable)return;
  drawingFrame=true;
  try{
    drawFrame(now);
    if(!initialFrameDrawn){initialFrameDrawn=true;lifecycle.onReady?.();refreshModalState();}
  }catch(error){contextUnavailable=true;setPaused(true,false);lifecycle.onError?.(error);}
  finally{drawingFrame=false;}
  if(!rafId&&!document.hidden&&!contextUnavailable&&((state==='play'&&!hold)||now<renderUntil))rafId=requestAnimationFrame(frame);
}
// Crew work changes anchors and fender protection, so it uses the fixed simulation clock.
function advanceDeckWork(dt){
  for(const hand of hands){
    if(!hand.route.length)continue;
    const [x,y]=hand.route[0],dx=x-hand.x,dy=y-hand.y,d=Math.hypot(dx,dy);
    if(d<=3.5*dt){hand.x=x;hand.y=y;hand.route.shift();}
    else{hand.x+=dx/d*3.5*dt;hand.y+=dy/d*3.5*dt;}
  }
  const act=l=>l.state==='queued'||l.state==='throw',by=act(lines[0])?-1.3:act(lines[1])?1.3:lines[0].state==='fast'&&lines[1].state!=='fast'?-1.3:lines[1].state==='fast'&&lines[0].state!=='fast'?1.3:0;
  const model=previewHull(),anchorWork=S.anchorCmd||S.anchors.some(a=>!a.held),
    handlingAnchor=anchorWork||!!model&&S.anchors.some(a=>a.weighing||a.paying);
  S.bowY+=clamp((handlingAnchor?0:by)-S.bowY,-1.5*dt,1.5*dt);
  // bow hand walks forward to let the anchor go
  /* crew go inside while she is under way, and come back out as she nears the berth or there is work on deck */
  const goIn=Math.hypot(slip.x-S.x,slip.y-S.y)>Math.max(80,LEN*1.8)&&!lines.some(l=>l.state!=='stowed')&&!S.anchors.length&&!S.anchorCmd&&!S.fend&&S.fendN[0]+S.fendN[1]<.01;
  /* the bow hand only comes out to work the anchor or a bow line, then goes back in */
  const bowWork=S.anchorCmd||S.anchors.some(a=>!a.held||a.weighing||a.paying)||[0,1].some(i=>{const st=lines[i].state;return st==='throw'||st==='haul'||st==='queued';});
  const deck=importedDeckLayout();
  const bowHome=model?importedBowHome():13.8;
  const bowLine=deck?deck.bowLine/SL:model?gowStation(77.05)/SL:19.5;
  const bowAnchor=deck?deck.bowAnchor/SL:model?gowStation(76.1)/SL:23.2;
  if(model&&S.bowX<bowHome+.19)S.bowSide=handlingAnchor?(S.anchSel===1?1:-1):by>0?1:-1;
  const bxT=handlingAnchor?bowAnchor:bowWork?bowLine:bowHome;
  S.bowX+=clamp(bxT-S.bowX,-3*dt/SL,3*dt/SL);
  if(!model)crew[0].visible=bowWork||!(Math.abs(S.bowX-bowHome)<.2&&Math.abs(S.bowY)<.2);
  if(S.anchorCmd&&Math.abs(S.bowX-bowAnchor)<.1){
    const c0=Math.cos(S.psi),s0=Math.sin(S.psi);S.anchorCmd=false;
    const dsides=(S.dropSides||[]).filter(sd=>!S.anchors.some(a=>a.side===sd));S.dropSides=null;
    for(const sd of dsides){const hp=hawseFor(sd),ax=S.x+hp[0]*c0-hp[1]*s0,ay=S.y+hp[0]*s0+hp[1]*c0;
      const drop=stops?.[S.stage]?.anchor?{dropX:ax,dropY:ay}:{};
      S.anchors.push({side:sd,x:ax,y:ay,...drop,L0:3,held:true,paying:true,med:!!medZone(),t:0});}
    if(dsides.length){
      const nm=dsides.length>1?'Both anchors':['Port','Bow','Starboard'][dsides[0]+1]+' anchor';toast(nm+' away · paying out chain',1500);
      const [a,b]=hawseFor(dsides[0]),across=model?b:0;
      const ax=S.x+a*c0-across*s0,ay=S.y+a*s0+across*c0;
      for(let i=0;i<16;i++)spawn(1,ax+rnd(-1,1),ay+rnd(-1,1),rnd(-1.8,1.8),rnd(-1.8,1.8),rnd(.5,.9),rnd(1.2,2.6),.6);wakeDrop(ax,ay,1.3);
    }
    updateMooringUI();
  }
  // stern hands rig or strike the fenders one at a time, working forward
  const fenderCount=fenderStations().length;
  for(let sdI=0;sdI<2;sdI++){
    const want=(S.fend&(sdI?2:1))?fenderCount:0,n=S.fendN[sdI],man=crew[1+sdI];
    const stockDoor=ownModel.userData.standardYacht?.aftDoor??-15.9;
    const rest=deck?(goIn?deck.aftDoor:deck.aftHome):model?gowStation(goIn?18.42:11.305):(goIn?stockDoor:-22.5)*SL;
    let tx=rest;
    if(n===0)for(let i=0;i<fenderCount;i++)S.fPop[i*2+sdI]=0; // fresh fenders next time they are rigged
    if(n!==want){const idx=want>n?Math.floor(n+.001):Math.ceil(n-.001)-1;tx=fenderX(clamp(idx,0,fenderCount-1));
      if(Math.abs(man.position.x-tx)<.5)S.fendN[sdI]=want>n?Math.min(want,n+dt/1.1):Math.max(want,n-dt/.8);}
    const x=man.position.x+clamp(tx-man.position.x,-2.6*dt,2.6*dt),side=sdI?1:-1;
    if(model){
      const [, , homeZ]=model.point(0,0,deck?.aftZ??(goIn?3.10:2.95));
      const outside=Math.max(0,model.deckEdge(x)-.48);
      const passage=deck?clamp((x-deck.aftPassageStart)/(deck.aftPassageEnd-deck.aftPassageStart),0,1)
        :tx>gowStation(19.25)||x>gowStation(19.25)
        ? clamp((x-gowStation(12.3))/(gowStation(15.1)-gowStation(12.3)),0,1) : 0;
      const targetZ=side*(homeZ+(outside-homeZ)*passage);
      const z=man.position.z+clamp(targetZ-man.position.z,-2.2*dt,2.2*dt);
      const atDoor=goIn&&Math.abs(x-rest)<.39&&Math.abs(z-targetZ)<.35;
      // Where the measured deck has a near-vertical step, the hand passes
      // through the bulkhead and emerges on the next level.
      const before=model.deckHeight(x-.72,z),after=model.deckHeight(x+.72,z);
      const inPassage=Number.isFinite(before)&&Number.isFinite(after)&&Math.abs(after-before)>.98;
      if(!placeImportedDeckhand(man,x,z,!atDoor&&!inPassage,true))placeImportedDeckhand(man,man.position.x,z,!atDoor&&!inPassage,true);
    }else{
      man.position.x=x;
      const workingQuarter=ownModel.userData.aftQuarterFairleads&&tx===rest&&[lines[2],lines[3]].some(line=>
        line.side===side&&(line.state==='throw'||line.state==='haul'));
      const sideZ=workingQuarter?Math.max(0,DECK_W(hullPlanX(x/SL,crewDeck(x)/SL))-.42)*SB:
        goIn?1.3*SB:x>-16*SL?Math.max(2.8*SB,hullHW(x)-.75*SB):2.8*SB,zt=side*sideZ;
      man.position.z+=clamp(zt-man.position.z,-2.2*dt,2.2*dt);
      man.visible=!(goIn&&Math.abs(x-tx)<.3&&Math.abs(man.position.z-zt)<.3);
    }
  }
}
function yachtViewDistance(view,yaw,tilt,fov=overviewFov,horizontal=.90,verticalFit=.86){
  const cy=Math.cos(yaw),sy=Math.sin(yaw),cp=Math.cos(tilt),sp=Math.sin(tilt);
  const tangent=Math.tan(fov*D2R/2);
  const width=Math.max(AW*.30,AW-2*Math.abs(viewOffsetX));
  const height=Math.max(AH*.24,AH-botH);
  const fitX=tangent*width/AH*horizontal,fitY=tangent*height/AH*verticalFit;
  let distance=0;
  for(const [x,y,z] of view.corners){
    const along=x*sy+z*cy,across=x*cy-z*sy;
    const vertical=y*cp-along*sp,depth=along*cp+y*sp;
    distance=Math.max(distance,depth+Math.max(Math.abs(across)/fitX,Math.abs(vertical)/fitY));
  }
  return distance;
}
function updateSurfaceFoam(dt){
  if(!parts.length)return;
  const [windX,windY]=windTo(),windGain=windSpd()*.012;
  const eddyGain=.15+.85*clamp(Math.hypot(S.u,S.v)/3,0,1);
  for(let i=parts.length-1;i>=0;i--){
    const p=parts[i];p.life-=dt;
    if(p.life<=0||p.k===3){parts[i]=parts[parts.length-1];parts.pop();continue;}
    // Each patch settles after its own short eddy. The jet carries momentum longer.
    const age=p.max-p.life,eddy=p.k===2?0:(p.jet?.35:.9)*Math.max(0,1-age/1.3)*eddyGain,heading=p.s+age*1.7;
    p.vx+=(Math.cos(heading)*eddy+windX*windGain)*dt;
    p.vy+=(Math.sin(heading)*eddy+windY*windGain)*dt;
    if(p.sw){
      const angle=p.sw*dt*Math.exp(-age/1.8),cos=Math.cos(angle),sin=Math.sin(angle),vx=p.vx;
      p.vx=vx*cos-p.vy*sin;p.vy=vx*sin+p.vy*cos;
    }
    if(tideV){tideAt(p.x,p.y,tideP);p.x+=tideP[0]*dt;p.y+=tideP[1]*dt;}
    p.x+=p.vx*dt;p.y+=p.vy*dt;
    const damping=Math.exp(-(p.jet?.25+.45*Math.min(1,age/4):.35+1.1*Math.min(1,age/3.5))*dt);
    p.vx*=damping;p.vy*=damping;p.size+=p.g*dt;
  }
}
function wingSplitLayout(){
  const stacked=AW<AH*.8;
  if(stacked){
    const at=Math.round(Math.max(AH*.23,(AH-botH)/2));
    return {stacked,at,forward:[0,AH-at,AW,at],aft:[0,0,AW,AH-at]};
  }
  const at=Math.ceil(AW/2);
  return {stacked,at,forward:[0,0,at,AH],aft:[at,0,AW-at,AH]};
}
function setCameraLens(viewCamera,width,height,fov,near,offsetX,offsetY){
  const lens=viewCamera.view;
  if(!projectionDirty&&lens?.fullWidth===width&&lens.fullHeight===height&&
    lens.offsetX===offsetX&&lens.offsetY===offsetY&&Math.abs(viewCamera.fov-fov)<=.03&&
    Math.abs(viewCamera.near-near)<=viewCamera.near*.04)return;
  viewCamera.fov=fov;viewCamera.near=near;
  viewCamera.setViewOffset(width,height,offsetX,offsetY,width,height);
}
function wingFov(width,height){
  // Aim for a wide horizontal view, with a limit on vertical stretch on phones.
  const natural=2*Math.atan(Math.tan(46*D2R)*height/width)/D2R;
  return clamp(clamp(natural,40,74)/Math.sqrt(zoomMul),27,84);
}
function renderCamera(viewCamera,split=null,viewport=null){
  cullSea(viewCamera);
  renderReflection(viewCamera,split);
  if(viewport){
    renderer.setViewport(...viewport);
    renderer.setScissor(...viewport);
    renderer.setScissorTest(true);
  }
  dropMat.uniforms.uPx.value=(viewport?.[3]??AH)*.5;
  renderer.render(scene3,viewCamera);
}
function drawFrame(now){
  const raw=Math.max(0,(now-last)/1000),rdt=Math.min(MAX_FRAME_TIME,raw),active=state==='play'&&!hold;
  let dt=active?rdt:0;last=now;measureLayout();
  if(active&&gfx==='auto'&&qualityController.sample(raw)){qual=qualityController.scale;applyWaterQuality(qualityController.low);resize();}
  else if(!active)qualityController.resetTiming();
  if(active){
    const plan=planSimulationSteps(acc,dt),epoch=frameEpoch;acc=plan.remainder;
    for(let i=0;i<plan.count;i++){
      S.px=S.x;S.py=S.y;S.ppsi=S.psi;heldKeys(FIXED_STEP);T+=FIXED_STEP;step(FIXED_STEP);physGuard();
      if(frameEpoch!==epoch||state!=='play'||hold){dt=0;break;}
    }
  }
  {const ok=active&&S.px!==undefined&&Math.hypot(S.x-S.px,S.y-S.py)<5,al=ok?clamp(acc/FIXED_STEP,0,1):1;RX=ok?S.px+(S.x-S.px)*al:S.x;RY=ok?S.py+(S.y-S.py)*al:S.y;RP=ok?S.ppsi+(S.psi-S.ppsi)*al:S.psi;}
  if(!isFinite(cam.x+cam.y)){cam.x=S.x;cam.y=S.y;}
  updateSurfaceFoam(dt);
  // leave ripples where the hull has been
  if(active&&dt>0){const sp=Math.hypot(S.u,S.v),c0=Math.cos(S.psi),s0=Math.sin(S.psi);
    if(sp>.13&&(Math.hypot(S.x-wkX,S.y-wkY)>2.2||T-wkT>.9)){
      wkX=S.x;wkY=S.y;wkT=T;const a=Math.min(1.4,sp*.52)*Math.max(.5,Math.sqrt(SL));
      wakeDrop(S.x+c0*LEN*.44,S.y+s0*LEN*.44,a);
      if(wkI%2)wakeDrop(S.x-c0*LEN*.5,S.y-s0*LEN*.5,a*.8);
    }}
  // orbit camera around the yacht
  if(S.cineT!=null&&S.cineView&&!S.cineView.endFramed&&!reduceMotion){
    const elapsed=Math.min(S.cineT,ANCHORAGE_REVEAL_TIME),blend=1-Math.exp(-elapsed*.7),start=S.cineView;
    pitch=start.pitch+(.24-start.pitch)*blend;zoomMul=start.zoomMul+(.65-start.zoomMul)*blend;
    camOff.x=start.x+(start.targetX-start.x)*blend;camOff.y=start.y+(start.targetY-start.y)*blend;
    rotv=start.rotv+elapsed*.1;
    if(S.cineDone)start.endFramed=true;
  }
  const view=S.cineT==null||reduceMotion?yachtCamera:null,eye=view?.wing??view?.bridge,snap=snapYachtCamera;
  const overview=!view&&S.cineT==null?overviewBounds:null;
  const exploreFrame=explore?overview:null;
  const split=view?.split?wingSplitLayout():null;
  snapYachtCamera=false;
  const cs=Math.cos(RP),sn=Math.sin(RP);
  const portrait=AW<AH*.8;
  const [,paneY,paneWidth,paneHeight]=split?.forward??[0,0,AW,AH];
  const fov=view?.wing?wingFov(paneWidth,paneHeight):eye?clamp((portrait?52:46)/Math.sqrt(zoomMul),27,68):exploreFrame?exploreFov:overviewFov;
  camera.up.set(0,1,0);
  S.shake=Math.max(0,S.shake-dt*2.5);
  if(eye){
    // Keep the eye on the selected bridge position, with a level horizon.
    cam.x=RX+eye.station*cs-eye.across*sn;
    cam.y=RY+eye.station*sn+eye.across*cs;
    const heading=RP+(view.wing?Math.PI:0)+bridgeRotation(view,rotv);
    yawE=Math.atan2(-Math.cos(heading),-Math.sin(heading));
    pitchE+=(pitch-pitchE)*(snap?1:1-Math.exp(-rdt*8));
    camD=LEN*.64;
    const reach=camD*Math.cos(pitchE);
    camLookY=eye.height-Math.sin(pitchE)*camD;
    camera.position.set(cam.x,eye.height,cam.y);
    camera.lookAt(cam.x+Math.cos(heading)*reach,camLookY,cam.y+Math.sin(heading)*reach);
    if(split){
      const aftHeading=RP+Math.PI+view.aftAngle;
      wingAftCamera.position.copy(camera.position);
      wingAftCamera.lookAt(cam.x+Math.cos(aftHeading)*reach,camLookY,cam.y+Math.sin(aftHeading)*reach);
    }
  }else{
    const focus=view??overview,ld=view?0:exploreFrame?.48:Math.min(1.2,camD/160);
    const lx=RX+(S.u*cs-S.v*sn)*ld+camOff.x+(focus?focus.x*cs-focus.z*sn:0);
    const ly=RY+(S.u*sn+S.v*cs)*ld+camOff.y+(focus?focus.x*sn+focus.z*cs:0);
    const k=snap?1:1-Math.exp(-rdt*3);
    cam.x+=(lx-cam.x)*k;cam.y+=(ly-cam.y)*k;
    yawE=rotv+(chase?Math.atan2(-cs,-sn):0);
    pitchE+=((topDown?1.5:pitch)-pitchE)*(snap?1:1-Math.exp(-rdt*4));
    camLookY+=((focus?.y??4)-camLookY)*(snap?1:1-Math.exp(-rdt*4));
    let distance;
    if(view)distance=yachtViewDistance(view,yawE+RP,pitchE);
    else if(exploreFrame){
      // Fit the whole yacht without making a larger hull occupy the same area as a smaller one.
      const size=clamp((LEN-50)/90,0,1);
      distance=Math.max(1.18*LEN,yachtViewDistance(exploreFrame,yawE+RP,pitchE,exploreFov,.69+.20*size,.64+.16*size));
    }else{
      const near=clamp((Math.hypot(slip.x-S.x,slip.y-S.y)-50)/140,0,1);
      distance=(95+120*near)*clamp(Math.pow(SL,.7),.4,1.6)*(.7+.55*Math.sin(pitchE))*clamp(.62*AH/AW,1,1.8);
      if(overview)distance=Math.max(distance,yachtViewDistance(overview,yawE+RP,pitchE,fov));
    }
    const dT=distance/zoomMul;
    camD+=(dT-camD)*(snap?1:1-Math.exp(-rdt*2));
    const sh=reduceMotion?0:S.shake*1.2,cp=Math.cos(pitchE);
    camera.position.set(cam.x+Math.sin(yawE)*cp*camD+rnd(-sh,sh),camLookY+Math.sin(pitchE)*camD+rnd(-sh,sh),cam.y+Math.cos(yawE)*cp*camD);
    camera.lookAt(cam.x,camLookY,cam.y);
  }
  /* Fit the near plane to the view. The wing must retain the nearest deck edge. */
  const nr=eye ? .30 : clamp(camD*.08,1,12);
  // Keep both ends in view when the controls take up much of a phone screen.
  const compactWing=view?.wing&&(portrait||AH<450),offsetX=view?.wing?0:viewOffsetX;
  const offsetY=split?.stacked?0:Math.round(botH/2+AH*(compactWing?-.10:.035));
  setCameraLens(camera,paneWidth,paneHeight,fov,nr,offsetX,offsetY);
  if(split){
    const [,,width,height]=split.aft;
    const helmOffset=split.stacked?Math.round(clamp(botH/2,0,height*.34)):offsetY;
    setCameraLens(wingAftCamera,width,height,wingFov(width,Math.max(60,height-(split.stacked?botH:0))),nr,0,helmOffset);
    wingAftCamera.updateMatrixWorld();
  }
  projectionDirty=false;
  camera.updateMatrixWorld();
  const hullFocusX=RX-.14*LEN*cs,hullFocusZ=RY-.14*LEN*sn;
  const pan=ssm(82,170,Math.hypot(cam.x-hullFocusX,cam.y-hullFocusZ));
  skyM.position.copy(camera.position);
  U.uCtr.value.set(hullFocusX+(cam.x-hullFocusX)*pan,hullFocusZ+(cam.y-hullFocusZ)*pan);
  updateShoreMasks(U.uCtr.value.x,U.uCtr.value.y);
  sync3D(dt,paneHeight);updateSmoke(dt);drawNearbyYachts(rdt);
  // pointer to the berth when it is off screen
  const tg=target();v3a.set(tg[0],0,tg[1]).project(camera);let px=v3a.x,py=v3a.y;if(v3a.z>1){px=-px*50;py=-py*50;}
  const sx=(px*.5+.5)*paneWidth,sy=topH+AH-paneY-(py*.5+.5)*paneHeight;
  const top=topH+14,bot=Math.max(top+16,topH+AH-Math.max(paneY,botH)-14),acy=(top+bot)/2,acx=paneWidth/2;
  const off=sx<10||sx>paneWidth-10||sy<top||sy>bot;ptr.hidden=!off;
  if(off){ptr.style.left=clamp(sx,22,paneWidth-22)+'px';ptr.style.top=clamp(sy,top+8,bot-8)+'px';ptr.style.transform='rotate('+Math.atan2(sy-acy,sx-acx)+'rad)';}
  const forwardScale=camera.projectionMatrix.elements[5]*paneHeight;
  const aftScale=split?wingAftCamera.projectionMatrix.elements[5]*split.aft[3]:0;
  selectMarinaHullDetail(camera.position,Math.max(forwardScale,aftScale)*.5);
  updateYachtShadow();scene3.updateMatrixWorld();
  if(split){
    try{
      renderCamera(camera,split,split.forward);
      updateGlows(wingAftCamera);
      renderCamera(wingAftCamera,split,split.aft);
    }finally{
      renderer.setScissorTest(false);
      renderer.setViewport(0,0,AW,AH);
    }
    const layout=split.stacked?'stacked':'side-by-side',seam=split.at+'px';
    if(wingSplitGuide.dataset.layout!==layout)wingSplitGuide.dataset.layout=layout;
    if(wingSplitGuide.style.getPropertyValue('--wing-split')!==seam)wingSplitGuide.style.setProperty('--wing-split',seam);
  }else renderCamera(camera);
  if(wingSplitGuide.hidden===Boolean(split))wingSplitGuide.hidden=!split;
  hud();
}
const hudEl=document.querySelector('.hud'),ptr=$('ptr');

/* ---------- controls ---------- */
let sync=false;const held=Object.create(null),engineDetents=new Set();
const inputSources=new Map(),capturedPointers=new Map(),inputResetters=[],engineInputResetters=[],thrusterInputResetters=[],mooringBindings=[];
let holdBinding=0;
const canDrive=()=>state==='play'&&!hold&&!(S.cineT!=null&&!S.cineDone);
const canDriveEngines=()=>canDrive()&&S.enginesRunning;
function capturePointer(el,id){try{el.setPointerCapture(id);}catch(e){/* the pointer already ended */}capturedPointers.set(id,el);}
function forgetPointer(el,id){if(capturedPointers.get(id)===el)capturedPointers.delete(id);}
function applyHeldInputs(){
  let thr=S?.thrSet??0,lineHaul=0,anchorInput=null;const bumps=[null,null];
  for(const command of inputSources.values()){
    if(command.kind==='thruster')thr=command.direction;
    else if(command.kind==='haul')lineHaul=command.direction;
    else if(command.kind==='anchor'&&command.targets.some(a=>S.anchors.includes(a)))anchorInput=command;
    else if(command.kind==='bump'){
      if(sync)bumps[0]=bumps[1]=command.direction;
      else bumps[command.engine]=command.direction;
    }
  }
  if(!S)return;S.thr=thr;haul=lineHaul;anchorHold=anchorInput;
  for(let i=0;i<2;i++){
    if(bumps[i]!==null){
      // Match ahead and astern nudge thrust at rest so a split pair turns without much surge.
      S.lever[i]=bumps[i]>0?FIRST_GEAR_ORDER:-physics.idleAheadShaft*Math.sqrt(physics.thrustAhead/physics.thrustAstern);
      S.bumpOwned[i]=true;
    }
    else if(S.bumpOwned[i]){S.lever[i]=0;S.bumpOwned[i]=false;}
  }
}
function setHeldInput(source,command){
  if(command){if(inputSources.has(source))return;inputSources.set(source,command);}
  else inputSources.delete(source);
  applyHeldInputs();
}
// One input owner per pointer/key prevents releasing one finger from cancelling another.
function bindHoldButton(button,command,before){
  const prefix='button:'+(holdBinding++)+':',active=new Set();
  const begin=source=>{if(!canDrive()||button.disabled||button.closest('[hidden],[inert]')||active.has(source)||before&&before()===false)return false;active.add(source);setHeldInput(source,command);button.classList.add('on');return true;};
  const end=source=>{if(!active.delete(source))return;setHeldInput(source,null);button.classList.toggle('on',active.size>0);};
  const clear=()=>{for(const source of [...active])end(source);};inputResetters.push(clear);
  if(command.kind==='bump')engineInputResetters.push(()=>{
    clear();
    for(const [id,el] of capturedPointers)if(el===button){
      forgetPointer(button,id);
      if(button.hasPointerCapture(id))button.releasePointerCapture(id);
    }
  });
  if(command.kind==='haul')mooringBindings.push({kind:'haul',button,clear});
  button.addEventListener('pointerdown',e=>{if(e.button!==0||!canDrive())return;e.preventDefault();e.stopPropagation();if(begin(prefix+'pointer:'+e.pointerId))capturePointer(button,e.pointerId);});
  for(const event of ['pointerup','pointercancel','lostpointercapture'])button.addEventListener(event,e=>{end(prefix+'pointer:'+e.pointerId);forgetPointer(button,e.pointerId);});
  button.addEventListener('keydown',e=>{if(e.key!==' '&&e.key!=='Enter')return;e.preventDefault();e.stopPropagation();if(!e.repeat)begin(prefix+'key:'+e.key);});
  button.addEventListener('keyup',e=>{if(e.key!==' '&&e.key!=='Enter')return;e.preventDefault();e.stopPropagation();end(prefix+'key:'+e.key);});
  button.addEventListener('blur',()=>{for(const source of [...active])if(source.startsWith(prefix+'key:'))end(source);});
  button.addEventListener('click',e=>e.preventDefault());
}
// Tap changes chain by one metre. A deliberate hold then runs the same selected windlass(es).
function adjustAnchorChain(targets,direction){
  for(const A of targets)if(S.anchors.includes(A)){A.held=true;A.weighing=false;if(direction>0)A.paying=false;A.tapHeave=direction>0;A.L0=clamp(A.L0-direction,2,anchorGear.capacity);}
  updateMooringUI();
}
function bindChainButton(button,direction){
  const prefix='anchor:'+(holdBinding++)+':',active=new Set();
  const targets=()=>canDrive()&&mooringSection==='anchors'&&!button.disabled&&!button.closest('[hidden],[inert]')?selectedAnchors():[];
  const begin=source=>{
    if(active.has(source))return false;const anchors=targets();if(!anchors.length)return false;
    adjustAnchorChain(anchors,direction);active.add(source);setHeldInput(source,{kind:'anchor',direction,targets:anchors,after:S.t+.35});button.classList.add('on');return true;
  };
  const end=source=>{if(!active.delete(source))return;setHeldInput(source,null);button.classList.toggle('on',active.size>0);};
  const clear=()=>{for(const source of [...active])end(source);};inputResetters.push(clear);mooringBindings.push({kind:'anchor',button,clear});
  button.addEventListener('pointerdown',e=>{if(e.button!==0||!canDrive())return;e.preventDefault();e.stopPropagation();if(begin(prefix+'pointer:'+e.pointerId))capturePointer(button,e.pointerId);});
  for(const event of ['pointerup','pointercancel','lostpointercapture'])button.addEventListener(event,e=>{end(prefix+'pointer:'+e.pointerId);forgetPointer(button,e.pointerId);if(button.hasPointerCapture(e.pointerId))button.releasePointerCapture(e.pointerId);});
  button.addEventListener('keydown',e=>{if(e.key!==' '&&e.key!=='Enter')return;e.preventDefault();e.stopPropagation();if(!e.repeat)begin(prefix+'key:'+e.key);});
  button.addEventListener('keyup',e=>{if(e.key!==' '&&e.key!=='Enter')return;e.preventDefault();e.stopPropagation();end(prefix+'key:'+e.key);});
  button.addEventListener('blur',()=>{for(const source of [...active])if(source.startsWith(prefix+'key:'))end(source);});
  // Pointer activation was handled on down; a click without pointer detail supports assistive activation.
  button.addEventListener('click',e=>{e.preventDefault();if(e.detail||e.pointerType)return;const anchors=targets();if(anchors.length)adjustAnchorChain(anchors,direction);});
}
// Folding stops both kinds; changing an anchor or line target stops only its own momentary work.
function releaseMooringInputs(kind=null){
  const bindings=mooringBindings.filter(b=>!kind||b.kind===kind),buttons=new Set(bindings.map(b=>b.button));
  for(const binding of bindings)binding.clear();
  for(const [source,command] of inputSources)if((command.kind==='haul'||command.kind==='anchor')&&(!kind||command.kind===kind))inputSources.delete(source);
  for(const [id,el] of [...capturedPointers])if(buttons.has(el)){capturedPointers.delete(id);if(el.hasPointerCapture(id))el.releasePointerCapture(id);}
  for(const button of buttons)button.classList.remove('on');
  applyHeldInputs();
}
function releaseControls(){
  for(const resetInput of inputResetters)resetInput();
  inputSources.clear();applyHeldInputs();
  for(const key in held)delete held[key];engineDetents.clear();
  pts.clear();g2=null;
  for(const [id,el] of [...capturedPointers]){if(el.hasPointerCapture(id))el.releasePointerCapture(id);}capturedPointers.clear();
  haul=0;anchorHold=null;hudKey='';
}
const putLever=(i,v)=>{if(!S.enginesRunning||S.bumpOwned[i])return;if(sync)S.lever=[v,v];else S.lever[i]=v;};
const setLever=(i,v)=>{v=clamp(v,-1,1);putLever(i,Math.abs(v)<FIRST_GEAR_ORDER?0:Math.round(v*100)/100);};
function toggleSync(){if(!canDrive())return;sync=!sync;if(sync&&S){const m=(S.lever[0]+S.lever[1])/2;S.lever=[m,m];}applyHeldInputs();toast(sync?'Engines synced · either lever moves both':'Engines independent',1300);}
// keys are read every frame, so any number can be held together
function heldKeys(dt){
  const drive=(i,up,dn)=>{const d=(held[up]?1:0)-(held[dn]?1:0),key=d>0?up:dn;
    if(!d||S.bumpOwned[i]||engineDetents.has(key))return;
    const v=S.lever[i],n=clamp(v+d*.55*dt,-1,1);
    if(v!==0&&Math.sign(n)!==Math.sign(v)){putLever(i,0);engineDetents.add(key);}else putLever(i,n);}; // stops in neutral until the key is pressed again
  drive(0,'w','s');if(!sync||!(held.w||held.s))drive(1,'ArrowUp','ArrowDown');
  const rd=(held.ArrowRight?1:0)-(held.ArrowLeft?1:0);if(rd)setRud(S.rud+rd*22*dt);
}
function sliderNeutralGesture(reset){
  // Pointer capture can retarget clicks. Detect the same gesture for mouse and touch.
  const near=(a,b,distance)=>Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY)<=distance;
  let down=null,tap=null,moved=false,second=false;
  return {
    begin(e){
      second=!!tap&&tap.pointerType===e.pointerType&&e.timeStamp-tap.timeStamp<=400&&near(tap,e,18);
      down=e;tap=null;moved=false;
    },
    move(e,changed){moved||=changed||!near(down,e,8);},
    end(e){
      const short=!moved&&e.timeStamp-down.timeStamp<=350&&near(down,e,8);
      down=null;
      if(short){
        if(second)reset();else tap=e;
      }
    },
    cancel(){down=tap=null;}
  };
}
lv.forEach((el,i)=>{
  const tr=LV_TRACK[i];
  const neutral=sliderNeutralGesture(()=>setLever(i,0));
  const trackKeys=new Set();
  let g0=null;
  const clearTrack=()=>{
    trackKeys.clear();neutral.cancel();
    if(!g0)return;
    const {id}=g0;g0=null;forgetPointer(el,id);if(el.hasPointerCapture(id))el.releasePointerCapture(id);
  };
  inputResetters.push(clearTrack);engineInputResetters.push(clearTrack);
  LV_K[i].addEventListener('pointerdown',e=>{
    if(e.button!==0||!canDriveEngines()||g0)return;
    const {travel,scale}=measureThrottle(tr,i);
    capturePointer(el,e.pointerId);g0={id:e.pointerId,y:e.clientY,v:S.lever[i],travel:travel*scale};neutral.begin(e);
    tr.focus({preventScroll:true});e.preventDefault();
  });
  for(const event of ['pointerup','pointercancel','lostpointercapture'])el.addEventListener(event,e=>{
    if(g0?.id===e.pointerId){
      if(event==='pointerup'&&canDrive())neutral.end(e);else neutral.cancel();
      g0=null;
      // After a pointer drag, Left/Right are helm shortcuts again. A
      // track reached by Tab still supports its accessible slider keys.
      if(event==='pointerup'&&document.activeElement===tr)glc.focus({preventScroll:true});
    }
    forgetPointer(el,e.pointerId);
  });
  // bump: hold for a nudge at dead slow in gear, let go and she drops back to neutral
  LV_CAPS[i].forEach(b=>bindHoldButton(b,{kind:'bump',engine:i,direction:+b.dataset.d},()=>S.enginesRunning&&!g0));
  el.addEventListener('pointermove',e=>{
    if(!canDrive()||g0?.id!==e.pointerId||!el.hasPointerCapture(e.pointerId))return;
    const before=S.lever[i];
    setLever(i,g0.v-2*(e.clientY-g0.y)/g0.travel);
    neutral.move(e,S.lever[i]!==before);
  });
  tr.addEventListener('keydown',e=>{
    if(e.ctrlKey||e.metaKey||e.altKey)return;
    const delta={ArrowUp:.05,ArrowRight:.05,ArrowDown:-.05,ArrowLeft:-.05,PageUp:.2,PageDown:-.2}[e.key];
    if(delta===undefined&&e.key!=='Home'&&e.key!=='End')return;e.preventDefault();e.stopPropagation();
    if(!canDriveEngines()||e.repeat&&!trackKeys.has(e.key))return;
    trackKeys.add(e.key);
    setLever(i,e.key==='Home'?-1:e.key==='End'?1:S.lever[i]+delta);
  });
  tr.addEventListener('keyup',e=>trackKeys.delete(e.key));
  tr.addEventListener('blur',()=>trackKeys.clear());
});
const setRud=v=>{const limit=helmRudderLimit();S.rud=clamp(v,-limit,limit);RUD.value=S.rud;};
function bindHelmRail(input,read,write){
  const row=input.parentElement,usable=()=>canDrive()&&!input.disabled&&!row.closest('[hidden],[inert]');
  const grip=row.querySelector('.helm-grip');
  const set=value=>{write(value);input.value=read();};
  const neutral=sliderNeutralGesture(()=>set(0));
  let drag=null;
  const release=()=>{
    if(!drag)return;
    const {id}=drag;drag=null;forgetPointer(row,id);
    if(row.hasPointerCapture(id))row.releasePointerCapture(id);
  };
  const cancel=()=>{neutral.cancel();release();};
  inputResetters.push(cancel);
  grip.addEventListener('pointerdown',e=>{
    if(e.button!==0||!usable()||drag)return;
    const v=read(),travel=Math.max(1,input.getBoundingClientRect().width-grip.getBoundingClientRect().width);
    capturePointer(row,e.pointerId);drag={id:e.pointerId,x:e.clientX,v,last:v,travel};neutral.begin(e);
    input.focus({preventScroll:true});e.preventDefault();
  });
  row.addEventListener('pointermove',e=>{
    if(!usable()||drag?.id!==e.pointerId||!row.hasPointerCapture(e.pointerId))return;
    const min=+input.min,max=+input.max;
    const value=Math.round(clamp(drag.v+(max-min)*(e.clientX-drag.x)/drag.travel,min,max));
    const changed=value!==drag.last;
    neutral.move(e,changed);
    if(changed){drag.last=value;set(value);}
  });
  row.addEventListener('pointerup',e=>{
    if(drag?.id!==e.pointerId)return;
    if(!usable()){cancel();return;}
    neutral.end(e);
    release();
  });
  for(const event of ['pointercancel','lostpointercapture'])row.addEventListener(event,e=>{if(drag?.id===e.pointerId)cancel();});
  input.addEventListener('input',()=>{if(usable())write(+input.value);else input.value=read();});
  row.addEventListener('click',e=>e.preventDefault());
  return cancel;
}
bindHelmRail(RUD,()=>S.rud,setRud);
thrusterInputResetters.push(bindHelmRail(THRUSTERS[0].input,()=>Math.round(S.thr*100),value=>{
  S.thrSet=value/100;applyHeldInputs();
}));
thrusterInputResetters.push(bindHelmRail(THRUSTERS[1].input,()=>Math.round(S.sternThr*100),value=>{
  S.sternThr=value/100;
}));
function clearEngineOrders(){
  for(const key of ['w','s','ArrowUp','ArrowDown'])delete held[key];engineDetents.clear();
  for(const clearInput of engineInputResetters)clearInput();
  S.bumpOwned.fill(false);S.lever=[0,0];applyHeldInputs();
}
$('enginesT').onclick=()=>{
  if(!canDrive())return;
  if(S.enginesRunning){
    cutMainEngines();
    S.plumeT=null;S.plumeArm=true;
  }
  S.enginesRunning=!S.enginesRunning;
  updateMooringUI();hudFast();
};
$('stabilisersT').onclick=()=>{
  if(!canDrive())return;
  S.stabilisersOut=!S.stabilisersOut;
  updateMooringUI();
};
const allStop=()=>{
  if(state!=='play')return;
  clearEngineOrders();
  for(const clearInput of thrusterInputResetters)clearInput();
  for(const [source,command] of inputSources)if(command.kind==='thruster')inputSources.delete(source);
  S.thrSet=S.sternThr=0;applyHeldInputs();
};
$('stop').onclick=allStop;$('syncBtn').onclick=toggleSync;
FEND_BTNS.forEach(button=>button.onclick=()=>{const value=+button.dataset.fender;setFenders(value===1||value===2?S.fend^value:value);});
ANCH_BTNS.forEach(button=>button.onclick=()=>setAnchorSelection(+button.dataset.anchor));
[['chIn',1],['chOut',-1]].forEach(([id,d])=>bindChainButton($(id),d));
$('anchDrop').onclick=dropAnchors;$('anchLock').onclick=lockAnchors;$('anchWeigh').onclick=bringInAnchors;
const actionTargetReady=()=>mooringSection==='lines'&&lines.some(l=>l.state==='fast');
[['hvBtn',1],['slBtn',-1]].forEach(([id,d])=>bindHoldButton($(id),{kind:'haul',direction:d},actionTargetReady));
$('lgBtn').onclick=()=>{if(actionTargetReady())letGo();};
lnBtns.forEach((b,i)=>b.onclick=()=>lineClick(i));

const zoomBy=scale=>{zoomMul=clamp(zoomMul*scale,.4,4);};
cv.addEventListener('wheel',e=>{
  const unit=e.deltaMode===1?32:e.deltaMode===2?AH:1;
  if(cv.inert||!e.deltaY)return;
  zoomBy(Math.exp(-e.deltaY*unit*Math.log(1.1)/100));
  invalidateFrame();
  e.preventDefault();
},{passive:false});
// view: drag orbits, right-drag (or shift-drag) pans, two fingers twist and pinch, double-click resets
const camOff={x:0,y:0},pts=new Map();let g2=null;
function yachtViewBounds(overview=false){
  const min=new T3.Vector3(Infinity,Infinity,Infinity),max=new T3.Vector3(-Infinity,-Infinity,-Infinity);
  const matrix=new T3.Matrix4(),corners=[];
  let part;
  const includeVisibleBounds=(low,high)=>{
    if(high.y<0)return;
    for(const x of [low.x,high.x])for(const y of [Math.max(0,low.y),high.y])
      for(const z of [low.z,high.z])corners.push([x,y,z]);
  };
  own.updateMatrixWorld(true);
  const local=new T3.Matrix4().copy(own.matrixWorld).invert();
  ownModel?.traverse(object=>{
    if(!object.isMesh)return;
    const geometry=object.geometry;
    if(!geometry.boundingBox)geometry.computeBoundingBox();
    part??=geometry.boundingBox.clone();
    part.copy(geometry.boundingBox).applyMatrix4(matrix.multiplyMatrices(local,object.matrixWorld));
    min.min(part.min);max.max(part.max);
    if(!overview)includeVisibleBounds(part.min,part.max);
  });
  if(!Number.isFinite(max.y)){
    min.set(-LEN/2,0,-BEAM/2);max.set(LEN/2,11.75*SL,BEAM/2);
  }
  if(!corners.length)includeVisibleBounds(min,max);
  const x=(min.x+max.x)/2,z=(min.z+max.z)/2,y=Math.max(4,max.y*.43);
  return {x,y,z,minZ:min.z,maxZ:max.z,corners:corners.map(([px,py,pz])=>[px-x,py-y,pz-z])};
}
const viewButtons=[...$('viewBody').querySelectorAll('[data-view]')];
const wingSplitGuide=$('wingSplitGuide');
const wingViews={
  2:{side:-1,direction:'forward'},7:{side:-1,direction:'split'},5:{side:-1,direction:'aft'},
  3:{side:1,direction:'forward'},8:{side:1,direction:'split'},6:{side:1,direction:'aft'}
};
const bridgeWingStations={gow:[.151,11.55],ziggy:[.12,13.6],luminance:[.075,18.5]};
const bridgeStations={gow:[.179,12.61],ziggy:[.161,15.45],luminance:[.103,20.5]};
function yachtWing(view,side){
  const mount=ownModel.userData.standardYacht?.wing;
  const [fraction,height]=(previewHull()&&bridgeWingStations[shipId])||[.057,10.4*SL];
  const station=mount?mount[0]*SL:LEN*fraction;
  const edge=Math.max(BEAM/2,side<0?-view.minZ:view.maxZ,previewHull()?.deckEdge(station)||0);
  return {station,across:side*(edge+clamp(BEAM*.11,1.05,2.4)),height:mount?mount[1]*SL:height};
}
function yachtBridge(){
  const mount=ownModel.userData.standardYacht?.bridge;
  if(mount)return {station:mount[0]*SL,across:0,height:mount[1]*SL};
  const [fraction,height]=(previewHull()&&bridgeStations[shipId])||[.103,11.25*SL];
  return {station:LEN*fraction,across:0,height};
}
function updateViewButtons(announce=true){
  const mode=yachtCamera?.mode??0;
  for(const button of viewButtons){
    const active=Number(button.dataset.view)===mode;
    button.setAttribute('aria-pressed',String(active));
    if(active&&announce)$('yachtViewStatus').textContent=button.getAttribute('aria-label');
  }
  viewToggle.classList.toggle('has-equipment',mode!==0);
}
function exitYachtView(restore=true){
  if(!yachtCamera)return;
  const saved=yachtCamera.docking;
  snapYachtCamera=Boolean(yachtCamera.wing||yachtCamera.bridge||hold||reduceMotion);
  yachtCamera=null;
  if(restore){
    ({pitch,zoomMul,rotv,topDown,chase}=saved);camOff.x=saved.x;camOff.y=saved.y;
  }
  updateViewButtons();
}
function setYachtView(mode){
  if(mode===0){exitYachtView();return;}
  const current=yachtCamera,wing=wingViews[mode],switchingWings=Boolean(wing&&current?.wing);
  if(mode===current?.mode&&!wing)return;
  if(!switchingWings){
    const docking=current?.docking??{pitch,zoomMul,rotv,topDown,chase,x:camOff.x,y:camOff.y};
    yachtCamera={...yachtViewBounds(),mode,docking};
    zoomMul=1;topDown=chase=false;camOff.x=camOff.y=0;
  }else yachtCamera.mode=mode;
  if(mode===1){
    const aft=Math.atan2(-Math.cos(RP),-Math.sin(RP));
    const side=Math.sin(yawE-aft)<0?-1:1;
    rotv=aft+side*(AW<AH*.8?.49:.83);pitch=.51;
  }else if(mode===4){
    yachtCamera.bridge=yachtBridge();rotv=0;pitch=.32;
  }else if(wing){
    const {side,direction}=wing;
    if(Math.sign(yachtCamera.wing?.across)!==side)yachtCamera.wing=yachtWing(yachtCamera,side);
    // Stay slightly outboard so the hull and the quay are both in view.
    const aft=-side*.07;
    yachtCamera.split=direction==='split';
    yachtCamera.aftAngle=aft;
    rotv=direction==='aft'?aft:-side*(Math.PI-.035);
    if(!switchingWings)pitch=.30;
  }
  // Wing eye and heading already switch immediately, so keep easing the user's tilt.
  snapYachtCamera=!switchingWings&&Boolean(current?.wing||current?.bridge||mode>1||hold||reduceMotion);
  updateViewButtons();
}
updateViewButtons(false);
for(const button of viewButtons)button.onclick=event=>{
  if(state!=='play'||cv.inert||S.cineT!=null)return;
  setYachtView(Number(button.dataset.view));
  if(event.detail)cv.focus({preventScroll:true});
  invalidateFrame();
};
function bridgeRotation(view,angle){
  if(view?.wing){
    // Resolve the whole outboard half-circle, from straight aft to forward.
    return view.wing.across<0?clamp(angle,0,Math.PI):clamp(angle,-Math.PI,0);
  }
  return view?.bridge?clamp(angle,-.6,.6):angle;
}
function turnCamera(angle,aft=false){
  if(aft&&yachtCamera?.split){
    yachtCamera.aftAngle=bridgeRotation(yachtCamera,yachtCamera.aftAngle+angle);return;
  }
  rotv+=angle;
  if(S.cineT==null||reduceMotion)rotv=bridgeRotation(yachtCamera,rotv);
}
const gest=()=>{const[a,b]=pts.values();return{a:Math.atan2(b.y-a.y,b.x-a.x),d:Math.hypot(b.x-a.x,b.y-a.y)};};
cv.addEventListener('pointerdown',e=>{
  if(cv.inert||pts.size===2||(e.button!==0&&e.button!==2))return;
  capturePointer(cv,e.pointerId);cv.focus({preventScroll:true});
  let aft=false;
  if(yachtCamera?.split&&(S.cineT==null||reduceMotion)){
    const {stacked,at}=wingSplitLayout(),bounds=cv.getBoundingClientRect();
    aft=(stacked?e.clientY-bounds.top:e.clientX-bounds.left)>=at;
  }
  pts.set(e.pointerId,{x:e.clientX,y:e.clientY,pan:e.button===2||e.shiftKey,aft});
  if(pts.size===2)g2=gest();
});
cv.addEventListener('pointermove',e=>{
  const p=pts.get(e.pointerId);if(!p)return;
  const dx=e.clientX-p.x,dy=e.clientY-p.y;p.x=e.clientX;p.y=e.clientY;
  invalidateFrame();
  if(pts.size===2){
    const n=gest();
    if(g2.d>=8&&n.d>=8){const da=n.a-g2.a;turnCamera(-Math.atan2(Math.sin(da),Math.cos(da)),pts.values().next().value.aft);zoomBy(n.d/g2.d);}
    g2=n;return;
  }
  if((yachtCamera?.wing||yachtCamera?.bridge)&&(S.cineT==null||reduceMotion)){
    // Drag the viewing direction while the eye stays in place.
    turnCamera(dx*.009*(p.pan?1:-1),p.aft);pitch=clamp(pitch+dy*.005,.10,.70);return;
  }
  if(p.pan){const s=camD*.7/AH,c0=Math.cos(yawE),s0=Math.sin(yawE),f=dy*s/Math.max(.35,Math.sin(pitchE)),r=-dx*s;
    const nx=clamp(camOff.x+c0*r-s0*f,-300,300),ny=clamp(camOff.y-s0*r-c0*f,-300,300);cam.x+=nx-camOff.x;cam.y+=ny-camOff.y;camOff.x=nx;camOff.y=ny;}
  else{rotv-=dx*.006;pitch=clamp((topDown?1.5:pitch)+dy*.005,.1,1.5);topDown=false;}
});
['pointerup','pointercancel','lostpointercapture'].forEach(n=>cv.addEventListener(n,e=>{
  if(!pts.delete(e.pointerId))return;
  forgetPointer(cv,e.pointerId);g2=null;
}));
cv.addEventListener('contextmenu',e=>e.preventDefault());
function resetOverview(){
  camOff.x=camOff.y=0;zoomMul=1;topDown=false;chase=explore;
  rotv=explore?-.39:0;pitch=explore?.40:.27;
  snapYachtCamera=true;
}
cv.addEventListener('dblclick',()=>{if(cv.inert)return;if(S.cineT==null)exitYachtView(false);resetOverview();invalidateFrame();});

function setMooringSection(section){
  const panels={anchors:'anchorBody',lines:'lnBody',fenders:'fenderBody',view:'viewBody',gear:'gearBody'};
  if(section!==null&&!Object.hasOwn(panels,section))return;
  const previous=mooringSection,focused=previous&&$(panels[previous]).contains(document.activeElement);
  if(section!==previous){
    releaseMooringInputs();
    if(section==='anchors')sel=-1;
    mooringSection=section;
  }
  for(const [name,id] of Object.entries(panels)){$(id).hidden=name!==section;$(name+'T').setAttribute('aria-controls',id);$(name+'T').setAttribute('aria-expanded',String(name===section));}
  syncMooringLayout();updateMooringUI();invalidateLayout();
  if(focused&&section!==previous){const heading=$((section||previous)+'T');if(!heading.closest('[inert]'))heading.focus({preventScroll:true});}
}
for(const section of ['anchors','lines','fenders','view','gear'])$(section+'T').onclick=()=>setMooringSection(mooringSection===section?null:section);
{const CORN=['c-tr','c-br','c-bl','c-tl'],g=$('gLines'),setC=c=>{CORN.forEach(k=>g.classList.toggle(k,k===c));try{localStorage.setItem('sternto-panel',c);}catch(e){}invalidateLayout();};
 try{const c=localStorage.getItem('sternto-panel');if(CORN.includes(c))setC(c);}catch(e){}
 const paired=matchMedia('(min-width: 900px) and (min-height: 521px) and (pointer: fine)');
 $('cornerBtn').onclick=()=>{
   const cur=CORN.find(k=>g.classList.contains(k))||'c-tr';
   setC(paired.matches?(cur.endsWith('r')?'c-tl':'c-tr'):CORN[(CORN.indexOf(cur)+1)%4]);
 };}
addEventListener('keydown',e=>{
  if(e.defaultPrevented||e.isComposing||e.ctrlKey||e.metaKey||e.altKey)return;
  const k=e.key.length===1?e.key.toLowerCase():e.key;
  const modal=currentModal();
  if(modal){
    if(k==='Tab'){trapModalFocus(e,modal);return;}
    if(k==='Escape'){
      if(modal===$('help'))closeHelp();else if(paused)resume();
      e.preventDefault();return;
    }
    // Native buttons keep their Enter/Space actions; Enter on the sheet itself starts play.
    if(k==='Enter'&&modal===$('menu')&&!e.target.closest('button,input,select,textarea,a,[contenteditable]')){paused?resume():start();e.preventDefault();}
    return;
  }
  if(e.target.closest('input:not([type="range"]),textarea,select,[contenteditable="true"]'))return;
  if(e.target.closest('input[type="range"]')&&(/^Arrow/.test(k)||['Home','End','PageUp','PageDown'].includes(k)))return;
  if((k===' '||k==='Enter')&&e.target.closest('button,a'))return;
  if(state==='play'){
    if(k==='Escape'){if(!e.repeat){if(mooringSection)setMooringSection(null);else openMenu();}e.preventDefault();return;}
    if(k==='p'){if(!e.repeat)togglePause();e.preventDefault();return;}
    if(hold||S.cineT!=null&&!S.cineDone)return;
    let used=true;
    // left hand: port engine and thruster; right hand: starboard engine and rudder
    if(k==='w'||k==='s'||k==='ArrowUp'||k==='ArrowDown'){
      if(S.enginesRunning&&(!e.repeat||held[k]))held[k]=1;
    }
    else if(k==='ArrowLeft'||k==='ArrowRight'){if(!e.repeat||held[k])held[k]=1;}
    else if(k==='c')setRud(0);else if(k==='q'){if(!e.repeat)toggleSync();}
    else if(k===' ')allStop();
    else if(k>='1'&&k<='6'){if(!e.repeat)lineClick(+k-1);}
    else if(k==='h'||k==='j'){if(!e.repeat||inputSources.has('shortcut:'+k))setHeldInput('shortcut:'+k,{kind:'haul',direction:k==='h'?1:-1});}
    else if(k==='g'){if(!e.repeat)letGo();}
    else if(k==='f'){if(!e.repeat)toggleFend();}
    else if(k==='x'){if(!e.repeat){if(selectedAnchors().some(a=>a.paying))lockAnchors();else dropAnchors();}}
    else if(k==='b'){if(!e.repeat)bringInAnchors();}
    else if(k==='z'){if(!e.repeat)cycleAnchSel();}
    else if(k==='a'||k==='d'){if(!e.repeat||inputSources.has('shortcut:'+k))setHeldInput('shortcut:'+k,{kind:'thruster',direction:k==='a'?-1:1});}
    else if(k==='r'){if(!e.repeat)start();}
    else if(k==='['||k===']')turnCamera(k==='['?-.1:.1);
    else if(k==='t'||k==='v'){
      if(!e.repeat){
        if((yachtCamera?.wing||yachtCamera?.bridge)&&S.cineT==null)exitYachtView();
        if(k==='t')topDown=!topDown;else chase=!chase;
      }
    }
    else if(k==='='||k==='+')zoomBy(1.15);else if(k==='-')zoomBy(1/1.15);
    else used=false;
    if(used)e.preventDefault();
  }
});
addEventListener('keyup',e=>{const k=e.key.length===1?e.key.toLowerCase():e.key;
  delete held[k];engineDetents.delete(k);
  if(k==='a'||k==='d'||k==='h'||k==='j')setHeldInput('shortcut:'+k,null);
});
addEventListener('blur',releaseControls);

/* ---------- menu ---------- */
let modalFocus=null,menuReturnFocus=null;
function currentModal(){return !$('help').hidden?$('help'):!$('menu').hidden?$('menu'):null;}
const modalItems=modal=>[...modal.querySelectorAll('button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),a[href],[tabindex="0"]')].filter(el=>!el.closest('[hidden],[inert]')&&el.getClientRects().length);
function syncPlayerPresence(){
  const visible=!document.hidden&&!contextUnavailable;
  const hasVoyage=state==='play'&&$('menu').hidden&&$('help').hidden;
  lifecycle.onSharedHarbourMode?.(visible&&(hasVoyage||!!pendingYacht),getSharedPose,showNearbyYachts);
  if(!visible){lifecycle.onPresenceMode?.('idle');return;}
  if(!$('menu').hidden){lifecycle.onPresenceMode?.('menu');return;}
  lifecycle.onPresenceMode?.(state==='play'&&!hold&&$('result').hidden?'playing':'idle');
}
const getSharedPose=()=>S&&{ship:shipId,x:S.x,y:S.y,heading:S.psi};
function refreshModalState(preferred){
  const modal=currentModal();
  const cinematic=S&&S.cineT!=null&&!S.cineDone;
  viewToggle.disabled=S?.cineT!=null;
  for(const button of viewButtons)button.disabled=viewToggle.disabled;
  for(const el of [hudEl,$('dock'),$('gLines'),$('result'),glc])el.inert=!!modal||!!(cinematic&&el!==hudEl&&el!==$('result'));
  $('menu').inert=modal===$('help');
  if(modal){
    if(modal!==modalFocus||!modal.contains(document.activeElement)||preferred){
      const focus=preferred&&modal.contains(preferred)?preferred:modal===$('help')?$('helpClose'):paused?$('resume'):$('go');
      (focus.disabled?modal:focus).focus({preventScroll:true});
    }
  }else if(modalFocus||preferred){
    const focus=preferred||menuReturnFocus;
    (focus&&focus.isConnected&&!focus.closest('[hidden],[inert]')?focus:glc).focus({preventScroll:true});
  }
  modalFocus=modal;
  syncPlayerPresence();
}
function trapModalFocus(e,modal){
  const items=modalItems(modal),i=items.indexOf(document.activeElement);
  if(!items.length){e.preventDefault();modal.focus({preventScroll:true});return;}
  if(e.shiftKey&&i<=0){e.preventDefault();items[items.length-1].focus();}
  else if(!e.shiftKey&&(i<0||i===items.length-1)){e.preventDefault();items[0].focus();}
}
function openHelp(){clearYachtJoin();releaseControls();$('menu').hidden=true;$('result').hidden=true;$('help').hidden=false;refreshModalState();invalidateFrame();}
function closeHelp(){$('help').hidden=true;$('menu').hidden=false;refreshModalState($('helpBtn'));invalidateFrame();}
let wakeSentinel=null,wakeRequest=null;
const wantsWakeLock=()=>state==='play'&&!hold&&document.visibilityState==='visible';
function syncWakeLock(){
  if(!navigator.wakeLock)return;
  if(!wantsWakeLock()){
    if(wakeSentinel){const lock=wakeSentinel;wakeSentinel=null;lock.release().catch(()=>{});}
    return;
  }
  if(wakeSentinel||wakeRequest)return;
  wakeRequest=navigator.wakeLock.request('screen').then(async lock=>{
    if(!wantsWakeLock()){await lock.release();return;}
    wakeSentinel=lock;lock.addEventListener('release',()=>{if(wakeSentinel===lock)wakeSentinel=null;});
  }).catch(()=>{}).finally(()=>{wakeRequest=null;});
}
const MISSION_I=LEVELS.findIndex(L=>L.mission);
const challengeSelect=$('challengeSel'),vesselSelect=$('shipSel'),vesselSize=$('vesselSize');
const exploreMode=$('exploreMode'),missionMode=$('missionMode'),destinationSelect=$('exploreDestination');
function refreshExploreDestinations(){
  $('exploreDestinationField').hidden=!explore;
  if(!explore)return;
  const assigned=sharedHarbourBerth(shipId);
  destinationSelect.replaceChildren(new Option(assigned.name,''),
    ...sharedGuestBerths(shipId).map(({id,name})=>new Option(name,id)));
  destinationSelect.value=exploreBerthId;
}
destinationSelect.onchange=()=>{
  if(!explore)return;
  exploreBerthId=destinationSelect.value;
  slip=exploreSlip();
  buildSlipMarker();
  if(!lines.some(line=>line.state==='throw'||line.state==='haul'))homeHands();
  navCache.key='';
  updateNavigation();
  invalidateFrame();
};
const challenges=new Map();
function addChallenge(value,label,level,mode=false){
  challenges.set(value,{level,mode});
  challengeSelect.add(new Option(label,value));
}
const noChallenge=new Option('Select…','');
noChallenge.disabled=true;
challengeSelect.add(noChallenge);
LEVELS.forEach((level,i)=>{if(!level.mission)addChallenge(level.pier66?'pier66-'+level.pier66:String(i),level.name,i);});
addChallenge('reef','Reef run',MISSION_I,'reef');
addChallenge('canal','Canal run',MISSION_I,'canal');
addChallenge('west-cut','Town landing',MISSION_I,'west-cut');
challengeSelect.onchange=()=>{
  const selection=challenges.get(challengeSelect.value);
  if(selection)pick(selection.level,selection.mode);
};
exploreMode.onclick=()=>pick(MISSION_I,true);
missionMode.onclick=()=>pick(MISSION_I);
const formatTonnage=(amount,unit)=>`${amount.toLocaleString('en-AU')} ${unit}`;
function shipLabel({name,L,m,gt}){
  const tonnage=gt?formatTonnage(gt,'GT'):formatTonnage(m/1e3,'t');
  return `${name?name+' · ':''}${L} m · ${tonnage}`;
}
function showVesselSize({L,B,maxDraft,gt}){
  const dimensions=[`${L} m length`,`${B.toFixed(2)} m beam`];
  if(maxDraft)dimensions.push(`${maxDraft} m max draft`);
  if(gt)dimensions.push(formatTonnage(gt,'GT'));
  vesselSize.textContent=dimensions.join(' · ');
}
const modelLoaders={gow:lifecycle.loadGowModel,ziggy:lifecycle.loadZiggyModel,luminance:lifecycle.loadLuminanceModel},modelRequests=new Map();
function requestVesselModel(id){
  let request=modelRequests.get(id);
  if(!request){
    request=Promise.resolve().then(modelLoaders[id]).then(model=>{
      importedModels.set(id,model);return model;
    }).finally(()=>modelRequests.delete(id));
    modelRequests.set(id,request);
  }
  return request;
}
let pendingShip=null,pendingYacht=null;
for(const [label,ids] of [['Standard yachts',['super','ls','standard102']],['Named yachts',['gow','luminance']]]){
  const group=document.createElement('optgroup');group.label=label;
  for(const id of ids)group.appendChild(new Option(shipLabel(SHIPS[id]),id));
  vesselSelect.appendChild(group);
}
vesselSelect.onchange=()=>chooseShip(vesselSelect.value);
function clearShipLoading(){
  if(!pendingShip)return;
  vesselSelect.removeAttribute('aria-busy');pendingShip=null;
  $('go').disabled=false;$('resume').disabled=false;
}
async function chooseShip(id){
  if(pendingYacht||pendingShip?.id===id)return;
  clearShipLoading();
  showVesselSize(SHIPS[id]);
  const load=modelLoaders[id];
  if(load&&!importedModels.has(id)){
    const selection={id};pendingShip=selection;vesselSelect.setAttribute('aria-busy','true');
    $('go').disabled=true;$('resume').disabled=true;
    const label=shipLabel(SHIPS[id]);
    $('spec').textContent='Loading '+label+'…';
    try {
      await requestVesselModel(id);
    } catch(error) {
      if(pendingShip!==selection)return;
      console.warn('Could not load '+label,error);
      if(id!=='gow'){
        clearShipLoading();
        vesselSelect.value=shipId;
        showVesselSize(SHIPS[shipId]);
        $('spec').textContent='Could not load '+label+'. Select it to retry.';
        return;
      }
      // Keep the built-in Gow-zilla fallback available if its model fails to load.
    }
    if(pendingShip!==selection)return;
    clearShipLoading();
  }
  setShip(id);
}
function setShip(id){
  if(id!==shipId)exitYachtView();
  setShipParams(id);
  const rudderLimit=helmRudderLimit();
  RUD.min=-rudderLimit;RUD.max=rudderLimit;
  buildOwn();overviewBounds=yachtViewBounds(true);$('spec').textContent='';
  vesselSelect.value=id;
  showVesselSize(SHIPS[id]);
  pick(lvI,westCutRun?'west-cut':canalRun?'canal':reefRun?'reef':explore);
}
function condLabels(){$('cWv').textContent=env.wk+' kn';$('cDv').textContent=pt(env.wFrom);$('cSv').textContent=selectedWeather.sh.toFixed(1)+(stops?' m base':' m');}
function pick(i,ex=false,keepTraffic=false){
  const mission=!!LEVELS[i].mission;
  reefRun=mission&&ex==='reef';westCutRun=mission&&ex==='west-cut';canalRun=mission&&(ex==='canal'||westCutRun);explore=mission&&ex===true;
  nightEnv0=null;buildLevel(i);build3D();
  if(reefRun)selectedWeather={wk:14,wFrom:200,sh:1.1,sFrom:190};
  else if(canalRun)selectedWeather={wk:8,wFrom:270,sh:.15,sFrom:190};
  else selectedWeather={wk:LV.wind[0],wFrom:LV.wind[1],sh:LV.swell[0],sFrom:LV.swell[1]};
  Object.assign(env,selectedWeather);
  $('cW').value=env.wk;$('cD').value=env.wFrom;$('cS').value=env.sh;condLabels();
  const missionModeActive=mission&&!explore&&!reefRun&&!canalRun;
  challengeSelect.value=canalRun?ex:reefRun?'reef':mission?'':LV.pier66?'pier66-'+LV.pier66:String(i);
  exploreMode.setAttribute('aria-pressed',String(explore));
  $('spec').textContent='';
  refreshExploreDestinations();
  missionMode.setAttribute('aria-pressed',String(missionModeActive));
  $('mStart').hidden=!missionModeActive;
  $('bName').textContent=canalRun?canalRoute.name:explore?'Explore':reefRun?'Reef run':LV.name;reset(keepTraffic);
  if(state==='menu'){paused=false;$('resume').hidden=true;$('go').classList.add('hot');}
}
$('cW').oninput=e=>{selectedWeather.wk=env.wk=+e.target.value;condLabels();};
$('cD').oninput=e=>{selectedWeather.wFrom=env.wFrom=+e.target.value;condLabels();};
$('cS').oninput=e=>{
  selectedWeather.sh=+e.target.value;
  if(!stops)env.sh=selectedWeather.sh;
  else if(!S.leg0)env.sh=missionStartSwell();
  condLabels();
};
// mission: start at any stop, as if she has just let go from the one before
let missionStart=0;
document.querySelectorAll('#mStart .btn').forEach(b=>b.onclick=()=>{missionStart=+b.dataset.k;document.querySelectorAll('#mStart .btn').forEach(x=>x.setAttribute('aria-pressed',x===b));});
function jumpStage(k){
  const pv=stops[k-1].slip;S.x=pv.x;S.y=pv.y;S.psi=pv.h;S.u=S.v=S.r=0;S.legT0=S.t;cam.x=S.x;cam.y=S.y;
  setStop(k);mooredStart();
  shC.x=pv.x;shC.y=pv.y;setWaves();
  toast(stops[k-1].done,2200);
}
/* Shared public total: one count per successful new game; reads never increment. */
const PLAYS_URL='https://abacus.jasoncameron.dev/',PLAYS_KEY='sternto-dock-sim/plays';let displayedPlays=-1,playsReadPending=null,playsLastRead=-Infinity,playsRevision=0;
function playsStatus(text='',retry=false){
  const note=$('playsState');note.textContent=text;note.hidden=!text;$('playsRetry').hidden=!retry;invalidateFrame();
}
function showPlays(n){
  if(!Number.isSafeInteger(n)||n<0||n<displayedPlays)return;displayedPlays=n;playsRevision++;
  $('playsN').textContent=n.toLocaleString('en-AU');$('plays').hidden=false;
  playsStatus();
}
function plays(op,force=false){
  if(location.origin!=='https://fourstripes.github.io'||!/^\/stern-to\/(?:index\.html)?$/.test(location.pathname)||!['get','hit'].includes(op))return;
  if(op==='get'){
    if(playsReadPending)return playsReadPending;
    if(!force&&performance.now()-playsLastRead<5000)return;
    playsLastRead=performance.now();
    if(displayedPlays<0){$('playsN').textContent='Loading…';playsStatus();}
    $('playsRetry').hidden=true;$('plays').hidden=false;
  }
  const revision=playsRevision;
  const request=(async()=>{
    for(let attempt=0;attempt<(op==='get'?2:1);attempt++){
      if(op==='get')playsLastRead=performance.now();
      const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),30000);
      try{
        const response=await fetch(PLAYS_URL+op+'/'+PLAYS_KEY,{cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',signal:controller.signal});
        if(!response.ok)throw new Error('Counter unavailable');
        const data=await response.json();if(!Number.isSafeInteger(data.value)||data.value<0)throw new Error('Invalid counter value');showPlays(data.value);return;
      }catch{}finally{clearTimeout(timeout);}
      // A newer successful response owns the display; never replay an ambiguous increment.
      if(playsRevision!==revision)return;
      if(op==='get'&&attempt===0){
        playsStatus('Retrying…');await new Promise(resolve=>setTimeout(resolve,3000));
        if(playsRevision!==revision)return;
      }else if(op==='get'||!playsReadPending){
        if(displayedPlays<0)$('playsN').textContent='Unavailable';
        $('plays').hidden=false;playsStatus(displayedPlays<0?'':'Last known',true);
      }
    }
  })();
  if(op==='get'){playsReadPending=request;request.finally(()=>{playsReadPending=null;});}
  return request;
}
$('playsRetry').onclick=()=>plays('get',true);
addEventListener('online',()=>{if(!$('menu').hidden)plays('get',true);});
plays('get');
function setYachtJoin(attempt){
  pendingYacht=attempt;
  for(const control of [vesselSelect,challengeSelect,exploreMode,missionMode])control.disabled=!!attempt;
  $('go').disabled=$('resume').disabled=!!(attempt||pendingShip);
  $('spec').textContent=attempt?'Checking yacht availability…':'';
}
function clearYachtJoin(){if(pendingYacht)setYachtJoin(null);}
function yachtUnavailable(status){
  if(state==='play')openMenu();
  const yacht=SHIPS[shipId];
  $('spec').textContent=status==='taken'
    ?`${yacht.name??`${yacht.L} m yacht`} is in use. Choose another yacht or try again.`
    :'Harbour connection unavailable. Try again.';
  if(status==='taken')vesselSelect.focus({preventScroll:true});
}
function withYachtSlot(launch){
  if(pendingShip||pendingYacht||document.hidden||contextUnavailable)return;
  return lifecycle.claimSharedYacht?joinYacht(launch):launch();
}
async function joinYacht(launch){
  const attempt={};setYachtJoin(attempt);
  let status;
  try{
    status=await lifecycle.claimSharedYacht(shipId,getSharedPose,showNearbyYachts,yachtUnavailable);
  }catch{status='unavailable';}
  if(pendingYacht!==attempt)return;
  clearYachtJoin();
  if(status!=='ready'){yachtUnavailable(status);return;}
  try{launch();}
  catch(error){
    lifecycle.onSharedHarbourMode?.(false,getSharedPose,showNearbyYachts);
    lifecycle.onError?.(error);
  }
}
function start(){
  return withYachtSlot(startVoyage);
}
function startVoyage(){
  releaseControls();paused=false;
  exitYachtView();
  resetOverview();$('menu').hidden=true;$('help').hidden=true;$('result').hidden=true;
  reset();state='play';acc=0;setPaused(false,false);refreshModalState(glc);
  if(stops&&missionStart>0)jumpStage(missionStart);
  else if(!stops)toast(canalRun?canalRoute.sub:explore?'Fort Lauderdale · '+slip.name:reefRun?'Reef run · turn into the marked pass, wiggle through the reef and out to the circle at sea':LV.sub,3200);
  syncWakeLock();invalidateFrame();plays('hit');
}
let paused=false,hold=false,resumeOnReturn=false;
function setPaused(value,announce=true){
  resumeOnReturn=false;
  hold=!!value;releaseControls();resetFrameClock();const b=$('pauseBtn');($('pauseLabel')||b).textContent=hold?'Play':'Pause';b.classList.toggle('on',hold);b.setAttribute('aria-pressed',String(hold));
  if(announce)toast(hold?'Paused':'Under way',hold?1e9:900);syncWakeLock();syncPlayerPresence();invalidateFrame();
}
function suspendForPage(){
  clearYachtJoin();
  if(state==='play'&&!hold&&!contextUnavailable){
    setPaused(true,false);
    resumeOnReturn=true;
  }else{
    releaseControls();
    resetFrameClock();
  }
  cancelAnimationFrame(rafId);rafId=0;
  syncWakeLock();
  lifecycle.onPresenceMode?.('idle');
  lifecycle.onSharedHarbourMode?.(false,getSharedPose,showNearbyYachts);
}
function returnToPage(){
  if(document.hidden)return;
  if(state==='play'&&!contextUnavailable&&(resumeOnReturn||lifecycle.claimSharedYacht)){
    withYachtSlot(()=>{
      if(resumeOnReturn)setPaused(false,false);
      else redrawReturnedPage();
    });
  }else{
    redrawReturnedPage();
  }
}
function redrawReturnedPage(){
  resumeOnReturn=false;
  releaseControls();
  resetFrameClock();
  invalidateFrame();
  syncWakeLock();
  syncPlayerPresence();
}
function togglePause(){if(state==='play'&&!pendingYacht)setPaused(!hold);}
function openMenu(){
  clearYachtJoin();
  if(state==='play'){paused=true;menuReturnFocus=document.activeElement;}releaseControls();state='menu';
  $('result').hidden=true;$('help').hidden=true;$('menu').hidden=false;$('resume').hidden=!paused;$('go').classList.toggle('hot',!paused);
  refreshModalState();syncWakeLock();invalidateFrame();plays('get');
}
function resume(){
  if(!paused)return;
  return withYachtSlot(()=>{
    releaseControls();paused=false;state='play';resetFrameClock();$('menu').hidden=true;$('help').hidden=true;
    if(resumeOnReturn)setPaused(false,false);
    refreshModalState();syncWakeLock();invalidateFrame();
  });
}
$('rKeep').onclick=()=>{
  if(pendingYacht)return;
  if(banner==='won')startDepart(false);
  else{
    if(banner==='dep'){S.mode='arrive';S.done=false;if(LV.pier66)S.pierBridgeCleared=false;S.legT0=S.t;S.legHits0=S.hits;toast('Bring her back onto the berth',2400);}
    if(banner==='mission'){
      const view=S.cineView;if(view){({pitch,zoomMul,rotv,topDown,chase}=view);camOff.x=view.x;camOff.y=view.y;}
      S.cineT=null;refreshModalState(glc);
    }
    $('result').hidden=true;syncPlayerPresence();invalidateFrame();
  }
};
$('helpBtn').onclick=openHelp;$('helpClose').onclick=closeHelp;
$('go').onclick=start;$('resume').onclick=resume;$('pauseBtn').onclick=togglePause;$('secureBtn').onclick=allSecure;
{const b=$('minBtn'),setMini=m=>{app.classList.toggle('mini',m);b.setAttribute('aria-pressed',m);b.textContent='Mirroring · '+(m?'on':'off');try{localStorage.setItem('sternto-mini',m?'1':'0');}catch(e){}};
 try{if(localStorage.getItem('sternto-mini')==='1')setMini(true);}catch(e){}
 b.onclick=()=>setMini(!app.classList.contains('mini'));}
{const b=$('gfxBtn'),label=()=>{b.textContent='Graphics · '+gfx[0].toUpperCase()+gfx.slice(1);b.setAttribute('aria-label','Graphics quality: '+gfx+'. Tap to change');};
 const setGfx=m=>{gfx=m;try{localStorage.setItem('sternto-gfx',m);}catch(e){}const t=GFX_TIER[gfx];
   if(t){qual=t.scale;applyWaterQuality(t.low);}else{qualityController.resetTiming();qual=qualityController.scale;applyWaterQuality(qualityController.low);}resize();label();};
 b.onclick=()=>setGfx(GFX_MODES[(GFX_MODES.indexOf(gfx)+1)%GFX_MODES.length]);
 if(gfx!=='auto'){const t=GFX_TIER[gfx];qual=t.scale;applyWaterQuality(t.low);}label();
 ['dock','gLines'].forEach(id=>{const el=$(id);let t=0;el.addEventListener('pointerdown',()=>{el.classList.add('woke');clearTimeout(t);},true);
   ['pointerup','pointercancel'].forEach(n=>el.addEventListener(n,()=>{clearTimeout(t);t=setTimeout(()=>el.classList.remove('woke'),2200);},true));});}
{const P=['pos-m','pos-r','pos-l'],d=$('dock'),setP=c=>{P.forEach(k=>d.classList.toggle(k,k===c));try{localStorage.setItem('sternto-dockpos',c);}catch(e){}};
 try{const c=localStorage.getItem('sternto-dockpos');if(P.includes(c))setP(c);}catch(e){}
 $('dockPos').onclick=()=>{const cur=P.find(k=>d.classList.contains(k))||'pos-m';setP(P[(P.indexOf(cur)+1)%3]);};}$('menuBtn').onclick=openMenu;
$('midBtn').onclick=()=>{if(canDrive())setRud(0);};$('rMenu').onclick=openMenu;$('rRetry').onclick=start;
$('rNext').onclick=()=>{if(pendingYacht)return;if(banner==='dep'){$('result').hidden=true;syncPlayerPresence();passage();}else startDepart(true);};

/* ---------- boot ---------- */
function boot(d){
  addEventListener('resize',invalidateLayout);
  const ro=new ResizeObserver(invalidateLayout);[app,hudEl,$('dock'),$('gLines')].forEach(el=>ro.observe(el));
  const mo=new MutationObserver(invalidateLayout);[app,$('dock')].forEach(el=>mo.observe(el,{attributes:true,attributeFilter:['class']}));
  for(const type of ['pointerdown','pointermove','pointerup','wheel','keydown','keyup','input','click','focusin'])document.addEventListener(type,invalidateFrame,{capture:true,passive:true});
  document.addEventListener('visibilitychange',()=>{if(document.hidden)suspendForPage();else returnToPage();});
  addEventListener('pagehide',suspendForPage);
  addEventListener('pageshow',()=>{returnToPage();invalidateLayout();});
  lvI=d&&Number.isInteger(d.level)&&d.level>=0&&d.level<LEVELS.length?d.level:0;
  const restoredShip=d?.ship==='ziggy'?'standard102':d?.ship;
  setShip(Object.hasOwn(SHIPS,restoredShip)?restoredShip:'super');
  resetFrameClock();invalidateLayout();
}
boot({});
}
