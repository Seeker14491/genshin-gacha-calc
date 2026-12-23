// 4★ targets in the results' views (PLAN.md §1.9, §2.13, §4.3 item 7): names, colors, the chain, the
// outcome bar's steps, assumptions, and the 4★ tab beside them.
import { describe, expect, it } from 'vitest';
import {
	computeAfter,
	computeFourStars,
	computePlan,
	curveEnd,
	probAt,
	probByEnd,
	type FourStarType,
	type MilestoneResult,
	type PlanResult
} from '#lib/engine/index.js';
import { fourStarColors, milestoneColors } from '../components/charts/palette';
import { PlanStore } from './plan.svelte.js';
import {
	assumedIn,
	assumedOutcomeSteps,
	assumedSeries,
	canAssume,
	chain,
	copyNote,
	copyOutcomesAt,
	fourStarItems,
	fourStarRows,
	guaranteedText,
	named,
	outcomeSteps,
	neededText,
	planEndText,
	pmfProbAt,
	pullsNeeded,
	refOf,
	seriesOf
} from './results';
import {
	defaultPlan,
	newCharacter,
	newChronicled,
	newFourStar,
	newWeapon,
	toPlanInput,
	type UiObjective
} from './schema';

interface Goal {
	name: string;
	card: number;
	target: number;
	current?: number;
	type?: FourStarType;
}

/** A plan of `objectives` with 4★ targets, the counter and 4★ pity known, which computes faster. */
function planWith(objectives: UiObjective[], goals: Goal[]) {
	const store = new PlanStore();
	store.plan = { ...defaultPlan(), objectives };
	store.plan.start.character.counter = 1;
	for (const start of [store.plan.start.character, store.plan.start.weapon])
		start.fourStar.known = true;
	for (const g of goals) {
		const j = store.addNewGoal(g.card, g.type ?? 'character');
		const f = store.plan.fourStars[j];
		f.name = g.name;
		f.goal!.target = g.target;
		if (g.current !== undefined) f.goal!.current = g.current;
	}
	return store;
}
const furina = (): UiObjective => ({ ...newCharacter(), id: 'furina', name: 'Furina' });
const weapons = (): UiObjective => ({
	...newWeapon(),
	id: 'arms',
	primary: { name: 'A', current: 0, target: 1 },
	secondary: { name: 'B', current: 0, target: 1 }
});
const result = (store: PlanStore): PlanResult => {
	const r = computePlan(toPlanInput(store.plan));
	expect(r.issues.filter((x) => x.severity === 'error')).toEqual([]);
	return named(r, store.plan.fourStars);
};
const labels = (r: PlanResult) => r.milestones.map((m) => m.label);
const sum = (steps: { prob: { p: number } }[]) => steps.reduce((n, s) => n + s.prob.p, 0);
const COUNTS = [0, 1, 40, 90, 160, 179, 180, 300, 700];

