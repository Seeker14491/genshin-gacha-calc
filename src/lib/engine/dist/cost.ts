// Distributions in Starglitter mode (PLAN.md §2.6), over integer Starglitter. Starglitter mode is
// approximate (validated against the simulator to 0.2 pp), and two exceptions to the exact-arithmetic
// rules of `pmf.ts` apply here only:
// - Large convolutions use the FFT. Its error is absolute, about 10⁻¹⁵ of the total mass, so values
//   below `FFT_FLOOR` are not resolved; results say so and the display shows a floor instead.
// - Refund distributions drop entries below 10⁻²⁴ of their largest (`model/starglitter.ts`).
import { convolve, type Dist } from './pmf';

/** Direct convolution up to this many products; the FFT beyond. */
export const DIRECT_MAX = 4e6;
/** Probabilities below this are not resolved once an FFT has been used. */
export const FFT_FLOOR = 1e-12;

const twiddleCache = new Map<number, { cos: Float64Array; sin: Float64Array }>();

function twiddles(n: number) {
	let t = twiddleCache.get(n);
	if (!t) {
		const cos = new Float64Array(n / 2);
		const sin = new Float64Array(n / 2);
		for (let i = 0; i < n / 2; i++) {
			cos[i] = Math.cos((2 * Math.PI * i) / n);
			sin[i] = Math.sin((2 * Math.PI * i) / n);
		}
		t = { cos, sin };
		twiddleCache.set(n, t);
	}
	return t;
}

/** In-place iterative radix-2 FFT (sign −1) or inverse without scaling (sign +1). */
function fft(re: Float64Array, im: Float64Array, sign: 1 | -1): void {
	const n = re.length;
	for (let i = 1, j = 0; i < n; i++) {
		let bit = n >> 1;
		for (; j & bit; bit >>= 1) j ^= bit;
		j ^= bit;
		if (i < j) {
			const tr = re[i];
			re[i] = re[j];
			re[j] = tr;
			const ti = im[i];
			im[i] = im[j];
			im[j] = ti;
		}
	}
	// Length-2 butterflies need no twiddles.
	for (let a = 0; a + 1 < n; a += 2) {
		const xr = re[a + 1];
		const xi = im[a + 1];
		re[a + 1] = re[a] - xr;
		im[a + 1] = im[a] - xi;
		re[a] += xr;
		im[a] += xi;
	}
	const { cos, sin } = twiddles(n);
	for (let len = 4; len <= n; len <<= 1) {
		const half = len >> 1;
		const step = n / len;
		for (let i = 0; i < n; i += len) {
			for (let k = 0; k < half; k++) {
				const wr = cos[k * step];
				const wi = sign * sin[k * step];
				const a = i + k;
				const b = a + half;
				const xr = re[b] * wr - im[b] * wi;
				const xi = re[b] * wi + im[b] * wr;
				re[b] = re[a] - xr;
				im[b] = im[a] - xi;
				re[a] += xr;
				im[a] += xi;
			}
		}
	}
}

interface Spectrum {
	re: Float64Array;
	im: Float64Array;
}

/** Transforms of two real sequences from one complex transform of a + i·b. */
function spectra(a: Float64Array, b: Float64Array | null, n: number): [Spectrum, Spectrum] {
	const re = new Float64Array(n);
	const im = new Float64Array(n);
	re.set(a);
	if (b) im.set(b);
	fft(re, im, -1);
	// A(k) = (Z(k) + conj Z(n−k)) / 2, B(k) = (Z(k) − conj Z(n−k)) / 2i.
	const A = { re: new Float64Array(n), im: new Float64Array(n) };
	const B = { re, im };
	for (let k = 0; k <= n >> 1; k++) {
		const j = (n - k) & (n - 1);
		const zr = re[k];
		const zi = im[k];
		const cr = re[j];
		const ci = im[j];
		A.re[k] = (zr + cr) / 2;
		A.im[k] = (zi - ci) / 2;
		A.re[j] = A.re[k];
		A.im[j] = -A.im[k];
		re[k] = (zi + ci) / 2;
		im[k] = (cr - zr) / 2;
		re[j] = re[k];
		im[j] = -im[k];
	}
	return [A, B];
}

/**
 * Entries below this share of a distribution's mass are dropped before an FFT: their effect on
 * any output is far below the FFT's own absolute error (about 10⁻¹⁶ of the mass).
 */
const FFT_INPUT_CUT = 1e-20;

