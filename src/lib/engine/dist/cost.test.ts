import { describe, expect, it } from 'vitest';
import { clampDist, convolveEach, convolveFft, negate, shift } from './cost';
import { convolve, type Dist } from './pmf';

const d = (start: number, ...p: number[]): Dist => ({ start, p: Float64Array.from(p) });

function random(start: number, n: number, seed: number): Dist {
	let s = seed;
	const p = new Float64Array(n);
	for (let i = 0; i < n; i++) {
		s = (s * 1103515245 + 12345) % 2 ** 31;
		p[i] = s / 2 ** 31;
	}
	const sum = p.reduce((a, b) => a + b, 0);
	return { start, p: p.map((x) => x / sum) };
}

describe('Starglitter-mode distribution helpers', () => {
	it('FFT convolution matches the direct one to 1e-15 absolute', () => {
		for (const [n, m] of [
			[1, 1],
			[3, 700],
			[1000, 1500],
			[4097, 3]
		]) {
			const a = random(-7, n, n);
			const b = random(12, m, m + 1);
			const x = convolve(a, b);
			const y = convolveFft(a, b);
			expect(y.start).toBe(x.start);
			expect(y.p.length).toBe(x.p.length);
			let worst = 0;
			for (let i = 0; i < x.p.length; i++) worst = Math.max(worst, Math.abs(x.p[i] - y.p[i]));
			expect(worst).toBeLessThan(1e-15);
			expect(Math.min(...y.p)).toBeGreaterThanOrEqual(0);
		}
	});

	it('uses the FFT only for large products', () => {
		expect(convolveEach(random(0, 100, 1), [random(0, 100, 2)]).fft).toBe(false);
		expect(convolveEach(random(0, 3000, 1), [random(0, 3000, 2)]).fft).toBe(true);
	});

	it('convolves several inputs with one, sharing transforms', () => {
		const y = random(-40, 2500, 3);
		const ds = [
			random(5, 1800, 4),
			{ start: 0, p: new Float64Array(0) },
			random(-3, 2600, 5),
			random(9, 20, 6),
			random(0, 1700, 7)
		];
		const r = convolveEach(y, ds);
		expect(r.fft).toBe(true);
		ds.forEach((d, i) => {
			const z = r.dists[i];
			if (!d.p.length) return expect(z.p.length).toBe(0);
			const x = convolve(y, d);
			expect(z.p.length).toBe(x.p.length);
			expect(z.start).toBe(x.start);
			let worst = 0;
			for (let k = 0; k < x.p.length; k++) worst = Math.max(worst, Math.abs(x.p[k] - z.p[k]));
			expect(worst).toBeLessThan(1e-15);
		});
	});

	it('negates, shifts and clamps', () => {
		expect(negate(d(2, 0.25, 0.75))).toEqual(d(-3, 0.75, 0.25));
		expect(shift(d(2, 1), -5)).toEqual(d(-3, 1));
		expect(clampDist(d(-1, 0.1, 0.2, 0.3, 0.4), 0, 1)).toEqual(d(0, 0.30000000000000004, 0.7));
		const inside = d(0, 0.5, 0.5);
		expect(clampDist(inside, 0, 5)).toBe(inside);
	});
});
