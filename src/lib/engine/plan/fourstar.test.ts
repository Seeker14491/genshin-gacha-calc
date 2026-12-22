// Expected 4★ copies (PLAN.md §1.8, §2.10, §6.10).
import { describe, expect, it } from 'vitest';
import { convolve, mean } from '../dist/pmf';
import { FOUR_STAR, PITY, type PityBanner } from '../model/params';
import { stationary4 } from '../model/starglitter';
import { bruteForceCopyCounts, bruteForceFourStars } from '../testing/bruteforce';
import { PlanCache } from './compose';
import { computePlan } from './compute';
import { bannerCopies, capCopies, convolve2, countRows, type Grid } from './copycount';
import {
	activeWeights,
	bannerDP,
	clearFourStarCaches,
	computeFourStars,
	convolveSliced,
	finish,
	fourStarPrior,
	fourStarTask,
	type FourStarTask
} from './fourstar';
import { COPY_CAP, normalizePlan } from './normalize';
import { counted, SLICE } from './slice';
import type {
	CharacterStart,
	ChronicledObjective,
	ChronicledStart,
	FourStarRole,
	FourStarTrack,
	FourStarType,
	Objective,
	PlanInput,
	WeaponStart
} from './types';

const char = (id: string, current: number, target: number): Objective => ({
	kind: 'character',
	id,
	name: id,
	current: current as -1,
	target
});
const weapon = (id: string, current: number, target: number, fatePoints?: 0 | 1): Objective => ({
	kind: 'weapon',
	id,
	primary: { name: id, current, target },
	...(fatePoints !== undefined && { banner: { fatePoints, charted: 'primary' as const } })
});
const chron = (
	id: string,
	path: 'character' | 'weapon',
	current: number,
	target: number,
	more: Partial<ChronicledObjective> = {}
): Objective => ({
	kind: 'chronicled',
	id,
	path,
	targets: [{ name: id, current, target }],
	...more
});
const track = (
	id: string,
	type: FourStarType,
	roles?: Record<string, FourStarRole>,
	copies?: number
): FourStarTrack => ({
	id,
	type,
	...(roles && { roles }),
	...(copies !== undefined && { copies })
});

interface Spec {
	objectives: Objective[];
	fourStars: FourStarTrack[];
	character?: Partial<CharacterStart>;
	weapon?: Partial<WeaponStart>;
	chronicled?: Partial<ChronicledStart>;
	counter2Win?: number;
	pools?: PlanInput['pools'];
}

const input = (s: Spec): PlanInput => ({
	start: {
		character: { pity: 0, guaranteed: false, counter: 1, ...s.character },
		weapon: { pity: 0, guaranteed: false, ...s.weapon },
		chronicled: { pity: 0, ...s.chronicled }
	},
	objectives: s.objectives,
	fourStars: s.fourStars,
	...(s.counter2Win !== undefined && { model: { radianceCounter2Win: s.counter2Win } }),
	...(s.pools && { pools: s.pools })
});

const copies = (s: Spec) => computeFourStars(input(s))!;

function expectRelClose(a: number, b: number, tol: number, what: string) {
	if (a === 0 || b === 0) return expect(a, what).toBe(b);
	expect(Math.abs(a - b) / Math.max(Math.abs(a), Math.abs(b)), what).toBeLessThanOrEqual(tol);
}

// -- The joint chain's long run, from the raw constants ----------------------------------------------

function rate5(b: PityBanner, k: number) {
	const c = PITY[b];
	return k >= c.hard ? 1 : Math.min(1, c.base + c.step * Math.max(0, k - c.softStart + 1));
}
function rate4(b: PityBanner, k: number) {
	const c = FOUR_STAR[b];
	return k >= c.hard ? 1 : k >= c.softAt ? c.soft : c.base;
}

const longRuns = new Map<PityBanner, { pi: Float64Array; featured: number; off: number }>();

/**
 * The chain over (5★ pity, 4★ pity, 4★ guarantee) iterated to its long run from the exact 5★ pity
 * marginal, with the long-run featured and off-banner 4★s per pull.
 */
function longRun(b: PityBanner) {
	const hit = longRuns.get(b);
	if (hit) return hit;
	const h5 = PITY[b].hard;
	const { hard: h4, featured } = FOUR_STAR[b];
	const G = featured > 0 ? 2 : 1;
	const W = (h4 + 1) * G;
	let pi = new Float64Array(h5 * W);
	let surv = 1;
	for (let p = 0; p < h5; p++) {
		pi[p * W] = surv;
		surv *= 1 - rate5(b, p + 1);
	}
	const sum = pi.reduce((a, x) => a + x, 0);
	pi = pi.map((x) => x / sum);
	let f = 0;
	let o = 0;
	for (let it = 0; it < 3000; it++) {
		const nx = new Float64Array(pi.length);
		f = o = 0;
		for (let p5 = 0; p5 < h5; p5++)
			for (let p4 = 0; p4 <= h4; p4++)
				for (let g = 0; g < G; g++) {
					const w = pi[p5 * W + p4 * G + g];
					if (!w) continue;
					const q5 = rate5(b, p5 + 1);
					const up = Math.min(p4 + 1, h4) * G + g;
					nx[up] += w * q5;
					if (q5 >= 1) continue;
					const r4 = rate4(b, p4 + 1);
					const pf = g ? 1 : featured;
					const next = (p5 + 1) * W;
					f += w * (1 - q5) * r4 * pf;
					o += w * (1 - q5) * r4 * (1 - pf);
					nx[next] += w * (1 - q5) * r4 * pf;
					nx[next + G - 1] += w * (1 - q5) * r4 * (1 - pf);
					if (r4 < 1) nx[next + up] += w * (1 - q5) * (1 - r4);
				}
		pi = nx;
	}
	const out = { pi, featured: f, off: o };
	longRuns.set(b, out);
	return out;
}

