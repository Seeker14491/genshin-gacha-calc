// The engine against the reference simulator. Starglitter off: within 5σ everywhere. Starglitter
// on: the approximation error stays under 0.2 pp beyond 2σ of simulation noise, and the simulated
// requirements stay inside the exact support. VALIDATE_SCALE multiplies the run counts; every
// scenario simulates from seed VALIDATE_SEED (default 7), so a pattern shared by scenarios that pull
// alike can be shared noise: rerun with another seed to tell.
import { describe, expect, test } from 'vitest';
import { probAt } from '../engine/dist/prob';
import { runPlan } from '../engine/plan/compute';
import type { CharacterObjective, Objective, PlanInput } from '../engine/plan/types';
import { cdfOf, fateCdfOf, simulate, type SimOptions } from './reference';

const SCALE = Number(process.env.VALIDATE_SCALE ?? 1);
const SEED = Number(process.env.VALIDATE_SEED ?? 7);
const BUDGET_PP = 0.2;

/** A character objective, on the previous one's phase when `samePhase` (PLAN.md §1.7). */
const char = (
	id: string,
	current: number,
	target: number,
	samePhase = false
): CharacterObjective => ({
	kind: 'character',
	id,
	name: id,
	current: current as never,
	target,
	...(samePhase && { samePhase })
});
const weapon = (id: string, a: number, b = 0, fatePoints: 0 | 1 = 0): Objective => ({
	kind: 'weapon',
	id,
	primary: { name: `${id}A`, current: 0, target: a },
	...(b ? { secondary: { name: `${id}B`, current: 0, target: b } } : {}),
	...(fatePoints ? { banner: { fatePoints, charted: 'primary' as const } } : {})
});

/** A Chronicled card: a character (C-levels) or weapon (R-levels) path on a wish of the given pools. */
const chron = (
	id: string,
	path: 'character' | 'weapon',
	current: number,
	target: number,
	o: ChronOptions = {}
): Objective => chronMany(id, path, [[current, target]], o);

interface ChronOptions {
	fp?: 0 | 1;
	toward?: number;
	characters5?: number;
	weapons5?: number;
	characters4?: number;
}

/** A Chronicled card with several targets, each [current, target], named `${id}0`, `${id}1`, …. */
const chronMany = (
	id: string,
	path: 'character' | 'weapon',
	targets: [number, number][],
	o: ChronOptions = {}
): Objective => ({
	kind: 'chronicled',
	id,
	path,
	targets: targets.map(([current, target], j) => ({ name: `${id}${j}`, current, target })),
	...(o.fp ? { banner: { fatePoints: o.fp, toward: o.toward ?? 0 } } : {}),
	pool: {
		characters5: o.characters5 ?? 5,
		weapons5: o.weapons5 ?? 5,
		characters4: o.characters4 ?? 4
	}
});

interface Scenario {
	name: string;
	input: PlanInput;
	runs: number;
	sim?: SimOptions;
}

const start = (
	o: {
		pity?: number;
		g?: boolean;
		c?: 0 | 1 | 2 | 3 | 'unknown';
		wp?: number;
		wg?: boolean;
		rp?: number;
	} = {}
) => ({
	character: { pity: o.pity ?? 0, guaranteed: o.g ?? false, counter: o.c ?? 1 },
	weapon: { pity: o.wp ?? 0, guaranteed: o.wg ?? false },
	chronicled: { pity: o.rp ?? 0 }
});

const sgPlan = (
	objectives: Objective[],
	maxedShare: number,
	more: Partial<PlanInput> = {}
): PlanInput => ({
	start: start(),
	objectives,
	starglitter: { maxedShare },
	...more
});

