// Plans with 4★ targets (PLAN.md §1.9, §2.13, §6.11): hand checks, the research script's values and
// the engine's rules. `targets-oracle*.test.ts` and the others beside it check them pull by pull.
import { describe, expect, it } from 'vitest';
import { mean } from '../dist/pmf';
import { betweenAt, curveEnd, probAt } from '../dist/prob';
import { rate } from '../model/pity';
import { compute, planOf } from '../testing/compare';
import {
	character,
	chronicled,
	OFF,
	targetInput,
	wanted,
	weapon,
	type TargetStart
} from '../testing/targets';
import { afterTask, computeAfter, computePlan, planTask } from './compute';
import { clearFourStarCaches, computeFourStars, fourStarTask } from './fourstar';
import { validatePlan } from './normalize';
import { counted, SLICE } from './slice';
import { clearTargetCache } from './targets';
import { MAX_PULLS, targetWork } from './targetsize';
import type { FourStarTrack, MilestoneResult, Objective, PlanInput } from './types';

/** The research script's start: pity 0 everywhere, no guarantees, counter 1. */
const ZERO: TargetStart = { four: [0, false] };
/** The script rounds the Radiance rate at counter 2 to 0.0897. */
const model = { radianceCounter2Win: (1 + 0.0897) / 2 };
const lastOf = (input: PlanInput) => compute(input).milestones.at(-1)!;
const errors = (input: PlanInput) =>
	validatePlan(input)
		.filter((x) => x.severity === 'error')
		.map((x) => `${x.path}:${x.code}`);

describe('4★ targets: values from research/fourstar_target.mjs', () => {
	const alone = (o: Objective, x: FourStarTrack) => lastOf(targetInput([o], [x], ZERO));
	const char = character('a', 0, OFF);
	const list = (n: number) =>
		chronicled('a', 'character', [1], { ...OFF, pool: { characters4: n, weapons4: n } });
	const listed = { a: 'in-list' } as const;
	it.for<[string, () => MilestoneResult, number]>([
		['a featured character', () => alone(char, wanted('x', 'character', 'a', 1)), 34.529349929029],
		['its C6', () => alone(char, wanted('x', 'character', 'a', 7)), 242.157006878024],
		[
			'a weapon',
			() => alone(weapon('a', 1, 0, OFF), wanted('x', 'weapon', 'a', 1)),
			42.194338055744
		],
		[
			'its R5',
			() => alone(weapon('a', 1, 0, OFF), wanted('x', 'weapon', 'a', 5)),
			211.333309150303
		],
		[
			'one of 4 listed',
			() => alone(list(4), wanted('x', 'character', 'a', 1, listed)),
			61.433254100441
		],
		['its C6', () => alone(list(4), wanted('x', 'character', 'a', 7, listed)), 430.595550138619],
		[
			'one of 23 weapons',
			() => alone(list(23), wanted('x', 'weapon', 'a', 1, listed)),
			353.685824898615
		]
	])('%s alone', ([, run, want]) => {
		expect(mean(run().pmf)).toBeCloseTo(want, 9);
	});

	const c0 = [character('a', 0), character('b', 0)];
	it('a C0 and a C6 on one card, then a C0 from the state it leaves', () => {
		const input = {
			...targetInput(c0, [wanted('x', 'character', 'a', 7, { b: 'none' })], ZERO),
			model
		};
		const { milestones } = compute(input);
		expect(mean(milestones.at(-2)!.pmf)).toBeCloseTo(242.871351344241, 9);
		expect(mean(milestones.at(-1)!.pmf)).toBeCloseTo(300.526386082747, 9);
		const after = computeAfter(input, { objectiveId: 'a' })!.milestones;
		expect(after).toHaveLength(1);
		expect(mean(after[0].pmf)).toBeCloseTo(57.655034738507, 9);
		expect(100 * after[0].cdf[60]).toBeCloseTo(57.937422406404, 9);
		// Nothing after it is held up by a 4★: the C0 has its guarantee.
		expect(after[0].guaranteedFrom).toBe(180);
	});

	it('the target on the first or the last card of a phase', () => {
		const phase = [c0[0], { ...c0[1], samePhase: true } as Objective];
		const first = lastOf({
			...targetInput(phase, [wanted('x', 'character', 'a', 7)], ZERO),
			model
		});
		const last = lastOf({ ...targetInput(phase, [wanted('x', 'character', 'b', 7)], ZERO), model });
		expect(100 * first.cdf[300]).toBeCloseTo(52.422598702801, 9);
		expect(mean(last.pmf)).toBeCloseTo(258.293915100956, 9);
		expect(100 * last.cdf[300]).toBeCloseTo(75.453046247027, 9);
		// The later card's pulls bring copies too, so it is never behind.
		for (let N = 0; N <= curveEnd(last); N++)
			expect(last.cdf[N]).toBeGreaterThanOrEqual(first.cdf[N] * (1 - 1e-12));
	});

	it('copies an earlier card on another wish gave', () => {
		const m = lastOf({
			...targetInput(
				[character('a', 6), weapon('b', 1, 0, OFF)],
				[wanted('x', 'weapon', 'b', 5, { a: 'off-banner' })],
				ZERO
			),
			model
		});
		expect(mean(m.pmf)).toBeCloseTo(791.510954717714, 8);
		expect(100 * m.cdf[800]).toBeCloseTo(54.134684614715, 9);
		expect(100 * m.cdf[1000]).toBeCloseTo(94.412605440798, 9);
	});
});

