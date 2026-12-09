import { describe, expect, it } from 'vitest';
import { complement, exceeds, given, givenCurve } from '../dist/given';
import { mean } from '../dist/pmf';
import { betweenAt, probAt, readAt, type Curve, type Prob } from '../dist/prob';
import { bruteForceAfter, bruteForceBetween } from '../testing/bruteforce';
import { charPlan } from '../testing/plans';
import { computeAfter, computePlan } from './compute';
import { normalizePlan } from './normalize';
import type { MilestoneRef, MilestoneResult, Objective, PlanInput, PlanResult } from './types';

const character = (id: string, current: number, target: number): Objective => ({
	kind: 'character',
	id,
	name: id,
	current: current as -1,
	target
});

const weapon = (
	id: string,
	a: [number, number],
	b?: [number, number],
	banner?: { fatePoints: 0 | 1; charted: 'primary' | 'secondary' }
): Objective => ({
	kind: 'weapon',
	id,
	primary: { name: `${id}A`, current: a[0], target: a[1] },
	secondary: b && { name: `${id}B`, current: b[0], target: b[1] },
	banner
});

const chronicled = (
	id: string,
	path: 'character' | 'weapon',
	current: number,
	target: number,
	fatePoints?: 0 | 1
): Objective => ({
	kind: 'chronicled',
	id,
	path,
	targets: [{ name: id, current, target }],
	banner: fatePoints === undefined ? undefined : { fatePoints }
});

/** A Chronicled card with several targets, [current, target] each. */
const card = (
	id: string,
	path: 'character' | 'weapon',
	targets: [number, number][],
	banner?: { fatePoints: 0 | 1; toward: number }
): Objective => ({
	kind: 'chronicled',
	id,
	path,
	targets: targets.map(([current, target], j) => ({ name: `${id}${j}`, current, target })),
	banner,
	pool: { characters5: 3 }
});

function plan(
	objectives: Objective[],
	opts: { cp?: number; cg?: boolean; wp?: number; wg?: boolean; rp?: number } = {}
): PlanInput {
	return {
		start: {
			character: { pity: opts.cp ?? 0, guaranteed: opts.cg ?? false, counter: 'unknown' },
			weapon: { pity: opts.wp ?? 0, guaranteed: opts.wg ?? false },
			chronicled: { pity: opts.rp ?? 0 }
		},
		objectives
	};
}

function expectRelClose(a: number, b: number, tol: number, what: string) {
	if (a === 0 || b === 0) return expect(a, what).toBe(b);
	expect(Math.abs(a - b) / Math.max(Math.abs(a), Math.abs(b)), what).toBeLessThanOrEqual(tol);
}

/**
 * The plan's chain (state/results.ts `chain`): the copies of an objective with several targets are
 * off it.
 */
function chainOf(res: PlanResult): MilestoneResult[] {
	const two = new Set(
		res.milestones.filter((m) => m.kind === 'complete').map((m) => m.objectiveIndex)
	);
	return res.milestones.filter((m) => !two.has(m.objectiveIndex) || m.kind === 'complete');
}

const refOf = (m: MilestoneResult): MilestoneRef =>
	m.kind === 'complete'
		? { objectiveId: m.objectiveId }
		: { objectiveId: m.objectiveId, level: m.level };

/** Milestones implied by k's (none of them after it): k's objective up to k, and those before. */
const after = (res: PlanResult, k: MilestoneResult) =>
	res.milestones.filter(
		(m) =>
			m.objectiveIndex > k.objectiveIndex ||
			(m.objectiveIndex === k.objectiveIndex && k.kind === 'copy' && m.copy > k.copy)
	);

const CASES: { name: string; input: PlanInput }[] = [
	{
		name: 'C1 then C0, Unknown counter, from pity 70',
		input: plan([character('c1', -1, 1), character('c2', -1, 0)], { cp: 70 })
	},
	{
		name: 'mixed: C0, A×1 + B×1 with a Fate Point, C0, R1',
		input: plan(
			[
				character('c1', -1, 0),
				weapon('w1', [0, 1], [0, 1], { fatePoints: 1, charted: 'primary' }),
				character('c2', -1, 0),
				weapon('w2', [0, 1])
			],
			{ cp: 60, wp: 20 }
		)
	},
	{
		name: 'R1 → R3 holding a Fate Point toward B, guaranteed, from pity 70, then C0',
		input: plan(
			[
				weapon('w', [0, 3], undefined, { fatePoints: 1, charted: 'secondary' }),
				character('c', 0, 1)
			],
			{ wp: 70, wg: true, cp: 85, cg: true }
		)
	},
	{
		name: 'C0, Chronicled C1 + C0 + C0 with a Fate Point toward the second, Chronicled R1 + R1',
		input: plan(
			[
				character('c', -1, 0),
				card(
					'r',
					'character',
					[
						[-1, 1],
						[-1, 0],
						[-1, 0]
					],
					{ fatePoints: 1, toward: 1 }
				),
				card('s', 'weapon', [
					[0, 1],
					[0, 1]
				])
			],
			{ rp: 70, cp: 40 }
		)
	},
	{
		name: 'Chronicled C0 → C1 with a Fate Point, C0, Chronicled weapon R1',
		input: plan(
			[
				chronicled('r1', 'character', -1, 1, 1),
				character('c', -1, 0),
				chronicled('r2', 'weapon', 0, 1)
			],
			{ rp: 30, cp: 40 }
		)
	}
];

