// Analytic water shared by the renderer and CPU queries. Distances are metres,
// time is seconds, and directions use the game's world X/Z plane.
const TAU = Math.PI * 2;
const GRAVITY = 9.81;
const WAVE_COUNT = 8; // six local waves and the open-ocean swell outside the reef (a main train and a cross swell)
export const OCEAN_WAVE = 6;
const MAX_STEEPNESS = .6;
const WRAP_INNER = 130, WRAP_OUTER = 420, WRAP_STRENGTH = .65, WRAP_REACH = 500;
const WRAP_SPAN = WRAP_INNER + WRAP_OUTER;
const MAX_WRAP_GRADIENT = 1 + 1.875 * WRAP_STRENGTH * WRAP_REACH / WRAP_SPAN;
const INNER_OCEAN_RECOVERY_SPAN = 300, OFFSHORE_GROWTH_SPAN = 1000, OFFSHORE_HEIGHT_GAIN = .32;
const FAR_OCEAN_SPAN = 1150, FAR_OCEAN_START = WRAP_OUTER + OFFSHORE_GROWTH_SPAN;
export const MISSION_FAR_OCEAN_GAIN = 1;
const MAX_INNER_OCEAN_GRADIENT = 1.5 / INNER_OCEAN_RECOVERY_SPAN;
const MAX_OFFSHORE_GRADIENT = 1.5 * OFFSHORE_HEIGHT_GAIN / OFFSHORE_GROWTH_SPAN;
const MAX_OCEAN_STEEPNESS = .32;
// Swell runs a little slower than deep-water theory, so it reads as a heavy, rolling sea at game scale.
export const OCEAN_PACE = .78, SWELL_PACE = .88;
const KING_SLOPE = Math.SQRT2 * Math.exp(-.5) / 11;
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const finite = (value, fallback) => Number.isFinite(value) ? value : fallback;
const farOceanGain = gain => clamp(finite(gain, 0), 0, MISSION_FAR_OCEAN_GAIN);

export function buildWaves(env, out = []) {
  const wind = (finite(env.wFrom, 270) + 180) * Math.PI / 180;
  const swell = (finite(env.sFrom, 180) + 180) * Math.PI / 180;
  const strength = clamp(finite(env.wk, 0) / 22, 0, 1.4);
  const height = Math.max(0, finite(env.sh, 0));
  // A specified period and wavelength are related by deep-water dispersion.
  // Preserve the configured wavelength; derive the period from it for every wave.
  // Bigger seas run longer, so their crests stand further apart. Two swell trains a little
  // apart in direction interfere, so crest lines bend into arcs instead of running dead straight.
  const swellLength = Math.max(4, finite(env.lam, 48)) * (1 + clamp(height / 2, 0, 1.2));
  const spectrum = [
    [swell + .14, swellLength, height * .4],
    [swell - .24, swellLength * .86, height * .3],
    [wind + .15, 16, .16 * strength],
    [wind - .4, 10, .11 * strength],
    [wind + .55, 6.5, .07 * strength],
    [wind - .15, 4.2, .045 * strength],
    // The open-ocean swell: long and big, but it only runs where the sea is exposed (outside the reef, see
    // settings.ocean), so it never reaches the harbour. It is its own sea: the swell setting (sh) shapes the inlet
    // and harbour only, so the two never stack into an unreal sea.
    [(finite(env.oFrom, 180) + 180) * Math.PI / 180, Math.max(60, finite(env.oLam, 250)), Math.max(0, finite(env.oAmp, 2.3))],
    // a second train, a little shorter and a few degrees off the first: the two drift in and out of step, so the
    // swell comes in sets. Every couple of minutes a run of bigger ones, then long, lower ones between.
    [(finite(env.oFrom, 180) + 180) * Math.PI / 180 + .2, Math.max(45, finite(env.oLam, 250) * .82), Math.max(0, finite(env.oAmp, 2.3)) * .45]
  ];
  let steepness = 0, oceanSteepness = 0, oceanAmplitude = 0;
  for (let i = 0; i < WAVE_COUNT; i++) {
    const [direction, length, amp] = spectrum[i];
    const wave = out[i] ?? (out[i] = {});
    wave.dx = Math.sin(direction); wave.dz = -Math.cos(direction);
    wave.k = TAU / length; wave.amp = amp; wave.ocean = i >= OCEAN_WAVE; wave.om = (wave.ocean ? OCEAN_PACE : i < 2 ? SWELL_PACE : 1) * Math.sqrt(GRAVITY * wave.k);
    if (wave.ocean) {
      oceanSteepness += amp * wave.k;
      oceanAmplitude += amp;
    }
    else steepness += amp * wave.k;
  }
  out.length = WAVE_COUNT;
  // Bound the horizontal Jacobian even when a scripted storm raises amplitude.
  // The remaining margin accommodates the shelter gradient and the large set.
  out.chop = Math.min(.7, MAX_STEEPNESS / Math.max(steepness, 1e-9));
  // Refraction increases horizontal steepness by the square of its phase
  // gradient. The offshore build begins beyond refraction, so its height
  // multiplier and maximum amplitude gradient have their own bound.
  const wrappedSteepness = oceanSteepness * MAX_WRAP_GRADIENT ** 2 + oceanAmplitude * MAX_WRAP_GRADIENT * MAX_INNER_OCEAN_GRADIENT;
  const offshoreSteepness = (1 + OFFSHORE_HEIGHT_GAIN) * oceanSteepness + oceanAmplitude * MAX_OFFSHORE_GRADIENT;
  const farGain = farOceanGain(env.oFarGain);
  out.oceanMaxExposure = 1 + OFFSHORE_HEIGHT_GAIN + farGain;
  const farSteepness = out.oceanMaxExposure * oceanSteepness + 1.5 * oceanAmplitude * farGain / FAR_OCEAN_SPAN;
  out.oceanChop = Math.min(out.chop, MAX_OCEAN_STEEPNESS / Math.max(wrappedSteepness, offshoreSteepness, farSteepness, 1e-9));
  return out;
}

