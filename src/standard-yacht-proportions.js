// Main deck, waterline and beam stay tied to the yacht's physical dimensions.
// Larger yachts gain deck volume and headroom without scaling every tier up
// in proportion to length.
const STANDARD_PROPORTIONS = {
  super: Object.freeze({ rise: 1, breadth: 1 }),
  ls: Object.freeze({ rise: .79, breadth: 1.02 }),
  standard102: Object.freeze({ rise: .64, breadth: 1.04 })
};

export function standardYachtProportions(shipId) {
  return STANDARD_PROPORTIONS[shipId];
}

export function standardUpperHeight(height, sheer, proportions) {
  const deck = 3.38 + sheer;
  return deck + (height - deck) * proportions.rise;
}