function compare(s: Scenario) {
	const { result, plan } = runPlan(s.input);
	expect(result.ok).toBe(true);
	const sg = plan!.starglitter;
	const runs = Math.round(s.runs * SCALE);
	const t0 = performance.now();
	const sim = simulate(plan!, sg?.t ?? 0, runs, SEED, s.sim);
	const secs = (performance.now() - t0) / 1000;
	let worst = { d: 0, label: '', N: 0, model: 0, sim: 0, sigma: 0, z: 0 };
	let worstZ = worst;
	/** Largest error beyond 2σ of simulation noise. */
	let excess = 0;
	let outside = 0;
	result.milestones.forEach((m, i) => {
		const len = m.guaranteedFrom + 2;
		const cdf = sg
			? fateCdfOf(sim.requirement[i], runs, len, sg.leftover)
			: cdfOf(sim.pulls[i], runs, len);
		for (let N = 0; N < len; N++) {
			const model = probAt(m, N).p;
			const d = Math.abs(cdf[N] - model);
			const sigma = Math.sqrt(Math.max(model * (1 - model), 1 / runs) / runs);
			const row = { d, label: m.label, N, model, sim: cdf[N], sigma, z: d / sigma };
			if (d > worst.d) worst = row;
			if (row.z > worstZ.z) worstZ = row;
			excess = Math.max(excess, d - 2 * sigma);
		}
		// Simulated runs outside the exact support: below possibleFrom or beyond guaranteedFrom.
		if (m.possibleFrom > 0) outside += cdf[m.possibleFrom - 1] * runs;
		outside += (1 - cdf[m.guaranteedFrom]) * runs;
	});
	const pp = (x: number) => (x * 100).toFixed(3);
	console.log(
		`${s.name} (${runs.toLocaleString('en-US')} runs, ${secs.toFixed(1)} s, ${result.unit}):` +
			` max |Δ| ${pp(worst.d)} pp at ${worst.label} N=${worst.N} (model ${pp(worst.model)}%, sim ${pp(worst.sim)}%, σ ${pp(worst.sigma)} pp);` +
			` max z ${worstZ.z.toFixed(2)} at ${worstZ.label} N=${worstZ.N}; outside support ${outside}`
	);
	return { worst, worstZ, outside, excess };
}

describe('Starglitter off: engine within 5σ of the simulator', () => {
	const scenarios: Scenario[] = [
		{
			name: 'C0 from pity 0',
			input: { start: start(), objectives: [char('c', -1, 0)] },
			runs: 2e6
		},
		{
			name: 'C2, Unknown counter, pity 40',
			input: { start: start({ pity: 40, c: 'unknown' }), objectives: [char('c', -1, 2)] },
			runs: 1e6
		},
		{
			name: 'R1 + R1, Fate Point toward A',
			input: { start: start(), objectives: [weapon('w', 1, 1, 1)] },
			runs: 1e6
		},
		{
			name: 'C1, R1, C0',
			input: {
				start: start({ pity: 20, wp: 30 }),
				objectives: [char('c', -1, 1), weapon('w', 1), char('d', -1, 0)]
			},
			runs: 1e6
		},
		// Chronicled cards with several targets, min-E designating: two items on a wish of 2 (no 5★
		// helps no target), of 5 and of 20, three and four items, and a Fate Point toward the second.
		{
			name: 'Chronicled C0 + C0 on a wish of 2',
			input: {
				start: start(),
				objectives: [
					chronMany(
						'r',
						'character',
						[
							[-1, 0],
							[-1, 0]
						],
						{ characters5: 2 }
					)
				]
			},
			runs: 1e6
		},
		{
			name: 'Chronicled C2 + C0, Fate Point toward the second, pity 60',
			input: {
				start: start({ rp: 60 }),
				objectives: [
					chronMany(
						'r',
						'character',
						[
							[-1, 2],
							[-1, 0]
						],
						{ fp: 1, toward: 1 }
					)
				]
			},
			runs: 1e6
		},
		{
			name: 'Chronicled R1 + R3 + R1 on a wish of 6 weapons',
			input: {
				start: start(),
				objectives: [
					chronMany(
						'r',
						'weapon',
						[
							[0, 1],
							[0, 3],
							[0, 1]
						],
						{ weapons5: 6 }
					)
				]
			},
			runs: 1e6
		},
		{
			name: 'Chronicled C1 + C0 + C2 + C0 on a wish of 20, then C1',
			input: {
				start: start({ pity: 30 }),
				objectives: [
					chronMany(
						'r',
						'character',
						[
							[-1, 1],
							[-1, 0],
							[-1, 2],
							[-1, 0]
						],
						{
							characters5: 20
						}
					),
					char('c', -1, 1)
				]
			},
			runs: 5e5
		}
	];
	for (const s of scenarios) {
		test(s.name, () => {
			const r = compare(s);
			expect(r.worstZ.z).toBeLessThan(5);
			expect(r.outside).toBe(0);
		});
	}
});

