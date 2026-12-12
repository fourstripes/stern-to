import { EAST_CUT_COURSE, WEST_CUT_COURSE, basinBerth, townBerth } from './harbour-inlets.js?v=20261212-short-harbour';
import { measureCourse, coursePoint, coursePose, courseProgress } from './harbour-course.js?v=20261212-compact-harbour';

const eastCourse = measureCourse(EAST_CUT_COURSE);
const westCourse = measureCourse(WEST_CUT_COURSE);
const eastStart = courseProgress(eastCourse, 0, -270);

export function harbourCanalRun(length, beam, west = false) {
  const course = west ? westCourse : eastCourse;
  const start = west ? 0 : eastStart;
  const [x, y, heading] = coursePose(course, start);
  const basin = west ? townBerth(length, beam) : basinBerth(length, beam);
  const end = west ? courseProgress(course, ...basin.approach[0]) : course.length;
  const route = [coursePoint(course, end), ...basin.approach, [basin.slip.x, basin.slip.y]];
  return {
    ...basin, start: [x, y, heading * 180 / Math.PI], distance: end - start + measureCourse(route).length,
    name: west ? 'Town landing' : 'Canal run',
    sub: west
      ? 'Follow the inlet to the marked berth and come alongside.'
      : 'Follow the canal and back into the marked slip.'
  };
}
