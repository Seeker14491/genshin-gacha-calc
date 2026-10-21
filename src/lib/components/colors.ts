// One hue family per objective (PLAN.md §4.3); phase 4 extends this to milestone lightness steps and
// checks it against color-blind simulations.
const HUES = [250, 28, 150, 305, 85, 200, 345, 120, 55, 275];

export const objectiveHue = (index: number) => HUES[index % HUES.length];
