import { describe, expect, it } from 'vitest';
import { enumerateSupport } from '../testing/paths';
import { charPlan, SMALL_PLANS, type CharPlanSpec } from '../testing/plans';
import { computePlan } from './compute';
import { normalizePlan } from './normalize';
import { analyzeSupport } from './support';

function support(spec: CharPlanSpec) {
	const { plan } = normalizePlan(charPlan(spec));
	return analyzeSupport(plan!).flat();
}

describe('exact support analysis (PLAN.md §2.7, §6.4)', () => {
	it('C0 from pity 0, not guaranteed: 180 at counter 1, 90 at counter 3', () => {
		expect(support({ objectives: [[-1, 0]], counter: 1 })).toEqual([
			{ possibleFrom: 1, guaranteedFrom: 180 }
		]);
		expect(support({ objectives: [[-1, 0]], counter: 3 })).toEqual([
			{ possibleFrom: 1, guaranteedFrom: 90 }
		]);
	});

	it('counter 2: 180 by default, 90 when the setting is 100%', () => {
		expect(support({ objectives: [[-1, 0]], counter: 2 })[0].guaranteedFrom).toBe(180);
		expect(support({ objectives: [[-1, 0]], counter: 2, counter2Win: 1 })[0].guaranteedFrom).toBe(
			90
		);
		expect(
			support({ objectives: [[-1, 0]], counter: 2, counter2Win: 0.999 })[0].guaranteedFrom
		).toBe(180);
	});

	it('uses the first interval from the starting pity', () => {
		expect(support({ objectives: [[-1, 0]], guaranteed: true, counter: 1, pity: 80 })).toEqual([
			{ possibleFrom: 1, guaranteedFrom: 10 }
		]);
		expect(support({ objectives: [[-1, 0]], counter: 1, pity: 89 })[0].guaranteedFrom).toBe(1 + 90);
	});

	it('worst-case Radiance cycles for C6 from not owned', () => {
		// Counter 1: lose, guarantee, lose, guarantee, Radiance (5 5★s per 3 copies), repeating:
		// copies 1–7 need 2, 2, 1, 2, 2, 1, 2 = 12 5★s.
		const s = support({ objectives: [[-1, 6]], counter: 1 });
		expect(s.map((x) => x.guaranteedFrom)).toEqual([180, 360, 450, 630, 810, 900, 1080]);
		expect(s.map((x) => x.possibleFrom)).toEqual([1, 2, 3, 4, 5, 6, 7]);
		// Counter 0 allows three losses before the first forced Radiance, which delays the middle
		// copies but not C6 (five losses in seven copies either way).
		expect(support({ objectives: [[-1, 6]], counter: 0 }).map((x) => x.guaranteedFrom)).toEqual([
			180, 360, 540, 630, 810, 990, 1080
		]);
		// With w₂ = 100% losses stop at counter 2: lose, guarantee, win, … at most 2 per 2 copies + 1.
		expect(
			support({ objectives: [[-1, 6]], counter: 1, counter2Win: 1 }).at(-1)!.guaranteedFrom
		).toBe(990);
	});

	it('agrees with brute-force path enumeration', () => {
		const specs: CharPlanSpec[] = [
			...SMALL_PLANS,
			{ objectives: [[-1, 6]], counter: 'unknown' },
			{
				objectives: [
					[-1, 2],
					[0, 3],
					[4, 6]
				],
				counter: 'unknown',
				pity: 10
			},
			{
				objectives: [
					[1, 4],
					[-1, 2]
				],
				counter: 0,
				guaranteed: false,
				counter2Win: 1
			},
			{
				objectives: [
					[1, 4],
					[-1, 2]
				],
				counter: 3,
				guaranteed: true,
				counter2Win: 0.5
			}
		];
		for (const spec of specs) {
			const { plan } = normalizePlan(charPlan(spec));
			expect(analyzeSupport(plan!).flat(), JSON.stringify(spec)).toEqual(enumerateSupport(plan!));
		}
	});

	it('float curves are exactly 0 below and exactly complete from the thresholds', () => {
		for (const spec of SMALL_PLANS) {
			for (const m of computePlan(charPlan(spec)).milestones) {
				expect(m.cdf[m.possibleFrom - 1]).toBe(0);
				expect(m.cdf[m.possibleFrom]).toBeGreaterThan(0);
				expect(m.sf[m.guaranteedFrom - 1]).toBeGreaterThan(0);
				expect(m.sf[m.guaranteedFrom]).toBe(0);
			}
		}
	});
});
