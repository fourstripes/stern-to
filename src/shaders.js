/* Stern-To shaders: the sky, the sea surface and the foam field passes. Plain GLSL strings, kept apart from the game code. */
import { WATER_GLSL } from './water.js?v=20261208-mission-rollers';

export const SKY_GLSL=`
uniform float uT,uNight;uniform vec3 uSun,uFog;
float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+vec2(1.,1.)),f.x),f.y);}
float fbm(vec2 p){float s=0.,w=.5;for(int i=0;i<4;i++){s+=w*noise(p);p=p*2.03+17.1;w*=.5;}return s;}
vec3 sky(vec3 d,float fine){
  float h=max(d.y,0.);
  vec3 c=mix(uFog,vec3(.1,.14,.18),pow(h,.5));
  vec2 uv=d.xz/(h+.18);
  float cl=fine<-.5?.42+.3*noise(uv*1.3+uT*.005):fbm(uv*.9+vec2(uT*.006,uT*.003));
  if(fine>.5)cl=cl*.72+fbm(uv*2.7-uT*.004)*.28;
  float m=smoothstep(.36,.7,cl)*smoothstep(.02,.3,h);
  float sd=max(dot(d,uSun),0.);
  vec3 cloud=mix(vec3(.62,.66,.67),vec3(.05,.065,.08),smoothstep(.42,.8,cl));
  // Tone down sunlit clouds and the warm halo when reflected by the water.
  cloud+=vec3(1.,.93,.8)*pow(sd,5.)*(fine>.5?.55:.14)*(1.-smoothstep(.5,.85,cl));
  c=mix(c,cloud,m*.92);
  c+=vec3(1.,.95,.86)*(pow(sd,9.)*(fine>.5?.35:.07)+pow(sd,80.)*(fine>.5?1.8:.55))*(1.-m*.7);
  if(uNight>0.){ // moonlit night: dark blue sky, stars, a milky moon
    vec3 nc=c*vec3(.14,.17,.26);
    if(d.y>0.){vec2 sp=d.xz/(d.y+.25)*70.;float st=step(.9965,hash(floor(sp)))*smoothstep(.02,.35,d.y)*(1.-m*.9);nc+=vec3(.85,.9,1.)*st*(.6+.4*sin(uT*3.+hash(floor(sp))*40.));}
    float md=max(dot(d,uSun),0.);nc+=vec3(1.,.98,.92)*smoothstep(.99935,.99965,md)*1.3+vec3(.55,.6,.72)*pow(md,40.)*.3;
    c=mix(c,nc,uNight);}
  return c;
}`;
/* Water displaced by the hull, from the leading hump to the recorded stern wake. */
export const HULL_GLSL=`
#define SQ(x) ((x)*(x))
uniform vec4 uShip,uHull,uPreviewHull;uniform float uQuarter;uniform vec2 uStern;uniform vec4 uHullPl;
const int STERN_TRACK_N=24;
uniform vec4 uSternTrack[STERN_TRACK_N],uSternTrackBox;uniform float uSternTrackN;
uniform float uSternTrackBank[STERN_TRACK_N];
/* A rounded transom tapers from 93% of the beam to 70% at the flat face. The
   two radii scale with the hull dimensions, including on the narrower boats. */
vec3 sternOutline(vec2 p,float L,float B){
  float width=B*(.93+.07*clamp(p.x/L+.9,0.,1.));
  vec2 r=vec2(.23*B,.10*L),q=vec2(abs(p.y)-width,-p.x-L)+r,s=q/r,v=max(s,0.);
  float len=length(v);
  vec2 n=(len>1e-4?v/len:(s.x>s.y?vec2(1.,0.):vec2(0.,1.)))/r;
  float nm=length(n);
  return vec3((len+min(max(s.x,s.y),0.)-1.)/nm,n/nm);
}
float sternQuarterH(vec2 p,float L,float B,float U,float sc){
  if(p.x>-.38*L||p.x<-L-8.*sc||abs(p.y)>B*2.6)return 0.;
  float speed=max(U,0.),run=smoothstep(.7,2.5,speed),span=abs(p.y);
  float width=B*(.93+.07*clamp(p.x/L+.9,0.,1.));
  return uQuarter*run*min(.2,.009*speed*speed)*sc*exp(-SQ((p.x+L*.83)/(4.6*sc))-SQ((span-width-.48*sc)/(1.25*sc)));
}
vec3 wakeMound(vec2 q,vec2 peak,vec2 radius){
  vec2 p=(q-peak)/radius;
  float dome=max(0.,1.-dot(p,p));
  return vec3(dome*dome,-4.*dome*p/radius);
}
/* Broad, rounded groups of displaced water follow the recorded transom.
   The returned slopes light the same shapes without revealing mesh facets. */
vec3 sternTrackH(vec2 p,float B,float sc){
  if(uSternTrackN<2.||any(lessThan(p,uSternTrackBox.xy))||any(greaterThan(p,uSternTrackBox.zw)))return vec3(0.);
  float closest=1e5,along=0.,span=0.,strength=0.,overrun=0.,bank=0.;
  vec2 pathAxis=vec2(0.),spanGrad=vec2(0.),alongGrad=vec2(0.),ampGrad=vec2(0.),bankGrad=vec2(0.);
  for(int i=1;i<STERN_TRACK_N;i++){
    if(float(i)>=uSternTrackN)break;
    vec4 a=uSternTrack[i-1],b=uSternTrack[i];vec2 e=b.xy-a.xy,d=p-a.xy;
    float rr=dot(e,e),raw=dot(d,e)/rr,t=clamp(raw,0.,1.);vec2 rel=d-t*e;
    float sq=dot(rel,rel);
    if(sq<closest){
      closest=sq;along=mix(a.z,b.z,t)/sc;strength=mix(a.w,b.w,t);
      float invLen=inversesqrt(rr);pathAxis=e*invLen;
      spanGrad=vec2(-pathAxis.y,pathAxis.x)/B;span=dot(d,spanGrad);
      vec2 segmentGrad=step(0.,raw)*step(raw,1.)*pathAxis*invLen;
      alongGrad=segmentGrad*(b.z-a.z)/sc;
      ampGrad=segmentGrad*(b.w-a.w);
      float bankA=uSternTrackBank[i-1],bankB=uSternTrackBank[i];
      bank=mix(bankA,bankB,t);
      bankGrad=segmentGrad*(bankB-bankA);
      overrun=(raw-t)*sqrt(rr);
    }
  }
  if(along<2.65||along>28.1||abs(span)>1.45||strength<=0.)return vec3(0.);
  vec2 q=vec2(along-.83*span*span+1.1*bank*span,span);
  vec3 shape=wakeMound(q,vec2(6.15,.035),vec2(3.25,.76));
  shape+=.17*wakeMound(q,vec2(5.,-.38),vec2(2.15,.34));
  shape+=.17*wakeMound(q,vec2(5.65,.39),vec2(2.10,.33));
  shape+=.66*wakeMound(q,vec2(13.35,-.12),vec2(4.,1.));
  shape+=.38*wakeMound(q,vec2(21.5,.14),vec2(4.35,1.22));
  shape-=.205*wakeMound(q,vec2(9.72,-.04),vec2(2.22,.77));
  shape-=.107*wakeMound(q,vec2(17.62,.085),vec2(2.65,.89));
  float cap=max(0.,1.-SQ(overrun/(2.8*sc))),fade=cap*cap;
  float weight=1.+bank*span;
  vec2 shapeGrad=shape.y*(alongGrad+(-1.66*span+1.1*bank)*spanGrad+1.1*span*bankGrad)+shape.z*spanGrad;
  shapeGrad=weight*shapeGrad+shape.x*(bank*spanGrad+span*bankGrad);
  shape.x*=weight;
  vec2 tailGrad=-4.*cap*overrun/SQ(2.8*sc)*pathAxis;
  return vec3(strength*fade*shape.x,fade*(strength*shapeGrad+ampGrad*shape.x)+strength*shape.x*tailGrad);
}
float hullH(vec2 p){
  vec2 d=p-uShip.xy;float L=uHull.x,B=uHull.y;
  if(dot(d,d)>L*L*36.)return 0.;
  float lx=dot(d,uShip.zw),ly=dot(d,vec2(-uShip.w,uShip.z)),U=uHull.z,V=uHull.w,sc=clamp(L/25.,.35,1.6),fw=U<0.?-1.:1.;
  float bow=uPreviewHull.w>.5?uPreviewHull.y:L;
  float back=fw>0.?bow-lx:L+lx;
  float h=min(.5,.03*U*U)*sc*exp(-SQ((back+1.)/(4.5*sc))-SQ(ly/(B*1.6)));
  float sv=V<0.?-1.:1.;
  h+=min(.3,.45*V*V)*sc*exp(-SQ((ly-sv*(B+1.2*sc))/(2.2*sc)))*(1.-smoothstep(L*.6,L*1.1,abs(lx)));
  h+=sternQuarterH(vec2(lx,ly),L,B,U,sc);
  if(U<0.)h-=min(.22,.012*U*U)*sc*exp(-SQ((lx-bow-3.*sc)/(6.5*sc))-SQ(ly/(B*.95)));
  return h;
}
float sternCrestDrop(float excess,float sc){
  float crest=max(0.,excess-.065*sc),limit=1.55*sc,knee=.30*sc;
  float blend=max(0.,1.-abs(crest-limit)/knee);
  return (min(crest,limit)-.25*knee*blend*blend)*smoothstep(0.,.16*sc,crest);
}
/* With forward way, the rounded quarters squeeze a passing swell down towards
   the boot stripe and give it room to rise again a short distance behind the boat. */
float sternCap(vec2 p,float y){
  if(uHullPl.w<.5||uStern.x<=0.)return y;
  vec2 d=p-uShip.xy;float L=uHull.x,B=uHull.y,lx=dot(d,uShip.zw),ly=dot(d,vec2(-uShip.w,uShip.z)),sc=clamp(L/25.,.35,1.6);
  float excess=y-(uHullPl.x+uHullPl.y*lx+uHullPl.z*ly);
  if(excess<=.065*sc||lx>-.34*L||lx<-L-2.65*sc||abs(ly)>B+2.65*sc)return y;
  float rim=sternOutline(vec2(lx,ly),L,B).x;
  float contact=(1.-smoothstep(-.68*L,-.34*L,lx))*(1.-smoothstep(0.,2.65*sc,rim));
  return y-uStern.x*sternCrestDrop(excess,sc)*contact;
}
/* The smooth surface immediately astern releases into the tracked swells. */
vec4 sternSurface(vec2 p,float y){
  vec2 d=p-uShip.xy;float L=uHull.x,B=uHull.y,sc=clamp(L/25.,.35,1.6);
  float distance=(-L-dot(d,uShip.zw))/sc,lateral=dot(d,vec2(-uShip.w,uShip.z)),span=abs(lateral)/B;
  float calm=uStern.x*smoothstep(.015,.5,distance)*(1.-smoothstep(2.15,4.6,distance+.9*span*span))*(1.-smoothstep(.51,.99,span));
  float dip=.09*sc*smoothstep(1.7,2.7,distance)*(1.-smoothstep(2.7,4.4,distance))*(1.-smoothstep(.18,.65,span));
  float reference=uHullPl.x-L*uHullPl.y+.30*uHullPl.z*lateral-dip;
  float level=clamp(reference-y,-.80*sc,.80*sc)*calm*.93;
  vec3 wakes=sternTrackH(p,B,sc)*(1.-calm);
  return vec4(level+wakes.x,calm,wakes.yz);
}`;
export const SKY_VERT=`varying vec3 vD;void main(){vD=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`;
export const SKY_FRAG=SKY_GLSL+`varying vec3 vD;void main(){gl_FragColor=vec4(sky(normalize(vD),1.),1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  }`;
/* the reef, shared by the sea's vertex and fragment passes */
export const REEF_GLSL=`
uniform vec2 uReefCh[7];uniform vec4 uReefP[8],uReefZ;
/* the land's height under a point (the same ridges as LAND in game.js, without the gullies), for the wash on the shore */
float landSm(float a,float b,float x){float t=clamp((x-a)/(b-a),0.,1.);return t*t*(3.-2.*t);}
float landRing(float a,float r,float r0,float D,float hM,float ph,float lo,float hi){
  float h=max(0.,.55+.5*sin(a*3.+1.+ph)+.3*sin(a*7.+2.+ph*2.)+.12*sin(a*13.+ph)+.035*sin(a*31.+.7))*hM*landSm(lo,hi,.5-.5*cos(a-uReefZ.x));
  float H=h+5.*landSm(0.,8.,h),Hd=H-10.*(1.-landSm(0.,8.,h)),t=(r-(r0+90.*sin(a*5.+ph)))/D;
  if(t<0.||t>2.)return -99.;return -15.+(Hd+10.)*(t<=1.?1.-pow(1.-t,1.8):1.-pow(t-1.,1.8));}
float landY(vec2 p){float rr=dot(p,p);if(rr<SQ(1100.)||rr>SQ(2700.))return -99.;
  float r=sqrt(rr),a=atan(p.y,p.x);
  return max(landRing(a,r,1150.,170.,150.,0.,.0015,.012),landRing(a,r,1500.,260.,220.,1.9,.012,.05));}

  // Compare squared distances along the whole fairway before converting the nearest one to metres.
  float reefPassDistance(vec2 p){
    float nearest2=1e10;
    for(int i=0;i<6;i++){
      vec2 A=uReefCh[i],e=uReefCh[i+1]-A;
      float t=clamp(dot(p-A,e)/dot(e,e),0.,1.);
      vec2 offset=p-A-e*t;
      nearest2=min(nearest2,dot(offset,offset));
    }
    return sqrt(nearest2);
  }
  float reefPassWidth(float y){return uReefZ.z+34.*exp(-SQ((y-1330.)/85.));}
  /* how far onto the reef a point is, in metres (the same sum as reefD() in game.js): positive on the reef */
  float reefD(vec2 p){float r=length(p),a=atan(p.y,p.x),da=mod(a-uReefZ.x+3.14159265,6.28318531)-3.14159265;
    float w=6.*sin(p.x*.05+p.y*.031)+4.*sin(p.x*.13-p.y*.09),rin=uReefZ.y+40.*sin(a*23.)+25.*sin(a*57.+1.);
    float pass=reefPassDistance(p)-reefPassWidth(p.y)-w;
    float d=min(min(r-rin,pass),min((.72-abs(da))*r,1440.-r));
    for(int i=0;i<8;i++){vec4 q=uReefP[i];if(q.z>0.)d=max(d,q.z-length(p-q.xy)+w*.5);}
    return d;}
  /* swell breaking on the reef's seaward face. Only either side of the pass: in the channel the swell runs on unbroken.
     As each crest nears the drop-off it stands up and steepens, pitches over at the edge, then runs in across the reef top
     as a bore of white water that slows and dies. x: extra height, y: white water, z: the pitching lip */
  vec3 reefBreak(vec2 p){
    if(uReefZ.w<=0.)return vec3(0.);
    float k=uW[6].z,A0=uW[6].w*uOceanInnerScale;if(A0<=0.)return vec3(0.);
    float rr=dot(p,p);if(rr<SQ(1320.)||rr>SQ(1520.))return vec3(0.);
    float w=6.*sin(p.x*.05+p.y*.031)+4.*sin(p.x*.13-p.y*.09);
    float pass=reefPassDistance(p)-reefPassWidth(p.y)-w;
    if(pass<15.)return vec3(0.);
    float a=atan(p.y,p.x),da=mod(a-uReefZ.x+3.14159265,6.28318531)-3.14159265,r=sqrt(rr);
    float arc=smoothstep(0.,60.,(.72-abs(da))*r);
    if(arc<=0.)return vec3(0.);
    float m=smoothstep(70.,190.,pass)*arc; /* near the mouth the bottom shelves gradually, so the swell only steepens there */
    float e=1440.-r+6.*sin(a*41.)+4.*sin(a*97.+1.)+3.*sin(a*173.+2.), /* (reefSurf() in game.js throws the spray off this same line) */ /* metres in from the drop-off (a slightly ragged line, so it peels) */
      ph=k*oceanWrap(p,uW[6].xy).x-uPh[6],f=(mod(ph-1.5708+3.14159265,6.28318531)-3.14159265)/k, /* metres ahead of the crest */
      c=e-f; /* where the crest itself is, measured in from the drop-off */
    float stand=smoothstep(-70.,-6.,c)*(1.-smoothstep(-6.,8.,c)); /* stands up over the last stretch of deep water, collapses at the edge */
    float prof=f>0.?exp(-SQ(f/5.)):exp(-SQ(f/18.)); /* steep face ahead, long back */
    float steep=smoothstep(15.,70.,pass)*arc; /* nearer the mouth it only stands up a little */
    float lift=A0*stand*prof*(.25*steep+.45*m);
    float bore=smoothstep(-6.,3.,c)*exp(-max(c,0.)/60.)*smoothstep(-6.,0.,e)*(f>0.?exp(-SQ(f/3.)):exp(f/30.)); /* the broken crest running in, white water behind it */
    float lip=smoothstep(-22.,-4.,c)*(1.-smoothstep(-2.,6.,c))*exp(-SQ((f-1.)/2.2));
    return vec3(lift,bore*m,lip*m);}
`;
// The crest atlas and white ribbons share the undisplaced water coordinates.
const WAKE_RIDGE_GLSL=`
uniform sampler2D tWakeRidge;
uniform vec4 uWakeRidgeArea,uWakeRidgeBounds;
bool wakeRidgeContains(vec2 p){
  return uWakeRidgeArea.w>.5&&all(greaterThanEqual(p,uWakeRidgeBounds.xy))&&all(lessThanEqual(p,uWakeRidgeBounds.zw));
}
float wakeRidgeHeight(vec2 p){
  if(!wakeRidgeContains(p))return 0.;
  vec2 uv=(p-uWakeRidgeArea.xy)*uWakeRidgeArea.z+.5;
  vec2 edge=min(uv,1.-uv);
  float fade=smoothstep(0.,.025,min(edge.x,edge.y));
  if(fade<=0.)return 0.;
  vec2 height=texture2D(tWakeRidge,uv).rg;
  return clamp(height.r-height.g,-.24,.78)*fade;
}`;
// Each strip stores its left and right edges at its starting Z and their slopes.
const LAND_STRIP_GLSL=`
const int LAND_STRIP_COUNT=24;
uniform vec4 uLand[LAND_STRIP_COUNT];
uniform vec2 uLandSlope[LAND_STRIP_COUNT];
uniform float uLandN;
float landEndDistance(float z,vec4 strip){
  return max(strip.y-z,z-strip.w);
}
float landSideDistance(vec2 p,vec4 strip,vec2 slope){
  vec2 edges=strip.xz+(p.y-strip.y)*slope;
  return max(edges.x-p.x,p.x-edges.y);
}
`;
export const SEA_VERT=`uniform float uT;uniform vec2 uCtr;`+WATER_GLSL+HULL_GLSL+REEF_GLSL+WAKE_RIDGE_GLSL+LAND_STRIP_GLSL+`varying vec3 vP;varying vec2 vQ;varying vec4 vSternShape;varying float vWakeRidge;
  void main(){
    vec2 p=uCtr+position.xy;
    vec3 o,tx,tz;waterSurface(p,o,tx,tz);o.y+=hullH(o.xz)+reefBreak(p).x;o.y=sternCap(o.xz,o.y);
    vSternShape=sternSurface(o.xz,o.y);
    vWakeRidge=wakeRidgeHeight(p)*(1.-vSternShape.y);
    o.y+=vSternShape.x+vWakeRidge;
    // Suppress wave crests only on the dry side of the surveyed quay edge.
    if(o.y>1.1)for(int i=0;i<LAND_STRIP_COUNT;i++){
      if(float(i)>=uLandN)break;
      vec4 strip=uLand[i];
      if(landEndDistance(o.z,strip)>0.)continue;
      if(landSideDistance(o.xz,strip,uLandSlope[i])<0.){
        o.y=1.1;
        break;
      }
    }
    vP=o;vQ=p;gl_Position=projectionMatrix*viewMatrix*vec4(o,1.);
  }`;
