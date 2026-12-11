// Deckhouse stations and half-widths are expressed on the shared 50 m hull.
// Length and beam are applied independently when the model is placed.
const STANDARD_PROPORTIONS = {
  super: {
    rise: 1, breadth: 1, camera: { wing: .061, bridge: .117 },
    houses: [
      { aft: -13.7, fore: 12.8, half: 3.25, radius: 2.50 },
      { aft: -9.7, fore: 8.45, half: 2.53, radius: 2.16 },
      { aft: -3.5, fore: 5.55, half: 1.92, radius: 1.58 }
    ],
    mast: { foot: .30, top: -.85, height: 12.15, dome: .58 },
    pool: { aft: -21.2, length: 2.65, half: .97 }
  },
  ls: {
    rise: .79, breadth: 1.02, camera: { wing: .047, bridge: .102 },
    houses: [
      { aft: -16.1, fore: 13.45, half: 3.38, radius: 2.65 },
      { aft: -11.35, fore: 8.30, half: 2.71, radius: 2.00 },
      { aft: -6.15, fore: 4.75, half: 2.05, radius: 1.55 }
    ],
    mast: { foot: -1.05, top: -2.05, height: 12.15, dome: .73 },
    pool: { aft: -21.75, length: 2.86, half: 1.04 }
  },
  standard102: {
    rise: .64, breadth: 1.04, camera: { wing: .024, bridge: .074 },
    houses: [
      { aft: -16.8, fore: 11.35, half: 3.52, radius: 2.75 },
      { aft: -13.10, fore: 7.25, half: 2.81, radius: 2.34 },
      { aft: -8.70, fore: 3.30, half: 2.15, radius: 1.90 }
    ],
    mast: { foot: -3.30, top: -4.30, height: 12.30, dome: .86 },
    pool: { aft: -22.15, length: 3.05, half: 1.10 }
  }
};

export function standardYachtProportions(shipId) {
  return STANDARD_PROPORTIONS[shipId];
}

export function standardUpperHeight(height, sheer, proportions) {
  const deck = 3.38 + sheer;
  return deck + (height - deck) * proportions.rise;
}
