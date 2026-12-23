import { describe, expect, it } from 'vitest';
import { GUARANTEED, IMPOSSIBLE, type Prob } from './dist/prob';
import { formatProb, oneIn, sci, type Precision } from './format';

const T = ' ';
const prob = (p: number, q = 1 - p): Prob => ({ p, q, exact: null });
const text = (pr: Prob, precision: Precision = 2) => formatProb(pr, precision).text;

describe('probability display rules (PLAN.md §3)', () => {
	it('shows 0% and 100% only for exact results', () => {
		expect(formatProb(IMPOSSIBLE, 2, { possibleFrom: 7, guaranteedFrom: 1080 })).toEqual({
			text: '0%',
			badge: 'impossible',
			detail: 'Possible from 7 pulls'
		});
		expect(formatProb(GUARANTEED, 2, { possibleFrom: 7, guaranteedFrom: 1080 })).toEqual({
			text: '100%',
			badge: 'guaranteed',
			detail: 'Guaranteed from 1,080 pulls'
		});
		const samples = [
			prob(0.99995, 0.00005),
			prob(0.999951, 0.000049),
			prob(1 - 1e-12, 1e-12),
			prob(1, 1e-300),
			prob(0.00004999),
			prob(0.00005),
			prob(1e-300),
			prob(0, 1),
			prob(1, 0),
			prob(0.995, 0.005),
			prob(0.005)
		];
		for (const s of samples) {
			for (const precision of [0, 1, 2, 'full'] as Precision[]) {
				const out = formatProb(s, precision);
				expect(out.text, `${s.p} @ ${precision}`).not.toMatch(/^(0|100)(\.0*)?%$/);
				expect(out.badge).toBeNull();
			}
		}
	});

	it('rounds at the boundaries from the small side', () => {
		expect(text(prob(0.00004999))).toBe('< 0.01%');
		expect(text(prob(0.99995001, 0.00004999))).toBe('> 99.99%');
		expect(text(prob(0.99995, 0.00005))).toBe('99.99%');
		expect(text(prob(0.004, 0.996), 0)).toBe('< 1%');
		expect(text(prob(0.996, 0.004), 0)).toBe('> 99%');
		expect(text(prob(0.9996, 0.0004), 1)).toBe('> 99.9%');
		expect(text(prob(0.123456))).toBe('12.35%');
		expect(text(prob(0.876544, 0.123456))).toBe('87.65%');
		expect(text(prob(0.5))).toBe('50.00%');
	});

	it('explains hidden tails', () => {
		expect(formatProb(prob(3.2e-20), 2).detail).toBe(
			`≈ 3.2 × 10⁻¹⁸${T}% (about 1 in 31 quintillion)`
		);
		expect(formatProb(prob(1 - 4.2e-10, 4.2e-10), 2).detail).toBe('Fails about 1 in 2.4 billion');
		expect(formatProb(prob(0.3), 2).detail).toBeNull();
	});

	it('handles underflow without claiming exactness', () => {
		expect(formatProb(prob(0, 1), 2)).toMatchObject({ text: '> 0%', badge: null });
		expect(formatProb(prob(1, 0), 2)).toMatchObject({ text: '< 100%', badge: null });
		// A 0 the support analysis doesn't decide may be exact: a bound, true either way.
		for (const precision of [0, 2, 'full'] as const)
			expect(formatProb({ ...prob(0, 1), mayBeZero: true }, precision)).toMatchObject({
				text: `< 10⁻³⁰⁰${T}%`,
				badge: null
			});
		expect(text({ ...prob(1e-20), mayBeZero: true }, 2)).toBe('< 0.01%');
	});

	it("'full' mode shows significant figures, near 1 built from q", () => {
		expect(text(prob(1 - 1.8e-9, 1.8e-9), 'full')).toBe(`99.999${T}999${T}82%`);
		expect(text(prob(0.5341234, 0.4658766), 'full')).toBe('53.41%');
		expect(text(prob(0.00000123456), 'full')).toBe(`0.000${T}123${T}5%`);
		expect(text(prob(3.2e-20), 'full')).toBe(`3.2 × 10⁻¹⁸${T}%`);
		expect(text(prob(1, 1e-25), 'full')).toBe(`> 99.999${T}999${T}999${T}999${T}999%`);
	});

	it('shows unresolved Starglitter-mode values by their floor, rounded to be safe', () => {
		const floored = (p: number, q: number, floor: number) => ({ p, q, exact: null, floor });
		expect(text(floored(3e-13, 1, 1e-12), 'full')).toBe(`< 1 × 10⁻¹⁰${T}%`);
		expect(text(floored(1, 3e-13, 1e-12), 'full')).toBe(`> 99.999${T}999${T}999${T}9%`);
		// A floor of 2 × 10⁻¹² (two curves differenced) only shows 1 − P < 10⁻¹¹.
		expect(text(floored(1.5e-12, 1, 2e-12), 'full')).toBe(`< 2 × 10⁻¹⁰${T}%`);
		expect(text(floored(1, 1.5e-12, 2e-12), 'full')).toBe(`> 99.999${T}999${T}999%`);
	});

	it('rounds a bound away from the chance, so it stays true (PLAN.md §2.13)', () => {
		const above = (q: number, precision: Precision = 2) =>
			text({ p: 1 - q, q, exact: null, bound: 'above' }, precision);
		// 97.394…%: down, not to 97.40.
		expect(above(0.02605)).toBe('> 97.39%');
		expect(above(0.0260501)).toBe('> 97.39%');
		expect(above(0.0260501, 1)).toBe('> 97.3%');
		expect(above(0.0260501, 0)).toBe('> 97%');
		expect(above(1e-18)).toBe('> 99.99%');
		expect(above(1e-18, 0)).toBe('> 99%');
		expect(above(1e-18, 'full')).toBe(`> 99.${Array(5).fill('999').join(T)}%`);
		expect(above(0.7)).toBe('> 30.00%');
		expect(above(0.70001)).toBe('> 29.99%');
		expect(above(0.999999)).toBe('> 0%');
		const below = (p: number, precision: Precision = 2) =>
			text({ p, q: 1 - p, exact: null, bound: 'below' }, precision);
		expect(below(1e-18)).toBe('< 0.01%');
		expect(below(0.02605)).toBe('< 2.61%');
		expect(below(0.02605, 0)).toBe('< 3%');
		expect(below(0.70001)).toBe('< 70.01%');
		expect(below(1 - 1e-9)).toBe('< 100%');
		expect(
			formatProb({ p: 0.97, q: 0.03, exact: null, bound: 'above' }, 2, {
				possibleFrom: 7,
				guaranteedFrom: Infinity,
				end: 10000
			})
		).toEqual({
			text: '> 97.00%',
			badge: null,
			detail: 'Never guaranteed. Not worked out past 10,000 pulls'
		});
	});

	it('number helpers', () => {
		expect(sci(3.14e19, 2)).toBe('3.1 × 10¹⁹');
		expect(sci(4.2e-10, 2)).toBe('4.2 × 10⁻¹⁰');
	});

	it('says "1 in X" in words, never in scientific notation', () => {
		const cases: [number, string][] = [
			[1 / 2400.4, '2,400'],
			[1 / 999_999.4, '999,999'],
			[1 / 999_999.6, '1 million'],
			[1 / 1.23e6, '1.2 million'],
			[8.1e-11, '12 billion'],
			[1 / 1.3e11, '130 billion'],
			[1 / 9.96e11, '1 trillion'], // rounds up into the next name
			[1e-33, '1 decillion'],
			[1 / 4.5e35, '450 decillion'],
			// Past the decillions, the names stack.
			[1 / 3.1e36, '3.1 thousand decillion'],
			[1e-40, '10 million decillion'],
			[1e-66, '1 decillion decillion'],
			[1e-69, '1 thousand decillion decillion'],
			// 1/p overflows for a subnormal p.
			[1e-310, '10 trillion' + ' decillion'.repeat(9)],
			[Number.MIN_VALUE, '200 septillion' + ' decillion'.repeat(9)]
		];
		for (const [p, words] of cases) expect(oneIn(p), String(p)).toBe(words);
	});
});