describe('4★ copies (PLAN.md §2.10)', () => {
	it("starts an Unknown 4★ state at the joint chain's long run given the 5★ pity", () => {
		for (const b of ['character', 'weapon', 'chronicled'] as const) {
			const { pi } = longRun(b);
			const W = pi.length / PITY[b].hard;
			for (const p of [0, 1, 9, 40, 73, 76, 85]) {
				if (p >= PITY[b].hard) continue;
				const row = pi.subarray(p * W, (p + 1) * W);
				const total = row.reduce((a, x) => a + x, 0);
				if (total === 0) continue; // weapon pity past 76: never reached in the long run
				const prior = fourStarPrior(b, p);
				row.forEach((x, i) =>
					expect(Math.abs(x / total - prior[i]), `${b} pity ${p} state ${i}`).toBeLessThan(1e-13)
				);
			}
		}
	});

	it("matches research/fourstar_copies.mjs's exact values to 1e-9", () => {
		// The research script rounds r₂ to 0.0897, i.e. a counter-2 win chance of 54.485%.
		const w2 = 0.54485;
		const C = (target: number, four: CharacterStart['fourStar']) =>
			copies({
				objectives: [char('c', -1, target)],
				fourStars: [track('x', 'character')],
				character: { fourStar: four },
				counter2Win: w2
			})[0].total;
		expectRelClose(C(0, { pity: 9, guaranteed: true }), 2.865458302675795, 1e-9, 'C0, 9 + g');
		expectRelClose(C(0, { pity: 0, guaranteed: false }), 2.561829474318027, 1e-9, 'C0, 0');
		expectRelClose(C(6, { pity: 0, guaranteed: false }), 18.20130222835023, 1e-9, 'C6, 0');
		const R1 = copies({
			objectives: [weapon('w', 0, 1)],
			fourStars: [track('y', 'weapon')],
			weapon: { fourStar: { pity: 8, guaranteed: true } }
		})[0].total;
		expectRelClose(R1, 2.140838883087191, 1e-9, 'R1, 8 + g');

		// Its "4★ unknown" is the app's prior.
		expectRelClose(C(0, undefined), 2.699719340762981, 1e-9, 'C0');
		expectRelClose(C(2, undefined), 7.854144645099832, 1e-9, 'C2');
		expectRelClose(C(6, undefined), 18.34033724405541, 1e-9, 'C6');
		const guaranteedC0 = copies({
			objectives: [char('c', -1, 0)],
			fourStars: [track('x', 'character')],
			character: { pity: 80, guaranteed: true },
			counter2Win: w2
		})[0].total;
		expectRelClose(guaranteedC0, 0.02556744336518429, 1e-9, 'C0 guaranteed from pity 80');
		const R = (target: number) =>
			copies({ objectives: [weapon('w', 0, target)], fourStars: [track('y', 'weapon')] })[0].total;
		expectRelClose(R(1), 2.046046583389641, 1e-9, 'R1');
		expectRelClose(R(5), 10.2302329169482, 1e-9, 'R5');

		// Its comparison rows start from the 4★-only chain's stationary state (Starglitter mode's).
		const stationary = (b: PityBanner) => {
			const s = new Float64Array((FOUR_STAR[b].hard + 1) * 2);
			s.set(stationary4(b));
			return s;
		};
		const fromStationary = (
			o: Objective,
			b: PityBanner,
			items: number,
			more: Spec = {} as Spec
		) => {
			const plan = normalizePlan(input({ ...more, objectives: [o], fourStars: [] })).plan!;
			const { a, M } = activeWeights(plan, b, [0], { counter2Win: plan.counter2Win });
			const dp = finish(bannerDP(b, plan.start[b].pity, stationary(b), M));
			let e = 0;
			for (let l = 1; l <= dp.L; l++)
				for (let m = 0; m < a[0].length; m++) e += a[0][m] * dp.F[l * M + m];
			return e / items;
		};
		const w = { counter2Win: w2 } as Spec;
		expectRelClose(
			fromStationary(char('c', -1, 0), 'character', 3, w),
			2.679093741475701,
			1e-9,
			'C0'
		);
		expectRelClose(
			fromStationary(char('c', -1, 6), 'character', 3, w),
			18.31965605571514,
			1e-9,
			'C6'
		);
		expectRelClose(fromStationary(weapon('w', 0, 1), 'weapon', 5), 2.029530178326081, 1e-9, 'R1');
	});

	it('gives the long-run rate × expected pulls from 5★ pity 0 with the 4★ state Unknown', () => {
		// Renewal–reward: from a 5★ in the long run, every 5★ interval starts in ν, and the objective
		// ends on a 5★ drawn independently of the 4★s.
		const cases: [Objective, FourStarType, number][] = [
			[char('c', -1, 0), 'character', 3],
			[char('c', -1, 2), 'character', 3],
			[weapon('w', 0, 1), 'weapon', 5],
			[weapon('w', 0, 5), 'weapon', 5]
		];
		for (const [o, type, items] of cases) {
			const spec: Spec = { objectives: [o], fourStars: [track('x', type)] };
			const ms = computePlan(input(spec)).milestones;
			const rate = longRun(o.kind).featured / items;
			expectRelClose(copies(spec)[0].total, rate * mean(ms.at(-1)!.pmf), 1e-11, o.id);
		}
		const spec: Spec = {
			objectives: [chron('r', 'character', -1, 1)],
			fourStars: [track('x', 'character', { r: 'in-list' })]
		};
		const ms = computePlan(input(spec)).milestones;
		const rate = (longRun('chronicled').off * 0.5) / 4;
		expectRelClose(copies(spec)[0].total, rate * mean(ms.at(-1)!.pmf), 1e-11, 'Chronicled');
	});

	it('takes the 4★ state into account pull by pull', () => {
		// A weapon R1 with the Fate Point from weapon pity 76 takes one pull, a certain 5★.
		const certain = copies({
			objectives: [weapon('w', 0, 1, 1)],
			fourStars: [track('y', 'weapon')],
			weapon: { pity: 76 }
		})[0];
		expect([...certain.expected]).toEqual([0, 0]);
		expect(certain.total).toBe(0);
		// 4★ pity at hard with the guarantee: the next pull is the item unless it is a 5★.
		const first = (b: 'character' | 'weapon', p4: number, items: number) => {
			const o = b === 'character' ? char('c', -1, 0) : weapon('w', 0, 1);
			const e = copies({
				objectives: [o],
				fourStars: [track('x', b)],
				[b]: { fourStar: { pity: p4, guaranteed: true } }
			})[0].expected[1];
			expectRelClose(e, (1 - PITY[b].base) / items, 1e-15, b);
		};
		first('character', 9, 3);
		first('weapon', 8, 5);
		// At hard (a 5★ took the due pull) the same: the 4★ is certain on the next pull without a 5★.
		first('character', 10, 3);
		first('weapon', 9, 5);
		const at = (p4: number) =>
			copies({
				objectives: [char('c', -1, 1)],
				fourStars: [track('x', 'character')],
				character: { fourStar: { pity: p4, guaranteed: false } }
			})[0];
		const [due, past] = [at(9), at(10)];
		expect(past.expected).toEqual(due.expected);
		expect(past.dist).toEqual(due.dist);
	});

	it('weighs each role by its share of the 4★ drops', () => {
		const spec = (pools?: PlanInput['pools']): Spec => ({
			objectives: [char('c', -1, 1), weapon('w', 0, 1)],
			fourStars: [
				track('char', 'character', { w: 'none' }),
				track('weap', 'weapon', { w: 'none' }),
				track('offChar', 'character', { c: 'off-banner', w: 'none' }),
				track('weapOnW', 'weapon', { c: 'none', w: 'off-banner' }),
				track('charOnW', 'character', { c: 'none', w: 'off-banner' })
			],
			...(pools && { pools })
		});
		const [char_, weap, offChar, weapOnW, charOnW] = copies(spec()).map((r) => r.total);
		const sc = FOUR_STAR.character.offCharacter;
		const sw = FOUR_STAR.weapon.offCharacter;
		// Off-banner characters and weapons on one banner share its off-banner stream.
		expectRelClose(weap / offChar, (1 - sc) / 18 / (sc / 46), 1e-12, 'character banner');
		expectRelClose(weapOnW / charOnW, (1 - sw) / 14 / (sw / 49), 1e-12, 'weapon banner');
		expect(char_).toBeGreaterThan(weap);
		// The pools scale them.
		const [, weap2, offChar2, weapOnW2, charOnW2] = copies(
			spec({ characters4: 59, weapons4: 24 })
		).map((r) => r.total);
		expectRelClose(weap2, (weap * 18) / 24, 1e-12, 'weapons4, character banner');
		expectRelClose(weapOnW2, (weapOnW * 14) / 20, 1e-12, 'weapons4, weapon banner');
		expectRelClose(offChar2, (offChar * 46) / 56, 1e-12, 'characters4, character banner');
		expectRelClose(charOnW2, (charOnW * 49) / 59, 1e-12, 'characters4, weapon banner');
		// The Chronicled Wish: half of its 4★s are its characters, half weapons.
		const [c, w] = copies({
			objectives: [chron('r', 'character', -1, 0, { pool: { characters4: 8, weapons4: 20 } })],
			fourStars: [track('c', 'character', { r: 'in-list' }), track('w', 'weapon', { r: 'in-list' })]
		}).map((r) => r.total);
		expectRelClose(c / w, 20 / 8, 1e-12, 'Chronicled');
	});

	it('breaks the total down by objective, in plan order', () => {
		const [r] = copies({
			objectives: [char('a', -1, 0), weapon('w', 0, 1), char('b', -1, 0)],
			fourStars: [track('x', 'character')]
		});
		expect(r.byObjective.map((x) => [x.objectiveId, x.role])).toEqual([
			['a', 'featured'],
			['w', 'off-banner'],
			['b', 'off-banner']
		]);
		expectRelClose(
			r.byObjective.reduce((s, x) => s + x.total, 0),
			r.total,
			1e-14,
			'sum'
		);
		expect(r.expected.at(-1)).toBe(r.total);
		const none = copies({
			objectives: [char('a', -1, 0)],
			fourStars: [track('x', 'character', { a: 'none' })]
		})[0];
		expect(none.total).toBe(0);
		expect(none.expected.every((x) => x === 0)).toBe(true);
	});

	it('runs only with a tracked 4★ and valid input', () => {
		expect(computeFourStars(input({ objectives: [char('a', -1, 0)], fourStars: [] }))).toBeNull();
		expect(
			computeFourStars(
				input({ objectives: [char('a', -1, -1)], fourStars: [track('x', 'character')] })
			)
		).toBeNull();
	});

	it('leaves the 5★ results and their cached stages alone', () => {
		const cache = new PlanCache();
		const base: Spec = { objectives: [char('a', -1, 1), weapon('w', 0, 1)], fourStars: [] };
		const before = computePlan(input(base), cache).milestones;
		const after = computePlan(
			input({
				...base,
				fourStars: [track('x', 'weapon')],
				character: { fourStar: { pity: 3, guaranteed: true } },
				pools: { weapons4: 20 }
			}),
			cache
		).milestones;
		after.forEach((m, i) => expect(m.pmf).toBe(before[i].pmf));
	});
});

