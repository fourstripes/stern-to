/* Stern-To shaders: the sky, the sea surface and the foam field passes. Plain GLSL strings, kept apart from the game code. */
import { WATER_GLSL } from './water.js?v=20261207-refinement';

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
  cloud+=vec3(1.,.93,.8)*pow(sd,5.)*(fine>.5?.55:.2)*(1.-smoothstep(.5,.85,cl));
  c=mix(c,cloud,m*.92);
  c+=vec3(1.,.95,.86)*(pow(sd,9.)*(fine>.5?.35:.1)+pow(sd,80.)*(fine>.5?1.8:.9))*(1.-m*.7);
  if(uNight>0.){ // moonlit night: dark blue sky, stars, a milky moon
    vec3 nc=c*vec3(.14,.17,.26);
    if(d.y>0.){vec2 sp=d.xz/(d.y+.25)*70.;float st=step(.9965,hash(floor(sp)))*smoothstep(.02,.35,d.y)*(1.-m*.9);nc+=vec3(.85,.9,1.)*st*(.6+.4*sin(uT*3.+hash(floor(sp))*40.));}
    float md=max(dot(d,uSun),0.);nc+=vec3(1.,.98,.92)*smoothstep(.99935,.99965,md)*1.3+vec3(.55,.6,.72)*pow(md,40.)*.3;
    c=mix(c,nc,uNight);}
  return c;
}`;
/* the water the hull pushes aside: a hump at the leading end, shoulder waves trailing aft, a pile-up when she moves sideways,
   boil at the props and thruster */
export const HULL_GLSL=`
#define SQ(x) ((x)*(x))
uniform vec4 uShip,uHull,uPropBurst,uPropBurstAge;uniform vec2 uPropJet,uThruster;uniform float uQuarter,uYaw;uniform vec2 uStern;uniform vec4 uHullPl;
vec2 propOutlet(float direction,float side,float L,float B,float sc){
  return vec2(-L+(direction>0.?-.5:4.)*sc,side*.681*B);
}
float propBoil(vec2 p,float L,float B,float sc){
  if(abs(p.x+L)>25.*sc||abs(p.y)>2.5*B)return 0.; // Beyond the visible screw plumes.
  float boil=0.;
  for(int i=0;i<2;i++){
    float jet=i==0?uPropJet.x:uPropJet.y;
    if(abs(jet)<.002)continue;
    vec2 q=p-propOutlet(jet,i==0?-1.:1.,L,B,sc);
    q.x+=sign(jet)*3.5*sc;
    boil+=abs(jet)*exp(-SQ(q.x/(5.5*sc))-SQ(q.y/(B*.55)));
  }
  return boil;
}
vec2 propBurstOffset(vec2 p,int i,float age,float L,float B,float sc){
  float direction=i==0||i==2?1.:-1.;
  vec2 q=p-propOutlet(direction,i<2?-1.:1.,L,B,sc);
  q.x+=direction*age*.6*sc;
  return q;
}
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
float sternWakeH(vec2 p,float L,float B,float U,float sc){
  if(p.x>-.38*L||p.x<-L-33.*sc||abs(p.y)>B*2.6)return 0.;
  float aft=-L-p.x,speed=max(U,0.),run=smoothstep(.7,2.5,speed),span=abs(p.y);
  float width=B*(.93+.07*clamp(p.x/L+.9,0.,1.));
  /* The trough starts astern of the contact line and refills over a few metres. */
  float h=-run*min(.085,.005*speed*speed)*sc*smoothstep(0.,1.7*sc,aft)*exp(-SQ((aft-2.8*sc)/(3.8*sc))-SQ(span/(B*.65)));
  float meet=(5.5+.95*speed)*sc;
  h+=run*min(.19,.006*speed*speed)*sc*exp(-SQ((aft-meet)/(3.6*sc+.22*meet))-SQ(span/(B*.6)));
  h+=uQuarter*run*min(.2,.009*speed*speed)*sc*exp(-SQ((p.x+L*.83)/(4.6*sc))-SQ((span-width-.48*sc)/(1.25*sc)));
  /* A crest squeezed past a quarter rejoins the sea as a low trailing swell. */
  h+=uStern.y*smoothstep(0.,2.5*sc,aft)*exp(-SQ((aft-(5.+.35*speed)*sc)/(5.5*sc))-SQ(span/(B*.88)));
  return h;
}
float hullH(vec2 p){
  vec2 d=p-uShip.xy;float L=uHull.x,B=uHull.y;
  if(dot(d,d)>L*L*36.)return 0.;
  float lx=dot(d,uShip.zw),ly=dot(d,vec2(-uShip.w,uShip.z)),U=uHull.z,V=uHull.w,sc=clamp(L/25.,.35,1.6),fw=U<0.?-1.:1.;
  float back=(fw*L-lx)*fw;
  float h=min(.5,.03*U*U)*sc*exp(-SQ((back+1.)/(4.5*sc))-SQ(ly/(B*1.6)));
  /* Kelvin wake: divergent arms at 19.5 deg (tan .354) that close up above a length Froude number of 0.5,
     crest spacing growing with speed squared, and a soft transverse train inside the wedge astern */
  float U2=max(U*U,1.5),frL=abs(U)/sqrt(19.62*L),wedge=.354*min(1.,.5/max(frL,.01)),way=smoothstep(1.,3.,U)*(1.-smoothstep(.15,.45,uYaw)); /* tied to the hull, so it only shows going straight: in a turn the lines she leaves on the water take over */ /* her own wave pattern only forms with way on, never while she turns on the spot */
  /* (no hull-tied divergent arm: a fixed crest off the quarter caught the sun like a painted line; the lines she leaves on the water draw the wake) */
  float sb=back-2.*L;
  if(sb>0.)h+=way*min(.22,.011*U*U)*sc*cos(sb*9.81/U2)*smoothstep(0.,5.*sc,sb)*exp(-sb/(L*.8))*(1.-smoothstep(.6,1.,abs(ly)/max(B,wedge*back)));
  float sv=V<0.?-1.:1.;
  h+=min(.3,.45*V*V)*sc*exp(-SQ((ly-sv*(B+1.2*sc))/(2.2*sc)))*(1.-smoothstep(L*.6,L*1.1,abs(lx)));
  h+=.29*propBoil(vec2(lx,ly),L,B,sc)*sc*(1.-.8*smoothstep(.5,3.,abs(U)))*(1.+.12*sin(uT*3.1+lx*1.3)*cos(uT*2.3+ly*1.7));
  h+=sternWakeH(vec2(lx,ly),L,B,U,sc);
  if(U<0.)h-=min(.22,.012*U*U)*sc*exp(-SQ((lx-L-3.*sc)/(6.5*sc))-SQ(ly/(B*.95)));
  /* a burst of thrust lifts a mound of water over the props, or beside the bow off the thruster */
  for(int i=0;i<4;i++){
    float strength=uPropBurst[i];if(strength<.002)continue;
    vec2 q=propBurstOffset(vec2(lx,ly),i,min(uPropBurstAge[i],3.5),L,B,sc);
    h+=.05*strength*sc*exp(-SQ(q.x/(1.5*sc))-SQ(q.y/(1.2*sc)));
  }
  float ts=uThruster.x<0.?-1.:1.;
  h+=.07*abs(uThruster.x)*sc*exp(-SQ((lx-L*.8)/(3.*sc))-SQ((ly+ts*(B+5.*sc))/(4.*sc)))+.03*uThruster.y*sc*exp(-SQ((lx-L*.8)/(1.2*sc))-SQ((ly+ts*(B+1.2*sc))/(1.2*sc)));
  return h;
}
/* A small part of an overtopping crest is deflected along the rounded quarters.
   The displaced water returns to the ambient surface close to the plating. */
