import { describe, expect, it } from 'vitest';
import { pointMass } from '../dist/pmf';
import { probAt } from '../dist/prob';
import { firstIntervalPmf } from '../model/pity';
import { slotOf, type NormWeaponObjective } from './normalize';
import type { Decision, Slot, WeaponState } from '../model/weapon';
import { bruteForcePlan, type OracleStrategy } from '../testing/bruteforce';
import { perPullOptimum } from '../testing/fatepoint';
import { PlanCache } from './compose';
import { computePlan } from './compute';
import { objectiveKernel, switchSplit, weaponStartState } from './kernels';
import { normalizePlan } from './normalize';
import { CandidateCurves, chainsFor, weaponCandidates } from './strategy';
import type { FatePointChoice, Objective, PlanInput, PlanResult } from './types';

interface WeaponSpec {
	a: [number, number];
	b?: [number, number];
	fp?: 0 | 1;
	charted?: 'primary' | 'secondary';
	fatePoint?: FatePointChoice;
}

const weapon = (id: string, w: WeaponSpec): Objective => ({
	kind: 'weapon',
	id,
	primary: { name: `${id}A`, current: w.a[0], target: w.a[1] },
	secondary: w.b && { name: `${id}B`, current: w.b[0], target: w.b[1] },
	banner: w.fp === undefined ? undefined : { fatePoints: w.fp, charted: w.charted ?? 'primary' },
	fatePoint: w.fatePoint
});

const character = (id: string, current: number, target: number): Objective => ({
	kind: 'character',
	id,
	name: id,
	current: current as -1,
	target
});

function plan(
	objectives: Objective[],
	opts: { budget?: number; wp?: number; wg?: boolean; cp?: number; cg?: boolean } = {}
): PlanInput {
	return {
		start: {
			character: { pity: opts.cp ?? 0, guaranteed: opts.cg ?? false, counter: 1 },
			weapon: { pity: opts.wp ?? 0, guaranteed: opts.wg ?? false }
		},
		objectives,
		budget: opts.budget
	};
}

const A1B1_FP: WeaponSpec = { a: [0, 1], b: [0, 1], fp: 1, charted: 'primary' };

/** The selected strategy of each two-weapon objective, for the brute-force oracle. */
function oracleStrategies(input: PlanInput, res: PlanResult): Map<number, OracleStrategy> {
	const { plan: norm } = normalizePlan(input);
	const out = new Map<number, OracleStrategy>();
	for (const s of res.strategies) {
		const o = norm!.objectives[s.objectiveIndex] as NormWeaponObjective;
		const opt = s.options[s.selected];
		const hold: Decision = o.start.fp === 1 ? o.start : { fp: 0, chart: slotOf(opt.hold) };
		out.set(s.objectiveIndex, {
			hold,
			to: opt.to ? { fp: 0, chart: slotOf(opt.to) } : null,
			k: opt.switchAt ?? Infinity
		});
	}
	return out;
}

function expectRelClose(a: number, b: number, tol: number, what: string) {
	if (a === 0 || b === 0) return expect(a, what).toBe(b);
	expect(Math.abs(a - b) / Math.max(a, b), what).toBeLessThanOrEqual(tol);
}