describe('4★ copies vs a pull-by-pull walk (PLAN.md §6.10)', () => {
	const cases: [string, Spec][] = [
		[
			'one character objective, 4★ state Unknown',
			{
				objectives: [char('c', -1, 0)],
				fourStars: [track('x', 'character'), track('y', 'weapon')],
				character: { pity: 75 }
			}
		],
		[
			'two character objectives coupled by the counter',
			{
				objectives: [char('a', -1, 0), char('b', -1, 0)],
				fourStars: [
					track('x', 'character'),
					track('z', 'character', { a: 'off-banner', b: 'featured' }),
					// Off-banner on both: the same shares throughout.
					track('y', 'weapon')
				],
				character: { pity: 85, fourStar: { pity: 4, guaranteed: false } }
			}
		],
		[
			'a weapon objective, 4★ state Unknown',
			{
				objectives: [weapon('w', 0, 2)],
				fourStars: [track('y', 'weapon'), track('x', 'character')],
				weapon: { pity: 60 }
			}
		],
		[
			'a Chronicled objective',
			{
				objectives: [chron('r', 'weapon', 0, 1, { pool: { characters4: 5, weapons4: 21 } })],
				fourStars: [
					track('x', 'character', { r: 'in-list' }),
					track('y', 'weapon', { r: 'in-list' })
				],
				chronicled: { pity: 70 }
			}
		],
		[
			'a Chronicled card with two targets and a Fate Point toward the second',
			{
				objectives: [
					chron('r', 'weapon', 0, 1, {
						targets: [
							{ name: 'r0', current: 0, target: 1 },
							{ name: 'r1', current: 0, target: 1 }
						],
						banner: { fatePoints: 1, toward: 1 },
						pool: { weapons5: 3, characters4: 5, weapons4: 21 }
					})
				],
				fourStars: [
					track('x', 'character', { r: 'in-list' }),
					track('y', 'weapon', { r: 'in-list' })
				],
				chronicled: { pity: 60 }
			}
		],
		[
			'character, then weapon, then Chronicled',
			{
				objectives: [
					char('c', -1, 0),
					weapon('w', 0, 1, 1),
					chron('r', 'character', -1, 0, { banner: { fatePoints: 1 } })
				],
				fourStars: [
					track('x', 'character', { r: 'in-list' }),
					track('y', 'weapon', { r: 'in-list' })
				],
				character: { pity: 75 },
				weapon: { pity: 70, fourStar: { pity: 3, guaranteed: true } },
				chronicled: { pity: 80, fourStar: { pity: 5 } },
				pools: { characters4: 50, weapons4: 19 }
			}
		],
		[
			'weapon, then character',
			{
				objectives: [weapon('w', 0, 1, 1), char('c', -1, 0)],
				fourStars: [track('x', 'character'), track('y', 'weapon')],
				character: { pity: 60, guaranteed: true },
				weapon: { pity: 72, fourStar: { pity: 0, guaranteed: false } }
			}
		]
	];
	for (const [name, spec] of cases)
		it(`agrees to 1e-12: ${name}`, () => {
			const result = copies(spec);
			const maxN = result[0].expected.length - 1;
			const walk = bruteForceFourStars(normalizePlan(input(spec)).plan!, maxN);
			result.forEach((r, j) => {
				for (let N = 0; N <= maxN; N++)
					expectRelClose(r.expected[N], walk[j][N], 1e-12, `${r.id} N=${N}`);
			});
		});
	// Carrying the copies makes the walk slower (every banner's 4★ state stays in its state, times
	// the copies). The longer plans are compared over their first pulls, which take in every
	// objective; the three-banner one gives way to one whose objectives all start near hard pity,
	// compared to its end. The others run to their end too.
	const prefix: Record<string, number> = {
		'two character objectives coupled by the counter': 40,
		'a weapon objective, 4★ state Unknown': 30
	};
	const countCases: [string, Spec][] = [
		...cases.filter(([name]) => name !== 'character, then weapon, then Chronicled'),
		[
			'character, weapon and Chronicled, each near hard pity',
			{
				objectives: [
					char('c', -1, 0),
					weapon('w', 0, 1, 1),
					chron('r', 'character', -1, 0, { banner: { fatePoints: 1 } })
				],
				fourStars: [
					track('x', 'character', { r: 'in-list' }),
					track('y', 'weapon', { c: 'none', r: 'in-list' })
				],
				character: { pity: 86, guaranteed: true },
				weapon: { pity: 76, fourStar: { pity: 8, guaranteed: false } },
				chronicled: { pity: 84, fourStar: { pity: 9 } },
				pools: { characters4: 50, weapons4: 19 }
			}
		],
		[
			'a weapon counted past R5',
			{
				objectives: [weapon('w', 0, 1)],
				fourStars: [track('y', 'weapon', undefined, 11)],
				weapon: { pity: 40, fourStar: { pity: 8, guaranteed: true } }
			}
		]
	];
	for (const [name, spec] of countCases)
		it(`counts the copies as the walk does, to 1e-12: ${name}`, () => {
			const result = copies(spec);
			const plan = normalizePlan(input(spec)).plan!;
			result.forEach((r, j) => {
				const C = r.cap + 1;
				const last = r.expected.length - 1;
				expect(r.dist!.length).toBe((last + 1) * C);
				const maxN = Math.min(last, prefix[name] ?? last);
				const walk = bruteForceCopyCounts(plan, j, r.cap, maxN);
				for (let i = 0; i < walk.dist.length; i++) {
					const what = `${r.id} N=${Math.floor(i / C)} c=${i % C}`;
					expectRelClose(r.dist![i], walk.dist[i], 1e-12, what);
					expectRelClose(r.gain![i], walk.gain[i], 1e-12, `${what} gain`);
				}
			});
		});
});

