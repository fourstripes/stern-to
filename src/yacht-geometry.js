// Slice all requested elevations in one triangle pass. Each section still
// uses the exported hull so running foam and deck gear follow the visible shell.
export function hullSections(geometries, heights, {fullLength = true} = {}) {
  const slices = heights.map(height => ({height, segments: [], stern: Infinity, bow: -Infinity}));
  const vertices = [0, 0, 0], elevations = [0, 0, 0];
  for (const geometry of geometries) {
    const pos = geometry.getAttribute('position');
    const index = geometry.index;
    const count = index?.count ?? pos.count;
    for (let i = 0; i < count; i += 3) {
      vertices[0] = index ? index.getX(i) : i;
      vertices[1] = index ? index.getX(i + 1) : i + 1;
      vertices[2] = index ? index.getX(i + 2) : i + 2;
      elevations[0] = pos.getY(vertices[0]);
      elevations[1] = pos.getY(vertices[1]);
      elevations[2] = pos.getY(vertices[2]);
      const low = Math.min(elevations[0], elevations[1], elevations[2]);
      const high = Math.max(elevations[0], elevations[1], elevations[2]);

      for (const slice of slices) {
        const {height} = slice;
        if (height < low || height >= high) continue;
        const hits = [];
        for (let j = 0; j < 3; j++) {
          const k = (j + 1) % 3, y0 = elevations[j], y1 = elevations[k];
          if ((y0 <= height) === (y1 <= height)) continue;
          const from = vertices[j], to = vertices[k], t = (height - y0) / (y1 - y0);
          const x0 = pos.getX(from), z0 = pos.getZ(from);
          hits.push([x0 + (pos.getX(to) - x0) * t, z0 + (pos.getZ(to) - z0) * t]);
        }
        if (hits.length !== 2) continue;
        if (hits[0][0] > hits[1][0]) hits.reverse();
        slice.stern = Math.min(slice.stern, hits[0][0]);
        slice.bow = Math.max(slice.bow, hits[1][0]);
        slice.segments.push(hits);
      }
    }
  }
  return slices.map(slice => buildSection(slice, fullLength));
}

export function hullSection(geometries, height, options) {
  return hullSections(geometries, [height], options)[0];
}

function buildSection({segments, stern, bow}, fullLength) {
  if (!(bow > stern) || (fullLength && !(bow > 20 && stern < -20))) {
    throw new Error('The yacht section is incomplete');
  }
  const length = bow - stern;
  function sampleWidths(count) {
    const table = new Float32Array(count), last = count - 1;
    for (const [[xa, za], [xb, zb]] of segments) {
      // A hull edge contributes only to the samples between its two stations.
      const start = Math.floor((xa - stern) / length * last);
      const end = Math.ceil((xb - stern) / length * last);
      for (let i = start; i <= end; i++) {
        const x = stern + i / last * length;
        if (x < xa || x > xb) continue;
        const width = Math.abs(xb === xa ? Math.max(Math.abs(za), Math.abs(zb))
          : za + (zb - za) * (x - xa) / (xb - xa));
        if (width > table[i]) table[i] = width;
      }
    }
    return table;
  }
  const count = Math.ceil(length * 4) + 1;
  const table = sampleWidths(count);
  return {
    bow, stern,
    widths: sampleWidths(64),
    halfWidth(x) {
      if (x < stern || x >= bow) return 0;
      const point = (x - stern) * (count - 1) / length;
      const index = Math.min(count - 2, Math.floor(point));
      return table[index] + (table[index + 1] - table[index]) * (point - index);
    }
  };
}

// Index the same walkable triangles by deck cell, and their edges by station.
// Crew can query either surface without rescanning both sides of the vessel.
export function deckSampler(geometries, includeTriangle = null) {
  const stations = new Map();
  const binAt = value => Math.floor(value / 2);
  const tolerance = 1e-6;
  const empty = [];
  function station(bin) {
    let entry = stations.get(bin);
    if (!entry) {
      entry = { rows: new Map(), edges: [] };
      stations.set(bin, entry);
    }
    return entry;
  }
  for (const geometry of geometries) {
    const pos = geometry.getAttribute('position');
    const index = geometry.index;
    const seenEdges = index ? new Set() : null;
    const count = index?.count ?? pos.count;
    for (let i = 0; i < count; i += 3) {
      const ids = index ? [index.getX(i), index.getX(i + 1), index.getX(i + 2)] : [i, i + 1, i + 2];
      const points = ids.map(id => ({x: pos.getX(id), y: pos.getY(id), z: pos.getZ(id)}));
      const [a,b,c] = points;
      const abx = b.x-a.x, abz = b.z-a.z, acx = c.x-a.x, acz = c.z-a.z;
      const area = abx*acz-abz*acx;
      if (Math.abs(area) < 1e-8 || (includeTriangle && !includeTriangle(points, area))) continue;
      const minX = Math.min(a.x,b.x,c.x), maxX = Math.max(a.x,b.x,c.x);
      const minZ = Math.min(a.z,b.z,c.z), maxZ = Math.max(a.z,b.z,c.z);
      // Keep the same edge tolerance when a triangle straddles a cell boundary.
      const margin = 2 * tolerance * (maxZ - minZ) + 1e-9;
      const triangle = {a, dyB:b.y-a.y, dyC:c.y-a.y, minX, maxX, abx, abz, acx, acz, area};
      for (let column = binAt(minX); column <= binAt(maxX); column++) {
        const {rows} = station(column);
        for (let row = binAt(minZ-margin); row <= binAt(maxZ+margin); row++) {
          let cell = rows.get(row);
          if (!cell) rows.set(row, cell = []);
          cell.push(triangle);
        }
      }
      for (let side = 0; side < 3; side++) {
        const next = (side + 1) % 3, id = ids[side], other = ids[next];
        if (seenEdges) {
          const key = Math.min(id,other) * pos.count + Math.max(id,other);
          if (seenEdges.has(key)) continue;
          seenEdges.add(key);
        }
        const p = points[side], q = points[next];
        const edge = {p, q, minX:Math.min(p.x,q.x), maxX:Math.max(p.x,q.x)};
        for (let column = binAt(edge.minX); column <= binAt(edge.maxX); column++) {
          station(column).edges.push(edge);
        }
      }
    }
  }
  return {
    deckHeight(x,z=0) {
      let height = null;
      for (const {a, dyB, dyC, minX, maxX, abx, abz, acx, acz, area}
        of stations.get(binAt(x))?.rows.get(binAt(z)) ?? empty) {
        if (x < minX || x > maxX) continue;
        const dx = x-a.x, dz = z-a.z;
        const u = (dx*acz-dz*acx)/area, v = (abx*dz-abz*dx)/area;
        if (u < -tolerance || v < -tolerance || u+v > 1+tolerance) continue;
        const y = a.y+u*dyB+v*dyC;
        height = height === null ? y : Math.max(height,y);
      }
      return height;
    },
    deckEdge(x) {
      let width = 0;
      for (const {p, q, minX, maxX} of stations.get(binAt(x))?.edges ?? empty) {
        if (x < minX || x > maxX) continue;
        const z = p.x === q.x ? Math.max(Math.abs(p.z),Math.abs(q.z))
          : Math.abs(p.z+(q.z-p.z)*(x-p.x)/(q.x-p.x));
        width = Math.max(width,z);
      }
      return width;
    },
  };
}

