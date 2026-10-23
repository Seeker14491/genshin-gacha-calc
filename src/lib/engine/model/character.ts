// Character Event banner outcome chain: 50/50, guarantee and Capturing Radiance (PLAN.md §1.2).
//
// Outcome probabilities are ½, ½·r_c and ½·(1 − r_c). For the counter-2 setting w₂ ∈ [½, 1],
// r₂ = 2w₂ − 1 and 1 − r₂ = 2 − 2w₂ are exact in floating point (Sterbenz), and halving is exact.
// So an outcome's float probability is 0 exactly when the outcome is impossible, and the chain's
// support (used for Impossible / Guaranteed) can be read from `p > 0`.
import { RADIANCE } from './params';

export type Counter = 0 | 1 | 2 | 3;

export interface CharState {
	guaranteed: boolean;
	counter: Counter;
}

/** r_c, the chance of Radiance on a would-be 50/50 loss at counter c. */
export type RadianceRates = readonly [number, number, number, number];

export function radianceRates(counter2Win: number): RadianceRates {
	return [RADIANCE.baseRate, RADIANCE.baseRate, 2 * counter2Win - 1, 1];
}

export interface CharOutcome {
	p: number;
	featured: boolean;
	next: CharState;
}

/** Outcomes of the next 5★ with positive probability. */
export function characterOutcomes(s: CharState, r: RadianceRates): CharOutcome[] {
	if (s.guaranteed)
		return [{ p: 1, featured: true, next: { guaranteed: false, counter: s.counter } }];
	const c = s.counter;
	if (c === RADIANCE.certainAt)
		return [{ p: 1, featured: true, next: { guaranteed: false, counter: 1 } }];
	const out: CharOutcome[] = [
		{ p: 0.5, featured: true, next: { guaranteed: false, counter: Math.max(c - 1, 0) as Counter } }
	];
	const radiance = 0.5 * r[c];
	const loss = 0.5 * (1 - r[c]);
	if (radiance > 0)
		out.push({ p: radiance, featured: true, next: { guaranteed: false, counter: 1 } });
	if (loss > 0)
		out.push({ p: loss, featured: false, next: { guaranteed: true, counter: (c + 1) as Counter } });
	return out;
}

/**
 * Long-run 50/50 win rate, i.e. the featured share of 5★s that were not guaranteed (the quantity
 * of the official "consolidated 55%"): (1 + w₀) / (2 + a + a·b) with w₀ = ½(1 + r₀),
 * a = ½(1 − r₁), b = ½(1 − r₂).
 */
export function longRunFeaturedRate(counter2Win: number): number {
	const r = radianceRates(counter2Win);
	const w0 = 0.5 * (1 + r[0]);
	const a = 0.5 * (1 - r[1]);
	const b = 0.5 * (1 - r[2]);
	return (1 + w0) / (2 + a + a * b);
}

/**
 * Prior over the counter for an "Unknown" counter: the stationary distribution of the counter at a
 * 50/50 (not guaranteed), or, given a guarantee, the counter right after a loss. Counters the chain
 * cannot reach from 1 (the v5.0 start) get exactly 0.
 */
export function counterPrior(
	counter2Win: number,
	guaranteed: boolean
): [number, number, number, number] {
	const r = radianceRates(counter2Win);
	// Between consecutive 50/50s the counter rises one step at a time, so the flow up across each
	// cut between counters balances the flow back down:
	// - 0 → 1 (a loss or Radiance, ½) against 1 → 0 (a win, ½): π₀ = π₁.
	// - 2 → 3 (a loss) against 3 → 1 (certain Radiance): π₃ = π₂·½(1 − r₂).
	// - 1 → 2 (a loss) against 2 → 1 (a win or Radiance) and 3 → 1:
	//   π₁·½(1 − r₁) = π₂·½(1 + r₂) + π₃ = π₂.
	// Products of nonnegative factors only, so a counter the chain can't reach (3 at a 100% win
	// chance) gets exactly 0, and none rounds below 0.
	const pi = [1, 1, 0.5 * (1 - r[1]), 0];
	pi[3] = pi[2] * 0.5 * (1 - r[2]);
	const total = pi[0] + pi[1] + pi[2] + pi[3];
	const prior = pi.map((x) => x / total) as [number, number, number, number];
	if (!guaranteed) return prior;
	const lost = [0, 0, 0, 0];
	for (let c = 0; c < 3; c++) lost[c + 1] = prior[c] * 0.5 * (1 - r[c]);
	const s = lost[1] + lost[2] + lost[3];
	return [0, lost[1] / s, lost[2] / s, lost[3] / s];
}