describe('4★ targets', () => {
	it('a first copy on pull 1, with a 4★ due and guaranteed', () => {
		const m = lastOf(
			targetInput([character('a', 0, OFF)], [wanted('x', 'character', 'a', 1)], {
				four: [9, true]
			})
		);
		expect(m.cdf[1]).toBeCloseTo((1 - rate('character', 1)) / 3, 15);
		expect(m.possibleFrom).toBe(1);
	});

	it('leave the cards before them, and their own card’s 5★ copies, as they are without', () => {
		const objectives = [weapon('a', 2, 1), character('b', 2), character('c', 0)];
		const start: TargetStart = { cp: 12, c: 'unknown', wp: 30 };
		const { milestones: without, progress } = computePlan(targetInput(objectives, [], start));
		const { milestones, progress: got } = compute(
			targetInput(objectives, [wanted('x', 'character', 'b', 2)], start)
		);
		// Two weapons' copies and completion, then the character's three.
		expect(milestones.slice(0, 7)).toEqual(without.slice(0, 7));
		expect(got[0]).toEqual(progress[0]);
		// And the DP agrees with the composer on what it doesn't use.
		const all = milestones.filter((m) => m.objectiveId === 'b').map((m) => m.id);
		expect(all).toEqual(['b#1', 'b#2', 'b#3', 'b#x#1', 'b#x#2', 'b#done']);
	});

	it('already met when their card starts, take no pulls there', () => {
		const { milestones } = compute(
			targetInput(
				[character('a', 0), character('b', 0, OFF)],
				[wanted('x', 'character', 'b', 1, { a: 'featured' })],
				{ cp: 80, cg: true, four: [9, true] }
			)
		);
		const [first, done] = milestones;
		// The first card can end on pull 2, its 4★ on pull 1, and both are done then.
		expect(done.pmf.start).toBe(2);
		for (let N = 0; N <= curveEnd(first); N++)
			expect(done.cdf[N]).toBeLessThanOrEqual(first.cdf[N] * (1 + 1e-12));
		// Done on pull 2: the 4★ and then the 5★, or the 5★ and then the 4★, still due and guaranteed.
		const r = (k: number) => rate('character', k);
		const want = ((1 - r(81)) / 3) * r(82) + (r(81) * (1 - r(1))) / 3;
		expect(done.pmf.p[0]).toBeCloseTo(want, 15);
	});

	it('are never guaranteed, and nothing after them is', () => {
		const input = targetInput(
			[character('a', 0), weapon('b', 1, 1), character('c', 0, OFF)],
			[wanted('x', 'character', 'a', 1), wanted('y', 'character', 'c', 2)]
		);
		const { milestones, progress } = compute(input);
		expect(milestones[0].guaranteedFrom).toBe(180);
		for (const m of milestones.slice(1)) {
			expect(m.guaranteedFrom).toBe(Infinity);
			let before = 0;
			for (const N of [...Array(curveEnd(m) + 200).keys(), 20_000, 1_000_000]) {
				const x = probAt(m, N);
				expect(x.exact).not.toBe('one');
				expect(x.p).toBeGreaterThanOrEqual(before - 1e-15);
				expect(x.q).toBeGreaterThan(0);
				before = x.p;
			}
			expect(probAt(m, 1_000_000).bound).toBe('above');
			expect(m.sf.at(-1)).toBeLessThan(1e-18);
		}
		// Only the 4★ can't outlast the 5★s' guarantee; only the 5★s can.
		const [five, four] = progress[0].steps;
		expect(progress[0].by).toBe('part');
		expect(five.to).toBe(Infinity);
		expect(four.to).toBe(179);
		expect(betweenAt(four, 179).p).toBeGreaterThan(0);
		expect(betweenAt(four, 180).exact).toBe('zero');
		expect(betweenAt(five, 100_000).bound).toBe('below');
	});

	it('beside 5★s, one kind or the other is finished by the 5★s’ guarantee', () => {
		const target = wanted('x', 'character', 'a', 7);
		const { progress, milestones } = compute(targetInput([character('a', 2)], [target], ZERO));
		const [x] = progress;
		expect(x.by).toBe('part');
		const five = milestones.findLast((m) => m.kind === 'copy' && !m.fourStar)!;
		expect(five.guaranteedFrom).toBeLessThan(Infinity);
		expect(x.finished[0].guaranteedFrom).toBe(five.guaranteedFrom);
		// Just before, neither may be; from there on, never only the 4★.
		const N = five.guaranteedFrom;
		expect(probAt(x.finished[0], N - 1).exact).toBeNull();
		expect(probAt(x.finished[0], N).exact).toBe('one');
		expect(betweenAt(x.steps[1], N - 1).exact).toBeNull();
		expect(betweenAt(x.steps[1], N).exact).toBe('zero');
		// Past an earlier target, nothing is.
		const after = compute(
			targetInput(
				[character('a', 1), character('b', 1)],
				[target, wanted('y', 'character', 'b', 1)],
				ZERO
			)
		);
		expect(after.progress[1].finished[0].guaranteedFrom).toBe(Infinity);
	});

	it('that would take over 10,000 pulls stop there, with what is left', () => {
		const { milestones } = compute(
			targetInput(
				[
					chronicled('a', 'character', [1], { ...OFF, pool: { characters4: 50 } }),
					character('b', 0)
				],
				[wanted('x', 'character', 'a', 7, { a: 'in-list', b: 'none' })],
				ZERO
			)
		);
		const m = milestones.at(-1)!;
		expect(curveEnd(m)).toBe(MAX_PULLS);
		// The research script's 2.55% still pulling for the 4★, and the few on the next card.
		const [target] = milestones.slice(-2);
		expect(target.sf[MAX_PULLS]).toBeCloseTo(0.0255, 4);
		expect(m.sf[MAX_PULLS]).toBeGreaterThan(target.sf[MAX_PULLS]);
		expect(m.sf[MAX_PULLS]).toBeLessThan(0.028);
		expect(m.cdf[MAX_PULLS] + m.sf[MAX_PULLS]).toBeCloseTo(1, 12);
	});

	it('split a plan that reaches them exactly: P + (1 − P) = 1 at every budget', () => {
		const { milestones, progress } = compute(
			targetInput(
				[character('a', 1), weapon('b', 1), character('c', 0)],
				[
					wanted('x', 'weapon', 'b', 2, { a: 'off-banner', c: 'none' }),
					wanted('y', 'character', 'c', 1, { a: 'featured', b: 'off-banner' })
				],
				{ cp: 40, c: 'unknown', wp: 20 }
			)
		);
		for (const m of milestones)
			for (let N = 0; N <= curveEnd(m); N += 7) expect(m.cdf[N] + m.sf[N]).toBeCloseTo(1, 12);
		for (const { steps } of progress)
			for (const s of steps)
				for (let N = 0; N < s.p.length; N += 7) expect(s.p[N] + s.q[N]).toBeCloseTo(1, 12);
	});

	it('reached milestones of a card with one target alone are its copies', () => {
		const input = targetInput(
			[weapon('a', 1, 0, OFF), weapon('b', 1)],
			[wanted('x', 'weapon', 'a', 3)]
		);
		const ids = compute(input).milestones.map((m) => m.id);
		expect(ids).toEqual(['a#x#1', 'a#x#2', 'a#x#3', 'b#1']);
		const at = (level?: number, fourStar: string | undefined = 'x') =>
			computeAfter(input, { objectiveId: 'a', level, fourStar })?.milestones.map((m) => m.id);
		expect(at(1)).toEqual(['a#x#2', 'a#x#3', 'b#1']);
		expect(at(3)).toEqual(['b#1']);
		expect(at(4)).toBeUndefined();
		expect(at(1, 'y')).toBeUndefined();
		expect(computeAfter(input, { objectiveId: 'a' })).toBeNull();
	});
});

