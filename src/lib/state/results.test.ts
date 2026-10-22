import { describe, expect, it } from 'vitest';
import { computePlan, formatProb, probAt, type PlanResult } from '#lib/engine/index.js';
import { milestoneColors, objectiveColor } from '../components/charts/palette';
import {
	chain,
	outcomesAt,
	pmfAt,
	pullsNeeded,
	quantileOf,
	seriesOf,
	tableRows,
	xMax
} from './results';
import { defaultPlan, newCharacter, newWeapon, toPlanInput, type UiPlan } from './schema';

/** C0–C2 of one character, then both weapons (A1 + B1) on the next banner, at a 300-pull budget. */
function mixedPlan(): PlanResult {
	const p: UiPlan = defaultPlan();
	const weapon = newWeapon();
	weapon.secondary = { name: '', current: 0, target: 1 };
	p.objectives = [{ ...newCharacter(), target: 2 }, weapon];
	p.budget.pulls = 300;
	const res = computePlan(toPlanInput(p));
	expect(res.ok).toBe(true);
	return res;
}

function singlePlan(build: (p: UiPlan) => void): PlanResult {
	const p = defaultPlan();
	build(p);
	return computePlan(toPlanInput(p));
}

const last = <T>(xs: T[]) => xs[xs.length - 1];

describe('series and chain', () => {
	it('numbers milestones within their objective and colors them on its ramp', () => {
		const res = mixedPlan();
		const s = seriesOf(res);
		expect(s.map((x) => [x.m.objectiveIndex, x.step])).toEqual([
			[0, 0],
			[0, 1],
			[0, 2],
			[1, 0],
			[1, 1],
			[1, 2]
		]);
		expect(s.map((x) => x.color)).toEqual([...milestoneColors(0, 3), ...milestoneColors(1, 3)]);
	});

	it('a lone milestone wears its objective slot color', () => {
		const s = seriesOf(singlePlan(() => {}));
		expect(s).toHaveLength(1);
		expect(s[0].color).toEqual(objectiveColor(0));
	});

	it('keeps every copy but only completion of a two-weapon objective', () => {
		const res = mixedPlan();
		expect(chain(res).map((m) => m.label)).toEqual([
			...res.milestones.slice(0, 3).map((m) => m.label),
			last(res.milestones).label
		]);
		expect(last(chain(res)).kind).toBe('complete');
	});

	it('keeps every copy of a single-weapon objective', () => {
		const res = singlePlan((p) => {
			p.objectives = [{ ...newWeapon(), primary: { name: '', current: 0, target: 3 } }];
		});
		expect(chain(res)).toEqual(res.milestones);
		expect(chain(res)).toHaveLength(3);
	});
});

describe('where you will end up', () => {
	it('sums to 1 at every budget, with P and 1 − P consistent', () => {
		const res = mixedPlan();
		const end = last(chain(res)).guaranteedFrom;
		for (let N = 0; N <= end + 5; N++) {
			const out = outcomesAt(res, N);
			expect(out).toHaveLength(5);
			const sum = out.reduce((a, o) => a + o.prob.p, 0);
			expect(Math.abs(sum - 1), `N=${N}`).toBeLessThan(1e-12);
			for (const o of out) {
				expect(o.prob.p).toBeGreaterThanOrEqual(0);
				expect(Math.abs(o.prob.p + o.prob.q - 1), `N=${N}`).toBeLessThan(1e-12);
			}
		}
	});

	it('is exactly nothing at 0 pulls and exactly everything from the last guarantee', () => {
		const res = mixedPlan();
		const at0 = outcomesAt(res, 0);
		expect(at0[0]).toMatchObject({ m: null, prob: { p: 1, q: 0, exact: 'one' } });
		for (const o of at0.slice(1)) expect(o.prob).toEqual({ p: 0, q: 1, exact: 'zero' });

		const end = outcomesAt(res, last(chain(res)).guaranteedFrom);
		expect(last(end).prob.exact).toBe('one');
		for (const o of end.slice(0, -1)) expect(o.prob.exact).toBe('zero');
	});

	it('each step is P(reach it) − P(reach the next)', () => {
		const res = mixedPlan();
		const c = chain(res);
		const out = outcomesAt(res, 200);
		c.forEach((m, i) => {
			const next = c[i + 1] ? probAt(c[i + 1], 200).p : 0;
			expect(out[i + 1].prob.p).toBeCloseTo(probAt(m, 200).p - next, 14);
		});
	});

	it('keeps the Starglitter-mode floor, so unresolved chances show as the floor', () => {
		// Unowned → C6 at t = 0: at 172 fates P(no copy yet) is below the 10⁻¹² floor.
		const res = singlePlan((p) => {
			p.objectives = [{ ...newCharacter(), target: 6 }];
			p.budget.starglitter = { on: true, maxedShare: 0 };
		});
		const steps = outcomesAt(res, 172);
		expect(steps[0].prob.p).toBeLessThan(1e-12);
		expect(formatProb(steps[0].prob, 'full').text).toBe('< 1 × 10⁻¹⁰\u202f%');
		for (const s of steps) expect(s.prob.floor).toBeGreaterThan(0);
	});

	it('is empty without milestones', () => {
		const res = computePlan({ ...toPlanInput(defaultPlan()), objectives: [] });
		expect(outcomesAt(res, 100)).toEqual([]);
	});
});