describe('weapon objectives vs pull-by-pull brute force (PLAN.md §6.2)', () => {
	const cases: { name: string; input: PlanInput }[] = [
		{ name: 'R1, no Fate Point', input: plan([weapon('w', { a: [0, 1] })]) },
		{
			name: 'R1 holding a Fate Point toward B',
			input: plan([weapon('w', { a: [0, 1], fp: 1, charted: 'secondary' })])
		},
		{
			name: 'R1→R3 from pity 70, guaranteed',
			input: plan([weapon('w', { a: [1, 3] })], { wp: 70, wg: true })
		},
		{
			name: 'A×1 + B×1, Fate Point, switch at 40',
			input: plan([weapon('w', { ...A1B1_FP, fatePoint: { switchAt: 40, to: 'secondary' } })])
		},
		{
			name: 'A×1 + B×1, Fate Point, recommended at 193',
			input: plan([weapon('w', A1B1_FP)], { budget: 193 })
		},
		{
			name: 'A×2 + B×1, no Fate Point, hold A, switch at 30',
			input: plan(
				[weapon('w', { a: [0, 2], b: [2, 3], fatePoint: { switchAt: 30, hold: 'primary' } })],
				{
					wp: 12
				}
			)
		},
		{
			name: 'mixed: C0, A×1 + B×1 (now), C0, R1',
			input: plan(
				[
					character('c1', -1, 0),
					weapon('w1', { ...A1B1_FP, fatePoint: { switchAt: 'now', to: 'primary' } }),
					character('c2', -1, 0),
					weapon('w2', { a: [0, 1] })
				],
				{ cp: 60, wp: 20 }
			)
		}
	];

	for (const { name, input } of cases) {
		it(`${name}: P and 1 − P to 1e-12 relative, and exact thresholds`, () => {
			const res = computePlan(input);
			expect(res.ok).toBe(true);
			const maxN = Math.max(...res.milestones.map((m) => m.guaranteedFrom));
			const bf = bruteForcePlan(normalizePlan(input).plan!, maxN, oracleStrategies(input, res));
			res.milestones.forEach((m, i) => {
				// The thresholds against the oracle's structural zeros.
				expect(bf.p[i][m.possibleFrom - 1], `${m.label} below`).toBe(0);
				expect(bf.p[i][m.possibleFrom], `${m.label} at`).toBeGreaterThan(0);
				expect(bf.q[i][m.guaranteedFrom - 1], `${m.label} before`).toBeGreaterThan(0);
				expect(bf.q[i][m.guaranteedFrom], `${m.label} from`).toBe(0);
				for (let N = m.possibleFrom; N < m.guaranteedFrom; N++) {
					const pr = probAt(m, N);
					expectRelClose(pr.p, bf.p[i][N], 1e-12, `${m.label} N=${N} p`);
					expectRelClose(pr.q, bf.q[i][N], 1e-12, `${m.label} N=${N} q`);
				}
			});
		});
	}
});

describe('weapon support (PLAN.md §2.7, §6.4)', () => {
	const support = (input: PlanInput) =>
		computePlan(input).milestones.map((m) => [m.label, m.possibleFrom, m.guaranteedFrom]);

	it('R1 with no Fate Point is guaranteed at 154 (77 + 77), with one at 77', () => {
		expect(support(plan([weapon('w', { a: [0, 1] })]))).toEqual([['wA R1', 1, 154]]);
		expect(support(plan([weapon('w', { a: [0, 1], fp: 1 })]))).toEqual([['wA R1', 1, 77]]);
		expect(support(plan([weapon('w', { a: [0, 1], fp: 1 })], { wp: 70 }))).toEqual([
			['wA R1', 1, 7]
		]);
	});

	it('weapon pity 76–79 makes the first interval exactly one pull', () => {
		for (const wp of [76, 77, 78, 79]) {
			expect(support(plan([weapon('w', { a: [0, 1], fp: 1 })], { wp }))).toEqual([['wA R1', 1, 1]]);
			expect(support(plan([weapon('w', { a: [0, 1] })], { wp }))).toEqual([['wA R1', 1, 78]]);
		}
	});

	it('the selected strategy sets the thresholds the curves use', () => {
		for (const budget of [137, 193, 260]) {
			const res = computePlan(plan([weapon('w', A1B1_FP)], { budget }));
			const s = res.strategies[0];
			const done = res.milestones.at(-1)!;
			expect(done.kind).toBe('complete');
			expect(done.possibleFrom).toBe(s.options[s.selected].possibleFrom);
			expect(done.guaranteedFrom).toBe(s.options[s.selected].guaranteedFrom);
		}
		// Keeping the Fate Point guarantees both within three 5★s; giving it up now needs four.
		const keep = computePlan(plan([weapon('w', { ...A1B1_FP, fatePoint: { switchAt: 'never' } })]));
		const now = computePlan(plan([weapon('w', { ...A1B1_FP, fatePoint: { switchAt: 'now' } })]));
		expect(keep.milestones.at(-1)!.guaranteedFrom).toBe(231);
		expect(now.milestones.at(-1)!.guaranteedFrom).toBe(308);
	});
});

