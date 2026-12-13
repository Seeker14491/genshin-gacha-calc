import { describe, expect, it } from 'vitest';
import { pointMass, total, type Dist } from '../dist/pmf';
import {
	copyTier,
	fiveStarPullLoss,
	fourStarRates,
	fourStarRefundShare,
	FourStarRefunds,
	maxedCount,
	FiveStarPool,
	freshTrio,
	stationary4,
	TAIL,
	trioStatesFor,
	type FourStarSpec
} from './starglitter';
import {
	fourStarOracle,
	fourStarOracleChronicled,
	fourStarOracleMaxed,
	fourStarWalk,
	type TrioStart
} from '../testing/fourstar';
import { eventPool4, eventPools, STARGLITTER } from './params';

/** The default 4★ characters of an Event banner's non-featured drops. */
const OFF = eventPools().offBanner4;
const pool4 = (banner: 'character' | 'weapon') => eventPool4(eventPools(), banner);

const at = (d: Dist, x: number) =>
	x >= d.start && x < d.start + d.p.length ? d.p[x - d.start] : 0;
const meanOf = (d: Dist) => d.p.reduce((s, p, i) => s + (d.start + i) * p, 0);

/** Q_L for a stream from the specified start (stationary by default). */
function refundsAfter(spec: Omit<FourStarSpec, 'poolDropsBefore'>, L: number): Dist {
	const q = new FourStarRefunds({ ...spec, poolDropsBefore: 0 });
	for (let i = 0; i < L; i++) q.next();
	return q.next();
}

const dense = (d: Dist) => Float64Array.from({ length: d.start + d.p.length }, (_, x) => at(d, x));

/**
 * After L pulls the tail cuts (§2.8) leave no entry low by more than 2L · TAIL, and none high;
 * entries well above that agree to rounding. Checked over the whole range, so entries cut count too.
 */
function expectMatches(d: Dist, exact: Float64Array, L: number, what: string) {
	const top = Math.max(...exact);
	exact.forEach((x, i) => {
		const diff = at(d, i) - x;
		expect(-diff, `${what}, ${i} Starglitter`).toBeLessThanOrEqual(2 * L * TAIL + 1e-12 * x);
		expect(diff, `${what}, ${i} Starglitter`).toBeLessThanOrEqual(1e-12 * x);
		if (x >= 1e-12 * top)
			expect(Math.abs(diff) / x, `${what}, ${i} Starglitter`).toBeLessThan(1e-9);
	});
	expect(d.start + d.p.length).toBeLessThanOrEqual(exact.length);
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
		const out = new FiveStarPool(1, 8).refundsOfNext(pointMass(0), 3);
		expect(out.map((d, l) => at(d, 25 * l))).toEqual([1, 1, 1, 1]);
	});

	it('pays 0 for a new character, then 10 for a repeat (t = 0)', () => {
		const s = new FiveStarPool(0, 8);
		const two = s.refundsOfNext(pointMass(0), 2)[2];
		expect(at(two, 0)).toBeCloseTo(7 / 8, 15);
		expect(at(two, 10)).toBeCloseTo(1 / 8, 15);
		const second = s.nextRefund(pointMass(0), 1);
		expect(at(second, 0)).toBeCloseTo(7 / 8, 15);
		expect(at(second, 10)).toBeCloseTo(1 / 8, 15);
	});

	it('pays 25 for the copy beyond C6, including across earlier losses', () => {
		// Eight losses on one character: 0, then 10 six times, then 25.
		const eight = new FiveStarPool(0, 8).refundsOfNext(pointMass(0), 8)[8];
		expect(at(eight, 6 * 10 + 25)).toBeCloseTo((1 / 8) ** 7, 18);
		expect(total(eight)).toBeCloseTo(1, 12);
		// The same with the first three losses before the objective: 10 four times, then 25.
		const split = new FiveStarPool(0, 8).refundsOfNext(pointMass(3), 5)[5];
		expect(at(split, 4 * 10 + 25)).toBeCloseTo((1 / 8) ** 7, 18);
	});

	it("takes any pool size: a Chronicled Wish's other 5★ characters", () => {
		// 4 others (a wish of 5), one maxed at t = 0.25: a miss pays 25 with 1/4, else 0 (new).
		const s = new FiveStarPool(0.25, 4);
		expect(s.maxed).toBe(1);
		const [, one, two] = s.refundsOfNext(pointMass(0), 2);
		expect([at(one, 0), at(one, 25)]).toEqual([3 / 4, 1 / 4]);
		// Two misses: two new (3/4 · 2/4), a repeat (3/4 · 1/4), or 25 with one or both.
		expect(at(two, 0)).toBeCloseTo(6 / 16, 15);
		expect(at(two, 10)).toBeCloseTo(3 / 16, 15);
		expect(at(two, 25)).toBeCloseTo(6 / 16, 15);
		expect(at(two, 50)).toBeCloseTo(1 / 16, 15);
	});
});

