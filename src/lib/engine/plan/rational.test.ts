// High-precision reference (PLAN.md §6.3): exact rational arithmetic checks 1e-18-scale tails and
// near-1 values, where p and q must each keep full relative precision.
import { describe, expect, it } from 'vitest';
import { probAt } from '../dist/prob';
import { charPlan } from '../testing/plans';
import { rationalPlan, ratioToNumber, type RationalCharPlan } from '../testing/rational';
import { computePlan } from './compute';

function check(plan: RationalCharPlan, maxN: number, Ns?: number[]) {
	const [wn, wd] = plan.counter2Win;
	const input = charPlan({
		pity: plan.pity,
		guaranteed: plan.guaranteed,
		counter: plan.counter,
		counter2Win: Number(wn) / Number(wd),
		objectives: (() => {
			const out: [-1, number][] = [];
			for (const c of plan.copies) out.push([-1, c - 1]);
			return out;
		})()
	});
	const res = computePlan(input);
	const exact = rationalPlan(plan, maxN);
	let worst = 0;
	res.milestones.forEach((m, i) => {
		for (const N of Ns ?? Array.from({ length: maxN + 1 }, (_, n) => n)) {
			const pr = probAt(m, N);
			const num = exact.num[i][N];
			const den = exact.den[N];
			const p = ratioToNumber(num, den);
			const q = ratioToNumber(den - num, den);
			if (pr.exact === 'zero') expect(num).toBe(0n);
			else if (pr.exact === 'one') expect(num).toBe(den);
			else {
				const ep = Math.abs(pr.p - p) / p;
				const eq = Math.abs(pr.q - q) / q;
				worst = Math.max(worst, ep, eq);
				expect(ep, `${m.label} N=${N} p`).toBeLessThan(1e-12);
				expect(eq, `${m.label} N=${N} q`).toBeLessThan(1e-12);
			}
		}
	});
	return worst;
}

describe('engine vs exact rational arithmetic', () => {
	it('C6 within 7 pulls ≈ 2e-18, to full relative precision', () => {
		const plan: RationalCharPlan = {
			pity: 0,
			guaranteed: false,
			counter: 1,
			copies: [7],
			counter2Win: [5449n, 10000n]
		};
		check(plan, 8);
		const res = computePlan(charPlan({ objectives: [[-1, 6]], counter2Win: 0.5449 }));
		const c6 = res.milestones.at(-1)!;
		expect(probAt(c6, 6).exact).toBe('zero');
		expect(c6.cdf[7]).toBeGreaterThan(1e-18);
		expect(c6.cdf[7]).toBeLessThan(3e-18);
	});

	it('C0 from pity 0: every N up to the guarantee, including q near 1e-15', () => {
		const worst = check(
			{ pity: 0, guaranteed: false, counter: 1, copies: [1], counter2Win: [5449n, 10000n] },
			180
		);
		expect(worst).toBeLessThan(1e-12);
		const c0 = computePlan(charPlan({ objectives: [[-1, 0]], counter2Win: 0.5449 })).milestones[0];
		expect(probAt(c0, 179).q).toBeLessThan(1e-7);
	});

	it('two objectives with a carried counter, setting extremes', () => {
		check(
			{ pity: 85, guaranteed: true, counter: 2, copies: [1, 2], counter2Win: [1n, 1n] },
			200,
			[1, 2, 5, 10, 40, 90, 95, 120, 150, 180, 185, 199]
		);
		check(
			{ pity: 30, guaranteed: false, counter: 0, copies: [2], counter2Win: [1n, 2n] },
			240,
			[1, 2, 3, 60, 61, 100, 150, 200, 239, 240]
		);
	});
});