describe('milestones with 4★ targets', () => {
	const store = planWith(
		[furina(), { ...newCharacter(), id: 'next', name: 'Next' }],
		[{ name: 'Xiangling', card: 0, current: 2, target: 4 }]
	);
	const r = result(store);

	it('are named as the plan names the 4★s, and never by a stale stand-in alone', () => {
		expect(labels(r)).toEqual([
			'Furina C0',
			'Xiangling C3',
			'Xiangling C4',
			'Furina + Xiangling',
			'Next C0'
		]);
		const raw = computePlan(toPlanInput(store.plan));
		// The 4★ just removed, its result still on screen.
		expect(labels(named(raw, []))).toEqual([
			'Furina C0',
			'4★ character 1 C3',
			'4★ character 1 C4',
			'Furina + 4★',
			'Next C0'
		]);
		const plain = computePlan(toPlanInput(defaultPlan()));
		expect(named(plain, [])).toBe(plain);
	});

	it('take the 4★’s hue for its copies and the card’s for the rest', () => {
		const series = seriesOf(r, store.plan.fourStars);
		const [c0, done] = milestoneColors(0, 2);
		expect(series.map((s) => s.color)).toEqual([
			c0,
			...fourStarColors(0, 2),
			done,
			milestoneColors(1, 1)[0]
		]);
		expect(series.map((s) => s.step)).toEqual([0, 1, 2, 3, 0]);
	});

	it('are on the chain by the card’s completion alone', () => {
		expect(chain(r).map((m) => m.label)).toEqual(['Furina + Xiangling', 'Next C0']);
		expect(r.milestones.filter((m) => canAssume(r, m)).map((m) => m.label)).toEqual([
			'Furina + Xiangling'
		]);
	});

	it('split the outcomes by which kind is finished, and add up to 1', () => {
		const series = seriesOf(r, store.plan.fourStars);
		for (const N of COUNTS) {
			const steps = outcomeSteps(r, series, N);
			expect(steps.map((s) => s.label)).toEqual([
				'Neither Furina C0 nor Xiangling C4',
				'Only Furina C0 finished',
				'Only Xiangling C4 finished',
				'Furina + Xiangling',
				'Next C0'
			]);
			expect(sum(steps)).toBeCloseTo(1, 12);
			expect(steps.every((s) => s.color)).toBe(true);
		}
		// Furina is guaranteed by 180 pulls, so from there it is never neither, nor the 4★ alone.
		const at180 = outcomeSteps(r, series, 180).map((s) => s.prob.exact);
		expect(at180.slice(0, 3)).toEqual(['zero', null, 'zero']);
	});

	it('assumed reached, give the later ones within the same count and in pulls after it', () => {
		const done = r.milestones.find((m) => m.kind === 'complete')!;
		const ref = refOf(done);
		expect(ref).toEqual({ objectiveId: 'furina' });
		expect(assumedIn(r, ref)).toBe(done);
		const series = seriesOf(r, store.plan.fourStars);
		const same = { k: done, mode: 'same' as const, rest: null };
		const steps = assumedOutcomeSteps(r, series, same, 300)!;
		expect(steps.map((s) => s.label)).toEqual(['Furina + Xiangling', 'Next C0']);
		expect(sum(steps)).toBeCloseTo(1, 12);
		const rest = named(computeAfter(toPlanInput(store.plan), ref)!, store.plan.fourStars);
		const after = assumedSeries(r, series, { k: done, mode: 'after', rest });
		expect(after.filter((s) => !s.assumed).map((s) => s.m.label)).toEqual(['Next C0']);
		// Its state after the target varies, but the next C0 comes sooner counted from there.
		expect(probAt(after.at(-1)!.m, 100).p).toBeGreaterThan(probAt(series.at(-1)!.m, 100).p);
	});
});

describe('a card that wants only 4★s', () => {
	it('with one is on the chain copy by copy', () => {
		const store = planWith([furina()], [{ name: 'Xiangling', card: 0, target: 1 }]);
		store.setFiveStar(0, false);
		const r = result(store);
		expect(labels(r)).toEqual(['Xiangling C0', 'Xiangling C1']);
		const [c0] = r.milestones;
		const { id } = store.plan.fourStars[0];
		expect(refOf(c0)).toEqual({ objectiveId: 'furina', fourStar: id, level: 0 });
		expect(assumedIn(r, refOf(c0))).toBe(c0);
		expect(assumedIn(r, { objectiveId: 'furina', level: 0 })).toBeNull();
		const steps = outcomeSteps(r, seriesOf(r, store.plan.fourStars), 60);
		expect(steps.map((s) => s.label)).toEqual(['No milestone yet', 'Xiangling C0', 'Xiangling C1']);
		expect(sum(steps)).toBeCloseTo(1, 12);
	});

	it('with two shows which one alone, and with three how many', () => {
		const of = (names: string[]) => {
			const store = planWith(
				[furina()],
				names.map((name) => ({ name, card: 0, target: 0 }))
			);
			store.setFiveStar(0, false);
			const r = result(store);
			return COUNTS.map((N) => {
				const steps = outcomeSteps(r, seriesOf(r, store.plan.fourStars), N);
				expect(sum(steps)).toBeCloseTo(1, 12);
				return steps.map((s) => s.label);
			})[0];
		};
		expect(of(['X', 'Y'])).toEqual(['No milestone yet', 'Only X C0', 'Only Y C0', 'X + Y']);
		expect(of(['X', 'Y', 'Z'])).toEqual([
			'No milestone yet',
			'1 of 3 4★s finished',
			'2 of 3 4★s finished',
			'X + Y + Z'
		]);
	});
});

