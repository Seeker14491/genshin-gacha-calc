// The "Calculate my counter" helper (PLAN.md §1.2): work out the Radiance counter from a player's
// latest Character Event 5★ results, entered newest first, through the outcome chain:
//
// - 50/50 won (½): counter − 1 (not below 0)
// - 50/50 lost (½·(1 − r_c)): counter + 1, next 5★ guaranteed featured
// - guaranteed featured: counter unchanged
// - Capturing Radiance (½·r_c, a would-be loss turned featured): counter reset to 1; certain at 3
//
// The player enters each 5★ as featured, lost or Capturing Radiance. A featured one is guaranteed
// right after a loss and a won 50/50 otherwise, so the 5★ before it tells which; before the oldest
// both are possible.
//
// The results needn't go back to 5.0 (2024-08-28), where the counter started at 1 and a guarantee
// from a 50/50 lost before it carried over. Before the oldest one entered the state is unknown and
// follows the chain's long run, the prior of an Unknown counter. Each result then weighs every
// state by how likely it made that result (Bayes' rule), which leaves the odds of each counter
// now. A few 5★s often narrow them to one counter: a Radiance always leaves 1, two 50/50 wins in a
// row 0 and three losses in a row 3. Once one is left, earlier results can't change it.
//
// Impossible steps get a warning and are replayed as the nearest possible result, so one typo
// doesn't hide the rest of the sequence. Odds for the engine (`counterOdds`) need a sequence
// without them.
import type { Prob } from '../dist/prob';
import { DEFAULT_COUNTER2_WIN, RADIANCE } from './params';
import { counterPrior, radianceRates, type Counter, type RadianceRates } from './character';

export type FiveStarResult = 'featured' | 'lost' | 'radiance';

export const FIVE_STAR_RESULTS: readonly FiveStarResult[] = ['featured', 'lost', 'radiance'];

/** Most results the helper takes. */
export const MAX_HISTORY = 200;

/** P(counter = 0, 1, 2, 3). */
export type CounterOdds = readonly [number, number, number, number];

export interface HistoryStep {
	result: FiveStarResult;
	/** The counters possible after this 5★ (ascending), and whether the next one was guaranteed. */
	counters: Counter[];
	guaranteed: boolean;
	/** For a featured 5★, whether it was a won 50/50 or guaranteed; null when the 5★s before it
	 * leave both, or for another result. */
	kind: 'won' | 'guaranteed' | null;
	warning: string | null;
}

export interface HistoryReplay {
	/** In the order given, newest first. */
	steps: HistoryStep[];
	/** The odds of each counter now, and the counters with odds above 0 (one when settled). */
	odds: CounterOdds;
	counters: Counter[];
	/** Next 5★ guaranteed featured; null when nothing is known (no results, start unknown). */
	guaranteed: boolean | null;
	/** Number of steps with a warning. */
	warnings: number;
}

export interface ReplayOptions {
	/** The results are every one since 5.0: the oldest starts from counter 1. */
	sinceV5?: boolean;
	/** With `sinceV5`: the last 5★ before 5.0 was a lost 50/50, so the first one since was
	 * guaranteed. Null when not known: both starts, weighed equally, so only the possible
	 * counters mean anything. */
	lostBeforeV5?: boolean | null;
	counter2Win?: number;
}

export const HISTORY_START: Counter = RADIANCE.counterAtV5 as Counter;

/**
 * Back to 5.0, whether the 5★s leave open that a guarantee carried over from before it: the first
 * one since is featured, or there is none. A lost or Radiance first one shows there was none.
 */
export function asksBeforeV5(newestFirst: readonly FiveStarResult[]): boolean {
	return !newestFirst.length || newestFirst.at(-1) === 'featured';
}

/**
 * The replay start for 5★s kept as a plan's counter: from the long run, or back to 5.0 from
 * counter 1, guaranteed if the last 5★ before 5.0 was a lost 50/50. As in the helper, that answer
 * counts only where the 5★s leave it open; null when it is missing there.
 */
