import { describe, expect, it } from 'vitest';
import { probAt } from '../dist/prob';
import { bruteForcePlan } from '../testing/bruteforce';
import { charPlan, SMALL_PLANS } from '../testing/plans';
import { PlanCache } from './compose';
import { computePlan } from './compute';
import { normalizePlan } from './normalize';
import type { Counter } from '../model/character';
import { counterOdds, type FiveStarResult } from '../model/history';
import { DEFAULT_COUNTER2_WIN } from '../model/params';
import type { ConsLevel, CounterEvidence, PlanInput } from './types';

/** |a − b| ≤ tol·max(|a|, |b|), with exact agreement required at 0. */
function expectRelClose(a: number, b: number, tol: number, what: string) {
	if (a === 0 || b === 0) return expect(a, what).toBe(b);
	expect(Math.abs(a - b) / Math.max(Math.abs(a), Math.abs(b)), what).toBeLessThanOrEqual(tol);
}

describe('engine vs pull-by-pull brute force (PLAN.md §6.2)', () => {
	it('matches on both P and 1 − P to 1e-12 relative', () => {
		for (const spec of SMALL_PLANS) {
			const input = charPlan(spec);
			const res = computePlan(input);
			expect(res.ok).toBe(true);
			const maxN = Math.max(...res.milestones.map((m) => m.guaranteedFrom));
			const bf = bruteForcePlan(normalizePlan(input).plan!, maxN);
			res.milestones.forEach((m, i) => {
				for (let N = 0; N <= maxN; N++) {
					const pr = probAt(m, N);
					const tag = `${JSON.stringify(spec)} ${m.label} N=${N}`;
					if (pr.exact === 'zero') expect(bf.p[i][N], tag).toBe(0);
					else if (pr.exact === 'one') expect(bf.q[i][N], tag).toBe(0);
					else {
						expectRelClose(pr.p, bf.p[i][N], 1e-12, `${tag} p`);
						expectRelClose(pr.q, bf.q[i][N], 1e-12, `${tag} q`);
					}
				}
			});
		}
	});
});

