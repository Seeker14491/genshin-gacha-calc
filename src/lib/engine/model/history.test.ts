import { describe, expect, it } from 'vitest';
import { formatProb } from '../format';
import { counterPrior } from './character';
import {
	asksBeforeV5,
	counterOdds,
	counterProb,
	evidenceStart,
	replayHistory,
	type FiveStarResult,
	type HistoryReplay
} from './history';
import { DEFAULT_COUNTER2_WIN, RADIANCE } from './params';

const KINDS: FiveStarResult[] = ['featured', 'lost', 'radiance'];

/** Replays results given oldest first, as every 5★ since 5.0. */
const v5 = (...r: FiveStarResult[]) => replayHistory([...r].reverse(), { sinceV5: true });
/** The same after a 50/50 lost before 5.0, whose guarantee carried over. */
const v5g = (...r: FiveStarResult[]) =>
	replayHistory([...r].reverse(), { sinceV5: true, lostBeforeV5: true });
const ends = (h: HistoryReplay) => [h.counters, h.guaranteed, h.warnings];
const end = (...r: FiveStarResult[]) => ends(v5(...r));
/** Replays results given oldest first, from an unknown start. */
const recent = (...r: FiveStarResult[]) => replayHistory([...r].reverse());

/** The states (counter, guaranteed) before each of `chrono` and after it, from one exact state;
 * null if a step is impossible from it. */
function trace(c: number, g: boolean, chrono: FiveStarResult[]): [number, boolean][] | null {
	const out: [number, boolean][] = [[c, g]];
	for (const r of chrono) {
		if (g) {
			if (r !== 'featured') return null;
			g = false;
		} else if (c === 3 && r !== 'radiance') return null;
		else if (r === 'featured') c = Math.max(c - 1, 0);
		else if (r === 'lost') [c, g] = [c + 1, true];
		else c = 1;
		out.push([c, g]);
	}
	return out;
}
const exact = (c: number, g: boolean, chrono: FiveStarResult[]) =>
	trace(c, g, chrono)?.at(-1)?.[0] ?? null;

/** Every state a player can be in since 5.0: a guarantee comes with counter 1 or more. */
const REACHABLE = [0, 1, 2, 3]
	.flatMap((c) => [false, true].map((g) => [c, g] as const))
	.filter(([c, g]) => !(g && c === 0));

/** Every sequence of results up to `maxLength` long. */
function sequences(maxLength: number): FiveStarResult[][] {
	const out: FiveStarResult[][] = [[]];
	for (let i = 0; i < out.length; i++) {
		if (out[i].length < maxLength) for (const k of KINDS) out.push([...out[i], k]);
	}
	return out;
}

describe('counter helper: every 5★ since 5.0 (PLAN.md §1.2)', () => {
	it('starts at counter 1, guaranteed only after a 50/50 lost before 5.0', () => {
		expect(end()).toEqual([[1], false, 0]);
		expect(ends(v5g())).toEqual([[1], true, 0]);
	});

	it('win −1 (floor 0), loss +1 with a guarantee, guaranteed keeps the counter, Radiance resets to 1', () => {
		expect(end('featured')).toEqual([[0], false, 0]);
		expect(end('featured', 'featured')).toEqual([[0], false, 0]);
		expect(end('lost')).toEqual([[2], true, 0]);
		expect(end('lost', 'featured')).toEqual([[2], false, 0]);
		expect(end('lost', 'featured', 'lost', 'featured')).toEqual([[3], false, 0]);
		expect(end('lost', 'featured', 'radiance')).toEqual([[1], false, 0]);
		expect(end('featured', 'radiance')).toEqual([[1], false, 0]); // rare (0.018%) but possible
	});

	it('takes a first featured 5★ as guaranteed after a 50/50 lost before 5.0', () => {
		expect(ends(v5g('featured'))).toEqual([[1], false, 0]);
		expect(v5g('featured').steps[0].kind).toBe('guaranteed');
		expect(v5('featured').steps[0].kind).toBe('won');
		for (const r of ['lost', 'radiance'] as FiveStarResult[]) {
			expect(ends(v5g(r))).toEqual([[1], false, 1]);
		}
		// Not knowing leaves both.
		const either = (...r: FiveStarResult[]) =>
			replayHistory([...r].reverse(), { sinceV5: true, lostBeforeV5: null });
		expect(ends(either())).toEqual([[1], null, 0]);
		expect(ends(either('featured'))).toEqual([[0, 1], false, 0]);
		expect(either('featured').steps[0].kind).toBeNull();
		expect(ends(either('lost'))).toEqual([[2], true, 0]);
	});

	it('counter 3 always ends in Radiance', () => {
		const at3: FiveStarResult[] = ['lost', 'featured', 'lost', 'featured'];
		expect(end(...at3, 'radiance')).toEqual([[1], false, 0]);
		const lost = v5(...at3, 'lost');
		expect(ends(lost)).toEqual([[1], false, 1]);
		expect(lost.steps[0].warning).toMatch(/cannot be lost/);
		const featured = v5(...at3, 'featured');
		expect(ends(featured)).toEqual([[1], false, 1]);
		expect(featured.steps[0].warning).toMatch(/every 50\/50 ends in Capturing Radiance/);
	});

	it('after a loss, reads anything but a featured 5★ as one, with a warning', () => {
		for (const r of ['lost', 'radiance'] as FiveStarResult[]) {
			expect(end('lost', r)).toEqual([[2], false, 1]);
		}
		expect(v5('lost', 'lost').steps[0].warning).toMatch(/cannot be lost/);
	});

	it('a guarantee never comes with counter 0', () => {
		const results: FiveStarResult[] = ['featured', 'lost', 'featured', 'featured', 'featured'];
		for (const s of v5(...results, 'lost').steps) {
			if (s.guaranteed) expect(Math.min(...s.counters)).toBeGreaterThan(0);
		}
	});

	it('matches the exact replay from counter 1, guaranteed or not', () => {
		for (const s of sequences(7)) {
			for (const g of [false, true]) {
				const want = exact(1, g, s);
				if (want === null) continue;
				const got = g ? v5g(...s) : v5(...s);
				expect([got.counters, got.warnings], s.join(' ')).toEqual([[want], 0]);
				expect(got.guaranteed).toBe(s.length ? s.at(-1) === 'lost' : g);
			}
		}
	});
});