describe('4★ copy counts (PLAN.md §2.11)', () => {
	const at = (r: { dist: Float64Array | null; cap: number }, N: number) =>
		r.dist!.subarray(N * (r.cap + 1), (N + 1) * (r.cap + 1));

	it('count up to C6 for a character and R5 for a weapon, each N a distribution', () => {
		const result = copies({
			objectives: [char('c', -1, 2), weapon('w', 0, 1)],
			fourStars: [track('x', 'character'), track('y', 'weapon')],
			character: { counter: 1 }
		});
		expect(result.map((r) => r.cap)).toEqual([7, 5]);
		for (const r of result) {
			const last = r.expected.length - 1;
			expect(Array.from(at(r, 0))).toEqual([1, ...Array(r.cap).fill(0)]);
			for (let N = 0; N <= last; N++) {
				const sum = at(r, N).reduce((a, x) => a + x, 0);
				expect(Math.abs(sum - 1), `${r.id} N=${N}`).toBeLessThan(1e-13);
				// No more copies than pulls.
				for (let c = N + 1; c <= r.cap; c++) expect(at(r, N)[c]).toBe(0);
			}
			// The chance of at least k copies only rises.
			for (let k = 1; k <= r.cap; k++)
				for (let N = 1; N <= last; N++) {
					const tail = (M: number) =>
						at(r, M)
							.subarray(k)
							.reduce((a, x) => a + x, 0);
					expect(tail(N)).toBeGreaterThanOrEqual(tail(N - 1) * (1 - 1e-14));
				}
		}
	});

	it('count a weapon past R5, the counts below R5 unchanged', () => {
		const spec = (copies?: number): Spec => ({
			objectives: [
				{
					kind: 'weapon',
					id: 'w',
					primary: { name: 'a', current: 0, target: 5 },
					secondary: { name: 'b', current: 0, target: 5 }
				}
			],
			fourStars: [track('y', 'weapon', undefined, copies)]
		});
		const [r5] = copies(spec());
		const [r] = copies(spec(15));
		expect([r5.cap, r.cap]).toEqual([5, 15]);
		expect(r.expected).toEqual(r5.expected);
		const last = r.expected.length - 1;
		for (const N of [0, 100, 600, last]) {
			for (let c = 0; c < 5; c++) expectRelClose(at(r, N)[c], at(r5, N)[c], 1e-12, `N=${N} c=${c}`);
			const more = at(r, N).subarray(5);
			expectRelClose(
				more.reduce((a, x) => a + x, 0),
				at(r5, N)[5],
				1e-12,
				`N=${N} R5 or more`
			);
		}
		// Both 5★ weapons to R5 bring three R5s of one featured 4★ in 53.32% of plans, as 600,000
		// simulated runs do (53.30% ± 0.06).
		expect(at(r, last)[15]).toBeCloseTo(0.53322, 5);
	});

	it('answer a lower count from a higher one as if counted afresh', () => {
		// Two banners, so the lowered counts go through the convolutions too.
		const spec = (copies: number): Spec => ({
			objectives: [weapon('w', 0, 2), char('c', -1, 0), weapon('v', 0, 1)],
			fourStars: [track('y', 'weapon', undefined, copies)]
		});
		const fresh = new Map<number, ReturnType<typeof copies>[number]>();
		for (const n of [5, 6, 11, 13, 25]) {
			clearFourStarCaches();
			fresh.set(n, copies(spec(n))[0]);
		}
		// 25 last: its counts are still held, and each lower count reads them.
		for (const n of [13, 11, 6, 5]) {
			const [r] = copies(spec(n));
			const want = fresh.get(n)!;
			expect(r.cap).toBe(n);
			expect(r.dist!.length).toBe(want.dist!.length);
			for (let i = 0; i < r.dist!.length; i++) {
				expectRelClose(r.dist![i], want.dist![i], 1e-12, `up to ${n}, entry ${i}`);
				expectRelClose(r.gain![i], want.gain![i], 1e-12, `up to ${n}, gain ${i}`);
			}
		}
	});

	it('count a banner again only for more copies than it holds, by the five', () => {
		const work = (copies: number) => {
			const start = counted();
			computeFourStars(
				input({
					objectives: [weapon('w', 0, 2)],
					fourStars: [track('y', 'weapon', undefined, copies)]
				})
			);
			return counted() - start;
		};
		clearFourStarCaches();
		const first = work(11);
		// 11 was counted as 15, which answers everything up to it.
		for (const n of [12, 15, 7, 5, 11]) expect(work(n), `up to ${n}`).toBeLessThan(first / 100);
		expect(work(16)).toBeGreaterThan(first);
	});

	it('count weapons with the same shares once, whatever order they are listed in', () => {
		const run = (...caps: number[]) => {
			clearFourStarCaches();
			const start = counted();
			const results = copies({
				objectives: [weapon('w', 0, 2)],
				fourStars: caps.map((n) => track(`x${n}`, 'weapon', undefined, n))
			});
			return { results, work: counted() - start };
		};
		// 5, 10, 15 took a count each: every one was past what the one before held (Codex review).
		const up = run(5, 10, 15);
		const down = run(15, 10, 5);
		expect(up.work).toBe(down.work);
		expect(up.work).toBeLessThan(run(15).work * 1.1);
		// Each result stays with its item.
		expect(up.results.map((r) => [r.id, r.cap])).toEqual([
			['x5', 5],
			['x10', 10],
			['x15', 15]
		]);
		expect(down.results.toReversed()).toEqual(up.results);
	});

	it('lower a cap without losing a chance', () => {
		const p = Float64Array.of(0.1, 0.2, 0.3, 0.4);
		const g: Grid = { start: 4, n: 1, C: 4, p };
		const { A, G, E } = capCopies({ A: [g], G: [g], E: [g] }, 2);
		for (const [x] of [A, E]) {
			expect(x).toMatchObject({ start: 4, n: 1, C: 3 });
			expect(Array.from(x.p)).toEqual([0.1, 0.2, 0.3 + 0.4]);
		}
		// A copy past the cap is no milestone's.
		expect(Array.from(G[0].p)).toEqual([0.1, 0.2, 0]);
		// A banner that never gives the item, or one counted no further, is as it was.
		expect(capCopies({ A: [g], G: [g], E: [g] }, 3).A[0]).toBe(g);
	});

	it('average to the expected copies when the cap cannot be reached', () => {
		// Guaranteed featured from pity 85: done within 5 pulls, so never 7 copies.
		const [r] = copies({
			objectives: [char('c', -1, 0)],
			fourStars: [track('x', 'character')],
			character: { pity: 85, guaranteed: true }
		});
		for (let N = 0; N < r.expected.length; N++) {
			const m = at(r, N).reduce((a, x, c) => a + c * x, 0);
			expectRelClose(m, r.expected[N], 1e-13, `N=${N}`);
		}
	});

	it('come after the expected copies, which the task yields first', () => {
		const task = fourStarTask(
			input({ objectives: [char('c', -1, 1)], fourStars: [track('x', 'character')] })
		)!;
		let first = task.next();
		while (!first.done && !first.value) first = task.next();
		expect(first.done).toBe(false);
		const early = first.value!;
		expect(early.map((r) => [r.dist, r.gain])).toEqual([[null, null]]);
		let step = task.next();
		while (!step.done) {
			expect(step.value).toBeUndefined();
			step = task.next();
		}
		const [r] = step.value;
		expect(r.expected).toEqual(early[0].expected);
		expect(r.dist).not.toBeNull();
		// The early results are copies: counting never changes them.
		expect(early[0].dist).toBeNull();
	});

	/**
	 * The task's steps, to the expected copies or to its end: the most work counted in one step,
	 * and the work in all. Counted work, not time, so a loaded machine changes nothing. It sees only
	 * the work a loop counts; the next describe checks that each loop counts what it does. Each test
	 * starts with the module's DP caches empty, so what ran before can't make it cold or warm.
	 */
	function steps(task: FourStarTask, toEnd: boolean) {
		const start = counted();
		let most = 0;
		for (;;) {
			const before = counted();
			const step = task.next();
			most = Math.max(most, counted() - before);
			if (step.done || (!toEnd && step.value)) return { most, total: counted() - start, step };
		}
	}
	// One step counts at most SLICE, plus the chunk that crossed it: a pull of the expected copies'
	// DP (at most 5★ count × 90 × 22 slots, 1.1·10⁵ for four C6s), a row of the counts' DP, or one
	// count of four entries of a convolution (2·10⁵ products for a C6's 6,000 pulls by 8 counts).
	const STEP = 1.5 * SLICE;

	it('yield every slice of work, the expected copies included', () => {
		// Four C6s on one banner: about 0.6 s of expected copies, in one step before slicing.
		clearFourStarCaches();
		const task = fourStarTask(
			input({
				objectives: ['a', 'b', 'c', 'd'].map((id) => char(id, -1, 6)),
				fourStars: [track('x', 'character')]
			})
		)!;
		const { most, total, step } = steps(task, false);
		expect(step.done).toBe(false);
		expect(total).toBeGreaterThan(20 * SLICE);
		expect(most).toBeLessThan(STEP);
	});

	it('yield through the placement of a long mixed-banner plan, cold and warm', () => {
		// Eight objectives on two banners: each objective's expected copies are convolved with the
		// other banner's pulls before it, ~50 ms in one step before slicing (Codex review).
		const spec = input({
			objectives: ['a', 'b', 'c', 'd'].flatMap((id) => [char(id, -1, 6), weapon(`${id}w`, 0, 5)]),
			fourStars: [track('x', 'character'), track('y', 'weapon')]
		});
		const cache = new PlanCache();
		clearFourStarCaches();
		for (const run of ['cold', 'warm']) {
			const { most, total, step } = steps(fourStarTask(spec, cache)!, false);
			expect(step.done, run).toBe(false);
			// Warm, the placement's convolutions are the work: several slices of it.
			expect(total, run).toBeGreaterThan(4 * SLICE);
			expect(most, run).toBeLessThan(STEP);
		}
	});

	it('yield every slice of work through the counts, chain rows and convolutions across banners', () => {
		clearFourStarCaches();
		const { most, total, step } = steps(
			fourStarTask(
				input({
					objectives: [char('a', -1, 2), weapon('w', 0, 1), char('b', -1, 2), weapon('v', 0, 1)],
					fourStars: [track('x', 'character'), track('y', 'weapon')]
				})
			)!,
			true
		);
		expect(step.done).toBe(true);
		expect(total).toBeGreaterThan(20 * SLICE);
		expect(most).toBeLessThan(STEP);
	});

	it("give each copy's chance on a pull directly, however small", () => {
		// The first copy can wait for most of the plan, at a chance far below the cdf's rounding: the
		// difference of two cdfs near 1 would be 0 (Codex review).
		const spec: Spec = {
			objectives: [char('c', -1, 0)],
			fourStars: [track('x', 'character')],
			character: { counter: 1, fourStar: { pity: 0, guaranteed: false } }
		};
		const [r] = copies(spec);
		const C = r.cap + 1;
		const last = r.expected.length - 1;
		const walk = bruteForceCopyCounts(normalizePlan(input(spec)).plan!, 0, r.cap, last);
		const late = r.gain![(last - 1) * C];
		expect(late).toBeGreaterThan(0);
		expect(late).toBeLessThan(1e-15);
		expectRelClose(late, walk.gain[(last - 1) * C], 1e-12, 'first copy on the second-to-last pull');
		for (let N = 0; N <= last; N++) {
			for (let c = 0; c < r.cap; c++)
				expect(r.gain![N * C + c], `N=${N} c=${c}`).toBeGreaterThanOrEqual(0);
			// None from the top count, which counts no further.
			expect(r.gain![N * C + r.cap]).toBe(0);
		}
	});

	it('give a 4★ with no share anywhere no copies', () => {
		const [r] = copies({
			objectives: [char('c', -1, 0), weapon('w', 0, 1)],
			fourStars: [track('x', 'character', { c: 'none', w: 'none' })]
		});
		for (let N = 0; N < r.expected.length; N++) expect(at(r, N)[0]).toBeCloseTo(1, 14);
	});
});

