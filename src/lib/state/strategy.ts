// A two-weapon objective's fixed min-E policy (PLAN.md §2.4) in words, for the weapon card.
import type { WeaponSlot, WeaponStrategyResult } from '#lib/engine/index.js';

/** What the policy does before the first pull, e.g. "Give up the Fate Point toward A and chart B". */
export function firstMove(info: WeaponStrategyResult, names: Record<WeaponSlot, string>): string {
	const { start, first } = info;
	if (!start.fatePoint) return `Chart ${names[first.charted]}`;
	if (first.fatePoint) return `Keep the Fate Point toward ${names[start.charted]}`;
	const again = first.charted === start.charted ? ' again' : '';
	return `Give up the Fate Point toward ${names[start.charted]} and chart ${names[first.charted]}${again}`;
}
