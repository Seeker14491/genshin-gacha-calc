import { describe, expect, it } from 'vitest';
import {
	computeAfter,
	computeFourStars,
	computePlan,
	formatProb,
	given,
	probAt,
	readAt,
	type MilestoneResult,
	type PlanInput,
	type PlanResult
} from '#lib/engine/index.js';
import { cumulative } from '../engine/dist/pmf';
import {
	fourStarColor,
	fourStarColors,
	milestoneColors,
	objectiveColor
} from '../components/charts/palette';
import {
	assumedIn,
	assumedOutcomeSteps,
	assumedSeries,
	canAssume,
	chain,
	copiesAt,
	copyNote,
	copyOutcomesAt,
	formatMs,
	shownCopies,
	crossing,
	formatCopies,
	fourStarItems,
	fourStarRows,
	fourStarStatus,
	laterThan,
	outcomesAt,
	pmfAt,
	pmfProbAt,
	pullsNeeded,
	quantileOf,
	refOf,
	seriesOf,
	tableRows,
	xMax,
	guaranteedText,
	neededText
} from './results';
import {
	defaultPlan,
	newCharacter,
	newChronicled,
	newFourStar,
	newWeapon,
	toPlanInput,
	type UiPlan
} from './schema';

/** C0–C2 of one character, then both weapons (A1 + B1) on the next banner, at a 300-pull budget. */
function mixedPlan(): PlanResult {
	const p: UiPlan = defaultPlan();
	const weapon = newWeapon();
	weapon.secondary = { name: '', current: 0, target: 1 };
	p.objectives = [{ ...newCharacter(), target: 2 }, weapon];
	p.budget.parts[0].pulls = 300;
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
			expect(out).toHaveLength(7);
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
		const p = (i: number) => probAt(res.milestones[i], 200).p;
		const out = outcomesAt(res, 200);
		expect(out.map((o) => o.label)).toEqual([
			'No milestone yet',
			...res.milestones.slice(0, 3).map((m) => m.label),
			`Only ${res.milestones[3].label}`,
			`Only ${res.milestones[4].label}`,
			res.milestones[5].label
		]);
		// C0, C1, C2; then one weapon of the two, either, and both.
		const either = p(3) + p(4) - p(5);
		const want = [1 - p(0), p(0) - p(1), p(1) - p(2), p(2) - either];
		want.push(p(3) - p(5), p(4) - p(5), p(5));
		out.forEach((o, i) => expect(o.prob.p, o.label).toBeCloseTo(want[i], 13));
		// The steps with one weapon finished point at that weapon's milestone.
		expect(out.slice(4, 6).map((o) => o.m)).toEqual(res.milestones.slice(3, 5));
	});

	it('names the steps that can hold some copies of two weapons', () => {
		const weapon = newWeapon();
		weapon.primary.target = 2;
		weapon.secondary = { name: '', current: 0, target: 1 };
		const labels = (objectives: UiPlan['objectives']) =>
			outcomesAt(
				singlePlan((p) => (p.objectives = objectives)),
				100
			).map((o) => o.label);
		expect(labels([weapon])).toEqual([
			'Neither weapon finished',
			expect.stringMatching(/^Only .* R2 finished$/),
			expect.stringMatching(/^Only .* R1 finished$/),
			expect.stringContaining(' + ')
		]);
		expect(labels([newCharacter(), weapon]).slice(0, 2)).toEqual([
			'No milestone yet',
			expect.stringMatching(/ C0, neither weapon finished$/)
		]);
	});

	it('counts the items finished on a Chronicled card of three or more', () => {
		const res = singlePlan((p) => {
			p.objectives = [
				newCharacter(),
				{
					...newChronicled(),
					targets: [
						{ name: 'A', current: -1, target: 0 },
						{ name: 'B', current: -1, target: 1 },
						{ name: 'C', current: -1, target: 0 }
					]
				}
			];
		});
		const [x] = res.progress;
		expect(x.by).toBe('count');
		const N = 250;
		const out = outcomesAt(res, N);
		expect(out.map((o) => o.label)).toEqual([
			'No milestone yet',
			'Character 1 C0, no character finished',
			'1 of 3 characters finished',
			'2 of 3 characters finished',
			'A + B + C'
		]);
		const at = (c: { cdf: Float64Array; sf: Float64Array }) => probAt(c as never, N).p;
		const complete = last(res.milestones);
		expect(out[2].prob.p).toBeCloseTo(at(x.finished[0]) - at(x.finished[1]), 13);
		expect(out[3].prob.p).toBeCloseTo(at(x.finished[1]) - at(complete), 13);
		expect(out.slice(2, 4).map((o) => o.count)).toEqual([
			{ id: `${x.objectiveId}#finished-1`, color: milestoneColors(1, 3)[0] },
			{ id: `${x.objectiveId}#finished-2`, color: milestoneColors(1, 3)[1] }
		]);
		for (let n = 0; n <= complete.guaranteedFrom + 5; n += 7) {
			const sum = outcomesAt(res, n).reduce((a, o) => a + o.prob.p, 0);
			expect(Math.abs(sum - 1), `N=${n}`).toBeLessThan(1e-12);
		}
	});

	it('names the order two items of a Chronicled card finish in', () => {
		const res = singlePlan((p) => {
			p.objectives = [
				{
					...newChronicled(),
					path: 'weapon',
					targets: [
						{ name: 'A', current: 0, target: 2 },
						{ name: 'B', current: 0, target: 1 }
					]
				}
			];
		});
		expect(outcomesAt(res, 100).map((o) => o.label)).toEqual([
			'Neither weapon finished',
			'Only A R2 finished',
			'Only B R1 finished',
			'A + B'
		]);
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

describe('a milestone assumed reached (PLAN.md §2.12)', () => {
	/** C0–C2, then A1 + B1, then another C0: something follows the two-weapon objective. */
	function plan3() {
		const p: UiPlan = defaultPlan();
		const weapon = newWeapon();
		weapon.secondary = { name: '', current: 0, target: 1 };
		const ids = [p.objectives[0].id, weapon.id];
		p.objectives = [{ ...newCharacter(), target: 2 }, weapon, newCharacter(ids)];
		const input = toPlanInput(p);
		return { input, res: computePlan(input) };
	}

	it('can be any chain milestone with one after it', () => {
		const { res } = plan3();
		const labels = (ms: MilestoneResult[]) => ms.map((m) => m.label);
		const [c0, c1, c2, , , complete, d0] = res.milestones;
		expect(labels(res.milestones.filter((m) => canAssume(res, m)))).toEqual(
			labels([c0, c1, c2, complete])
		);
		expect(canAssume(res, d0)).toBe(false);
		expect(labels(laterThan(res, c1))).toEqual(labels(res.milestones.slice(2)));
		expect(labels(laterThan(res, complete))).toEqual(labels([d0]));
		expect(assumedIn(res, refOf(c1))).toBe(c1);
		expect(assumedIn(res, { objectiveId: c1.objectiveId, level: 5 })).toBeNull();
		expect(assumedIn(res, refOf(res.milestones[3]))).toBeNull();
	});

	it('within the same count, marks what it implies and reads the rest given it', () => {
		const { res } = plan3();
		const series = seriesOf(res);
		const k = res.milestones[1];
		const shown = assumedSeries(res, series, { k, mode: 'same', rest: null });
		expect(shown.map((s) => !!s.assumed)).toEqual([true, true, false, false, false, false, false]);
		expect(shown.map((s) => s.color)).toEqual(series.map((s) => s.color));
		for (const s of shown.filter((s) => !s.assumed)) {
			const j = res.milestones.find((m) => m.id === s.m.id)!;
			expect(readAt(s.m, k.possibleFrom - 1)).toBeNull();
			for (const N of [0, k.possibleFrom, 150, 300, 500])
				expect(readAt(s.m, N), `${s.m.label} N=${N}`).toEqual(given(probAt(j, N), probAt(k, N)));
		}
	});

	it('within the same count, where you end up from it sums to 1, and waits for it to be possible', () => {
		const { res } = plan3();
		const series = seriesOf(res);
		const k = res.milestones[1];
		const a = { k, mode: 'same' as const, rest: null };
		expect(assumedOutcomeSteps(res, series, a, k.possibleFrom - 1)).toBeNull();
		for (let N = k.possibleFrom; N <= 700; N += 7) {
			const steps = assumedOutcomeSteps(res, series, a, N)!;
			expect(steps[0].id).toBe(k.id);
			const sum = steps.reduce((t, x) => t + x.prob.p, 0);
			expect(Math.abs(sum - 1), `N=${N}`).toBeLessThan(1e-12);
			for (const x of steps) expect(Math.abs(x.prob.p + x.prob.q - 1)).toBeLessThan(1e-12);
		}
	});

	it('within the same count, staying at it keeps its exact 100%', () => {
		// C0 → C1 from pity 0: within 1 pull C1 is impossible, so given C0 it is all there is.
		const p: UiPlan = defaultPlan();
		p.objectives = [{ ...newCharacter(), target: 1 }];
		const res = computePlan(toPlanInput(p));
		const [c0, c1] = res.milestones;
		const steps = assumedOutcomeSteps(res, seriesOf(res), { k: c0, mode: 'same', rest: null }, 1)!;
		expect(steps.map((s) => [s.id, s.prob.exact])).toEqual([
			[c0.id, 'one'],
			[c1.id, 'zero']
		]);
	});

	/** C0 → C1, then both featured weapons from weapon pity 67 with a guarantee (maxed share ½). */
	const refundPlan = (): PlanInput => ({
		start: {
			character: { pity: 0, guaranteed: false, counter: 'unknown' },
			weapon: { pity: 67, guaranteed: true }
		},
		objectives: [
			{ kind: 'character', id: 'c', name: 'c', current: 0, target: 1 },
			{
				kind: 'weapon',
				id: 'w',
				primary: { name: 'A', current: 0, target: 1 },
				secondary: { name: 'B', current: 0, target: 1 }
			}
		],
		starglitter: { maxedShare: 0.5 }
	});

	it('in Starglitter mode, reads the steps after a refund given it', () => {
		// C1's 10 Starglitter funds the next two pulls, which often bring a weapon from pity 67. The
		// weapons' requirement starts from C1's (PLAN.md §2.6), so "either weapon" stays under C1.
		const res = computePlan(refundPlan());
		const series = seriesOf(res);
		const c1 = res.milestones[0];
		const a = { k: c1, mode: 'same' as const, rest: null };
		const later = assumedSeries(res, series, a).filter((s) => !s.assumed);
		expect(later.map((s) => s.m.label)).toEqual(['A R1', 'B R1', 'A + B']);
		let read = 0;
		for (let N = 0; N <= 400; N++) {
			const steps = assumedOutcomeSteps(res, series, a, N);
			const rows = later.map((s) => readAt(s.m, N));
			if (!steps) continue;
			read++;
			expect(
				rows.every((r) => r !== null),
				`N=${N}`
			).toBe(true);
			expect(Math.abs(steps.reduce((t, x) => t + x.prob.p, 0) - 1), `N=${N}`).toBeLessThan(1e-9);
		}
		// Every budget from C1's "Possible from" on, but where P(C1) is too small for the floors.
		const tooSmall = [...Array(401).keys()].filter(
			(N) => N >= c1.possibleFrom && !given(probAt(c1, N), probAt(c1, N))
		).length;
		expect(read).toBe(401 - c1.possibleFrom - tooSmall);
	});

	it('in Starglitter mode, resolves nothing where a step comes out above the one before', () => {
		// Within an objective the model looks one 5★ back (PLAN.md §2.6), so a step above the one
		// before can't be ruled out. Raise "either weapon" above C1 at 68 fates to stand for one.
		const res = computePlan(refundPlan());
		const c1 = res.milestones[0];
		const [progress] = res.progress;
		const [either] = progress.finished;
		const cdf = either.cdf.slice();
		const sf = either.sf.slice();
		cdf[68] = c1.cdf[68] + 1e-3;
		sf[68] = 1 - cdf[68];
		const bent = { ...res, progress: [{ ...progress, finished: [{ ...either, cdf, sf }] }] };
		const series = seriesOf(bent);
		const a = { k: c1, mode: 'same' as const, rest: null };
		const later = assumedSeries(bent, series, a).filter((s) => !s.assumed);
		for (const N of [67, 69]) {
			expect(assumedOutcomeSteps(bent, series, a, N), `N=${N}`).not.toBeNull();
			for (const s of later) expect(readAt(s.m, N), `${s.m.label} N=${N}`).not.toBeNull();
		}
		expect(assumedOutcomeSteps(bent, series, a, 68)).toBeNull();
		for (const s of later) expect(readAt(s.m, 68), s.m.label).toBeNull();
	});

	it('within the same count, reads a copy that does not finish its weapon', () => {
		// C0, then two weapons to R2: A R1 does not mean either weapon is finished.
		const input = (starglitter: boolean): PlanInput => ({
			start: {
				character: { pity: 0, guaranteed: false, counter: 'unknown' },
				weapon: { pity: 0, guaranteed: false }
			},
			objectives: [
				{ kind: 'character', id: 'c', name: 'c', current: -1, target: 0 },
				{
					kind: 'weapon',
					id: 'w',
					primary: { name: 'A', current: 0, target: 2 },
					secondary: { name: 'B', current: 0, target: 2 }
				}
			],
			...(starglitter && { starglitter: { maxedShare: 0.5 } })
		});
		for (const sg of [false, true]) {
			const res = computePlan(input(sg));
			const k = res.milestones[0];
			const shown = assumedSeries(res, seriesOf(res), { k, mode: 'same', rest: null });
			const aR1 = shown.find((s) => s.m.label === 'A R1')!.m;
			const j = res.milestones.find((m) => m.label === 'A R1')!;
			expect(probAt(j, 120).p).toBeGreaterThan(probAt(res.progress[0].finished[0], 120).p);
			expect(readAt(aR1, 120), `Starglitter ${sg}`).toEqual(given(probAt(j, 120), probAt(k, 120)));
		}
	});

	it('keeps a later Chronicled card’s counts of items finished, given the milestone', () => {
		for (const sg of [false, true]) {
			const p = defaultPlan();
			p.objectives = [
				newCharacter(),
				{
					...newChronicled(),
					targets: [
						{ name: 'A', current: -1, target: 0 },
						{ name: 'B', current: -1, target: 1 },
						{ name: 'C', current: -1, target: 0 }
					]
				}
			];
			p.budget.starglitter.on = sg;
			const input = toPlanInput(p);
			const res = computePlan(input);
			const series = seriesOf(res);
			const k = res.milestones[0];
			const counts = [
				`${res.progress[0].objectiveId}#finished-1`,
				`${res.progress[0].objectiveId}#finished-2`
			];
			const modes = sg
				? [{ k, mode: 'same' as const, rest: null }]
				: [
						{ k, mode: 'same' as const, rest: null },
						{ k, mode: 'after' as const, rest: computeAfter(input, refOf(k))! }
					];
			for (const a of modes) {
				let read = 0;
				for (let N = 0; N <= 400; N += 10) {
					const steps = assumedOutcomeSteps(res, series, a, N);
					if (!steps) continue;
					read++;
					expect(steps.map((x) => x.id).filter((id) => id.includes('#finished'))).toEqual(counts);
					const sum = steps.reduce((t, x) => t + x.prob.p, 0);
					expect(Math.abs(sum - 1), `${a.mode}, Starglitter ${sg}, N=${N}`).toBeLessThan(1e-9);
				}
				expect(read).toBeGreaterThan(20);
			}
		}
	});

	it('in pulls after it, starts the outcomes at it and keeps the colors', () => {
		const { input, res } = plan3();
		const series = seriesOf(res);
		const k = res.milestones[1];
		const rest = computeAfter(input, refOf(k))!;
		const a = { k, mode: 'after' as const, rest };
		const shown = assumedSeries(res, series, a);
		expect(shown.filter((s) => !s.assumed).map((s) => s.m)).toEqual(rest.milestones);
		const steps = assumedOutcomeSteps(res, series, a, 200)!;
		expect(steps[0]).toMatchObject({ id: k.id, label: k.label, color: series[1].color });
		expect(Math.abs(steps.reduce((t, x) => t + x.prob.p, 0) - 1)).toBeLessThan(1e-12);
		// At 0 pulls after it, it is exactly where you are.
		expect(assumedOutcomeSteps(res, series, a, 0)![0].prob.exact).toBe('one');
	});
});

describe('pulls needed', () => {
	it('orders the quantiles within the support', () => {
		for (const m of mixedPlan().milestones) {
			const n = pullsNeeded(m);
			const order = [n.possibleFrom, n.q05, n.q25, n.median, n.q75, n.q95, n.guaranteedFrom];
			expect(order).toEqual([...order].sort((a, b) => a! - b!));
			expect(n.mean).toBeGreaterThan(n.possibleFrom);
			expect(n.mean).toBeLessThan(n.guaranteedFrom);
		}
	});

	it('a quantile is the first budget whose chance reaches it', () => {
		for (const m of mixedPlan().milestones) {
			for (const x of [0.05, 0.5, 0.9, 0.99]) {
				const N = quantileOf(m, x)!;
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
		expect(n.mean!.toFixed(2)).toBe('62.30');
		expect([n.possibleFrom, n.guaranteedFrom]).toEqual([1, 90]);
	});

	it('the pmf sums to 1 and is 0 outside its support', () => {
		for (const m of mixedPlan().milestones) {
			let sum = 0;
			for (let N = 0; N <= m.guaranteedFrom + 1; N++) sum += pmfAt(m, N);
			expect(sum).toBeCloseTo(1, 12);
			expect(pmfAt(m, m.possibleFrom - 1)).toBe(0);
			expect(pmfAt(m, m.guaranteedFrom + 1)).toBe(0);
			// Exactly 0% only outside the support: the last guarantee is the hard-pity chance.
			expect(pmfProbAt(m, m.possibleFrom - 1).exact).toBe('zero');
			expect(pmfProbAt(m, m.guaranteedFrom + 1).exact).toBe('zero');
			for (const N of [m.possibleFrom, m.guaranteedFrom]) {
				expect(pmfProbAt(m, N)).toEqual({ p: pmfAt(m, N), q: 1 - pmfAt(m, N), exact: null });
				expect(pmfAt(m, N)).toBeGreaterThan(0);
			}
		}
	});

	it('reads a 5★ certain on its only possible pull as exactly 100%', () => {
		// Guaranteed at pity 89: the next pull is the featured 5★. It read "< 100%".
		const [m] = singlePlan((p) => {
			p.start.character = { ...p.start.character, pity: 89, guaranteed: true };
		}).milestones;
		expect([m.possibleFrom, m.guaranteedFrom]).toEqual([1, 1]);
		expect(pmfProbAt(m, 1).exact).toBe('one');
		expect(formatProb(pmfProbAt(m, 1)).text).toBe('100%');
		expect(pmfProbAt(m, 0).exact).toBe('zero');
		expect(pmfProbAt(m, 2).exact).toBe('zero');
	});
});

describe('chart range and table', () => {
	it('runs to the last guarantee, or past it to the pull counts given', () => {
		const res = mixedPlan();
		const end = Math.max(...res.milestones.map((m) => m.guaranteedFrom));
		expect(xMax(res, 100, null)).toBe(end);
		expect(xMax(res, end + 40, 100)).toBe(end + 40);
		expect(xMax(res, 100, end + 60)).toBe(end + 60);
		for (const m of res.milestones) expect(probAt(m, xMax(res)).exact).toBe('one');
	});

	it('falls back to the pull counts without milestones', () => {
		const res = computePlan({ ...toPlanInput(defaultPlan()), objectives: [] });
		expect(xMax(res, 100)).toBe(100);
		expect(xMax(res, null)).toBe(10);
	});

	it('puts a label on the line where it crosses its level', () => {
		const v = (vals: number[]) => (N: number) => vals[N];
		expect(crossing(v([0, 0.2, 0.4, 0.7, 1]), 1, 4, 0.5)).toBeCloseTo(2 + 1 / 3, 12);
		expect(crossing(v([0, 0.5, 1]), 1, 2, 0.5)).toBe(1);
		// A guaranteed 5★ at pity 89 jumps from 0 to 1 on the first pull: the crossing is halfway
		// along it, not at pull 1 and 50%, which is off the line.
		const plan = defaultPlan();
		plan.start.character.pity = 89;
		plan.start.character.guaranteed = true;
		const [m] = computePlan(toPlanInput(plan)).milestones;
		const drawn = (N: number) => (N >= m.guaranteedFrom ? 1 : m.cdf[N]);
		expect([m.possibleFrom, m.guaranteedFrom]).toEqual([1, 1]);
		expect(crossing(drawn, m.possibleFrom, m.guaranteedFrom, 0.5)).toBe(0.5);
		// On every curve of a plan, the line through the integer points is at the level there.
		for (const m of mixedPlan().milestones) {
			const at = (N: number) => (N >= m.guaranteedFrom ? 1 : m.cdf[N]);
			for (const level of [0.25, 0.5, 0.75]) {
				const cx = crossing(at, m.possibleFrom, m.guaranteedFrom, level);
				const N = Math.floor(cx);
				const y = cx === N ? at(N) : at(N) + (cx - N) * (at(N + 1) - at(N));
				expect(y).toBeCloseTo(level, 12);
				expect(cx).toBeGreaterThan(m.possibleFrom - 1);
			}
		}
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

describe('a curve without a guarantee (PLAN.md §2.13)', () => {
	/** Reached on each pull with chance r, worked out to pull `end`. */
	function made(r: number, end: number, id = 'x#1', copy = 1): MilestoneResult {
		const p = Float64Array.from({ length: end }, (_, i) => r * (1 - r) ** i);
		const pmf = { start: 1, p };
		return {
			id,
			objectiveId: 'x',
			objectiveIndex: 0,
			label: `X C${copy - 1}`,
			kind: 'copy',
			copy,
			level: copy - 1,
			pmf,
			possibleFrom: 1,
			guaranteedFrom: Infinity,
			...cumulative(pmf, end, (1 - r) ** end)
		};
	}
	const plan = (...milestones: MilestoneResult[]): PlanResult => ({
		modelVersion: '',
		unit: 'pulls',
		ok: true,
		issues: [],
		milestones,
		strategies: [],
		progress: []
	});

	it('is never certain, and past its last count reads as a bound', () => {
		const m = made(0.01, 600);
		const left = 0.99 ** 600;
		for (const N of [1, 300, 600]) {
			expect(probAt(m, N)).toMatchObject({ exact: null });
			expect(probAt(m, N).bound).toBeUndefined();
			expect(probAt(m, N).q).toBeCloseTo(0.99 ** N, 14);
		}
		for (const N of [601, 5000, 1e9]) {
			const past = probAt(m, N);
			expect(past).toMatchObject({ exact: null, bound: 'above', p: m.cdf[600] });
			expect(past.q / left).toBeCloseTo(1, 9);
			// Nor is one pull's chance worked out there: less than was still to come.
			expect(pmfProbAt(m, N)).toMatchObject({ exact: null, bound: 'below', p: past.q });
		}
		expect(probAt(m, 0).exact).toBe('zero');
		expect(pmfProbAt(m, 600).bound).toBeUndefined();
	});

	it('gives the pulls needed up to its last count', () => {
		const m = made(0.05, 700);
		const n = pullsNeeded(m);
		expect(n.guaranteedFrom).toBe(Infinity);
		expect(guaranteedText(n.guaranteedFrom)).toBe('Never');
		expect(n.mean).toBeCloseTo(20, 9);
		expect(n.median).toBe(14);
		// ln(0.001) / ln(0.95) = 134.7.
		expect(n.drawnTo).toBe(135);
		expect(xMax(plan(m), 100)).toBe(135);
		expect(neededText(m, 0.95)).toBe('59');
		// Cut short of 99%: no such count, no mean, and drawn to where it stops.
		const cut = made(0.001, 3000);
		expect(quantileOf(cut, 0.9)).toBe(2302);
		expect(quantileOf(cut, 0.99)).toBeNull();
		expect(neededText(cut, 0.99)).toBe('> 3,000');
		expect(pullsNeeded(cut)).toMatchObject({ mean: null, q95: 2995, drawnTo: 3000 });
	});

	it('keeps the outcomes and the chances given a milestone true past it', () => {
		// The second copy is only ever later than the first.
		const a = made(0.02, 800);
		const pmf = {
			start: 2,
			p: Float64Array.from({ length: 1499 }, (_, i) => {
				const n = i + 2;
				return (n - 1) * 0.02 ** 2 * 0.98 ** (n - 2);
			})
		};
		const tail = 0.98 ** 1500 + 1500 * 0.02 * 0.98 ** 1499;
		const b: MilestoneResult = {
			...made(0.02, 1, 'x#2', 2),
			pmf,
			possibleFrom: 2,
			...cumulative(pmf, 1500, tail)
		};
		const result = plan(a, b);
		for (const N of [0, 1, 50, 800, 801, 1500]) {
			const steps = outcomesAt(result, N);
			expect(steps.reduce((s, x) => s + x.prob.p, 0)).toBeCloseTo(1, 6);
		}
		const [none, first, second] = outcomesAt(result, 2000);
		expect(none.prob).toMatchObject({ bound: 'below', p: a.sf[800] });
		expect(first.prob).toMatchObject({ bound: 'below', p: b.sf[1500] });
		expect(second.prob).toMatchObject({ bound: 'above', p: b.cdf[1500] });

		const series = seriesOf(result);
		const [, given2] = assumedSeries(result, series, { k: a, mode: 'same', rest: null });
		expect(given2.m.guaranteedFrom).toBe(Infinity);
		// Mostly the first copy's own chance divides out early on.
		expect(readAt(given2.m, 50)!.p).toBeCloseTo(b.cdf[50] / a.cdf[50], 12);
		expect(readAt(given2.m, 2000)).toMatchObject({ exact: null, bound: 'above', p: b.cdf[1500] });
		for (let N = 1; N < 2000; N += 7) {
			const x = readAt(given2.m, N)!;
			expect(x.exact === null ? x.p : 0).toBeLessThan(1);
		}
	});
});

it('a bound keeps its side given a milestone that is itself only bounded', () => {
	const k = { p: 0.8, q: 0.2, exact: null, bound: 'above' } as const;
	const x = (p: number, bound?: 'above' | 'below') => ({ p, q: 1 - p, exact: null, bound });
	// At most 0.2 of at least 0.8, and at least 0.4 of at most 1.
	const most = given(x(0.2, 'below'), k)!;
	expect(most).toMatchObject({ exact: null, bound: 'below' });
	expect(most.p).toBeCloseTo(0.25, 15);
	expect(most.q).toBeCloseTo(0.75, 15);
	expect(given(x(0.4, 'above'), k)).toMatchObject({ bound: 'above', p: 0.4 });
	expect(given(x(0.4), k)).toMatchObject({ bound: 'above', p: 0.4 });
	expect(given(x(0.9, 'below'), k)).toMatchObject({ bound: 'below', p: 1, q: 0 });
});

describe('4★ copies (PLAN.md §4.3)', () => {
	it('reads each tracked 4★ at the count, by plan end and by objective', () => {
		const p = defaultPlan();
		const w = newWeapon([p.objectives[0].id]);
		const r = newChronicled([p.objectives[0].id, w.id]);
		p.objectives.push(w, r);
		p.fourStars = [
			{ ...newFourStar(), id: 'x', name: 'Bennett' },
			{ ...newFourStar(), id: 'y', type: 'weapon' },
			{ ...newFourStar(), id: 'z' }
		];
		const results = computeFourStars(toPlanInput(p))!;
		// z's result hasn't arrived yet.
		const rows = fourStarRows(p, results.slice(0, 2), 'pulls', 50);
		expect(rows.map((x) => [x.id, x.name])).toEqual([
			['x', 'Bennett'],
			['y', '4★ weapon 2'],
			['z', '4★ character 3']
		]);
		expect(rows[0].within).toBe(results[0].expected[50]);
		expect(rows[0].total).toBe(results[0].total);
		// Its None row on the Chronicled card is left out.
		expect(rows[0].byObjective.map((b) => [b.title, b.role])).toEqual([
			['Character 1', 'featured'],
			['Weapon 2', 'off-banner']
		]);
		expect(rows[2]).toEqual({
			id: 'z',
			name: '4★ character 3',
			within: null,
			total: null,
			byObjective: []
		});
		// Past the plan's last guarantee, and in Starglitter mode (fates), only plan-end copies.
		expect(fourStarRows(p, results, 'pulls', 1e6)[1].within).toBe(results[1].total);
		expect(fourStarRows(p, results, 'fates', 50)[0].within).toBeNull();
		expect(fourStarRows(p, results, 'pulls', null)[0].within).toBeNull();
	});

	it('read the counts as milestones that level off at the plan end', () => {
		const p = defaultPlan();
		p.objectives.push(newWeapon([p.objectives[0].id]));
		p.fourStars = [
			{ ...newFourStar(), id: 'x', name: 'Bennett' },
			{ ...newFourStar(), id: 'y', type: 'weapon' },
			{ ...newFourStar(), id: 'z' }
		];
		const results = computeFourStars(toPlanInput(p))!;
		const r = results[0];
		const last = r.expected.length - 1;
		// It ends at the plan's last guarantee, the curves' range.
		expect(last).toBe(xMax(computePlan(toPlanInput(p))));
		expect(copiesAt(r, 0)).toBe(0);
		expect(copiesAt(r, -5)).toBe(0);
		expect(copiesAt(r, 50)).toBe(r.expected[50]);
		expect(copiesAt(r, 50.7)).toBe(r.expected[50]);
		expect(copiesAt(r, last)).toBe(r.total);
		expect(copiesAt(r, last + 100)).toBe(r.total);
		// Never decreasing: a pull can only add copies.
		for (let N = 1; N <= last; N++) expect(r.expected[N]).toBeGreaterThanOrEqual(r.expected[N - 1]);

		// y's result is pending and z's counts are: each keeps its hue, with no milestones yet.
		const items = fourStarItems(p, [results[0], { ...results[2], dist: null }]);
		expect(items.map((i) => [i.id, i.name, i.color, i.r !== null, i.series !== null])).toEqual([
			['x', 'Bennett', fourStarColor(0), true, true],
			['y', '4★ weapon 2', fourStarColor(1), false, false],
			['z', '4★ character 3', fourStarColor(2), true, false]
		]);
		expect(fourStarItems(p, null).every((i) => i.r === null)).toBe(true);
		const ms = items[0].series!.map((s) => s.m);
		expect(ms.map((m) => m.label)).toEqual([0, 1, 2, 3, 4, 5, 6].map((c) => `Bennett C${c}`));
		expect(items[0].series!.map((s) => s.color)).toEqual(fourStarColors(0, 7));
		const C = r.cap + 1;
		const sum = (a: number, x: number) => a + x;
		for (const m of ms) {
			expect(m.capped).toBe(true);
			expect(m.guaranteedFrom).toBe(last);
			for (const N of [0, 50, 200, last]) {
				const row = Array.from(r.dist!.subarray(N * C, (N + 1) * C));
				expect(m.cdf[N]).toBe(row.slice(m.copy).reduce(sum, 0));
				expect(m.sf[N]).toBe(row.slice(0, m.copy).reduce(sum, 0));
			}
			// Past the end it stays at the plan-end chance, guaranteeing nothing.
			expect(probAt(m, last + 100)).toEqual({ p: m.cdf[last], q: m.sf[last], exact: null });
			expect(probAt(m, m.possibleFrom - 1).exact).toBe('zero');
			expect(m.cdf[m.possibleFrom]).toBeGreaterThan(0);
			// The chance the copy comes on each pull adds up to the plan-end chance.
			expect(m.pmf.p.reduce(sum, 0)).toBeCloseTo(m.cdf[last], 12);
			// No mean, and no quantile the plan never reaches.
			expect(pullsNeeded(m).mean).toBeNull();
			for (const x of [0.05, 0.5, 0.95]) {
				const N = quantileOf(m, x);
				if (N === null) expect(m.cdf[last]).toBeLessThan(x);
				else {
					expect(probAt(m, N).p).toBeGreaterThanOrEqual(x);
					expect(probAt(m, N - 1).p).toBeLessThan(x);
				}
			}
		}
		// Where it ends up: the exact counts, each with the others' sum as q.
		const out = copyOutcomesAt(items[0], 50);
		expect(out.map((o) => o.label)).toEqual(['No copies', ...ms.map((m) => m.label)]);
		expect(out.map((o) => o.id).slice(1)).toEqual(ms.map((m) => m.id));
		expect(out.map((o) => o.prob.p)).toEqual(Array.from(r.dist!.subarray(50 * C, 51 * C)));
		for (const o of out) expect(Math.abs(o.prob.p + o.prob.q - 1)).toBeLessThan(1e-13);
		const start = copyOutcomesAt(items[0], 0);
		expect(start.map((o) => o.prob.exact)).toEqual(['one', ...Array(7).fill('zero')]);
		expect(copyOutcomesAt(items[0], last + 100)).toEqual(copyOutcomesAt(items[0], last));
		expect(copyOutcomesAt(items[2], 50)).toEqual([]);
		// The chance a copy comes on a pull is the engine's, not a difference of cdfs.
		for (const m of ms)
			for (let N = m.possibleFrom; N <= last; N++)
				expect(pmfAt(m, N)).toBe(r.gain![N * C + m.copy - 1]);
	});

	it('show a weapon counted past R5 at each further R5 and the last count', () => {
		expect(shownCopies('character', 7)).toEqual([1, 2, 3, 4, 5, 6, 7]);
		expect(shownCopies('weapon', 5)).toEqual([1, 2, 3, 4, 5]);
		expect(shownCopies('weapon', 7)).toEqual([1, 2, 3, 4, 5, 7]);
		expect(shownCopies('weapon', 15)).toEqual([1, 2, 3, 4, 5, 10, 15]);
		const p = defaultPlan();
		p.objectives = [newWeapon()];
		const labels = (copies: number) => {
			p.fourStars = [{ ...newFourStar(), id: 'y', name: 'Lance', type: 'weapon', copies }];
			const [item] = fourStarItems(p, computeFourStars(toPlanInput(p)));
			const { dist, cap } = item.r!;
			const N = 60;
			const row = Array.from(dist!.subarray(N * (cap + 1), (N + 1) * (cap + 1)));
			const from = (k: number) => row.slice(k).reduce((a, x) => a + x, 0);
			const out = copyOutcomesAt(item, N);
			for (const { m } of item.series!) expect(m.cdf[N]).toBeCloseTo(from(m.copy), 14);
			// The outcomes still add up, each as likely as its milestone and not the next.
			expect(out.reduce((a, o) => a + o.prob.p, 0)).toBeCloseTo(1, 13);
			item.series!.forEach(({ m, color }, i) => {
				const next = item.series![i + 1];
				expect(out[i + 1].id).toBe(m.id);
				expect(out[i + 1].color).toEqual(color);
				expect(out[i + 1].prob.p).toBeCloseTo(m.cdf[N] - (next?.m.cdf[N] ?? 0), 14);
			});
			return [item.series!.map((s) => s.m.label), out.map((o) => o.label)];
		};
		const upTo4 = ['Lance ×1', 'Lance ×2', 'Lance ×3', 'Lance ×4'];
		expect(labels(5)).toEqual([
			[...upTo4, 'Lance ×5'],
			['No copies', ...upTo4, 'Lance ×5+']
		]);
		expect(labels(11)).toEqual([
			[...upTo4, 'Lance ×5', 'Lance ×10', 'Lance ×11'],
			['No copies', ...upTo4, 'Lance ×5–9', 'Lance ×10', 'Lance ×11+']
		]);
		expect(labels(15)).toEqual([
			[...upTo4, 'Lance ×5', 'Lance ×10', 'Lance ×15'],
			['No copies', ...upTo4, 'Lance ×5–9', 'Lance ×10–14', 'Lance ×15+']
		]);
	});

	it('keep a weapon’s results while its copies change, but not a character’s for a weapon', () => {
		const p = defaultPlan();
		p.objectives = [newWeapon()];
		p.fourStars = [{ ...newFourStar(), id: 'y', type: 'weapon', copies: 7 }];
		const results = computeFourStars(toPlanInput(p));
		p.fourStars[0].copies = 15;
		expect(fourStarItems(p, results)[0].series).toHaveLength(6);
		// Seven copies are a character's count too.
		p.fourStars[0].type = 'character';
		expect(fourStarItems(p, results)[0]).toMatchObject({ r: null, series: null });
	});

	it("keep a copy's chance on a pull deep in the tail", () => {
		// C0 from pity 0 with counter 1 and 4★ pity 0: no copy until the second-to-last pull is far
		// below a cdf's rounding, so a difference of cdfs gave 0 and the chart "below 10⁻³⁰⁰" (Codex
		// review).
		const p = defaultPlan();
		p.start.character.counter = 1;
		p.start.character.fourStar = { known: true, pity: 0, guaranteed: false };
		p.fourStars = [{ ...newFourStar(), id: 'x' }];
		const [r] = computeFourStars(toPlanInput(p))!;
		const last = r.expected.length - 1;
		const [first] = fourStarItems(p, [r])[0].series!.map((s) => s.m);
		expect(first.copy).toBe(1);
		const late = pmfAt(first, last - 1);
		expect(late).toBeGreaterThan(0);
		expect(late).toBeLessThan(1e-15);
		expect(late).toBe(r.gain![(last - 1) * (r.cap + 1)]);
	});

	it("read no copy on the plan's last pull as exactly 0%, the 5★ that ends it", () => {
		// The plan's last pull comes only when every 5★ comes at hard pity, so no 4★ comes on it. The
		// per-pull chart said "> 0%" there, "possible, but below 10⁻³⁰⁰".
		const withChar = defaultPlan();
		const withWeapon = defaultPlan();
		withWeapon.objectives.push(newWeapon([withWeapon.objectives[0].id]));
		const withChronicled = defaultPlan();
		withChronicled.objectives = [newChronicled()];
		for (const p of [withChar, withWeapon, withChronicled]) {
			// On a Chronicled banner a 4★ counts only once in its list.
			const roles = Object.fromEntries(
				p.objectives.flatMap((o) => (o.kind === 'chronicled' ? [[o.id, 'in-list' as const]] : []))
			);
			p.fourStars = [
				{ ...newFourStar(), id: 'x', roles },
				{ ...newFourStar(), id: 'y', type: 'weapon', roles }
			];
			const results = computeFourStars(toPlanInput(p))!;
			const counted = fourStarItems(p, results).filter((i) => i.series?.length);
			expect(counted.length).toBeGreaterThan(0);
			for (const item of counted) {
				const last = item.r!.expected.length - 1;
				const ms = item.series!.map((s) => s.m);
				for (const m of ms) {
					expect(m.guaranteedFrom).toBe(last);
					expect(pmfAt(m, last)).toBe(0);
					expect(pmfProbAt(m, last).exact).toBe('zero');
					expect(formatProb(pmfProbAt(m, last)).text).toBe('0%');
					expect(pmfProbAt(m, last + 1).exact).toBe('zero');
					expect(pmfProbAt(m, last - 1).exact).toBeNull();
					expect(pmfProbAt(m, m.possibleFrom - 1).exact).toBe('zero');
					expect(pmfProbAt(m, m.possibleFrom).exact).toBeNull();
				}
				// Only that one pull: the first copy can still come on the one before it.
				expect(pmfAt(ms[0], last - 1)).toBeGreaterThan(0);
				// Counted on every objective, the spans are the plan's pulls but its last.
				expect(item.r!.copyPulls).toEqual([{ from: 1, to: last - 1 }]);
			}
		}
	});

	it('read no copy as exactly 0% past the objectives the 4★ is counted on', () => {
		/** Characters at C0, the first from `pity` and guaranteed; the 4★ counted on `on`. */
		const counts = (pity: number, on: boolean[]) => {
			const p = defaultPlan();
			p.start.character = { ...p.start.character, pity, guaranteed: pity > 0 };
			p.objectives = on.map(() => newCharacter());
			const roles = Object.fromEntries(
				p.objectives.flatMap((o, i) => (on[i] ? [] : [[o.id, 'none' as const]]))
			);
			p.fourStars = [{ ...newFourStar(), id: 'x', roles }];
			const [item] = fourStarItems(p, computeFourStars(toPlanInput(p))!);
			const r = item.r!;
			// Sound: no pull outside the spans gives any copy.
			const C = r.cap + 1;
			const last = r.expected.length - 1;
			for (let N = 0; N <= last; N++)
				if (!r.copyPulls.some((s) => s.from <= N && N <= s.to))
					for (let c = 0; c < C; c++) expect(r.gain![N * C + c]).toBe(0);
			return { r, m: item.series![0].m, last };
		};
		const zero = (m: MilestoneResult, N: number) => pmfProbAt(m, N).exact === 'zero';

		// Counted on the first of two: the second's pulls, from 180, give none, and read 0%, not
		// "> 0%"; the first's last pull is its 5★.
		const first = counts(0, [true, false]);
		expect(first.r.copyPulls).toEqual([{ from: 1, to: 179 }]);
		expect(first.last).toBe(360);
		expect(pmfAt(first.m, 179)).toBeGreaterThan(0);
		expect(zero(first.m, 179)).toBe(false);
		for (const N of [180, 181, 270, 359, 360]) {
			expect(zero(first.m, N)).toBe(true);
			expect(formatProb(pmfProbAt(first.m, N)).text).toBe('0%');
		}

		// Guaranteed at pity 88: the 89th pull may be a 4★, the 90th is the 5★, and the second
		// objective counts none.
		const late = counts(88, [true, false]);
		expect(late.r.copyPulls).toEqual([{ from: 1, to: 1 }]);
		expect(pmfAt(late.m, 1)).toBeGreaterThan(0);
		expect([1, 2, 3, 100].map((N) => zero(late.m, N))).toEqual([false, true, true, true]);

		// Counted on the first and third: pull 2 is the first's 5★ or in the second, so it gives none.
		const gap = counts(88, [true, false, true]);
		expect(gap.r.copyPulls).toEqual([
			{ from: 1, to: 1 },
			{ from: 3, to: 361 }
		]);
		expect([1, 2, 3].map((N) => zero(gap.m, N))).toEqual([false, true, false]);
		expect(pmfAt(gap.m, 3)).toBeGreaterThan(0);
	});

	it('read a copy chance of 0 inside the spans as a bound, not "> 0%"', () => {
		// Guaranteed at pity 88, then a weapon at pity 76: pull 2 is the character's 90th pull or the
		// weapon's first, a 5★ either way. It is inside the spans, which the support analysis gives
		// per objective, yet no copy comes on it.
		const p = defaultPlan();
		p.start.character = { ...p.start.character, pity: 88, guaranteed: true };
		p.start.weapon = { ...p.start.weapon, pity: 76 };
		p.objectives.push(newWeapon([p.objectives[0].id]));
		p.fourStars = [{ ...newFourStar(), id: 'x' }];
		const [item] = fourStarItems(p, computeFourStars(toPlanInput(p))!);
		const m = item.series![0].m;
		expect(item.r!.copyPulls).toEqual([{ from: 1, to: item.r!.expected.length - 2 }]);
		expect(pmfAt(m, 2)).toBe(0);
		expect(pmfProbAt(m, 2)).toMatchObject({ exact: null, mayBeZero: true });
		expect(formatProb(pmfProbAt(m, 2)).text).toBe('< 10⁻³⁰⁰\u202f%');
		// Above 0, a chance is one: the DP adds only non-negative terms.
		expect(pmfAt(m, 3)).toBeGreaterThan(0);
		expect(pmfProbAt(m, 3).mayBeZero).toBeUndefined();
	});

	it('count copies while newer results are on their way, rather than rule them out', () => {
		// No role anywhere: no milestones, and the panel says so, unless newer results are coming.
		const p = defaultPlan();
		p.fourStars = [{ ...newFourStar(), id: 'x', roles: { [p.objectives[0].id]: 'none' } }];
		const none = computeFourStars(toPlanInput(p))!;
		const [item] = fourStarItems(p, none);
		const [row] = fourStarRows(p, none, 'pulls', 50);
		expect(item.series).toEqual([]);
		expect(copyNote(item, row, false, null)).toBe('The plan’s pulls can’t give a copy.');
		// Featured again (Codex review): the item keeps its id and cap, so these empty counts stay
		// until the new ones come, during the debounce and after the new expected copies alike.
		expect(copyNote(item, row, true, null)).toBe('Counting copies…');
		// Expected copies without counts: being counted, unless counting failed.
		const [early] = fourStarItems(p, [{ ...none[0], dist: null, gain: null }]);
		expect(copyNote(early, row, false, null)).toBe('Counting copies…');
		expect(copyNote(early, row, false, 'boom')).toBeNull();
		// No result yet: the header says it is computing.
		const [blank] = fourStarRows(p, null, 'pulls', 50);
		expect(copyNote(fourStarItems(p, null)[0], blank, true, null)).toBeNull();
		// Milestones to show: no note, pending or not.
		p.fourStars[0].roles = {};
		const some = computeFourStars(toPlanInput(p))!;
		const [full] = fourStarItems(p, some);
		expect(full.series!.length).toBe(7);
		expect(copyNote(full, fourStarRows(p, some, 'pulls', 50)[0], true, null)).toBeNull();
	});

	it("mark the 4★ results pending from the edit on, an earlier failure no longer the input's", () => {
		const engine = { fourStarsPending: false, countsPending: false, fourStarsError: 'boom' };
		expect(fourStarStatus(engine, false)).toEqual({ pending: false, error: 'boom' });
		// An edit is queued or its plan computing: the failure was the previous input's.
		expect(fourStarStatus(engine, true)).toEqual({ pending: true, error: null });
		const counting = { ...engine, fourStarsError: null, countsPending: true };
		expect(fourStarStatus(counting, false)).toEqual({ pending: true, error: null });
		expect(fourStarStatus(null, false)).toEqual({ pending: false, error: null });
	});

	it("ignore a result counted for the other type until the item's own arrives", () => {
		const p = defaultPlan();
		p.fourStars = [{ ...newFourStar(), id: 'x', name: 'Bennett' }];
		const results = computeFourStars(toPlanInput(p))!;
		// The type changes, keeping the id: the character's results are no weapon's.
		p.fourStars[0].type = 'weapon';
		const [item] = fourStarItems(p, results);
		expect([item.type, item.r, item.series]).toEqual(['weapon', null, null]);
		expect(fourStarRows(p, results, 'pulls', 50)[0]).toMatchObject({ within: null, total: null });
		p.fourStars[0].type = 'character';
		expect(fourStarItems(p, results)[0].r).toBe(results[0]);
	});

	it('formats compute times', () => {
		expect([0, 11.4, 999.7, 1000, 2849].map(formatMs)).toEqual([
			'0 ms',
			'11 ms',
			'999 ms',
			'1.0 s',
			'2.8 s'
		]);
	});

	it('formats expected copies', () => {
		expect([0, 3e-5, 0.0087, 0.039, 0.1, 2.3149, 18.34].map((x) => formatCopies(x))).toEqual([
			'0',
			'< 0.0001',
			'0.0087',
			'0.039',
			'0.10',
			'2.31',
			'18.34'
		]);
		// A lower bound is rounded down.
		expect([0, 3e-5, 0.0087, 0.0399, 0.1, 6.9599].map((x) => formatCopies(x, true))).toEqual([
			'> 0',
			'> 0',
			'> 0.0087',
			'> 0.039',
			'> 0.10',
			'> 6.95'
		]);
	});
});
