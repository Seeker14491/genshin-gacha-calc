import { describe, expect, it } from 'vitest';
import {
	fourStarFacts,
	MEASURED_4STAR_MIX,
	pityFacts,
	radianceFacts,
	STARGLITTER_VALIDATION
} from './methodology';
import { FOUR_STAR } from './model/params';

describe('methodology facts', () => {
	it('match the pity figures in PLAN.md §1.1', () => {
		const c = pityFacts('character');
		const w = pityFacts('weapon');
		expect(c.certainAt).toBe(90);
		expect(w.certainAt).toBe(77);
		expect(c.meanPulls).toBeCloseTo(62.297, 3);
		expect(w.meanPulls).toBeCloseTo(53.25, 3);
		expect(c.consolidated * 100).toBeCloseTo(1.6052, 4);
		expect(w.consolidated * 100).toBeCloseTo(1.8779, 4);
		expect(c.rates).toHaveLength(90);
		expect(c.rates[72]).toBeCloseTo(0.006, 12);
		expect(c.rates[73]).toBeCloseTo(0.066, 12);
		expect(c.rates[89]).toBe(1);
		expect(c.softShare).toBeGreaterThan(0.5);
	});

	it('match the Radiance figures in PLAN.md §1.2', () => {
		const r = radianceFacts();
		expect(r.longRun).toBeCloseTo(0.55, 12);
		expect(r.longRunRange[0] * 100).toBeCloseTo(54.551, 3);
		expect(r.longRunRange[1] * 100).toBeCloseTo(60.006, 3);
		expect(r.featured[0] * 100).toBeCloseTo(50.009, 3);
		expect(r.featured[2] * 100).toBeCloseTo(54.49, 2);
		expect(r.featured[3]).toBe(1);
		expect(r.prior.map((x) => +(x * 100).toFixed(2))).toEqual([36.66, 36.66, 18.33, 8.34]);
		expect(r.priorGuaranteed.map((x) => +(x * 100).toFixed(2))).toEqual([0, 40.73, 40.73, 18.54]);
	});

	it('match the 4★ figures in PLAN.md §1.5', () => {
		const c = fourStarFacts('character');
		const w = fourStarFacts('weapon');
		expect(c.refundShare.map((x) => +(x * 100).toFixed(1))).toEqual([
			3.7,
			expect.any(Number),
			10.8
		]);
		expect(w.refundShare.map((x) => +(x * 100).toFixed(1))).toEqual([4.9, expect.any(Number), 7.6]);
		for (const f of [c, w]) {
			// The model's featured share comes from the 50/50 and its guarantee; it sits within half a
			// point of the measured one.
			expect(Math.abs(f.perPull.featured / f.perPull.all - f.measured.featured)).toBeLessThan(
				0.005
			);
			expect(f.fiveStarPullLoss).toBeGreaterThan(0.25);
			expect(f.fiveStarPullLoss).toBeLessThan(0.35);
		}
	});

	it('take the off-banner character share from the measured mix', () => {
		for (const b of ['character', 'weapon'] as const) {
			const m = MEASURED_4STAR_MIX[b];
			expect(m.featured + m.offCharacters + m.offWeapons).toBeCloseTo(1, 12);
			expect(m.offCharacters / (m.offCharacters + m.offWeapons)).toBeCloseTo(
				FOUR_STAR[b].offCharacter,
				12
			);
		}
		// The Chronicled Wish: an even split, within 3 standard errors (0.024%) of the measured one.
		const m = MEASURED_4STAR_MIX.chronicled;
		expect(m.featured + m.offCharacters + m.offWeapons).toBeCloseTo(1, 12);
		expect(Math.abs(m.offCharacters - FOUR_STAR.chronicled.offCharacter)).toBeLessThan(3 * 0.00024);
		const r = fourStarFacts('chronicled');
		expect(r.perPull.featured).toBe(0);
		expect(r.refundShare[0]).toBeLessThan(r.refundShare[1]);
		expect(r.refundShare[1]).toBeLessThan(r.refundShare[2]);
	});

	it('report a validation run within the error budget', () => {
		for (const row of STARGLITTER_VALIDATION.rows)
			expect(row.maxGap - 2 * row.sigma).toBeLessThan(0.2);
	});
});
