import { describe, expect, it } from 'vitest';
import { end, total, type Dist } from '../dist/pmf';
import { betweenAt, probAt, type Prob } from '../dist/prob';
import { simulate } from '../../sim/reference';
import { chronicledRefunds } from '../model/chronicled';
import { bruteForcePlan } from '../testing/bruteforce';
import { PlanCache } from './compose';
import { computePlan } from './compute';
import { initialCarries } from './kernels';
import { chronicledSpec, normalizePlan, type NormChronicledObjective } from './normalize';
import { starglitterSupport } from './support-sg';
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
	targets: [{ name: id, current, target }],
	banner: fatePoints === undefined ? undefined : { fatePoints }
});

/** A card with several targets, [current, target] each, named `${id}A`, `${id}B`, …. */
const card = (
	id: string,
	path: ChronicledPath,
	targets: [number, number][],
	o: { fp?: 0 | 1; toward?: number; items?: number; characters4?: number } = {}
): ChronicledObjective => ({
	kind: 'chronicled',
	id,
	path,
	targets: targets.map(([current, target], j) => ({
		name: `${id}${String.fromCharCode(65 + j)}`,
		current,
		target
	})),
	...(o.fp !== undefined && { banner: { fatePoints: o.fp, toward: o.toward ?? 0 } }),
	pool: {
		...(o.items && (path === 'character' ? { characters5: o.items } : { weapons5: o.items })),
		...(o.characters4 && { characters4: o.characters4 })
	}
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

const sg = (input: PlanInput, t: number): PlanInput => ({
	...input,
	starglitter: { maxedShare: t }
});
const withPool = (
	o: ChronicledObjective,
	characters5: number,
	characters4: number
): ChronicledObjective => ({ ...o, pool: { characters5, characters4 } });
const meanOf = (d: Dist) => d.p.reduce((s, p, i) => s + (d.start + i) * p, 0);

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

	it('names default by path and plan position, lettered on a card with several', () => {
		const unnamed = (o: ChronicledObjective): ChronicledObjective => ({
			...o,
			targets: o.targets.map((x, j) => ({ ...x, name: j ? '' : ' ' }))
		});
		const input = plan([
			unnamed(chronicled('r1', 'character', -1, 0)),
			unnamed(chronicled('r2', 'weapon', 0, 1)),
			unnamed(
				card('r3', 'character', [
					[-1, 0],
					[0, 1]
				])
			)
		]);
		expect(computePlan(input).milestones.map((m) => m.label)).toEqual([
			'Character 1 C0',
			'Weapon 2 R1',
			'Character 3A C0',
			'Character 3B C1',
			'Character 3A + Character 3B'
		]);
	});
});