describe('pulls needed', () => {
	it('orders the quantiles within the support', () => {
		for (const m of mixedPlan().milestones) {
			const n = pullsNeeded(m);
			const order = [n.possibleFrom, n.q05, n.q25, n.median, n.q75, n.q95, n.guaranteedFrom];
			expect(order).toEqual([...order].sort((a, b) => a - b));
			expect(n.mean).toBeGreaterThan(n.possibleFrom);
			expect(n.mean).toBeLessThan(n.guaranteedFrom);
		}
	});

	it('a quantile is the first budget whose chance reaches it', () => {
		for (const m of mixedPlan().milestones) {
			for (const x of [0.05, 0.5, 0.9, 0.99]) {
				const N = quantileOf(m, x);
				expect(probAt(m, N).p).toBeGreaterThanOrEqual(x);
				expect(probAt(m, N - 1).p).toBeLessThan(x);
			}
		}
	});

	it('a guaranteed featured 5★ takes 62.30 pulls on average', () => {
		const res = singlePlan((p) => {
			p.start.character.guaranteed = true;
		});
		const n = pullsNeeded(res.milestones[0]);
		expect(n.mean.toFixed(2)).toBe('62.30');
		expect([n.possibleFrom, n.guaranteedFrom]).toEqual([1, 90]);
	});

	it('the pmf sums to 1 and is 0 outside its support', () => {
		for (const m of mixedPlan().milestones) {
			let sum = 0;
			for (let N = 0; N <= m.guaranteedFrom + 1; N++) sum += pmfAt(m, N);
			expect(sum).toBeCloseTo(1, 12);
			expect(pmfAt(m, m.possibleFrom - 1)).toBe(0);
			expect(pmfAt(m, m.guaranteedFrom + 1)).toBe(0);
		}
	});
});

describe('chart range and table', () => {
	it('covers the 99.9th percentile and 1.25× the budget, on a round number', () => {
		const res = mixedPlan();
		for (const budget of [null, 50, 300, 900]) {
			const x = xMax(res, budget, false);
			expect(x % 25, `budget ${budget}`).toBe(0);
			expect(x).toBeGreaterThanOrEqual((budget ?? 0) * 1.25);
			for (const m of res.milestones) expect(probAt(m, x).p).toBeGreaterThanOrEqual(0.999);
		}
	});

	it('the full range runs to the last guarantee', () => {
		const res = mixedPlan();
		const end = Math.max(...res.milestones.map((m) => m.guaranteedFrom));
		expect(xMax(res, 100, true)).toBe(end);
		expect(xMax(res, end + 40, true)).toBe(end + 40);
	});

	it('falls back to the budget without milestones', () => {
		const res = computePlan({ ...toPlanInput(defaultPlan()), objectives: [] });
		expect(xMax(res, 100, false)).toBe(125);
		expect(xMax(res, null, false)).toBe(10);
	});

	it('rows carry the chance at the budget and the pulls for the confidence', () => {
		const res = mixedPlan();
		const rows = tableRows(res.milestones, 300, 0.9);
		rows.forEach((r, i) => {
			expect(r.atBudget).toEqual(probAt(res.milestones[i], 300));
			expect(r.atConfidence).toBe(quantileOf(res.milestones[i], 0.9));
		});
		expect(tableRows(res.milestones, null, 0.5).every((r) => r.atBudget === null)).toBe(true);
	});
});
