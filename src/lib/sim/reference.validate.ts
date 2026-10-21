// The engine against the reference simulator. Starglitter off: within 5σ everywhere. Starglitter
// on: the approximation error stays under 0.2 pp beyond 2σ of simulation noise, and the simulated
// requirements stay inside the exact support. VALIDATE_SCALE multiplies the run counts.
import { describe, expect, test } from 'vitest';
import { probAt } from '../engine/dist/prob';
import { runPlan } from '../engine/plan/compute';
import type { Objective, PlanInput } from '../engine/plan/types';
import { cdfOf, fateCdfOf, simulate } from './reference';

const SCALE = Number(process.env.VALIDATE_SCALE ?? 1);
const BUDGET_PP = 0.2;

const char = (id: string, current: number, target: number): Objective => ({
	kind: 'character',
	id,
	name: id,
	current: current as never,
	target
});
const weapon = (id: string, a: number, b = 0, fatePoints: 0 | 1 = 0): Objective => ({
	kind: 'weapon',
	id,
	primary: { name: `${id}A`, current: 0, target: a },
	...(b ? { secondary: { name: `${id}B`, current: 0, target: b } } : {}),
	...(fatePoints ? { banner: { fatePoints, charted: 'primary' as const } } : {})
});

interface Scenario {
	name: string;
	input: PlanInput;
	runs: number;
}

const start = (
	o: { pity?: number; g?: boolean; c?: 0 | 1 | 2 | 3 | 'unknown'; wp?: number } = {}
) => ({
	character: { pity: o.pity ?? 0, guaranteed: o.g ?? false, counter: o.c ?? 1 },
	weapon: { pity: o.wp ?? 0, guaranteed: false }
});

function compare(s: Scenario) {
	const { result, plan, objectives } = runPlan(s.input);
	expect(result.ok).toBe(true);
	const sg = plan!.starglitter;
	const runs = Math.round(s.runs * SCALE);
	const t0 = performance.now();
	const sim = simulate(plan!, objectives, sg?.t ?? 0, runs, 7);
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
			name: 'R1 + R1, Fate Point toward A, budget 193',
			input: { start: start(), objectives: [weapon('w', 1, 1, 1)], budget: 193 },
			runs: 1e6
		},
		{
			name: 'C1, R1, C0',
			input: {
				start: start({ pity: 20, wp: 30 }),
				objectives: [char('c', -1, 1), weapon('w', 1), char('d', -1, 0)]
			},
			runs: 1e6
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
	const scenarios: Scenario[] = [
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
			name: 'R1 + R1, t = 0.5, budget 40',
			input: sgPlan([weapon('w', 1, 1)], 0.5, { budget: 40 }),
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
		{ name: 'C6 + R5, t = 0', input: sgPlan([char('c', -1, 6), weapon('w', 5)], 0), runs: 1e6 }
	];
	for (const s of scenarios) {
		test(s.name, () => {
			const r = compare(s);
			expect(r.excess * 100).toBeLessThan(BUDGET_PP);
			expect(r.outside).toBe(0);
		});
	}
});