// Shared swell multiplier and its spatial gradient. A mission can shelter the
// approach more strongly and blend back to full swell on the ocean side.
export function oceanExposure(settings, x, z, out = {}) {
  const ocean = settings.ocean;
  out.value = out.dx = out.dz = 0;
  if (!ocean || !(ocean.r1 > ocean.r0)) return out;
  const northSpan = ocean.north1 - ocean.north0;
  if (northSpan > 0 && -z > ocean.north0) {
    const north = clamp((-z - ocean.north0) / northSpan, 0, 1);
    out.value = north * north * (3 - 2 * north);
    out.dz = -6 * north * (1 - north) / northSpan;
  }
  const dx = x - ocean.x, dz = z - ocean.z, radius = Math.hypot(dx, dz);
  if (radius <= ocean.r0) return out;
  const innerScale = clamp(finite(ocean.innerScale, 1), 0, 1);
  let start = ocean.r0, span = ocean.r1 - ocean.r0, base = 0, gain = innerScale;
  if (radius >= ocean.r1 + FAR_OCEAN_START) {
    start = ocean.r1 + FAR_OCEAN_START; span = FAR_OCEAN_SPAN;
    base = 1 + OFFSHORE_HEIGHT_GAIN; gain = farOceanGain(ocean.farGain);
  } else if (radius >= ocean.r1 + INNER_OCEAN_RECOVERY_SPAN) {
    start = ocean.r1 + WRAP_OUTER; span = OFFSHORE_GROWTH_SPAN;
    base = 1; gain = OFFSHORE_HEIGHT_GAIN;
  } else if (radius >= ocean.r1) {
    start = ocean.r1; span = INNER_OCEAN_RECOVERY_SPAN;
    base = innerScale; gain = 1 - innerScale;
  }
  const t = clamp((radius - start) / span, 0, 1);
  const rate = radius > 0 ? gain * 6 * t * (1 - t) / (span * radius) : 0;
  const exposed = base + gain * t * t * (3 - 2 * t);
  if (exposed > out.value) {
    out.value = exposed;
    out.dx = dx * rate;
    out.dz = dz * rate;
  }
  return out;
}

