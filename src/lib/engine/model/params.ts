// Every game-mechanics number the engine uses. The Methodology page renders from this module, so
// the docs cannot drift from the code. Sources and derivations: PLAN.md §1 and research/.

/** Bump whenever a number below changes; results and share links record it. */
export const MODEL_VERSION = '2026.12.20';

/** The two Event banners. */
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
 * the official 0.018%, read as conditional on a would-be loss (r₀ = r₁). It is our addition:
 * OneBST's model has no Radiance at counters 0 and 1 (PLAN.md §1.2).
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

/** Featured 4★ characters on a Character Event banner. */
export const FEATURED_4 = 3;

/** Featured 4★ weapons on a Weapon Event banner. */
export const FEATURED_4W = 5;

/**
 * Standard 4★ weapons among a Weapon Event banner's five featured ones: 2 to 5 on 6.1–7.1's banners,
 * 4 the median, so the banner drops 14 of the 18 off-banner (13–16 measured; `research/fourstar_items.py`).
 */
export const WEAPON_BANNER_STANDARD_4W = 4;

/**
 * The Event Wishes' pools. They grow as items are released, so they are inputs (an advanced
 * setting) with the current figures as defaults:
 * - `standard5`: the standard 5★ characters a lost 50/50 gives. 8 since 5.5: Diluc, Jean, Keqing,
 *   Mona, Qiqi, Tighnari, Dehya and Mizuki.
 * - `characters4`: the 4★ characters on the Character Event Wish, its three featured included,
 *   the rest the off-banner pool. A new 4★ is featured on its debut banner and joins the off-banner
 *   pool from the next version. 49 as of 7.2, on Valeriy's debut banner and from 7.3; 48 on a 7.2
 *   banner without Valeriy. Starters Amber, Kaeya and Lisa are on no Event Wish.
 * - `weapons4`: the standard 4★ weapons, all off-banner on the Character Event Wish (Paimon.moe:
 *   18 on every 6.1–7.1 banner, equally likely). The Weapon Event Wish drops those it doesn't
 *   feature (`WEAPON_BANNER_STANDARD_4W`). Weapon-banner exclusives drop only when featured. Only
 *   the 4★ copies a plan tracks read it (PLAN.md §1.8).
 * The weapon banner's 4★ characters are all of them, the character banner's three featured
 * included: Paimon.moe sees 48 on each 7.1 weapon banner, the trio as often as the rest. During a
 * new 4★'s debut phase the weapon banner holds one fewer, which the model ignores.
 */
export const EVENT_POOL = {
	/** The version the defaults are from. */
	asOf: '7.2',
	default: { standard5: 8, characters4: 49, weapons4: 18 },
	/**
	 * Allowed inputs: the pools only grow; below 40 4★ characters the refund model is unchecked, and
	 * the weapon banner needs a standard weapon beyond those it features.
	 */
	range: {
		standard5: [1, 20],
		characters4: [40, 99],
		weapons4: [WEAPON_BANNER_STANDARD_4W + 1, 60]
	}
} as const;

export type EventPoolInput = { standard5: number; characters4: number; weapons4: number };

/**
 * The Event pools as the model reads them: the standard 5★s, the 4★ characters a non-featured 4★
 * character comes from on the character banner (its off-banner ones) and on the weapon banner (all
 * of them), and likewise the 4★ weapons (the standard ones, less those the weapon banner features).
 */
export interface EventPools {
	standard5: number;
	offBanner4: number;
	weapon4: number;
	offBannerW4: number;
	weaponW4: number;
}

/** The pools the model reads, from inputs (the defaults for any left out). */
export function eventPools(input: Partial<EventPoolInput> = {}): EventPools {
	const p = { ...EVENT_POOL.default, ...input };
	return {
		standard5: p.standard5,
		offBanner4: p.characters4 - FEATURED_4,
		weapon4: p.characters4,
		offBannerW4: p.weapons4,
		weaponW4: p.weapons4 - WEAPON_BANNER_STANDARD_4W
	};
}

