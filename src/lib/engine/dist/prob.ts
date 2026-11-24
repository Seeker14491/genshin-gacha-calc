// A probability carried as both p and q = 1 − p, each computed from its own side so whichever is
// small keeps full relative precision. `exact` comes from the exact support analysis and overrides
// floating point: only it may say 0% or 100% (PLAN.md §2.7–§2.8, §3).

export type Exact = 'zero' | 'one' | null;

export interface Prob {
	readonly p: number;
	readonly q: number;
	readonly exact: Exact;
	/** p or q below this is not resolved (Starglitter mode). */
	readonly floor?: number;
	/**
	 * With `exact` null, p may still be exactly 0: the support analysis doesn't decide this value (a
	 * 4★ copy's chance on one pull). A p of 0 is then an exact 0 or a chance too small for a double,
	 * and reads as a bound that holds either way.
	 */
	readonly mayBeZero?: true;
}

export const IMPOSSIBLE: Prob = { p: 0, q: 1, exact: 'zero' };
export const GUARANTEED: Prob = { p: 1, q: 0, exact: 'one' };

/**
 * Cumulative curve of one milestone: cdf/sf indexed by budget N = 0 … guaranteedFrom, in pulls (or
 * in fates in Starglitter mode).
 */
export interface Curve {
	readonly possibleFrom: number;
	readonly guaranteedFrom: number;
	readonly cdf: Float64Array;
	readonly sf: Float64Array;
	/** Values below this are not resolved (Starglitter mode). */
	readonly floor?: number;
	/**
	 * The curve levels off below 1: a tracked 4★'s copies, which stop with the plan's pulls. Then
	 * `guaranteedFrom` is where it levels off, the plan's last guarantee, and guarantees nothing.
	 */
	readonly capped?: boolean;
}

/** P(milestone reached within budget N). */
export function probAt(c: Curve, N: number): Prob {
	if (N < c.possibleFrom) return IMPOSSIBLE;
	if (c.capped) {
		const i = Math.min(N, c.guaranteedFrom);
		return { p: c.cdf[i], q: c.sf[i], exact: null };
	}
	if (N >= c.guaranteedFrom) return GUARANTEED;
	if (c.floor) return { p: c.cdf[N], q: c.sf[N], exact: null, floor: c.floor };
	return { p: c.cdf[N], q: c.sf[N], exact: null };
}
