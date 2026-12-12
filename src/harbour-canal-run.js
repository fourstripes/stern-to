import { EAST_CUT_COURSE, WEST_CUT_COURSE, basinBerth, townBerth } from './harbour-inlets.js?v=20261212-berth-guidance';
import { measureCourse, coursePoint, coursePose, courseProgress } from './harbour-course.js?v=20261212-compact-harbour';

const eastCourse = measureCourse(EAST_CUT_COURSE);
const westCourse = measureCourse(WEST_CUT_COURSE);
export function harbourCanalRun(length, beam, west = false) {
  const course = west ? westCourse : eastCourse;
  const [x, y, heading] = coursePose(course, 0);
  const basin = west ? townBerth(length, beam) : basinBerth(length, beam);
  const end = west ? courseProgress(course, ...basin.approach[0]) : course.length;
  const route = [coursePoint(course, end), ...basin.approach, [basin.slip.x, basin.slip.y]];
  return {
    ...basin, start: [x, y, heading * 180 / Math.PI], distance: end + measureCourse(route).length,
    name: west ? 'Town landing' : 'Canal run',
    sub: west
      ? 'Follow the inlet to the marked berth and come alongside.'
      : 'Follow the canal and back into the marked slip.'
  };
}
