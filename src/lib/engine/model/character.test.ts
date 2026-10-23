import { describe, expect, it } from 'vitest';
import {
	characterOutcomes,
	counterPrior,
	longRunFeaturedRate,
	radianceRates,
	runCharacterChain,
	type CharState,
	type Counter
} from './character';
import { DEFAULT_COUNTER2_WIN } from './params';

const STATES: CharState[] = [false, true].flatMap((guaranteed) =>
	([0, 1, 2, 3] as Counter[]).map((counter) => ({ guaranteed, counter }))
);

/**
 * Stationary distribution of the 5★-level chain over (g, c) by power iteration; returns the 50/50
 * win rate, i.e. the featured share of 5★s that were not guaranteed.
 */
function simulatedLongRun(w2: number): number {
	const r = radianceRates(w2);
	let pi = new Map(STATES.map((s) => [`${+s.guaranteed}${s.counter}`, 1 / 8]));
	let won = 0;
	let fifty = 0;
	for (let it = 0; it < 5000; it++) {
		const next = new Map([...pi.keys()].map((k) => [k, 0]));
		won = 0;
		fifty = 0;
		for (const s of STATES) {
			const m = pi.get(`${+s.guaranteed}${s.counter}`)!;
			if (!s.guaranteed) fifty += m;
			for (const o of characterOutcomes(s, r)) {
				const k = `${+o.next.guaranteed}${o.next.counter}`;
				next.set(k, next.get(k)! + m * o.p);
				if (o.featured && !s.guaranteed) won += m * o.p;
			}
		}
		pi = next;
	}
	return won / fifty;
}

describe('Capturing Radiance counter model (PLAN.md §1.2)', () => {
	it('defaults to the official 55% long run, w₂ ≈ 54.49% (r₂ ≈ 0.0897)', () => {
		expect(longRunFeaturedRate(DEFAULT_COUNTER2_WIN)).toBeCloseTo(0.55, 14);
		expect((DEFAULT_COUNTER2_WIN * 100).toFixed(2)).toBe('54.49');
		expect((2 * DEFAULT_COUNTER2_WIN - 1).toFixed(4)).toBe('0.0897');
	});

	it('runs from 54.551% (r₂ = 0) to 60.006% (r₂ = 1)', () => {
		expect((longRunFeaturedRate(0.5) * 100).toFixed(3)).toBe('54.551');
		expect((longRunFeaturedRate(1) * 100).toFixed(3)).toBe('60.006');
	});

	it('closed form matches the simulated chain across the setting range', () => {
		for (const w2 of [0.5, DEFAULT_COUNTER2_WIN, 0.6, 0.75, 0.9, 1]) {
			expect(simulatedLongRun(w2)).toBeCloseTo(longRunFeaturedRate(w2), 12);
		}
	});

	it('outcome probabilities sum to 1 and drop impossible outcomes exactly', () => {
		for (const w2 of [0.5, DEFAULT_COUNTER2_WIN, 1]) {
			const r = radianceRates(w2);
			for (const s of STATES) {
				const sum = characterOutcomes(s, r).reduce((a, o) => a + o.p, 0);
				expect(Math.abs(sum - 1)).toBeLessThan(1e-15);
			}
		}
		const atC2 = (w2: number) =>
			characterOutcomes({ guaranteed: false, counter: 2 }, radianceRates(w2));
		expect(atC2(1).some((o) => !o.featured)).toBe(false);
		expect(atC2(0.5)).toHaveLength(2); // win + loss, no Radiance
		expect(atC2(DEFAULT_COUNTER2_WIN)).toHaveLength(3);
	});

	it('gives the documented Unknown-counter priors at the default', () => {
		const pct = (xs: number[]) => xs.map((x) => (x * 100).toFixed(2));
		expect(pct(counterPrior(DEFAULT_COUNTER2_WIN, false))).toEqual([
			'36.66',
			'36.66',
			'18.33',
			'8.34'
		]);
		expect(pct(counterPrior(DEFAULT_COUNTER2_WIN, true))).toEqual([
			'0.00',
			'40.73',
			'40.73',
			'18.54'
		]);
	});

	it('updates the prior with the counter-2 setting', () => {
		for (const w2 of [0.5, 0.7, 1]) {
			for (const g of [false, true]) {
				const prior = counterPrior(w2, g);
				expect(Math.abs(prior.reduce((a, b) => a + b) - 1)).toBeLessThan(1e-14);
			}
		}
		expect(counterPrior(0.7, false)[3]).toBeLessThan(counterPrior(DEFAULT_COUNTER2_WIN, false)[3]);
		// At 100% a loss at counter 2 is impossible, so counter 3 is unreachable.
		expect(counterPrior(1, false)[3]).toBe(0);
		expect(counterPrior(1, true)[3]).toBe(0);
		expect(counterPrior(1, true)[0]).toBe(0);
	});

	/** The counter after one more 50/50, from the odds `pi` before it. */
	function step(pi: readonly number[], w2: number): number[] {
		const r = radianceRates(w2);
		const next = [0, 0, 0, 0];
		pi.forEach((m, c) => {
			if (c === 3) return void (next[1] += m);
			next[Math.max(c - 1, 0)] += 0.5 * m;
			next[1] += 0.5 * r[c] * m;
			next[c + 1] += 0.5 * (1 - r[c]) * m;
		});
		return next;
	}

	it('prior is the stationary distribution of the counter at a 50/50', () => {
		for (const w2 of [0.5, DEFAULT_COUNTER2_WIN, 0.7, 1]) {
			let pi = [0, 1, 0, 0];
			for (let it = 0; it < 2000; it++) pi = step(pi, w2);
			counterPrior(w2, false).forEach((x, c) => expect(x).toBeCloseTo(pi[c], 13));
		}
	});

	it('keeps a barely reachable counter 3 above 0, to full relative precision', () => {
		// Just below 100% counter 3 holds about 10⁻¹⁷; elimination had rounded it below 0.
		for (const w2 of [0.99999999, 99.99999999999999 / 100, 1 - 2 ** -53]) {
			const prior = counterPrior(w2, false);
			expect(prior[3]).toBeGreaterThan(0);
			step(prior, w2).forEach((x, c) =>
				expect(Math.abs(x - prior[c])).toBeLessThanOrEqual(1e-14 * prior[c])
			);
		}
	});

	it('chain: each copy takes one or two 5★s, and milestones sum to 1', () => {
		const r = radianceRates(DEFAULT_COUNTER2_WIN);
		expect(runCharacterChain(3, { guaranteed: false, counter: 0 }, r).nMax).toBe(6);
		const chain = runCharacterChain(3, { guaranteed: false, counter: 1 }, r);
		expect(chain.nMax).toBe(5);
		expect(chain.milestoneN).toEqual([
			{ min: 1, max: 2 },
			{ min: 2, max: 4 },
			{ min: 3, max: 5 } // lose, lose, Radiance at counter 3: the third copy never needs a sixth 5★
		]);
		for (const m of chain.milestone)
			expect(Math.abs(m.reduce((a, b) => a + b) - 1)).toBeLessThan(1e-15);
		const endMass = chain.ends.reduce((s, e) => s + e.byN.reduce((a, b) => a + b), 0);
		expect(Math.abs(endMass - 1)).toBeLessThan(1e-15);
	});
});