// Swell refracts as it feels the reef and the shore: near the land its crests swing round to run along the coast,
// wrapping round the reef and into the pass. Returns the wave's travel coordinate
// (metres), its gradient and, when requested, its symmetric Hessian.
export function oceanWrap(settings, dx, dz, x, z, out = {}, curvature = false) {
  const ocean = settings.ocean, a = dx * x + dz * z;
  if (curvature) out.hxx = out.hxz = out.hzz = 0;
  if (!ocean || !(ocean.r1 > ocean.r0)) { out.s = a; out.gx = dx; out.gz = dz; return out; }
  const qx = x - ocean.x, qz = z - ocean.z;
  const r = Math.sqrt(qx * qx + qz * qz + 1); // smooth radial coordinate at the centre
  if (r >= ocean.r1 + WRAP_OUTER) { out.s = a; out.gx = dx; out.gz = dz; return out; }
  const t = Math.max(0, (r - (ocean.r1 - WRAP_INNER)) / WRAP_SPAN), tt = t * (1 - t);
  // The quintic blend makes the direction and curvature continuous at each edge.
  const b = WRAP_STRENGTH * (1 - t * t * t * (10 + t * (6 * t - 15)));
  const db = -30 * WRAP_STRENGTH * tt * tt / WRAP_SPAN;
  // Limit the phase correction where the circular and incoming wavefronts are
  // far apart. Blending their full separation can squeeze the back of the reef
  // into short, steep waves that overturn the surface.
  const h = dx * qx + dz * qz + r, f = h / WRAP_REACH, inverse = 1 / Math.sqrt(1 + f * f);
  const bend = h * inverse, bendRate = inverse * inverse * inverse;
  const rx = qx / r, rz = qz / r, radial = -b * bendRate - bend * db;
  out.s = a - bend * b; out.gx = (1 - b * bendRate) * dx + radial * rx; out.gz = (1 - b * bendRate) * dz + radial * rz;
  if (curvature) {
    const ddb = -60 * WRAP_STRENGTH * tt * (1 - 2 * t) / (WRAP_SPAN * WRAP_SPAN);
    const tangent = radial / r, along = -bend * ddb - tangent, mixed = -db * bendRate;
    const curve = 3 * b * f * inverse * inverse * bendRate / WRAP_REACH, ux = dx + rx, uz = dz + rz;
    out.hxx = tangent + along * rx * rx + 2 * mixed * rx * ux + curve * ux * ux;
    out.hxz = along * rx * rz + mixed * (rx * uz + rz * ux) + curve * ux * uz;
    out.hzz = tangent + along * rz * rz + 2 * mixed * rz * uz + curve * uz * uz;
  }
  return out;
}
const wrapTmp = {}, exposureTmp = {};