describe(`Starglitter on: error under ${BUDGET_PP} pp beyond noise`, () => {
	const scenarios: Scenario[] = [
		{
			name: 'Entered 4★ guarantee at pity 9, featured trio unowned / C2 / C6',
			input: sgPlan([{ ...char('c', -1, 0), featured4: [-1, 2, 6] }], 1, {
				start: {
					...start(),
					character: {
						pity: 73,
						guaranteed: true,
						counter: 1,
						fourStar: { pity: 9, guaranteed: true }
					}
				}
			}),
			runs: 1e6
		},
		{
			name: 'Entered 4★ guarantee pushed by a 5★, linked C0s at t = 1',
			input: sgPlan([char('c', -1, 0), char('d', -1, 0, true)], 1, {
				start: {
					...start(),
					character: {
						pity: 89,
						guaranteed: true,
						counter: 1,
						fourStar: { pity: 9, guaranteed: true }
					}
				}
			}),
			runs: 1e6
		},
		{
			name: 'Entered 4★ pity 0, featured trio at C5, C1 at t = 0',
			input: sgPlan([{ ...char('c', -1, 1), featured4: [5, 5, 5] }], 0, {
				start: {
					...start(),
					character: {
						pity: 0,
						guaranteed: false,
						counter: 1,
						fourStar: { pity: 0, guaranteed: false }
					}
				}
			}),
			runs: 1e6
		},
		{
			name: 'Entered 4★ guarantee on the weapon banner, R1 near soft pity',
			input: sgPlan([weapon('w', 1)], 1, {
				start: {
					...start(),
					weapon: { pity: 62, guaranteed: false, fourStar: { pity: 8, guaranteed: true } }
				}
			}),
			runs: 1e6
		},
		{
			name: 'Entered 4★ pity on Chronicled Wish, C0 near soft pity',
			input: sgPlan([chron('r', 'character', -1, 0)], 0.5, {
				start: { ...start(), chronicled: { pity: 73, fourStar: { pity: 9 } } }
			}),
			runs: 1e6
		},
		{
			name: 'Pinned: pity 73, guaranteed, C0 → C1, t = 0',
			input: {
				start: start({ pity: 73, g: true, c: 1 }),
				objectives: [char('c', 0, 1)],
				starglitter: { maxedShare: 0 }
			},
			runs: 2e6
		},
		...[0, 0.5, 1].map((t) => ({
			name: `C0, t = ${t}`,
			input: sgPlan([char('c', -1, 0)], t),
			runs: 2e6
		})),
		...[0, 1].map((t) => ({
			name: `C2, t = ${t}`,
			input: sgPlan([char('c', -1, 2)], t),
			runs: 1e6
		})),
		{ name: 'C1, t = 0.25', input: sgPlan([char('c', -1, 1)], 0.25), runs: 2e6 },
		{
			name: 'C1 from C0, leftover 3, t = 0.25',
			input: sgPlan([char('c', 0, 1)], 0.25, { starglitter: { maxedShare: 0.25, leftover: 3 } }),
			runs: 1e6
		},
		...[0, 1].map((t) => ({ name: `R1, t = ${t}`, input: sgPlan([weapon('w', 1)], t), runs: 1e6 })),
		{ name: 'R5, t = 0', input: sgPlan([weapon('w', 5)], 0), runs: 1e6 },
		{
			name: 'R1 + R1, t = 0.5',
			input: sgPlan([weapon('w', 1, 1)], 0.5),
			runs: 1e6
		},
		{
			name: 'C1, R1, C0, t = 0.25',
			input: sgPlan([char('c', -1, 1), weapon('w', 1), char('d', -1, 0)], 0.25),
			runs: 1.5e6
		},
		...[0, 0.5, 1].map((t) => ({
			name: `C6, t = ${t}`,
			input: sgPlan([char('c', -1, 6)], t),
			runs: 1e6
		})),
		{ name: 'C6 + R5, t = 0', input: sgPlan([char('c', -1, 6), weapon('w', 5)], 0), runs: 1e6 },
		// Event pools other than the defaults: the fewest 4★ characters allowed, where the off-banner
		// pool's expected ownership is weakest, and the most of both.
		{
			name: 'C6 + R5, 40 4★ characters, t = 0',
			input: sgPlan([char('c', -1, 6), weapon('w', 5)], 0, {
				pools: { characters4: 40 }
			}),
			runs: 1e6
		},
		{
			name: 'C2 + R1, 20 standard 5★s and 99 4★ characters, t = 0.5',
			input: sgPlan([char('c', -1, 2), weapon('w', 1)], 0.5, {
				pools: { standard5: 20, characters4: 99 }
			}),
			runs: 1e6
		},
		// Chronicled Wish: misses from the wish's other 5★ characters, 4★s from its list (5 and 4 by
		// default, Dewlit Tranquility).
		...[0, 1].map((t) => ({
			name: `Chronicled C0, t = ${t}`,
			input: sgPlan([chron('r', 'character', -1, 0)], t),
			runs: 2e6
		})),
		{
			name: 'Chronicled C2 with a Fate Point, pity 80, t = 0.25',
			input: sgPlan([chron('r', 'character', -1, 2, { fp: 1 })], 0.25, {
				start: start({ rp: 80 })
			}),
			runs: 1e6
		},
		...[0, 0.5].map((t) => ({
			name: `Chronicled C6, t = ${t}`,
			input: sgPlan([chron('r', 'character', -1, 6)], t),
			runs: 1e6
		})),
		{
			name: 'Chronicled C6, 8 and 13 characters, t = 0',
			input: sgPlan([chron('r', 'character', -1, 6, { characters5: 8, characters4: 13 })], 0),
			runs: 1e6
		},
		{
			name: 'Lightrace C6, 50 4★ characters, t = 0',
			input: sgPlan([chron('r', 'character', -1, 6, { characters4: 50 })], 0),
			runs: 1e6
		},
		...[0, 1].map((t) => ({
			name: `Chronicled R1, t = ${t}`,
			input: sgPlan([chron('r', 'weapon', 0, 1)], t),
			runs: 1e6
		})),
		{
			name: 'Chronicled R5, t = 0',
			input: sgPlan([chron('r', 'weapon', 0, 5)], 0),
			runs: 1e6
		},
		{
			name: 'Chronicled C0 + R1, t = 0',
			input: sgPlan([chron('r', 'character', -1, 0), chron('s', 'weapon', 0, 1)], 0),
			runs: 1e6
		},
		{
			name: 'C1, Chronicled C0, R1, t = 0.25',
			input: sgPlan([char('c', -1, 1), chron('r', 'character', -1, 0), weapon('w', 1)], 0.25, {
				start: start({ pity: 20, wp: 30, rp: 40 })
			}),
			runs: 1.5e6
		},
		// Chronicled cards with several targets: another target is a copy that pays by its level, a
		// finished target coming again pays by its level too (25 beyond C6), and a miss is one of the
		// wish's other characters.
		...[0, 0.5, 1].map((t) => ({
			name: `Chronicled C0 + C0, t = ${t}`,
			input: sgPlan(
				[
					chronMany('r', 'character', [
						[-1, 0],
						[-1, 0]
					])
				],
				t
			),
			runs: 1e6
		})),
		{
			name: 'Chronicled C0 + C0 on a wish of 2, t = 0',
			input: sgPlan(
				[
					chronMany(
						'r',
						'character',
						[
							[-1, 0],
							[-1, 0]
						],
						{ characters5: 2 }
					)
				],
				0
			),
			runs: 1e6
		},
		{
			name: 'Chronicled C6 from C5 + C1 from C0, Fate Point toward the second, t = 0.5',
			input: sgPlan(
				[
					chronMany(
						'r',
						'character',
						[
							[5, 6],
							[0, 1]
						],
						{ fp: 1, toward: 1 }
					)
				],
				0.5,
				{ start: start({ rp: 70 }) }
			),
			runs: 1e6
		},
		{
			name: 'Chronicled C2 + C0 + C1 on a wish of 3, t = 0',
			input: sgPlan(
				[
					chronMany(
						'r',
						'character',
						[
							[-1, 2],
							[-1, 0],
							[-1, 1]
						],
						{ characters5: 3 }
					)
				],
				0
			),
			runs: 1e6
		},
		{
			name: 'Chronicled C1 + C0 + C0, then C0, t = 1',
			input: sgPlan(
				[
					chronMany('r', 'character', [
						[-1, 1],
						[-1, 0],
						[-1, 0]
					]),
					char('c', -1, 0)
				],
				1
			),
			runs: 1e6
		},
		{
			name: 'Chronicled R1 + R2, t = 0.5',
			input: sgPlan(
				[
					chronMany('r', 'weapon', [
						[0, 1],
						[0, 2]
					])
				],
				0.5
			),
			runs: 1e6
		},
		{
			name: 'Chronicled C6 + C6, t = 0',
			input: sgPlan(
				[
					chronMany('r', 'character', [
						[-1, 6],
						[-1, 6]
					])
				],
				0
			),
			runs: 1e6
		},
		// An objective that ends on a 5★ whose refund the next one's first pulls spend (§2.6).
		{
			name: 'C0 → C1, Unknown counter, then R1 + R1 from weapon pity 67 guaranteed, t = 0.5',
			input: sgPlan([char('c', 0, 1), weapon('w', 1, 1)], 0.5, {
				start: start({ c: 'unknown', wp: 67, wg: true })
			}),
			runs: 1e6
		},
		{
			name: 'R1, then C0 from pity 89 guaranteed, t = 0.5',
			input: sgPlan([weapon('w', 1), char('c', -1, 0)], 0.5, {
				start: start({ pity: 89, g: true })
			}),
			runs: 1e6
		},
		{
			name: 'R1 from weapon pity 79 guaranteed, then C0 → C1 from pity 85 guaranteed, t = 0.5',
			input: sgPlan([weapon('w', 1), char('c', 0, 1)], 0.5, {
				start: start({ pity: 85, g: true, wp: 79, wg: true })
			}),
			runs: 1e6
		},
		{
			name: 'C0 → C2 from pity 75 guaranteed, Chronicled C0 from pity 85, R1, t = 0.5',
			input: sgPlan([char('c', 0, 2), chron('r', 'character', -1, 0), weapon('w', 1)], 0.5, {
				start: start({ pity: 75, g: true, rp: 85 })
			}),
			runs: 1e6
		},
		// Character objectives on one phase, pulled one after another (PLAN.md §1.7): composed as one,
		// on one unbroken 4★ stream.
		...[0, 0.5].map((t) => ({
			name: `C0, then C0 on its phase, t = ${t}`,
			input: sgPlan([char('c', -1, 0), char('d', -1, 0, true)], t),
			runs: 1e6
		})),
		{
			name: 'C6, then C6 on its phase, counter 0, t = 0',
			input: sgPlan([char('c', -1, 6), char('d', -1, 6, true)], 0, { start: start({ c: 0 }) }),
			runs: 5e5
		}
	];
	for (const s of scenarios) {
		test(s.name, () => {
			const r = compare(s);
			expect(r.excess * 100).toBeLessThan(BUDGET_PP);
			expect(r.outside).toBe(0);
		});
	}
});

