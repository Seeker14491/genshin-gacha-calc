// Facts for the Methodology page (PLAN.md §1), computed from the model in `model/params.ts` so the
// page cannot drift from the code. The published figures the model is compared with are kept here:
// the engine never uses them.
import type { Dist } from './dist/pmf';
import { counterPrior, longRunFeaturedRate, radianceRates } from './model/character';
import { counterOdds, type CounterOdds, type FiveStarResult } from './model/history';
import {
	CHRONICLED_POOL,
	DEFAULT_COUNTER2_WIN,
	eventPool4,
	eventPools,
	FOUR_STAR,
	PITY,
	RADIANCE,
	type PityBanner
} from './model/params';
import { intervalMax, intervalPmf, meanInterval, rate } from './model/pity';
import { fiveStarPullLoss, fourStarRates, fourStarRefundShare } from './model/starglitter';
import { mean } from './dist/pmf';
import { computePlan } from './plan/compute';
import { computeFourStars } from './plan/fourstar';
import type { FourStarStart, Objective, PlanInput } from './plan/types';

/** In-game "Details" figures: base 5★ rate, consolidated rate (with pity) and hard pity. */
export const OFFICIAL: Readonly<
	Record<PityBanner, { base: number; consolidated: number; hard: number }>
> = {
	character: { base: 0.006, consolidated: 0.016, hard: 90 },
	weapon: { base: 0.007, consolidated: 0.0185, hard: 80 },
	chronicled: { base: 0.006, consolidated: 0.016, hard: 90 }
};

/**
 * Paimon.moe's measured 4★ mix, as shares of 4★ drops: over the last 12 banners of each Event type,
 * and over the five Chronicled Wishes it publishes (4,166,408 4★s, research/chronicled_fourstar.py).
 * On the Event banners the model takes only the character / weapon split of the non-featured part
 * from it (`FOUR_STAR.offCharacter`); the featured share follows from the 4★ 50/50 and its
 * guarantee. The Chronicled Wish has no featured 4★s, and the model takes its official even split
 * (2.55% + 2.55% base), which the measured 49.95% (standard error 0.02%) is close to.
 */
export const MEASURED_4STAR_MIX: Readonly<
	Record<PityBanner, { featured: number; offCharacters: number; offWeapons: number }>
> = {
	character: { featured: 0.665, offCharacters: 0.051, offWeapons: 0.284 },
	weapon: { featured: 0.799, offCharacters: 0.184, offWeapons: 0.017 },
	chronicled: { featured: 0, offCharacters: 0.49947, offWeapons: 0.50053 }
};

export interface PityFacts {
	base: number;
	softStart: number;
	step: number;
	/** First pull whose rate is 100% in the model. */
	certainAt: number;
	official: (typeof OFFICIAL)[PityBanner];
	meanPulls: number;
	consolidated: number;
	/** Share of 5★s that land in soft pity (pull `softStart` or later). */
	softShare: number;
	/** Rate on the k-th pull since the last 5★, k = 1 … certainAt (index k − 1). */
	rates: number[];
	/** Pulls between consecutive 5★s. */
	interval: Dist;
}

export function pityFacts(banner: PityBanner): PityFacts {
	const c = PITY[banner];
	const certainAt = intervalMax(banner);
	const interval = intervalPmf(banner);
	const meanPulls = meanInterval(banner);
	let softShare = 0;
	for (let i = 0; i < interval.p.length; i++)
		if (interval.start + i >= c.softStart) softShare += interval.p[i];
	return {
		base: c.base,
		softStart: c.softStart,
		step: c.step,
		certainAt,
		official: OFFICIAL[banner],
		meanPulls,
		consolidated: 1 / meanPulls,
		softShare,
		rates: Array.from({ length: certainAt }, (_, i) => rate(banner, i + 1)),
		interval
	};
}

export interface RadianceFacts {
	/** Radiance chance on a would-be loss at counter 0–3. */
	r: readonly [number, number, number, number];
	/** Featured chance of a 50/50 at counter 0–3. */
	featured: [number, number, number, number];
	longRun: number;
	/** Long-run featured rate with no counter-2 boost (r₂ = 0) and with r₂ = 1. */
	longRunRange: [number, number];
	/** "Unknown" counter prior, not guaranteed and guaranteed. */
	prior: [number, number, number, number];
	priorGuaranteed: [number, number, number, number];
	/** Counter odds after a few 5★s that leave it open, oldest first. */
	fromRecent: { results: FiveStarResult[]; odds: CounterOdds }[];
}

