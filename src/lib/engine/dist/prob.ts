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
	/**
	 * A chance given an earlier milestone (`givenCurve`, PLAN.md §2.12), which is not a distribution:
	 * 1 at each budget where it is defined, 0 where that milestone is impossible or (Starglitter
	 * mode) the model doesn't resolve it. Defined from `guaranteedFrom` on.
	 */
	readonly resolved?: Uint8Array;
	/** Per-budget floors, in place of `floor` (a Starglitter-mode `givenCurve`). */
	readonly floors?: Float64Array;
}

/**
 * The chance of being between two milestones, by budget N = 0 … to: possible exactly from `from` to
 * `to`, and never certain.
 */
export interface Between {
	readonly from: number;
	readonly to: number;
	readonly p: Float64Array;
	readonly q: Float64Array;
	/** Values below this are not resolved (Starglitter mode). */
	readonly floor?: number;
}

/** P(between the two milestones at budget N). */
export function betweenAt(b: Between, N: number): Prob {
	if (N < b.from || N > b.to) return IMPOSSIBLE;
	return { p: b.p[N], q: b.q[N], exact: null, ...(b.floor && { floor: b.floor }) };
}

/** P(milestone reached within budget N). */
export function probAt(c: Curve, N: number): Prob {
	if (N < c.possibleFrom) return IMPOSSIBLE;
	if (c.capped) {
		const i = Math.min(N, c.guaranteedFrom);
		return { p: c.cdf[i], q: c.sf[i], exact: null };
	}
	if (N >= c.guaranteedFrom) return GUARANTEED;
	const floor = c.floors ? c.floors[N] : c.floor;
	if (floor) return { p: c.cdf[N], q: c.sf[N], exact: null, floor };
	return { p: c.cdf[N], q: c.sf[N], exact: null };
}

/** Whether a curve is defined at budget N: false only where a `givenCurve` is not. */
export const resolvedAt = (c: Curve, N: number) =>
	!c.resolved || N >= c.resolved.length || c.resolved[N] === 1;

/** `probAt`, or null where a `givenCurve` is not defined. */
export function readAt(c: Curve, N: number): Prob | null {
	return resolvedAt(c, N) ? probAt(c, N) : null;
}
