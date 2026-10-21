// Sequential composition across objectives (PLAN.md §2.3, §2.5).
//
// O_i(t, κ) is the probability that objective i starts after t pulls in carried state κ. For each κ
// and kernel branch, B_n = O_i(·, κ) ∗ first ∗ interval^{∗(n−1)} is the pull distribution of the
// objective's n-th 5★. It is built one convolution at a time, and every milestone and end state
// accumulates Σ_n w(n)·B_n from the same sequence. This is the forward form of the plan's Horner
// evaluation: the same sums of non-negative products, with no convolution powers stored, but one
// pass serves all milestones and end states.
import { convolve, DistAccumulator, pointMass, type Dist } from '../dist/pmf';
import {
	carryKey,
	initialCarries,
	objectiveKernel,
	type Carry,
	type ModelSettings,
	type ResolvedObjective,
	type ResolvedStrategy
} from './kernels';
import type { SgStage } from './cost';
import { milestoneCount, type NormalizedPlan } from './normalize';
import type { WeaponStrategyResult } from './types';

export interface OffsetEntry {
	carry: Carry;
	dist: Dist;
}

/** Offset distribution per carried state, keyed by `carryKey`. */
export type Offsets = Map<string, OffsetEntry>;

export interface Stage {
	/** Absolute pull distribution of each of the objective's milestones. */
	milestones: Dist[];
	/** Offsets for the next objective. */
	next: Offsets;
}

export function initialOffsets(plan: NormalizedPlan): Offsets {
	const out: Offsets = new Map();
	for (const { carry, weight } of initialCarries(plan)) {
		out.set(carryKey(carry), { carry, dist: pointMass(0, weight) });
	}
	return out;
}

export function composeObjective(
	o: ResolvedObjective,
	offsets: Offsets,
	model: ModelSettings
): Stage {
	const milestoneAcc = Array.from({ length: milestoneCount(o) }, () => new DistAccumulator());
	const nextAcc = new Map<string, { carry: Carry; acc: DistAccumulator }>();
	for (const { carry, dist } of offsets.values()) {
		const kernel = objectiveKernel(o, carry, model);
		for (const b of kernel.branches) {
			const ends = b.ends.map((e) => {
				let slot = nextAcc.get(e.key);
				if (!slot) nextAcc.set(e.key, (slot = { carry: e.carry, acc: new DistAccumulator() }));
				return { byN: e.byN, acc: slot.acc };
			});
			let B = convolve(dist, b.first);
			for (let n = 1; n <= b.nMax; n++) {
				if (n > 1) B = convolve(B, b.interval);
				for (let m = 0; m < milestoneAcc.length; m++) milestoneAcc[m].add(B, b.milestone[m][n - 1]);
				for (const e of ends) e.acc.add(B, e.byN[n - 1]);
			}
		}
	}
	const next: Offsets = new Map();
	for (const [key, { carry, acc }] of nextAcc) next.set(key, { carry, dist: acc.toDist() });
	return { milestones: milestoneAcc.map((a) => a.toDist()), next };
}

/** Least-recently-used map. */
class Lru<V> {
	private map = new Map<string, V>();
	constructor(private readonly max: number) {}

	get(key: string): V | undefined {
		const v = this.map.get(key);
		if (v !== undefined) {
			this.map.delete(key);
			this.map.set(key, v);
		}
		return v;
	}

	set(key: string, v: V): void {
		this.map.delete(key);
		if (this.map.size >= this.max) this.map.delete(this.map.keys().next().value!);
		this.map.set(key, v);
	}
}

/**
 * Remembers the stages of recent plans by prefix, so editing objective 3 does not recompute
 * objectives 1–2.
 */
export class PlanCache {
	private stages: Lru<Stage>;
	private sgStages: Lru<SgStage>;
	private resolutions: Lru<{ strategy: ResolvedStrategy; info: WeaponStrategyResult }>;
	constructor(max = 64) {
		this.stages = new Lru(max);
		this.sgStages = new Lru(max);
		this.resolutions = new Lru(max);
	}

	getResolution(key: string) {
		return this.resolutions.get(key);
	}

	setResolution(key: string, r: { strategy: ResolvedStrategy; info: WeaponStrategyResult }): void {
		this.resolutions.set(key, r);
	}

	get(key: string): Stage | undefined {
		return this.stages.get(key);
	}

	set(key: string, s: Stage): void {
		this.stages.set(key, s);
	}

	getSg(key: string): SgStage | undefined {
		return this.sgStages.get(key);
	}

	setSg(key: string, s: SgStage): void {
		this.sgStages.set(key, s);
	}
}

/** Σ_κ O(·, κ): when the objective starts, whatever the carried state. */
export function totalOffset(offsets: Offsets): Dist {
	const acc = new DistAccumulator();
	for (const { dist } of offsets.values()) acc.add(dist, 1);
	return acc.toDist();
}