float sternCap(vec2 p,float y){
  if(uHullPl.w<.5)return y;
  vec2 d=p-uShip.xy;float L=uHull.x,B=uHull.y,lx=dot(d,uShip.zw),ly=dot(d,vec2(-uShip.w,uShip.z)),sc=clamp(L/25.,.35,1.6);
  float excess=y-(uHullPl.x+uHullPl.y*lx+uHullPl.z*ly);
  if(excess<=.06*sc||lx>-.14*L||lx<-L-1.8*sc||abs(ly)>B+1.8*sc)return y;
  float rim=sternOutline(vec2(lx,ly),L,B).x;
  float contact=(1.-smoothstep(-.52*L,-.14*L,lx))*(1.-smoothstep(0.,1.75*sc,rim));
  return y-.32*sc*smoothstep(.06*sc,1.15*sc,excess)*contact;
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
float landY(vec2 p){float r=length(p),a=atan(p.y,p.x);if(r<1100.||r>2700.)return -99.;
  return max(landRing(a,r,1150.,170.,150.,0.,.0015,.012),landRing(a,r,1500.,260.,220.,1.9,.012,.05));}

  /* how far onto the reef a point is, in metres (the same sum as reefD() in game.js): positive on the reef */
  float reefD(vec2 p){float r=length(p),a=atan(p.y,p.x),da=mod(a-uReefZ.x+3.14159265,6.28318531)-3.14159265;
    float w=6.*sin(p.x*.05+p.y*.031)+4.*sin(p.x*.13-p.y*.09),rin=uReefZ.y+40.*sin(a*23.)+25.*sin(a*57.+1.),dc=1e5;
    for(int i=0;i<6;i++){vec2 A=uReefCh[i],e=uReefCh[i+1]-A;float t=clamp(dot(p-A,e)/dot(e,e),0.,1.);dc=min(dc,length(p-A-e*t));}
    float hw=uReefZ.z+34.*exp(-SQ((p.y-1330.)/85.)); /* the pass opens out round the mid-channel reef (MID_Y, MID_W in game.js) */
    float d=min(min(r-rin,dc-hw-w),min((.72-abs(da))*r,1440.-r));
    for(int i=0;i<8;i++){vec4 q=uReefP[i];if(q.z>0.)d=max(d,q.z-length(p-q.xy)+w*.5);}
    return d;}
  /* swell breaking on the reef's seaward face. Only either side of the pass: in the channel the swell runs on unbroken.
     As each crest nears the drop-off it stands up and steepens, pitches over at the edge, then runs in across the reef top
     as a bore of white water that slows and dies. x: extra height, y: white water, z: the pitching lip */
  vec3 reefBreak(vec2 p){
    if(uReefZ.w<=0.)return vec3(0.);
    float r=length(p);if(r<1320.||r>1520.)return vec3(0.);
    float a=atan(p.y,p.x),da=mod(a-uReefZ.x+3.14159265,6.28318531)-3.14159265,dc=1e5;
    for(int i=0;i<6;i++){vec2 A=uReefCh[i],e=uReefCh[i+1]-A;float t=clamp(dot(p-A,e)/dot(e,e),0.,1.);dc=min(dc,length(p-A-e*t));}
    float w=6.*sin(p.x*.05+p.y*.031)+4.*sin(p.x*.13-p.y*.09),hw=uReefZ.z+34.*exp(-SQ((p.y-1330.)/85.));
    float m=smoothstep(70.,190.,dc-hw-w)*smoothstep(0.,60.,(.72-abs(da))*r); /* well out along the reef: by the mouth the bottom shelves gradually, so the swell only steepens there */
    if(dc-hw-w<15.)return vec3(0.);
    float k=uW[6].z,A0=uW[6].w;if(A0<=0.)return vec3(0.);
    float e=1440.-r+6.*sin(a*41.)+4.*sin(a*97.+1.)+3.*sin(a*173.+2.), /* (reefSurf() in game.js throws the spray off this same line) */ /* metres in from the drop-off (a slightly ragged line, so it peels) */
      ph=k*oceanWrap(p,uW[6].xy).x-uPh[6],f=(mod(ph-1.5708+3.14159265,6.28318531)-3.14159265)/k, /* metres ahead of the crest */
      c=e-f; /* where the crest itself is, measured in from the drop-off */
    float stand=smoothstep(-70.,-6.,c)*(1.-smoothstep(-6.,8.,c)); /* stands up over the last stretch of deep water, collapses at the edge */
    float prof=f>0.?exp(-SQ(f/5.)):exp(-SQ(f/18.)); /* steep face ahead, long back */
    float steep=smoothstep(15.,70.,dc-hw-w)*smoothstep(0.,60.,(.72-abs(da))*r); /* nearer the mouth it only stands up a little */
    float lift=A0*stand*prof*(.25*steep+.45*m);
    float bore=smoothstep(-6.,3.,c)*exp(-max(c,0.)/60.)*smoothstep(-6.,0.,e)*(f>0.?exp(-SQ(f/3.)):exp(f/30.)); /* the broken crest running in, white water behind it */
    float lip=smoothstep(-22.,-4.,c)*(1.-smoothstep(-2.,6.,c))*exp(-SQ((f-1.)/2.2));
    return vec3(lift,bore*m,lip*m);}
`;
export const SEA_VERT=`uniform float uT;uniform vec2 uCtr;uniform vec4 uLand[16];uniform float uLandN;`+WATER_GLSL+HULL_GLSL+REEF_GLSL+`varying vec3 vP;varying vec2 vQ;
  void main(){
    vec2 u=position.xy,q=sign(u)*pow(abs(u),vec2(3.))*3000.,p=uCtr+q;
    vec3 o,tx,tz;waterSurface(p,o,tx,tz);o.y+=hullH(o.xz)+reefBreak(p).x;o.y=sternCap(o.xz,o.y);
    for(int i=0;i<16;i++){if(float(i)>=uLandN)break;vec4 r=uLand[i];if(o.x>r.x&&o.x<r.z&&o.z>r.y&&o.z<r.w)o.y=min(o.y,1.1);} /* waves never show through land */
    vP=o;vQ=p;gl_Position=projectionMatrix*viewMatrix*vec4(o,1.);
  }`;
// All foam uses the same linear colour and lighting, including the crests raised beside the hull.
const FOAM_COLOR_GLSL=`vec3 foamC(vec3 n){return vec3(.78,.85,.87)*(1.-.66*uNight)*(.78+.22*max(dot(n,uSun),0.));}`;
export const SEA_FRAG=SKY_GLSL+WATER_GLSL+HULL_GLSL+REEF_GLSL+FOAM_COLOR_GLSL+`uniform vec2 uWind;uniform float uDet,uFogK,uLow,uSlop,uUW,uRippleCount,uWakeStride,uFoamDetail;uniform vec4 uWake[32],uLand[16];uniform float uLandN;uniform vec3 uWakeB,uIsle,uReefC;uniform float uCloud;uniform sampler2D tFoam;uniform vec3 uFoamC;uniform sampler2D tRefl;uniform mat4 uReflMat;uniform float uRefl;varying vec3 vP;varying vec2 vQ;
  vec2 rot(vec2 v,float a){float c=cos(a),s=sin(a);return vec2(c*v.x-s*v.y,s*v.x+c*v.y);}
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
    vec2 sd=p-uShip.xy;float slx=dot(sd,uShip.zw),sly=dot(sd,vec2(-uShip.w,uShip.z));
    float boil=propBoil(vec2(slx,sly),uHull.x,uHull.y,clamp(uHull.x/25.,.35,1.6));
    g+=boil*.3*vec2(sin(p.x*3.1+uT*7.)+sin(p.y*5.3-uT*9.),cos(p.y*2.7-uT*6.3)+cos(p.x*4.7+uT*8.));
    // swell running into the hull bounces back off it as a short train of ripples, strongest on the weather side
    // distance to the hull's actual waterline outline: fine bow, parallel sides, and a transom with rounded corners
    // like the drawn hull, so the rim of light and ripples wraps the stern instead of drawing a square
    float fx0=clamp(slx/uHull.x,-1.,1.),hw0=uHull.y*(fx0>.1?1.-pow((fx0-.1)/.9,2.15):.93+.07*clamp(fx0+.9,0.,1.)); /* fitted to the drawn hull: fine bow, slight taper aft */
    float rc=uHull.y*.34,dSide=abs(sly)-hw0,dEnd=max(-uHull.x-slx,slx-uHull.x);
    vec2 qa=vec2(dSide,dEnd)+rc,qp=max(qa,0.);float ql=length(qp),hd0=ql+min(max(qa.x,qa.y),0.)-rc;
    vec2 nl=ql>1e-4?qp/ql:(dEnd>dSide?vec2(0.,1.):vec2(1.,0.));
    if(slx<-uHull.x*.7&&slx>-uHull.x-15.&&abs(sly)<uHull.y+15.){vec3 stern=sternOutline(vec2(slx,sly),uHull.x,uHull.y);hd0=stern.x;nl=stern.yz;}
    float acrossTransom=1.-smoothstep(-uHull.x,-uHull.x*.88,slx);
    float shadowRange=mix(2.2,1.05,acrossTransom);
    float shade=mix(.4,.28,acrossTransom)*exp(-max(hd0,0.)/shadowRange);
    vec2 fwd=uShip.zw,sideN=normalize(fwd*(slx<0.?-1.:1.)*nl.y+vec2(-uShip.w,uShip.z)*(sly<0.?-1.:1.)*nl.x+1e-5);
    float incid=max(0.,-dot(sideN,uW[0].xy))+.15,nearH=exp(-max(hd0,0.)/1.3)*step(-.2,hd0);
    float swPh=uW[0].z*dot(uW[0].xy,p)-uPh[0];
    g+=sideN*(uW[0].w*.55+uSlop*.3)*nearH*incid*.45*sin(3.6*max(hd0,0.)-uT*3.4+swPh);
    // short wind ripples: lighting only, faded with distance
    vec3 V=normalize(cameraPosition-vP);
    float foot=max(.001,max(length(dFdx(p)),length(dFdy(p)))),lam=foot<1.7?3.2:0.,amp=uDet*.05;
    /* a middle cascade of wind chop between the swell and the ripples (about 13 to 6 m), so the sea is not smooth up close */
    if(uLow<.5&&foot<5.){float lm=13.,am2=.075*uDet;vec2 pm=p+6.*vec2(noise(p*.017+uT*.015),noise(p*.017+7.3-uT*.015));
      for(int i=0;i<3;i++){float fi=float(i);vec2 d=rot(uWind,(fi-1.)*.62+.25*sin(fi*3.1));float k=6.2832/lm,x=k*dot(d,pm)-sqrt(9.81*k)*uT+fi*2.3,w=exp(sin(x)-1.);
        g+=am2*(.35+.65*sh)*k*w*cos(x)*d*(1.-smoothstep(1.5,5.,foot));lm*=.72;am2*=.8;}}
    if(lam>2.*foot){float stir=exp(-max(length(p-uShip.xy)-uHull.x,0.)/22.);vec2 pos=p+(4.+7.*stir)*vec2(noise(p*.06+uT*.04),noise(p*.06+5.3-uT*.04))+stir*3.*vec2(noise(p*.31-uT*.2),noise(p*.29+4.2+uT*.18));float am=.45+1.1*noise(p*.11-uT*.05);
    for(int i=0;i<9;i++){if(lam<=2.*foot||float(i)>=uRippleCount)break;float fi=float(i);vec2 d=rot(uWind,sin(fi*2.4+.6)*(.5+.06*fi));
      float k=6.2832/lam,x=k*dot(d,pos)-k*1.25*sqrt(lam)*uT+fi*1.7,w=exp(sin(x)-1.),dx=w*cos(x);
      g+=amp*am*(.45+.55*sh)*k*dx*d*smoothstep(2.,6.,lam/foot);pos-=d*dx*lam*.08;lam*=.7;amp*=.74;}}
    // rings spreading from where the hull has been: they overlap into a wake
    float wf=smoothstep(2.,6.,2.6/foot);
    if(wf>0.&&length(p-uShip.xy)<460.&&length(p-uWakeB.xy)<uWakeB.z)for(int i=0;i<32;i++){if(uWakeStride>1.&&mod(float(i),uWakeStride)>.5)continue;vec4 w=uWake[i];if(w.w<=0.)continue;
      float age=uT-w.z;if(age>48.)continue;vec2 dv=p-w.xy;float r=length(dv)+.001,x=r-1.15*age;if(abs(x)>5.)continue;
      float a=w.w*.09*exp(-age*.075)/(1.+r*.06)*exp(-x*x*.2)*wf;
      g+=dv/r*a*(-.4*x*cos(2.42*x)-2.42*sin(2.42*x));}
    /* right behind a moving transom the water is a smooth, glassy hollow until the flows close up again */
    float sU=uHull.z,sL=uHull.x,sB=uHull.y,sSc=clamp(sL/25.,.35,1.6),aft=-sL-slx,run=smoothstep(1.,4.,sU);
    float hollow=run*smoothstep(0.,1.6*sSc,aft)*(1.-smoothstep(3.,7.,aft/sSc))*(1.-smoothstep(sB*.35,sB*.82,abs(sly)));
    g*=1.-.16*hollow;
    /* churned water inside the wake is lumpy: short steep bumps that catch the light, slowly working */
    {vec2 fuE=(vQ-uFoamC.xy)/uFoamC.z+.5;vec3 field=(fuE.x>0.&&fuE.x<1.&&fuE.y>0.&&fuE.y<1.)?texture2D(tFoam,fuE).rgb:vec3(0.);
     float wdn=dot(field.rg,vec2(1.,.9)); /* foam and churned water both move the surface */
     /* the glassy channels the stern pressed flat stay smooth until they fill in */
      float glass=clamp(field.b*3.,0.,1.);g*=1.-.38*glass;wdn*=1.-.55*glass;
     if(wdn>.01){float wk=min(wdn*2.4,1.)*(1.-.36*hollow),e=.3;vec2 lq=rot(vQ,.8)*.5+vec2(uT*.05,-uT*.04),lr=rot(vQ,2.2)*1.3-vec2(uT*.08,uT*.06);
       float l0=noise(lq),r0=noise(lr);
       g+=wk*.6*(.7*vec2(noise(lq+vec2(e,0.))-l0,noise(lq+vec2(0.,e))-l0)+.42*vec2(noise(lr+vec2(e,0.))-r0,noise(lr+vec2(0.,e))-r0))/e;}}
    vec3 n=normalize(vec3(-g.x,1.,-g.y));
    float nv=clamp(dot(n,V),0.,1.),fres=.02+.98*pow(1.-nv,5.);
    vec3 R=reflect(-V,n);R.y=abs(R.y)+.02;R=normalize(R);
    vec3 deep=vec3(.005,.026,.04);
    float crestT=clamp(hh*.55+.45,0.,1.);
    vec3 Ls=normalize(uSun);float sunUp=(1.-uNight)*smoothstep(-.05,.3,Ls.y);
    /* looking down into the water shows a little more colour than at a glancing angle */
    vec3 body=deep+vec3(.004,.022,.026)*nv*nv;
    vec3 sss=vec3(.018,.075,.095)*(.3+.7*crestT)*(.6+.4*max(dot(n,Ls),0.));
    /* sunlight passing through the thin tops of the waves: a turquoise glow on crests seen towards the sun */
    float back=pow(max(dot(V,-normalize(Ls+n*.75)),0.),2.5)*(.25+.75*crestT*crestT),face=pow(max(dot(n,normalize(V*vec3(1.,0.,1.)+vec3(0.,.4,0.))),0.),3.)*crestT;
    sss+=vec3(.03,.27,.24)*(back+.18*face)*sunUp*(.55+.45*smoothstep(.8,1.5,uDet));
    vec3 c=mix(body+sss,sky(R,(uLow>0.||dist>520.)?-1.:0.),fres);
    /* reflections of the yachts, quays and town (High graphics), rippled by the surface */
    if(uRefl>0.){vec4 rp=uReflMat*vec4(vP.x,0.,vP.z,1.);vec2 ruv=rp.xy/rp.w+n.xz*(.022+.03*min(uDet,1.4))/(1.+dist*.004);
      vec4 rc=texture2D(tRefl,clamp(ruv,.001,.999));c=mix(c,rc.rgb*.92,rc.a*uRefl*clamp(fres*1.5+.07,0.,.85)*exp(-dist/420.));} /* local: boats and quays, fading with distance */
    c*=1.-shade;
    // underwater lights: a turquoise glow round the hull, rippling with the surface
    if(uUW>0.)c+=vec3(.04,.6,.68)*uUW*exp(-max(hd0,0.)/3.9)*step(-.4,hd0)*(.6+.55*noise(p*.32+vec2(uT*.25,-uT*.2))*noise(p*.9-uT*.3))*(.6+.4*n.y);
    {float band=(1.-smoothstep(0.,.45,hd0))*step(-.12,hd0);
     c=mix(c,vec3(.6,.7,.73),band*((.04+.07*noise(p*4.+vec2(uT*1.1,-uT*.8)))*(.4+.6*min(1.,length(uHull.zw)*.5))+(uW[0].w*.9+uSlop*.4)*incid*(.2+.8*max(0.,sin(swPh)))*(.5+.5*noise(p*3.-uT*.5))*.3));}
    if(uIsle.z>0.){float di=length(p-uIsle.xy)-uIsle.z;c=mix(c,c*.5+vec3(.03,.19,.19)*(1.-.7*uNight)*(.6+.4*max(dot(n,uSun),0.)),(1.-smoothstep(2.,34.,di))*.65);} /* turquoise shallows round the island */
    /* the reef: turquoise shallows shelving up to it, brown coral heads on it, and surf breaking along its edge with every
       passing swell, heavier on the ocean side */
    if(uReefZ.w>0.&&length(p-uReefC.xy)<uReefC.z){float rd=reefD(p);
      if(rd>-45.){float m=noise(p*.07)*.6+noise(p*.29)*.4,lit=(1.-.7*uNight)*(.6+.4*max(dot(n,uSun),0.));
        vec3 sh=mix(vec3(.04,.25,.25),vec3(.11,.34,.29),m),cor=mix(vec3(.14,.12,.08),vec3(.22,.19,.12),noise(p*.6));
        sh=mix(sh,cor,smoothstep(.5,.72,m)*smoothstep(3.,16.,rd));
        c=mix(c,c*.3+sh*lit,smoothstep(-45.,5.,rd)*.85);
        float sw=.5+.5*sin(uW[0].z*dot(uW[0].xy,p)-uPh[0]),so=.5+.5*sin(uW[6].z*oceanWrap(p,uW[6].xy).x-uPh[6]),ex=smoothstep(1050.,1350.,length(p));
        vec2 fl=vec2(uT*.35,-uT*.27);float lace=smoothstep(.32,.78,noise(p*.33+fl)*.6+noise(p*1.4-fl*1.7)*.4); /* broken white water, not haze */
        float surf=exp(-abs(rd-1.5)/(3.+5.*ex))*(.25+.75*lace)*mix(.25+.75*sw,.15+.85*so*so,ex)*(1.-.75*ex*exp(-SQ(length(p-vec2(0.,1440.))/170.))); /* the mouth itself shelves gently: little white there */
        c=mix(c,foamC(n)*1.05,clamp(surf*1.25,0.,1.)*.88);}}
    /* the water the yacht works: everything here is read at the water's own point, so it rides the waves */
    if(dot(sd,sd)<SQ(sL*5.)){float lit2=(1.-.68*uNight)*(.7+.3*max(dot(n,uSun),0.)),tr=max(aft,0.);vec2 L2=vQ;
      /* The foam runs around the rounded corners into each shoulder of the wake. */
      float span=abs(sly),side=smoothstep(sB*.48,sB*.76,span);
      float hug=exp(-max(hd0,0.)/(.57*sSc))*smoothstep(-.18,.06,hd0)*smoothstep(.24,.84,-slx/sL)*side;
      float peelX=max(0.,aft),peelZ=sB*.86+peelX*.22;
      float peel=smoothstep(-1.8*sSc,2.8*sSc,aft)*exp(-peelX/(6.*sSc))*exp(-SQ((span-peelZ)/(.72*sSc+peelX*.095)));
      float grain=noise(rot(L2,.4)*2.6)*.66+noise(rot(L2,1.9)*5.1)*.34;
      c=mix(c,foamC(n),run*max(hug,peel*.78)*(.22+.68*smoothstep(.31,.72,grain))*.39);
      c=mix(c,c*.92,hollow*.45);
      /* A narrow broken stripe continues downstream where the two flows meet. */
      float centre=smoothstep(.6*sSc,8.*sSc,aft)*exp(-peelX/(16.*sSc))*exp(-SQ(sly/(sB*.38+peelX*.07)));
      float streak=noise(vec2(aft*.43,span*2.1)/sSc)*.64+grain*.36;
      c=mix(c,foamC(n),run*centre*smoothstep(.3,.72,streak)*.35);
      /* the propellers' wash: a band of pale turquoise bubbly water astern, marbled with white */
      /* the screws' jet just behind the transom, tied to the hull; the turquoise wake beyond it comes from the foam she
         actually left on the water, so it follows her track through a turn and fades where she has been */
      float band=run*.25*step(0.,aft)*exp(-SQ(sly/(sB*(.75+.4*tr/sL))))*exp(-tr/(sL*.45));
      for(int i=0;i<2;i++){
        float jet=i==0?uPropJet.x:uPropJet.y;
        if(abs(jet)<.002)continue;
        vec2 q=vec2(slx,sly)-propOutlet(jet,i==0?-1.:1.,sL,sB,sSc);
        float down=-sign(jet)*q.x;
        band+=abs(jet)*.35*smoothstep(-sSc,sSc,down)*exp(-SQ(q.y/(sB*(.45+.3*max(down,0.)/sL))))*exp(-max(down,0.)/(sL*.45));
      }
      c=mix(c,vec3(.09,.3,.31)*lit2,clamp(band,0.,1.)*.25);
      float marble=pow(1.-abs(2.*noise(rot(L2,.5)*.95)-1.),6.)*.7+pow(1.-abs(2.*noise(rot(L2,1.7)*2.6+3.)-1.),8.)*.5;
      c=mix(c,foamC(n),clamp(band*marble*run*.8,0.,1.)*.4);
      /* a kick of the engines: bubbly water wells up over the props and a ring of foam spreads from it */
      /* the wash carries the burst aft (or forward going astern) as it spreads, so it is an uneven, drifting patch, not a circle */
      float fray=noise(rot(L2,.7)*4.6)*.6+noise(rot(L2,2.1)*11.+3.1)*.4; /* rotated layers hide the noise grid */
      float well=.45*(1.-smoothstep(.5,3.,abs(sU)))*boil,ring=0.;
      for(int i=0;i<4;i++){
        float strength=uPropBurst[i];if(strength<.002)continue;
        float age=min(uPropBurstAge[i],3.5);
        vec2 bq=propBurstOffset(vec2(slx,sly),i,age,sL,sB,sSc)/vec2(1.2,.9);
        float er=length(bq),R=(.5+.55*age)*sSc*(.75+.5*noise(bq/max(er,.01)*2.3+L2*.03));
        well+=strength*.6*exp(-SQ(er/((.9+.4*age)*sSc)));
        ring+=strength*max(0.,1.-age/1.6)*exp(-SQ((er-R)/(.3*sSc+.05*age)))*smoothstep(.4,.7,fray);
      }
      c=mix(c,vec3(.12,.36,.36)*lit2,clamp(well,0.,1.)*.3);
      c=mix(c,foamC(n),clamp(ring*.7,0.,1.)*.45); /* a tiny, quick ring of light foam: the first little blast before the wash */
    }
    c*=1.-.15*uCloud*(1.-uNight)*smoothstep(.5,.78,noise(p*.0032+vec2(uT*.005,uT*.0032))); /* slow cloud shadows drifting across the sea */
    c=mix(c,c*vec3(.3,.36,.5),uNight);
    float sp=max(dot(R,uSun),0.);
    c+=vec3(1.,.95,.85)*(pow(sp,500.)*10.+pow(sp,60.)*.1);
    // foam field: thick foam is solid, thinning foam opens into a lace of bubble rims, churned water shows dark blue
    vec2 fu=(vQ-uFoamC.xy)/uFoamC.z+.5; /* read at the water's own point, so the foam rides each passing wave with the water */
    if(fu.x>0.&&fu.x<1.&&fu.y>0.&&fu.y<1.){vec4 fm=texture2D(tFoam,fu);
      // fade out irregularly towards the edge of the foam window so the wash never ends in a straight line
      {vec2 ed=min(fu,1.-fu);float en=.06+.08*noise(p*.07+uT*.02);fm*=smoothstep(0.,en,ed.x)*smoothstep(0.,en,ed.y);}
      if(fm.r+fm.g+fm.b>.004){
        float dens=fm.r*2.4;
        /* Never the same twice: all the detail is made here in world space, warped and drifting slowly, and streaked
           along the yacht's track, so the wake has no tile to repeat. Dense foam breaks into white clumps and streaks
           over pale turquoise bubbly water; where it thins it opens into lace and loose bubbles. */
        vec2 L=vQ,wq=L+vec2(noise(L*.15),noise(L*.15+7.3))*2.8; /* foam detail at half the size it was, so it sits in scale with the yacht */ /* the water's own point: foam rides each passing wave and otherwise stays put */
        float clump=noise(rot(wq,.6)*.14)*.55+noise(rot(wq,1.9)*.45+3.1)*.45,grain=noise(rot(wq,2.7)*1.6)*.6+noise(rot(wq,.3)*4.3)*.4; /* finer: clumps a few metres across, in scale with the yacht */
        /* density only shifts the threshold: dense foam is mostly white with holes, thin foam only peaks (the streaks along
           the track are already in the density, laid down where she ran) */
        float k=clamp(dens/1.8,0.,1.)*.7,nz=clamp((clump*.55+grain*.45-.5)*2.4+.5+(noise(L*3.4)-.5)*.3+(noise(L*9.2)-.5)*.16,0.,1.),cov=dens*(.5+nz),white=smoothstep(.64-.36*k,.74-.32*k,nz)*smoothstep(.04,.3,dens),rim=.3;
        /* thinning foam opens into marbled veins of different sizes (ridged noise), not a net of even cells */
        if(uFoamDetail>.5){float r1=1.-abs(2.*noise(wq*.84)-1.),r2=1.-abs(2.*noise(wq*2.3+4.2)-1.),r3=1.-abs(2.*noise(L*5.8+1.3)-1.);
          rim=clamp(pow(r1,7.)*.75+pow(r2,9.)*.55+pow(r3,12.)*.35,0.,1.)*(.45+.55*noise(L*.22+5.));}
        float lace=rim*smoothstep(.12,.55,cov)*(1.-white),fine=smoothstep(.64,.86,noise(rot(vQ,1.3)*8.6))*smoothstep(.2,.9,cov)*(1.-white)*.55;
        /* astern the foam gathers on the crests of the waves she makes and thins in the troughs */
        float wph=.5+.5*cos(max(aft,0.)*9.81/max(sU*sU,1.5)),onW=run*smoothstep(0.,6.,aft)*exp(-max(aft,0.)/(sL*1.5));
        float gl=clamp(fm.b*3.,0.,1.);
        float jglow=0.; /* aerated water under the plumes: a turquoise cloud below the surface */
        /* inside the screws' plume the foam is torn into fine filaments fanning out from the props and racing outward,
           with small bubbles between them, so the wash has grain and direction instead of reading as a white sheet */
        /* each screw makes its own plume: manoeuvring slowly you see two, one from either side; underway they close up
           into a single wash down the middle */
        for(int pi=0;pi<2;pi++){float jet=pi==0?uPropJet.x:uPropJet.y;if(abs(jet)<=.05)continue;
          vec2 outlet=propOutlet(jet,pi==0?-1.:1.,sL,sB,sSc);
          float along=-sign(jet)*(slx-outlet.x);if(along< -sSc)continue;
          float mrg=jet>0.?smoothstep(1.5,4.,sU):0.,oy=mix(outlet.y,0.,mrg),d=max(along,0.)+2.5*sSc,an=atan(sly-oy,d),ld=log(d);
          float jw=min(1.,abs(jet)*1.6)*exp(-SQ(an/mix(.5,.85,mrg)))*exp(-d/(sL*2.2))*mix(1.,.55,mrg);
          if(jw>.01){float st=noise(vec2(an*24.,ld*2.6-uT*.45))*.6+noise(vec2(an*57.+3.,ld*6.-uT*.7))*.4,fil=smoothstep(.36,.66,st);
            float bub=smoothstep(.6,.85,noise(rot(vQ,.7)*13.+vec2(0.,uT*.5)))*smoothstep(.1,.6,cov);
            white*=mix(1.,(.3+.85*fil)*.3,jw);lace=max(lace*(1.-.4*jw),jw*fil*smoothstep(.08,.5,cov)*(1.-white)*.5);fine+=jw*bub*(1.-white)*.3;
            jglow+=jw*exp(-max(d,0.)/(sL*.55));}}
        /* manoeuvring, the water between the two screws' plumes stays clearer, so you see one coming from each side */
        {float sepK=(1.-smoothstep(1.5,4.,abs(sU)))*step(0.,aft)*min(1.,(max(uPropJet.x,0.)+max(uPropJet.y,0.))*1.5)*exp(-SQ(sly/(.28*sB)))*exp(-aft/(sL*1.2));
          white*=1.-.75*sepK;lace*=1.-.5*sepK;}
        /* the bow thruster's plume gets the same filaments, fanning out sideways from the tunnel mouth */
        if(abs(uThruster.x)>.08){float js=uThruster.x<0.?1.:-1.,d=js*sly-sB*.92+2.*sSc,an=atan(slx-sL*.8,max(d,.01)),ld=log(max(d,.01));
          float jw=step(-1.,d)*min(1.,abs(uThruster.x)*1.3)*exp(-SQ(an/.75))*exp(-max(d,0.)/(sL*.9));
          if(jw>.01){float st=noise(vec2(an*24.,ld*2.6-uT*.45))*.6+noise(vec2(an*57.+3.,ld*6.-uT*.7))*.4,fil=smoothstep(.36,.66,st);
            float bub=smoothstep(.6,.85,noise(rot(vQ,.7)*13.+vec2(0.,uT*.5)))*smoothstep(.1,.6,cov);
            white*=mix(1.,(.3+.85*fil)*.3,jw);lace=max(lace*(1.-.4*jw),jw*fil*smoothstep(.08,.5,cov)*(1.-white)*.5);fine+=jw*bub*(1.-white)*.3;
            jglow+=jw*exp(-max(d,0.)/(sL*.55));}}
        float foam=clamp(white+lace*.85+fine,0.,1.)*(1.-.35*hollow)*mix(1.,.4+.8*wph,onW)*(1.-.55*gl),churn=smoothstep(.05,.5,fm.g*2.2)*(.55+.45*noise(vQ*2.1)),lit=(1.-.68*uNight)*(.7+.3*max(dot(n,uSun),0.));
        c=mix(c,vec3(.1,.3,.31)*lit,smoothstep(.05,.9,dens)*.55*(1.-foam)); /* bubbly water glows pale turquoise under the foam */
        /* under the plumes the jet's bubbles glow through the water in small, round turquoise blooms that billow slowly
           out each way, close to the screws and the tunnel */
        if(jglow>.01){float b1=noise(rot(vQ,.4)*.8+vec2(uT*.035,-uT*.025)),b2=noise(rot(vQ,1.9)*1.6-uT*.045),cl=smoothstep(.3,.62,b1*.65+b2*.35); /* round blooms that swell and fade slowly, not a fast sheet */
          c=mix(c,vec3(.15,.47,.46)*lit,clamp(jglow*cl*smoothstep(.0,.35,dens+.1)*1.3,0.,1.)*.8*(1.-foam*.6));}
        /* churned water: darker, deeper blue-green where the thrust has stirred it, never sand */
        vec3 chc=vec3(.07,.21,.23)*(1.-.7*uNight);
        c=mix(c,chc,clamp(churn*.5,0.,.7)*(1.-foam*.6));
        c=mix(c,c*vec3(.78,.87,.91),gl*.56*(1.-foam));
        c=mix(c,foamC(n)*(.93+.07*noise(vQ*.5)),foam*.92);
      }}
    // Crests collect a little wind-driven froth where the analytic surface
    // compresses. Keep it sparse and fade subpixel detail before the horizon.
    float crest=smoothstep(.13,.34,1.-baseNormal.y)*smoothstep(.7,1.6,uDet)*smoothstep(.1,.5,hh)*(1.-smoothstep(.3,1.,foot));
    if(crest>.002){float flecks=smoothstep(.48,.78,noise(p*1.25+vec2(uT*.2,-uT*.1)));c=mix(c,foamC(n),crest*flecks*.5);}
    /* whitecaps: where the waves fold over (the surface squeezes together) the crest breaks white, more in a stronger wind;
       the foam is streaked along the wind and tears into patches */
    {float J=tx.x*tz.z-tx.z*tz.x,fold=smoothstep(.17,.4,(1.-J)/max(uChop,.0001))*smoothstep(1.,1.55,uDet)*(1.-smoothstep(.6,2.4,foot));
     if(fold>.002){vec2 wd=uWind,wp=vec2(dot(p,wd),dot(p,vec2(-wd.y,wd.x)));
       float streak=noise(vec2(wp.x*.18,wp.y*.9)+vec2(-uT*.25,0.))*.6+noise(p*.9+uT*.1)*.4,tear=smoothstep(.42,.74,streak+fold*.28);
       c=mix(c,foamC(n),clamp(fold*tear*1.15,0.,.92));}}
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

export const FLOW_SHEET_FRAG=SKY_GLSL+FOAM_COLOR_GLSL+`uniform float uStrength,uFogK,uLow;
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
    water=mix(water,sky(normalize(reflectSky),-1.),fresnel*.82);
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
export const TRAIL_FOAM_VERT=`uniform vec3 uC;varying vec2 vUv;varying float vA,vWake,vAge;void main(){vUv=uv;vA=color.a;vWake=color.r;vAge=color.g;gl_Position=vec4((position.xz-uC.xy)/(uC.z*.5),0.,1.);}`;
/* the trail is streaked along its length here, in metres run, so the streaks are pinned to the water where she left
   them and never repeat (vUv.x counts the distance she has run) */
export const TRAIL_FOAM_FRAG=`uniform sampler2D map;uniform float uW,uL,uSty;varying vec2 vUv;varying float vA,vWake,vAge;
  float h(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
  float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1.,0.)),f.x),mix(h(i+vec2(0.,1.)),h(i+vec2(1.,1.)),f.x),f.y);}
  void main(){float a=vUv.x*uL,s=n(vec2(a*.045,vUv.y*9.))*.6+n(vec2(a*.12,vUv.y*23.))*.4,t=texture2D(map,vUv).a;
    float foam=t*(.3+1.4*s),glass=0.;
    /* The two shoulders and the centre stripe disperse into patchy foam as the wake ages. */
    if(vWake>.5){float d=abs(vUv.y-.5)*2.,wob=.15*(n(vec2(a*.09,vUv.y*6.))-.5),dd=d+wob;
      float wall=exp(-pow((dd-.72)/(.18+.18*vAge),2.))*(1.-smoothstep(.86,1.,d))*(.46+.65*s);
      float mid=exp(-pow(dd/(.14+.16*vAge),2.))*exp(-vAge*(3.2-1.4*uSty))*(.45+.6*s);
      float chan=smoothstep(.10,.33,dd)*(1.-smoothstep(.44,.69,dd))*exp(-vAge*2.);
      foam=t*mix(.58+.5*s,.46,chan)*(1.-.18*uSty)+(wall*(.52+.48*uSty)+mid*(.53+.42*uSty))*(.56+.44*t);
      glass=chan*(.35+.42*uSty);}
    gl_FragColor=vec4(foam*vA*uW,0.,glass*vA*uW,1.);}`;