describe('4★ targets: input errors', () => {
	const x = wanted('x', 'character', 'a', 1);
	const run = (o: Objective, f: FourStarTrack[], more: Partial<PlanInput> = {}) =>
		errors({ ...targetInput([o], f), ...more });
	it('name what is wrong', () => {
		expect(run(character('a', 0), [x])).toEqual([]);
		expect(run(character('a', 0, OFF), [])).toEqual(['objectives.0.fiveStar:nothing-wanted']);
		expect(run(character('a', 0), [{ ...x, goal: { ...x.goal!, on: 'gone' } }])).toEqual([
			'fourStars.0.goal.on:goal-card'
		]);
		expect(run(character('a', 0), [wanted('x', 'character', 'a', 1, { a: 'off-banner' })])).toEqual(
			['fourStars.0.goal.on:goal-role']
		);
		expect(run(weapon('a', 1), [wanted('x', 'character', 'a', 1, { a: 'off-banner' })])).toEqual([
			'fourStars.0.goal.on:goal-role'
		]);
		expect(
			run(chronicled('a', 'character', [1]), [wanted('x', 'character', 'a', 1, { a: 'none' })])
		).toEqual(['fourStars.0.goal.on:goal-role']);
		expect(run(character('a', 0), [{ ...x, goal: { on: 'a', current: 3, target: 3 } }])).toEqual([
			'fourStars.0.goal.target:target-not-above-current'
		]);
		expect(run(character('a', 0), [x], { starglitter: { maxedShare: 0 } })).toEqual([
			'fourStars.0.goal:goal-starglitter'
		]);
	});

	it('more 4★s from a Chronicled Wish’s list than it has', () => {
		const list = (n: number, type: 'character' | 'weapon' = 'character') =>
			['x', 'y', 'z', 'v', 'w'].slice(0, n).map((id) => wanted(id, type, 'a', 1, { a: 'in-list' }));
		const card = (characters4: number, weapons4 = 23) =>
			chronicled('a', 'character', [1], { ...OFF, pool: { characters4, weapons4 } });
		expect(run(card(3), list(3))).toEqual([]);
		expect(run(card(1), list(3))).toEqual(['objectives.0.pool.characters4:pool-four-stars']);
		expect(run(card(1, 1), list(2, 'weapon'))).toEqual([
			'objectives.0.pool.weapons4:pool-four-stars'
		]);
		// One only counted takes its share of the list too.
		const [x, y] = list(2);
		expect(run(card(1), [x, { ...y, goal: undefined }])).toEqual([
			'objectives.0.pool.characters4:pool-four-stars'
		]);
		// Without a target each is counted alone, as before there were any.
		expect(
			run(chronicled('a', 'character', [1], { pool: { characters4: 1 } }), [
				{ ...x, goal: undefined },
				{ ...y, goal: undefined }
			])
		).toEqual([]);
	});

	it('past the size that takes too long', () => {
		const three = (n: number) => ['x', 'y', 'z'].map((id) => wanted(id, 'character', 'a', n));
		expect(run(character('a', 0), three(7))).toEqual([]);
		const objectives = [character('a', 0), character('b', 0)];
		expect(errors(targetInput(objectives, three(7)))).toEqual(['fourStars.2.goal:goal-size']);
		expect(errors(targetInput(objectives, three(2)))).toEqual([]);
		expect(targetWork(planOf(targetInput([character('a', 0)], [])))).toBe(0);
	});
});

