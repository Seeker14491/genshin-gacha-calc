// Chances given a milestone reached within the same budget (PLAN.md §2.12). Reaching a later
// milestone on the plan's chain implies reaching an earlier one, so for an event X inside "k within
// N" (a later milestone within N, or the furthest one reached being at or past k),
//
//     P(X | k within N) = P(X) / P(k within N),
//     1 − that          = P(k within N, not X) / P(k within N),
//
// and P(k within N, not X) is differenced from whichever side is smaller: P(k) − P(X) when P(k) is
// at most 1 − P(X), else (1 − P(X)) − (1 − P(k)). Both tails keep their precision, as in the
// outcome steps (§2.8). The exact flags carry over: X impossible or certain within N stays so, and
// nothing is defined while k is impossible.
import { GUARANTEED, IMPOSSIBLE, probAt, type Curve, type Prob } from './prob';

/**
 * Past this floor a Starglitter-mode chance given k is not resolved (§2.8): P(k within N) is too
 * close to its own floor.
 */
export const GIVEN_FLOOR_MAX = 1e-3;

/** A chance of missing k below this moves no digit of a chance given it. */
const RESOLVED = 1e-15;

/** Rounding allowed, relative to the larger term, when P(k) − P(X) is differenced. */
const ROUNDING = 1e-12;

/** P(k) − P(X) from the smaller side, and the larger of the two terms it subtracts. */
function gap(x: Prob, k: Prob) {
	return k.p <= x.q ? { d: k.p - x.p, of: k.p } : { d: x.q - k.q, of: x.q };
}

/**
 * Whether X, an event inside k, comes out more likely than k beyond the floors and rounding.
 * Starglitter mode's approximations could do that within an objective, where its milestones are
 * computed apart and the funding requirement looks one 5★ back (§2.6). Across objectives they
 * can't: a later objective's requirement starts from the earlier one's. Nothing given k is resolved
 * where it happens.
 */
export function exceeds(x: Prob, k: Prob): boolean {
	if (x.exact || k.exact) return false;
	const { d, of } = gap(x, k);
	return d < -((x.floor ?? 0) + (k.floor ?? 0) + ROUNDING * of);
}

/**
 * P(X | k) for an event X inside k, from P(X) and P(k) at the same budget. Null when k is impossible
 * there, or (Starglitter mode) too unlikely for the floors to resolve the ratio, or less likely
 * than X (`exceeds`).
 */
export function given(x: Prob, k: Prob): Prob | null {
	if (k.exact === 'zero') return null;
	if (x.exact === 'zero') return IMPOSSIBLE;
	if (x.exact === 'one') return GUARANTEED;
	if (k.exact === 'one') return x;
	// Read past where the curves are worked out to, where P(k) is between k.p and 1: given k, X is no
	// more likely than its upper bound over the least P(k), and no less than X alone.
	if (x.bound === 'below') {
		const p = x.p < k.p ? x.p / k.p : 1;
		return { p, q: 1 - p, exact: null, bound: 'below' };
	}
	if (x.bound || (k.bound && k.q > RESOLVED))
		return { p: x.p, q: x.q, exact: null, bound: 'above' };
	// Each side's unresolved part (Starglitter mode) is divided by P(k), and P(k)'s own moves both.
	const xf = x.floor ?? 0;
	const kf = k.floor ?? 0;
	const floor = (xf + 2 * kf) / k.p;
	if (floor > GIVEN_FLOOR_MAX || !(k.p > 0) || exceeds(x, k)) return null;
	return {
		p: Math.min(1, x.p / k.p),
		q: Math.min(1, Math.max(0, gap(x, k).d) / k.p),
		exact: null,
		...(floor && { floor })
	};
}

/** 1 − P, with the exact flags swapped. */
export function complement(x: Prob): Prob {
	const exact = x.exact === 'one' ? 'zero' : x.exact === 'zero' ? 'one' : null;
	const bound = x.bound && (x.bound === 'above' ? 'below' : 'above');
	return { p: x.q, q: x.p, exact, ...(x.floor && { floor: x.floor }), ...(bound && { bound }) };
}

/**
 * The curve of P(j within N | k within N), for a milestone j that implies k. Like j's, it is exactly
 * 0 below j's "Possible from" and 1 from its "Guaranteed from". It is `resolved` where `given` is
 * and `nested` holds: from k's "Possible from" on, but for budgets where Starglitter mode doesn't
 * resolve it (its floors, or a step from k to j above the one before). Unlike j's, it need not rise
 * with N: a larger budget also admits the ways of reaching k late, with fewer pulls left.
 */
export function givenCurve(j: Curve, k: Curve, nested: (N: number) => boolean = () => true): Curve {
	const n = j.cdf.length;
	const cdf = new Float64Array(n);
	const sf = new Float64Array(n).fill(1);
	const resolved = new Uint8Array(n);
	const floors = j.floor || k.floor ? new Float64Array(n) : null;
	for (let N = k.possibleFrom; N < n; N++) {
		const g = nested(N) ? given(probAt(j, N), probAt(k, N)) : null;
		if (!g) continue;
		resolved[N] = 1;
		cdf[N] = g.p;
		sf[N] = g.q;
		if (floors) floors[N] = g.floor ?? 0;
	}
	return {
		possibleFrom: j.possibleFrom,
		guaranteedFrom: j.guaranteedFrom,
		cdf,
		sf,
		resolved,
		...(floors && { floors }),
		// Past the arrays, what `given` says there: j's own chance.
		...(j.guaranteedFrom === Infinity && { past: probAt(j, n) })
	};
}
