// Objective kernels: for one objective and one carried start state, the per-5★ outcome weights and
// the timing pieces the composer convolves (PLAN.md §2.2–§2.5).
//
// A kernel contributes
//     first ∗ Σ_n w(n) · interval^{∗(n−1)}
// to each milestone's (and each end state's) pull distribution, where first is the distribution of
// the objective's first 5★ interval and w(n) the probability of reaching the milestone at the n-th
// 5★.
import type { Dist } from '../dist/pmf';
import { radianceRates, runCharacterChain, type Counter } from '../model/character';
import {
	runChronicledChain,
	type ChronicledChainResult,
	type ChronicledSpec
} from '../model/chronicled';
import { firstIntervalPmf, intervalMax, intervalPmf } from '../model/pity';
import {
	runWeaponChain,
	stateIndex,
	type WeaponChainResult,
	type WeaponState
} from '../model/weapon';
import {
	chronicledSpec,
	type NormChronicledObjective,
	type NormObjective,
	type NormWeaponObjective,
	type NormalizedPlan
} from './normalize';

/** State carried from one objective to the next. */
export interface Carry {
	char: { pity: number; guaranteed: boolean; counter: Counter };
	weapon: { pity: number; guaranteed: boolean };
	/** The Chronicled Wish's pity; its Fate Point is always gone when an objective ends. */
	chron: { pity: number };
}

export function carryKey(c: Carry): string {
	return `c${c.char.pity}.${+c.char.guaranteed}.${c.char.counter}|w${c.weapon.pity}.${+c.weapon.guaranteed}|r${c.chron.pity}`;
}

/** Range of 5★ counts (1-based) with positive probability. */
export interface NRange {
	min: number;
	max: number;
}

export interface KernelEnd {
	carry: Carry;
	key: string;
	/** byN[n − 1] = P(objective completes at its n-th 5★ in this end state). */
	byN: Float64Array;
	n: NRange;
}

export interface ObjectiveKernel {
	/** Distribution of the objective's first 5★ interval (pulls). */
	first: Dist;
	/** Distribution of each later 5★ interval. */
	interval: Dist;
	/** Longest `first` and `interval`, for the support analysis (both start at 1 pull). */
	firstMax: number;
	intervalMax: number;
	/** Number of 5★ steps to evaluate. */
	nMax: number;
	/**
	 * milestone[m][n − 1] = P(milestone m first reached at the n-th 5★). The progress curves of an
	 * objective with several targets follow its milestones (`curveCount`).
	 */
	milestone: Float64Array[];
	/** Fewest and most 5★s with which milestone m can be reached. */
	milestoneN: NRange[];
	ends: KernelEnd[];
}

export interface ModelSettings {
	counter2Win: number;
}

export function objectiveSpecKey(o: NormObjective): string {
	if (o.kind === 'character') return `char:${o.copies}`;
	if (o.kind === 'chronicled') return `chron:${chronicledKey(chronicledSpec(o))}`;
	return `weapon:${o.a},${o.b}:${o.start.fp}${o.start.chart}`;
}

const kernelCache = new Map<string, ObjectiveKernel>();
const KERNEL_CACHE_MAX = 1024;

