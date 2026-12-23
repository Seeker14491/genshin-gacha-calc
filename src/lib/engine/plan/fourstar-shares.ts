// One 4★'s share of the 4★s on a wish (PLAN.md §1.8), for tracked copies and 4★ targets.
import {
	eventPool4,
	eventPoolW4,
	FEATURED_4,
	FEATURED_4W,
	FOUR_STAR,
	type EventPools
} from '../model/params';
import type { NormObjective } from './normalize';
import type { FourStarRole, FourStarType } from './types';

/** 4★s of its own type that an Event Wish features. */
export const FEATURED_COUNT = { character: FEATURED_4, weapon: FEATURED_4W } as const;

/** An item's share of a featured (f) and an off-banner (o) 4★ on objective `o` in `role`. */
export function fourStarShares(
	pools: EventPools,
	o: NormObjective,
	type: FourStarType,
	role: FourStarRole
): { f: number; o: number } {
	if (role === 'none') return { f: 0, o: 0 };
	if (o.kind === 'chronicled') {
		const share = FOUR_STAR.chronicled.offCharacter;
		return {
			f: 0,
			o: type === 'character' ? share / o.pool.characters4 : (1 - share) / o.pool.weapons4
		};
	}
	if (role === 'featured') return { f: 1 / FEATURED_COUNT[o.kind], o: 0 };
	const share = FOUR_STAR[o.kind].offCharacter;
	return {
		f: 0,
		o:
			type === 'character'
				? share / eventPool4(pools, o.kind)
				: (1 - share) / eventPoolW4(pools, o.kind)
	};
}
