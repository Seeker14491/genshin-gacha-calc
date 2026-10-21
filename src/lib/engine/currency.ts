// Currency → pulls (PLAN.md §1.6):
//     pulls = Intertwined Fates + ⌊(Primogems + Genesis Crystals) / 160⌋ + ⌊Masterless Starglitter / 5⌋
// Genesis Crystals convert 1:1 to Primogems before dividing. Each source can be left out.

export const PRIMOGEMS_PER_PULL = 160;
export const STARGLITTER_PER_PULL = 5;
/** Paimon's Bargains sells at most this many Intertwined Fates for Starglitter each month. */
export const STARGLITTER_FATES_PER_MONTH = 5;

export type CurrencySource = 'fates' | 'primogems' | 'crystals' | 'starglitter';

export const CURRENCY_SOURCES: CurrencySource[] = ['fates', 'primogems', 'crystals', 'starglitter'];

export interface CurrencyInput {
	amounts: Record<CurrencySource, number>;
	include: Record<CurrencySource, boolean>;
}

export interface CurrencyBreakdown {
	pulls: number;
	fromFates: number;
	fromGems: number;
	fromStarglitter: number;
	/** Primogems (incl. Genesis Crystals) left over after the last whole pull, and how many short of the next. */
	gemsLeft: number;
	gemsShort: number;
	starglitterLeft: number;
	starglitterShort: number;
}

/** Amounts must be non-negative integers (see `currencyIssues`). */
export function currencyToPulls(c: CurrencyInput): CurrencyBreakdown {
	const amt = (s: CurrencySource) => (c.include[s] ? c.amounts[s] : 0);
	const gems = amt('primogems') + amt('crystals');
	const sg = amt('starglitter');
	const fromFates = amt('fates');
	const fromGems = Math.floor(gems / PRIMOGEMS_PER_PULL);
	const fromStarglitter = Math.floor(sg / STARGLITTER_PER_PULL);
	const gemsLeft = gems % PRIMOGEMS_PER_PULL;
	const starglitterLeft = sg % STARGLITTER_PER_PULL;
	return {
		pulls: fromFates + fromGems + fromStarglitter,
		fromFates,
		fromGems,
		fromStarglitter,
		gemsLeft,
		gemsShort: PRIMOGEMS_PER_PULL - gemsLeft,
		starglitterLeft,
		starglitterShort: STARGLITTER_PER_PULL - starglitterLeft
	};
}
