import { describe, expect, it } from 'vitest';
import { total } from '../dist/pmf';
import {
	firstIntervalMax,
	firstIntervalPmf,
	intervalMax,
	intervalPmf,
	meanInterval,
	rate
} from './pity';

describe('5★ pity model (PLAN.md §1.1)', () => {
	it('interval pmfs sum to 1', () => {
		expect(Math.abs(total(intervalPmf('character')) - 1)).toBeLessThan(1e-14);
		expect(Math.abs(total(intervalPmf('weapon')) - 1)).toBeLessThan(1e-14);
	});

	it('gives the community consolidated rates', () => {
		expect(meanInterval('character')).toBeCloseTo(62.297, 3);
		expect(meanInterval('weapon')).toBeCloseTo(53.25, 3);
		expect((100 / meanInterval('character')).toFixed(4)).toBe('1.6052');
		expect((100 / meanInterval('weapon')).toFixed(4)).toBe('1.8779');
	});

	it('reaches 100% at pull 90 (character) and pull 77 (weapon)', () => {
		expect(rate('character', 89)).toBeLessThan(1);
		expect(rate('character', 90)).toBe(1);
		expect(rate('weapon', 76)).toBeLessThan(1);
		expect(rate('weapon', 77)).toBe(1);
		expect(intervalMax('character')).toBe(90);
		expect(intervalMax('weapon')).toBe(77);
	});

	it('matches the prototype tail probabilities', () => {
		const fc = intervalPmf('character');
		const fw = intervalPmf('weapon');
		expect(fc.p[89].toPrecision(3)).toBe('7.23e-8');
		expect(fw.p[76].toPrecision(3)).toBe('8.93e-8');
	});

	it('first interval from pity p equals f(p + x) / S(p)', () => {
		for (const banner of ['character', 'weapon'] as const) {
			const f = intervalPmf(banner).p;
			for (const pity of [1, 30, 62, 73, 75]) {
				const g = firstIntervalPmf(banner, pity);
				expect(g.start).toBe(1);
				expect(g.p.length).toBe(f.length - pity);
				let S = 0;
				for (let y = pity; y < f.length; y++) S += f[y];
				for (let x = 1; x <= g.p.length; x++) {
					const want = f[pity + x - 1] / S;
					expect(Math.abs(g.p[x - 1] - want)).toBeLessThanOrEqual(1e-13 * want);
				}
				expect(Math.abs(total(g) - 1)).toBeLessThan(1e-14);
			}
		}
	});

	it('makes the next pull certain from weapon pity 76–79 and character pity 89', () => {
		for (const pity of [76, 77, 78, 79]) {
			const g = firstIntervalPmf('weapon', pity);
			expect(Array.from(g.p)).toEqual([1]);
			expect(firstIntervalMax('weapon', pity)).toBe(1);
		}
		expect(Array.from(firstIntervalPmf('character', 89).p)).toEqual([1]);
		expect(firstIntervalMax('character', 0)).toBe(90);
		expect(firstIntervalMax('character', 80)).toBe(10);
		expect(firstIntervalMax('weapon', 70)).toBe(7);
	});
});
