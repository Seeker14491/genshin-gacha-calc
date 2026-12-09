// The fixed min-E policy of a card with several targets in words: a two-weapon objective's charts
// (PLAN.md §2.4) or a Chronicled card's designations (PLAN.md §1.7).
import type {
	ChronicledStrategyResult,
	WeaponSlot,
	WeaponStrategyResult
} from '#lib/engine/index.js';

/** What the policy does before the first pull, e.g. "Give up the Fate Point toward A and chart B". */
export function firstMove(info: WeaponStrategyResult, names: Record<WeaponSlot, string>): string {
	const { start, first } = info;
	if (!start.fatePoint) return `Chart ${names[first.charted]}`;
	if (first.fatePoint) return `Keep the Fate Point toward ${names[start.charted]}`;
	const again = first.charted === start.charted ? ' again' : '';
	return `Give up the Fate Point toward ${names[start.charted]} and chart ${names[first.charted]}${again}`;
}

/**
 * A Chronicled card's move before the first pull, e.g. "Give up the Fate Point toward A and
 * designate B", named as in the input it was worked out from.
 */
export function firstDesignation(info: ChronicledStrategyResult): string {
	const { start, first, names } = info;
	if (!start.fatePoint) return `Designate ${names[first.designated]}`;
	if (first.fatePoint) return `Keep the Fate Point toward ${names[start.toward]}`;
	const again = first.designated === start.toward ? ' again' : '';
	return `Give up the Fate Point toward ${names[start.toward]} and designate ${names[first.designated]}${again}`;
}