// Evaluate a Lagrangian parameter point, including analytic surface derivatives.
// Reuse `out` for frequent calls. The shelter function is independent of camera
// position so a camera move cannot change the water supporting a vessel.
export function evaluateWater(waves, settings, x, z, time, out = {}) {
  const scale = Math.max(.25, finite(settings.scale, 1));
  const sx = x - settings.shelterX, sz = z - settings.shelterZ;
  const distance = Math.hypot(sx, sz);
  const q = clamp((distance - 45 * scale) / (165 * scale), 0, 1);
  const shelter = .22 + .78 * q * q * (3 - 2 * q);
  const rate = q > 0 && q < 1 && distance > 0 ? .78 * 6 * q * (1 - q) / (165 * scale * distance) : 0;
  const shelterX = rate * sx, shelterZ = rate * sz;
  const { value: exposure, dx: exposureX, dz: exposureZ } = oceanExposure(settings, x, z, exposureTmp);
  let px = x, pz = z, height = 0, jxx = 1, jxz = 0, jzx = 0, jzz = 1, dyx = 0, dyz = 0;
  let vx = 0, vz = 0, vy = 0;
  for (const wave of waves) {
    const f = wave.ocean ? exposure : shelter, fx = wave.ocean ? exposureX : shelterX, fz = wave.ocean ? exposureZ : shelterZ;
    if (f <= 0 || wave.amp <= 0) continue;
    const chop = wave.ocean ? waves.oceanChop ?? waves.chop : waves.chop;
    /* a wave may carry its own running phase, so a sea whose wavelength changes over time never jumps or races */
    let wdx = wave.dx, wdz = wave.dz, along = wdx * x + wdz * z;
    if (wave.ocean) {
      oceanWrap(settings, wave.dx, wave.dz, x, z, wrapTmp, true);
      along = wrapTmp.s; wdx = wrapTmp.gx; wdz = wrapTmp.gz;
    }
    const phase = wave.k * along - (Number.isFinite(wave.ph) ? wave.ph : wave.om * time);
    const sin = Math.sin(phase), cos = Math.cos(phase), amp = wave.amp * f;
    const ax = wave.amp * fx, az = wave.amp * fz;
    const dx = ax * cos - amp * wave.k * wdx * sin;
    const dz = az * cos - amp * wave.k * wdz * sin;
    const horizontal = chop * amp * cos;
    px += horizontal * wdx; pz += horizontal * wdz; height += amp * sin;
    jxx += chop * wdx * dx; jxz += chop * wdx * dz;
    jzx += chop * wdz * dx; jzz += chop * wdz * dz;
    if (wave.ocean) {
      jxx += horizontal * wrapTmp.hxx; jxz += horizontal * wrapTmp.hxz;
      jzx += horizontal * wrapTmp.hxz; jzz += horizontal * wrapTmp.hzz;
    }
    dyx += ax * sin + amp * wave.k * wdx * cos;
    dyz += az * sin + amp * wave.k * wdz * cos;
    vx += chop * wdx * amp * wave.om * sin;
    vz += chop * wdz * amp * wave.om * sin; vy -= amp * wave.om * cos;
  }
  const king = settings.king;
  if (king?.on && king.A > 0) {
    const dx = king.d[0], dz = king.d[1], along = x * dx + z * dz - king.pos;
    const width = along > 0 ? 11 : 24;
    const h = king.A * Math.exp(-along * along / (width * width));
    const slope = h * -2 * along / (width * width);
    const kingChop = Math.min(.35, .15 / (king.A * KING_SLOPE));
    px += dx * h * kingChop; pz += dz * h * kingChop; height += h;
    jxx += dx * dx * slope * kingChop; jxz += dx * dz * slope * kingChop;
    jzx += dz * dx * slope * kingChop; jzz += dz * dz * slope * kingChop;
    dyx += dx * slope; dyz += dz * slope;
    const speed = finite(king.c, 11);
    vx -= dx * speed * slope * kingChop; vz -= dz * speed * slope * kingChop; vy -= speed * slope;
  }
  const determinant = jxx * jzz - jxz * jzx;
  const slopeX = (dyx * jzz - dyz * jzx) / determinant;
  const slopeZ = (dyz * jxx - dyx * jxz) / determinant;
  out.x = px; out.z = pz; out.height = height;
  out.jxx = jxx; out.jxz = jxz; out.jzx = jzx; out.jzz = jzz;
  out.dyx = dyx; out.dyz = dyz; out.determinant = determinant;
  out.slopeX = slopeX; out.slopeZ = slopeZ; out.velocityY = vy - slopeX * vx - slopeZ * vz;
  return out;
}

// A Gerstner surface moves horizontally: sampling its height at world X/Z
// therefore requires inversion, not just evaluating sine waves at that point.
// `tolerance` is how closely (metres) the moved surface point must land on x/z; looks need far less than the tests do.
export function sampleWater(waves, settings, x, z, time, out = {}, tolerance = 1e-7) {
  let qx = x, qz = z;
  for (let i = 0; i < 5; i++) {
    evaluateWater(waves, settings, qx, qz, time, out);
    const ex = out.x - x, ez = out.z - z;
    if (Math.abs(ex) + Math.abs(ez) < tolerance) return out;
    qx -= (out.jzz * ex - out.jxz * ez) / out.determinant;
    qz -= (out.jxx * ez - out.jzx * ex) / out.determinant;
  }
  evaluateWater(waves, settings, qx, qz, time, out);
  return out;
}

// Exact damped-spring step for a target held over this interval. Unlike Euler
// integration, its damping and stability do not depend on the display rate.
export function stepDampedSpring(state, position, velocity, target, omega, damping, dt) {
  if (!(dt > 0) || !Number.isFinite(dt)) return;
  let x = state[position] - target, v = state[velocity];
  if (!Number.isFinite(x + v + target + omega + damping)) { state[position] = finite(target, 0); state[velocity] = 0; return; }
  if (omega <= 0) { state[position] += v * dt; return; }
  damping = Math.max(0, damping);
  const decay = Math.exp(-damping * omega * dt);
  if (damping < 1 - 1e-5) {
    const frequency = omega * Math.sqrt(1 - damping * damping), phase = frequency * dt;
    const sin = Math.sin(phase) / frequency, cos = Math.cos(phase);
    state[position] = target + decay * (x * cos + (v + damping * omega * x) * sin);
    state[velocity] = decay * (v * cos - (damping * omega * v + omega * omega * x) * sin);
  } else if (damping <= 1 + 1e-5) {
    const b = v + omega * x;
    state[position] = target + decay * (x + b * dt);
    state[velocity] = decay * (v - omega * b * dt);
  } else {
    const d = omega * Math.sqrt(damping * damping - 1), r1 = -damping * omega + d, r2 = -damping * omega - d;
    const a = (v - r2 * x) / (r1 - r2), b = x - a, ea = a * Math.exp(r1 * dt), eb = b * Math.exp(r2 * dt);
    state[position] = target + ea + eb; state[velocity] = r1 * ea + r2 * eb;
  }
}

