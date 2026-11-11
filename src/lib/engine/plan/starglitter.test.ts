import { describe, expect, it } from 'vitest';
import { probAt } from '../dist/prob';
import { formatProb } from '../format';
import { EVENT_POOL } from '../model/params';
import { PlanCache } from './compose';
import { computePlan } from './compute';
import type { Objective, PlanInput } from './types';

/** Narrow no-break space, as `format.ts` uses. */
const T = '\u202f';

const char = (current: number, target: number, id = 'c'): Objective => ({
	kind: 'character',
	id,
	name: id,
	current: current as never,
	target
});
const weapon = (a: number, id = 'w'): Objective => ({
	kind: 'weapon',
	id,
	primary: { name: id, current: 0, target: a }
});
const plan = (
	objectives: Objective[],
	maxedShare: number,
	o: {
		pity?: number;
		guaranteed?: boolean;
		leftover?: number;
		pool?: { standard5?: number; characters4?: number; weapons4?: number };
	} = {}
): PlanInput => ({
	start: {
		character: { pity: o.pity ?? 0, guaranteed: o.guaranteed ?? false, counter: 1 },
		weapon: { pity: 0, guaranteed: false }
	},
	objectives,
	starglitter: { maxedShare, leftover: o.leftover },
	...(o.pool && { pools: o.pool })
});

