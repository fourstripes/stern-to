import { NORTH_SHIFT, southY } from './harbour-stations.js?v=20261212-short-harbour';

// Both shelves are placed from the same round-ended cross section. Origins
// and lengths are world metres; north and south increase towards open water.
const NORTH_ORIGIN = 1390 - NORTH_SHIFT;
const NORTH_SPAN = 320;
const SOUTH_ORIGIN = southY(1003);
const SOUTH_SPAN = 385;
const SHOULDER_X = 590;
const OUTER_X = 825;
const REEF_VIEW_X = 905;
const NORTH_VIEW = [1300 - NORTH_SHIFT, 1850 - NORTH_SHIFT];
const SOUTH_VIEW = [southY(850), southY(1515)];

const square = x => x * x;
function reefInshore(x) {
  return .15 - .31 * Math.exp(-square((Math.abs(x) - 575) / 155))
    + .024 * Math.sin(x * .014 + .6) + .014 * Math.sin(x * .039 - .2);
}
function reefOffshore(x) {
  return 1.007 + .036 * Math.sin(x * .011 + .7) + .021 * Math.sin(x * .029 + .2);
}
function reefCap(x) {
  const distance = Math.max(Math.abs(x) - SHOULDER_X, 0) / (OUTER_X - SHOULDER_X);
  return Math.sqrt(Math.max(1 - distance * distance, 0));
}
function reefShelfDepth(x, y, origin, span) {
  const inner = reefInshore(x);
  const outer = reefOffshore(x);
  const centre = (inner + outer) / 2;
  const halfWidth = (outer - inner) / 2 * reefCap(x);
  const along = (y - origin) / span;
  return Math.min((halfWidth - Math.abs(along - centre)) * span, OUTER_X - Math.abs(x));
}

export function northReefShelfDepth(x, y) {
  return reefShelfDepth(x, -y, NORTH_ORIGIN, NORTH_SPAN);
}
export function southReefShelfDepth(x, y) {
  return reefShelfDepth(x, y, SOUTH_ORIGIN, SOUTH_SPAN);
}
export function reefShelfSeawardY(x, north) {
  const inner = reefInshore(x);
  const outer = reefOffshore(x);
  const progress = (inner + outer + (outer - inner) * reefCap(x)) / 2;
  return north ? -(NORTH_ORIGIN + progress * NORTH_SPAN) : SOUTH_ORIGIN + progress * SOUTH_SPAN;
}
export function nearNorthReef(x, y) {
  return -y > NORTH_VIEW[0] && -y < NORTH_VIEW[1] && Math.abs(x) < REEF_VIEW_X;
}

// The water colour, wave crests, spray source and grounding share this shape.
export const REEF_LAYOUT_GLSL = `
float reefInshore(float x){
  float shoulder=(abs(x)-575.)/155.;
  return .15-.31*exp(-shoulder*shoulder)+.024*sin(x*.014+.6)+.014*sin(x*.039-.2);
}
float reefOffshore(float x){
  return 1.007+.036*sin(x*.011+.7)+.021*sin(x*.029+.2);
}
float reefCap(float x){
  float distance=max(abs(x)-${SHOULDER_X}.,0.)/${OUTER_X-SHOULDER_X}.;
  return sqrt(max(1.-distance*distance,0.));
}
float reefShelfDepth(vec2 p,bool north){
  float inner=reefInshore(p.x),outer=reefOffshore(p.x);
  float origin=north?${NORTH_ORIGIN}.:${SOUTH_ORIGIN}.,span=north?${NORTH_SPAN}.:${SOUTH_SPAN}.;
  float along=((north?-p.y:p.y)-origin)/span;
  float width=(outer-inner)*.5*reefCap(p.x);
  return min((width-abs(along-(inner+outer)*.5))*span,${OUTER_X}.-abs(p.x));
}
float reefShelfSeaDistance(vec2 p,bool north){
  float inner=reefInshore(p.x),outer=reefOffshore(p.x);
  float origin=north?${NORTH_ORIGIN}.:${SOUTH_ORIGIN}.,span=north?${NORTH_SPAN}.:${SOUTH_SPAN}.;
  float progress=(inner+outer+(outer-inner)*reefCap(p.x))*.5;
  return origin+progress*span-(north?-p.y:p.y);
}
bool nearNorthReef(vec2 p){
  return p.y<-${NORTH_VIEW[0]}.&&p.y>-${NORTH_VIEW[1]}.&&abs(p.x)<${REEF_VIEW_X}.;
}
bool nearSouthReef(vec2 p){
  return p.y>${SOUTH_VIEW[0]}.&&p.y<${SOUTH_VIEW[1]}.&&abs(p.x)<${REEF_VIEW_X}.;
}`;
