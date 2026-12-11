// Planar surge/sway/yaw dynamics in SI units. Positive y and yaw are starboard.
// The added-mass/Coriolis terms follow the diagonal 3-DOF form of Fossen's
// marine-craft model: https://www.fossen.biz/html/marineCraftModel.html
// These are calibrated game hulls, not measured hydrodynamic derivatives.
const DEG = Math.PI / 180;
const KNOTS_PER_METRE_PER_SECOND = 1.94384;
const IDLE_AHEAD_KNOTS = 6;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
// Identical units in a group share its total thrust, acting at their mean station.
const tunnelArm = (tunnels, nominal) => tunnels?.length
  ? tunnels.reduce((total, [station]) => total + station, 0) / tunnels.length
  : nominal;

export function createVesselPhysics(ship) {
  const lengthScale = ship.L / 50, beamScale = ship.B / 9.4;
  const areaScale = lengthScale ** 2, yawScale = areaScale ** 2;
  const surgeLinear = 3000 * areaScale, vMax = ship.kn / KNOTS_PER_METRE_PER_SECOND, thrustAtTop = .6 * ship.kW * 1e3 / vMax;
  const thrustFade = Math.max(0, (ship.tA - thrustAtTop) / vMax);
  const surgeQuadratic = (2 * thrustAtTop - surgeLinear * vMax) / (vMax * vMax);
  // Sustained sternway piles up water against the broad transom. Fit the
  // extra drag at full astern and ease it in beyond harbour speeds so the
  // screws retain their bite at low speed and when braking from headway.
  const sternway = (ship.asternKnots ?? ship.kn * .55) / KNOTS_PER_METRE_PER_SECOND;
  const sternWaveStart = sternway * .68;
  const sternWaveDrag = Math.max(0, 2 * (ship.tS - thrustFade * sternway)
    - (surgeLinear + surgeQuadratic * sternway) * sternway) / (sternway - sternWaveStart) ** 2;
  // Solve for the shaft speed where both idle-ahead propellers balance hull drag.
  const idleSpeed = IDLE_AHEAD_KNOTS / KNOTS_PER_METRE_PER_SECOND;
  const idleDrag = (surgeLinear + surgeQuadratic * idleSpeed) * idleSpeed;
  const idleThrustLoss = thrustFade * idleSpeed;
  const idleAheadShaft = (idleThrustLoss + Math.sqrt(idleThrustLoss ** 2 + 2 * ship.tA * idleDrag)) / (2 * ship.tA);
  return Object.freeze({
    mass: ship.m, length: ship.L, beam: ship.B,
    // Larger shafts and tunnel jets take longer to build and shed thrust.
    thrustResponse: lengthScale ** -.4,
    mx: 1.17 * ship.m, my: 1.6 * ship.m,
    iz: 1.45e8 * (ship.m / 5e5) * areaScale, // a big, heavy hull: slow to start a turn and slow to stop one
    thrustAhead: ship.tA, thrustAstern: ship.tS, idleAheadShaft,
    propArm: ship.propArm ?? 3.2 * beamScale,
    propAlong: ship.propAlong ?? -24.1 * lengthScale,
    propHandedness: ship.propHandedness ?? 1, // +1 outward over top, -1 inward over top
    propWalkScale: ship.propWalkScale ?? 1,
    thrusterForce: ship.thr, thrusterArm: tunnelArm(ship.tunnels?.bow, ship.bowThrusterArm ?? 20 * lengthScale),
    sternThrusterForce: ship.sternThr ?? 0,
    sternThrusterArm: tunnelArm(ship.tunnels?.stern, ship.sternThrusterArm ?? -21 * lengthScale),
    surgeLinear,
    // Propeller thrust falls away as the boat gathers way (T = T0 n|n| - k |n| u). k and the quadratic hull drag are
    // fitted so that, at full power and the rated top speed, thrust times speed is a realistic 60% of the engines'
    // shaft power. Bollard (standing) thrust, which is what you feel alongside, is unchanged.
    thrustFade, surgeQuadratic, sternWaveStart, sternWaveDrag,
    swayLinear: 20000 * areaScale, swayQuadratic: 72000 * areaScale,
    yawLinear: 4e6 * yawScale, yawQuadratic: 1.6e8 * yawScale * lengthScale,
    yawSurge: 1.5e6 * yawScale,
    rudderLimitDeg: ship.rudderLimitDeg ?? Infinity,
    rudderArm: ship.rudderArm ?? -23 * lengthScale, rudderCoefficient: 6000 * areaScale
  });
}

export function propellerThrust(model, rpm, axialFlow) {
  const bollard = rpm >= 0 ? model.thrustAhead : -model.thrustAstern;
  return bollard * rpm * rpm - model.thrustFade * Math.abs(rpm) * axialFlow;
}

