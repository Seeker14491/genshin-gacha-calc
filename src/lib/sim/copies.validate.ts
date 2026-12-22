// The engine's 4★ copies against the reference simulator (PLAN.md §6, test 10):
// - Each tracked 4★'s mean copies within N pulls, at a few N and at the plan's end, within 4σ of
//   the simulation's mean. A run makes some 50 such comparisons, so at 3σ one in a few runs had a
//   false alarm (seed 5 gave |z| 3.06, where nine other seeds scatter both ways). A mean whose runs
//   all agree (none got a copy, say, where one in 10⁵ would) has no standard error: its counts'
//   tails judge it, as they judge every count.
// - Its copy counts (§2.11), P(at least k copies) for k = 1 … cap at the same pull counts, against
//   the share of runs: a two-sided tail probability above that of 4σ (6.3·10⁻⁵), as a scenario
//   makes some 80 such comparisons (correlated ones), so a false alarm stays under about 0.5% a
//   scenario. The tail is the normal one while both expected counts reach 30, and else the Poisson
//   tail of the rarer side, exact where a share is a few runs in 10⁵.
// VALIDATE_SCALE multiplies the run counts and VALIDATE_SEED (default 7) seeds every scenario; a
// miss just past a bound is worth a rerun with another seed before it is believed.
import { describe, expect, test } from 'vitest';
import { computeFourStars } from '../engine/plan/fourstar';
import { normalizePlan } from '../engine/plan/normalize';
import type { FourStarRole, FourStarType, Objective, PlanInput } from '../engine/plan/types';
import { simulate } from './reference';

const SCALE = Number(process.env.VALIDATE_SCALE ?? 1);
const SEED = Number(process.env.VALIDATE_SEED ?? 7);
const SIGMAS = 4;
/** The two-sided tail of 4σ. */
const COUNT_TAIL = 6.33e-5;

/** erfc, with fractional error below 1.2·10⁻⁷ (Numerical Recipes' erfcc). */
function erfc(x: number): number {
	const z = Math.abs(x);
	const t = 1 / (1 + 0.5 * z);
	const poly =
		-1.26551223 +
		t *
			(1.00002368 +
				t *
					(0.37409196 +
						t *
							(0.09678418 +
								t *
									(-0.18628806 +
										t *
											(0.27886807 +
												t *
													(-1.13520398 +
														t * (1.48851587 + t * (-0.82215223 + t * 0.17087277))))))));
	const r = t * Math.exp(-z * z + poly);
	return x >= 0 ? r : 2 - r;
}

/** The two-sided tail probability of `hits` in `runs` runs of an event of chance p. */
function tail(hits: number, runs: number, p: number): number {
	const q = Math.min(p, 1 - p);
	const k = p <= 0.5 ? hits : runs - hits;
	const lambda = runs * q;
	if (lambda >= 30) {
		const z = (hits / runs - p) / Math.sqrt((p * (1 - p)) / runs);
		return erfc(Math.abs(z) / Math.SQRT2);
	}
	if (q === 0) return k === 0 ? 1 : 0;
	// Poisson(λ): P(X ≤ k) or P(X ≥ k), whichever side k is on.
	let term = Math.exp(-lambda);
	let below = 0;
	for (let i = 0; i < k; i++) {
		below += term;
		term *= lambda / (i + 1);
	}
	const side = k >= lambda ? 1 - below : below + term;
	return Math.min(1, 2 * side);
}

const char = (id: string, current: number, target: number): Objective => ({
	kind: 'character',
	id,
	name: id,
	current: current as never,
	target
});
const weapon = (id: string, a: number, b = 0): Objective => ({
	kind: 'weapon',
	id,
	primary: { name: `${id}A`, current: 0, target: a },
	...(b ? { secondary: { name: `${id}B`, current: 0, target: b } } : {})
});
const chron = (
	id: string,
	path: 'character' | 'weapon',
	target: number,
	pool: { characters5: number; characters4: number; weapons4: number }
): Objective => ({
	kind: 'chronicled',
	id,
	path,
	targets: [{ name: id, current: path === 'character' ? -1 : 0, target }],
	pool
});
const track = (
	id: string,
	type: FourStarType,
	roles: Record<string, FourStarRole>,
	copies?: number
) => ({ id, type, roles, ...(copies !== undefined && { copies }) });

