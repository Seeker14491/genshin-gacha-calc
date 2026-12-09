import { describe, expect, it } from 'vitest';
import { betweenAt, probAt, type Prob } from '../dist/prob';
import { meanInterval } from '../model/pity';
import { explainMinE, type Slot } from '../model/weapon';
import { bruteForcePlan } from '../testing/bruteforce';
import { perPullOptimum } from '../testing/fatepoint';
import { PlanCache } from './compose';
import { computePlan } from './compute';
import { normalizePlan } from './normalize';
import type { Objective, PlanInput } from './types';

interface WeaponSpec {
	a: [number, number];
	b?: [number, number];
	fp?: 0 | 1;
	charted?: 'primary' | 'secondary';
}

const weapon = (id: string, w: WeaponSpec): Objective => ({
	kind: 'weapon',
	id,
	primary: { name: `${id}A`, current: w.a[0], target: w.a[1] },
	secondary: w.b && { name: `${id}B`, current: w.b[0], target: w.b[1] },
	banner: w.fp === undefined ? undefined : { fatePoints: w.fp, charted: w.charted ?? 'primary' }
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
	opts: { wp?: number; wg?: boolean; cp?: number; cg?: boolean } = {}
): PlanInput {
	return {
		start: {
			character: { pity: opts.cp ?? 0, guaranteed: opts.cg ?? false, counter: 1 },
			weapon: { pity: opts.wp ?? 0, guaranteed: opts.wg ?? false }
		},
		objectives
	};
}

const A1B1_FP: WeaponSpec = { a: [0, 1], b: [0, 1], fp: 1, charted: 'primary' };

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
		{ name: 'A×1 + B×1, Fate Point toward A', input: plan([weapon('w', A1B1_FP)]) },
		{
			name: 'A×2 + B×2, Fate Point toward A, guaranteed',
			input: plan([weapon('w', { a: [0, 2], b: [0, 2], fp: 1 })], { wg: true })
		},
		{
			name: 'A×2 + B×1, no Fate Point, from pity 12',
			input: plan([weapon('w', { a: [0, 2], b: [2, 3] })], { wp: 12 })
		},
		{
			name: 'mixed: C0, A×1 + B×1, C0, R1',
			input: plan(
				[
					character('c1', -1, 0),
					weapon('w1', A1B1_FP),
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
			const bf = bruteForcePlan(normalizePlan(input).plan!, maxN);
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

describe('two weapons part of the way, vs pull-by-pull brute force (PLAN.md §2.2)', () => {
	const cases: { name: string; input: PlanInput }[] = [
		{ name: 'A×1 + B×1', input: plan([weapon('w', { a: [0, 1], b: [0, 1] })]) },
		{
			name: 'A×1 + B×1 from pity 76, guaranteed: one is certain on the first pull',
			input: plan([weapon('w', { a: [0, 1], b: [0, 1] })], { wp: 76, wg: true })
		},
		{
			name: 'A×3 + B×1, Fate Point toward A',
			input: plan([weapon('w', { a: [0, 3], b: [0, 1], fp: 1 })])
		},
		{
			name: 'mixed: C0, A×1 + B×2, C0',
			input: plan(
				[character('c1', -1, 0), weapon('w', { a: [0, 1], b: [0, 2] }), character('c2', -1, 0)],
				{ cp: 60, wp: 20 }
			)
		}
	];
	for (const { name, input } of cases) {
		it(`${name}: P and 1 − P to 1e-12 relative, and exact zeros`, () => {
			const res = computePlan(input);
			const maxN = Math.max(...res.milestones.map((m) => m.guaranteedFrom));
			const bf = bruteForcePlan(normalizePlan(input).plan!, maxN);
			expect(res.progress.map((x) => x.objectiveIndex)).toEqual(
				bf.parts.map((x) => x.objectiveIndex)
			);
			res.progress.forEach((x, j) => {
				const { neither, steps } = bf.parts[j];
				const [onlyA, onlyB] = steps;
				const complete = res.milestones.findIndex(
					(m) => m.objectiveIndex === x.objectiveIndex && m.kind === 'complete'
				);
				for (let N = 0; N <= maxN; N++) {
					const both = bf.p[complete][N];
					const check = (pr: Prob, p: number, q: number, what: string) => {
						expect(pr.exact === 'zero', `${what} N=${N} zero`).toBe(p === 0);
						expect(pr.exact === 'one', `${what} N=${N} one`).toBe(q === 0);
						if (pr.exact) return;
						expectRelClose(pr.p, p, 1e-12, `${what} N=${N} p`);
						expectRelClose(pr.q, q, 1e-12, `${what} N=${N} q`);
					};
					expect(x.by).toBe('target');
					check(probAt(x.finished[0], N), onlyA[N] + onlyB[N] + both, neither[N], 'either');
					const [primary, secondary] = x.steps;
					check(betweenAt(primary, N), onlyA[N], neither[N] + onlyB[N] + both, 'only A');
					check(betweenAt(secondary, N), onlyB[N], neither[N] + onlyA[N] + both, 'only B');
				}
			});
		});
	}

	it('Starglitter mode: the parts add up and are never negative', () => {
		for (const spec of [
			{ a: [0, 1], b: [0, 1] },
			{ a: [0, 3], b: [0, 1] }
		] as WeaponSpec[]) {
			const res = computePlan({
				...plan([character('c', -1, 0), weapon('w', spec)]),
				starglitter: { maxedShare: 0.25 }
			});
			const [{ finished, steps }] = res.progress;
			const complete = res.milestones.at(-1)!;
			for (let N = 0; N <= complete.guaranteedFrom; N++) {
				const parts = steps.map((x) => betweenAt(x, N));
				for (const x of parts) expect(x.p).toBeGreaterThanOrEqual(0);
				const sum = parts[0].p + parts[1].p + probAt(complete, N).p;
				expect(Math.abs(sum - probAt(finished[0], N).p), `N=${N}`).toBeLessThan(1e-11);
			}
		}
	});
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

	it('giving up a Fate Point for A×1 + B×1 can take a fourth 5★', () => {
		// Keeping it would guarantee both within three 5★s (231 pulls); min-E gives it up.
		expect(support(plan([weapon('w', A1B1_FP)])).at(-1)).toEqual(['wA + wB', 2, 308]);
	});
});

describe('min-E for two-weapon objectives (PLAN.md §2.4, §6.5)', () => {
	const strategies = (input: PlanInput) => computePlan(input).strategies;

	it('describes the first move and the rules', () => {
		expect(strategies(plan([weapon('w', A1B1_FP)]))).toEqual([
			{
				kind: 'weapon',
				objectiveId: 'w',
				objectiveIndex: 0,
				start: { fatePoint: true, charted: 'primary' },
				first: { fatePoint: false, charted: 'primary' },
				rules: explainMinE(1, 1, { A: 'wA', B: 'wB' })
			}
		]);
		expect(strategies(plan([weapon('w', { a: [0, 1] })]))).toEqual([]);
	});

	it('decides the first move with the guarantee the objective starts with', () => {
		// A×2 + B×2 with a Fate Point toward A: kept, unless the next 5★ is guaranteed featured.
		const spec: WeaponSpec = { a: [0, 2], b: [0, 2], fp: 1 };
		const first = (wg: boolean, objectives: Objective[]) =>
			strategies(plan(objectives, { wg })).at(-1)!.first;
		const afterChar = [character('c', -1, 0), weapon('w', spec)];
		expect(first(false, afterChar)).toEqual({ fatePoint: true, charted: 'primary' });
		expect(first(true, afterChar)).toEqual({ fatePoint: false, charted: 'primary' });
		// Later banners start without a Fate Point: chart the weapon needing more copies.
		const later = first(true, [
			weapon('w1', { a: [0, 1] }),
			weapon('w2', { a: [0, 1], b: [0, 2] })
		]);
		expect(later).toEqual({ fatePoint: false, charted: 'secondary' });
	});

	it('takes the fewest pulls on average: A×1 + B×1 with a Fate Point', () => {
		const done = computePlan(plan([weapon('w', A1B1_FP)])).milestones.at(-1)!;
		let mean = 0;
		done.pmf.p.forEach((p, i) => (mean += p * (done.pmf.start + i)));
		// 2.5625 5★s on average (keeping the Fate Point: 2.625), each 53.25 pulls.
		expectRelClose(mean, 2.5625 * meanInterval('weapon'), 1e-12, 'mean pulls');
	});

	it('trails the per-pull optimum by at most 4.52 pp, 1.81 pp without A×1 + B×1 and a Fate Point', () => {
		const opt = perPullOptimum(2, 3, 77 * 10);
		const starts: [0 | 1, Slot, boolean][] = [
			[0, 'A', false],
			[0, 'A', true],
			[1, 'A', false],
			[1, 'A', true],
			[1, 'B', false]
		];
		let worst = 0;
		let worstElsewhere = 0;
		for (const a of [1, 2])
			for (const b of [1, 2, 3])
				for (const [fp, chart, g] of starts) {
					const spec: WeaponSpec = {
						a: [0, a],
						b: [0, b],
						fp,
						charted: chart === 'A' ? 'primary' : 'secondary'
					};
					const done = computePlan(plan([weapon('w', spec)], { wg: g })).milestones.at(-1)!;
					const s0 = { a, b, fp, chart, g };
					let gap = 0;
					for (let R = 1; R <= 77 * 2 * (a + b); R++) {
						const d = opt.opt(s0, R) - probAt(done, R).p;
						expect(d, `${JSON.stringify(s0)} R=${R}`).toBeGreaterThan(-1e-12); // never above it
						gap = Math.max(gap, d);
					}
					worst = Math.max(worst, gap);
					if (!(a === 1 && b === 1 && fp === 1 && !g))
						worstElsewhere = Math.max(worstElsewhere, gap);
				}
		// The largest: keeping the Fate Point at 206 pulls finishes 99.55%, min-E 95.03%.
		expect(worst).toBeLessThanOrEqual(0.0452);
		expect(worstElsewhere).toBeLessThanOrEqual(0.0181);
	});

	it('later weapon objectives start a fresh banner and reuse cached work', () => {
		const input = plan([weapon('w1', A1B1_FP), weapon('w2', { a: [0, 1], b: [0, 1] })]);
		const res = computePlan(input);
		expect(res.strategies.map((s) => s.start.fatePoint)).toEqual([true, false]);
		const cache = new PlanCache();
		const a = computePlan(input, cache);
		const b = computePlan(input, cache);
		expect(b.milestones[0].pmf).toBe(a.milestones[0].pmf);
		expect(a.strategies).toEqual(res.strategies);
		// A banner on a later card is ignored with a warning.
		const warned = computePlan(
			plan([weapon('w1', { a: [0, 1] }), weapon('w2', { a: [0, 1], fp: 1 })])
		);
		expect(warned.issues.map((i) => i.code)).toEqual(['banner-not-live']);
	});
});
