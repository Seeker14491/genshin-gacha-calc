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
	/**
	 * p is a bound, not the value: read past the counts a curve without a guarantee is worked out to
	 * (PLAN.md §2.13). The chance is `above` p, or `below` it.
	 */
	readonly bound?: 'above' | 'below';
}

export const IMPOSSIBLE: Prob = { p: 0, q: 1, exact: 'zero' };
export const GUARANTEED: Prob = { p: 1, q: 0, exact: 'one' };

/**
 * Cumulative curve of one milestone: cdf/sf indexed by budget N = 0 … `curveEnd`, in pulls (or in
 * fates in Starglitter mode).
 */
export interface Curve {
	readonly possibleFrom: number;
	/**
	 * Where the curve reaches 1, and its last count. Infinity from a 4★ target on, which nothing ever
	 * guarantees (PLAN.md §2.13): the arrays then stop where next to nothing is still pulling, and
	 * `sf`'s last entry is what is.
	 */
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
	 * With `capped`, in a plan with a 4★ target, whose pulls have no last one: P(still pulling) at the
	 * last count. `guaranteedFrom` is then Infinity, and past that count the curve can still rise by as
	 * much.
	 */
	readonly open?: number;
	/** With `open`: copies a target needs, so that the plan doesn't end without them. */
	readonly certain?: boolean;
	/**
	 * A chance given an earlier milestone (`givenCurve`, PLAN.md §2.12), which is not a distribution:
	 * 1 at each budget where it is defined, 0 where that milestone is impossible or (Starglitter
	 * mode) the model doesn't resolve it. Defined from `guaranteedFrom` on.
	 */
	readonly resolved?: Uint8Array;
	/** Per-budget floors, in place of `floor` (a Starglitter-mode `givenCurve`). */
	readonly floors?: Float64Array;
	/** What it reads past its last count, when that isn't its last value (a `givenCurve`). */
	readonly past?: Prob;
}

/** The last count a curve is worked out to: its guarantee, if it has one. */
export const curveEnd = (c: Curve) => c.cdf.length - 1;

/**
 * The chance of being between two milestones, by budget N = 0 … to: possible exactly from `from` to
 * `to`, and never certain. Without a guarantee of the second, `to` is Infinity and the arrays stop
 * as the curves' do, the chance staying below `tail` past them.
 */
export interface Between {
	readonly from: number;
	readonly to: number;
	readonly p: Float64Array;
	readonly q: Float64Array;
	readonly tail?: number;
	/** Values below this are not resolved (Starglitter mode). */
	readonly floor?: number;
}

/** P(between the two milestones at budget N). */
export function betweenAt(b: Between, N: number): Prob {
	if (N < b.from || N > b.to) return IMPOSSIBLE;
	if (N >= b.p.length) return { p: b.tail!, q: 1 - b.tail!, exact: null, bound: 'below' };
	return { p: b.p[N], q: b.q[N], exact: null, ...(b.floor && { floor: b.floor }) };
}

/** P(milestone reached within budget N). */
export function probAt(c: Curve, N: number): Prob {
	if (N < c.possibleFrom) return IMPOSSIBLE;
	if (c.capped) {
		const i = Math.min(N, curveEnd(c));
		const [p, q] = [c.cdf[i], c.sf[i]];
		const over = N > i && (c.certain || movesDigits(c.open, Math.min(p, q)));
		return { p, q, exact: null, ...(over && { bound: 'above' as const }) };
	}
	if (N >= c.guaranteedFrom) return GUARANTEED;
	const end = curveEnd(c);
	if (N > end) return c.past ?? { p: c.cdf[end], q: c.sf[end], exact: null, bound: 'above' };
	const floor = c.floors ? c.floors[N] : c.floor;
	if (floor) return { p: c.cdf[N], q: c.sf[N], exact: null, floor };
	return { p: c.cdf[N], q: c.sf[N], exact: null };
}

/**
 * Whether what is still pulling where a plan's counts stop (`open`) can move a digit shown of a value
 * of about `size`, read by the plan's end: then it is only a bound. Next to nothing, as most plans
 * leave, can't.
 */
export const movesDigits = (open: number | undefined, size = 1) =>
	open !== undefined && open > Math.max(1e-15, 1e-6 * size);

/** P(milestone reached by the plan's end), for a `capped` curve. */
export const probByEnd = (c: Curve): Prob => (c.certain ? GUARANTEED : probAt(c, Infinity));

/** Whether a curve is defined at budget N: false only where a `givenCurve` is not. */
export const resolvedAt = (c: Curve, N: number) =>
	!c.resolved || N >= c.resolved.length || c.resolved[N] === 1;

/** `probAt`, or null where a `givenCurve` is not defined. */
export function readAt(c: Curve, N: number): Prob | null {
	return resolvedAt(c, N) ? probAt(c, N) : null;
}