describe('counter helper: only the latest 5★s', () => {
	it('knows nothing from nothing', () => {
		expect(recent()).toMatchObject({ counters: [0, 1, 2, 3], guaranteed: null, warnings: 0 });
	});

	it('settles on a Radiance, two 50/50 wins in a row or three losses in a row', () => {
		expect(recent('radiance').counters).toEqual([1]);
		// A featured 5★ after another one won its 50/50, so three in a row hold two wins in a row.
		expect(recent('featured', 'featured').counters).toEqual([0, 1]);
		expect(recent('featured', 'featured', 'featured').counters).toEqual([0]);
		const losses: FiveStarResult[] = ['lost', 'featured', 'lost', 'featured', 'lost'];
		expect(recent(...losses)).toMatchObject({ counters: [3], guaranteed: true });
	});

	it('can stay open indefinitely while wins and losses alternate', () => {
		const alt: FiveStarResult[] = ['featured', 'lost', 'featured', 'featured', 'lost', 'featured'];
		expect(recent(...alt, 'featured').counters).toEqual([0, 1]);
		expect(recent(...alt, 'featured', 'lost').counters).toEqual([1, 2]);
	});

	it('tells a won 50/50 from a guaranteed 5★ by the one before it', () => {
		const kinds = (...r: FiveStarResult[]) =>
			recent(...r)
				.steps.map((s) => s.kind)
				.reverse();
		expect(kinds('featured')).toEqual([null]);
		expect(kinds('lost', 'featured', 'featured')).toEqual([null, 'guaranteed', 'won']);
		expect(kinds('radiance', 'featured')).toEqual([null, 'won']);
		// The oldest featured 5★ could be either.
		expect(recent('featured')).toMatchObject({ counters: [0, 1, 2, 3], guaranteed: false });
	});

	it('is exactly the set of counters some reachable start leads to, after every step', () => {
		for (const s of sequences(7)) {
			const paths = REACHABLE.map(([c, g]) => trace(c, g, s)).filter((p) => p !== null);
			const want = [...new Set(paths.map((p) => p.at(-1)![0]))].sort();
			const got = recent(...s);
			if (!want.length) {
				expect(got.warnings, s.join(' ')).toBeGreaterThan(0);
				continue;
			}
			expect(got.counters, s.join(' ')).toEqual(want);
			expect(got.warnings).toBe(0);
			expect(got.guaranteed).toBe(s.length ? s.at(-1) === 'lost' : null);
			// A featured 5★ is guaranteed when every start that fits had a guarantee before it.
			if (s.at(-1) === 'featured') {
				const held = new Set(paths.map((p) => p.at(-2)![1]));
				expect(got.steps[0].kind, s.join(' ')).toBe(
					held.size === 2 ? null : held.has(true) ? 'guaranteed' : 'won'
				);
			}
			// Each step shows the replay up to it (steps are newest first).
			got.steps.forEach((step, i) =>
				expect(step.counters).toEqual(recent(...s.slice(0, s.length - i)).counters)
			);
		}
	});

	it('once settled, earlier 5★s that fit change nothing', () => {
		for (const s of sequences(6)) {
			const now = recent(...s);
			if (now.counters.length !== 1 || now.warnings) continue;
			for (const k of KINDS) {
				const longer = recent(k, ...s);
				if (!longer.warnings) expect(longer.counters).toEqual(now.counters);
			}
		}
	});
});

