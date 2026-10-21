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
	type ModelSettings,
	type ResolvedObjective
} from './kernels';
import { milestoneCount, type NormalizedPlan } from './normalize';

export interface Support {
	/** P(reached within N pulls) = 0 exactly for N < possibleFrom, and > 0 from it. */
	possibleFrom: number;
	/** P(reached within N pulls) = 1 exactly for N ≥ guaranteedFrom, and < 1 below it. */
	guaranteedFrom: number;
}

export interface Span {
	carry: Carry;
	/** Fewest / most pulls before the objective starts in this carried state. */
	min: number;
	max: number;
}

export type Spans = Map<string, Span>;

export function initialSpans(plan: NormalizedPlan): Spans {
	const out: Spans = new Map();
	for (const { carry } of initialCarries(plan)) out.set(carryKey(carry), { carry, min: 0, max: 0 });
	return out;
}

/** Support of one objective's milestones from the incoming spans, and the spans after it. */
export function supportStep(
	o: ResolvedObjective,
	spans: Spans,
	model: ModelSettings
): { milestones: Support[]; next: Spans } {
	const ms: Support[] = Array.from({ length: milestoneCount(o) }, () => ({
		possibleFrom: Infinity,
		guaranteedFrom: -Infinity
	}));
	const next: Spans = new Map();
	for (const s of spans.values()) {
		for (const b of objectiveKernel(o, s.carry, model).branches) {
			// Fewest / most pulls when the objective's n-th 5★ arrives (n ≥ 1). Later intervals can
			// always be a single pull.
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
	return { milestones: ms, next };
}
