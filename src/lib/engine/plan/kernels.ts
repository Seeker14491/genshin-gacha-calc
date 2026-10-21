// Objective kernels: for one objective and one carried start state, the per-5★ outcome weights and
// the timing pieces the composer convolves (PLAN.md §2.2–§2.5).
//
// A kernel is a list of branches. Branch b contributes
//     first_b ∗ Σ_n w_b(n) · interval_b^{∗(n−1)}
// to each milestone's (and each end state's) pull distribution, where first_b is a sub-distribution
// of the objective's first 5★ interval and w_b(n) the probability of reaching the milestone at the
// n-th 5★ given that piece. Character objectives have one branch whose first piece is the whole
// first interval. A switch-timing weapon strategy splits the first interval at the switch pity k:
// a 5★ arriving before k comes under the held chart, one arriving at k or later under the new one.
import type { Dist } from '../dist/pmf';
import { counterPrior, radianceRates, runCharacterChain, type Counter } from '../model/character';
import { firstIntervalPmf, intervalMax, intervalPmf } from '../model/pity';
import {
	runWeaponChain,
	stateIndex,
	type Decision,
	type WeaponChainResult,
	type WeaponState
} from '../model/weapon';
import type { NormCharacterObjective, NormWeaponObjective, NormalizedPlan } from './normalize';

/** State carried from one objective to the next. */
export interface Carry {
	char: { pity: number; guaranteed: boolean; counter: Counter };
	weapon: { pity: number; guaranteed: boolean };
}

export function carryKey(c: Carry): string {
	return `c${c.char.pity}.${+c.char.guaranteed}.${c.char.counter}|w${c.weapon.pity}.${+c.weapon.guaranteed}`;
}

/**
 * A weapon objective's Fate Point strategy: hold `hold` while pity < switchAt, then `to` (min-E after
 * the first 5★ either way). `to` = null or switchAt = Infinity means never switch.
 */
export interface ResolvedStrategy {
	hold: Decision;
	to: Decision | null;
	switchAt: number;
}

export type ResolvedObjective =
	NormCharacterObjective | (NormWeaponObjective & { strategy: ResolvedStrategy });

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

const decisionKey = (d: Decision) => `${d.fp}${d.chart}`;

export function strategyKey(s: ResolvedStrategy): string {
	if (!s.to || !Number.isFinite(s.switchAt)) return decisionKey(s.hold);
	return `${decisionKey(s.hold)}>${decisionKey(s.to)}@${s.switchAt}`;
}

export function objectiveSpecKey(o: ResolvedObjective): string {
	if (o.kind === 'character') return `char:${o.copies}`;
	return `weapon:${o.a},${o.b}:${decisionKey(o.start)}:${strategyKey(o.strategy)}`;
}

const kernelCache = new Map<string, ObjectiveKernel>();
const KERNEL_CACHE_MAX = 1024;

export function objectiveKernel(
	o: ResolvedObjective,
	carry: Carry,
	model: ModelSettings
): ObjectiveKernel {
	const key =
		o.kind === 'character'
			? `${objectiveSpecKey(o)}|${carryKey(carry)}|${model.counter2Win}`
			: `${objectiveSpecKey(o)}|w${carry.weapon.pity}.${+carry.weapon.guaranteed}`;
	let k = kernelCache.get(key);
	if (!k) {
		k = o.kind === 'character' ? characterKernel(o.copies, carry, model) : weaponKernel(o, carry);
		if (kernelCache.size >= KERNEL_CACHE_MAX) kernelCache.delete(kernelCache.keys().next().value!);
		kernelCache.set(key, k);
	}
	if (o.kind === 'weapon') {
		// Weapon kernels ignore the character part of the carry; pass it through to the end state.
		return {
			branches: k.branches.map((b) => ({
				...b,
				ends: b.ends.map((e) => {
					const next: Carry = { char: carry.char, weapon: e.carry.weapon };
					return { ...e, carry: next, key: carryKey(next) };
				})
			}))
		};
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

/** The weapon chain state when a weapon objective starts. */
export function weaponStartState(o: NormWeaponObjective, guaranteed: boolean): WeaponState {
	return { a: o.a, b: o.b, fp: o.start.fp, chart: o.start.chart, g: guaranteed };
}

const chainCache = new Map<string, WeaponChainResult>();

/** Weapon chain from `s0` with first decision `d`, memoized (there are few distinct ones). */
export function weaponChain(s0: WeaponState, d: Decision): WeaponChainResult {
	const key = `${stateIndex(s0)}|${decisionKey(d)}`;
	let c = chainCache.get(key);
	if (!c) {
		c = runWeaponChain(s0, d);
		if (chainCache.size >= KERNEL_CACHE_MAX) chainCache.delete(chainCache.keys().next().value!);
		chainCache.set(key, c);
	}
	return c;
}

/**
 * Pulls into the objective's first interval made before the switch: the x-th pull from the start is
 * made at pity p₀ + x − 1, so a 5★ on pulls 1 … j arrives before pity k when j = k − p₀ (clamped to
 * the first interval's support).
 */
export function switchSplit(strategy: ResolvedStrategy, pity: number, firstMax: number): number {
	if (!strategy.to || !Number.isFinite(strategy.switchAt)) return firstMax;
	return Math.min(firstMax, Math.max(0, strategy.switchAt - pity));
}

function weaponKernel(
	o: NormWeaponObjective & { strategy: ResolvedStrategy },
	carry: Carry
): ObjectiveKernel {
	const s0 = weaponStartState(o, carry.weapon.guaranteed);
	const first = firstIntervalPmf('weapon', carry.weapon.pity);
	const M = first.p.length;
	const j = switchSplit(o.strategy, carry.weapon.pity, M);
	const next: Carry = { char: carry.char, weapon: { pity: 0, guaranteed: false } };
	const branch = (d: Decision, lo: number, hi: number): KernelBranch => {
		const chain = weaponChain(s0, d);
		return {
			first: { start: lo, p: first.p.slice(lo - 1, hi) },
			interval: intervalPmf('weapon'),
			firstMin: lo,
			firstMax: hi,
			intervalMax: intervalMax('weapon'),
			nMax: chain.nMax,
			milestone: chain.milestone,
			milestoneN: chain.milestoneN.map((r) => (r.max > 0 ? r : null)),
			ends: [{ carry: next, key: carryKey(next), byN: chain.end, n: chain.endN }]
		};
	};
	const branches: KernelBranch[] = [];
	if (j > 0) branches.push(branch(o.strategy.hold, 1, j));
	if (j < M) branches.push(branch(o.strategy.to!, j + 1, M));
	return { branches };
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
