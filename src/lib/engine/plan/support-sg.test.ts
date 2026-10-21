// Starglitter support against a pull-by-pull search (PLAN.md §6.4): "possible from" is exact, and
// "guaranteed from" is never early. The cases cover the 4★/5★ collision across objective boundaries,
// 4★ pity and guarantee carried across objectives and banners, and the pigeonhole limits, which bite
// early at high t (few unmaxed characters left to be new).
import { describe, expect, it } from 'vitest';
import type { Counter } from '../model/character';
import { DEFAULT_COUNTER2_WIN } from '../model/params';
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
}

const C0: OracleObjective = { kind: 'character', current: -1, target: 0 };
const C1: OracleObjective = { kind: 'character', current: -1, target: 1 };
/** C5 → C6 of a second character, on its own banner. */
const C6: OracleObjective = { kind: 'character', current: 5, target: 6 };
const R1: OracleObjective = { kind: 'weapon', fatePoint: false };
const R1fp: OracleObjective = { kind: 'weapon', fatePoint: true };

const CASES: Case[] = [
	...[1, 0.9, 0.75].map((t) => ({ objectives: [C0], t })),
	...[0, 0.5].map((t) => ({ objectives: [C0], t, charPity: 70, guaranteed: true })),
	{ objectives: [C1], t: 0.9, counter: 2 },
	...[1, 0.9, 0.75, 0].map((t) => ({ objectives: [R1], t })),
	...[1, 0.9].map((t) => ({ objectives: [C0, C6], t })),
	{ objectives: [C0, R1], t: 1 },
	{ objectives: [R1, C0], t: 1 },
	{ objectives: [R1fp, C0], t: 0.75, weaponPity: 60, charPity: 75, guaranteed: true }
];

const fates = (R: number) => Math.max(0, Math.ceil(R / 5));

function engineInput(c: Case): PlanInput {
	const objectives: Objective[] = c.objectives.map((o, i) =>
		o.kind === 'character'
			? {
					kind: 'character',
					id: `c${i}`,
					name: `c${i}`,
					current: o.current as never,
					target: o.target
				}
			: {
					kind: 'weapon',
					id: `w${i}`,
					primary: { name: `w${i}`, current: 0, target: 1 },
					...(o.fatePoint && { banner: { fatePoints: 1, charted: 'primary' } })
				}
	);
	return {
		start: {
			character: {
				pity: c.charPity ?? 0,
				guaranteed: c.guaranteed ?? false,
				counter: c.counter ?? 1
			},
			weapon: { pity: c.weaponPity ?? 0, guaranteed: false }
		},
		objectives,
		starglitter: { maxedShare: c.t }
	};
}

function oracleSpec(c: Case): OracleSpec {
	return {
		start: {
			charPity: c.charPity ?? 0,
			guaranteed: c.guaranteed ?? false,
			counter: c.counter ?? 1,
			weaponPity: c.weaponPity ?? 0,
			weaponGuaranteed: false
		},
		objectives: c.objectives,
		t: c.t,
		counter2Win: DEFAULT_COUNTER2_WIN
	};
}

describe('Starglitter support against a pull-by-pull search', () => {
	it('is exact below and never early above, within 2 fates', { timeout: 30_000 }, () => {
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

	it('reproduces the hand-derived C0 worst case at t = 1', () => {
		// 180 pulls, at least 17 4★s (8 featured at 5, 9 weapons at 2), the loss refunds 25.
		const [c0] = sgSupportOracle(oracleSpec({ objectives: [C0], t: 1 }));
		expect(c0.rMax).toBe(900 - 58 - 25);
	});
});
