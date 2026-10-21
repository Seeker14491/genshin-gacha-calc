// Exact support analysis: per milestone, the fewest pulls with which it is possible and the pulls
// from which it is guaranteed (PLAN.md §2.7). Integer arithmetic over positive-probability paths
// only; floating-point probabilities never decide these thresholds.
//
// A path's pull count is the sum of its 5★ intervals, and every interval length between its
// minimum and maximum has positive probability. So the extremes are reached with every interval at
// its minimum (1 pull) or at its maximum, and they add up across objectives. The DP runs over
// (objective, carried state), because the Radiance counter carries over.
import {
	carryKey,
	initialCarries,
	objectiveKernel,
	type Carry,
	type ModelSettings
} from './kernels';
import type { NormalizedPlan } from './normalize';

export interface Support {
	/** P(reached within N pulls) = 0 exactly for N < possibleFrom, and > 0 from it. */
	possibleFrom: number;
	/** P(reached within N pulls) = 1 exactly for N ≥ guaranteedFrom, and < 1 below it. */
	guaranteedFrom: number;
}

interface Span {
	carry: Carry;
	min: number;
	max: number;
}

/** Support per objective and milestone, in plan order. */
export function analyzeSupport(plan: NormalizedPlan): Support[][] {
	const model: ModelSettings = { counter2Win: plan.counter2Win };
	let states = new Map<string, Span>();
	for (const { carry } of initialCarries(plan)) {
		states.set(carryKey(carry), { carry, min: 0, max: 0 });
	}
	const out: Support[][] = [];
	for (const o of plan.objectives) {
		const ms: Support[] = Array.from({ length: o.copies }, () => ({
			possibleFrom: Infinity,
			guaranteedFrom: -Infinity
		}));
		const next = new Map<string, Span>();
		for (const s of states.values()) {
			for (const b of objectiveKernel(o, s.carry, model).branches) {
				// Fewest / most pulls when the objective's n-th 5★ arrives (n ≥ 1). Later intervals
				// can always be a single pull.
				const lo = (n: number) => s.min + b.firstMin + (n - 1);
				const hi = (n: number) => s.max + b.firstMax + (n - 1) * b.intervalMax;
				b.milestoneN.forEach((r, m) => {
					if (!r) return;
					ms[m].possibleFrom = Math.min(ms[m].possibleFrom, lo(r.min));
					ms[m].guaranteedFrom = Math.max(ms[m].guaranteedFrom, hi(r.max));
				});
				for (const e of b.ends) {
					const cur = next.get(e.key);
					const min = lo(e.n.min);
					const max = hi(e.n.max);
					if (!cur) next.set(e.key, { carry: e.carry, min, max });
					else {
						cur.min = Math.min(cur.min, min);
						cur.max = Math.max(cur.max, max);
					}
				}
			}
		}
		out.push(ms);
		states = next;
	}
	return out;
}