const RECENT_EXAMPLES: FiveStarResult[][] = [
	['featured'],
	['featured', 'featured'],
	['featured', 'featured', 'lost'],
	['lost', 'featured', 'featured'],
	['lost', 'featured', 'lost']
];

export function radianceFacts(counter2Win = DEFAULT_COUNTER2_WIN): RadianceFacts {
	const r = radianceRates(counter2Win);
	return {
		r,
		featured: r.map((x, c) =>
			c === RADIANCE.certainAt ? 1 : 0.5 + 0.5 * x
		) as RadianceFacts['featured'],
		longRun: longRunFeaturedRate(counter2Win),
		longRunRange: [longRunFeaturedRate(0.5), longRunFeaturedRate(1)],
		prior: counterPrior(counter2Win, false),
		priorGuaranteed: counterPrior(counter2Win, true),
		fromRecent: RECENT_EXAMPLES.map((results) => ({
			results,
			odds: counterOdds([...results].reverse(), counter2Win, results.at(-1) === 'lost')!
		}))
	};
}

export interface FourStarFacts {
	params: (typeof FOUR_STAR)[PityBanner];
	measured: (typeof MEASURED_4STAR_MIX)[PityBanner];
	/** Long-run 4★ drops per pull: all, featured and off-banner characters. */
	perPull: { all: number; featured: number; offCharacter: number };
	/** 4★ drops lost to one 5★ pull, in pulls of the long-run rate. */
	fiveStarPullLoss: number;
	/**
	 * Expected 4★ Starglitter over 90 pulls as a share of their cost, at t = 0, ½, 1, with the
	 * banner's default 4★ pool (`eventPool4`, or a Chronicled Wish's).
	 */
	refundShare: [number, number, number];
}

export function fourStarFacts(banner: PityBanner): FourStarFacts {
	const pool =
		banner === 'chronicled'
			? CHRONICLED_POOL.default.characters4
			: eventPool4(eventPools(), banner);
	return {
		params: FOUR_STAR[banner],
		measured: MEASURED_4STAR_MIX[banner],
		perPull: fourStarRates(banner),
		fiveStarPullLoss: fiveStarPullLoss(banner),
		refundShare: [0, 0.5, 1].map((t) => fourStarRefundShare(banner, t, pool)) as [
			number,
			number,
			number
		]
	};
}

/**
 * `npm run validate` (PLAN.md §6): in each Starglitter scenario, the largest gap between the curves
 * and the pull-by-pull simulator, in percentage points, and the simulator's standard error there.
 * `t` is the share of other characters at C6. Updated from each release run; `scale` is its
 * VALIDATE_SCALE (each scenario runs scale × 1–2 million times). The rows of one card with several
 * targets come from a release run of those scenarios alone (2026-12-09), and so do those of cards
 * on one phase (2026-12-10); the rest from 2026-12-05.
 */