describe('the plan after a milestone vs pull-by-pull brute force (PLAN.md §2.12)', () => {
	for (const { name, input } of CASES) {
		it(`${name}: P and 1 − P to 1e-12 relative, and exact thresholds`, () => {
			const res = computePlan(input);
			const norm = normalizePlan(input).plan!;
			const chain = chainOf(res);
			for (const k of chain.slice(0, -1)) {
				const rest = computeAfter(input, refOf(k))!;
				const later = after(res, k);
				expect(rest.milestones.map((m) => [m.id, m.label, m.objectiveIndex])).toEqual(
					later.map((m) => [m.id, m.label, m.objectiveIndex])
				);
				const maxN = Math.max(...rest.milestones.map((m) => m.guaranteedFrom));
				const bf = bruteForceAfter(norm, res.milestones.indexOf(k), maxN);
				for (const m of rest.milestones) {
					const x = res.milestones.findIndex((y) => y.id === m.id);
					const tag = `${k.label} → ${m.label}`;
					expect(bf.p[x][m.possibleFrom - 1], `${tag} below`).toBe(0);
					expect(bf.p[x][m.possibleFrom], `${tag} at`).toBeGreaterThan(0);
					expect(bf.q[x][m.guaranteedFrom - 1], `${tag} before`).toBeGreaterThan(0);
					expect(bf.q[x][m.guaranteedFrom], `${tag} from`).toBe(0);
					for (let N = m.possibleFrom; N < m.guaranteedFrom; N++) {
						const pr = probAt(m, N);
						expectRelClose(pr.p, bf.p[x][N], 1e-12, `${tag} N=${N} p`);
						expectRelClose(pr.q, bf.q[x][N], 1e-12, `${tag} N=${N} q`);
					}
					// The mean pulls after k are the difference of the means.
					expectRelClose(mean(m.pmf), mean(res.milestones[x].pmf) - mean(k.pmf), 1e-12, tag);
				}
				// An objective with several targets part of the way, after k.
				const parts = bf.parts.filter((x) => x.objectiveIndex > k.objectiveIndex);
				expect(rest.progress.map((x) => x.objectiveIndex)).toEqual(
					parts.map((x) => x.objectiveIndex)
				);
				rest.progress.forEach((x, j) => {
					const { steps } = parts[j];
					for (let N = 0; N <= maxN; N++) {
						x.steps.forEach((step, t) => {
							const pr = betweenAt(step, N);
							if (pr.exact === 'zero') expect(steps[t][N], `step ${t} N=${N}`).toBe(0);
							else expectRelClose(pr.p, steps[t][N], 1e-12, `step ${t} N=${N}`);
						});
					}
				});
			}
		});
	}
});

describe('splitting an objective at a copy leaves its curves alone (PLAN.md §2.12)', () => {
	const cases: { name: string; whole: Objective[]; split: Objective[]; opts?: object }[] = [
		{
			name: 'character C0 → C3',
			whole: [character('c', -1, 3)],
			split: [character('c', -1, 0), character('d', 0, 3)]
		},
		{
			name: 'weapon R1 → R3 from a Fate Point toward the other weapon',
			whole: [weapon('w', [0, 3], undefined, { fatePoints: 1, charted: 'secondary' })],
			split: [
				weapon('w', [0, 1], undefined, { fatePoints: 1, charted: 'secondary' }),
				weapon('v', [1, 3])
			],
			opts: { wp: 50 }
		},
		{
			name: 'Chronicled C0 → C2 with a Fate Point',
			whole: [chronicled('r', 'character', -1, 2, 1)],
			split: [chronicled('r', 'character', -1, 0, 1), chronicled('s', 'character', 0, 2)],
			opts: { rp: 60 }
		}
	];
	for (const { name, whole, split, opts } of cases) {
		it(name, () => {
			const a = computePlan(plan(whole, opts)).milestones;
			const b = computePlan(plan(split, opts)).milestones;
			expect(b.map((m) => [m.level, m.possibleFrom, m.guaranteedFrom])).toEqual(
				a.map((m) => [m.level, m.possibleFrom, m.guaranteedFrom])
			);
			a.forEach((m, i) => {
				for (let N = m.possibleFrom; N < m.guaranteedFrom; N++) {
					const x = probAt(m, N);
					const y = probAt(b[i], N);
					expectRelClose(y.p, x.p, 1e-12, `${m.label} N=${N} p`);
					expectRelClose(y.q, x.q, 1e-12, `${m.label} N=${N} q`);
				}
			});
		});
	}
});

