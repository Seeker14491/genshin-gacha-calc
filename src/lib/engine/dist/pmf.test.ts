import { describe, expect, it } from 'vitest';
import {
	convolve,
	cumulative,
	DistAccumulator,
	mean,
	quantile,
	total,
	trim,
	type Dist
} from './pmf';

const d = (start: number, ...p: number[]): Dist => ({ start, p: Float64Array.from(p) });

describe('pmf helpers', () => {
	it('convolves with shifted supports', () => {
		const c = convolve(d(1, 0.5, 0.5), d(2, 0.25, 0.75));
		expect(c.start).toBe(3);
		expect(Array.from(c.p)).toEqual([0.125, 0.5, 0.375]);
	});

	it('accumulates weighted distributions over differing ranges', () => {
		const acc = new DistAccumulator();
		acc.add(d(5, 1, 1), 0.5);
		acc.add(d(2, 1), 0.25);
		acc.add(d(8, 2), 0);
		const out = acc.toDist();
		expect(out.start).toBe(2);
		expect(Array.from(out.p)).toEqual([0.25, 0, 0, 0.5, 0.5]);
	});

	it('trims exact zeros only', () => {
		const t = trim(d(0, 0, 0, 1e-300, 0.5, 0));
		expect(t.start).toBe(2);
		expect(Array.from(t.p)).toEqual([1e-300, 0.5]);
	});

	it('keeps tiny prefix and suffix sums exact', () => {
		const x = d(1, 1e-20, 0.5, 0.5 - 2e-20, 1e-20);
		const { cdf, sf } = cumulative(x, 4);
		expect(cdf[0]).toBe(0);
		expect(cdf[1]).toBe(1e-20);
		expect(sf[3]).toBe(1e-20);
		expect(sf[4]).toBe(0);
		expect(quantile(cdf, sf, 0.25)).toBe(2);
		expect(quantile(cdf, sf, 0.75)).toBe(3);
		expect(quantile(cdf, sf, 1)).toBe(4);
		expect(total(x)).toBeCloseTo(1, 15);
		expect(mean(d(1, 0.5, 0.5))).toBe(1.5);
	});
});