describe('a card with several 5★s and several 4★ targets', () => {
	it('counts each kind as one', () => {
		const goal = { card: 0, target: 1, type: 'weapon' as const };
		const store = planWith(
			[weapons()],
			[
				{ ...goal, name: 'X' },
				{ ...goal, name: 'Y' }
			]
		);
		const r = result(store);
		expect(labels(r)).toEqual(['A R1', 'B R1', 'X R1', 'Y R1', 'A + B + X + Y']);
		const series = seriesOf(r, store.plan.fourStars);
		const color = new Map(series.map((s) => [s.m.label, s.color]));
		for (const N of COUNTS) {
			const steps = outcomeSteps(r, series, N);
			expect(steps.map((s) => s.label)).toEqual([
				'Neither the 5★s nor the 4★s',
				'Only the 5★s finished',
				'Only the 4★s finished',
				'A + B + X + Y'
			]);
			expect(sum(steps)).toBeCloseTo(1, 12);
			expect(steps[1].color).toEqual(color.get('B R1'));
			expect(steps[2].color).toEqual(color.get('Y R1'));
			// No milestone of its own, so nothing else is marked with it.
			expect(series.some((s) => s.m.id === steps[1].id)).toBe(false);
		}
	});
});

describe('the 4★ tab with a target in the plan', () => {
	const store = planWith([furina()], [{ name: 'Xiangling', card: 0, current: 2, target: 4 }]);
	const r = result(store);
	const counts = computeFourStars(toPlanInput(store.plan))!;
	const [item] = fourStarItems(store.plan, counts);
	const series = item.series!.map((s) => s.m);

	it('counts from the level the target starts at', () => {
		expect(series.map((m) => m.label)).toEqual([
			'Xiangling C3',
			'Xiangling C4',
			'Xiangling C5',
			'Xiangling C6'
		]);
		expect(series.map((m) => m.level)).toEqual([3, 4, 5, 6]);
		const steps = copyOutcomesAt(item, 100);
		expect(steps.map((s) => s.label)[0]).toBe('No copies');
		expect(sum(steps)).toBeCloseTo(1, 12);
	});

	it('gives a first card’s target the chances the objectives tab does', () => {
		const copies = r.milestones.filter((m) => m.fourStar);
		expect(copies.map((m) => m.label)).toEqual(['Xiangling C3', 'Xiangling C4']);
		copies.forEach((m, i) => {
			for (const N of COUNTS) {
				const [a, b] = [probAt(m, N), probAt(series[i], N)];
				expect(Math.abs(a.p - b.p)).toBeLessThan(1e-12);
				expect(Math.abs(a.q - b.q)).toBeLessThan(1e-12);
			}
		});
	});

	it('reads what the target needs as certain by the plan’s end, and the rest as it is', () => {
		const by = series.map((m) => planEndText(m, 2));
		expect(by.slice(0, 2)).toEqual(['100%', '100%']);
		for (const m of series.slice(2)) {
			expect(m.cdf[curveEnd(m)]).toBeLessThan(0.9);
			expect(planEndText(m, 2)).toMatch(/^\d+\.\d\d%$/);
		}
		// At a number of pulls, though, it is never certain.
		const far = curveEnd(series[0]) + 500;
		expect(probAt(series[0], far)).toMatchObject({ exact: null, bound: 'above' });
		expect(probAt(series[2], far).bound).toBeUndefined();
	});

	it('has no last pull', () => {
		for (const m of series) {
			const n = pullsNeeded(m);
			expect(guaranteedText(n.guaranteedFrom)).toBe('Never');
			expect(n.mean).toBeNull();
			const far = pmfProbAt(m, curveEnd(m) + 10);
			expect(far.bound).toBe('below');
			expect(far.p).toBeLessThan(1e-15);
		}
		expect(pullsNeeded(series[0]).median).not.toBeNull();
	});

	it('says when only the average is worked out', () => {
		const long = counts.map((x) => ({ ...x, dist: null, gain: null, uncounted: true as const }));
		const [only] = fourStarItems(store.plan, long);
		const [row] = fourStarRows(store.plan, long, 'pulls', 100);
		expect(row.total).toBeGreaterThan(2);
		expect(copyNote(only, row, false, null)).toMatch(/only the average is shown/);
	});
});