describe('4★ refunds', () => {
	it('matches the full refund mean at every slider step and for custom pools', () => {
		for (const [banner, pool, pulls] of [
			['character', OFF, 90],
			['weapon', pool4('weapon'), 90],
			['chronicled', 4, 90],
			['character', 37, 11],
			['weapon', 99, 17],
			['chronicled', 99, 10]
		] as const) {
			for (let i = 0; i <= 100; i++) {
				const t = i / 100;
				const full =
					meanOf(refundsAfter({ banner, t, pool }, pulls)) / (STARGLITTER.perFate * pulls);
				expect(fourStarRefundShare(banner, t, pool, pulls)).toBeCloseTo(full, 13);
			}
		}
		expect(() => fourStarRefundShare('character', NaN, OFF)).toThrow();
	});

	it('pays each featured character by the actual level and counts later duplicates', () => {
		// Hard pity with a guarantee. The first drop must be one of the three.
		const start = new Float64Array(22);
		start[9 * 2 + 1] = 1;
		const spec = { banner: 'character', t: 1, pool: OFF, start } as const;
		const first = refundsAfter({ ...spec, featured4: [-1, 2, 6] }, 1);
		for (const sg of [0, 2, 5]) expect(at(first, sg)).toBeCloseTo(1 / 3, 14);
		// C5 pays two on reaching C6. Only another copy of that same character pays five.
		const second = refundsAfter({ ...spec, t: 0, featured4: [5, 5, 5] }, 2);
		expect(at(second, 7)).toBeCloseTo((0.051 * 0.5) / 3, 14);
		const a = refundsAfter({ ...spec, featured4: [0, 6, 5] }, 80);
		const b = refundsAfter({ ...spec, featured4: [6, 5, 0] }, 80);
		expect(dense(a)).toEqual(dense(b));
	});

	it('includes actual levels in the weapon banner character pool', () => {
		const start = new Float64Array(20);
		start[8 * 2] = 1;
		const pool = pool4('weapon');
		const spec = { banner: 'weapon', t: 0, pool, start } as const;
		const d = refundsAfter({ ...spec, featured4: [-1, 0, 6] }, 1);
		const newOnly = refundsAfter(spec, 1);
		expect(at(d, 5)).toBeCloseTo(at(newOnly, 0) / pool, 14);
		expect(at(d, 2) - at(newOnly, 2)).toBeCloseTo(at(newOnly, 0) / pool, 14);
	});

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
			const q = new FourStarRefunds({ banner, t: 1, poolDropsBefore: 0, pool: pool4(banner) });
			for (let L = 0; L < 400; L++) q.next();
			const d = q.next();
			expect(total(d)).toBeCloseTo(1, 12);
			expect(meanOf(d) / 400).toBeCloseTo(rate, 3);
		}
	});

	it('rejects a slider value outside [0, 1] instead of building a huge table', () => {
		for (const t of [-1000, 1.5, NaN])
			expect(
				() => new FourStarRefunds({ banner: 'chronicled', t, poolDropsBefore: 0, pool: 4 })
			).toThrow();
	});

	it("counts the current trio's character-banner copies on the weapon banner", () => {
		// After a C6 objective's ~30 featured drops (~10 copies each, 87% past C6) the trio pays about
		// 4.6 on the weapon banner rather than 0: 3/49 of its 2.7 character drops per 100 pulls, +0.77.
		const mean = (trioDropsBefore: number) =>
			meanOf(refundsAfter({ banner: 'weapon', t: 0, pool: pool4('weapon'), trioDropsBefore }, 100));
		expect(mean(30) - mean(0)).toBeGreaterThan(0.72);
		expect(mean(30) - mean(0)).toBeLessThan(0.82);
		// The character banner's off-banner pool holds no trio member.
		const char = (trioDropsBefore: number) =>
			meanOf(refundsAfter({ banner: 'character', t: 0, pool: OFF, trioDropsBefore }, 100));
		expect(char(30)).toBe(char(0));
	});

	it('pays featured characters 0 only once each (t = 0)', () => {
		// With every drop featured or not, three new trio characters at most pay 0; so within 30
		// pulls the refund is at least 2 per featured drop beyond the third.
		const q = new FourStarRefunds({ banner: 'character', t: 0, poolDropsBefore: 0, pool: OFF });
		for (let L = 0; L < 30; L++) q.next();
		expect(meanOf(q.next())).toBeCloseTo(3.64, 1);
	});

	it('matches a pull-by-pull walk over every trio copy (the trio is exact)', () => {
		// Long enough for trio characters to reach C6 (a few percent for the one unmaxed one at t = 0.5).
		for (const [banner, t, L, pool] of [
			['character', 0, 45, OFF],
			['character', 0.25, 60, OFF],
			['character', 0.5, 110, OFF],
			['weapon', 0, 100, pool4('weapon')],
			['character', 0, 45, 37],
			['weapon', 0.5, 100, 60]
		] as const) {
			const d = refundsAfter({ banner, t, pool }, L);
			const what = `${banner}, t = ${t}, ${pool} off-banner`;
			expectMatches(d, fourStarOracle(banner, t, L, pool), L, what);
		}
	});

	it('starts from a trio already owned, and follows its state (PLAN.md §1.7)', () => {
		// A linked objective's trio, as a mix of states; some members past C6 already.
		for (const [t, L, start] of [
			[
				0,
				45,
				[
					{ copies: [0, 1, 3], p: 0.5 },
					{ copies: [2, 7, 2], p: 0.3 },
					{ copies: [0, 0, 0], p: 0.2 }
				]
			],
			[0.25, 60, [{ copies: [6, 1], p: 1 }]],
			[
				0.5,
				110,
				[
					{ copies: [5], p: 0.75 },
					{ copies: [0], p: 0.25 }
				]
			]
		] as [number, number, TrioStart[]][]) {
			const states = trioStatesFor(t);
			const index = new Map(states.map((s, i) => [s.join(), i]));
			const trioStart = new Float64Array(states.length);
			for (const x of start)
				trioStart[index.get([...x.copies].sort((a, b) => a - b).join())!] += x.p;
			const q = new FourStarRefunds({
				banner: 'character',
				t,
				pool: OFF,
				poolDropsBefore: 0,
				trioStart
			});
			for (let i = 0; i < L; i++) q.next();
			const d = q.next();
			const exact = fourStarWalk('character', t, L, OFF, start);
			const what = `t = ${t}, from ${JSON.stringify(start)}`;
			expectMatches(d, exact.refund, L, what);
			const trio = q.trioAfter(q.lastCounts);
			expect(
				trio.reduce((a, b) => a + b, 0),
				what
			).toBeCloseTo(1, 12);
			states.forEach((s, i) =>
				expect(trio[i], `${what}: ${s}`).toBeCloseTo(exact.trio.get(s.join()) ?? 0, 12)
			);
		}
	});

	it('streams a fresh trio start as the default stream', () => {
		for (const t of [0, 0.5]) {
			const spec = { banner: 'character', t, pool: OFF } as const;
			const fresh = refundsAfter({ ...spec, trioStart: freshTrio(t) }, 80);
			expect(dense(fresh)).toEqual(dense(refundsAfter(spec, 80)));
		}
	});

	it('matches a pull-by-pull walk over every list copy on the Chronicled Wish (exact)', () => {
		// Long enough for list characters to pass C6 (the 5-Starglitter tier) on short lists.
		for (const [size, t, L] of [
			[1, 0, 220],
			[2, 0, 160],
			[3, 0, 90],
			[4, 0, 60],
			[4, 0.25, 90],
			[5, 0.5, 70],
			[4, 1, 120]
		] as const) {
			const d = refundsAfter({ banner: 'chronicled', t, pool: size }, L);
			const exact = fourStarOracleChronicled(size, t, L);
			expectMatches(d, exact, L, `Chronicled, ${size} characters, t = ${t}`);
		}
	});

	it('pays a Chronicled list character 0 only once (t = 0)', () => {
		// 1 4★ character on the wish: its first copy pays 0, every later 4★ pays 2 up to C6.
		const d = refundsAfter({ banner: 'chronicled', t: 0, pool: 1 }, 30);
		const rates = fourStarRates('chronicled');
		expect(rates.all).toBeCloseTo(0.1306, 3);
		expect(rates.featured).toBe(0);
		expect(meanOf(d)).toBeLessThan(2 * rates.all * 30);
		expect(meanOf(d)).toBeGreaterThan(2 * rates.all * 30 - 2);
	});

	it('stays within the tail cuts over long runs', () => {
		// As long as the longest objective needs (~1,500 pulls for R5/R5), where the cuts add up most.
		// At t = 1 every 4★ pays by its type, so a walk over pity and the guarantee is exact. Elsewhere
		// the reference is the stream uncut (only zeros dropped), which the oracle above checks.
		const L = 1500;
		for (const banner of ['character', 'weapon', 'chronicled'] as const) {
			const d = refundsAfter({ banner, t: 1, pool: 13 }, L);
			expectMatches(d, fourStarOracleMaxed(banner, L), L, `${banner}, t = 1`);
		}
		// A long list cuts in more layers; uncut, its table is slow past a few hundred list drops.
		for (const [pool, pulls] of [
			[4, L],
			[50, 600]
		] as const) {
			const spec = { banner: 'chronicled', t: 0, pool } as const;
			const uncut = dense(refundsAfter({ ...spec, tail: 0 }, pulls));
			const what = `Chronicled, ${pool} characters, t = 0`;
			expectMatches(refundsAfter(spec, pulls), uncut, pulls, what);
		}
		for (const [banner, t] of [
			['weapon', 0],
			['character', 0],
			['character', 0.5]
		] as const) {
			const pool = pool4(banner);
			const uncut = dense(refundsAfter({ banner, t, pool, tail: 0 }, L));
			expectMatches(refundsAfter({ banner, t, pool }, L), uncut, L, `${banner}, t = ${t}`);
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