describe('computePlan', () => {
	it('labels milestones by constellation and keeps plan order', () => {
		const res = computePlan(
			charPlan({
				objectives: [
					[-1, 1],
					[4, 5]
				]
			})
		);
		expect(res.milestones.map((m) => [m.id, m.label, m.level])).toEqual([
			['o0#1', 'Char 1 C0', 0],
			['o0#2', 'Char 1 C1', 1],
			['o1#1', 'Char 2 C5', 5]
		]);
	});

	it('pmfs are complete distributions', () => {
		const res = computePlan(
			charPlan({
				objectives: [
					[-1, 6],
					[-1, 6]
				],
				counter: 'unknown'
			})
		);
		for (const m of res.milestones) {
			const s = m.pmf.p.reduce((a, b) => a + b, 0);
			expect(Math.abs(s - 1)).toBeLessThan(1e-12);
		}
	});

	it('handles an extreme plan (C6 + C6 + C6, Unknown counter) quickly', () => {
		const input = charPlan({
			objectives: [
				[-1, 6],
				[-1, 6],
				[-1, 6]
			],
			counter: 'unknown'
		});
		const t0 = performance.now();
		const res = computePlan(input);
		const ms = performance.now() - t0;
		expect(res.milestones).toHaveLength(21);
		expect(res.milestones.at(-1)!.guaranteedFrom).toBe(3240);
		expect(ms).toBeLessThan(2000);
	});

	it('reuses cached prefixes and returns identical results', () => {
		const cache = new PlanCache();
		const a = computePlan(
			charPlan({
				objectives: [
					[-1, 2],
					[0, 1],
					[-1, 0]
				]
			}),
			cache
		);
		const b = computePlan(
			charPlan({
				objectives: [
					[-1, 2],
					[0, 1],
					[3, 4]
				]
			}),
			cache
		);
		const fresh = computePlan(
			charPlan({
				objectives: [
					[-1, 2],
					[0, 1],
					[3, 4]
				]
			})
		);
		expect(b.milestones[0].pmf).toBe(a.milestones[0].pmf); // prefix reused, not recomputed
		b.milestones.forEach((m, i) =>
			expect(Array.from(m.cdf)).toEqual(Array.from(fresh.milestones[i].cdf))
		);
	});

	it('keeps Starglitter prefixes apart for the same copies from another constellation', () => {
		// C0 and C0 → C1 both pull one copy, but only the second refunds 10 Starglitter.
		const input = (first: [-1 | 0, number]): PlanInput => ({
			...charPlan({ objectives: [first, [-1, 0]] }),
			starglitter: { maxedShare: 0 }
		});
		const cache = new PlanCache();
		computePlan(input([-1, 0]), cache);
		const b = computePlan(input([0, 1]), cache);
		const fresh = computePlan(input([0, 1]));
		b.milestones.forEach((m, i) =>
			expect(Array.from(m.cdf)).toEqual(Array.from(fresh.milestones[i].cdf))
		);
	});

	it('reports input errors instead of computing', () => {
		const bad = (patch: (p: PlanInput) => void) => {
			const input = charPlan({ objectives: [[-1, 0]] });
			patch(input);
			return computePlan(input);
		};
		const codes = (r: ReturnType<typeof computePlan>) => r.issues.map((i) => i.code);
		expect(codes(bad((p) => (p.model = { radianceCounter2Win: 0.49 })))).toEqual([
			'counter2-range'
		]);
		expect(codes(bad((p) => (p.model = { radianceCounter2Win: 1.01 })))).toEqual([
			'counter2-range'
		]);
		expect(codes(bad((p) => (p.model = { radianceCounter2Win: NaN })))).toEqual(['counter2-range']);
		expect(
			codes(bad((p) => ((p.start.character.guaranteed = true), (p.start.character.counter = 0))))
		).toEqual(['guaranteed-counter-0']);
		expect(codes(bad((p) => (p.start.character.pity = 90)))).toEqual(['pity-range']);
		expect(codes(bad((p) => (p.start.weapon.pity = 80)))).toEqual(['pity-range']);
		expect(codes(bad((p) => ((p.objectives[0] as { target: number }).target = -1)))).toEqual([
			'cons-range'
		]);
		expect(
			codes(
				bad((p) =>
					p.objectives.push({ kind: 'character', id: 'x', name: '', current: 3, target: 3 })
				)
			)
		).toEqual(['target-not-above-current']);
		expect(
			codes(
				bad((p) =>
					p.objectives.push({
						kind: 'weapon',
						id: 'w',
						primary: { name: 'A', current: 5, target: 5 }
					})
				)
			)
		).toEqual(['target-not-above-current']);
		expect(codes(bad((p) => (p.budget = -1)))).toEqual(['budget-range']);
		const recent =
			(r: unknown[], guaranteed = false) =>
			(p: PlanInput) => {
				p.start.character.counter = { recent: r as FiveStarResult[] };
				p.start.character.guaranteed = guaranteed;
			};
		expect(codes(bad(recent(['featured', 'teleported'])))).toEqual(['counter-results']);
		expect(codes(bad(recent(['featured', 'lost', 'lost'])))).toEqual([
			'counter-results-impossible'
		]);
		expect(codes(bad(recent(['lost', 'featured'])))).toEqual(['counter-results-guarantee']);
		expect(codes(bad(recent(['featured'], true)))).toEqual(['counter-results-guarantee']);
		expect(bad(recent(['lost', 'featured'], true)).ok).toBe(true);
		expect(bad(() => {}).ok).toBe(true);
		// Back to 5.0: from counter 1, guaranteed after a 50/50 lost before it.
		const sinceV5 =
			(r: FiveStarResult[], guaranteed: boolean, more: Partial<CounterEvidence> = {}) =>
			(p: PlanInput) => {
				p.start.character.counter = { recent: r, sinceV5: true, ...more };
				p.start.character.guaranteed = guaranteed;
			};
		const twoLosses = sinceV5(['lost', 'featured', 'lost'], true);
		expect(bad(twoLosses).ok).toBe(true);
		// At 100% counter 2 can't lose, so the same 5★s are impossible.
		const at100 = (p: PlanInput) => {
			twoLosses(p);
			p.model = { radianceCounter2Win: 1 };
		};
		expect(codes(bad(at100))).toEqual(['counter-results-impossible']);
		expect(bad(sinceV5([], true, { lostBeforeV5: true })).ok).toBe(true);
		const none = bad(sinceV5([], false, { lostBeforeV5: true }));
		expect(none.issues.map((i) => i.message)).toEqual([
			'Your last 5★ before 5.0 was a lost 50/50, with none since, so the next one is guaranteed featured.'
		]);
		expect(codes(bad(sinceV5(['featured'], false, { lostBeforeV5: 'yes' as never })))).toEqual([
			'counter-results'
		]);
		// The question before 5.0 needs an answer where the 5★s leave it open, as in the helper,
		// and counts only there.
		expect(codes(bad(sinceV5(['featured'], false)))).toEqual(['counter-start']);
		expect(codes(bad(sinceV5([], false)))).toEqual(['counter-start']);
		expect(bad(sinceV5(['featured'], false, { lostBeforeV5: false })).ok).toBe(true);
		expect(bad(sinceV5(['lost'], true, { lostBeforeV5: true })).ok).toBe(true);
	});

	it('a counter from the 5★s since 5.0 is the one they lead to', () => {
		const spec = { objectives: [[-1, 1]] as [ConsLevel, number][], guaranteed: true, pity: 10 };
		const fixed = computePlan(charPlan({ ...spec, counter: 3 }));
		const evidence: CounterEvidence = { recent: ['lost', 'featured', 'lost'], sinceV5: true };
		const replayed = computePlan(charPlan({ ...spec, counter: evidence }));
		replayed.milestones.forEach((m, i) => {
			for (const N of [1, 60, 90, 150, 250]) {
				expect(probAt(m, N)).toEqual(probAt(fixed.milestones[i], N));
			}
		});
	});

	it('a counter from the latest 5★s mixes the plans of each counter by its odds', () => {
		const spec = { objectives: [[-1, 1]] as [ConsLevel, number][], guaranteed: true, pity: 10 };
		const odds = counterOdds(['lost', 'featured'], DEFAULT_COUNTER2_WIN, true)!;
		const mixed = computePlan(charPlan({ ...spec, counter: { recent: ['lost', 'featured'] } }));
		const by = odds.map((w, c) =>
			w > 0 ? computePlan(charPlan({ ...spec, counter: c as Counter })) : null
		);
		mixed.milestones.forEach((m, i) => {
			for (const N of [1, 60, 90, 150, 250]) {
				const want = by.reduce(
					(s, r, c) => s + (r ? odds[c] * probAt(r.milestones[i], N).p : 0),
					0
				);
				expect(probAt(m, N).p).toBeCloseTo(want, 12);
			}
		});
	});

	it('accepts the counter-2 setting at both ends and warns on certain weapon pity', () => {
		for (const w of [0.5, 1]) {
			const input = charPlan({ objectives: [[-1, 0]], counter2Win: w });
			expect(computePlan(input).ok).toBe(true);
		}
		const input = charPlan({ objectives: [[-1, 0]] });
		input.start.weapon.pity = 77;
		const res = computePlan(input);
		expect(res.ok).toBe(true);
		expect(res.issues.map((i) => [i.severity, i.code])).toEqual([
			['warning', 'weapon-pity-certain']
		]);
	});
});
