// Every game-mechanics number the engine uses. The Methodology page renders from this module, so
// the docs cannot drift from the code. Sources and derivations: PLAN.md §1 and research/.

/** Bump whenever a number below changes; results and share links record it. */
export const MODEL_VERSION = '2026.10.21-1';

export type Banner = 'character' | 'weapon';

/** 5★ rate on the k-th pull since the last 5★: `min(1, base + step·max(0, k − softStart + 1))`, 1 at `hard`. */
export interface PityCurve {
	base: number;
	softStart: number;
	step: number;
	hard: number;
}

/**
 * Community-standard model (genshin-wishes / HoYoLAB statistical model, 24M wishes; Fandom "Wish").
 * The character rate reaches 100% at pull 90; the weapon rate reaches 100% at pull 77 (before the
 * official hard pity of 80).
 */
export const PITY: Readonly<Record<Banner, PityCurve>> = {
	character: { base: 0.006, softStart: 74, step: 0.06, hard: 90 },
	weapon: { base: 0.007, softStart: 63, step: 0.07, hard: 80 }
};

/** Largest pity a player can enter (pulls since the last 5★). */
export const MAX_PITY_INPUT: Readonly<Record<Banner, number>> = { character: 89, weapon: 79 };

/**
 * Capturing Radiance, OneBST counter model (PLAN.md §1.2). Counter 0–3, starts at 1 at v5.0; −1 on a
 * 50/50 win, +1 on a loss, reset to 1 on Radiance; Radiance is certain at counter 3. `baseRate` is
 * the official 0.018%, read as conditional on a would-be loss (r₀ = r₁).
 */
export const RADIANCE = {
	baseRate: 0.00018,
	certainAt: 3,
	counterAtV5: 1,
	officialLongRun: 0.55
} as const;

/** Allowed range of the advanced setting "50/50 win chance at Radiance counter 2" (w₂ = ½ + ½·r₂). */
export const COUNTER2_WIN_RANGE = [0.5, 1] as const;

/**
 * Default w₂: the value that makes the long-run featured rate exactly the official 55%. With
 * w₀ = ½(1 + r₀), a = ½(1 − r₁), b = ½(1 − r₂) the long run is (1 + w₀) / (2 + a + a·b), so
 * b = ((1 + w₀)/L − 2 − a) / a and w₂ = 1 − b ≈ 54.49% (r₂ ≈ 0.0897).
 */
export const DEFAULT_COUNTER2_WIN = (() => {
	const w0 = 0.5 * (1 + RADIANCE.baseRate);
	const a = 0.5 * (1 - RADIANCE.baseRate);
	const b = ((1 + w0) / RADIANCE.officialLongRun - 2 - a) / a;
	return 1 - b;
})();
