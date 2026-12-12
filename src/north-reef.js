// World y increases southward. These stations run from the town to open water.
export const NORTH_REEF_PASS = [
  [0, -1250], [0, -1370], [13, -1440], [34, -1507],
  [32, -1571], [13, -1631], [0, -1740]
];
export const NORTH_REEF_HALF_WIDTH = 50;
export const NORTH_REEF_AHEAD_Y = -1320;
export const NORTH_REEF_OFFSHORE_Y = NORTH_REEF_PASS.at(-1)[1];

const halfSpan = 745, harbourEdge = 1418, seaEdge = 1632, seaArc = .00023;
const drawWidth = 850, drawOuterY = -1770;
const clampUnit = t => Math.max(0, Math.min(1, t));
const channels = NORTH_REEF_PASS.slice(1).map(([bx, by], index) => {
  const [x, y] = NORTH_REEF_PASS[index], dx = bx - x, dy = by - y;
  return { x, y, dx, dy, inverseLengthSq: 1 / (dx * dx + dy * dy) };
});

// On this entrance the inbound heading is south. Region B red is to starboard.
export const NORTH_REEF_MARKS = [1, 3, 5].flatMap(index => {
  const [x, y] = NORTH_REEF_PASS[index];
  const [beforeX, beforeY] = NORTH_REEF_PASS[index - 1];
  const [afterX, afterY] = NORTH_REEF_PASS[index + 1];
  const dx = afterX - beforeX, dy = afterY - beforeY;
  const scale = 33 / Math.hypot(dx, dy);
  return [[x + dy * scale, y - dx * scale, 'red'], [x - dy * scale, y + dx * scale, 'green']];
});

// Positive signed clearance means solid reef. Negative means open water.
// The broad north shelf is broken by the same fairway in collision and rendering.
export function northReefDepth(x, y) {
  if (y >= NORTH_REEF_AHEAD_Y || y <= drawOuterY || Math.abs(x) >= drawWidth) return -100;
  let nearestSq = Infinity;
  for (const { x: ax, y: ay, dx, dy, inverseLengthSq } of channels) {
    const px = x - ax, py = y - ay;
    const t = clampUnit((px * dx + py * dy) * inverseLengthSq);
    nearestSq = Math.min(nearestSq, (px - t * dx) ** 2 + (py - t * dy) ** 2);
  }
  const inshore = harbourEdge + 21 * Math.sin(x * .008 + .7) + 13 * Math.sin(x * .025 - .2);
  const offshore = seaEdge - seaArc * x * x + 16 * Math.sin(x * .012 - .2) + 7 * Math.sin(x * .037 + .8);
  const sides = halfSpan + 15 * Math.sin(y * .016) + 12 * Math.cos(y * .033);
  const ragged = 4 * Math.sin(x * .051 + y * .029) + 4 * Math.sin(x * .119 - y * .083);
  return Math.min(-y - inshore, offshore + y, sides - Math.abs(x), Math.sqrt(nearestSq) - NORTH_REEF_HALF_WIDTH - ragged);
}

const glslNumber = number => Number.isInteger(number) ? number.toFixed(1) : String(number);
// Bake the seven points into a few segment tests, without per-frame uniform updates.
export const NORTH_REEF_GLSL = `
bool nearNorthReef(vec2 p){
  return p.y<${glslNumber(NORTH_REEF_AHEAD_Y)}&&p.y>${glslNumber(drawOuterY)}&&abs(p.x)<${glslNumber(drawWidth)};
}
float northPassLegSq(vec2 p,vec2 a,vec2 b){
  vec2 offset=p-a,leg=b-a;
  vec2 nearest=offset-leg*clamp(dot(offset,leg)/dot(leg,leg),0.,1.);
  return dot(nearest,nearest);
}
float northReefDepth(vec2 p){
  float nearestSq=1e10;
  ${NORTH_REEF_PASS.slice(1).map((point,index)=>
    `nearestSq=min(nearestSq,northPassLegSq(p,vec2(${NORTH_REEF_PASS[index].map(glslNumber).join(',')}),vec2(${point.map(glslNumber).join(',')})));`
  ).join('\n  ')}
  float inshore=${glslNumber(harbourEdge)}+21.*sin(p.x*.008+.7)+13.*sin(p.x*.025-.2);
  float offshore=${glslNumber(seaEdge)}-${glslNumber(seaArc)}*p.x*p.x+16.*sin(p.x*.012-.2)+7.*sin(p.x*.037+.8);
  float sides=${glslNumber(halfSpan)}+15.*sin(p.y*.016)+12.*cos(p.y*.033);
  float ragged=4.*sin(p.x*.051+p.y*.029)+4.*sin(p.x*.119-p.y*.083);
  return min(min(-p.y-inshore,offshore+p.y),min(sides-abs(p.x),sqrt(nearestSq)-${glslNumber(NORTH_REEF_HALF_WIDTH)}-ragged));
}`;