/** The state before a 5★ (index g·4 + c) after many 5★s from 5.0, by power iteration. */
function longRunStates(w2: number): number[] {
	const r = [RADIANCE.baseRate, RADIANCE.baseRate, 2 * w2 - 1, 1];
	let s = [0, 1, 0, 0, 0, 0, 0, 0];
	for (let k = 0; k < 5000; k++) {
		const t = [0, 0, 0, 0, 0, 0, 0, 0];
		for (let c = 0; c < 4; c++) {
			t[c] += s[4 + c];
			if (c === 3) t[1] += s[3];
			else {
				t[Math.max(c - 1, 0)] += 0.5 * s[c];
				t[1] += 0.5 * r[c] * s[c];
				t[4 + c + 1] += 0.5 * (1 - r[c]) * s[c];
			}
		}
		s = t;
	}
	return s;
}

/**
 * Bayes' rule by path enumeration: each long-run start state, weighted by the chance of `chrono`
 * from it, ends at one counter. Null when no start can give the results.
 */
function bayes(chrono: FiveStarResult[], w2: number): number[] | null {
	const r = [RADIANCE.baseRate, RADIANCE.baseRate, 2 * w2 - 1, 1];
	const post = [0, 0, 0, 0];
	longRunStates(w2).forEach((p, i) => {
		let [c, g, w] = [i % 4, i >= 4, p];
		for (const x of chrono) {
			if (g) [w, g] = [w * +(x === 'featured'), false];
			else if (c === 3) [w, c] = [w * +(x === 'radiance'), 1];
			else if (x === 'featured') [w, c] = [w * 0.5, Math.max(c - 1, 0)];
			else if (x === 'radiance') [w, c] = [w * 0.5 * r[c], 1];
			else [w, c, g] = [w * 0.5 * (1 - r[c]), c + 1, true];
		}
		post[c] += w;
	});
	const total = post.reduce((a, b) => a + b, 0);
	return total > 0 ? post.map((x) => x / total) : null;
}

describe('counter helper: the odds of each counter', () => {
	const SETTINGS = [DEFAULT_COUNTER2_WIN, 0.5, 0.75, 1];

	it('follow Bayes’ rule from the long run, for every sequence of up to six results', () => {
		for (const w2 of SETTINGS) {
			for (const s of sequences(6)) {
				const want = bayes(s, w2);
				const got = replayHistory([...s].reverse(), { counter2Win: w2 });
				const label = `${w2} ${s.join(' ')}`;
				if (!want) {
					expect(got.warnings, label).toBeGreaterThan(0);
					expect(counterOdds([...s].reverse(), w2, s.at(-1) === 'lost')).toBeNull();
					continue;
				}
				expect(got.warnings, label).toBe(0);
				got.odds.forEach((x, c) => expect(x, label).toBeCloseTo(want[c], 12));
				expect(got.counters).toEqual([0, 1, 2, 3].filter((c) => want[c] > 0));
				const odds = counterOdds([...s].reverse(), w2, s.length ? s.at(-1) === 'lost' : false);
				if (s.length) odds!.forEach((x, c) => expect(x).toBeCloseTo(got.odds[c], 15));
			}
		}
	});

	it('with no results are the Unknown prior', () => {
		for (const w2 of SETTINGS) {
			for (const g of [false, true]) {
				const odds = counterOdds([], w2, g)!;
				counterPrior(w2, g).forEach((x, c) => expect(odds[c]).toBeCloseTo(x, 12));
			}
		}
	});

	it('need the guarantee that the latest result leaves', () => {
		expect(counterOdds(['lost', 'featured'], DEFAULT_COUNTER2_WIN, true)).not.toBeNull();
		expect(counterOdds(['lost', 'featured'], DEFAULT_COUNTER2_WIN, false)).toBeNull();
		expect(counterOdds(['featured'], DEFAULT_COUNTER2_WIN, true)).toBeNull();
		expect(counterOdds(['lost', 'lost'], DEFAULT_COUNTER2_WIN, true)).toBeNull(); // impossible
	});

	it('weigh a win before a loss toward counter 1', () => {
		// Featured twice, then lost: the second won its 50/50, leaving 0 or 1 before the loss, so 1
		// or 2 now. Counters 0 and 1 are most of the odds after a featured 5★, and both leave 0
		// after a win; only counter 2 leaves 1.
		const { odds, counters } = recent('featured', 'featured', 'lost');
		expect(counters).toEqual([1, 2]);
		expect(odds[1]).toBeGreaterThan(0.7);
		expect(odds[1] + odds[2]).toBeCloseTo(1, 12);
	});

	it('follow the counter-2 setting at its extremes', () => {
		// At 100% a loss at counter 2 is impossible, so two losses in a row leave 2, not 2 or 3.
		expect(recent('lost', 'featured', 'lost').counters).toEqual([2, 3]);
		const sure = replayHistory(['lost', 'featured', 'lost'], { counter2Win: 1 });
		expect([sure.counters, sure.warnings]).toEqual([[2], 0]);
		// At 50% Radiance can't trigger at counter 2.
		const none = replayHistory(['radiance', 'featured', 'lost'], {
			sinceV5: true,
			counter2Win: 0.5
		});
		expect([none.counters, none.warnings]).toEqual([[1], 1]);
		expect(none.steps[0].warning).toMatch(/cannot trigger/);
		// At 100% a would-be loss at counter 2 turns into Radiance, but a 50/50 can still be won.
		const v5sure = { sinceV5: true, counter2Win: 1 };
		const radiance = replayHistory(['lost', 'featured', 'lost'], v5sure);
		expect(ends(radiance)).toEqual([[1], false, 1]);
		expect(radiance.steps[0].warning).toBe(
			'At counter 2, with its 50/50 win chance at 100%, a 50/50 cannot be lost: Capturing Radiance replaces every would-be loss. Counted as Radiance.'
		);
		expect(ends(replayHistory(['featured', 'featured', 'lost'], v5sure))).toEqual([[1], false, 0]);
	});

	it('show 0% or 100% only when one counter is left', () => {
		const shown = (w: number, c: number) =>
			formatProb(
				counterProb(replayHistory(['lost', 'featured', 'lost'], { counter2Win: w }).odds, c),
				1
			).text;
		// 99.98% / 0.02%
		expect([shown(0.9999, 2), shown(0.9999, 3)]).toEqual(['> 99.9%', '< 0.1%']);
		expect([shown(1, 2), shown(1, 3)]).toEqual(['100%', '0%']);
	});
});