describe('Fate Point switch timing (PLAN.md §2.4, §6.5)', () => {
	it('reproduces the research example for A×1 + B×1 holding a Fate Point toward A', () => {
		const rows: [number, number | null, string, string, string][] = [
			[137, 6, '60.7121', '51.9157', '60.5870'],
			[160, 29, '72.9306', '67.6470', '72.0943'],
			[193, 62, '84.8189', '83.2422', '83.5265'],
			[206, null, '99.5452', '99.5452', '95.0288']
		];
		const pct = (p: number) => (p * 100).toFixed(4);
		for (const [budget, k, best, keep, now] of rows) {
			const s = computePlan(plan([weapon('w', A1B1_FP)], { budget })).strategies[0];
			const at = (i: number) => s.options[i].atBudget!.p;
			expect(s.source).toBe('budget');
			expect(s.showControl).toBe(true);
			expect(s.options[s.recommended].switchAt, `${budget}`).toBe(k);
			expect(pct(at(s.recommended))).toBe(best);
			expect(pct(at(s.never))).toBe(keep);
			expect(pct(at(s.now))).toBe(now);
			expect(s.keepWhileRemaining).toBe(131);
		}
	});

	it('the timing family stays within 0.52 pp of the per-pull optimum, exact with a Fate Point for A×1 + B×1', () => {
		const opt = perPullOptimum(2, 3, 77 * 10);
		const starts: [number, number, 0 | 1, Slot, boolean][] = [];
		for (const a of [1, 2])
			for (const b of [1, 2, 3])
				for (const [fp, chart, g] of [
					[0, 'A', false],
					[0, 'A', true],
					[1, 'A', false],
					[1, 'A', true],
					[1, 'B', false]
				] as [0 | 1, Slot, boolean][])
					starts.push([a, b, fp, chart, g]);
		let worst = 0;
		for (const [a, b, fp, chart, g] of starts) {
			const o: NormWeaponObjective = {
				kind: 'weapon',
				id: 'w',
				names: { A: 'A', B: 'B' },
				current: { A: 0, B: 0 },
				a,
				b,
				start: { fp, chart },
				choice: null
			};
			const s0: WeaponState = weaponStartState(o, g);
			const cands = weaponCandidates(o, 0);
			const curves = new CandidateCurves(cands, chainsFor(s0, cands), pointMass(0), 0);
			let gap = 0;
			for (let R = 1; R <= 77 * 2 * (a + b); R++) {
				const best = Math.max(...curves.at(R, false).map((x) => x.p));
				gap = Math.max(gap, opt.opt(s0, R) - best);
			}
			expect(gap, JSON.stringify(s0)).toBeGreaterThan(-1e-12); // never above the optimum
			if (a === 1 && b === 1 && fp === 1) expect(gap, JSON.stringify(s0)).toBeLessThan(1e-12);
			worst = Math.max(worst, gap);
		}
		expect(worst).toBeLessThanOrEqual(0.0052);
	});

	it('recommends from the composed result: the review case at 269 total pulls', () => {
		// A guaranteed C0 first shifts when the weapon objective starts; keeping must win here.
		const input = plan([character('c', -1, 0), weapon('w', A1B1_FP)], { budget: 269, cg: true });
		const s = computePlan(input).strategies[0];
		const at = (i: number) => s.options[i].atBudget!.p;
		expect((at(s.never) * 100).toFixed(2)).toBe('88.40');
		expect((at(s.now) * 100).toFixed(2)).toBe('87.84');
		expect(at(s.recommended)).toBeGreaterThanOrEqual(at(s.never));
		expect(s.options[s.recommended].switchAt === s.startPity).toBe(false);
	});

	it('scores every option exactly as the composer computes it', () => {
		const choices: FatePointChoice[] = [
			{ switchAt: 'never' },
			{ switchAt: 'now', to: 'secondary' },
			{ switchAt: 25, to: 'primary' },
			{ switchAt: 50, to: 'secondary' }
		];
		for (const budget of [120, 200, 300]) {
			for (const fatePoint of choices) {
				const input = plan([character('c', -1, 0), weapon('w', { ...A1B1_FP, fatePoint })], {
					budget,
					cp: 40
				});
				const res = computePlan(input);
				const s = res.strategies[0];
				const done = res.milestones.at(-1)!;
				const viaStrategy = s.options[s.selected].atBudget!;
				const viaCompose = probAt(done, budget);
				expect(viaStrategy.exact).toBe(viaCompose.exact);
				if (!viaCompose.exact) {
					expectRelClose(viaStrategy.p, viaCompose.p, 1e-12, 'p');
					expectRelClose(viaStrategy.q, viaCompose.q, 1e-12, 'q');
				}
			}
		}
	});

	it('the recommendation follows the budget; an explicit choice survives budget changes', () => {
		const rec = (budget: number) => {
			const s = computePlan(plan([weapon('w', A1B1_FP)], { budget })).strategies[0];
			return s.options[s.recommended].switchAt;
		};
		expect(rec(137)).toBe(6);
		expect(rec(193)).toBe(62);
		const explicit = (budget: number) =>
			computePlan(
				plan([weapon('w', { ...A1B1_FP, fatePoint: { switchAt: 62, to: 'secondary' } })], {
					budget
				})
			).strategies[0];
		for (const budget of [137, 193, 250]) {
			const s = explicit(budget);
			expect(s.source).toBe('explicit');
			expect(s.options[s.selected]).toMatchObject({ switchAt: 62, to: 'secondary' });
		}
		expect(explicit(137).recommended).not.toBe(explicit(193).recommended);
	});

	it('explicit choices resolve to the matching option', () => {
		const pick = (fatePoint: FatePointChoice, spec: WeaponSpec = A1B1_FP, wp = 0) => {
			const s = computePlan(plan([weapon('w', { ...spec, fatePoint })], { budget: 200, wp }))
				.strategies[0];
			const o = s.options[s.selected];
			return [o.hold, o.to, o.switchAt];
		};
		expect(pick({ switchAt: 'never' })).toEqual(['primary', null, null]);
		expect(pick({ switchAt: 'now', to: 'primary' })).toEqual(['primary', 'primary', 0]);
		expect(pick({ switchAt: 10, to: 'secondary' }, A1B1_FP, 10)).toEqual([
			'primary',
			'secondary',
			10
		]);
		expect(pick({ switchAt: 5 }, A1B1_FP, 10)[2]).toBe(10); // at or below the start pity = now
		expect(pick({ switchAt: 79 })).toEqual(['primary', null, null]); // past the last pull = never
		const noFp: WeaponSpec = { a: [0, 2], b: [0, 1] };
		expect(pick({ switchAt: 'never', hold: 'secondary' }, noFp)).toEqual(['secondary', null, null]);
		expect(pick({ switchAt: 'now', to: 'secondary' }, noFp)).toEqual(['secondary', null, null]);
		expect(pick({ switchAt: 40, hold: 'primary' }, noFp)).toEqual(['primary', 'secondary', 40]);
		// A switch to the chart already held never happens.
		expect(pick({ switchAt: 40, hold: 'primary', to: 'primary' }, noFp)).toEqual([
			'primary',
			null,
			null
		]);
	});

	it('every well-typed choice resolves to an option', () => {
		const slots = [undefined, 'primary', 'secondary'] as const;
		for (const fp of [0, 1] as const)
			for (const switchAt of ['never', 'now', 30] as const)
				for (const hold of slots)
					for (const to of slots) {
						const fatePoint: FatePointChoice = {
							switchAt,
							...(hold && { hold }),
							...(to && { to })
						};
						const spec: WeaponSpec = { a: [0, 1], b: [0, 1], fp, fatePoint };
						const s = computePlan(plan([weapon('w', spec)])).strategies[0];
						expect(s.selected, JSON.stringify(spec)).toBeGreaterThanOrEqual(0);
					}
	});

	it('uses a dominant option without a control, and min-E without a budget', () => {
		const r5 = computePlan(plan([weapon('w', { a: [0, 5], b: [0, 5] })], { budget: 500 }));
		expect(r5.strategies[0].showControl).toBe(false);
		expect(r5.strategies[0].source).toBe('dominant');
		expect(r5.strategies[0].keepWhileRemaining).toBeNull();
		// An explicit choice worse than the dominant option keeps the control (to reset it).
		const spec: WeaponSpec = { a: [0, 2], b: [0, 1], fp: 1, charted: 'primary' };
		const dom = computePlan(plan([weapon('w', spec)], { budget: 200 })).strategies[0];
		expect([dom.source, dom.showControl]).toEqual(['dominant', false]);
		const off = computePlan(
			plan([weapon('w', { ...spec, fatePoint: { switchAt: 'now' } })], { budget: 200 })
		).strategies[0];
		expect([off.source, off.showControl]).toEqual(['explicit', true]);
		expect(off.selected).not.toBe(off.recommended);
		expect(off.options[off.selected].atBudget!.p).toBeLessThan(
			off.options[off.recommended].atBudget!.p - 0.1
		);
		// Choosing the dominant option itself needs no control.
		const same = computePlan(
			plan([weapon('w', { ...spec, fatePoint: { switchAt: 'never' } })], { budget: 200 })
		).strategies[0];
		expect([same.source, same.showControl]).toEqual(['explicit', false]);
		expect(computePlan(plan([weapon('w', { a: [0, 1] })])).strategies).toEqual([]);
		// No budget: min-E's own first move (give up the Fate Point for A×1 + B×1).
		const s = computePlan(plan([weapon('w', A1B1_FP)])).strategies[0];
		expect(s.source).toBe('no-budget');
		expect(s.options[s.selected]).toMatchObject({ switchAt: 0, to: 'secondary' });
		expect(s.options[s.selected].atBudget).toBeNull();
	});

	it('later weapon objectives start a fresh banner and reuse cached work', () => {
		const input = plan(
			[
				weapon('w1', { ...A1B1_FP, fatePoint: { switchAt: 'never' } }),
				weapon('w2', { a: [0, 1], b: [0, 1] })
			],
			{ budget: 400 }
		);
		const res = computePlan(input);
		expect(res.strategies.map((s) => s.fatePoint)).toEqual([true, false]);
		const cache = new PlanCache();
		const a = computePlan(input, cache);
		const b = computePlan(input, cache);
		expect(b.milestones[0].pmf).toBe(a.milestones[0].pmf);
		expect(b.strategies).toEqual(a.strategies);
		expect(a.strategies).toEqual(res.strategies);
		// A banner on a later card is ignored with a warning.
		const warned = computePlan(
			plan([weapon('w1', { a: [0, 1] }), weapon('w2', { a: [0, 1], fp: 1 })])
		);
		expect(warned.issues.map((i) => i.code)).toEqual(['banner-not-live']);
	});

	it('a switch splits the first interval: the branch pieces concatenate to it exactly', () => {
		const o: NormWeaponObjective = {
			kind: 'weapon',
			id: 'w',
			names: { A: 'A', B: 'B' },
			current: { A: 0, B: 0 },
			a: 1,
			b: 1,
			start: { fp: 1, chart: 'A' },
			choice: null
		};
		const hold: Decision = o.start;
		const to: Decision = { fp: 0, chart: 'B' };
		for (const pity of [0, 10, 62, 75, 76, 79]) {
			const carry = {
				char: { pity: 0, guaranteed: false, counter: 1 as const },
				weapon: { pity, guaranteed: false }
			};
			const first = firstIntervalPmf('weapon', pity);
			for (const switchAt of [Infinity, 0, pity, pity + 1, 40, 70, 79]) {
				const strategy = { hold, to: Number.isFinite(switchAt) ? to : null, switchAt };
				const { branches } = objectiveKernel({ ...o, strategy }, carry, { counter2Win: 0.6 });
				const j = switchSplit(strategy, pity, first.p.length);
				expect(branches.map((b) => [b.firstMin, b.firstMax])).toEqual(
					[j > 0 && [1, j], j < first.p.length && [j + 1, first.p.length]].filter(Boolean)
				);
				const joined = branches.flatMap((b) => [...b.first.p]);
				expect(joined).toEqual([...first.p]);
				branches.forEach((b) => expect(b.first.start).toBe(b.firstMin));
			}
		}
	});
});