export function objectiveKernel(
	o: NormObjective,
	carry: Carry,
	model: ModelSettings
): ObjectiveKernel {
	const key =
		o.kind === 'character'
			? `${objectiveSpecKey(o)}|${carryKey(carry)}|${model.counter2Win}`
			: o.kind === 'weapon'
				? `${objectiveSpecKey(o)}|w${carry.weapon.pity}.${+carry.weapon.guaranteed}`
				: `${objectiveSpecKey(o)}|r${carry.chron.pity}`;
	let k = kernelCache.get(key);
	if (!k) {
		k =
			o.kind === 'character'
				? characterKernel(o.copies, carry, model)
				: o.kind === 'weapon'
					? weaponKernel(o, carry)
					: chronicledKernel(o, carry);
		if (kernelCache.size >= KERNEL_CACHE_MAX) kernelCache.delete(kernelCache.keys().next().value!);
		kernelCache.set(key, k);
	}
	if (o.kind !== 'character') {
		// Weapon and Chronicled kernels read only their own banner's part of the carry; pass the rest
		// through to the end state.
		return {
			...k,
			ends: k.ends.map((e) => {
				const next: Carry =
					o.kind === 'weapon'
						? { ...carry, weapon: e.carry.weapon }
						: { ...carry, chron: e.carry.chron };
				return { ...e, carry: next, key: carryKey(next) };
			})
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
		first,
		interval: intervalPmf('character'),
		firstMax: first.p.length,
		intervalMax: intervalMax('character'),
		nMax: chain.nMax,
		milestone: chain.milestone,
		milestoneN: chain.milestoneN,
		ends: chain.ends.map((e) => {
			const next: Carry = {
				...carry,
				char: { pity: 0, guaranteed: false, counter: e.counter }
			};
			return { carry: next, key: carryKey(next), byN: e.byN, n: { min: e.min, max: e.max } };
		})
	};
}

/** The weapon chain state when a weapon objective starts. */
export function weaponStartState(o: NormWeaponObjective, guaranteed: boolean): WeaponState {
	return { a: o.a, b: o.b, fp: o.start.fp, chart: o.start.chart, g: guaranteed };
}

const chainCache = new Map<number, WeaponChainResult>();

/** Weapon chain from `s0`, memoized (there are few distinct ones). */
function weaponChain(s0: WeaponState): WeaponChainResult {
	const key = stateIndex(s0);
	let c = chainCache.get(key);
	if (!c) {
		c = runWeaponChain(s0);
		if (chainCache.size >= KERNEL_CACHE_MAX) chainCache.delete(chainCache.keys().next().value!);
		chainCache.set(key, c);
	}
	return c;
}

function weaponKernel(o: NormWeaponObjective, carry: Carry): ObjectiveKernel {
	const chain = weaponChain(weaponStartState(o, carry.weapon.guaranteed));
	const first = firstIntervalPmf('weapon', carry.weapon.pity);
	const next: Carry = { ...carry, weapon: { pity: 0, guaranteed: false } };
	return {
		first,
		interval: intervalPmf('weapon'),
		firstMax: first.p.length,
		intervalMax: intervalMax('weapon'),
		nMax: chain.nMax,
		milestone: [...chain.milestone, ...chain.order],
		milestoneN: [...chain.milestoneN, ...chain.orderN],
		ends: [{ carry: next, key: carryKey(next), byN: chain.end, n: chain.endN }]
	};
}

const chronicledKey = (s: ChronicledSpec) => `${s.needs.join(',')}:${s.items}:${s.fp}${s.toward}`;

const chronicledCache = new Map<string, ChronicledChainResult>();

/** The Chronicled chain for an objective's targets, wish and starting Fate Point, memoized. */
export function chronicledChain(o: NormChronicledObjective): ChronicledChainResult {
	const spec = chronicledSpec(o);
	const key = chronicledKey(spec);
	let chain = chronicledCache.get(key);
	if (!chain) {
		chain = runChronicledChain(spec);
		if (chronicledCache.size >= KERNEL_CACHE_MAX)
			chronicledCache.delete(chronicledCache.keys().next().value!);
		chronicledCache.set(key, chain);
	}
	return chain;
}

function chronicledKernel(o: NormChronicledObjective, carry: Carry): ObjectiveKernel {
	const chain = chronicledChain(o);
	const first = firstIntervalPmf('chronicled', carry.chron.pity);
	const next: Carry = { ...carry, chron: { pity: 0 } };
	return {
		first,
		interval: intervalPmf('chronicled'),
		firstMax: first.p.length,
		intervalMax: intervalMax('chronicled'),
		nMax: chain.nMax,
		milestone: chain.curve,
		milestoneN: chain.curveN,
		ends: [{ carry: next, key: carryKey(next), byN: chain.end, n: chain.endN }]
	};
}

/**
 * The plan's starting carried states with their probabilities. Counter odds (Unknown, or from the
 * latest 5★s) expand into one state per counter with positive odds.
 */
export function initialCarries(plan: NormalizedPlan): { carry: Carry; weight: number }[] {
	const { character: ch, weapon, chronicled } = plan.start;
	const make = (counter: Counter): Carry => ({
		char: { pity: ch.pity, guaranteed: ch.guaranteed, counter },
		weapon: { pity: weapon.pity, guaranteed: weapon.guaranteed },
		chron: { pity: chronicled.pity }
	});
	if (typeof ch.counter === 'number') return [{ carry: make(ch.counter), weight: 1 }];
	return ch.counter
		.map((weight, c) => ({ carry: make(c as Counter), weight }))
		.filter((x) => x.weight > 0);
}
