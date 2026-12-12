// Each deck plan lists aft end, forward end, half-width and corner radius in
// the 50 m hull template. The hull and main deck use the vessel's own dimensions.
const STANDARD_PROPORTIONS = {
  super: { aftQuarterFairleads: true, rise: 1, breadth: 1, decks: [
    [-13.1, 12, 3.38, 2.32],
    [-8.1, 7.9, 2.67, 2.16]
  ] },
  ls: { aftQuarterFairleads: true, rise: .79, breadth: 1.02, decks: [
    [-15.8, 13.4, 3.39, 2.32],
    [-11.5, 10.2, 2.76, 2.13],
    [-4.2, 5, 2.02, 1.72]
  ] },
  standard102: { aftQuarterFairleads: true, rise: .64, breadth: 1.04, decks: [
    [-17.8, 15, 3.39, 2.5],
    [-14.6, 11.7, 2.76, 2.21],
    [-9.2, 7.6, 2.12, 1.9]
  ] }
};

export function standardYachtProportions(shipId) {
  return STANDARD_PROPORTIONS[shipId];
}

export function standardUpperHeight(height, sheer, proportions) {
  const deck = 3.38 + sheer;
  return deck + (height - deck) * proportions.rise;
}
