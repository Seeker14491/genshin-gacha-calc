// Starglitter support against a pull-by-pull search (PLAN.md §6.4): "possible from" is exact, and
// "guaranteed from" is never early. The cases cover the 4★/5★ collision across objective boundaries,
// 4★ pity and guarantee carried across objectives and banners, and the pigeonhole limits, which bite
// early at high t (few unmaxed characters left to be new). The search keeps a Chronicled Wish's 5★
// characters apart from the standard 5★s, while the engine's best case lets a lost 50/50 and a
// Chronicled miss land on one character (a wish may hold standard 5★s). The two agree whenever each
// group keeps a maxed character, which pays most, as in the mixed cases here; a search of low t with
// both is too large.
import { describe, expect, it } from 'vitest';
import type { Counter } from '../model/character';
import { DEFAULT_COUNTER2_WIN, eventPools } from '../model/params';
import { sgSupportOracle, type OracleObjective, type OracleSpec } from '../testing/sgsupport';
import { computePlan } from './compute';
import type { Objective, PlanInput } from './types';

interface Case {
	objectives: OracleObjective[];
	t: number;
	charPity?: number;
	guaranteed?: boolean;
	counter?: Counter;
	weaponPity?: number;
	chronicledPity?: number;
	/** The Event pools, when not the defaults. */
	pool?: { standard5: number; characters4: number };
}

const C0: OracleObjective = { kind: 'character', current: -1, target: 0 };
const C1: OracleObjective = { kind: 'character', current: -1, target: 1 };
/** C5 → C6 of a second character, on its own banner. */
const C6: OracleObjective = { kind: 'character', current: 5, target: 6 };
const R1: OracleObjective = { kind: 'weapon', fatePoint: false };
const R1fp: OracleObjective = { kind: 'weapon', fatePoint: true };
const pools = { characters5: 5, characters4: 4 };
const chronC0: OracleObjective = {
	kind: 'chronicled',
	path: 'character',
	targets: [{ current: -1, target: 0 }],
	fatePoint: false,
	...pools
};
const chronC1fp: OracleObjective = {
	...chronC0,
	targets: [{ current: -1, target: 1 }],
	fatePoint: true
};
const chronR1: OracleObjective = {
	kind: 'chronicled',
	path: 'weapon',
	targets: [{ current: 0, target: 1 }],
	fatePoint: false,
	...pools
};
/** A card of two C0s, the second's copy also counting toward the first's wish. */
const chronC0C0: OracleObjective = {
	...chronC0,
	targets: [
		{ current: -1, target: 0 },
		{ current: -1, target: 0 }
	]
};