export const STARGLITTER_VALIDATION: {
	scale: number;
	rows: readonly { plan: string; t: number; maxGap: number; sigma: number }[];
} = {
	scale: 10,
	rows: [
		{ plan: 'C0 → C1 from pity 73, guaranteed', t: 0, maxGap: 0.02, sigma: 0.011 },
		{ plan: 'C0', t: 0, maxGap: 0.066, sigma: 0.011 },
		{ plan: 'C0', t: 0.5, maxGap: 0.021, sigma: 0.011 },
		{ plan: 'C0', t: 1, maxGap: 0.012, sigma: 0.01 },
		{ plan: 'C2', t: 0, maxGap: 0.082, sigma: 0.016 },
		{ plan: 'C2', t: 1, maxGap: 0.028, sigma: 0.014 },
		{ plan: 'C1', t: 0.25, maxGap: 0.028, sigma: 0.011 },
		{ plan: 'C0 → C1 with 3 Starglitter left over', t: 0.25, maxGap: 0.032, sigma: 0.016 },
		{ plan: 'R1', t: 0, maxGap: 0.043, sigma: 0.014 },
		{ plan: 'R1', t: 1, maxGap: 0.027, sigma: 0.013 },
		{ plan: 'R5', t: 0, maxGap: 0.029, sigma: 0.014 },
		{ plan: 'Both featured weapons at R1', t: 0.5, maxGap: 0.05, sigma: 0.016 },
		{ plan: 'C1, then R1, then another C0', t: 0.25, maxGap: 0.032, sigma: 0.008 },
		{ plan: 'C6', t: 0, maxGap: 0.05, sigma: 0.016 },
		{ plan: 'C6', t: 0.5, maxGap: 0.035, sigma: 0.015 },
		{ plan: 'C6', t: 1, maxGap: 0.036, sigma: 0.012 },
		{ plan: 'C6, then R5', t: 0, maxGap: 0.081, sigma: 0.016 },
		{ plan: 'C0, then C0 on one phase', t: 0, maxGap: 0.041, sigma: 0.016 },
		{ plan: 'C0, then C0 on one phase', t: 0.5, maxGap: 0.02, sigma: 0.013 },
		{ plan: 'C6, then C6 on one phase, counter 0', t: 0, maxGap: 0.067, sigma: 0.022 },
		{ plan: 'C6, then R5, 40 4★ characters', t: 0, maxGap: 0.081, sigma: 0.016 },
		{
			plan: 'C2, then R1, 20 standard 5★s and 99 4★ characters',
			t: 0.5,
			maxGap: 0.031,
			sigma: 0.012
		},
		{ plan: 'Chronicled C0', t: 0, maxGap: 0.05, sigma: 0.011 },
		{ plan: 'Chronicled C0', t: 1, maxGap: 0.016, sigma: 0.011 },
		{ plan: 'Chronicled C2 with a Fate Point, from pity 80', t: 0.25, maxGap: 0.03, sigma: 0.016 },
		{ plan: 'Chronicled C6', t: 0, maxGap: 0.06, sigma: 0.016 },
		{ plan: 'Chronicled C6', t: 0.5, maxGap: 0.055, sigma: 0.016 },
		{ plan: 'Chronicled C6, 8 5★ and 13 4★ characters', t: 0, maxGap: 0.052, sigma: 0.014 },
		{ plan: 'Lightrace C6, 50 4★ characters', t: 0, maxGap: 0.049, sigma: 0.016 },
		{ plan: 'Chronicled R1', t: 0, maxGap: 0.039, sigma: 0.016 },
		{ plan: 'Chronicled R1', t: 1, maxGap: 0.016, sigma: 0.01 },
		{ plan: 'Chronicled R5', t: 0, maxGap: 0.069, sigma: 0.016 },
		{ plan: 'Chronicled C0, then a Chronicled R1', t: 0, maxGap: 0.074, sigma: 0.015 },
		{ plan: 'C1, then Chronicled C0, then R1', t: 0.25, maxGap: 0.052, sigma: 0.013 },
		{ plan: 'Chronicled C0 + C0 on one card', t: 0, maxGap: 0.059, sigma: 0.008 },
		{ plan: 'Chronicled C0 + C0 on one card', t: 0.5, maxGap: 0.042, sigma: 0.008 },
		{ plan: 'Chronicled C0 + C0 on one card', t: 1, maxGap: 0.027, sigma: 0.007 },
		{ plan: 'Chronicled C0 + C0 on one card, 2 5★ characters', t: 0, maxGap: 0.073, sigma: 0.011 },
		{
			plan: 'Chronicled C6 from C5 + C1 from C0 on one card, a Fate Point toward the second, from pity 70',
			t: 0.5,
			maxGap: 0.045,
			sigma: 0.016
		},
		{
			plan: 'Chronicled C2 + C0 + C1 on one card, 3 5★ characters',
			t: 0,
			maxGap: 0.079,
			sigma: 0.016
		},
		{ plan: 'Chronicled C1 + C0 + C0 on one card, then C0', t: 1, maxGap: 0.052, sigma: 0.015 },
		{ plan: 'Chronicled R1 + R2 on one card', t: 0.5, maxGap: 0.056, sigma: 0.016 },
		{ plan: 'Chronicled C6 + C6 on one card', t: 0, maxGap: 0.072, sigma: 0.016 },
		{
			plan: 'C0 → C1 (Unknown counter), then both featured weapons at R1 from weapon pity 67, guaranteed',
			t: 0.5,
			maxGap: 0.029,
			sigma: 0.016
		},
		{ plan: 'R1, then C0 from pity 89, guaranteed', t: 0.5, maxGap: 0.028, sigma: 0.016 },
		{
			plan: 'R1 from weapon pity 79, guaranteed, then C0 → C1 from pity 85, guaranteed',
			t: 0.5,
			maxGap: 0.022,
			sigma: 0.013
		},
		{
			plan: 'C0 → C2 from pity 75, guaranteed, then Chronicled C0 from pity 85, then R1',
			t: 0.5,
			maxGap: 0.023,
			sigma: 0.016
		}
	]
};