export interface ChainResult {
	/** Largest number of 5★s any path needs. */
	nMax: number;
	/** milestone[k][n − 1] = P(copy k + 1 first obtained at the n-th 5★). */
	milestone: Float64Array[];
	/** Fewest and most 5★s with which copy k + 1 can be obtained. */
	milestoneN: { min: number; max: number }[];
	/** Objective completion by end counter: byN[n − 1] = P(complete at 5★ n with this end counter). */
	ends: { counter: Counter; byN: Float64Array; min: number; max: number }[];
}

/**
 * Steps the outcome chain once per 5★ until `copies` featured copies are obtained. Reachability is
 * tracked alongside the probabilities, so the support never depends on float underflow.
 */
export function runCharacterChain(copies: number, start: CharState, r: RadianceRates): ChainResult {
	const bound = 2 * copies;
	const milestone = Array.from({ length: copies }, () => new Float64Array(bound));
	const milestoneHit = Array.from({ length: copies }, () => new Uint8Array(bound));
	const endBy = Array.from({ length: 4 }, () => new Float64Array(bound));
	const endHit = Array.from({ length: 4 }, () => new Uint8Array(bound));
	// State index (k·2 + g)·4 + c, for k copies obtained so far.
	const size = copies * 8;
	let mass = new Float64Array(size);
	let reach = new Uint8Array(size);
	const s0 = (start.guaranteed ? 4 : 0) + start.counter;
	mass[s0] = 1;
	reach[s0] = 1;
	let nMax = 0;
	for (let n = 1; n <= bound; n++) {
		const nextMass = new Float64Array(size);
		const nextReach = new Uint8Array(size);
		let live = false;
		for (let i = 0; i < size; i++) {
			if (!reach[i]) continue;
			const m = mass[i];
			const k = i >> 3;
			const s: CharState = { guaranteed: ((i >> 2) & 1) === 1, counter: (i & 3) as Counter };
			for (const o of characterOutcomes(s, r)) {
				const w = m * o.p;
				const k2 = o.featured ? k + 1 : k;
				if (o.featured) {
					milestone[k][n - 1] += w;
					milestoneHit[k][n - 1] = 1;
				}
				if (k2 === copies) {
					endBy[o.next.counter][n - 1] += w;
					endHit[o.next.counter][n - 1] = 1;
				} else {
					const j = k2 * 8 + (o.next.guaranteed ? 4 : 0) + o.next.counter;
					nextMass[j] += w;
					nextReach[j] = 1;
					live = true;
				}
			}
		}
		nMax = n;
		mass = nextMass;
		reach = nextReach;
		if (!live) break;
	}
	const range = (hit: Uint8Array) => {
		let min = 0;
		let max = 0;
		for (let n = 1; n <= hit.length; n++) {
			if (hit[n - 1]) {
				if (!min) min = n;
				max = n;
			}
		}
		return { min, max };
	};
	return {
		nMax,
		milestone,
		milestoneN: milestoneHit.map(range),
		ends: endBy
			.map((byN, counter) => ({ counter: counter as Counter, byN, ...range(endHit[counter]) }))
			.filter((e) => e.max > 0)
	};
}
