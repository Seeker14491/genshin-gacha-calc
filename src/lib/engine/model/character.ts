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
	// Transition matrix of the counter between consecutive 50/50s.
	const T = [0, 1, 2, 3].map(() => [0, 0, 0, 0]);
	for (let c = 0; c < 3; c++) {
		T[c][Math.max(c - 1, 0)] += 0.5;
		T[c][1] += 0.5 * r[c];
		T[c][c + 1] += 0.5 * (1 - r[c]);
	}
	T[3][1] = 1;
	const reach = [false, false, false, false];
	const stack = [RADIANCE.counterAtV5 as number];
	while (stack.length) {
		const c = stack.pop()!;
		if (reach[c]) continue;
		reach[c] = true;
		for (let d = 0; d < 4; d++) if (T[c][d] > 0) stack.push(d);
	}
	const pi = stationary(T, reach);
	if (!guaranteed) return pi;
	const lost = [0, 0, 0, 0];
	for (let c = 0; c < 3; c++) lost[c + 1] = pi[c] * 0.5 * (1 - r[c]);
	const s = lost[1] + lost[2] + lost[3];
	return [0, lost[1] / s, lost[2] / s, lost[3] / s];
}

/** Solves π = πT, Σπ = 1 on the reachable states by Gaussian elimination. */
function stationary(T: number[][], reach: boolean[]): [number, number, number, number] {
	const idx = [0, 1, 2, 3].filter((c) => reach[c]);
	const n = idx.length;
	// Rows: (Tᵀ − I)π = 0 with the last equation replaced by Σπ = 1.
	const A = idx.map((j, row) =>
		row === n - 1 ? [...idx.map(() => 1), 1] : [...idx.map((i) => T[i][j] - (i === j ? 1 : 0)), 0]
	);
	for (let col = 0; col < n; col++) {
		let piv = col;
		for (let row = col + 1; row < n; row++)
			if (Math.abs(A[row][col]) > Math.abs(A[piv][col])) piv = row;
		[A[col], A[piv]] = [A[piv], A[col]];
		for (let row = 0; row < n; row++) {
			if (row === col) continue;
			const f = A[row][col] / A[col][col];
			for (let k = col; k <= n; k++) A[row][k] -= f * A[col][k];
		}
	}
	const out: [number, number, number, number] = [0, 0, 0, 0];
	idx.forEach((c, row) => (out[c] = A[row][n] / A[row][row]));
	return out;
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