describe('4★ targets: slices', () => {
	const input = targetInput(
		[character('a', 0), weapon('b', 1), character('c', 0)],
		[wanted('x', 'character', 'a', 3, { c: 'none' }), wanted('y', 'weapon', 'b', 2)]
	);
	/** The most work a task counts in one step, and in all. */
	const steps = (task: Generator<unknown, unknown>) => {
		const start = counted();
		let most = 0;
		for (;;) {
			const before = counted();
			const { done } = task.next();
			most = Math.max(most, counted() - before);
			if (done) return { most, total: counted() - start };
		}
	};
	it('yield every slice of work, and give what the whole run does', () => {
		clearTargetCache();
		clearFourStarCaches();
		for (const [name, task] of [
			['the plan', () => planTask(input)],
			['after a milestone', () => afterTask(input, { objectiveId: 'a' })],
			['the copies', () => fourStarTask(input)!]
		] as const) {
			const { most, total } = steps(task());
			expect(most, name).toBeLessThan(1.5 * SLICE);
			expect(total, name).toBeGreaterThan(20 * SLICE);
		}
		const { done, value } = planTask(targetInput([character('a', 1)], [])).next();
		expect(done).toBe(true);
		expect(value!.milestones).toHaveLength(2);
	});

	it('count none of the copies past their own limit, but average them', () => {
		const big = targetInput(
			[character('a', 6), character('b', 0)],
			[
				wanted('x', 'character', 'a', 5, { b: 'none' }),
				{ id: 'y', type: 'character', roles: { a: 'featured', b: 'none' } }
			]
		);
		const [x, y] = computeFourStars(big)!;
		expect(x.dist).not.toBeNull();
		expect(y.uncounted).toBe(true);
		expect(y.dist).toBeNull();
		// It is featured on the same pulls as the target, so it comes as often.
		expect(y.total).toBeCloseTo(x.total, 10);
		expect(x.total).toBeGreaterThan(5);
	});
});
