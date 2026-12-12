import { EAST_CUT_COURSE, WEST_CUT_COURSE, BASIN_TURN, basinBerth, townBerth } from './harbour-inlets.js?v=20261212-fort-lauderdale-docks';
import { measureCourse, coursePoint, coursePose, courseProgress } from './harbour-course.js?v=20261212-compact-harbour';

const eastCourse = measureCourse(EAST_CUT_COURSE);
const westCourse = measureCourse(WEST_CUT_COURSE);
const gateFinish = courseProgress(eastCourse, ...BASIN_TURN);
const eastStations = [.14, .29, .48, .65, .83, 1].map(fraction => fraction * gateFinish);
const westStations = [.24, .51, .77, 1].map(fraction => fraction * westCourse.length);
const speedLimit = 6;

export function harbourCanalRun(length, beam, west = false) {
  const course = west ? westCourse : eastCourse;
  const stations = west ? westStations : eastStations;
  const small = Math.max(0, Math.min(1, (138.8 - length) / 88.8));
  const [x, y, heading] = coursePose(course, 0);
  const gates = stations.map((station, index) => {
    const [gx, gy, angle] = coursePose(course, station);
    const halfWidth = (west || index % 2 === 0 ? 22 : 20) - 11 * small;
    return [gx, gy, halfWidth, angle];
  });
  const common = { course, stations, start: [x, y, heading * 180 / Math.PI],
    gates, distance: stations.at(-1), speedLimit };
  const basin = west ? townBerth(length, beam) : basinBerth(length, beam);
  const route = [gates.at(-1).slice(0, 2), ...basin.approach, [basin.slip.x, basin.slip.y]];
  return {
    ...common, ...basin, basinDistance: measureCourse(route).length,
    name: west ? 'Town landing' : 'Canal run',
    sub: west
      ? 'Follow the west inlet to the town quay, then come alongside and make fast.'
      : 'Follow the east S-bend to the owner’s marina. Turn in the basin, then berth stern-to.'
  };
}

export function harbourCanalGuide(route, index, x, y) {
  const [gx, gy, , heading] = route.gates[index];
  const station = route.stations[index];
  const current = courseProgress(route.course, x, y);
  const past = current >= station - 3 && (x - gx) * Math.cos(heading) + (y - gy) * Math.sin(heading) > 0;
  return coursePoint(route.course, past ? station - 18 : Math.min(station, current + 27));
}
