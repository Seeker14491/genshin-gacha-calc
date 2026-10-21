// Test oracle: the same pull-by-pull chain in exact rational arithmetic (PLAN.md §6.3). Every pull
// multiplies all masses by the common denominator 1000·OD (per-pull rates are k/1000, outcome
// probabilities j/OD), so masses stay integers over D_N = (1000·OD)^N and no gcd is ever needed.
import { PITY, RADIANCE } from '../model/params';

export type Rational = readonly [bigint, bigint];

export interface RationalCharPlan {
	pity: number;
	guaranteed: boolean;
	counter: 0 | 1 | 2 | 3;
	/** Copies per objective, in order. */
	copies: number[];
	/** w₂ as an exact fraction. */
	counter2Win: Rational;
}

const gcd = (a: bigint, b: bigint): bigint => (b === 0n ? a : gcd(b, a % b));
const lcm = (a: bigint, b: bigint) => (a / gcd(a, b)) * b;

/** An exact decimal like 0.00018 as a fraction. */
function decimal(x: number): Rational {
	const s = x.toString();
	if (s.includes('e')) throw new Error(`Use a plain decimal, got ${s}`);
	const frac = s.split('.')[1] ?? '';
	return [BigInt(s.replace('.', '')), 10n ** BigInt(frac.length)];
}

/** Per-pull character rate on the k-th pull since the last 5★, in thousandths (exact). */
function rateThousandths(k: number): bigint {
	const c = PITY.character;
	if (k >= c.hard) return 1000n;
	const base = Math.round(c.base * 1000);
	const step = Math.round(c.step * 1000);
	return BigInt(Math.min(1000, base + step * Math.max(0, k - c.softStart + 1)));
}

/**
 * Exact P(milestone reached within N pulls) for N = 0 … maxN, as numerators over `den[N]`.
 * Milestones are numbered in plan order.
 */
export function rationalPlan(
	plan: RationalCharPlan,
	maxN: number
): { num: bigint[][]; den: bigint[] } {
	const r0 = decimal(RADIANCE.baseRate);
	const [w2n, w2d] = plan.counter2Win;
	const r2: Rational = [2n * w2n - w2d, w2d];
	const rc: Rational[] = [r0, r0, r2, [1n, 1n]];
	let OD = 2n;
	for (const [, d] of rc) OD = lcm(OD, 2n * d);
	const half = (x: Rational) => (x[0] * OD) / (2n * x[1]); // ½·x in units of 1/OD
	const win = OD / 2n;

	const objs = plan.copies.length;
	type Key = string;
	const key = (i: number, k: number, pity: number, g: number, c: number): Key =>
		`${i},${k},${pity},${g},${c}`;
	let mass = new Map<Key, bigint>([[key(0, 0, plan.pity, +plan.guaranteed, plan.counter), 1n]]);
	const flat: number[] = [];
	let count = 0;
	for (const n of plan.copies) {
		flat.push(count);
		count += n;
	}
	const reached = Array.from({ length: count }, () => 0n);
	const num = Array.from({ length: count }, () => [] as bigint[]);
	const den: bigint[] = [1n];
	reached.forEach((x, m) => num[m].push(x));
	const step = 1000n * OD;

	for (let N = 1; N <= maxN; N++) {
		const next = new Map<Key, bigint>();
		const add = (k: Key, v: bigint) => next.set(k, (next.get(k) ?? 0n) + v);
		for (let m = 0; m < count; m++) reached[m] *= step;
		for (const [s, m] of mass) {
			const [i, k, pity, g, c] = s.split(',').map(Number);
			const r = rateThousandths(pity + 1);
			if (r < 1000n) add(key(i, k, pity + 1, g, c), m * (1000n - r) * OD);
			const hit = m * r;
			const featured = (w: bigint, c2: number) => {
				reached[flat[i] + k] += w;
				if (k + 1 === plan.copies[i]) {
					if (i + 1 < objs) add(key(i + 1, 0, 0, 0, c2), w);
				} else add(key(i, k + 1, 0, 0, c2), w);
			};
			if (g === 1) featured(hit * OD, c);
			else if (c === 3) featured(hit * OD, 1);
			else {
				featured(hit * win, Math.max(c - 1, 0));
				const rad = half(rc[c]);
				const loss = OD - win - rad;
				if (rad > 0n) featured(hit * rad, 1);
				if (loss > 0n) add(key(i, k, 0, 1, c + 1), hit * loss);
			}
		}
		mass = next;
		den.push(den[N - 1] * step);
		reached.forEach((x, m) => num[m].push(x));
	}
	return { num, den };
}

function bitLength(x: bigint): number {
	return x === 0n ? 0 : x.toString(2).length;
}

/** num / den as the nearest double (to ~1 ulp), including values far below 1. */
export function ratioToNumber(num: bigint, den: bigint): number {
	if (num === 0n) return 0;
	const shift = bitLength(den) - bitLength(num) + 64;
	const q = shift >= 0 ? (num << BigInt(shift)) / den : num / (den << BigInt(-shift));
	let v = Number(q);
	let s = shift;
	while (s > 0) {
		const part = Math.min(s, 1000);
		v *= 2 ** -part;
		s -= part;
	}
	return s < 0 ? v * 2 ** -s : v;
}