/** d without its outer entries below FFT_INPUT_CUT of its mass. */
function trimForFft(d: Dist): Dist {
	let mass = 0;
	for (let i = 0; i < d.p.length; i++) mass += d.p[i];
	const cut = mass * FFT_INPUT_CUT;
	let lo = 0;
	let hi = d.p.length - 1;
	while (lo < hi && d.p[lo] < cut) lo++;
	while (hi > lo && d.p[hi] < cut) hi--;
	return lo === 0 && hi === d.p.length - 1
		? d
		: { start: d.start + lo, p: d.p.subarray(lo, hi + 1) };
}

/**
 * y ∗ d for each d: directly when the product is small, else by FFT. y is transformed once, and
 * the inputs go two to a complex transform, as do the products on the way back: each result is
 * real, so the inverse of P + i·P′ is p + i·p′. Negative FFT noise is clamped to 0.
 */
export function convolveEach(
	y: Dist,
	ds: readonly Dist[],
	forceFft = false
): { dists: Dist[]; fft: boolean } {
	const dists: Dist[] = [];
	const big: number[] = [];
	let len = 0;
	ds.forEach((d, i) => {
		if (!y.p.length || !d.p.length) dists[i] = { start: 0, p: new Float64Array(0) };
		else if (!forceFft && y.p.length * d.p.length <= DIRECT_MAX) dists[i] = convolve(y, d);
		else {
			big.push(i);
			len = Math.max(len, y.p.length + d.p.length - 1);
		}
	});
	if (!big.length) return { dists, fft: false };
	y = trimForFft(y);
	ds = ds.map((d, i) => (big.includes(i) ? trimForFft(d) : d));
	len = Math.max(...big.map((i) => y.p.length + ds[i].p.length - 1));
	let n = 1;
	while (n < len) n <<= 1;
	const products: Spectrum[] = [];
	const multiply = (D: Spectrum) => {
		for (let k = 0; k < n; k++) {
			const dr = D.re[k];
			const di = D.im[k];
			D.re[k] = Y.re[k] * dr - Y.im[k] * di;
			D.im[k] = Y.re[k] * di + Y.im[k] * dr;
		}
		products.push(D);
	};
	const [Y, first] = spectra(y.p, ds[big[0]].p, n);
	multiply(first);
	for (let i = 1; i < big.length; i += 2) {
		const pair = i + 1 < big.length;
		const [A, B] = spectra(ds[big[i]].p, pair ? ds[big[i + 1]].p : null, n);
		multiply(A);
		if (pair) multiply(B);
	}
	const result = (src: Float64Array, d: Dist): Dist => {
		const p = new Float64Array(y.p.length + d.p.length - 1);
		for (let i = 0; i < p.length; i++) p[i] = Math.max(0, src[i] / n);
		return { start: y.start + d.start, p };
	};
	for (let i = 0; i < big.length; i += 2) {
		const P = products[i];
		const Q = products[i + 1];
		if (Q) {
			for (let k = 0; k < n; k++) {
				P.re[k] -= Q.im[k];
				P.im[k] += Q.re[k];
			}
		}
		fft(P.re, P.im, 1);
		dists[big[i]] = result(P.re, ds[big[i]]);
		if (Q) dists[big[i + 1]] = result(P.im, ds[big[i + 1]]);
	}
	return { dists, fft: true };
}

/** a ∗ b by FFT, whatever the size. */
export function convolveFft(a: Dist, b: Dist): Dist {
	return convolveEach(a, [b], true).dists[0];
}

/** Distribution of −X. */
export function negate(d: Dist): Dist {
	return { start: -(d.start + d.p.length - 1), p: d.p.slice().reverse() };
}

/** Distribution of X + c. */
export function shift(d: Dist, c: number): Dist {
	return { start: d.start + c, p: d.p };
}

/** Distribution of min(max(X, lo), hi): mass outside [lo, hi] moves to the nearer end. */
export function clampDist(d: Dist, lo: number, hi: number): Dist {
	const end = d.start + d.p.length - 1;
	if (d.start >= lo && end <= hi) return d;
	const a = Math.max(lo, Math.min(hi, d.start));
	const b = Math.max(lo, Math.min(hi, end));
	const p = new Float64Array(b - a + 1);
	for (let i = 0; i < d.p.length; i++) {
		const x = Math.max(lo, Math.min(hi, d.start + i));
		p[x - a] += d.p[i];
	}
	return { start: a, p };
}