describe('slicing of the 4★ loops (PLAN.md §2.11)', () => {
	// Each loop's yields against the work its input sets, worked out here rather than counted by the
	// loop: a loop that stops counting its work, or counts less of it, yields too seldom.

	/** Runs a sliced loop to its end: its result and how many times it yielded. */
	function run<T>(gen: Generator<undefined, T>) {
		let yields = 0;
		for (;;) {
			const step = gen.next();
			if (step.done) return { value: step.value, yields };
			yields++;
		}
	}
	/**
	 * The fewest yields for `work` units counted at most `chunk` at a time: the budget can come in
	 * with up to a slice, and each yield takes at most SLICE + chunk of it.
	 */
	const fewest = (work: number, chunk: number) => Math.floor((work - SLICE) / (SLICE + chunk));
	/** n nonzero values in (0, 1]. */
	const dense = (n: number, seed: number) =>
		Float64Array.from({ length: n }, (_, i) => (((i * 7919 + seed) % 97) + 1) / 98);
	/**
	 * The (5★ count m, 5★ pity) rows holding mass on a character banner from pity 0, summed over the
	 * pulls: row m ≥ 1 has mass at every pity 0 … 89 before each pull m + 90 … 90m + 1, as its m-th
	 * 5★ can come on any pull m … 90m. The DPs scan each such row in full.
	 */
	const heldRows = (M: number) => {
		let s = 0;
		for (let m = 1; m < M; m++) s += (89 * m - 88) * 90;
		return s;
	};

	it('yield through a copy-count convolution by its products, with the same result', () => {
		const a: Grid = { start: 3, n: 400, C: 8, p: dense(400 * 8, 1) };
		const b: Grid = { start: 5, n: 500, C: 8, p: dense(500 * 8, 2) };
		const C = 8;
		const { value, yields } = run(convolve2(a, b, C));
		// a's entries at count ca take b's below C − 1 − ca one by one and the rest summed, so
		// 8 + 7 + … + 1 passes over b's pulls for each of a's: 7·10⁶ products, four pulls at a time.
		const passes = (C * (C + 1)) / 2;
		expect(yields).toBeGreaterThanOrEqual(fewest(a.n * passes * b.n, 4 * C * b.n + 1));
		expect(yields).toBeGreaterThanOrEqual(6);
		const want = new Float64Array((a.n + b.n - 1) * C);
		for (let i = 0; i < a.n; i++)
			for (let ca = 0; ca < a.C; ca++)
				for (let cb = 0; cb < b.C; cb++)
					for (let k = 0; k < b.n; k++)
						want[(i + k) * C + Math.min(C - 1, ca + cb)] += a.p[i * a.C + ca] * b.p[k * b.C + cb];
		expect(value).toMatchObject({ start: 8, n: a.n + b.n - 1, C });
		expect(value.p.length).toBe(want.length);
		want.forEach((x, i) => expectRelClose(value.p[i], x, 1e-13, `entry ${i}`));
	});

	it('convolve copy counts of any shape as the direct sum does', () => {
		const grid = (n: number, C: number, seed: number): Grid => {
			const p = dense(n * C, seed);
			// Some exact zeros: they must stay zeros.
			for (let i = 0; i < p.length; i += 3) p[i] = 0;
			return { start: seed, n, C, p };
		};
		// Lengths around the four pulls taken at a time; a banner that never gives the item has C = 1.
		for (const [na, nb, Ca, Cb, C] of [
			[1, 1, 1, 1, 1],
			[1, 9, 1, 6, 6],
			[2, 5, 6, 1, 6],
			[5, 3, 6, 6, 6],
			[7, 8, 16, 16, 16],
			[8, 2, 1, 1, 16]
		]) {
			const a = grid(na, Ca, 1);
			const b = grid(nb, Cb, 2);
			const want = new Float64Array((na + nb - 1) * C);
			for (let i = 0; i < na; i++)
				for (let ca = 0; ca < Ca; ca++)
					for (let k = 0; k < nb; k++)
						for (let cb = 0; cb < Cb; cb++)
							want[(i + k) * C + Math.min(C - 1, ca + cb)] += a.p[i * Ca + ca] * b.p[k * Cb + cb];
			const { value } = run(convolve2(a, b, C));
			expect(value.p.length).toBe(want.length);
			want.forEach((x, i) => expectRelClose(value.p[i], x, 1e-13, `${na}×${nb} entry ${i}`));
		}
	});

	it('yield through a placement convolution by its products, with the same result', () => {
		const a = { start: 2, p: dense(20_000, 3) };
		const b = { start: 7, p: dense(1_000, 4) };
		const { value, yields } = run(convolveSliced(a, b));
		// 2·10⁷ products.
		expect(yields).toBeGreaterThanOrEqual(fewest(a.p.length * b.p.length, b.p.length + 1));
		expect(yields).toBeGreaterThanOrEqual(18);
		expect(value).toEqual(convolve(a, b));
	});

	it("yield through the expected copies' DP by the states it holds", () => {
		const M = 16;
		const sigma0 = fourStarPrior('character', 0);
		const W = sigma0.length;
		const { value, yields } = run(bannerDP('character', 0, sigma0, M));
		expect(value.L).toBe(90 * M);
		// 1.9·10⁷ slots; one pull scans at most M rows of 90 pities by W 4★ states.
		expect(yields).toBeGreaterThanOrEqual(fewest(heldRows(M) * W, M * 90 * W + M));
		expect(yields).toBeGreaterThanOrEqual(16);
	});

	it("yield through the copy counts' DP by the states it holds", () => {
		const M = 6;
		const sigma0 = fourStarPrior('character', 0);
		const W = sigma0.length;
		const cap = COPY_CAP.character;
		const C = cap + 1;
		const rows = countRows([new Float64Array(M).fill(1)], [new Float64Array(M + 1)], M, 0.5, 0.1);
		const { value, yields } = run(bannerCopies('character', 0, sigma0, rows, cap, 90 * M));
		expect(value.A[0].n).toBeGreaterThan(0);
		// 1.4·10⁷ slots; one row of one pull scans at most 90 pities by W 4★ states by C counts.
		expect(yields).toBeGreaterThanOrEqual(fewest(heldRows(M) * W * C, 91 * W * C));
		expect(yields).toBeGreaterThanOrEqual(12);
	});
});

