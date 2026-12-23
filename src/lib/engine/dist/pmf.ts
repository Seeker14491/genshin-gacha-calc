// Discrete distributions over non-negative integers (pull counts) as dense Float64Arrays.
//
// Every operation is a sum of non-negative products: no subtraction, no FFT, no truncation. Each
// entry therefore keeps a small relative error, including 1e-18-scale tails (PLAN.md §2.8).

/** P(X = start + i) = p[i]. The total mass may be below 1 (a sub-distribution). */
export interface Dist {
	readonly start: number;
	readonly p: Float64Array;
}

export function pointMass(at: number, mass = 1): Dist {
	return { start: at, p: Float64Array.of(mass) };
}

export function end(d: Dist): number {
	return d.start + d.p.length - 1;
}

export function total(d: Dist): number {
	let s = 0;
	for (let i = 0; i < d.p.length; i++) s += d.p[i];
	return s;
}

/** Direct convolution (distribution of X + Y). */
export function convolve(a: Dist, b: Dist): Dist {
	const ap = a.p;
	const bp = b.p;
	const n = ap.length;
	const m = bp.length;
	const out = new Float64Array(n + m - 1);
	for (let i = 0; i < n; i++) {
		const ai = ap[i];
		if (ai === 0) continue;
		for (let j = 0; j < m; j++) out[i + j] += ai * bp[j];
	}
	return { start: a.start + b.start, p: out };
}

/** Drops exact-zero entries at both ends. Lossless. */
export function trim(d: Dist): Dist {
	let lo = 0;
	let hi = d.p.length - 1;
	while (lo <= hi && d.p[lo] === 0) lo++;
	while (hi >= lo && d.p[hi] === 0) hi--;
	if (lo > hi) return { start: d.start, p: new Float64Array(0) };
	if (lo === 0 && hi === d.p.length - 1) return d;
	return { start: d.start + lo, p: d.p.slice(lo, hi + 1) };
}

/** Accumulates Σ wᵢ·Dᵢ over distributions with differing ranges. */
export class DistAccumulator {
	private start = 0;
	private buf = new Float64Array(0);

	add(d: Dist, w: number): void {
		if (w === 0 || d.p.length === 0) return;
		this.cover(d.start, end(d));
		const off = d.start - this.start;
		const buf = this.buf;
		const p = d.p;
		for (let i = 0; i < p.length; i++) buf[off + i] += w * p[i];
	}

	get empty(): boolean {
		return this.buf.length === 0;
	}

	toDist(): Dist {
		return trim({ start: this.start, p: this.buf });
	}

	private cover(lo: number, hi: number): void {
		if (this.buf.length === 0) {
			this.start = lo;
			this.buf = new Float64Array(hi - lo + 1);
			return;
		}
		const curHi = this.start + this.buf.length - 1;
		if (lo >= this.start && hi <= curHi) return;
		// Each side that grows takes half the length again, so a range widened step by step is copied
		// a few times, not once a step. `toDist` trims what stays 0.
		const slack = this.buf.length >> 1;
		const newLo = lo < this.start ? Math.min(lo, this.start - slack) : this.start;
		const newHi = hi > curHi ? Math.max(hi, curHi + slack) : curHi;
		const next = new Float64Array(newHi - newLo + 1);
		next.set(this.buf, this.start - newLo);
		this.start = newLo;
		this.buf = next;
	}
}

/**
 * Prefix sums `cdf[N] = P(X ≤ N)` and suffix sums `sf[N] = P(X > N)` for N = 0 … upTo. Each is
 * summed from its own side, so both stay accurate when small. `beyond` is the chance of an X past
 * the ones `d` lists.
 */
export function cumulative(
	d: Dist,
	upTo: number,
	beyond = 0
): { cdf: Float64Array; sf: Float64Array } {
	const cdf = new Float64Array(upTo + 1);
	const sf = new Float64Array(upTo + 1);
	const at = (x: number) => (x >= d.start && x <= end(d) ? d.p[x - d.start] : 0);
	let s = 0;
	for (let N = 0; N <= upTo; N++) {
		s += at(N);
		cdf[N] = s;
	}
	let tail = beyond;
	for (let x = end(d); x > upTo; x--) tail += at(x);
	for (let N = upTo; N >= 0; N--) {
		sf[N] = tail;
		tail += at(N);
	}
	return { cdf, sf };
}

export function mean(d: Dist): number {
	let s = 0;
	for (let i = 0; i < d.p.length; i++) s += (d.start + i) * d.p[i];
	return s;
}

/**
 * Smallest N with P(X ≤ N) ≥ x. For x ≤ ½ it reads `cdf`, otherwise `sf ≤ 1 − x`, so tail quantiles
 * stay precise.
 */
export function quantile(cdf: Float64Array, sf: Float64Array, x: number): number {
	if (x <= 0.5) {
		for (let N = 0; N < cdf.length; N++) if (cdf[N] >= x) return N;
	} else {
		const target = 1 - x;
		for (let N = 0; N < sf.length; N++) if (sf[N] <= target) return N;
	}
	return cdf.length - 1;
}