/**
 * One featured 4★'s expected copies over single objectives (PLAN.md §1.8), from pity 0 and counter
 * 1, its 4★ state unknown unless given: by each objective's end, and the long-run rate per pull
 * (with 5★s taking priority) that they equal there, the copies over the expected pulls. `atLeast[k −
 * 1]` is the chance of at least k copies by the end (§2.11), k = 1 … the cap.
 */
export function fourStarCopyFacts() {
	const run = (objective: Objective, type: 'character' | 'weapon', fourStar?: FourStarStart) => {
		const input: PlanInput = {
			start: {
				character: { pity: 0, guaranteed: false, counter: 1, ...(fourStar && { fourStar }) },
				weapon: { pity: 0, guaranteed: false }
			},
			objectives: [objective],
			fourStars: [{ id: 'x', type }]
		};
		const r = computeFourStars(input)![0];
		const pulls = mean(computePlan(input).milestones.at(-1)!.pmf);
		const C = r.cap + 1;
		const end = r.dist!.subarray(r.dist!.length - C);
		const atLeast = Array.from({ length: r.cap }, (_, k) =>
			end.subarray(k + 1).reduce((a, x) => a + x, 0)
		);
		return { copies: r.total, perPull: r.total / pulls, atLeast };
	};
	const char = (target: number): Objective => ({
		kind: 'character',
		id: 'c',
		name: 'c',
		current: -1,
		target
	});
	const weapon = (target: number): Objective => ({
		kind: 'weapon',
		id: 'w',
		primary: { name: 'w', current: 0, target }
	});
	return {
		C0: run(char(0), 'character'),
		C6: run(char(6), 'character'),
		R1: run(weapon(1), 'weapon'),
		R5: run(weapon(5), 'weapon'),
		/** A C0 with the 4★ due and guaranteed featured, and from a 4★ just pulled with no guarantee. */
		C0due: run(char(0), 'character', { pity: 9, guaranteed: true }),
		C0fresh: run(char(0), 'character', { pity: 0, guaranteed: false })
	};
}

/**
 * Pulls to finish a 4★ target on a card of its own (PLAN.md §1.9), from pity 0 with the 4★ state
 * unknown: the average, and how many are enough 50%, 90% and 99% of the time. `phase` is the average
 * for two C0 cards on one phase, counter 1, with a featured 4★ to C6 on the first card or on the
 * last. Kept as numbers, which `methodology.test.ts` works out again: each takes the engine a
 * pull-by-pull DP, some 250 ms for all of them.
 */
export const FOUR_STAR_TARGETS = {
	rows: [
		{ wish: 'character', copies: 1, mean: 29.7, by: [21, 68, 136] },
		{ wish: 'character', copies: 7, mean: 237.3, by: [228, 342, 461] },
		{ wish: 'weapon', copies: 1, mean: 38.8, by: [27, 89, 179] },
		{ wish: 'weapon', copies: 5, mean: 207.9, by: [195, 324, 465] },
		{ wish: 'chronicled', copies: 1, mean: 57.9, by: [40, 134, 267] },
		{ wish: 'chronicled', copies: 7, mean: 427.1, by: [408, 632, 867] }
	],
	phase: { first: 296.2, last: 254.9 }
} as const;