interface Scenario {
	name: string;
	input: PlanInput;
	runs: number;
	/** Pull counts to compare at, besides the plan's end. */
	at: number[];
}

const scenarios: Scenario[] = [
	{
		name: 'C2 + R1, 4★ states Unknown',
		input: {
			start: {
				character: { pity: 0, guaranteed: false, counter: 1 },
				weapon: { pity: 0, guaranteed: false }
			},
			objectives: [char('c', -1, 2), weapon('w', 1)],
			fourStars: [
				track('featured char', 'character', { c: 'featured', w: 'off-banner' }),
				track('featured weapon', 'weapon', { c: 'off-banner', w: 'featured' }),
				track('off-banner char', 'character', { c: 'off-banner', w: 'none' })
			]
		},
		runs: 200_000,
		at: [60, 200, 350]
	},
	{
		name: 'Chronicled card, then a character card, known 4★ states',
		input: {
			start: {
				character: {
					pity: 20,
					guaranteed: true,
					counter: 1,
					fourStar: { pity: 7, guaranteed: true }
				},
				weapon: { pity: 0, guaranteed: false },
				chronicled: { pity: 30, fourStar: { pity: 4 } }
			},
			objectives: [
				chron('r', 'character', 0, { characters5: 5, characters4: 6, weapons4: 18 }),
				char('c', -1, 1)
			],
			fourStars: [
				track('list char', 'character', { r: 'in-list', c: 'featured' }),
				track('list weapon', 'weapon', { r: 'in-list', c: 'off-banner' }),
				track('event char', 'character', { r: 'none', c: 'off-banner' })
			]
		},
		runs: 200_000,
		at: [10, 80, 160]
	},
	{
		name: 'Two-weapon card and C0, custom pools',
		input: {
			start: {
				character: { pity: 0, guaranteed: false, counter: 'unknown' },
				weapon: { pity: 40, guaranteed: false, fourStar: { pity: 2, guaranteed: false } }
			},
			pools: { characters4: 45, weapons4: 12 },
			objectives: [weapon('w', 1, 1), char('c', -1, 0)],
			fourStars: [
				track('weapon A', 'weapon', { w: 'featured', c: 'off-banner' }),
				track('weapon B', 'weapon', { w: 'featured', c: 'none' }),
				track('char', 'character', { w: 'off-banner', c: 'featured' })
			]
		},
		runs: 200_000,
		at: [40, 150, 300]
	},
	{
		// Shares that change between a banner's objectives: the counts' chain rows (copycount.ts).
		name: 'C1, R1, then C0: featured on the first character only',
		input: {
			start: {
				character: { pity: 50, guaranteed: false, counter: 'unknown' },
				weapon: { pity: 0, guaranteed: false }
			},
			objectives: [char('c', -1, 1), weapon('w', 1), char('d', -1, 0)],
			fourStars: [
				track('char', 'character', { c: 'featured', w: 'off-banner', d: 'off-banner' }),
				track('late char', 'character', { c: 'none', w: 'none', d: 'featured' }),
				track('weapon', 'weapon', { c: 'off-banner', w: 'featured', d: 'off-banner' })
			]
		},
		runs: 200_000,
		at: [50, 200, 400]
	},
	{
		// A weapon counted past R5, alone and across banners.
		name: 'C0, then a two-weapon card to R5/R5: up to 25 copies',
		input: {
			start: {
				character: { pity: 0, guaranteed: false, counter: 1 },
				weapon: { pity: 0, guaranteed: false }
			},
			objectives: [char('c', -1, 0), weapon('w', 5, 5)],
			fourStars: [
				track('limited weapon', 'weapon', { c: 'none', w: 'featured' }, 25),
				track('standard weapon', 'weapon', { c: 'off-banner', w: 'featured' }, 15)
			]
		},
		runs: 200_000,
		at: [300, 700, 1000]
	},
	{
		// Enough 5★s that the highest counts come up: the item featured on two R5/R5 cards.
		name: 'Two two-weapon cards to R5/R5: up to 50 copies',
		input: {
			start: {
				character: { pity: 0, guaranteed: false, counter: 1 },
				weapon: { pity: 0, guaranteed: false }
			},
			objectives: [weapon('w', 5, 5), weapon('v', 5, 5)],
			fourStars: [track('weapon', 'weapon', { w: 'featured', v: 'featured' }, 50)]
		},
		runs: 200_000,
		at: [700, 1400]
	}
];

