// The "Find my counter" helper (PLAN.md §1.2): replay a player's Character Event 5★ results since
// version 5.0 (2024-08-28) through the counter rules, starting at counter 1.
//
// - 50/50 won: counter − 1 (not below 0)
// - 50/50 lost: counter + 1, next 5★ guaranteed featured
// - guaranteed featured: counter unchanged
// - Capturing Radiance (a would-be loss turned featured): counter reset to 1; certain at counter 3
//
// Impossible steps get a warning and are replayed as the nearest possible result, so one typo
// doesn't hide the rest of the sequence.
import { RADIANCE } from './params';
import type { Counter } from './character';

export type FiveStarResult = 'won' | 'lost' | 'guaranteed' | 'radiance';

export interface HistoryStep {
	result: FiveStarResult;
	/** Counter and guarantee after this 5★. */
	counter: Counter;
	guaranteed: boolean;
	warning: string | null;
}

export interface HistoryReplay {
	steps: HistoryStep[];
	counter: Counter;
	guaranteed: boolean;
	/** Number of steps with a warning. */
	warnings: number;
}

export const HISTORY_START: Counter = RADIANCE.counterAtV5 as Counter;

export function replayHistory(results: FiveStarResult[]): HistoryReplay {
	let c: number = HISTORY_START;
	let g = false;
	let warnings = 0;
	const steps = results.map((result): HistoryStep => {
		let warning: string | null = null;
		if (g) {
			// After a loss only a guaranteed featured 5★ can follow.
			if (result !== 'guaranteed') {
				warning =
					result === 'lost'
						? 'A guaranteed 5★ is always featured, so it cannot be lost. Counted as guaranteed.'
						: 'After a lost 50/50 the next 5★ is guaranteed featured, with no 50/50. Counted as guaranteed.';
			}
			g = false;
		} else if (result === 'guaranteed') {
			warning =
				'A guaranteed 5★ only follows a lost 50/50; this one was a 50/50. Counted as a win.';
			if (c === RADIANCE.certainAt) c = 1;
			else c = Math.max(c - 1, 0);
		} else if (c === RADIANCE.certainAt) {
			// At counter 3 the 50/50 always ends in Capturing Radiance.
			if (result !== 'radiance')
				warning =
					result === 'lost'
						? 'At counter 3 a 50/50 cannot be lost: it ends in Capturing Radiance. Counted as Radiance.'
						: 'At counter 3 every 50/50 ends in Capturing Radiance. Counted as Radiance.';
			c = 1;
		} else if (result === 'won') {
			c = Math.max(c - 1, 0);
		} else if (result === 'lost') {
			c += 1;
			g = true;
		} else {
			c = 1;
		}
		if (warning) warnings++;
		return { result, counter: c as Counter, guaranteed: g, warning };
	});
	return { steps, counter: c as Counter, guaranteed: g, warnings };
}