describe('the 4★ tab with a target that can take over 10,000 pulls', () => {
	// X to C6 on a wish of 50 4★ characters, Y counted beside it: 2.55% still pulling at the end.
	const wish: UiObjective = { ...newChronicled(), id: 'wish', fiveStar: false };
	wish.pool.characters4 = 50;
	const store = planWith([wish], [{ name: 'X', card: 0, target: 6 }]);
	store.plan.fourStars.push({ ...newFourStar(['x']), name: 'Y', roles: { wish: 'in-list' } });
	const counts = computeFourStars(toPlanInput(store.plan))!;
	const [x, y] = fourStarItems(store.plan, counts).map((i) => i.series!.map((s) => s.m));
	const LAST = 10_000;

	it('is sure of the target’s copies by the plan’s end, and only of those', () => {
		expect(curveEnd(y[0])).toBe(LAST);
		expect(x.map((m) => planEndText(m, 2))).toEqual(x.map(() => '100%'));
		// Seven X come before the first Y with chance 2⁻⁷.
		const q = probByEnd(y[0]);
		expect(q).toMatchObject({ exact: null, bound: 'above' });
		expect(q.p).toBeLessThan(1 - 2 ** -7);
		expect(q.p + counts[1].tail!).toBeGreaterThan(1 - 2 ** -7);
		expect(planEndText(y[0], 2)).toMatch(/^> 99\.\d\d%$/);
		// A chance X's copies haven't got to yet is one they will; Y's may never.
		expect(neededText(x[6], 0.99)).toBe('> 10,000');
		expect(neededText(y[6], 0.99)).toBe('—');
		// What is still pulling can bring Y's first copy to one level, but not to another.
		const { p } = q;
		expect(neededText(y[0], p + 0.5 * counts[1].tail!)).toBe('> 10,000');
		expect(neededText(y[0], p + 1.5 * counts[1].tail!)).toBe('—');
	});

	it('gives the average copies as at least those worked out', () => {
		const [row, other] = fourStarRows(store.plan, counts, 'pulls', LAST);
		expect(row).toMatchObject({ totalOver: true, byObjective: [{ title: 'X', over: true }] });
		expect(row.withinOver).toBeUndefined();
		expect(row.total).toBeGreaterThan(6.9);
		expect(row.total).toBeLessThan(7);
		expect(other.totalOver).toBe(true);
		expect(fourStarRows(store.plan, counts, 'pulls', LAST + 1)[0].withinOver).toBe(true);
	});

	it('bounds where the copies end up past its last count', () => {
		const [, item] = fourStarItems(store.plan, counts);
		const at = copyOutcomesAt(item, LAST);
		expect(at.every((s) => s.prob.bound === undefined)).toBe(true);
		const past = copyOutcomesAt(item, LAST + 1);
		expect(past.map((s) => s.prob.bound)).toEqual([...Array(7).fill('below'), 'above']);
		past.slice(0, -1).forEach((s, i) => {
			expect(s.prob.p).toBeGreaterThanOrEqual(at[i].prob.p);
			expect(s.prob.p).toBeLessThan(at[i].prob.p + 0.026);
		});
	});

	it('gives no bound for copies that can’t come at all', () => {
		// R5 of one of 99 weapons, and Y off the list.
		const plan = planWith(
			[{ ...wish, pool: { ...wish.pool, weapons4: 99 } }],
			[{ name: 'W', card: 0, target: 5, type: 'weapon' }]
		).plan;
		plan.fourStars.push({ ...newFourStar(['w']), name: 'Y', roles: { wish: 'none' } });
		const results = computeFourStars(toPlanInput(plan))!;
		expect(results[1].tail).toBeGreaterThan(0.01);
		const [w, none] = fourStarRows(plan, results, 'pulls', LAST + 1);
		expect(w.totalOver).toBe(true);
		expect(none).toMatchObject({ within: 0, total: 0 });
		expect(none).not.toHaveProperty('withinOver');
		expect(none).not.toHaveProperty('totalOver');
		const steps = fourStarItems(plan, results).map((i) => copyOutcomesAt(i, LAST + 1));
		expect(steps[1].map((s) => s.prob.exact)).toEqual(['one', ...Array(7).fill('zero')]);
		expect(steps[0].every((s) => s.prob.exact === null && s.prob.bound)).toBe(true);
	});
});

it('milestones of a plan with targets keep every view’s ids apart', () => {
	const store = planWith([furina()], [{ name: 'X', card: 0, target: 1 }]);
	const ids = result(store).milestones.map((m: MilestoneResult) => m.id);
	expect(new Set(ids).size).toBe(ids.length);
});
