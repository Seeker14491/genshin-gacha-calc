// Chronicled Wish outcome chain for one target, the Designated Item (PLAN.md §1.7). The Lightrace
// Wish has the same rules and shares the pity.
//
// Each 5★ is the Designated Item with probability ½; any other one (of the same type: a character
// path gives only characters, a weapon path only weapons) gives a Fate Point. At the cap of 1, the
// next 5★ is the Designated Item, and getting it resets the Fate Point. So every copy takes one or
// two 5★s, and the objective always ends without a Fate Point. Which other item a 5★ gives does not
// matter to a single target.

/** Copies on each path: from not owned to C6 for a character, from none to R5 for a weapon. */
export const MAX_CHRONICLED_COPIES = { character: 7, weapon: 5 } as const;

/** Distribution of the next 5★ with `fp` Fate Points toward the Designated Item. */
export function chronicledOutcomes(fp: 0 | 1): { designated: boolean; p: number }[] {
	if (fp === 1) return [{ designated: true, p: 1 }];
	return [
		{ designated: true, p: 0.5 },
		{ designated: false, p: 0.5 }
	];
}

export interface ChronicledChainResult {
	/** Largest number of 5★s any path needs. */
	nMax: number;
	/** milestone[k][n − 1] = P(copy k + 1 obtained at the n-th 5★). */
	milestone: Float64Array[];
	/**
	 * afterMiss[k][n − 1] = P(copy k + 1 obtained at the n-th 5★ with the Fate Point): the 5★ before
	 * it was a miss (for n = 1, one before the objective).
	 */
	afterMiss: Float64Array[];
	/** Fewest and most 5★s with which copy k + 1 can be obtained. */
	milestoneN: { min: number; max: number }[];
	/** Completion (the single end state, without a Fate Point) by 5★ count: the last copy. */
	end: Float64Array;
	endN: { min: number; max: number };
}

/**
 * Steps the chain once per 5★ until `copies` copies are obtained, starting with `fp` Fate Points
 * toward the target. Every weight is a sum of powers of ½ no smaller than 2^−14, so `> 0` is exact
 * reachability.
 */
export function runChronicledChain(copies: number, fp: 0 | 1): ChronicledChainResult {
	const bound = 2 * copies;
	const milestone = Array.from({ length: copies }, () => new Float64Array(bound));
	const afterMiss = Array.from({ length: copies }, () => new Float64Array(bound));
	// State index k·2 + fp, for k copies obtained so far.
	let mass = new Float64Array(2 * copies);
	mass[fp] = 1;
	let nMax = 0;
	for (let n = 1; n <= bound; n++) {
		const next = new Float64Array(2 * copies);
		let live = false;
		for (let i = 0; i < mass.length; i++) {
			if (!mass[i]) continue;
			const k = i >> 1;
			for (const o of chronicledOutcomes((i & 1) as 0 | 1)) {
				const w = mass[i] * o.p;
				if (!o.designated) {
					next[k * 2 + 1] += w;
					live = true;
				} else {
					milestone[k][n - 1] += w;
					if (i & 1) afterMiss[k][n - 1] += w;
					if (k + 1 < copies) {
						next[(k + 1) * 2] += w;
						live = true;
					}
				}
			}
		}
		nMax = n;
		mass = next;
		if (!live) break;
	}
	const range = (p: Float64Array) => {
		let min = 0;
		let max = 0;
		for (let n = 1; n <= p.length; n++) {
			if (p[n - 1] > 0) {
				if (!min) min = n;
				max = n;
			}
		}
		return { min, max };
	};
	const milestoneN = milestone.map(range);
	return {
		nMax,
		milestone,
		afterMiss,
		milestoneN,
		end: milestone[copies - 1],
		endN: milestoneN[copies - 1]
	};
}