describe('Starglitter mode (PLAN.md §2.6)', () => {
	it('funds pulls only with Starglitter that has arrived: the pinned example is 6.6%', () => {
		// Pity 73, guaranteed, C0 → C1, t = 0, 1 fate: the copy's 10 arrive after the pull.
		const res = computePlan(plan([char(0, 1)], 0, { pity: 73, guaranteed: true }));
		expect(res.unit).toBe('fates');
		const m = res.milestones[0];
		expect(probAt(m, 0).exact).toBe('zero');
		expect(probAt(m, 1).p).toBeCloseTo(0.066, 12);
	});

	it('counts leftover Starglitter toward the next fate', () => {
		const res = computePlan(plan([char(0, 1)], 0, { pity: 73, guaranteed: true, leftover: 5 }));
		expect(res.milestones[0].possibleFrom).toBe(0);
		expect(probAt(res.milestones[0], 0).p).toBeCloseTo(0.066, 12);
	});

	it('gives complete distributions in fates with a resolution floor', () => {
		const res = computePlan(plan([char(-1, 2), weapon(1)], 0.5));
		for (const m of res.milestones) {
			const mass = m.pmf.p.reduce((a, b) => a + b, 0);
			expect(Math.abs(mass - 1)).toBeLessThan(1e-9);
			expect(m.floor).toBe(1e-12);
			expect(m.pmf.start).toBeGreaterThanOrEqual(m.possibleFrom);
			expect(m.pmf.start + m.pmf.p.length - 1).toBeLessThanOrEqual(m.guaranteedFrom);
		}
	});

	it('needs fewer fates than pulls, more so with more of the account at C6', () => {
		const pulls = computePlan({ ...plan([char(-1, 0)], 0), starglitter: undefined });
		const median = (m: { cdf: Float64Array }) => m.cdf.findIndex((x) => x >= 0.5);
		const m0 = median(computePlan(plan([char(-1, 0)], 0)).milestones[0]);
		const m1 = median(computePlan(plan([char(-1, 0)], 1)).milestones[0]);
		expect(pulls.unit).toBe('pulls');
		expect(m0).toBeLessThan(median(pulls.milestones[0]));
		expect(m1).toBeLessThan(m0);
	});

	it('exact support: impossible and guaranteed in fates', () => {
		// Worst case, t = 1: 180 pulls, at least 17 4★s (8 featured at 5, 9 weapons at 2), the
		// loss refunds 25: 900 − 58 − 25 = 817 → 164 fates.
		const c0 = computePlan(plan([char(-1, 0)], 1)).milestones[0];
		expect([c0.possibleFrom, c0.guaranteedFrom]).toEqual([1, 164]);
		// C1: at t = 1 a loss pays 25 and funds the next two pulls; at t = 0 it pays nothing.
		expect(computePlan(plan([char(-1, 1)], 1)).milestones[1].possibleFrom).toBe(1);
		expect(computePlan(plan([char(-1, 1)], 0)).milestones[1].possibleFrom).toBe(2);
		// R1 with no Fate Point: two 77-pull intervals; the first 5★ weapon refunds 10.
		const r1 = computePlan(plan([weapon(1)], 0)).milestones[0];
		expect(r1.possibleFrom).toBe(1);
		expect(r1.guaranteedFrom).toBeLessThan(154);
	});

	it('later milestones never look easier than earlier ones', () => {
		const ms = computePlan(plan([char(-1, 3), weapon(2)], 0.25)).milestones;
		for (let i = 1; i < ms.length; i++) {
			const N = Math.floor((ms[i].possibleFrom + ms[i].guaranteedFrom) / 2);
			expect(probAt(ms[i], N).p).toBeLessThanOrEqual(probAt(ms[i - 1], N).p + 1e-3);
		}
	});

	it('validates the slider and the leftover', () => {
		const codes = (input: PlanInput) => computePlan(input).issues.map((i) => i.code);
		expect(codes(plan([char(-1, 0)], 1.5))).toContain('maxed-share');
		expect(codes(plan([char(-1, 0)], 0.5, { leftover: -1 }))).toContain('leftover-range');
	});

	it('takes the Event pools, defaulting to the current ones', () => {
		const objectives = [char(-1, 1), weapon(1)];
		const pmfs = (input: PlanInput) => computePlan(input).milestones.map((m) => [...m.pmf.p]);
		const base = pmfs(plan(objectives, 0));
		expect(pmfs(plan(objectives, 0, { pool: { ...EVENT_POOL.default } }))).toEqual(base);
		// The standard 4★ weapons are for tracked 4★s only.
		expect(pmfs(plan(objectives, 0, { pool: { weapons4: 30 } }))).toEqual(base);
		// More characters to be new: fewer duplicates, so less Starglitter and more fates.
		const more4 = computePlan(plan(objectives, 0, { pool: { characters4: 60 } })).milestones;
		const more5 = computePlan(plan(objectives, 0, { pool: { standard5: 12 } })).milestones;
		const at = (ms: typeof more4, N: number) => probAt(ms[1], N).p;
		const def = computePlan(plan(objectives, 0)).milestones;
		const N = Math.round((def[1].possibleFrom + def[1].guaranteedFrom) / 4);
		expect(at(more4, N)).toBeLessThan(at(def, N));
		expect(at(more5, N)).toBeLessThan(at(def, N));
	});

	it('keeps the cached stages of one pool apart from another', () => {
		const cache = new PlanCache();
		const objectives = [char(-1, 0), weapon(1)];
		const custom = plan(objectives, 0.25, { pool: { standard5: 3, characters4: 40 } });
		const fresh = computePlan(custom).milestones.map((m) => [...m.pmf.p]);
		computePlan(plan(objectives, 0.25), cache);
		expect(computePlan(custom, cache).milestones.map((m) => [...m.pmf.p])).toEqual(fresh);
	});

	it('validates the pools', () => {
		const issues = (pool: { standard5?: number; characters4?: number; weapons4?: number }) =>
			computePlan(plan([char(-1, 0)], 0.5, { pool })).issues.map((i) => [i.path, i.code]);
		for (const bad of [{ standard5: 0 }, { standard5: 21 }, { standard5: 8.5 }])
			expect(issues(bad)).toEqual([['pools.standard5', 'pool-range']]);
		for (const bad of [{ characters4: 39 }, { characters4: 100 }, { characters4: NaN }])
			expect(issues(bad)).toEqual([['pools.characters4', 'pool-range']]);
		for (const bad of [{ weapons4: 4 }, { weapons4: 61 }, { weapons4: NaN }])
			expect(issues(bad)).toEqual([['pools.weapons4', 'pool-range']]);
		expect(issues({ weapons4: 5 })).toEqual([]);
		expect(issues({ standard5: 20, characters4: 40 })).toEqual([]);
		expect(issues({ standard5: 1, characters4: 99 })).toEqual([]);
	});

	it('shows the floor instead of digits it cannot resolve', () => {
		const pr = { p: 1e-14, q: 1 - 1e-14, exact: null, floor: 1e-12 };
		expect(formatProb(pr, 'full').text).toBe(`< 1 × 10⁻¹⁰${T}%`);
		expect(formatProb(pr, 2).text).toBe('< 0.01%');
		expect(formatProb(pr, 2).detail).toContain('does not resolve');
		const near = { p: 1 - 1e-14, q: 1e-14, exact: null, floor: 1e-12 };
		expect(formatProb(near, 'full').text).toBe(`> 99.999${T}999${T}999${T}9%`);
		expect(
			formatProb({ p: 1, q: 0, exact: 'one' }, 2, {
				possibleFrom: 1,
				guaranteedFrom: 164,
				unit: 'fates'
			}).detail
		).toBe('Guaranteed from 164 fates, even with the least Starglitter');
	});
});