export function vesselForces(model, state) {
  const { u, v, r } = state;
  // Each screw sees a different axial flow during a turn. Thrust falls as
  // local flow builds in the direction of thrust, and rises when braking.
  const sternWaveSpeed = Math.max(0, -u - model.sternWaveStart);
  let X = -model.surgeLinear * u - model.surgeQuadratic * u * Math.abs(u)
    + model.sternWaveDrag * sternWaveSpeed ** 2;
  let Y = -model.swayLinear * v - model.swayQuadratic * v * Math.abs(v);
  let N = -model.yawLinear * r - model.yawQuadratic * r * Math.abs(r)
    - model.yawSurge * Math.abs(u) * r;

  const delta = clamp(state.rud, -model.rudderLimitDeg, model.rudderLimitDeg) * DEG;
  const sin = Math.sin(delta), cos = Math.cos(delta);
  const lateralFlow = v + model.rudderArm * r;
  const rudderCoefficient = model.rudderCoefficient * .5;
  for (let i = 0; i < 2; i++) {
    const side = i === 0 ? -1 : 1, offset = side * model.propArm;
    const rpm = state.rpm[i], localSurge = u - offset * r;
    const thrust = propellerThrust(model, rpm, localSurge);

    // Reverse gear produces mirrored transverse thrust. Screw handedness sets
    // its direction, and the extra bite at rest fades as flow builds.
    let walk = 0;
    if (rpm < 0) {
      const flow = Math.min(1, Math.hypot(localSurge, lateralFlow) / 1.5);
      const walkRatio = .045 + .075 * (1 - flow * flow * (3 - 2 * flow));
      const headwayFade = clamp(1 - Math.max(0, localSurge) / 3, .2, 1);
      walk = -side * model.propHandedness * model.propWalkScale * walkRatio * Math.max(-thrust, 0) * headwayFade;
    }

    // Only the ahead jet reaches its rudder. Resolve the force normal to the
    // blade, including its axial drag and the yaw moment from its offset.
    const wash = rpm > 0 ? .45 * Math.max(thrust, 0) / rudderCoefficient : 0;
    const flowSquared = localSurge * Math.abs(localSurge) + wash;
    const axialFlow = Math.sign(flowSquared) * Math.sqrt(Math.abs(flowSquared));
    const normalForce = -rudderCoefficient * Math.abs(axialFlow)
      * (axialFlow * sin + lateralFlow * cos);
    const axialForce = thrust + normalForce * sin;
    const lateralForce = walk + normalForce * cos;
    X += axialForce;
    Y += lateralForce;
    N += model.rudderArm * lateralForce - offset * axialForce;
  }

  const tunnelAuthority = clamp(1 - Math.abs(u) / 4, 0, 1);
  const bowThrust = state.thrAct * model.thrusterForce * tunnelAuthority;
  const sternThrust = (state.sternThrAct ?? 0) * model.sternThrusterForce * tunnelAuthority;
  Y += bowThrust + sternThrust;
  N += model.thrusterArm * bowThrust + model.sternThrusterArm * sternThrust;
  return { X, Y, N };
}

export function bodyAcceleration(model, velocity, forces) {
  const { u, v, r } = velocity;
  // All three coupling terms are required. Their combined kinetic power is
  // zero even when surge and sway added masses differ.
  return {
    u: (forces.X + model.my * v * r) / model.mx,
    v: (forces.Y - model.mx * u * r) / model.my,
    r: (forces.N + (model.mx - model.my) * u * v) / model.iz
  };
}

export function resolveContact(model, velocity, contact) {
  const { a, b, nx, ny, otherU = 0, otherV = 0, restitution = .15, friction = .25 } = contact;
  const { u, v, r } = velocity;
  const relativeU = u - r * b - otherU, relativeV = v + r * a - otherV;
  const normalSpeed = relativeU * nx + relativeV * ny;
  if (normalSpeed >= 0) return { u, v, r, impact: 0, normalImpulse: 0, tangentImpulse: 0 };

  const tx = -ny, ty = nx;
  const normalArm = a * ny - b * nx, tangentArm = a * ty - b * tx;
  const tangentSpeed = relativeU * tx + relativeV * ty;
  // The contact inverse-mass matrix couples normal and tangential impulses.
  // Solve both together to preserve the separating speed after applying friction.
  const normalResponse = nx * nx / model.mx + ny * ny / model.my + normalArm ** 2 / model.iz;
  const tangentResponse = tx * tx / model.mx + ty * ty / model.my + tangentArm ** 2 / model.iz;
  const crossResponse = nx * tx / model.mx + ny * ty / model.my + normalArm * tangentArm / model.iz;
  const normalChange = -(1 + restitution) * normalSpeed;
  const determinant = normalResponse * tangentResponse - crossResponse ** 2;
  let normalImpulse = (tangentResponse * normalChange + crossResponse * tangentSpeed) / determinant;
  let tangentImpulse = -(normalResponse * tangentSpeed + crossResponse * normalChange) / determinant;
  // Stick if the required impulse fits inside the friction cone. Otherwise
  // slide along its limit and keep the same normal separation target.
  if (Math.abs(tangentImpulse) > friction * normalImpulse) {
    const ratio = Math.sign(tangentImpulse) * friction;
    normalImpulse = normalChange / (normalResponse + crossResponse * ratio);
    tangentImpulse = normalImpulse * ratio;
  }
  return {
    u: u + (normalImpulse * nx + tangentImpulse * tx) / model.mx,
    v: v + (normalImpulse * ny + tangentImpulse * ty) / model.my,
    r: r + (normalImpulse * normalArm + tangentImpulse * tangentArm) / model.iz,
    impact: -normalSpeed, normalImpulse, tangentImpulse
  };
}