// All foam uses the same linear colour and lighting, including the crests raised beside the hull.
const FOAM_COLOR_GLSL=`vec3 foamC(vec3 n){return vec3(.78,.85,.87)*(1.-.66*uNight)*(.78+.22*max(dot(n,uSun),0.));}`;
// Use the view ray's world elevation so choppy wave normals do not turn
// reflection suppression on and off as the camera swoops over the yacht.
const WATER_REFLECTION_GLSL=`
float lookIntoWater(vec3 viewDirection){return smoothstep(.46,.87,viewDirection.y);}
float waterSkyReflection(float fresnel,float downwardView){return fresnel*mix(1.,.20,downwardView);}
`;
export const SEA_FRAG=SKY_GLSL+WATER_GLSL+HULL_GLSL+REEF_GLSL+FOAM_COLOR_GLSL+WAKE_RIDGE_GLSL+WATER_REFLECTION_GLSL+LAND_STRIP_GLSL+`uniform vec2 uWind;uniform float uDet,uFogK,uLow,uSlop,uUW,uRippleCount,uWakeStride,uFoamDetail;uniform vec4 uWake[32];uniform vec3 uWakeB,uIsle,uReefC;uniform float uCloud;uniform sampler2D tFoam;uniform vec3 uFoamC;uniform sampler2D tRefl;uniform mat4 uReflMat;uniform float uRefl;varying vec3 vP;varying vec2 vQ;
  uniform sampler2D tBathymetry;
  uniform vec4 uBathymetryArea;
  float deepChannel(vec2 p){
    vec2 uv=(p-uBathymetryArea.xy)*uBathymetryArea.zw;
    if(any(lessThan(uv,vec2(0.)))||any(greaterThan(uv,vec2(1.))))return 0.;
    return texture2D(tBathymetry,uv).r;
  }
  varying vec4 vSternShape;
  uniform float uPreviewHullWidths[64];
  // Waterline offsets sampled from the imported shell at game scale.
  float previewHalfBeam(float x){
    float i=clamp((x-uPreviewHull.x)*uPreviewHull.z,0.,63.);
    int left=min(62,int(i));
    return mix(uPreviewHullWidths[left],uPreviewHullWidths[left+1],i-float(left));
  }
  // Project onto the measured stern segments. Extending the first steep
  // tangent makes water well outside either quarter catch the hull lighting.
  vec3 previewSternRim(vec2 p,float spacing,float halfBeam){
    vec2 q=vec2(p.x,abs(p.y));
    vec2 a=vec2(uPreviewHull.x,uPreviewHullWidths[0]);
    vec2 offset=q-vec2(a.x,min(q.y,a.y)),tangent=vec2(0.,1.);
    float nearest=dot(offset,offset);
    for(int i=1;i<=6;i++){
      vec2 b=vec2(uPreviewHull.x+float(i)*spacing,uPreviewHullWidths[i]),ab=b-a;
      vec2 delta=q-a;
      vec2 fromEdge=delta-ab*clamp(dot(delta,ab)/dot(ab,ab),0.,1.);
      float distanceSq=dot(fromEdge,fromEdge);
      if(distanceSq<nearest){nearest=distanceSq;offset=fromEdge;tangent=ab;}
      a=b;
    }
    float signDistance=q.x>=uPreviewHull.x&&q.y<halfBeam?-1.:1.;
    vec2 outward=nearest>1e-6?offset*(signDistance*inversesqrt(nearest)):normalize(vec2(-tangent.y,tangent.x));
    return vec3(signDistance*sqrt(nearest),outward.yx);
  }
  vec3 previewHullRim(vec2 p){
    float halfBeam=previewHalfBeam(p.x);
    float sternStation=(p.x-uPreviewHull.x)*uPreviewHull.z;
    if(sternStation<=2.)return previewSternRim(p,1./uPreviewHull.z,halfBeam);
    float slope=previewHalfBeam(p.x+.5)-previewHalfBeam(p.x-.5);
    vec2 side=normalize(vec2(1.,-slope));
    float sideDist=(abs(p.y)-halfBeam)*side.x;
    float endDist=max(uPreviewHull.x-p.x,p.x-uPreviewHull.y);
    vec2 over=max(vec2(sideDist,endDist),0.);
    float nearEnd=smoothstep(-.4,.9,endDist);
    vec2 normal=normalize(mix(side,vec2(0.,p.x>0.?1.:-1.),nearEnd));
    vec3 rim=vec3(length(over)+min(max(sideDist,endDist),0.),normal);
    if(sternStation<4.){
      vec3 stern=previewSternRim(p,1./uPreviewHull.z,halfBeam);
      rim=mix(stern,rim,smoothstep(2.,4.,sternStation));
      rim.yz=normalize(rim.yz);
    }
    return rim;
  }
  varying float vWakeRidge;
  uniform float uWakeRidgeTexel;
  vec2 rot(vec2 v,float a){float c=cos(a),s=sin(a);return vec2(c*v.x-s*v.y,s*v.x+c*v.y);}
  uniform sampler2D tThrustWash;
  uniform vec4 uThrustWashArea,uThrustWashBounds;
  const int UNDERWATER_LIGHTS=12;
  uniform vec4 uUnderwaterLight[UNDERWATER_LIGHTS];
  uniform vec3 uUnderwaterFacing[UNDERWATER_LIGHTS];
  // Approximate waterborne scattering along the refracted view ray at lamp
  // depth. Wide beams expand from each fitting and lose light in transit.
  vec3 underwaterGlow(vec3 at,vec3 ray,float sc,float detail){
    float rayStep=1./max(.38,-ray.y);
    vec2 light=vec2(0.);
    for(int i=0;i<UNDERWATER_LIGHTS;i++){
      vec4 lamp=uUnderwaterLight[i];
      vec2 distanceXZ=at.xz-lamp.xz;
      if(lamp.w<=0.||dot(distanceXZ,distanceXZ)>SQ(13.*sc))continue;
      float path=clamp(at.y-lamp.y+.12*sc,.12*sc,2.55*sc)*rayStep;
      vec3 offset=at+ray*path-lamp.xyz;
      float beam=dot(offset,uUnderwaterFacing[i]);
      if(beam<=-.22*sc||beam>=9.*sc)continue;
      float d2=dot(offset,offset);
      float width=.56*sc+.68*max(beam,0.);
      float cross2=max(0.,d2-beam*beam);
      float lobe=max(0.,1.-cross2/SQ(width));
      // A little light scatters beyond the main beam in turbid water.
      float scatter=max(0.,1.-cross2/SQ(1.85*width));
      float travel=sqrt(d2+1e-4)+path;
      float power=mix(lobe*lobe,scatter*scatter,.12)*smoothstep(-.22*sc,.85*sc,beam)*
        (1.-smoothstep(6.5*sc,9.*sc,beam))*lamp.w/(1.+d2/SQ(2.55*sc));
      light+=power*vec2(1.,travel);
    }
    if(light.x<.001)return vec3(0.);
    float shore=1.;
    for(int i=0;i<LAND_STRIP_COUNT;i++){
      if(float(i)>=uLandN)break;
      vec4 strip=uLand[i];
      float ends=landEndDistance(at.z,strip);
      if(ends>=.06)continue;
      float sides=landSideDistance(at.xz,strip,uLandSlope[i]);
      shore*=smoothstep(-.46,.06,max(sides,ends));
      if(shore==0.)return vec3(0.);
    }
    float opticalPath=light.y/light.x;
    float ripple=mix(1.,.81+.38*noise(vQ*1.15-.68*ray.xz),detail);
    return vec3(.087,.76,.79)*exp(-vec3(.30,.145,.088)*opticalPath)*
      (light.x/(1.+.28*light.x))*ripple*shore;
  }
  void main(){
    vec2 p=vP.xz;float dist=length(cameraPosition-vP);
    vec3 surface,tx,tz;waterSurface(vQ,surface,tx,tz);vec3 baseNormal=cross(tz,tx);
    vec2 g=-baseNormal.xz/max(baseNormal.y,.0001);float hh=surface.y;
    float kingFoam=0.;if(uKing.w>0.){float X=dot(vQ,uKing.xy)-uKing.z,W=X>0.?11.:24.,e=exp(-X*X/(W*W));
      kingFoam=smoothstep(.55,.95,e)*smoothstep(-2.,6.,X)*(.4+.6*noise(p*.35+uT*.5))*smoothstep(1.5,3.,uKing.w);}
    float sh=waterShelter(vQ).x;
    float h0=hullH(p);g+=vec2(hullH(p+vec2(.5,0.))-h0,hullH(p+vec2(0.,.5))-h0)*2.;hh+=h0;
    vec3 brk=reefBreak(vQ);if(brk.x>0.){
      vec2 dg=vec2(reefBreak(vQ+vec2(.4,0.)).x-brk.x,reefBreak(vQ+vec2(0.,.4)).x-brk.x)*2.5;
      /* Convert the breaker's slope from wave coordinates to world coordinates. */
      g+=vec2(tz.z*dg.x-tx.z*dg.y,tx.x*dg.y-tz.x*dg.x)/max(baseNormal.y,.0001);hh+=brk.x;}
    float deflected=sternCap(p,hh)-hh;
    if(deflected<0.){float e=.35;vec2 stepY=hh+g*e;
      g+=(vec2(sternCap(p+vec2(e,0.),stepY.x),sternCap(p+vec2(0.,e),stepY.y))-stepY-deflected)/e;
      hh+=deflected;}
    vec2 alongDX=dFdx(p),alongDY=dFdy(p),wakeSlope=vec2(dFdx(vSternShape.x),dFdy(vSternShape.x));
    vec2 ridgeSlope=vec2(dFdx(vWakeRidge),dFdy(vWakeRidge));
    float wakeDet=alongDX.x*alongDY.y-alongDX.y*alongDY.x,hollow=vSternShape.y;
    if(abs(wakeDet)>1e-6){
      vec2 meshSlope=vec2(wakeSlope.x*alongDY.y-wakeSlope.y*alongDX.y,alongDX.x*wakeSlope.y-alongDY.x*wakeSlope.x)/wakeDet;
      g+=mix(meshSlope,vSternShape.zw,.86*(1.-smoothstep(.01,.23,hollow)));
      vec2 ridgeMesh=vec2(ridgeSlope.x*alongDY.y-ridgeSlope.y*alongDX.y,alongDX.x*ridgeSlope.y-alongDY.x*ridgeSlope.x)/wakeDet;
      if(wakeRidgeContains(vQ)&&abs(vWakeRidge)+length(ridgeSlope)>.001){
        // Light the curved profile between sea vertices with the atlas slope.
        float e=max(.1,uWakeRidgeTexel);
        vec2 dx=vec2(e,0.),dz=vec2(0.,e);
        vec2 dg=vec2(wakeRidgeHeight(vQ+dx)-wakeRidgeHeight(vQ-dx),
          wakeRidgeHeight(vQ+dz)-wakeRidgeHeight(vQ-dz))/(2.*e);
        vec2 ridgeWorld=vec2(tz.z*dg.x-tx.z*dg.y,tx.x*dg.y-tz.x*dg.x)/max(baseNormal.y,.0001);
        ridgeMesh=mix(ridgeMesh,clamp(ridgeWorld,vec2(-.60),vec2(.60))*(1.-hollow),.7*(1.-smoothstep(.01,.23,hollow)));
      }
      g+=ridgeMesh;
    }
    hh+=vSternShape.x+vWakeRidge;
    vec2 sd=p-uShip.xy;float slx=dot(sd,uShip.zw),sly=dot(sd,vec2(-uShip.w,uShip.z));
    // swell running into the hull bounces back off it as a short train of ripples, strongest on the weather side
    // distance to the hull's actual waterline outline: fine bow, parallel sides, and a transom with rounded corners
    // like the drawn hull, so the rim of light and ripples wraps the stern instead of drawing a square
    float fx0=clamp(slx/uHull.x,-1.,1.),hw0=uHull.y*(fx0>.1?1.-pow((fx0-.1)/.9,2.15):.93+.07*clamp(fx0+.9,0.,1.)); /* fitted to the drawn hull: fine bow, slight taper aft */
    float rc=uHull.y*.34,dSide=abs(sly)-hw0,dEnd=max(-uHull.x-slx,slx-uHull.x);
    vec2 qa=vec2(dSide,dEnd)+rc,qp=max(qa,0.);float ql=length(qp),hd0=ql+min(max(qa.x,qa.y),0.)-rc;
    vec2 nl=ql>1e-4?qp/ql:(dEnd>dSide?vec2(0.,1.):vec2(1.,0.));
    if(slx<-uHull.x*.7&&slx>-uHull.x-15.&&abs(sly)<uHull.y+15.){vec3 stern=sternOutline(vec2(slx,sly),uHull.x,uHull.y);hd0=stern.x;nl=stern.yz;}
    bool tracedHull=uPreviewHull.w>.5&&slx>uPreviewHull.x-15.&&slx<uPreviewHull.y+15.&&abs(sly)<uHull.y+15.;
    if(tracedHull){
      vec3 rim=previewHullRim(vec2(slx,sly));
      hd0=rim.x;nl=rim.yz;
    }
    float acrossTransom=1.-smoothstep(-uHull.x,-uHull.x*.88,slx);
    float shadowRange=mix(2.2,1.05,acrossTransom);
    float shade=mix(.4,.28,acrossTransom)*exp(-max(hd0,0.)/shadowRange);
    vec2 fwd=uShip.zw,sideN=normalize(fwd*(tracedHull?1.:slx<0.?-1.:1.)*nl.y+vec2(-uShip.w,uShip.z)*(sly<0.?-1.:1.)*nl.x+1e-5);
    float incid=max(0.,-dot(sideN,uW[0].xy))+.15,nearH=exp(-max(hd0,0.)/1.3)*step(-.2,hd0);
    float swPh=uW[0].z*dot(uW[0].xy,p)-uPh[0];
    g+=sideN*(uW[0].w*.55+uSlop*.3)*nearH*incid*.45*sin(3.6*max(hd0,0.)-uT*3.4+swPh);
    // short wind ripples: lighting only, faded with distance
    vec3 V=normalize(cameraPosition-vP);
    float foot=max(.001,max(length(alongDX),length(alongDY))),lam=foot<1.7?3.2:0.,amp=uDet*.05*(1.-.75*hollow);
    if(lam>2.*foot){float stir=exp(-max(length(p-uShip.xy)-uHull.x,0.)/22.);vec2 pos=p+(4.+7.*stir)*vec2(noise(p*.06+uT*.04),noise(p*.06+5.3-uT*.04))+stir*3.*vec2(noise(p*.31-uT*.2),noise(p*.29+4.2+uT*.18));float am=.45+1.1*noise(p*.11-uT*.05);
    for(int i=0;i<9;i++){if(lam<=2.*foot||float(i)>=uRippleCount)break;float fi=float(i);vec2 d=rot(uWind,sin(fi*2.4+.6)*(.5+.06*fi));
      float k=6.2832/lam,x=k*dot(d,pos)-k*1.25*sqrt(lam)*uT+fi*1.7,w=exp(sin(x)-1.),dx=w*cos(x);
      g+=amp*am*(.45+.55*sh)*k*dx*d*smoothstep(2.,6.,lam/foot);pos-=d*dx*lam*.08;lam*=.7;amp*=.74;}}
    // rings spreading from where the hull has been: they overlap into a wake
    float wf=smoothstep(2.,6.,2.6/foot)*(1.-.65*hollow);
    if(wf>0.&&length(p-uShip.xy)<460.&&length(p-uWakeB.xy)<uWakeB.z)for(int i=0;i<32;i++){if(uWakeStride>1.&&mod(float(i),uWakeStride)>.5)continue;vec4 w=uWake[i];if(w.w<=0.)continue;
      float age=uT-w.z;if(age>48.)continue;vec2 dv=p-w.xy;float r=length(dv)+.001,x=r-1.15*age;if(abs(x)>5.)continue;
      float a=w.w*.09*exp(-age*.075)/(1.+r*.06)*exp(-x*x*.2)*wf;
      g+=dv/r*a*(-.4*x*cos(2.42*x)-2.42*sin(2.42*x));}
    float sU=uHull.z,sL=uHull.x,sB=uHull.y,sSc=clamp(sL/25.,.35,1.6),aft=-sL-slx,run=smoothstep(1.,4.,sU);
    /* The same water-space foam field colours and roughens the moving surface. */
    vec2 fu=(vQ-uFoamC.xy)/uFoamC.z+.5;
    bool foamWindow=fu.x>0.&&fu.x<1.&&fu.y>0.&&fu.y<1.;
    vec3 field=foamWindow?texture2D(tFoam,fu).rgb:vec3(0.);
    // The blue channel marks foam from the stern and its quarters.
    float sternFoam=clamp(field.b/max(.006,field.r),0.,1.);
    float wdn=dot(field.rg,vec2(1.,.9));
    if(wdn>.01){
      float wk=min(wdn*2.4,1.)*(1.-.36*hollow),e=.3;
      vec2 lq=rot(vQ,.8)*.5+vec2(uT*.05,-uT*.04),lr=rot(vQ,2.2)*1.3-vec2(uT*.08,uT*.06);
      float l0=noise(lq),r0=noise(lr);
      g+=wk*mix(.6,.32,sternFoam)*(.7*vec2(noise(lq+vec2(e,0.))-l0,noise(lq+vec2(0.,e))-l0)+.42*vec2(noise(lr+vec2(e,0.))-r0,noise(lr+vec2(0.,e))-r0))/e;
    }
    vec3 n=normalize(vec3(-g.x,1.,-g.y));
    float nv=clamp(dot(n,V),0.,1.),fres=.02+.98*pow(1.-nv,5.);
    float downView=lookIntoWater(V),skyWeight=waterSkyReflection(fres,downView);
    vec3 R=reflect(-V,n);R.y=abs(R.y)+.02;R=normalize(R);
    vec3 deep=vec3(.005,.026,.04);
    float crestT=clamp(hh*.55+.45,0.,1.);
    vec3 Ls=uSun;float sunUp=(1.-uNight)*smoothstep(-.05,.3,Ls.y);
    /* looking down into the water shows a little more colour than at a glancing angle */
    vec3 body=deep+(vec3(.004,.022,.026)+vec3(.004,.013,.009)*downView*(1.-uNight))*nv*nv;
    vec3 sss=vec3(.018,.075,.095)*(.3+.7*crestT)*(.6+.4*max(dot(n,Ls),0.));
    /* sunlight passing through the thin tops of the waves: a turquoise glow on crests seen towards the sun */
    float back=pow(max(dot(V,-normalize(Ls+n*.75)),0.),2.5)*(.25+.75*crestT*crestT),face=pow(max(dot(n,normalize(V*vec3(1.,0.,1.)+vec3(0.,.4,0.))),0.),3.)*crestT;
    sss+=vec3(.03,.27,.24)*(back+.18*face)*sunUp*(.55+.45*smoothstep(.8,1.5,uDet));
    // Deep blue comes from the water body. Reflections and surface foam keep their own colour.
    float channel=deepChannel(vQ);
    vec3 waterBody=(body+sss)*mix(vec3(1.),vec3(.42,.55,.82),channel*(1.-.58*uNight));
    vec3 c=mix(waterBody,sky(R,(uLow>0.||dist>520.)?-1.:0.),skyWeight);
    float surfacedWash=0.;
    // The refracted ray sees a shallow bubble layer and a deeper, bluer layer.
    if(uThrustWashArea.w>0.&&foot<2.8&&all(greaterThanEqual(p,uThrustWashBounds.xy))&&all(lessThanEqual(p,uThrustWashBounds.zw))){
      vec3 ray=refract(-V,normalize(mix(normalize(baseNormal),n,.34)),.75);
      float path=1./max(.42,-ray.y);
      vec2 drift=ray.xz*path;
      vec2 shallowP=p+.53*drift,deepP=p+1.85*drift;
      vec2 nearUv=(shallowP-uThrustWashArea.xy)*uThrustWashArea.zw+.5;
      vec2 farUv=(deepP-uThrustWashArea.xy)*uThrustWashArea.zw+.5;
      vec2 surfaceUv=(p-uThrustWashArea.xy)*uThrustWashArea.zw+.5;
      vec4 nearField=texture2D(tThrustWash,nearUv);
      float nearWash=nearField.r;
      float farWash=texture2D(tThrustWash,farUv).g*exp(-.21*path);
      surfacedWash=texture2D(tThrustWash,surfaceUv).b;
      float density=nearWash+farWash;
      if(density>.001){
        float shallow=nearWash/density;
        float bowShare=clamp(nearField.a/density,0.,1.);
        float grain=.54;
        float detail=(1.-smoothstep(.18,.80,foot))*(1.-.46*uLow);
        if(detail>.02){
          vec2 q=mix(deepP,shallowP,shallow);
          vec2 flow=rot(q,.47)+vec2(.15*uT,-.22*uT);
          float fold=noise(flow*1.36);
          float knots=noise(vec2(flow.x*2.8,flow.y*4.1+2.0*fold));
          grain=mix(grain,smoothstep(.22,.83,.55*fold+.45*knots),detail);
        }
        vec3 bubbles=mix(vec3(.043,.23,.34),vec3(.105,.39,.46),shallow);
        bubbles+=vec3(.024,.047,.043)*bowShare;
        bubbles*=.62+.62*grain;
        bubbles+=vec3(.065,.16,.15)*smoothstep(.54,.93,grain)*shallow;
        float opacity=(.67+.21*grain)*(1.-exp(-density*3.2))*smoothstep(.001,.022,density)
          *(1.-.64*skyWeight)*(1.-smoothstep(1.4,2.8,foot));
        c=mix(c,bubbles*(.74+.26*max(dot(n,Ls),0.)),opacity);
      }
    }
    /* reflections of the yachts, quays and town (High graphics), rippled by the surface */
    if(uRefl>0.){
      vec4 rp=uReflMat*vec4(vP.x,0.,vP.z,1.);
      if(rp.w>0.){
        vec2 ruv=rp.xy/rp.w+n.xz*(.022+.03*min(uDet,1.4))/(1.+dist*.004);
        vec2 edge=min(ruv,1.-ruv);
        float coverage=smoothstep(0.,.035,min(edge.x,edge.y));
        // Fade into the sky reflection at the texture edge instead of smearing its last pixels.
        if(coverage>0.){
          vec4 rc=texture2D(tRefl,ruv);
          c=mix(c,rc.rgb*.92,coverage*rc.a*uRefl*clamp(fres*1.5+.07,0.,.85)*exp(-dist/420.)*mix(.82,.09,downView));
        }
      }
    }
    c*=1.-shade;
    if(uUW>0.&&abs(slx)<sL+14.*sSc&&abs(sly)<sB+14.*sSc){
      // Blend the rounded transom into the side outline. The light must
      // remain continuous where the shorter wave-distance test changes shape.
      float clearance=tracedHull?hd0:mix(sternOutline(vec2(slx,sly),sL,sB).x,max(dSide,dEnd),smoothstep(-.84*sL,-.62*sL,slx));
      float visible=smoothstep(-.24,.29,clearance)*(1.-smoothstep(9.*sSc,11.*sSc,clearance));
      if(visible>.001){
        vec3 ray=refract(-V,normalize(mix(normalize(baseNormal),n,.30)),.75);
        float detail=(1.-smoothstep(.18,.95,foot))*(1.-.45*uLow);
        c+=underwaterGlow(vec3(p.x,hh,p.y),ray,sSc,detail)*(uUW*visible*(1.-.74*skyWeight));
      }
    }
    {float band=(1.-smoothstep(0.,.45,hd0))*step(-.12,hd0);
     c=mix(c,vec3(.6,.7,.73),band*((.04+.07*noise(p*4.+vec2(uT*1.1,-uT*.8)))*(.4+.6*min(1.,length(uHull.zw)*.5))+(uW[0].w*.9+uSlop*.4)*incid*(.2+.8*max(0.,sin(swPh)))*(.5+.5*noise(p*3.-uT*.5))*.3));}
    if(uIsle.z>0.){float di=length(p-uIsle.xy)-uIsle.z;c=mix(c,c*.5+vec3(.03,.19,.19)*(1.-.7*uNight)*(.6+.4*max(dot(n,uSun),0.)),(1.-smoothstep(2.,34.,di))*.65);} /* turquoise shallows round the island */
    /* the reef: turquoise shallows shelving up to it, brown coral heads on it, and surf breaking along its edge with every
       passing swell, heavier on the ocean side */
    vec2 fromReef=p-uReefC.xy;
    if(uReefZ.w>0.&&dot(fromReef,fromReef)<SQ(uReefC.z)){float rd=reefD(p);
      if(rd>-45.){float m=noise(p*.07)*.6+noise(p*.29)*.4,lit=(1.-.7*uNight)*(.6+.4*max(dot(n,uSun),0.));
        vec3 sh=mix(vec3(.04,.25,.25),vec3(.11,.34,.29),m),cor=mix(vec3(.14,.12,.08),vec3(.22,.19,.12),noise(p*.6));
        sh=mix(sh,cor,smoothstep(.5,.72,m)*smoothstep(3.,16.,rd));
        // Refracted daylight traces a moving network on the shallow reef.
        float visible=sunUp*smoothstep(-18.,9.,rd)*smoothstep(.22,.73,nv)*(1.-smoothstep(.38,1.4,foot));
        if(visible>.004){
          float depth=mix(6.,1.8,smoothstep(-12.,18.,rd));
          vec2 q=(vQ-depth*(.9*baseNormal.xz+Ls.xz*.4/max(.24,Ls.y)))*.69;
          vec2 warp=vec2(noise(q*.43+vec2(uT*.19,2.5)),noise(rot(q,.7)*.53-vec2(5.4,uT*.21)));
          float light=1.-smoothstep(.022,.15,abs(noise(q+1.8*(warp-.5))-.51));
          float patches=smoothstep(.32,.75,noise(vQ*.17+baseNormal.xz*1.7));
          sh+=vec3(.095,.135,.105)*light*(.22+.78*patches)*visible;
        }
        c=mix(c,c*.3+sh*lit,smoothstep(-45.,5.,rd)*.85*(1.-.85*channel));
        float sw=.5+.5*sin(uW[0].z*dot(uW[0].xy,p)-uPh[0]),so=.5+.5*sin(uW[6].z*oceanWrap(p,uW[6].xy).x-uPh[6]),ex=smoothstep(1050.,1350.,length(p));
        vec2 fl=vec2(uT*.35,-uT*.27);float lace=smoothstep(.32,.78,noise(p*.33+fl)*.6+noise(p*1.4-fl*1.7)*.4); /* broken white water, not haze */
        float surf=exp(-abs(rd-1.5)/(3.+5.*ex))*(.25+.75*lace)*mix(.25+.75*sw,.15+.85*so*so,ex)*(1.-.75*ex*exp(-SQ(length(p-vec2(0.,1440.))/170.))); /* the mouth itself shelves gently: little white there */
        c=mix(c,foamC(n)*1.05,clamp(surf*1.25,0.,1.)*.88);}}
    /* the water the yacht works: everything here is read at the water's own point, so it rides the waves */
    if(dot(sd,sd)<SQ(sL*5.)){vec2 L2=vQ;
      /* The narrow contact foam wraps the plating; the shoulders are laid by the trail. */
      float span=abs(sly),side=smoothstep(sB*.48,sB*.76,span);
      float hug=exp(-max(hd0,0.)/(.57*sSc))*smoothstep(-.18,.06,hd0)*smoothstep(.24,.84,-slx/sL)*side;
      float grain=noise(rot(L2,.4)*2.6)*.66+noise(rot(L2,1.9)*5.1)*.34;
      c=mix(c,foamC(n),run*hug*(.22+.68*smoothstep(.31,.72,grain))*.39);
      c=mix(c,c*.92,hollow*.45);
    }
    float cloudShade=.15*uCloud*(1.-uNight);
    if(cloudShade>0.)c*=1.-cloudShade*smoothstep(.5,.78,noise(p*.0032+vec2(uT*.005,uT*.0032))); /* slow cloud shadows drifting across the sea */
    c=mix(c,c*vec3(.3,.36,.5),uNight);
    // Broaden the sharp glint as a pixel covers more water, with a lower peak to keep the fairway legible.
    if(sunUp>0.){
      float sp=clamp(dot(R,Ls),0.,1.);
      if(sp>.86){
        float spread=1.+.65*smoothstep(.25,1.55,foot);
        float glint=pow(sp,620./spread)*(1.35/spread)+pow(sp,74.)*.065;
        c+=vec3(1.,.95,.85)*glint*sunUp*mix(.74,.075,downView);
      }
    }
    // Individual parcels leave a small cap of bubbles at the surface before the older foam drifts away.
    if(surfacedWash>.007){
      vec2 q=rot(p,.52)+vec2(.15*uT,-.21*uT);
      float clumps=mix(.52,noise(q*1.92),1.-smoothstep(.29,1.08,foot));
      float detail=(1.-smoothstep(.067,.31,foot))*(1.-.55*uLow);
      float bubbles=smoothstep(.40,.78,clumps);
      if(detail>.02){
        float flecks=noise(q*5.9+2.4*clumps);
        float lace=1.-smoothstep(.06,.23,abs(flecks-.54));
        bubbles=mix(bubbles,bubbles*(.38+.62*lace),detail);
      }
      float cover=(1.-exp(-surfacedWash*2.45))*(.075+.49*bubbles)*(1.-smoothstep(1.2,2.8,foot));
      c=mix(c,foamC(n)*.93,cover);
    }
    // foam field: thick foam is solid, thinning foam opens into a lace of bubble rims, churned water shows dark blue
    if(foamWindow&&field.r+field.g>.004){vec2 fm=field.rg;
      // fade out irregularly towards the edge of the foam window so the wash never ends in a straight line
      {vec2 ed=min(fu,1.-fu);float en=.06+.08*noise(p*.07+uT*.02);fm*=smoothstep(0.,en,ed.x)*smoothstep(0.,en,ed.y);}
      if(fm.r+fm.g>.004){
        float dens=fm.r*2.4;
        /* Never the same twice: all the detail is made here in world space, warped and drifting slowly, and streaked
           along the yacht's track, so the wake has no tile to repeat. Dense foam breaks into white clumps and streaks
           over pale turquoise bubbly water; where it thins it opens into lace and loose bubbles. */
        vec2 L=vQ,wq=L+vec2(noise(L*.15),noise(L*.15+7.3))*2.8; /* foam detail at half the size it was, so it sits in scale with the yacht */ /* the water's own point: foam rides each passing wave and otherwise stays put */
        float clump=noise(rot(wq,.6)*.14)*.55+noise(rot(wq,1.9)*.45+3.1)*.45,grain=noise(rot(wq,2.7)*1.6)*.6+noise(rot(wq,.3)*4.3)*.4; /* finer: clumps a few metres across, in scale with the yacht */
        float fineWake=sternFoam*(1.-smoothstep(.48,1.45,foot));
        if(fineWake>.01){
          float smallClumps=.55*noise(rot(wq,.6)*.33)+.45*noise(rot(wq,1.9)*.76+3.1);
          float smallGrain=.63*noise(rot(wq,2.7)*2.42)+.37*noise(rot(wq,.3)*5.8);
          clump=mix(clump,smallClumps,fineWake);
          grain=mix(grain,smallGrain,fineWake*(1.-smoothstep(.12,.46,foot)));
        }
        /* density only shifts the threshold: dense foam is mostly white with holes, thin foam only peaks (the streaks along
           the track are already in the density, laid down where she ran) */
        float k=clamp(dens/1.8,0.,1.)*.7,nz=clamp((clump*.55+grain*.45-.5)*2.4+.5+(noise(L*3.4)-.5)*.3+(noise(L*9.2)-.5)*.16,0.,1.),cov=dens*(.5+nz),white=smoothstep(.64-.36*k,.74-.32*k,nz)*smoothstep(.04,.3,dens),rim=.3;
        /* thinning foam opens into marbled veins of different sizes (ridged noise), not a net of even cells */
        if(uFoamDetail>.5){float r1=1.-abs(2.*noise(wq*.84)-1.),r2=1.-abs(2.*noise(wq*2.3+4.2)-1.),r3=1.-abs(2.*noise(L*5.8+1.3)-1.);
          rim=clamp(pow(r1,7.)*.75+pow(r2,9.)*.55+pow(r3,12.)*.35,0.,1.)*(.45+.55*noise(L*.22+5.));}
        float lace=rim*smoothstep(.12,.55,cov)*(1.-white),fine=smoothstep(.64,.86,noise(rot(vQ,1.3)*8.6))*smoothstep(.2,.9,cov)*(1.-white)*.55;
        float crestFoam=mix(.70,.93,smoothstep(.025,.26,vSternShape.x));
        float foam=clamp(white+lace*.85+fine,0.,1.)*(1.-.35*hollow)*mix(1.,crestFoam,sternFoam);
        float churn=smoothstep(.05,.5,fm.g*2.2)*(.55+.45*noise(vQ*2.1)),lit=(1.-.68*uNight)*(.7+.3*max(dot(n,uSun),0.));
        c=mix(c,vec3(.1,.3,.31)*lit,smoothstep(.05,.9,dens)*.55*(1.-foam)); /* bubbly water glows pale turquoise under the foam */
        /* churned water: darker, deeper blue-green where the thrust has stirred it, never sand */
        vec3 chc=vec3(.07,.21,.23)*(1.-.7*uNight);
        c=mix(c,chc,clamp(churn*.5,0.,.7)*(1.-foam*.6));
        c=mix(c,foamC(n)*(.93+.07*noise(vQ*.5)),foam*.92);
      }}
    // One layer of wind-torn foam, strongest where the analytic wave surface compresses.
    float compression=(1.-baseNormal.y)/max(uChop,.0001);
    float whitecap=smoothstep(.17,.42,compression)*smoothstep(.88,1.56,uDet)*(1.-smoothstep(.52,2.1,foot));
    if(whitecap>.002){
      vec2 wd=uWind,wp=vec2(dot(p,wd),dot(p,vec2(-wd.y,wd.x)));
      float streak=noise(vec2(wp.x*.18,wp.y*.9)+vec2(-uT*.25,0.))*.6+noise(p*.9+uT*.1)*.4;
      float tear=smoothstep(.43,.76,streak+whitecap*.24);
      c=mix(c,foamC(n),min(.88,whitecap*tear));
    }
    if(kingFoam>0.)c=mix(c,foamC(n),kingFoam*.7); // the crest breaking along its face
    /* wash on the shore: where the open swell runs up the land the water over the shallow foot goes white with each surge */
    {float ox=waterOcean(vQ).x;if(ox>.02){float ly=landY(vQ);if(ly>-14.){float dep=max(-ly,0.),so2=.5+.5*sin(uW[6].z*oceanWrap(vQ,uW[6].xy).x-uPh[6]);
      vec2 fl2=vec2(uT*.3,-uT*.5);float lc=smoothstep(.3,.75,noise(vQ*.25+fl2)*.55+noise(vQ*1.1-fl2)*.45);
      float wash=((1.-smoothstep(0.,4.,dep))*.7+(1.-smoothstep(2.,13.,dep))*.55*so2)*(.35+.65*so2*so2)*(.4+.8*lc)*ox; /* white at the waterline, and each surge spreads it out over the shelving foot */c=mix(c,foamC(n)*1.05,clamp(wash,0.,1.)*.85);}}}
    /* breakers either side of the pass: the lip pitching over white, then the bore of broken water tumbling in over the reef */
    if(brk.y+brk.z>.002){vec2 fl=vec2(uT*.4,-uT*.9);float lace=smoothstep(.25,.7,noise(vQ*.21+fl)*.55+noise(vQ*.9-fl*1.3)*.45);
      float ww=clamp(brk.z*(.9+.7*lace)+brk.y*(.6+.8*lace),0.,1.);c=mix(c,foamC(n)*1.08,ww*.95);}
    c=mix(c,uFog,1.-exp(-dist*dist*uFogK*uFogK));
    gl_FragColor=vec4(c,1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

export const FLOW_SHEET_VERT=`varying vec3 vWorld,vNormal;varying vec2 vFlow;varying float vPresence;
  void main(){
    vec4 world=modelMatrix*vec4(position,1.);
    vWorld=world.xyz;
    vNormal=mat3(modelMatrix)*normal;
    vFlow=uv;
    vPresence=color.a;
    gl_Position=projectionMatrix*viewMatrix*world;
  }`;

export const FLOW_SHEET_FRAG=SKY_GLSL+FOAM_COLOR_GLSL+WATER_REFLECTION_GLSL+`uniform float uStrength,uFogK,uLow;
  varying vec3 vWorld,vNormal;varying vec2 vFlow;varying float vPresence;
  void main(){
    float r=vFlow.y;
    // Long eddies bend and break the foam along the crest as the water passes the hull.
    vec2 p=vec2(vFlow.x,r);
    float eddy=noise(p*vec2(.39,4.4));
    vec2 streak=vec2(.83*p.x+1.5*r,9.*r+1.8*(eddy-.5));
    float band=noise(streak),clumps=.57*eddy+.43*band;
    float edge=1.-smoothstep(.60,.81+.15*clumps,r);
    float alpha=uStrength*vPresence*edge*smoothstep(0.,.075,r);
    // Close to the boat, thin strands sit between thicker broken patches. Filter them as they shrink on screen.
    vec2 threads=streak*vec2(2.8,3.1)+vec2(8.6,7.1);
    float fine=(1.-smoothstep(.35,.95,max(fwidth(threads.x),fwidth(threads.y))))*(1.-.65*uLow);
    if(alpha<.006)discard;

    float crest=exp(-24.*(r-.44)*(r-.44));
    float patches=smoothstep(.37,.72,clumps+.16*crest);
    float foam=patches*(.39+.51*crest);
    if(fine>.01){
      float fiber=noise(threads),lace=1.-smoothstep(.025,.17,abs(fiber-.54));
      foam*=1.-.38*fine*(1.-smoothstep(.24,.58,fiber));
      foam=clamp(foam+fine*lace*(.16+.31*crest)*smoothstep(.28,.59,clumps),0.,1.);
    }
    alpha*=mix(1.,.28+.72*foam,smoothstep(.61,.93,r));

    vec3 view=cameraPosition-vWorld;
    vec3 V=normalize(view),n=normalize(vNormal);
    float viewDot=clamp(abs(dot(n,V)),0.,1.),fresnel=.02+.98*pow(1.-viewDot,5.);
    vec3 reflectSky=reflect(-V,n);reflectSky.y=abs(reflectSky.y)+.02;
    float sun=max(dot(n,uSun),0.);
    vec3 water=mix(vec3(.015,.057,.071),vec3(.095,.245,.255),(.2+.43*clumps+.18*crest)*(.65+.35*sun));
    water*=mix(vec3(1.),vec3(.25,.30,.43),uNight);
    water=mix(water,sky(normalize(reflectSky),-1.),waterSkyReflection(fresnel,lookIntoWater(V))*.82);
    vec3 c=mix(water,foamC(n)*(.86+.14*band),foam);
    float fog=1.-exp(-dot(view,view)*uFogK*uFogK);
    gl_FragColor=vec4(mix(c,uFog,fog),alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;
export const FOAM_FADE_VERT=`varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}`;
export const FOAM_FADE_FRAG=`uniform sampler2D tPrev;uniform vec2 uShift;uniform float uDecay,uTexel,uSpread;varying vec2 vUv;
  void main(){vec2 u=vUv+uShift;vec4 c=vec4(0.);float e=uTexel;
    if(u.x>e&&u.x<1.-e&&u.y>e&&u.y<1.-e)c=texture2D(tPrev,u)*(1.-4.*uSpread)+(texture2D(tPrev,u+vec2(e,0.))+texture2D(tPrev,u-vec2(e,0.))+texture2D(tPrev,u+vec2(0.,e))+texture2D(tPrev,u-vec2(0.,e)))*uSpread;
    gl_FragColor=c*uDecay;}`;
export const FOAM_STAMP_VERT=`attribute vec4 aP;attribute vec3 aC;uniform vec3 uC;varying vec2 vUv,vI;
  void main(){float c=cos(aP.w),s=sin(aP.w);vec2 q=vec2(c*position.x-s*position.y,s*position.x+c*position.y)*aP.z+aP.xy;
    vUv=vec2((uv.x*.96+.02+aC.z)/4.,uv.y);vI=aC.xy;gl_Position=vec4((q-uC.xy)/(uC.z*.5),0.,1.);}`;
export const FOAM_STAMP_FRAG=`uniform sampler2D map;varying vec2 vUv,vI;void main(){gl_FragColor=vec4(vI*texture2D(map,vUv).a,0.,1.);}`;
export const TRAIL_FOAM_VERT=`uniform vec3 uC;varying vec2 vUv;varying float vA,vWake,vAge,vTravel;void main(){vUv=uv;vA=color.a;vWake=color.r;vAge=color.g;vTravel=color.b;gl_Position=vec4((position.xz-uC.xy)/(uC.z*.5),0.,1.);}`;
/* The cluster pattern follows the odometer at release. Travel since release
   controls how the wake opens. The sea shader lays fine foam over these patches. */
export const TRAIL_FOAM_FRAG=`uniform sampler2D map;uniform float uW,uL;varying vec2 vUv;varying float vA,vWake,vAge,vTravel;
  float h(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
  float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1.,0.)),f.x),mix(h(i+vec2(0.,1.)),h(i+vec2(1.,1.)),f.x),f.y);}
  void main(){
    float a=vUv.x*uL,y=vUv.y,foam;
    if(vWake>.5){
      float flank=2.*y-1.,opening=smoothstep(.9,13.,vTravel);
      float eddy=n(vec2(a*.23+2.4*y,y*4.7));
      float lateral=flank+(.12+.46*opening)*(eddy-.5);
      float pockets=n(vec2(a*.43+2.2*lateral,lateral*(2.6+2.4*opening)+3.2));
      float threads=n(vec2(a*.95+1.2*pockets,lateral*(6.3+5.2*opening)+.9*pockets));
      float broken=.52*pockets+.29*eddy+.19*threads;
      float edge=1.-smoothstep(.42+.20*opening,.97,abs(lateral)+.31*(pockets-.5));
      edge*=1.-smoothstep(.82,1.,abs(flank));
      float clusters=smoothstep(.39+.08*opening,.72,broken);
      float lace=smoothstep(.53,.82,threads)*smoothstep(.32,.62,broken)*(1.-.63*clusters);
      // Keep the run directly behind the transom translucent. Small patches
      // start to open out and catch light where the first shoulder rises.
      float root=(1.-smoothstep(.35,2.8,vTravel))*exp(-5.4*lateral*lateral);
      float released=smoothstep(2.35,5.9,vTravel+.5*flank*flank);
      foam=edge*(.13*root+released*(clusters*(.50+.51*pockets)+lace*.23));
      foam*=1.-.28*vAge;
    }else{
      float s=n(vec2(a*.045,y*9.))*.6+n(vec2(a*.12,y*23.))*.4;
      foam=texture2D(map,vUv).a*(.3+1.4*s);
    }
    float density=foam*vA*uW;
    gl_FragColor=vec4(density,0.,density*vWake,1.);
  }`;

// Stamp a rounded crest on the Kelvin foam centre, plus a shallow inboard trough.
export const WAKE_RIDGE_VERT=`attribute vec4 aWakeRidge;
  uniform vec3 uC;
  varying vec3 vRidge;
  void main(){
    vec2 p=position.xz+aWakeRidge.xy;
    vRidge=vec3(2.*uv.y-1.,aWakeRidge.z,aWakeRidge.w);
    gl_Position=vec4((p-uC.xy)/(uC.z*.5),0.,1.);
  }`;
export const WAKE_RIDGE_FRAG=`varying vec3 vRidge;
  float wakeDome(float x){
    float lobe=max(0.,1.-x*x);
    return lobe*lobe;
  }
  void main(){
    if(vRidge.y<=0.)discard;
    float across=vRidge.x*vRidge.z;
    float crest=wakeDome(across/.76),trough=.26*wakeDome((across+.66)/.34);
    gl_FragColor=vec4(vRidge.y*vec2(crest,trough),0.,1.);
  }`;

export const THRUST_WASH_VERT=`attribute vec4 aParcel,aAxis,aSurface,aFlow;
  uniform vec4 uArea;
  varying vec2 vLocal,vBubble;
  varying vec3 vSurface;
  varying vec4 vFlow;
  void main(){
    vec2 along=aAxis.xy,across=vec2(-along.y,along.x);
    vec2 delta=aSurface.xy-aParcel.xy;
    vec2 air=vec2(dot(delta,along),dot(delta,across));
    vec2 lo=min(-aAxis.zw,air-aSurface.z),hi=max(aAxis.zw,air+aSurface.z);
    vec2 local=mix(lo,hi,position.xy*.5+.5);
    vec2 p=aParcel.xy+along*local.x+across*local.y;
    vLocal=local/aAxis.zw;
    vSurface=vec3((local-air)/max(.05,aSurface.z),aSurface.w);
    vFlow=aFlow;
    vBubble=aParcel.zw;
    gl_Position=vec4((p-uArea.xy)*(2.*uArea.zw),0.,1.);
  }`;

export const THRUST_WASH_FRAG=SKY_GLSL+`
  varying vec2 vLocal,vBubble;
  varying vec3 vSurface;
  varying vec4 vFlow;
  void main(){
    vec2 air=vSurface.xy;
    bool hasBubble=vBubble.y>0.&&dot(vLocal,vLocal)<1.;
    // The distorted surface edge cannot extend past .98+.24*.48 in local radius.
    bool hasSurface=vSurface.z>.002&&dot(air,air)<1.21;
    if(!hasBubble&&!hasSurface)discard;
    float phase=vFlow.x;
    float density=0.,nearWeight=0.;
    if(hasBubble){
      vec2 q=vLocal;
      float spin=vFlow.y,spread=vFlow.z;
      float warp=noise(q*2.65+vec2(1.7,phase*.51));
      q.y-=(.11+.19*spread)*sin(q.x*3.9-phase);
      q.x+=.16*spread*sin(q.y*5.1+phase*.68);
      float core=1.-smoothstep(.14,.89,length(vec2(q.x,1.65*q.y)));
      float rollOffset=.31+.13*sin(phase);
      vec2 upper=vec2((q.x-.13)*1.18,(q.y-rollOffset)*1.38);
      vec2 lower=vec2((q.x-.04)*1.18,(q.y+rollOffset)*1.38);
      float r=min(length(upper),length(lower)),rim=r+.19*(warp-.45);
      float lip=smoothstep(.14,.45,rim)*(1.-smoothstep(.53,.81,rim));
      float cap=(.36+.64*lip)*(1.-smoothstep(.47,.93,rim));
      float turn=atan(q.y,q.x+.0001);
      float coil=.5+.5*sin(2.1*turn-8.8*r-phase*(.78+.22*spin));
      float grain=noise(q*vec2(3.0,5.1)+vec2(-phase*.48,6.7));
      float eddies=smoothstep(.16,.82,.40*warp+.37*grain+.23*coil);
      float shape=mix(core,cap*.92+.20*core,smoothstep(.0,.53,spread));
      float edge=(1.-smoothstep(.70,1.,length(vLocal)))*shape;
      float depth=vBubble.x;
      nearWeight=1.-smoothstep(.34,1.86,depth);
      density=vBubble.y*edge*(.17+1.03*eddies)*exp(-.13*depth);
    }
    float surface=0.;
    if(hasSurface){
      float bubbles=noise(air*3.6+vec2(phase*.26,2.9));
      float edge=1.-smoothstep(.14,.98,length(air)+.24*(bubbles-.48));
      surface=vSurface.z*edge*(.15+.85*smoothstep(.29,.77,bubbles));
    }
    gl_FragColor=vec4(density*vec2(nearWeight,1.-nearWeight),surface,density*nearWeight*vFlow.w);
  }`;
