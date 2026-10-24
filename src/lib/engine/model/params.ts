// Every game-mechanics number the engine uses. The Methodology page renders from this module, so
// the docs cannot drift from the code. Sources and derivations: PLAN.md §1 and research/.

/** Bump whenever a number below changes; results and share links record it. */
export const MODEL_VERSION = '2026.10.24-1';

/** The Event banners Starglitter mode models (4★ rates and mix). */
export type Banner = 'character' | 'weapon';

/**
 * Banners with their own 5★ pity: the two Event banners and the Chronicled Wish, whose pity the
 * Lightrace Wish shares (since 6.7).
 */
export type PityBanner = Banner | 'chronicled';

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
 * official hard pity of 80). The Chronicled Wish publishes the Character Event's figures (0.6% base,
 * 1.6% consolidated, a 5★ within 90 pulls) for characters and weapons alike, and is taken to share
 * its soft-pity curve, which has not been measured on its own.
 */
export const PITY: Readonly<Record<PityBanner, PityCurve>> = {
	character: { base: 0.006, softStart: 74, step: 0.06, hard: 90 },
	weapon: { base: 0.007, softStart: 63, step: 0.07, hard: 80 },
	chronicled: { base: 0.006, softStart: 74, step: 0.06, hard: 90 }
};

/** Largest pity a player can enter (pulls since the last 5★). */
export const MAX_PITY_INPUT: Readonly<Record<PityBanner, number>> = {
	character: 89,
	weapon: 79,
	chronicled: 89
};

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

// -- Starglitter (PLAN.md §1.5) -------------------------------------------------------------------

/** Masterless Starglitter per item (Fandom). A character copy pays by the copies already owned. */
export const STARGLITTER = {
	perFate: 5,
	/** 5★ character: new / a copy that adds C1–C6 / a copy beyond C6. */
	char5: [0, 10, 25],
	/** 4★ character: new / C1–C6 / beyond C6. */
	char4: [0, 2, 5],
	weapon5: 10,
	weapon4: 2
} as const;

/** Copies that take a character from new to C6; the next copy is beyond C6. */
export const COPIES_TO_C6 = 7;

/**
 * Character pools for the pigeonhole limits. Standard 5★ characters a lost 50/50 can give: Diluc,
 * Jean, Keqing, Mona, Qiqi, Tighnari, Dehya and (since 5.5) Mizuki. 4★ characters: 48 in all, three
 * featured per Character Event banner and 45 off-banner.
 */
export const POOLS = { standard5: 8, featured4: 3, offBanner4: 45 } as const;

/**
 * 4★ rates (community model, matches Paimon.moe): `base` per pull, `soft` on the soft-pity pull
 * since the last 4★, certain on `hard`. A 5★ takes priority and pushes a due 4★ to the next pull.
 * `featured` is the 4★ 50/50 (with a guarantee after a loss); `offCharacter` is the share of
 * characters among non-featured 4★s, from Paimon.moe's measured mix over the last 12 banners of each
 * type (character banner: 66.5% featured, 5.1% characters, 28.4% weapons; weapon banner: 79.9%
 * featured, 18.4% characters, 1.7% weapons). Featured 4★s are characters on the character banner
 * and weapons on the weapon banner.
 */
export const FOUR_STAR: Readonly<
	Record<
		Banner,
		{
			base: number;
			softAt: number;
			soft: number;
			hard: number;
			featured: number;
			offCharacter: number;
		}
	>
> = {
	character: {
		base: 0.051,
		softAt: 9,
		soft: 0.561,
		hard: 10,
		featured: 0.5,
		offCharacter: 5.1 / 33.5
	},
	weapon: { base: 0.06, softAt: 8, soft: 0.66, hard: 9, featured: 0.75, offCharacter: 18.4 / 20.1 }
};
