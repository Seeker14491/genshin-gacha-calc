import { describe, expect, it } from 'vitest';
import { probAt } from '../dist/prob';
import { bruteForcePlan } from '../testing/bruteforce';
import { computePlan } from './compute';
import { normalizePlan } from './normalize';
import type { ChronicledObjective, ChronicledPath, Objective, PlanInput } from './types';

const chronicled = (
	id: string,
	path: ChronicledPath,
	current: number,
	target: number,
	fatePoints?: 0 | 1
): ChronicledObjective => ({
	kind: 'chronicled',
	id,
	path,
	name: id,
	current,
	target,
	banner: fatePoints === undefined ? undefined : { fatePoints }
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
	opts: { rp?: number; cp?: number; cg?: boolean; wp?: number } = {}
): PlanInput {
	return {
		start: {
			character: { pity: opts.cp ?? 0, guaranteed: opts.cg ?? false, counter: 1 },
			weapon: { pity: opts.wp ?? 0, guaranteed: false },
			chronicled: { pity: opts.rp ?? 0 }
		},
		objectives
	};
}

function expectRelClose(a: number, b: number, tol: number, what: string) {
	if (a === 0 || b === 0) return expect(a, what).toBe(b);
	expect(Math.abs(a - b) / Math.max(a, b), what).toBeLessThanOrEqual(tol);
}

const support = (input: PlanInput) =>
	computePlan(input).milestones.map((m) => [m.label, m.possibleFrom, m.guaranteedFrom]);

describe('Chronicled objectives vs pull-by-pull brute force (PLAN.md §6.2)', () => {
	const cases: { name: string; input: PlanInput }[] = [
		{ name: 'C0', input: plan([chronicled('r', 'character', -1, 0)]) },
		{
			name: 'C0 → C2 from pity 70 with a Fate Point',
			input: plan([chronicled('r', 'character', 0, 2, 1)], { rp: 70 })
		},
		{
			name: 'weapon path, R1 → R3 from pity 85',
			input: plan([chronicled('r', 'weapon', 1, 3)], { rp: 85 })
		},
		{
			name: 'two in a row: the second starts without a Fate Point',
			input: plan([chronicled('r1', 'character', -1, 1, 1), chronicled('r2', 'weapon', 0, 1)], {
				rp: 30
			})
		},
		{
			name: 'mixed with the Event banners, each on its own pity',
			input: plan(
				[
					character('c1', -1, 0),
					chronicled('r1', 'character', -1, 0, 1),
					{ kind: 'weapon', id: 'w', primary: { name: 'w', current: 0, target: 1 } },
					chronicled('r2', 'weapon', 0, 1),
					character('c2', -1, 0)
				],
				{ cp: 60, cg: true, wp: 20, rp: 75 }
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

describe('Chronicled support (PLAN.md §2.7)', () => {
	it('a copy takes at most two 5★s of up to 90 pulls, one with a Fate Point', () => {
		expect(support(plan([chronicled('r', 'character', -1, 0)]))).toEqual([['r C0', 1, 180]]);
		expect(support(plan([chronicled('r', 'character', -1, 0, 1)]))).toEqual([['r C0', 1, 90]]);
		expect(support(plan([chronicled('r', 'character', -1, 0)], { rp: 89 }))).toEqual([
			['r C0', 1, 91]
		]);
		// A weapon path pulls on the same 90-pull curve, not the Weapon Event's 77.
		expect(support(plan([chronicled('r', 'weapon', 0, 1)]))).toEqual([['r R1', 1, 180]]);
	});

	it('C6 from not owned and R5 from none', () => {
		const c6 = support(plan([chronicled('r', 'character', -1, 6)]));
		expect(c6.map((x) => x[2])).toEqual([180, 360, 540, 720, 900, 1080, 1260]);
		expect(c6.map((x) => x[1])).toEqual([1, 2, 3, 4, 5, 6, 7]);
		expect(support(plan([chronicled('r', 'weapon', 0, 5, 1)])).at(-1)).toEqual(['r R5', 5, 810]);
	});

	it('its pity is apart from the Character Event pity, and carries between Chronicled objectives', () => {
		// Character pity 80 bounds the character copy at 10 + 90 = 100 pulls; the Chronicled copy
		// then starts from its own pity 0.
		expect(
			support(plan([character('c', -1, 0), chronicled('r', 'character', -1, 0)], { cp: 80 }))
		).toEqual([
			['c C0', 1, 100],
			['r C0', 2, 280]
		]);
		// The first Chronicled copy ends on a 5★, so the next one starts from pity 0.
		expect(
			support(
				plan([chronicled('r1', 'character', -1, 0, 1), chronicled('r2', 'character', -1, 0)], {
					rp: 80
				})
			)
		).toEqual([
			['r1 C0', 1, 10],
			['r2 C0', 2, 190]
		]);
	});
});

describe('Chronicled curves', () => {
	it('a Fate Point toward the item pulls like a Character Event guarantee', () => {
		for (const pity of [0, 40, 80]) {
			const chron = computePlan(plan([chronicled('r', 'character', -1, 0, 1)], { rp: pity }));
			const guaranteed = computePlan(plan([character('c', -1, 0)], { cp: pity, cg: true }));
			const [a] = chron.milestones;
			const [b] = guaranteed.milestones;
			expect(a.pmf.start).toBe(b.pmf.start);
			expect(Array.from(a.pmf.p)).toEqual(Array.from(b.pmf.p));
		}
	});

	it('the weapon path matches the character path copy for copy', () => {
		const char = computePlan(plan([chronicled('r', 'character', 0, 3)], { rp: 25 }));
		const weapon = computePlan(plan([chronicled('r', 'weapon', 1, 4)], { rp: 25 }));
		expect(weapon.milestones.map((m) => m.label)).toEqual(['r R2', 'r R3', 'r R4']);
		weapon.milestones.forEach((m, i) =>
			expect(Array.from(m.cdf)).toEqual(Array.from(char.milestones[i].cdf))
		);
	});

	it('names default by path and plan position', () => {
		const input = plan([
			{ ...chronicled('r1', 'character', -1, 0), name: ' ' },
			{ ...chronicled('r2', 'weapon', 0, 1), name: '' }
		]);
		expect(computePlan(input).milestones.map((m) => m.label)).toEqual([
			'Character 1 C0',
			'Weapon 2 R1'
		]);
	});
});

describe('Chronicled input checks', () => {
	const codes = (input: PlanInput) => computePlan(input).issues.map((i) => [i.path, i.code]);

	it('checks levels by path, the pity and the Fate Points', () => {
		expect(codes(plan([chronicled('r', 'character', -1, 7)]))).toEqual([
			['objectives.0.target', 'cons-range']
		]);
		expect(codes(plan([chronicled('r', 'weapon', -1, 1)]))).toEqual([
			['objectives.0.current', 'refine-range']
		]);
		expect(codes(plan([chronicled('r', 'weapon', 3, 3)]))).toEqual([
			['objectives.0.target', 'target-not-above-current']
		]);
		expect(
			codes(plan([{ ...chronicled('r', 'character', -1, 0), path: 'sword' as ChronicledPath }]))
		).toEqual([['objectives.0.path', 'chronicled-path']]);
		expect(codes(plan([chronicled('r', 'character', -1, 0)], { rp: 90 }))).toEqual([
			['start.chronicled.pity', 'pity-range']
		]);
		expect(codes(plan([chronicled('r', 'character', -1, 0, 2 as 1)]))).toEqual([
			['objectives.0.banner.fatePoints', 'fate-points']
		]);
	});

	it('defaults the pity to 0 and keeps a Fate Point only on the first Chronicled objective', () => {
		const input = plan([
			chronicled('r1', 'character', -1, 0, 1),
			chronicled('r2', 'weapon', 0, 1, 1)
		]);
		delete input.start.chronicled;
		const { plan: norm, issues } = normalizePlan(input);
		expect(norm!.start.chronicled).toEqual({ pity: 0 });
		expect(norm!.objectives.map((o) => o.kind === 'chronicled' && o.fp)).toEqual([1, 0]);
		expect(issues.map((i) => [i.severity, i.path, i.code])).toEqual([
			['warning', 'objectives.1.banner', 'banner-not-live']
		]);
	});

	it('Starglitter mode rejects Chronicled objectives', () => {
		const input = {
			...plan([chronicled('r', 'character', -1, 0)]),
			starglitter: { maxedShare: 0 }
		};
		const res = computePlan(input);
		expect(res.ok).toBe(false);
		expect(res.issues.map((i) => [i.path, i.code])).toEqual([
			['starglitter', 'starglitter-chronicled']
		]);
	});
});
