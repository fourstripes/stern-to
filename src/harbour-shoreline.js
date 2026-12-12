// Canal banks and hull collisions use the same convex pieces. Slice only land
// that intersects an inset channel, so surveyed quay faces stay intact.
const EPS = 1e-6;

function box(points) {
  return points.reduce(([left, top, right, bottom], [x, y]) =>
    [Math.min(left, x), Math.min(top, y), Math.max(right, x), Math.max(bottom, y)],
  [Infinity, Infinity, -Infinity, -Infinity]);
}

function edges(points) {
  return points.map(([x, y], i) => {
    const [endX, endY] = points[(i + 1) % points.length];
    const dx = endX - x, dy = endY - y;
    return { x, y, dx, dy, minY: Math.min(y, endY), maxY: Math.max(y, endY) };
  });
}

const cross = (x, y, u, v) => x * v - y * u;
const xAt = ({ x, y, dx, dy }, level) => x + dx * (level - y) / dy;
const between = t => t >= -EPS && t <= 1 + EPS;
function crossingY(a, b) {
  const denom = cross(a.dx, a.dy, b.dx, b.dy);
  if (Math.abs(denom) < EPS) return null;
  const dx = b.x - a.x, dy = b.y - a.y;
  const t = cross(dx, dy, b.dx, b.dy) / denom;
  const u = cross(dx, dy, a.dx, a.dy) / denom;
  return between(t) && between(u) ? a.y + a.dy * t : null;
}

function inside([x, y], ring) {
  return ring.reduce((hit, edge) =>
    edge.minY <= y && edge.maxY > y && xAt(edge, y) > x ? !hit : hit, false);
}

function intersects(a, b) {
  const [left, top, right, bottom] = a.box, [l, t, r, d] = b.box;
  return l < right && r > left && t < bottom && d > top &&
    (a.points.some(p => inside(p, b.edges)) || b.points.some(p => inside(p, a.edges)) ||
     a.edges.some(edge => b.edges.some(other => crossingY(edge, other) !== null)));
}

function slice(ring, y) {
  return ring.filter(edge => y > edge.minY && y < edge.maxY).sort((a, b) => xAt(a, y) - xAt(b, y));
}

const shape = points => ({ points, box: box(points), edges: edges(points) });

export function cutBank(bank, waters) {
  const land = shape(bank), cuts = waters.filter(water => intersects(land, water));
  if (!cuts.length) return [bank];
  const [, top, , bottom] = land.box;
  const shapes = [land, ...cuts], levels = [top, bottom];
  for (const { points } of shapes) {
    for (const [, y] of points) if (y > top && y < bottom) levels.push(y);
  }
  for (let i = 0; i < shapes.length - 1; i++) {
    for (const a of shapes[i].edges) for (const other of shapes.slice(i + 1)) {
      for (const b of other.edges) {
        const y = crossingY(a, b);
        if (y !== null && y > top && y < bottom) levels.push(y);
      }
    }
  }
  levels.sort((a, b) => a - b);
  const result = [];
  let previous = [];
  for (let i = 1; i < levels.length; i++) {
    const y0 = levels[i - 1], y1 = levels[i];
    if (y1 - y0 < EPS) continue;
    const mid = (y1 + y0) / 2, [left, right] = slice(land.edges, mid);
    if (!left || !right) continue;
    const intervals = [{ edge: left, delta: 1 }, { edge: right, delta: -1 }];
    for (const water of cuts) {
      slice(water.edges, mid).forEach((edge, index) => {
        intervals.push({ edge, delta: index % 2 ? 2 : -2 });
      });
    }
    intervals.sort((a, b) => xAt(a.edge, mid) - xAt(b.edge, mid));
    const current = [];
    let balance = 0, boundary;
    for (const { edge, delta } of intervals) {
      const open = balance === 1;
      balance += delta;
      if (!open && balance === 1) boundary = edge;
      if (!open || balance === 1 || xAt(edge, mid) - xAt(boundary, mid) < EPS) continue;
      // Extend an unchanged pair of straight edges through interior scanlines.
      const above = previous.find(piece => piece.left === boundary && piece.right === edge);
      if (above) {
        above.points[2] = [xAt(edge, y1), y1];
        above.points[3] = [xAt(boundary, y1), y1];
        current.push(above);
      } else {
        const points = [[xAt(boundary, y0), y0], [xAt(edge, y0), y0],
          [xAt(edge, y1), y1], [xAt(boundary, y1), y1]];
        result.push(points);
        current.push({ left: boundary, right: edge, points });
      }
    }
    previous = current;
  }
  return result.map(points => points.filter(([x, y], i) => {
    const [u, v] = points[(i + points.length - 1) % points.length];
    return Math.hypot(x - u, y - v) > EPS;
  })).filter(points => points.length >= 3);
}

export function clipBankToCanals(o, polygons) {
  const waters = polygons.map(shape);
  const bank = points => cutBank(points, waters).forEach(o.bank);
  return {
    ...o,
    bank,
    land: (x, y, right, bottom) => bank([[x, y], [right, y], [right, bottom], [x, bottom]])
  };
}

export function waterMask(polygons) {
  const bounds = polygons.map(shape);
  return (x, y) => bounds.some(ring => {
    const [left, top, right, bottom] = ring.box;
    return x >= left && x <= right && y >= top && y <= bottom && inside([x, y], ring.edges);
  });
}

// Cut back undeveloped corners with short quadratic arcs. Radii are tangent
// run-out distances, kept below half either adjacent straight edge.
export function roundedShore(outline, radius) {
  return outline.flatMap(([x, y], i) => {
    const runout = Array.isArray(radius) ? radius[i] : radius;
    if (runout === 0) return [[x, y]];
    const [px, py] = outline[(i + outline.length - 1) % outline.length];
    const [nx, ny] = outline[(i + 1) % outline.length];
    const past = Math.min(.42, runout / Math.hypot(px - x, py - y));
    const next = Math.min(.42, runout / Math.hypot(nx - x, ny - y));
    return Array.from({ length: 5 }, (_, step) => {
      const t = step / 4, lo = (1 - t) ** 2 * past, hi = t ** 2 * next;
      return [x + (px - x) * lo + (nx - x) * hi, y + (py - y) * lo + (ny - y) * hi];
    });
  });
}