describe('4★ copies: engine vs reference simulator', () => {
	for (const s of scenarios)
		test(s.name, () => {
			const { plan, issues } = normalizePlan(s.input);
			expect(issues.filter((i) => i.severity === 'error')).toEqual([]);
			const exact = computeFourStars(s.input)!;
			const runs = Math.round(s.runs * SCALE);
			const t0 = performance.now();
			const sim = simulate(plan!, 0, runs, SEED, { fourStarAt: s.at });
			const seconds = ((performance.now() - t0) / 1000).toFixed(1);
			const lines: string[] = [];
			let worst = 0;
			exact.forEach((r, j) => {
				[...s.at, Infinity].forEach((N, c) => {
					const want = N < r.expected.length ? r.expected[N] : r.total;
					const mean = sim.fourStars[j].sum[c] / runs;
					const variance = sim.fourStars[j].sumSq[c] / runs - mean * mean;
					const se = Math.sqrt(variance / runs);
					const where = `${r.id.padEnd(16)} ${(N === Infinity ? 'end' : `N=${N}`).padEnd(6)} `;
					if (se === 0) {
						lines.push(
							`${where}exact ${want.toPrecision(5)}  sim ${mean} in every run: see the counts`
						);
						return;
					}
					const z = (mean - want) / se;
					worst = Math.max(worst, Math.abs(z));
					lines.push(
						`${where}exact ${want.toFixed(5)}  sim ${mean.toFixed(5)} ± ${se.toFixed(5)}  z ${z.toFixed(2)}`
					);
				});
			});
			// P(at least k copies): per 4★ and pull count, the k with the smallest tail.
			let worstCount = 1;
			exact.forEach((r, j) => {
				const C = r.cap + 1;
				const last = r.expected.length - 1;
				const t = sim.fourStars[j];
				expect(t.cap).toBe(r.cap);
				[...s.at, Infinity].forEach((N, c) => {
					const row = Math.min(N, last);
					let top = { tail: 2, k: 1, want: 0, hits: 0 };
					for (let k = 1; k <= r.cap; k++) {
						let want = 0;
						let hits = 0;
						for (let x = k; x < C; x++) {
							want += r.dist![row * C + x];
							hits += t.count[c * C + x];
						}
						const p = tail(hits, runs, want);
						if (p < top.tail) top = { tail: p, k, want, hits };
					}
					worstCount = Math.min(worstCount, top.tail);
					lines.push(
						`${r.id.padEnd(16)} ${(N === Infinity ? 'end' : `N=${N}`).padEnd(6)} ` +
							`P(≥${top.k}) exact ${top.want.toPrecision(5)}  sim ${(top.hits / runs).toPrecision(5)} ` +
							`(${top.hits} runs)  tail ${top.tail.toPrecision(2)}`
					);
				});
			});
			console.log(
				`${s.name}: ${runs} runs in ${seconds} s, largest |z| ${worst.toFixed(2)} (means), ` +
					`smallest tail ${worstCount.toPrecision(2)} (counts)\n${lines.join('\n')}`
			);
			expect(worst).toBeLessThan(SIGMAS);
			expect(worstCount).toBeGreaterThan(COUNT_TAIL);
		});
});