export function runningWashStrength(speed, length) {
  // Froude similarity gives the larger hull less wave-making at the same speed.
  const equivalentSpeed = speed * Math.sqrt(50 / length);
  return clamp((equivalentSpeed - 1.4) / 6.4, 0, 1) ** 1.6;
}

export function foamParameters(dt) {
  const elapsed = Math.max(0, finite(dt, 0));
  const decay = Math.pow(.5, elapsed / .3);
  return { decay, stampWeight: 1 - decay, spread: Math.min(.24, 6 * elapsed) };
}

export function waterQuality(coarse, low) {
  return {
    segments: low ? (coarse ? 192 : 256) : (coarse ? 256 : 384),
    rippleOctaves: low ? 4 : coarse ? 6 : 9,
    wakeStride: low ? 2 : 1,
    foamDetail: low ? 0 : 1,
    foamResolution: coarse ? 256 : 512
  };
}

// The same coefficients and derivatives as evaluateWater(). uT is declared by
// each consuming shader. Both vertex displacement and fragment normals use this
// function; small lighting-only ripples are added separately by the fragment shader.
export const WATER_GLSL = `
uniform vec4 uW[${WAVE_COUNT}];uniform float uPh[${WAVE_COUNT}],uChop,uOceanChop,uOceanInnerScale,uOceanFarGain;
uniform vec3 uSlip;uniform vec4 uKing,uOcean;uniform vec2 uNorthOcean;
vec3 waterShelter(vec2 p){
  vec2 d=p-uSlip.xy;float r=length(d),s=max(.25,uSlip.z),t=clamp((r-45.*s)/(165.*s),0.,1.);
  float a=.22+.78*t*t*(3.-2.*t),v=(t>0.&&t<1.&&r>0.)?.78*6.*t*(1.-t)/(165.*s*r):0.;
  return vec3(a,d*v);
}
vec3 waterOcean(vec2 p){
  if(uOcean.w<=uOcean.z)return vec3(0.);
  vec3 north=vec3(0.);
  float nSpan=uNorthOcean.y-uNorthOcean.x;
  if(nSpan>0.&&-p.y>uNorthOcean.x){
    float t=clamp((-p.y-uNorthOcean.x)/nSpan,0.,1.);
    north=vec3(t*t*(3.-2.*t),0.,-6.*t*(1.-t)/nSpan);
  }
  vec2 d=p-uOcean.xy;float r=length(d);
  if(r<=uOcean.z)return north;
  float innerScale=clamp(uOceanInnerScale,0.,1.);
  float start=uOcean.z,span=uOcean.w-uOcean.z,base=0.,gain=innerScale;
  if(r>=uOcean.w+${FAR_OCEAN_START}.){
    start=uOcean.w+${FAR_OCEAN_START}.;span=${FAR_OCEAN_SPAN}.;
    base=1.+${OFFSHORE_HEIGHT_GAIN};gain=clamp(uOceanFarGain,0.,${MISSION_FAR_OCEAN_GAIN.toFixed(1)});
  }else if(r>=uOcean.w+${INNER_OCEAN_RECOVERY_SPAN}.){
    start=uOcean.w+${WRAP_OUTER}.;span=${OFFSHORE_GROWTH_SPAN}.;
    base=1.;gain=${OFFSHORE_HEIGHT_GAIN};
  }else if(r>=uOcean.w){
    start=uOcean.w;span=${INNER_OCEAN_RECOVERY_SPAN}.;
    base=innerScale;gain=1.-innerScale;
  }
  float t=clamp((r-start)/span,0.,1.);
  float rate=r>0.?gain*6.*t*(1.-t)/(span*r):0.;
  float exposed=base+gain*t*t*(3.-2.*t);
  return exposed>north.x?vec3(exposed,d*rate):north;
}
/* Match the travel coordinate, direction and curvature from oceanWrap() above. */
vec3 oceanWrap(vec2 p,vec2 d,out vec3 curvature){
  curvature=vec3(0.);float a=dot(d,p);if(uOcean.w<=uOcean.z)return vec3(a,d);
  vec2 q=p-uOcean.xy;float r=sqrt(dot(q,q)+1.);if(r>=uOcean.w+${WRAP_OUTER}.)return vec3(a,d);
  float t=max(0.,(r-(uOcean.w-${WRAP_INNER}.))/${WRAP_SPAN}.),tt=t*(1.-t);
  float b=${WRAP_STRENGTH}*(1.-t*t*t*(10.+t*(6.*t-15.))),db=-30.*${WRAP_STRENGTH}*tt*tt/${WRAP_SPAN}.;
  float h=dot(d,q)+r,f=h/${WRAP_REACH}.,inv=inversesqrt(1.+f*f),bend=h*inv,bendRate=inv*inv*inv;
  float radial=-b*bendRate-bend*db;vec2 rh=q/r,u=d+rh;
  float ddb=-60.*${WRAP_STRENGTH}*tt*(1.-2.*t)/(${WRAP_SPAN}.*${WRAP_SPAN}.);
  float tangent=radial/r,along=-bend*ddb-tangent,mixed=-db*bendRate,curve=3.*b*f*inv*inv*bendRate/${WRAP_REACH}.;
  curvature=vec3(tangent,0.,tangent)+along*vec3(rh.x*rh.x,rh.x*rh.y,rh.y*rh.y)
    +mixed*vec3(2.*rh.x*u.x,rh.x*u.y+rh.y*u.x,2.*rh.y*u.y)+curve*vec3(u.x*u.x,u.x*u.y,u.y*u.y);
  return vec3(a-bend*b,(1.-b*bendRate)*d+radial*rh);
}
vec3 oceanWrap(vec2 p,vec2 d){vec3 curvature;return oceanWrap(p,d,curvature);}
void waterSurface(vec2 p,out vec3 o,out vec3 tx,out vec3 tz){
  vec3 sh=waterShelter(p),oc=waterOcean(p);o=vec3(p.x,0.,p.y);tx=vec3(1.,0.,0.);tz=vec3(0.,0.,1.);
  for(int i=0;i<${WAVE_COUNT};i++){
    vec3 f=i>=${OCEAN_WAVE}?oc:sh;
    float amplitude=uW[i].w;if(f.x<=0.||amplitude<=0.)continue;
    vec2 d=uW[i].xy;float al=dot(d,p);vec3 curvature=vec3(0.);
    if(i>=${OCEAN_WAVE}){vec3 ow=oceanWrap(p,d,curvature);al=ow.x;d=ow.yz;}
    float chop=i>=${OCEAN_WAVE}?uOceanChop:uChop;
    float k=uW[i].z,a=amplitude*f.x,ph=k*al-uPh[i],s=sin(ph),c=cos(ph),horizontal=chop*a*c;
    vec2 da=amplitude*f.yz,dd=da*c-a*k*d*s,dy=da*s+a*k*d*c;
    o.xz+=horizontal*d;o.y+=a*s;
    tx+=vec3(chop*d.x*dd.x,dy.x,chop*d.y*dd.x);
    tz+=vec3(chop*d.x*dd.y,dy.y,chop*d.y*dd.y);
    if(i>=${OCEAN_WAVE}){
      tx.xz+=horizontal*curvature.xy;
      tz.xz+=horizontal*curvature.yz;
    }
  }
  if(uKing.w>0.){
    float x=dot(p,uKing.xy)-uKing.z,w=x>0.?11.:24.,h=uKing.w*exp(-x*x/(w*w)),s=h*(-2.*x/(w*w));
    float q=min(.35,.15/(uKing.w*${KING_SLOPE.toPrecision(16)}));vec2 d=uKing.xy;
    o.y+=h;o.xz+=d*h*q;
    tx+=vec3(d.x*d.x*s*q,d.x*s,d.y*d.x*s*q);
    tz+=vec3(d.x*d.y*s*q,d.y*s,d.y*d.y*s*q);
  }
}
`;