describe('chances given a milestone within the same pulls vs brute force (PLAN.md §2.12)', () => {
	for (const { name, input } of CASES) {
		it(`${name}: P and 1 − P to 1e-12 relative, exact where the oracle is`, () => {
			const res = computePlan(input);
			const chain = chainOf(res);
			const pairs: [number, number][] = [];
			for (const k of chain.slice(0, -1))
				for (const j of after(res, k))
					pairs.push([res.milestones.indexOf(k), res.milestones.indexOf(j)]);
			const maxN = Math.max(...res.milestones.map((m) => m.guaranteedFrom)) + 1;
			const between = bruteForceBetween(normalizePlan(input).plan!, pairs, maxN);
			pairs.forEach(([ki, ji], x) => {
				const k = res.milestones[ki];
				const j = res.milestones[ji];
				const c = givenCurve(j, k);
				for (let N = 0; N <= maxN; N++) {
					const tag = `${j.label} given ${k.label} N=${N}`;
					const g = readAt(c, N);
					// The same as `given` on the two chances.
					expect(g, tag).toEqual(given(probAt(j, N), probAt(k, N)));
					if (N < k.possibleFrom) {
						expect(g, tag).toBeNull();
						continue;
					}
					const pk = probAt(k, N).p;
					const pj = probAt(j, N);
					const oracle = between[x][N];
					if (g!.exact === 'zero') {
						expect(pj.exact, tag).toBe('zero');
						continue;
					}
					if (g!.exact === 'one') {
						expect(oracle, tag).toBe(0);
						continue;
					}
					const pkFull = N >= k.guaranteedFrom ? 1 : pk;
					expectRelClose(g!.p, pj.p / pkFull, 1e-12, `${tag} p`);
					expectRelClose(g!.q, oracle / pkFull, 1e-12, `${tag} q`);
				}
			});
		});
	}
});

describe('given', () => {
	const p = (p: number, floor?: number): Prob => ({
		p,
		q: 1 - p,
		exact: null,
		...(floor && { floor })
	});

	it('passes a chance through when the milestone is certain, and keeps exact values', () => {
		const x = p(0.3);
		expect(given(x, { p: 1, q: 0, exact: 'one' })).toBe(x);
		expect(given({ p: 0, q: 1, exact: 'zero' }, p(0.5))?.exact).toBe('zero');
		expect(given({ p: 1, q: 0, exact: 'one' }, p(0.5))?.exact).toBe('one');
		expect(given(x, { p: 0, q: 1, exact: 'zero' })).toBeNull();
	});

	it('takes 1 − P from the smaller side', () => {
		// P(k) = 1e-20, P(j) = 4e-21: 1 − P(j | k) = 0.6, from P(k) − P(j).
		const g = given({ p: 4e-21, q: 1, exact: null }, { p: 1e-20, q: 1, exact: null })!;
		expect(g.p).toBeCloseTo(0.4, 15);
		expect(g.q).toBeCloseTo(0.6, 15);
		// Both near 1: P(k, not j) = q_j − q_k = 3e-20 − 1e-20.
		const h = given({ p: 1, q: 3e-20, exact: null }, { p: 1, q: 1e-20, exact: null })!;
		expectRelClose(h.q, 2e-20, 1e-15, 'q');
	});

	it('divides Starglitter-mode floors by P(k), and resolves nothing past 1e-3', () => {
		const g = given(p(0.2, 1e-12), p(0.5, 1e-12))!;
		expect(g.floor).toBeCloseTo(6e-12, 25);
		expect(given(p(1e-10, 1e-12), p(2e-9, 1e-12))).toBeNull();
	});

	it('resolves nothing where the event comes out more likely than the milestone', () => {
		expect(exceeds(p(0.3), p(0.3))).toBe(false);
		expect(exceeds(p(0.3 + 1e-14), p(0.3))).toBe(false); // rounding
		expect(exceeds(p(0.3 + 1e-12, 1e-12), p(0.3, 1e-12))).toBe(false); // within the floors
		expect(exceeds(p(0.31, 1e-12), p(0.3, 1e-12))).toBe(true);
		expect(exceeds(p(1 - 1e-13), p(1 - 2e-13))).toBe(true); // from the 1 − P side
		expect(given(p(0.31, 1e-12), p(0.3, 1e-12))).toBeNull();
	});

	it('swaps the exact flags in 1 − P', () => {
		expect(complement({ p: 1, q: 0, exact: 'one' })).toEqual({ p: 0, q: 1, exact: 'zero' });
		expect(complement(p(0.25, 1e-12))).toEqual({ p: 0.75, q: 0.25, exact: null, floor: 1e-12 });
	});
});

