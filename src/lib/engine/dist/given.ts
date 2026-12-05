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

/**
 * P(X | k) for an event X inside k, from P(X) and P(k) at the same budget. Null when k is impossible
 * there, or (Starglitter mode) too unlikely for the floors to resolve the ratio.
 */
export function given(x: Prob, k: Prob): Prob | null {
	if (k.exact === 'zero') return null;
	if (x.exact === 'zero') return IMPOSSIBLE;
	if (x.exact === 'one') return GUARANTEED;
	if (k.exact === 'one') return x;
	// Each side's unresolved part (Starglitter mode) is divided by P(k), and P(k)'s own moves both.
	const xf = x.floor ?? 0;
	const kf = k.floor ?? 0;
	const floor = (xf + 2 * kf) / k.p;
	if (floor > GIVEN_FLOOR_MAX || !(k.p > 0)) return null;
	const diff = k.p <= x.q ? k.p - x.p : x.q - k.q;
	return {
		p: Math.min(1, x.p / k.p),
		q: Math.min(1, Math.max(0, diff) / k.p),
		exact: null,
		...(floor && { floor })
	};
}

/**
 * The curve of P(j within N | k within N), for a milestone j that implies k. Like j's, it is exactly
 * 0 below j's "Possible from" and 1 from its "Guaranteed from"; it is defined from `from`, k's
 * "Possible from" (in Starglitter mode, from where the floors resolve it). Unlike j's, it need not
 * rise with N: a larger budget also admits the ways of reaching k late, with fewer pulls left.
 */
export function givenCurve(j: Curve, k: Curve): Curve {
	const n = j.guaranteedFrom + 1;
	const cdf = new Float64Array(n);
	const sf = new Float64Array(n).fill(1);
	const floors = j.floor || k.floor ? new Float64Array(n) : null;
	let from = n;
	for (let N = k.possibleFrom; N < n; N++) {
		const g = given(probAt(j, N), probAt(k, N));
		if (!g) continue;
		from = Math.min(from, N);
		cdf[N] = g.p;
		sf[N] = g.q;
		if (floors) floors[N] = g.floor ?? 0;
	}
	return {
		possibleFrom: j.possibleFrom,
		guaranteedFrom: j.guaranteedFrom,
		cdf,
		sf,
		from,
		...(floors && { floors })
	};
}
