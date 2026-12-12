// Keep surveyed waterfront stations fixed and shorten the fictional reaches.
export const NORTH_SHIFT = 280;
export const NORTH_BASIN_SHIFT = 260;
export const SOUTH_SHIFT = 150;
export const northY = y => y + NORTH_SHIFT;
export const northBasinY = y => y + NORTH_BASIN_SHIFT;
export const southY = y => y - SOUTH_SHIFT;

export function northRiverY(y) {
  if (y >= -300) return y;
  if (y <= -780) return northBasinY(y);
  return -300 + (y + 300) * (480 - NORTH_BASIN_SHIFT) / 480;
}