describe('givenCurve', () => {
	/** A curve possible from `from`, guaranteed from 10, at `lo` below 5 and `hi` from there. */
	const curve = (from: number, lo: number, hi: number): Curve => {
		const cdf = new Float64Array(11).map((_, N) => (N < from ? 0 : N < 5 ? lo : N < 10 ? hi : 1));
		return {
			possibleFrom: from,
			guaranteedFrom: 10,
			cdf,
			sf: cdf.map((x) => 1 - x),
			floor: 1e-12
		};
	};

	it('is defined where it resolves, budget by budget', () => {
		// Below 5, k is too close to its floor; j is impossible below 2, so exactly 0 there.
		const k = curve(0, 1e-10, 0.5);
		const j = curve(2, 1e-11, 0.2);
		const c = givenCurve(j, k);
		expect(readAt(c, 1)?.exact).toBe('zero');
		for (const N of [2, 3, 4]) expect(readAt(c, N), `N=${N}`).toBeNull();
		expect(readAt(c, 5)).toEqual(given(probAt(j, 5), probAt(k, 5)));
		expect(readAt(c, 10)?.exact).toBe('one');
		expect(readAt(c, 20)?.exact).toBe('one');
	});

	it('is not defined where the steps from k to j are not nested, or k is impossible', () => {
		const k = curve(3, 0.1, 0.5);
		const j = curve(3, 0.05, 0.2);
		const c = givenCurve(j, k, (N) => N !== 6);
		expect([0, 1, 2, 6].map((N) => readAt(c, N))).toEqual([null, null, null, null]);
		expect(readAt(c, 5)).toEqual(given(probAt(j, 5), probAt(k, 5)));
		expect(readAt(c, 7)).toEqual(given(probAt(j, 7), probAt(k, 7)));
	});
});

describe('computeAfter', () => {
	const input = plan([character('c', -1, 1), weapon('w', [0, 1], [0, 1]), character('d', -1, 0)]);

	it('is null off the chain, out of range, and in Starglitter mode', () => {
		expect(computeAfter(input, { objectiveId: 'w', level: 1 })).toBeNull();
		expect(computeAfter(input, { objectiveId: 'c' })).toBeNull();
		expect(computeAfter(input, { objectiveId: 'c', level: 2 })).toBeNull();
		expect(computeAfter(input, { objectiveId: 'c', level: -1 })).toBeNull();
		expect(computeAfter(input, { objectiveId: 'x', level: 0 })).toBeNull();
		expect(
			computeAfter({ ...input, starglitter: { maxedShare: 0 } }, { objectiveId: 'c', level: 0 })
		).toBeNull();
	});

	it('continues an objective cut part of the way with its ids and labels', () => {
		const rest = computeAfter(input, { objectiveId: 'c', level: 0 })!;
		expect(rest.milestones.map((m) => [m.id, m.label, m.objectiveIndex])).toEqual([
			['c#2', 'c C1', 0],
			['w#1', 'wA R1', 1],
			['w#2', 'wB R1', 1],
			['w#3', 'wA + wB', 1],
			['d#1', 'd C0', 2]
		]);
		expect(rest.progress.map((x) => x.objectiveIndex)).toEqual([1]);
		expect(rest.strategies.map((x) => x.objectiveIndex)).toEqual([1]);
	});

	it('after the last milestone, has none', () => {
		expect(computeAfter(input, { objectiveId: 'd', level: 0 })!.milestones).toEqual([]);
	});

	it('C1 after C0 from pity 0: the first 5★ after C0 starts at pity 0 without a guarantee', () => {
		// From counter 1 C0 can leave the counter at 0 (a win) or 1 (Radiance), so C1 after it is a
		// mixture of the two, each at pity 0.
		const rest = computeAfter(charPlan({ objectives: [[-1, 1]], counter: 1 }), {
			objectiveId: 'o0',
			level: 0
		})!;
		const [c1] = rest.milestones;
		expect([c1.possibleFrom, c1.guaranteedFrom]).toEqual([1, 180]);
	});
});