describe('Chronicled input checks', () => {
	const codes = (input: PlanInput) => computePlan(input).issues.map((i) => [i.path, i.code]);

	it('checks levels by path, the pity and the Fate Points', () => {
		expect(codes(plan([chronicled('r', 'character', -1, 7)]))).toEqual([
			['objectives.0.targets.0.target', 'cons-range']
		]);
		expect(codes(plan([chronicled('r', 'weapon', -1, 1)]))).toEqual([
			['objectives.0.targets.0.current', 'refine-range']
		]);
		expect(codes(plan([chronicled('r', 'weapon', 3, 3)]))).toEqual([
			['objectives.0.targets.0.target', 'target-not-above-current']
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
		expect(norm!.start.chronicled).toEqual({ pity: 0, fourStar: null });
		expect(norm!.objectives.map((o) => o.kind === 'chronicled' && o.fp)).toEqual([1, 0]);
		expect(issues.map((i) => [i.severity, i.path, i.code])).toEqual([
			['warning', 'objectives.1.banner', 'banner-not-live']
		]);
	});

	it("checks the wish's pools only in Starglitter mode, the 5★ ones only on a character path", () => {
		const char = withPool(chronicled('r', 'character', -1, 0), 1, 2.5);
		expect(codes(plan([char]))).toEqual([]);
		expect(codes(sg(plan([char]), 0))).toEqual([
			['objectives.0.pool.characters5', 'pool-range'],
			['objectives.0.pool.characters4', 'pool-range']
		]);
		expect(codes(sg(plan([withPool(char, 20, 99)]), 0))).toEqual([]);
		const weapon = withPool(chronicled('r', 'weapon', 0, 1), 1, 100);
		expect(codes(sg(plan([weapon]), 0))).toEqual([['objectives.0.pool.characters4', 'pool-range']]);
		const { plan: norm } = normalizePlan(sg(plan([chronicled('r', 'character', -1, 0)]), 0));
		const [o] = norm!.objectives;
		expect(o.kind === 'chronicled' && o.pool).toEqual({
			characters5: 5,
			weapons5: 5,
			characters4: 4,
			weapons4: 22
		});
	});
});

describe('Chronicled objectives in Starglitter mode', () => {
	const last = (input: PlanInput) => computePlan(input).milestones.at(-1)!;

	it('gives fates curves of total 1 inside the support', () => {
		for (const t of [0, 0.5, 1]) {
			const input = sg(
				plan(
					[
						character('c', -1, 0),
						withPool(chronicled('r', 'character', -1, 1, 1), 6, 13),
						chronicled('w', 'weapon', 0, 2)
					],
					{ rp: 30 }
				),
				t
			);
			const res = computePlan(input);
			expect(res.unit).toBe('fates');
			expect(res.issues).toEqual([]);
			for (const m of res.milestones) {
				const what = `${m.label}, t = ${t}`;
				expect(total(m.pmf), what).toBeCloseTo(1, 12);
				expect(m.pmf.start, what).toBeGreaterThanOrEqual(m.possibleFrom);
				expect(end(m.pmf), what).toBeLessThanOrEqual(m.guaranteedFrom);
			}
		}
	});

	it('pays less on a bigger wish when nothing is maxed, and the same when everything is', () => {
		const card = (path: ChronicledPath, c5: number, c4: number, t: number) =>
			last(
				sg(plan([withPool(chronicled('r', path, path === 'character' ? -1 : 0, 2), c5, c4)]), t)
			);
		// More characters: more of the misses and 4★s are first copies, which pay nothing.
		expect(meanOf(card('character', 8, 13, 0).pmf)).toBeGreaterThan(
			meanOf(card('character', 5, 4, 0).pmf)
		);
		expect(meanOf(card('weapon', 5, 50, 0).pmf)).toBeGreaterThan(
			meanOf(card('weapon', 5, 4, 0).pmf)
		);
		const cdf = (m: { cdf: Float64Array }) => Array.from(m.cdf);
		expect(cdf(card('character', 8, 13, 1))).toEqual(cdf(card('character', 5, 4, 1)));
		// A weapon path's misses are weapons: its 5★ characters don't count.
		expect(cdf(card('weapon', 20, 4, 0))).toEqual(cdf(card('weapon', 5, 4, 0)));
	});

	it('recomputes when a pool changes', () => {
		const cache = new PlanCache();
		const input = (c4: number) =>
			sg(plan([character('c', -1, 0), withPool(chronicled('r', 'character', -1, 0), 5, c4)]), 0);
		const a = computePlan(input(4), cache);
		const b = computePlan(input(13), cache);
		const fresh = computePlan(input(13));
		expect(Array.from(b.milestones[1].cdf)).toEqual(Array.from(fresh.milestones[1].cdf));
		expect(Array.from(b.milestones[1].cdf)).not.toEqual(Array.from(a.milestones[1].cdf));
	});
});

// -- Several targets on one card ------------------------------------------------------------------

/** P, 1 − P and exactness against a brute-force pair, to 1e-12 relative. */
function checkProb(pr: Prob, p: number, q: number, what: string) {
	expect(pr.exact === 'zero', `${what} zero`).toBe(p === 0);
	expect(pr.exact === 'one', `${what} one`).toBe(q === 0);
	if (pr.exact) return;
	expectRelClose(pr.p, p, 1e-12, `${what} p`);
	expectRelClose(pr.q, q, 1e-12, `${what} q`);
}

describe('Chronicled cards with several targets vs pull-by-pull brute force (PLAN.md §1.7)', () => {
	const cases: { name: string; input: PlanInput }[] = [
		{
			name: 'C0 + C0 on a wish of 5',
			input: plan([
				card('r', 'character', [
					[-1, 0],
					[-1, 0]
				])
			])
		},
		{
			name: 'C0 + C0 on a wish of 2: every 5★ helps',
			input: plan(
				[
					card(
						'r',
						'character',
						[
							[-1, 0],
							[-1, 0]
						],
						{ items: 2 }
					)
				],
				{ rp: 40 }
			)
		},
		{
			name: 'C2 + C0 from pity 70, a Fate Point toward the second: A can’t finish first',
			input: plan(
				[
					card(
						'r',
						'character',
						[
							[-1, 2],
							[-1, 0]
						],
						{ fp: 1, toward: 1 }
					)
				],
				{ rp: 70 }
			)
		},
		{
			name: 'R1 + R2 + R1 on a wish of 5 weapons, a Fate Point toward the third',
			input: plan([
				card(
					'r',
					'weapon',
					[
						[0, 1],
						[0, 2],
						[0, 1]
					],
					{ fp: 1, toward: 2 }
				)
			])
		},
		{
			name: 'four C0s on a wish of 4',
			input: plan([
				card(
					'r',
					'character',
					[
						[-1, 0],
						[-1, 0],
						[-1, 0],
						[-1, 0]
					],
					{ items: 4 }
				)
			])
		},
		{
			name: 'mixed: C0, a card of two, a card of one, R1',
			input: plan(
				[
					character('c', -1, 0),
					card(
						'r',
						'character',
						[
							[-1, 1],
							[-1, 0]
						],
						{ fp: 1, items: 3 }
					),
					chronicled('s', 'weapon', 0, 1),
					{ kind: 'weapon', id: 'w', primary: { name: 'w', current: 0, target: 1 } }
				],
				{ cp: 60, rp: 80, wp: 20 }
			)
		}
	];

	for (const { name, input } of cases) {
		it(`${name}: milestones and progress to 1e-12 relative, exact thresholds`, () => {
			const res = computePlan(input);
			expect(res.ok).toBe(true);
			const maxN = Math.max(...res.milestones.map((m) => m.guaranteedFrom));
			const bf = bruteForcePlan(normalizePlan(input).plan!, maxN);
			res.milestones.forEach((m, i) => {
				expect(bf.p[i][m.possibleFrom - 1] ?? 0, `${m.label} below`).toBe(0);
				expect(bf.p[i][m.possibleFrom], `${m.label} at`).toBeGreaterThan(0);
				expect(bf.q[i][m.guaranteedFrom - 1], `${m.label} before`).toBeGreaterThan(0);
				expect(bf.q[i][m.guaranteedFrom], `${m.label} from`).toBe(0);
				for (let N = 0; N <= maxN; N++)
					checkProb(probAt(m, N), bf.p[i][N], bf.q[i][N], `${m.label} N=${N}`);
			});
			expect(res.progress.map((x) => x.objectiveIndex)).toEqual(
				bf.parts.map((x) => x.objectiveIndex)
			);
			res.progress.forEach((x, k) => {
				const { neither, steps } = bf.parts[k];
				const complete = res.milestones.findIndex(
					(m) => m.objectiveIndex === x.objectiveIndex && m.kind === 'complete'
				);
				const targets = new Set(
					res.milestones
						.filter((m) => m.objectiveIndex === x.objectiveIndex && m.kind === 'copy')
						.map((m) => m.target)
				).size;
				expect(x.by).toBe(targets === 2 ? 'target' : 'count');
				for (let N = 0; N <= maxN; N++) {
					const all = bf.p[complete][N];
					const at = steps.map((s) => s[N]);
					const sum = (a: number[]) => a.reduce((s, v) => s + v, 0);
					x.finished.forEach((f, j) => {
						// By target: either finished. By count: at least j + 1.
						const from = x.by === 'target' ? 0 : j;
						checkProb(
							probAt(f, N),
							sum(at.slice(from)) + all,
							neither[N] + sum(at.slice(0, from)),
							`finished ${j} N=${N}`
						);
					});
					x.steps.forEach((step, j) =>
						checkProb(
							betweenAt(step, N),
							at[j],
							neither[N] + sum(at.filter((_, i) => i !== j)) + all,
							`step ${j} N=${N}`
						)
					);
				}
			});
		});
	}
});

describe('Chronicled cards with several targets', () => {
	it('designates the item needing the most copies, and keeps a Fate Point', () => {
		const res = computePlan(
			plan([
				card(
					'r',
					'character',
					[
						[-1, 0],
						[-1, 2]
					],
					{ fp: 1, toward: 0 }
				)
			])
		);
		const [st] = res.strategies;
		expect(st.kind).toBe('chronicled');
		if (st.kind !== 'chronicled') return;
		// Named as in its input, so a stale one still reads right after the card's items move.
		expect(st.names).toEqual(['rA', 'rB']);
		expect(st.start).toEqual({ fatePoint: true, toward: 0 });
		expect(st.first).toEqual({ fatePoint: true, designated: 0 });
		const fresh = computePlan(
			plan([
				card('r', 'character', [
					[-1, 0],
					[-1, 2]
				])
			])
		);
		const [f] = fresh.strategies;
		expect(f.kind === 'chronicled' && f.first).toEqual({ fatePoint: false, designated: 1 });
	});

	it('only describes a strategy for a card with several targets', () => {
		expect(computePlan(plan([chronicled('r', 'character', -1, 2)])).strategies).toEqual([]);
	});

	it('gives two targets order steps and three or more count steps', () => {
		const two = computePlan(
			plan([
				card('r', 'character', [
					[-1, 0],
					[-1, 0]
				])
			])
		);
		expect(two.progress[0].by).toBe('target');
		expect(two.progress[0].finished).toHaveLength(1);
		expect(two.progress[0].steps).toHaveLength(2);
		const four = computePlan(
			plan([
				card('r', 'weapon', [
					[0, 1],
					[0, 1],
					[0, 1],
					[0, 1]
				])
			])
		);
		expect(four.progress[0].by).toBe('count');
		expect(four.progress[0].finished).toHaveLength(3);
		expect(four.progress[0].steps).toHaveLength(3);
	});

	it('marks each copy milestone with its target', () => {
		const res = computePlan(
			plan([
				card('r', 'weapon', [
					[0, 2],
					[1, 2]
				])
			])
		);
		expect(res.milestones.map((m) => [m.label, m.kind, m.target ?? null])).toEqual([
			['rA R1', 'copy', 0],
			['rA R2', 'copy', 0],
			['rB R2', 'copy', 1],
			['rA + rB', 'complete', null]
		]);
	});

	it('Starglitter mode: curves of total 1 inside the support, parts that add up', () => {
		for (const t of [0, 0.5, 1]) {
			for (const objectives of [
				[
					card(
						'r',
						'character',
						[
							[-1, 1],
							[5, 6]
						],
						{ fp: 1, toward: 1 }
					)
				],
				[
					character('c', -1, 0),
					card(
						'r',
						'character',
						[
							[-1, 0],
							[-1, 0],
							[0, 1]
						],
						{ items: 3 }
					)
				],
				[
					card('r', 'weapon', [
						[0, 1],
						[0, 2]
					]),
					chronicled('s', 'character', -1, 0)
				]
			]) {
				const res = computePlan(sg(plan(objectives, { rp: 50 }), t));
				expect(res.issues).toEqual([]);
				for (const m of res.milestones) {
					const what = `${m.label}, t = ${t}`;
					expect(total(m.pmf), what).toBeCloseTo(1, 12);
					expect(m.pmf.start, what).toBeGreaterThanOrEqual(m.possibleFrom);
					expect(end(m.pmf), what).toBeLessThanOrEqual(m.guaranteedFrom);
				}
				for (const x of res.progress) {
					const complete = res.milestones.find(
						(m) => m.objectiveIndex === x.objectiveIndex && m.kind === 'complete'
					)!;
					for (let N = 0; N <= complete.guaranteedFrom; N++) {
						const parts = x.steps.map((s) => betweenAt(s, N).p);
						for (const p of parts) expect(p).toBeGreaterThanOrEqual(0);
						const sum = parts.reduce((a, b) => a + b, 0) + probAt(complete, N).p;
						const first = probAt(x.finished[0], N).p;
						expect(Math.abs(sum - first), `t = ${t}, N=${N}`).toBeLessThan(1e-10);
					}
				}
			}
		}
	});

	it('pays a target that comes as another item by its level', () => {
		// On a wish of 2 both targets: every non-designated 5★ is the other target. At C6 its copies
		// pay 25 from the first, from not owned 0 then 10.
		const mean = (cur: number) =>
			meanOf(
				computePlan(
					sg(
						plan([
							card(
								'r',
								'character',
								[
									[-1, 2],
									[cur, Math.max(cur + 1, 0)]
								],
								{ items: 2 }
							)
						]),
						0
					)
				).milestones[2].pmf
			);
		expect(mean(5)).toBeLessThan(mean(-1));
	});

	it("lets a weapon path's targets outnumber the wish's 5★ characters", () => {
		// Six weapons on a wish of six, with the 5★ characters left at the default five: a weapon
		// path reads no character pool, in Starglitter mode or in the simulator.
		const six = card(
			'r',
			'weapon',
			Array.from({ length: 6 }, () => [0, 1] as [number, number]),
			{ items: 6 }
		);
		const res = computePlan(sg(plan([six]), 0.5));
		expect(res.issues).toEqual([]);
		for (const m of res.milestones) expect(total(m.pmf), m.label).toBeCloseTo(1, 12);
		// Every run reaches every milestone.
		const sim = simulate(normalizePlan(plan([six])).plan!, 0.5, 100);
		for (const h of sim.pulls) expect(h.reduce((a, b) => a + b, 0)).toBe(100);
	});

	it('Starglitter mode: follows finished targets as a multiset of levels', () => {
		// Finished targets are alike to min-E and reach no curves, so their levels only matter as a
		// multiset. Keyed by target, ten characters to C0 on a wish of ten stepped through 111,077
		// refund states and walked 199,182 support states; twelve took over 20 s and 3 GB.
		const many = (n: number) =>
			sg(
				plan([
					card(
						'r',
						'character',
						Array.from({ length: n }, () => [-1, 0]),
						{ items: n }
					)
				]),
				0.5
			);
		const p = normalizePlan(many(10)).plan!;
		const o = p.objectives[0] as NormChronicledObjective;
		const current = o.targets.map((x) => x.current);
		expect(chronicledRefunds(chronicledSpec(o), current).states).toBeLessThan(4000);
		const stats = { states: 0 };
		const starts = initialCarries(p).map((c) => c.carry);
		starglitterSupport(p.objectives, starts, p.counter2Win, 0.5, p.pools, stats);
		expect(stats.states).toBeLessThan(6000);
		// The widest such card the cap allows, end to end: 4,096 combinations of copies.
		const res = computePlan(many(12));
		expect(res.issues).toEqual([]);
		for (const m of res.milestones) {
			expect(total(m.pmf), m.label).toBeCloseTo(1, 12);
			expect(m.pmf.start, m.label).toBeGreaterThanOrEqual(m.possibleFrom);
			expect(end(m.pmf), m.label).toBeLessThanOrEqual(m.guaranteedFrom);
		}
	});
});

describe('Chronicled cards with several targets: input checks', () => {
	const codes = (input: PlanInput) =>
		computePlan(input).issues.map((i) => [i.severity, i.path, i.code]);

	it('needs at least one target', () => {
		expect(codes(plan([card('r', 'character', [])]))).toEqual([
			['error', 'objectives.0.targets', 'chronicled-targets']
		]);
	});

	it('needs a wish with room for the targets, read only with several', () => {
		const three: [number, number][] = [
			[-1, 0],
			[-1, 0],
			[-1, 0]
		];
		expect(codes(plan([card('r', 'character', three, { items: 2 })]))).toEqual([
			['error', 'objectives.0.pool.characters5', 'pool-targets']
		]);
		expect(
			codes(
				plan([
					card(
						'r',
						'weapon',
						[
							[0, 1],
							[0, 1]
						],
						{ items: 1 }
					)
				])
			)
		).toEqual([['error', 'objectives.0.pool.weapons5', 'pool-range']]);
		// One target reads no 5★ count outside Starglitter mode.
		expect(codes(plan([card('r', 'character', [[-1, 0]], { items: 1 })]))).toEqual([]);
	});

	it('checks the Fate Point’s target', () => {
		expect(
			codes(
				plan([
					card(
						'r',
						'character',
						[
							[-1, 0],
							[-1, 0]
						],
						{ fp: 1, toward: 2 }
					)
				])
			)
		).toEqual([['error', 'objectives.0.banner.toward', 'fate-point-toward']]);
	});

	it('caps the combinations of copies one card follows', () => {
		const c6: [number, number] = [-1, 6];
		expect(codes(plan([card('r', 'character', [c6, c6, c6, c6])]))).toEqual([]);
		expect(codes(plan([card('r', 'character', [c6, c6, c6, c6, [-1, 0]])]))).toEqual([
			['error', 'objectives.0.targets', 'chronicled-size']
		]);
	});
});