const CASES: Case[] = [
	...[1, 0.9, 0.75].map((t) => ({ objectives: [C0], t })),
	...[0, 0.5].map((t) => ({ objectives: [C0], t, charPity: 70, guaranteed: true })),
	{ objectives: [C1], t: 0.9, counter: 2 },
	...[1, 0.9, 0.75, 0].map((t) => ({ objectives: [R1], t })),
	...[1, 0.9].map((t) => ({ objectives: [C0, C6], t })),
	{ objectives: [C0, R1], t: 1 },
	{ objectives: [R1, C0], t: 1 },
	{ objectives: [R1fp, C0], t: 0.75, weaponPity: 60, charPity: 75, guaranteed: true },
	...[1, 0.9, 0.75, 0].map((t) => ({ objectives: [chronC0], t })),
	...[1, 0].map((t) => ({ objectives: [chronR1], t })),
	{ objectives: [chronC1fp], t: 0.5, chronicledPity: 70 },
	{ objectives: [{ ...chronC0, characters5: 3, characters4: 1 }], t: 0.5 },
	{ objectives: [chronR1, C0], t: 1, charPity: 70 },
	{ objectives: [C0, chronC0], t: 0.9 },
	{ objectives: [chronC0, C0], t: 0.9 },
	// Cards with several targets: another target is a copy that pays by its level, misses come from
	// the wish's other characters.
	...[1, 0.75, 0].map((t) => ({ objectives: [chronC0C0], t })),
	{ objectives: [{ ...chronC0C0, characters5: 2 }], t: 0.5 },
	{
		objectives: [
			{
				...chronC0,
				targets: [
					{ current: -1, target: 0 },
					{ current: 5, target: 6 }
				],
				fatePoint: true,
				toward: 1
			}
		],
		t: 0.9,
		chronicledPity: 70
	},
	{
		objectives: [
			{
				...chronR1,
				targets: [
					{ current: 0, target: 1 },
					{ current: 0, target: 1 }
				]
			}
		],
		t: 0.5
	},
	{
		objectives: [
			{
				...chronC0,
				targets: [
					{ current: -1, target: 0 },
					{ current: -1, target: 0 },
					{ current: -1, target: 0 }
				],
				characters5: 3
			}
		],
		t: 1
	},
	{ objectives: [C0, chronC0C0], t: 0.9 },
	// Event pools other than the defaults: the fewest 4★ characters allowed, the most, one standard 5★.
	{ objectives: [R1], t: 0, pool: { standard5: 8, characters4: 40 } },
	{
		objectives: [C0],
		t: 0.5,
		charPity: 70,
		guaranteed: true,
		pool: { standard5: 20, characters4: 99 }
	},
	{ objectives: [C0], t: 0, charPity: 70, pool: { standard5: 1, characters4: 40 } },
	{ objectives: [C0, C6], t: 0.9, pool: { standard5: 12, characters4: 60 } },
	// Character objectives on one phase (PLAN.md §1.7): the trio and its copies carry over, so the
	// second adds no new featured characters. t = 0.83 leaves one trio member unmaxed; one standard
	// 5★ and the fewest 4★ characters keep the search small.
	{
		objectives: [C0, { ...C0, samePhase: true }],
		t: 0.83,
		charPity: 70,
		guaranteed: true,
		pool: { standard5: 1, characters4: 40 }
	}
];

const fates = (R: number) => Math.max(0, Math.ceil(R / 5));

function engineInput(c: Case): PlanInput {
	const objectives: Objective[] = c.objectives.map((o, i): Objective => {
		if (o.kind === 'character')
			return {
				kind: 'character',
				id: `c${i}`,
				name: `c${i}`,
				current: o.current as never,
				target: o.target,
				...(o.samePhase && { samePhase: true })
			};
		if (o.kind === 'weapon')
			return {
				kind: 'weapon',
				id: `w${i}`,
				primary: { name: `w${i}`, current: 0, target: 1 },
				...(o.fatePoint && { banner: { fatePoints: 1, charted: 'primary' } })
			};
		return {
			kind: 'chronicled',
			id: `r${i}`,
			path: o.path,
			targets: o.targets.map((x, j) => ({ name: `r${i}${j}`, ...x })),
			...(o.fatePoint && { banner: { fatePoints: 1, toward: o.toward ?? 0 } }),
			pool: {
				characters5: o.characters5,
				weapons5: o.weapons5 ?? 5,
				characters4: o.characters4
			}
		};
	});
	return {
		start: {
			character: {
				pity: c.charPity ?? 0,
				guaranteed: c.guaranteed ?? false,
				counter: c.counter ?? 1
			},
			weapon: { pity: c.weaponPity ?? 0, guaranteed: false },
			chronicled: { pity: c.chronicledPity ?? 0 }
		},
		objectives,
		starglitter: { maxedShare: c.t },
		...(c.pool && { pools: c.pool })
	};
}

function oracleSpec(c: Case): OracleSpec {
	return {
		start: {
			charPity: c.charPity ?? 0,
			guaranteed: c.guaranteed ?? false,
			counter: c.counter ?? 1,
			weaponPity: c.weaponPity ?? 0,
			weaponGuaranteed: false,
			chronicledPity: c.chronicledPity ?? 0
		},
		objectives: c.objectives,
		t: c.t,
		counter2Win: DEFAULT_COUNTER2_WIN,
		pools: eventPools(c.pool)
	};
}

