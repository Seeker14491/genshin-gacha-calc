// Facts for the Methodology page (PLAN.md §1), computed from the model in `model/params.ts` so the
// page cannot drift from the code. The published figures the model is compared with are kept here:
// the engine never uses them.
import type { Dist } from './dist/pmf';
import { counterPrior, longRunFeaturedRate, radianceRates } from './model/character';
import { counterOdds, type CounterOdds, type FiveStarResult } from './model/history';
import {
	DEFAULT_COUNTER2_WIN,
	FOUR_STAR,
	PITY,
	RADIANCE,
	type Banner,
	type PityBanner
} from './model/params';
import { intervalMax, intervalPmf, meanInterval, rate } from './model/pity';
import { fiveStarPullLoss, fourStarRates, fourStarRefundShare } from './model/starglitter';

/** In-game "Details" figures: base 5★ rate, consolidated rate (with pity) and hard pity. */
export const OFFICIAL: Readonly<
	Record<PityBanner, { base: number; consolidated: number; hard: number }>
> = {
	character: { base: 0.006, consolidated: 0.016, hard: 90 },
	weapon: { base: 0.007, consolidated: 0.0185, hard: 80 },
	chronicled: { base: 0.006, consolidated: 0.016, hard: 90 }
};

/**
 * Paimon.moe's measured 4★ mix over the last 12 banners of each type, as shares of 4★ drops. The
 * model takes only the character / weapon split of the non-featured part from it
 * (`FOUR_STAR.offCharacter`); the featured share follows from the 4★ 50/50 and its guarantee.
 */
export const MEASURED_4STAR_MIX: Readonly<
	Record<Banner, { featured: number; offCharacters: number; offWeapons: number }>
> = {
	character: { featured: 0.665, offCharacters: 0.051, offWeapons: 0.284 },
	weapon: { featured: 0.799, offCharacters: 0.184, offWeapons: 0.017 }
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
	params: (typeof FOUR_STAR)[Banner];
	measured: (typeof MEASURED_4STAR_MIX)[Banner];
	/** Long-run 4★ drops per pull: all, featured and off-banner characters. */
	perPull: { all: number; featured: number; offCharacter: number };
	/** 4★ drops lost to one 5★ pull, in pulls of the long-run rate. */
	fiveStarPullLoss: number;
	/** Expected 4★ Starglitter over 90 pulls as a share of their cost, at t = 0, ½, 1. */
	refundShare: [number, number, number];
}

export function fourStarFacts(banner: Banner): FourStarFacts {
	return {
		params: FOUR_STAR[banner],
		measured: MEASURED_4STAR_MIX[banner],
		perPull: fourStarRates(banner),
		fiveStarPullLoss: fiveStarPullLoss(banner),
		refundShare: [0, 0.5, 1].map((t) => fourStarRefundShare(banner, t)) as [number, number, number]
	};
}

/**
 * `npm run validate` (PLAN.md §6): in each Starglitter scenario, the largest gap between the curves
 * and the pull-by-pull simulator, in percentage points, and the simulator's standard error there.
 * `t` is the share of other characters at C6. Updated from each release run; `scale` is its
 * VALIDATE_SCALE (each scenario runs scale × 1–2 million times).
 */
export const STARGLITTER_VALIDATION: {
	scale: number;
	rows: readonly { plan: string; t: number; maxGap: number; sigma: number }[];
} = {
	scale: 10,
	rows: [
		{ plan: 'C0 → C1 from pity 73, guaranteed', t: 0, maxGap: 0.017, sigma: 0.011 },
		{ plan: 'C0', t: 0, maxGap: 0.071, sigma: 0.011 },
		{ plan: 'C0', t: 0.5, maxGap: 0.029, sigma: 0.011 },
		{ plan: 'C0', t: 1, maxGap: 0.021, sigma: 0.011 },
		{ plan: 'C2', t: 0, maxGap: 0.09, sigma: 0.016 },
		{ plan: 'C2', t: 1, maxGap: 0.043, sigma: 0.015 },
		{ plan: 'C1', t: 0.25, maxGap: 0.04, sigma: 0.011 },
		{ plan: 'C0 → C1 with 3 Starglitter left over', t: 0.25, maxGap: 0.055, sigma: 0.016 },
		{ plan: 'R1', t: 0, maxGap: 0.025, sigma: 0.013 },
		{ plan: 'R1', t: 1, maxGap: 0.021, sigma: 0.016 },
		{ plan: 'R5', t: 0, maxGap: 0.027, sigma: 0.011 },
		{ plan: 'Both featured weapons at R1', t: 0.5, maxGap: 0.064, sigma: 0.015 },
		{ plan: 'C1, then R1, then another C0', t: 0.25, maxGap: 0.038, sigma: 0.013 },
		{ plan: 'C6', t: 0, maxGap: 0.049, sigma: 0.016 },
		{ plan: 'C6', t: 0.5, maxGap: 0.023, sigma: 0.015 },
		{ plan: 'C6', t: 1, maxGap: 0.028, sigma: 0.015 },
		{ plan: 'C6, then R5', t: 0, maxGap: 0.084, sigma: 0.016 }
	]
};