export function evidenceStart(
	newestFirst: readonly FiveStarResult[],
	given: { sinceV5?: boolean; lostBeforeV5?: boolean }
): { sinceV5: boolean; lostBeforeV5: boolean } | null {
	if (!given.sinceV5) return { sinceV5: false, lostBeforeV5: false };
	if (!asksBeforeV5(newestFirst)) return { sinceV5: true, lostBeforeV5: false };
	return typeof given.lostBeforeV5 === 'boolean'
		? { sinceV5: true, lostBeforeV5: given.lostBeforeV5 }
		: null;
}

/** "1", "1 or 2", "1, 2 or 3". */
export function formatCounters(counters: readonly (number | string)[]): string {
	return counters.length < 2
		? counters.join('')
		: `${counters.slice(0, -1).join(', ')} or ${counters.at(-1)}`;
}

/** Weights of the state before a 5★, at g·4 + c (g: the 5★ is guaranteed featured). */
type States = number[];

function normalized(s: States): States {
	const total = s.reduce((a, b) => a + b, 0);
	return s.map((x) => x / total);
}

/**
 * The state before a 5★ in the chain's long run: the Unknown prior at a 50/50 (`counterPrior`),
 * plus the guaranteed 5★ after each of its losses.
 */
function longRun(counter2Win: number, r: RadianceRates): States {
	const free = counterPrior(counter2Win, false);
	const s = [...free, 0, 0, 0, 0];
	for (let c = 0; c < RADIANCE.certainAt; c++) s[4 + c + 1] = free[c] * 0.5 * (1 - r[c]);
	return normalized(s);
}

/** The state at 5.0: counter 1, guaranteed if the last 5★ before it was a lost 50/50. */
function atV5(lostBefore: boolean | null): States {
	const s = [0, 0, 0, 0, 0, 0, 0, 0];
	if (lostBefore !== true) s[HISTORY_START] = 1;
	if (lostBefore !== false) s[4 + HISTORY_START] = 1;
	return normalized(s);
}

/** P(result, next state) summed over the states before it. */
function step(s: States, result: FiveStarResult, r: RadianceRates): States {
	const next = [0, 0, 0, 0, 0, 0, 0, 0];
	for (let c = 0; c < 4; c++) {
		const [free, held] = [s[c], s[4 + c]];
		if (result === 'featured') next[c] += held;
		if (c === RADIANCE.certainAt) {
			if (result === 'radiance') next[1] += free;
		} else if (result === 'featured') next[Math.max(c - 1, 0)] += 0.5 * free;
		else if (result === 'radiance') next[1] += 0.5 * r[c] * free;
		else next[4 + c + 1] += 0.5 * (1 - r[c]) * free;
	}
	return next;
}

/** How a featured 5★ came from the states before it: guaranteed, a won 50/50, or either. */
function featuredKind(s: States): HistoryStep['kind'] {
	const held = s.slice(4).some((x) => x > 0);
	const won = s.slice(0, RADIANCE.certainAt).some((x) => x > 0);
	return held && won ? null : held ? 'guaranteed' : 'won';
}

/** The nearest possible result when `result` is impossible from every state in `s`. */
function nearest(s: States, result: FiveStarResult): { replayed: FiveStarResult; warning: string } {
	const at = formatCounters([0, 1, 2, 3].filter((c) => s[c] > 0));
	if (!s.some((x, i) => i < 4 && x > 0)) {
		// After a loss only a guaranteed featured 5★ can follow.
		return {
			replayed: 'featured',
			warning:
				result === 'lost'
					? 'After a lost 50/50 the next 5★ is guaranteed featured, so it cannot be lost. Counted as featured.'
					: 'After a lost 50/50 the next 5★ is guaranteed featured, with no 50/50 for Capturing Radiance. Counted as featured.'
		};
	}
	if (result === 'radiance') {
		// Only at counter 2, with its win chance set to 50%.
		return {
			replayed: 'featured',
			warning: `At counter ${at}, with its 50/50 win chance at 50%, Capturing Radiance cannot trigger. Counted as a featured win.`
		};
	}
	// A loss is impossible only where Radiance takes every would-be loss: at counter 3, or at 2 with
	// its win chance at 100%. A featured 5★ only where Radiance takes every 50/50: at counter 3.
	return {
		replayed: 'radiance',
		warning:
			result === 'lost'
				? `At counter ${at}${s[2] > 0 ? ', with its 50/50 win chance at 100%,' : ''} a 50/50 cannot be lost: Capturing Radiance replaces every would-be loss. Counted as Radiance.`
				: `At counter ${at} every 50/50 ends in Capturing Radiance. Counted as Radiance.`
	};
}