describe('counter helper: the start of 5★s kept as a counter', () => {
	it('asks about the guarantee before 5.0 only when the first 5★ since leaves it open', () => {
		expect(asksBeforeV5([])).toBe(true);
		expect(asksBeforeV5(['lost', 'featured'])).toBe(true);
		expect(asksBeforeV5(['featured', 'lost'])).toBe(false);
		expect(asksBeforeV5(['featured', 'radiance'])).toBe(false);
	});

	it('takes the answer only where it is asked, and needs it there', () => {
		const lost = { sinceV5: true, lostBeforeV5: true };
		expect(evidenceStart(['featured'], {})).toEqual({ sinceV5: false, lostBeforeV5: false });
		expect(evidenceStart(['featured'], { lostBeforeV5: true })).toEqual({
			sinceV5: false,
			lostBeforeV5: false
		});
		expect(evidenceStart(['featured'], lost)).toEqual(lost);
		expect(evidenceStart(['radiance'], lost)).toEqual({ sinceV5: true, lostBeforeV5: false });
		expect(evidenceStart(['featured'], { sinceV5: true })).toBeNull();
		expect(evidenceStart([], { sinceV5: true })).toBeNull();
	});
});

describe('counter helper: what an open list can take (the add row disables the rest)', () => {
	const SETTINGS = [DEFAULT_COUNTER2_WIN, 0.5, 0.75, 1];
	/** Oldest first; open: possible, and more than one counter left. */
	const isOpen = (s: FiveStarResult[], w2: number) => {
		const h = replayHistory([...s].reverse(), { counter2Win: w2 });
		return !h.warnings && h.counters.length > 1;
	};

	it('any earlier 5★ but a loss right before a loss or a Radiance', () => {
		for (const w2 of SETTINGS) {
			for (const s of sequences(6)) {
				if (!isOpen(s, w2)) continue;
				for (const k of KINDS) {
					const longer = replayHistory([...s].reverse().concat(k), { counter2Win: w2 });
					expect(longer.warnings > 0, `${w2}: ${k} before ${s.join(' ')}`).toBe(
						k === 'lost' && (s[0] === 'lost' || s[0] === 'radiance')
					);
				}
			}
		}
	});

	it('going back to 5.0, whichever the last 5★ before it was', () => {
		for (const w2 of SETTINGS) {
			for (const s of sequences(6)) {
				if (!isOpen(s, w2)) continue;
				// A guarantee from before 5.0 only comes into it when the first 5★ since is featured.
				for (const lostBeforeV5 of s.length && s[0] !== 'featured' ? [false] : [false, true]) {
					const h = replayHistory([...s].reverse(), {
						sinceV5: true,
						lostBeforeV5,
						counter2Win: w2
					});
					expect(h.warnings, `${w2} ${lostBeforeV5}: ${s.join(' ')}`).toBe(0);
				}
			}
		}
	});
});
