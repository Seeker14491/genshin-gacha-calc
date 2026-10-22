import { describe, expect, it } from 'vitest';
import { pointMass, total, type Dist } from '../dist/pmf';
import {
	copyTier,
	fiveStarPullLoss,
	fourStarRates,
	FourStarRefunds,
	maxedCount,
	StandardLosses,
	stationary4
} from './starglitter';
import { fourStarOracle, fourStarOracleMaxed } from '../testing/fourstar';

const at = (d: Dist, x: number) =>
	x >= d.start && x < d.start + d.p.length ? d.p[x - d.start] : 0;
const meanOf = (d: Dist) => d.p.reduce((s, p, i) => s + (d.start + i) * p, 0);

/**
 * The tail cuts (§2.8) move no entry by more than 10⁻²⁴ of the largest; entries well above that
 * agree to rounding. Checked over the oracle's whole range, so entries cut or added count too.
 */
function expectMatches(d: Dist, oracle: Float64Array, what: string) {
	const top = Math.max(...oracle);
	oracle.forEach((x, i) => {
		const diff = Math.abs(at(d, i) - x);
		expect(diff, `${what}, ${i} Starglitter`).toBeLessThanOrEqual(1e-24 * top + 1e-12 * x);
		if (x >= 1e-12 * top) expect(diff / x, `${what}, ${i} Starglitter`).toBeLessThan(1e-9);
	});
	expect(d.start + d.p.length).toBeLessThanOrEqual(oracle.length);
	expect(total(d)).toBeCloseTo(1, 12);
}

describe('slider and copy tiers', () => {
	it('maxes a whole number of characters per group', () => {
		expect([0, 0.2, 0.5, 1].map((t) => maxedCount(8, t))).toEqual([0, 2, 4, 8]);
		expect(maxedCount(3, 0.5)).toBe(2);
		expect(maxedCount(45, 0.25)).toBe(11);
	});

	it('pays new, C1–C6 and beyond-C6 copies by copies owned', () => {
		expect([0, 1, 6, 7, 20].map(copyTier)).toEqual([0, 1, 1, 2, 2]);
	});
});

describe('standard 5★ losses (exact ownership)', () => {
	it('pays 25 for every loss when all are at C6', () => {
		const out = new StandardLosses(1).refundsOfNext(pointMass(0), 3);
		expect(out.map((d, l) => at(d, 25 * l))).toEqual([1, 1, 1, 1]);
	});

	it('pays 0 for a new character, then 10 for a repeat (t = 0)', () => {
		const s = new StandardLosses(0);
		const two = s.refundsOfNext(pointMass(0), 2)[2];
		expect(at(two, 0)).toBeCloseTo(7 / 8, 15);
		expect(at(two, 10)).toBeCloseTo(1 / 8, 15);
		const second = s.nextRefund(pointMass(0), 1);
		expect(at(second, 0)).toBeCloseTo(7 / 8, 15);
		expect(at(second, 10)).toBeCloseTo(1 / 8, 15);
	});

	it('pays 25 for the copy beyond C6, including across earlier losses', () => {
		// Eight losses on one character: 0, then 10 six times, then 25.
		const eight = new StandardLosses(0).refundsOfNext(pointMass(0), 8)[8];
		expect(at(eight, 6 * 10 + 25)).toBeCloseTo((1 / 8) ** 7, 18);
		expect(total(eight)).toBeCloseTo(1, 12);
		// The same with the first three losses before the objective: 10 four times, then 25.
		const split = new StandardLosses(0).refundsOfNext(pointMass(3), 5)[5];
		expect(at(split, 4 * 10 + 25)).toBeCloseTo((1 / 8) ** 7, 18);
	});
});

describe('4★ refunds', () => {
	it('starts from a stationary 4★ chain', () => {
		for (const b of ['character', 'weapon'] as const) {
			expect(stationary4(b).reduce((s, x) => s + x, 0)).toBeCloseTo(1, 12);
		}
		expect(fourStarRates('character').all).toBeCloseTo(0.1306, 3);
	});

	it('gives the constant refund per pull at t = 1 (PLAN.md §1.5)', () => {
		for (const [banner, rate] of [
			['character', 0.542],
			['weapon', 0.379]
		] as const) {
			const q = new FourStarRefunds({ banner, t: 1, poolDropsBefore: 0 });
			for (let L = 0; L < 400; L++) q.next();
			const d = q.next();
			expect(total(d)).toBeCloseTo(1, 12);
			expect(meanOf(d) / 400).toBeCloseTo(rate, 3);
		}
	});

	it('pays featured characters 0 only once each (t = 0)', () => {
		// With every drop featured or not, three new trio characters at most pay 0; so within 30
		// pulls the refund is at least 2 per featured drop beyond the third.
		const q = new FourStarRefunds({ banner: 'character', t: 0, poolDropsBefore: 0 });
		for (let L = 0; L < 30; L++) q.next();
		expect(meanOf(q.next())).toBeCloseTo(3.64, 1);
	});

	it(
		'matches a pull-by-pull walk over every trio copy (the trio is exact)',
		{ timeout: 30_000 },
		() => {
			// Long enough for trio characters to reach C6 (a few percent for the one unmaxed one at t = 0.5).
			for (const [banner, t, L] of [
				['character', 0, 45],
				['character', 0.25, 60],
				['character', 0.5, 110],
				['weapon', 0, 100]
			] as const) {
				const q = new FourStarRefunds({ banner, t, poolDropsBefore: 0 });
				for (let i = 0; i < L; i++) q.next();
				expectMatches(q.next(), fourStarOracle(banner, t, L), `${banner}, t = ${t}`);
			}
		}
	);

	it('stays within the tail cuts over long runs (t = 1, exact by type)', () => {
		// As long as the longest objective needs (~1,500 pulls for R5/R5), where the cuts add up most.
		for (const banner of ['character', 'weapon'] as const) {
			const q = new FourStarRefunds({ banner, t: 1, poolDropsBefore: 0 });
			for (let i = 0; i < 1500; i++) q.next();
			expectMatches(q.next(), fourStarOracleMaxed(banner, 1500), `${banner}, t = 1`);
		}
	});

	it('loses about 0.3 pulls of 4★s to each 5★ pull', () => {
		for (const b of ['character', 'weapon'] as const) {
			const c = fiveStarPullLoss(b);
			expect(c).toBeGreaterThan(0.25);
			expect(c).toBeLessThan(0.35);
		}
	});
});
