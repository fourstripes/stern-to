// Chainage along a harbour fairway in world metres, with x east and y south.
export function measureCourse(points) {
  let length = 0;
  const segments = [];
  for (let i = 1; i < points.length; i++) {
    const [x, y] = points[i - 1];
    const dx = points[i][0] - x, dy = points[i][1] - y;
    const run = Math.hypot(dx, dy);
    if (!run) continue;
    segments.push({ x, y, dx, dy, run, start: length });
    length += run;
  }
  return { segments, length };
}

export function coursePoint({ segments, length }, station) {
  const along = Math.max(0, Math.min(station, length));
  const segment = segments.find(({ start, run }) => along <= start + run) ?? segments.at(-1);
  const fraction = (along - segment.start) / segment.run;
  return [segment.x + segment.dx * fraction, segment.y + segment.dy * fraction];
}

export function coursePose(course, station) {
  const [ax, ay] = coursePoint(course, station - 4);
  const [bx, by] = coursePoint(course, station + 4);
  return [...coursePoint(course, station), Math.atan2(by - ay, bx - ax)];
}

export function courseProgress({ segments }, x, y) {
  let best = Infinity, along = 0;
  for (const segment of segments) {
    const { x: ax, y: ay, dx, dy, run, start } = segment;
    const portion = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / run ** 2));
    const error = (x - ax - portion * dx) ** 2 + (y - ay - portion * dy) ** 2;
    if (error < best) {
      best = error;
      along = start + portion * run;
    }
  }
  return along;
}