function run(newestFirst: readonly FiveStarResult[], options: ReplayOptions) {
	const { sinceV5 = false, lostBeforeV5 = false, counter2Win = DEFAULT_COUNTER2_WIN } = options;
	const r = radianceRates(counter2Win);
	let s = sinceV5 ? atV5(lostBeforeV5) : longRun(counter2Win, r);
	let warnings = 0;
	const steps = [...newestFirst].reverse().map((result): HistoryStep => {
		let replayed = result;
		let warning: string | null = null;
		let next = step(s, result, r);
		// One fix is always enough; the loop only guards it.
		while (!next.some((x) => x > 0)) {
			const fix = nearest(s, replayed);
			warning ??= fix.warning;
			replayed = fix.replayed;
			next = step(s, replayed, r);
		}
		const kind = result === 'featured' && !warning ? featuredKind(s) : null;
		s = normalized(next);
		if (warning) warnings++;
		return {
			result,
			counters: possible(odds(s)),
			guaranteed: replayed === 'lost',
			kind,
			warning
		};
	});
	return { steps: steps.reverse(), states: s, warnings };
}

const odds = (s: States): CounterOdds => [s[0] + s[4], s[1] + s[5], s[2] + s[6], s[3] + s[7]];
const possible = (o: CounterOdds) => ([0, 1, 2, 3] as Counter[]).filter((c) => o[c] > 0);

/**
 * The odds of counter `c` as a `Prob` for `formatProb`, its complement summed from the other
 * counters. Zero odds are exact (they come from impossible steps), so 0% or 100% only when one
 * counter is left.
 */
export function counterProb(o: CounterOdds, c: number): Prob {
	const p = o[c];
	const q = o.reduce((sum, x, i) => (i === c ? sum : sum + x), 0);
	return { p, q, exact: p === 0 ? 'zero' : q === 0 ? 'one' : null };
}

/**
 * Replays `newestFirst`, the player's latest Character Event 5★ results, from the long run, or with
 * `sinceV5` from counter 1 (guaranteed with `lostBeforeV5`).
 */
export function replayHistory(
	newestFirst: readonly FiveStarResult[],
	options: ReplayOptions = {}
): HistoryReplay {
	const { steps, states, warnings } = run(newestFirst, options);
	const { sinceV5 = false, lostBeforeV5 = false } = options;
	const now = odds(states);
	return {
		steps,
		odds: now,
		counters: possible(now),
		guaranteed: steps.length ? steps[0].guaranteed : sinceV5 ? lostBeforeV5 : null,
		warnings
	};
}

/**
 * The odds of each counter now, given the latest 5★ results (newest first, from the long run, or
 * with `sinceV5` from 5.0) and whether the next 5★ is guaranteed. With no results from the long
 * run these are the Unknown prior. Null when a result is impossible or the guarantee doesn't follow
 * from them.
 */
export function counterOdds(
	newestFirst: readonly FiveStarResult[],
	counter2Win: number,
	guaranteed: boolean,
	start: { sinceV5: boolean; lostBeforeV5: boolean } = { sinceV5: false, lostBeforeV5: false }
): CounterOdds | null {
	const { states, warnings } = run(newestFirst, { ...start, counter2Win });
	if (warnings) return null;
	const given = states.map((x, i) => (i >= 4 === guaranteed ? x : 0));
	if (!given.some((x) => x > 0)) return null;
	return odds(normalized(given));
}