// Objectives that share characters, which the curves leave out (PLAN.md §1.7, "Overlapping
// objectives"): examples measured with the overlap in the simulation. The gap is reported, not held
// to the budget; Impossible and Guaranteed allow for overlaps, so no run may fall outside them.
describe('Known limit: overlapping objectives', () => {
	const scenarios: Scenario[] = [
		...[1, 0.75, 0.5].map((t) => ({
			name: `Two Chronicled C0 cards on one wish (5 and 4), t = ${t}`,
			input: sgPlan([chron('r', 'character', -1, 0), chron('s', 'character', -1, 0)], t),
			runs: 5e5,
			sim: { sharedWish: true }
		})),
		{
			name: 'Two Chronicled C0 cards on one wish (2 and 4), t = 1',
			input: sgPlan(
				[
					chron('r', 'character', -1, 0, { characters5: 2 }),
					chron('s', 'character', -1, 0, { characters5: 2 })
				],
				1
			),
			runs: 5e5,
			sim: { sharedWish: true }
		},
		{
			name: 'Chronicled C0 + C0, then C0 for a third character, on one wish (5 and 4), t = 0.5',
			input: sgPlan(
				[
					chronMany('r', 'character', [
						[-1, 0],
						[-1, 0]
					]),
					chron('s', 'character', -1, 0)
				],
				0.5
			),
			runs: 5e5,
			sim: { sharedWish: true }
		},
		{
			name: 'Two Chronicled C6 cards on one wish (5 and 4), t = 0',
			input: sgPlan([chron('r', 'character', -1, 6), chron('s', 'character', -1, 6)], 0),
			runs: 2e5,
			sim: { sharedWish: true }
		},
		// Character objectives on one phase with another objective between them: the trio carries over
		// as a marginal distribution, independent of the deficit, though both grow with the first one's
		// pulls.
		{
			name: 'C1, R1, then C0 on the C1 phase, t = 0.25',
			input: sgPlan([char('c', -1, 1), weapon('w', 1), char('d', -1, 0, true)], 0.25),
			runs: 1e6
		},
		{
			name: 'C2, Chronicled C0, then C0 on the C2 phase, t = 0',
			input: sgPlan([char('c', -1, 2), chron('r', 'character', -1, 0), char('d', -1, 0, true)], 0),
			runs: 1e6
		},
		{
			name: 'R5 then C6 on one phase (the weapon banner gave the trio first), t = 0',
			input: sgPlan([weapon('w', 5), { ...char('c', -1, 6), trioFromWeapon: 'w' }], 0),
			runs: 5e5,
			sim: { trioFromStart: true }
		},
		...[true, false].map((linked): Scenario => ({
			name: `R1 before an unowned trio on ${linked ? 'the same phase' : 'a later phase'}, weapon 4★ due with 3 Starglitter left, t = 1`,
			input: sgPlan(
				[
					weapon('w', 1, 0, 1),
					{ ...char('c', -1, 0), featured4: [-1, -1, -1], ...(linked && { trioFromWeapon: 'w' }) }
				],
				1,
				{
					start: {
						...start(),
						weapon: { pity: 75, guaranteed: false, fourStar: { pity: 8, guaranteed: false } }
					},
					starglitter: { maxedShare: 1, leftover: 3 }
				}
			),
			runs: 1e5,
			sim: { trioFromStart: !linked }
		})),
		{
			name: 'C0, then a Chronicled C0 that is a standard 5★, t = 1',
			input: sgPlan([char('c', -1, 0), chron('r', 'character', -1, 0)], 1),
			runs: 5e5,
			sim: { standardTargets: true }
		}
	];
	for (const s of scenarios) {
		test(s.name, () => {
			expect(compare(s).outside).toBe(0);
		});
	}
});
