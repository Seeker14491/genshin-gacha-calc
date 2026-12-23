// Plans with 4★ targets against the reference simulator (PLAN.md §6.11): every milestone's
// P(reached within N pulls) within 5σ of the share of runs, at each N where both sides expect 30 runs
// or more, and each tracked 4★'s mean copies at the plan's end within 4σ. VALIDATE_SCALE multiplies
// the run counts, VALIDATE_SEED (default 7) seeds every scenario.
import { describe, expect, test } from 'vitest';
import { probAt } from '../engine/dist/prob';
import { runPlan } from '../engine/plan/compute';
import { computeFourStars } from '../engine/plan/fourstar';
import type { PlanInput } from '../engine/plan/types';
import { character, chronicled, OFF, targetInput, wanted, weapon } from '../engine/testing/targets';
import { cdfOf, simulate } from './reference';

const SCALE = Number(process.env.VALIDATE_SCALE ?? 1);
const SEED = Number(process.env.VALIDATE_SEED ?? 7);

const scenarios: [string, PlanInput, number][] = [
	[
		'C0 and a 4★ C6, then C0 on another phase',
		targetInput(
			[character('a', 0), character('b', 0)],
			[wanted('x', 'character', 'a', 7, { b: 'none' })],
			{ cp: 30, c: 'unknown' }
		),
		300_000
	],
	[
		'a character, then a weapon 4★ to R5 that the character wish drops too',
		targetInput(
			[character('a', 1), weapon('b', 1, 1), character('c', 0)],
			[wanted('x', 'weapon', 'b', 5, { a: 'off-banner', c: 'off-banner' })]
		),
		200_000
	],
	[
		'targets on all three wishes, giving each other copies',
		targetInput(
			[
				character('a', 0),
				weapon('b', 1),
				chronicled('c', 'character', [1, 1]),
				character('d', 0),
				weapon('e', 1)
			],
			[
				wanted('x', 'character', 'a', 2, { b: 'off-banner', c: 'none', d: 'none' }),
				wanted('y', 'weapon', 'b', 2, { a: 'off-banner', c: 'none', e: 'none' }),
				wanted('z', 'character', 'c', 2, { a: 'off-banner', c: 'in-list', b: 'off-banner' })
			],
			{ cp: 50, wp: 20, rp: 40, four: [4, true] }
		),
		200_000
	],
	[
		'4★s alone: two on a character wish, one in a list, one on a weapon wish',
		targetInput(
			[
				character('a', 0, OFF),
				chronicled('b', 'weapon', [1], OFF),
				weapon('c', 1, 0, OFF),
				weapon('d', 1, 1)
			],
			[
				wanted('w', 'character', 'a', 3),
				wanted('x', 'character', 'a', 2),
				wanted('y', 'weapon', 'b', 2, { b: 'in-list', a: 'off-banner' }),
				wanted('z', 'weapon', 'c', 3, { d: 'none' })
			],
			{ wg: true }
		),
		200_000
	]
];

describe('4★ targets', () => {
	test.for(scenarios)('%s', ([name, input, base]) => {
		const { result, plan } = runPlan(input);
		expect(result.issues).toEqual([]);
		const runs = Math.round(base * SCALE);
		const sim = simulate(plan!, 0, runs, SEED);
		expect(sim.pulls.length).toBe(result.milestones.length);
		const lines = result.milestones.map((m, i) => {
			const cdf = cdfOf(sim.pulls[i], runs, m.cdf.length);
			let worst = 0;
			let gap = 0;
			for (let N = 0; N < cdf.length; N++) {
				const { p, q, exact } = probAt(m, N);
				if (exact === 'zero') expect(cdf[N], `${m.id} at ${N}`).toBe(0);
				gap = Math.max(gap, Math.abs(cdf[N] - p));
				if (runs * Math.min(p, q) < 30) continue;
				worst = Math.max(worst, Math.abs(cdf[N] - p) / Math.sqrt((p * q) / runs));
			}
			expect(worst, m.id).toBeLessThan(5);
			return `${m.id} |z| ${worst.toFixed(2)}, gap ${(100 * gap).toFixed(3)} pp`;
		});
		const copies = computeFourStars(input)!.map((f, j) => {
			const { sum, sumSq } = sim.fourStars[j];
			const mean = sum[0] / runs;
			const z = (mean - f.total) / Math.sqrt((sumSq[0] / runs - mean * mean) / runs);
			expect(Math.abs(z), f.id).toBeLessThan(4);
			return `${f.id} ${f.total.toFixed(4)} copies (z ${z.toFixed(2)})`;
		});
		console.log(`${name}\n  ${[...lines, ...copies].join('\n  ')}`);
	});
});
