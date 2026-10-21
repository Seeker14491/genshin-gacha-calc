// Objective kernels: for one objective and one carried start state, the per-5★ outcome weights and
// the timing pieces the composer convolves (PLAN.md §2.2–§2.5).
//
// A kernel is a list of branches. Branch b contributes
//     first_b ∗ Σ_n w_b(n) · interval_b^{∗(n−1)}
// to each milestone's (and each end state's) pull distribution, where first_b is a sub-distribution
// of the objective's first 5★ interval and w_b(n) the probability of reaching the milestone at the
// n-th 5★ given that piece. Character objectives have one branch whose first piece is the whole
// first interval. Switch-timing weapon kernels (phase 2) split the first interval into two pieces
// with different outcome distributions.
import type { Dist } from '../dist/pmf';
import { counterPrior, radianceRates, runCharacterChain, type Counter } from '../model/character';
import { firstIntervalPmf, intervalMax, intervalPmf } from '../model/pity';
import type { NormObjective, NormalizedPlan } from './normalize';

/** State carried from one objective to the next. */
export interface Carry {
	char: { pity: number; guaranteed: boolean; counter: Counter };
	weapon: { pity: number; guaranteed: boolean };
}

export function carryKey(c: Carry): string {
	return `c${c.char.pity}.${+c.char.guaranteed}.${c.char.counter}|w${c.weapon.pity}.${+c.weapon.guaranteed}`;
}

/** Range of 5★ counts (1-based) with positive probability. */
export interface NRange {
	min: number;
	max: number;
}

export interface KernelEnd {
	carry: Carry;
	key: string;
	/** byN[n − 1] = P(objective completes at its n-th 5★ in this end state | branch). */
	byN: Float64Array;
	n: NRange;
}

export interface KernelBranch {
	/** Sub-distribution of the objective's first 5★ interval (pulls). */
	first: Dist;
	/** Distribution of each later 5★ interval. */
	interval: Dist;
	/** Exact support of `first` and `interval`, for the support analysis. */
	firstMin: number;
	firstMax: number;
	intervalMax: number;
	/** Number of 5★ steps to evaluate. */
	nMax: number;
	/** milestone[m][n − 1] = P(milestone m first reached at the n-th 5★ | branch). */
	milestone: Float64Array[];
	/** null when milestone m is unreachable in this branch. */
	milestoneN: (NRange | null)[];
	ends: KernelEnd[];
}

export interface ObjectiveKernel {
	branches: KernelBranch[];
}

export interface ModelSettings {
	counter2Win: number;
}

export function objectiveSpecKey(o: NormObjective): string {
	return `char:${o.copies}`;
}

const kernelCache = new Map<string, ObjectiveKernel>();
const KERNEL_CACHE_MAX = 512;

export function objectiveKernel(
	o: NormObjective,
	carry: Carry,
	model: ModelSettings
): ObjectiveKernel {
	const key = `${objectiveSpecKey(o)}|${carryKey(carry)}|${model.counter2Win}`;
	let k = kernelCache.get(key);
	if (!k) {
		k = characterKernel(o.copies, carry, model);
		if (kernelCache.size >= KERNEL_CACHE_MAX) kernelCache.delete(kernelCache.keys().next().value!);
		kernelCache.set(key, k);
	}
	return k;
}

function characterKernel(copies: number, carry: Carry, model: ModelSettings): ObjectiveKernel {
	const chain = runCharacterChain(
		copies,
		{ guaranteed: carry.char.guaranteed, counter: carry.char.counter },
		radianceRates(model.counter2Win)
	);
	const first = firstIntervalPmf('character', carry.char.pity);
	return {
		branches: [
			{
				first,
				interval: intervalPmf('character'),
				firstMin: 1,
				firstMax: first.p.length,
				intervalMax: intervalMax('character'),
				nMax: chain.nMax,
				milestone: chain.milestone,
				milestoneN: chain.milestoneN,
				ends: chain.ends.map((e) => {
					const next: Carry = {
						char: { pity: 0, guaranteed: false, counter: e.counter },
						weapon: carry.weapon
					};
					return { carry: next, key: carryKey(next), byN: e.byN, n: { min: e.min, max: e.max } };
				})
			}
		]
	};
}

/**
 * The plan's starting carried states with their probabilities. An Unknown counter expands into
 * the counter prior; only counters with positive prior are returned.
 */
export function initialCarries(plan: NormalizedPlan): { carry: Carry; weight: number }[] {
	const { character: ch, weapon } = plan.start;
	const make = (counter: Counter): Carry => ({
		char: { pity: ch.pity, guaranteed: ch.guaranteed, counter },
		weapon: { pity: weapon.pity, guaranteed: weapon.guaranteed }
	});
	if (ch.counter !== 'unknown') return [{ carry: make(ch.counter), weight: 1 }];
	const prior = counterPrior(plan.counter2Win, ch.guaranteed);
	return prior
		.map((weight, c) => ({ carry: make(c as Counter), weight }))
		.filter((x) => x.weight > 0);
}