/** The 4★ characters a non-featured 4★ character on an Event banner comes from. */
export const eventPool4 = (pools: EventPools, banner: Banner) =>
	banner === 'weapon' ? pools.weapon4 : pools.offBanner4;

/** The 4★ weapons a non-featured 4★ weapon on an Event banner comes from. */
export const eventPoolW4 = (pools: EventPools, banner: Banner) =>
	banner === 'weapon' ? pools.weaponW4 : pools.offBannerW4;

/**
 * 4★ rates (community model, matches Paimon.moe): `base` per pull, `soft` on the soft-pity pull
 * since the last 4★, certain on `hard`. A 5★ takes priority and pushes a due 4★ to the next pull.
 * `featured` is the 4★ 50/50 (with a guarantee after a loss); `offCharacter` is the share of
 * characters among non-featured 4★s, from Paimon.moe's measured mix over the last 12 banners of each
 * type (character banner: 66.5% featured, 5.1% characters, 28.4% weapons; weapon banner: 79.9%
 * featured, 18.4% characters, 1.7% weapons). Featured 4★s are characters on the character banner
 * and weapons on the weapon banner.
 *
 * The Chronicled Wish publishes the Character Event's 4★ figures (5.1% base, 13% consolidated, one
 * within 10 pulls), split 2.55% characters and 2.55% weapons. It has no featured 4★s, so no 4★ 50/50
 * and no guarantee: every 4★ is a character from the wish's list or a weapon. Paimon.moe measures
 * 49.95% characters, equally likely, over 4.2 million 4★s on five Chronicled Wishes
 * (`research/chronicled_fourstar.py`).
 */
export const FOUR_STAR: Readonly<
	Record<
		PityBanner,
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
	weapon: { base: 0.06, softAt: 8, soft: 0.66, hard: 9, featured: 0.75, offCharacter: 18.4 / 20.1 },
	chronicled: { base: 0.051, softAt: 9, soft: 0.561, hard: 10, featured: 0, offCharacter: 0.5 }
};

/**
 * A Chronicled or Lightrace Wish's pools, from its notice: the 5★ characters and 5★ weapons (the
 * Designated Items among them), the 4★ characters and the 4★ weapons. A 5★ that isn't the Designated
 * Item is one of the path's other 5★ items, so a card with several targets reads the count of its
 * type, and so does Starglitter mode on a character path (a miss pays by ownership). Starglitter
 * mode also needs the 4★ characters, which pay by ownership in the wish's list, and a tracked 4★
 * weapon the 4★ weapons (PLAN.md §1.8). The default is Names Forged Beneath Blazing Skies (7.2), the
 * latest Chronicled Wish: 5 characters and 5 weapons, 4 4★ characters and 23 4★ weapons. Others:
 * Dewlit Tranquility the same but 22 4★ weapons, Ode to the Dawn Breeze 6 characters, 10–11 weapons and 12–13 4★ characters, Remembrance of Jade and
 * Stone 7, 9 and 10, Thunder Rends the Plains on High 8, 8 and 7, Roving Chalice of Dewgrass 6
 * characters and 7 4★ characters, and the Lightrace Wish Heavenlit Prophecy 5 characters and 50 4★
 * characters. Their 4★ weapons are the 18 standard ones, on every wish so far, and up to 5 of the
 * region's limited ones: 20–23, and just the 18 on the Lightrace Wish.
 */
export const CHRONICLED_POOL = {
	default: { characters5: 5, weapons5: 5, characters4: 4, weapons4: 23 },
	/** Allowed inputs: a 5★ other than the Designated Item needs a second 5★ item. */
	range: { characters5: [2, 20], weapons5: [2, 20], characters4: [1, 99], weapons4: [1, 99] }
} as const;