describe('Starglitter support against a pull-by-pull search', () => {
	it('is exact below and never early above, within 2 fates', { timeout: 180_000 }, () => {
		for (const c of CASES) {
			const label = JSON.stringify(c);
			const engine = computePlan(engineInput(c)).milestones;
			const oracle = sgSupportOracle(oracleSpec(c));
			expect(engine.length, label).toBe(oracle.length);
			oracle.forEach((o, m) => {
				expect(engine[m].possibleFrom, label).toBe(fates(o.rMin));
				expect(engine[m].guaranteedFrom, label).toBeGreaterThanOrEqual(fates(o.rMax));
				expect(engine[m].guaranteedFrom, label).toBeLessThanOrEqual(fates(o.rMax) + 2);
			});
		}
	});

	it("lets a miss be another objective's target, which it may duplicate", () => {
		// Three cards on one wish at t = 0, from pity 89: the first 5★ gets A, a miss on B's card
		// gives A's second copy (10 Starglitter, two fates), then B (Fate Point) and C. The fresh
		// pools alone would price that miss at 0 and put C at 3 fates.
		const card = (id: string): Objective => ({
			kind: 'chronicled',
			id,
			path: 'character',
			targets: [{ name: id, current: -1, target: 0 }],
			pool: { characters5: 5, characters4: 4 }
		});
		const input: PlanInput = {
			start: {
				character: { pity: 0, guaranteed: false, counter: 1 },
				weapon: { pity: 0, guaranteed: false },
				chronicled: { pity: 89 }
			},
			objectives: [card('a'), card('b'), card('c')],
			starglitter: { maxedShare: 0 }
		};
		expect(computePlan(input).milestones.map((m) => m.possibleFrom)).toEqual([1, 2, 2]);
		// A lost 50/50 may give an earlier Event target too (Keqing was featured and is standard):
		// Keqing, then a loss on Hu Tao's banner gives her second copy, so Venti is possible from 2.
		const event = (id: string): Objective => ({
			kind: 'character',
			id,
			name: id,
			current: -1,
			target: 0
		});
		const events: PlanInput = {
			...input,
			start: { ...input.start, character: { pity: 89, guaranteed: false, counter: 0 } },
			objectives: [event('keqing'), event('hutao'), event('venti')]
		};
		expect(computePlan(events).milestones.map((m) => m.possibleFrom)).toEqual([1, 2, 2]);
	});

	it('lets a loss or miss give an unowned target in the worst case', () => {
		// Navia then Clorinde, both on Dewlit Tranquility (5 characters, 4 at 4★), t = 1: Navia's
		// card may miss to Clorinde at pull 90 (0 Starglitter) and get Navia at 180, with only 17
		// 4★ weapons (34) before: 900 − 34 = 866 Starglitter, 174 fates. A fresh pool of maxed
		// characters would pay 25 for the miss.
		const card = (id: string): Objective => ({
			kind: 'chronicled',
			id,
			path: 'character',
			targets: [{ name: id, current: -1, target: 0 }],
			pool: { characters5: 5, characters4: 4 }
		});
		const input: PlanInput = {
			start: {
				character: { pity: 0, guaranteed: false, counter: 1 },
				weapon: { pity: 0, guaranteed: false },
				chronicled: { pity: 0 }
			},
			objectives: [card('navia'), card('clorinde')],
			starglitter: { maxedShare: 1 }
		};
		expect(computePlan(input).milestones[0].guaranteedFrom).toBe(174);
	});

	it('reproduces the hand-derived C0 worst case at t = 1', () => {
		// 180 pulls, at least 17 4★s (8 featured at 5, 9 weapons at 2), the loss refunds 25.
		const [c0] = sgSupportOracle(oracleSpec({ objectives: [C0], t: 1 }));
		expect(c0.rMax).toBe(900 - 58 - 25);
	});
});