describe('4★ inputs (PLAN.md §4.2)', () => {
	const issues = (s: Spec) => normalizePlan(input(s)).issues.map((i) => [i.path, i.code]);

	it('default to featured on the first objective of the type, off-banner elsewhere', () => {
		const plan = normalizePlan(
			input({
				objectives: [
					weapon('w1', 0, 1),
					char('c1', -1, 0),
					chron('r', 'character', -1, 0),
					char('c2', -1, 0),
					weapon('w2', 0, 1)
				],
				fourStars: [track('x', 'character'), track('y', 'weapon', { w2: 'featured', w1: 'none' })]
			})
		).plan!;
		expect(plan.fourStars.map((f) => f.roles)).toEqual([
			['off-banner', 'featured', 'none', 'off-banner', 'off-banner'],
			['none', 'off-banner', 'none', 'off-banner', 'featured']
		]);
	});

	it('check roles against the objective', () => {
		const objectives = [char('c', -1, 0), weapon('w', 0, 1), chron('r', 'character', -1, 0)];
		expect(issues({ objectives, fourStars: [track('y', 'weapon', { c: 'featured' })] })).toEqual([
			['fourStars.0.roles.0', 'four-star-featured-type']
		]);
		expect(issues({ objectives, fourStars: [track('x', 'character', { w: 'featured' })] })).toEqual(
			[['fourStars.0.roles.1', 'four-star-featured-type']]
		);
		expect(issues({ objectives, fourStars: [track('x', 'character', { r: 'featured' })] })).toEqual(
			[['fourStars.0.roles.2', 'four-star-role']]
		);
		expect(issues({ objectives, fourStars: [track('x', 'character', { c: 'in-list' })] })).toEqual([
			['fourStars.0.roles.0', 'four-star-role']
		]);
		expect(
			issues({ objectives, fourStars: [track('x', 'character'), track('x', 'weapon')] })
		).toEqual([['fourStars.1.id', 'four-star-id']]);
	});

	it('allow 3 featured characters on a character card and 5 weapons on a weapon card', () => {
		const chars = (n: number) => Array.from({ length: n }, (_, i) => track(`c${i}`, 'character'));
		const weapons = (n: number) => Array.from({ length: n }, (_, i) => track(`w${i}`, 'weapon'));
		const objectives = [char('c', -1, 0), weapon('w', 0, 1)];
		expect(issues({ objectives, fourStars: [...chars(3), ...weapons(5)] })).toEqual([]);
		expect(issues({ objectives, fourStars: chars(4) })).toEqual([
			['fourStars.3.roles.0', 'four-star-featured-count']
		]);
		expect(issues({ objectives, fourStars: weapons(6) })).toEqual([
			['fourStars.5.roles.1', 'four-star-featured-count']
		]);
	});

	it('count a weapon up to 5–50 copies, and a character to C6 whatever it says', () => {
		const objectives = [weapon('w', 0, 1)];
		const caps = (...fourStars: FourStarTrack[]) =>
			normalizePlan(input({ objectives, fourStars })).plan!.fourStars.map((f) => f.cap);
		expect(
			caps(
				track('a', 'weapon'),
				track('b', 'weapon', undefined, 11),
				track('c', 'weapon', undefined, 50),
				track('d', 'character', undefined, 50)
			)
		).toEqual([5, 11, 50, 7]);
		for (const bad of [4, 51, 7.5, NaN])
			expect(issues({ objectives, fourStars: [track('y', 'weapon', undefined, bad)] })).toEqual([
				['fourStars.0.copies', 'four-star-copies']
			]);
	});

	it('read roles as own entries, whatever the objective ids', () => {
		// `constructor` without a role takes the default, not Object's; `__proto__` keeps its own.
		const roles: Record<string, FourStarRole> = Object.fromEntries([['__proto__', 'none']]);
		const { plan, issues } = normalizePlan(
			input({
				objectives: [char('__proto__', -1, 0), weapon('constructor', 0, 1)],
				fourStars: [track('x', 'character', roles)]
			})
		);
		expect(issues.filter((i) => i.severity === 'error')).toEqual([]);
		expect(plan!.fourStars[0].roles).toEqual(['none', 'off-banner']);
	});

	it('check the 4★ pity on each banner', () => {
		const objectives = [char('c', -1, 0)];
		const fourStars = [track('x', 'character')];
		// Up to hard: a 5★ on the pull a 4★ was due on leaves the count there (Codex review).
		expect(
			issues({
				objectives,
				fourStars,
				character: { fourStar: { pity: 10, guaranteed: true } },
				weapon: { fourStar: { pity: 9, guaranteed: true } },
				chronicled: { fourStar: { pity: 10 } }
			})
		).toEqual([]);
		expect(
			issues({
				objectives,
				fourStars,
				character: { fourStar: { pity: 11, guaranteed: false } },
				weapon: { fourStar: { pity: 10, guaranteed: false } },
				chronicled: { fourStar: { pity: -1 } }
			})
		).toEqual([
			['start.character.fourStar.pity', 'pity-range'],
			['start.weapon.fourStar.pity', 'pity-range'],
			['start.chronicled.fourStar.pity', 'pity-range']
		]);
	});

	it("check a Chronicled Wish's 4★ counts only for a tracked 4★ in its list", () => {
		const r = chron('r', 'character', -1, 0, { pool: { characters4: NaN, weapons4: NaN } });
		expect(issues({ objectives: [r], fourStars: [track('x', 'weapon')] })).toEqual([]);
		expect(
			issues({ objectives: [r], fourStars: [track('x', 'weapon', { r: 'in-list' })] })
		).toEqual([['objectives.0.pool.weapons4', 'pool-range']]);
		expect(
			issues({ objectives: [r], fourStars: [track('x', 'character', { r: 'in-list' })] })
		).toEqual([['objectives.0.pool.characters4', 'pool-range']]);
	});
});
