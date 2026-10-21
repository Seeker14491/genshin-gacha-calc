// Starglitter refunds (PLAN.md §1.5, §2.6). The slider t is the share of non-target characters
// already at C6 when the plan starts, applied per group as a whole number of characters
// (round(t·size)); the rest start unowned, and copies pulled during the plan count toward
// ownership (pigeonhole). Every refund is a whole number of Starglitter.
//
// - Target characters and 5★ weapons pay known amounts.
// - Lost 50/50s: the copy-count multiset of the unmaxed standard 5★s is tracked exactly
//   (`StandardLosses`). Which character a loss gives never depends on timing, so the refund of an
//   objective's losses depends only on how many there were.
// - 4★s: refunds are random, from the 4★ pity chain (`FourStarRefunds`). The 4★ process runs
//   independently of the 5★ one (a 5★ only pushes a due 4★ back one pull), so an objective's 4★
//   refund given its pull count has its own distribution. The featured trio's ownership is tracked
//   exactly; the off-banner pool's is its expectation at that pull, an approximation measured by
//   the simulator.
import type { Dist } from '../dist/pmf';
import { COPIES_TO_C6, FOUR_STAR, POOLS, STARGLITTER, type Banner } from './params';

/** Characters of a group of `size` already at C6 for slider value t. */
export const maxedCount = (size: number, t: number) => Math.round(size * t);

/** Index into a character refund table: new, a copy that adds C1–C6, or beyond C6. */
export const copyTier = (copiesBefore: number) =>
	copiesBefore === 0 ? 0 : copiesBefore < COPIES_TO_C6 ? 1 : 2;

/** Refund for a target character copy that brings it to constellation `level` (0 = C0 … 6). */
export const targetCopyRefund = (level: number) => STARGLITTER.char5[level === 0 ? 0 : 1];

// -- Lost 50/50s (standard 5★ characters) ---------------------------------------------------------

/** Copies pulled so far of each unmaxed standard 5★, sorted, capped at COPIES_TO_C6. */
type Owned = number[];
const keyOf = (o: Owned) => o.join(',');
const parse = (k: string): Owned => (k ? k.split(',').map(Number) : []);

/**
 * The standard 5★ ownership process. Each loss gives one of the 8 characters uniformly at random;
 * the round(8t) maxed ones always pay 25, the others pay by the copies pulled so far.
 */
export class StandardLosses {
	readonly maxed: number;
	private readonly after: Map<string, number>[] = [];

	constructor(readonly t: number) {
		this.maxed = maxedCount(POOLS.standard5, t);
		const start = new Array(POOLS.standard5 - this.maxed).fill(0);
		this.after.push(new Map([[keyOf(start), 1]]));
	}

	private step(state: Owned): { p: number; refund: number; next: Owned }[] {
		const n = POOLS.standard5;
		const out: { p: number; refund: number; next: Owned }[] = [];
		if (this.maxed > 0) out.push({ p: this.maxed / n, refund: STARGLITTER.char5[2], next: state });
		state.forEach((c, i) => {
			if (i > 0 && state[i - 1] === c) {
				out.at(-1)!.p += 1 / n;
				return;
			}
			const next = [...state];
			next[i] = Math.min(c + 1, COPIES_TO_C6);
			next.sort((a, b) => a - b);
			out.push({ p: 1 / n, refund: STARGLITTER.char5[copyTier(c)], next });
		});
		return out;
	}

	/** Ownership after `losses` losses from the start of the plan. */
	ownershipAfter(losses: number): Map<string, number> {
		while (this.after.length <= losses) {
			const next = new Map<string, number>();
			for (const [k, p] of this.after.at(-1)!) {
				for (const o of this.step(parse(k))) {
					const nk = keyOf(o.next);
					next.set(nk, (next.get(nk) ?? 0) + p * o.p);
				}
			}
			this.after.push(next);
		}
		return this.after[losses];
	}

	/** Refund of one loss when `extra` more losses come before it than `before` says. */
	nextRefund(before: Dist, extra: number): Dist {
		const p = new Float64Array(STARGLITTER.char5[2] + 1);
		for (let i = 0; i < before.p.length; i++) {
			if (!before.p[i]) continue;
			for (const [k, q] of this.ownershipAfter(before.start + i + extra)) {
				for (const o of this.step(parse(k))) p[o.refund] += before.p[i] * q * o.p;
			}
		}
		return { start: 0, p };
	}

	/**
	 * Cumulative refund of the next ℓ = 0 … maxLosses losses, when the losses before them number
	 * `before` with the given distribution. out[ℓ] is a distribution over Starglitter.
	 */
	refundsOfNext(before: Dist, maxLosses: number): Dist[] {
		let cur = new Map<string, Map<number, number>>();
		for (let i = 0; i < before.p.length; i++) {
			if (before.p[i] === 0) continue;
			for (const [k, p] of this.ownershipAfter(before.start + i)) {
				const m = cur.get(k) ?? new Map<number, number>();
				m.set(0, (m.get(0) ?? 0) + p * before.p[i]);
				cur.set(k, m);
			}
		}
		const out: Dist[] = [];
		const total = (s: Map<string, Map<number, number>>) => {
			const byG = new Map<number, number>();
			for (const m of s.values()) for (const [g, p] of m) byG.set(g, (byG.get(g) ?? 0) + p);
			const hi = Math.max(0, ...byG.keys());
			const p = new Float64Array(hi + 1);
			for (const [g, v] of byG) p[g] += v;
			const mass = p.reduce((a, b) => a + b, 0);
			for (let i = 0; i < p.length; i++) p[i] /= mass;
			return { start: 0, p };
		};
		out.push(total(cur));
		for (let l = 1; l <= maxLosses; l++) {
			const next = new Map<string, Map<number, number>>();
			for (const [k, byG] of cur) {
				for (const o of this.step(parse(k))) {
					const nk = keyOf(o.next);
					const m = next.get(nk) ?? new Map<number, number>();
					for (const [g, p] of byG) m.set(g + o.refund, (m.get(g + o.refund) ?? 0) + p * o.p);
					next.set(nk, m);
				}
			}
			cur = next;
			out.push(total(cur));
		}
		return out;
	}
}

// -- 4★ pity chain ---------------------------------------------------------------------------------

/** 4★ rate on the k-th pull since the last 4★ (k ≥ 1). */
export function rate4(banner: Banner, k: number): number {
	const c = FOUR_STAR[banner];
	return k >= c.hard ? 1 : k >= c.softAt ? c.soft : c.base;
}

const stationaryCache = new Map<Banner, Float64Array>();

/**
 * Stationary distribution of the 4★ chain, index k·2 + g: k pulls since the last 4★ (0 … hard − 1)
 * and g = 1 when the next 4★ is guaranteed featured. The player never enters 4★ pity, so every
 * objective starts its 4★ process here.
 */
export function stationary4(banner: Banner): Float64Array {
	let pi = stationaryCache.get(banner);
	if (pi) return pi;
	const { hard, featured } = FOUR_STAR[banner];
	pi = new Float64Array(hard * 2);
	pi[0] = 1;
	for (let it = 0; it < 4000; it++) {
		const next = new Float64Array(hard * 2);
		for (let k = 0; k < hard; k++) {
			for (let g = 0; g < 2; g++) {
				const m = pi[k * 2 + g];
				if (!m) continue;
				const r = rate4(banner, k + 1);
				if (r < 1) next[(k + 1) * 2 + g] += m * (1 - r);
				const pf = g ? 1 : featured;
				next[0] += m * r * pf;
				next[1] += m * r * (1 - pf);
			}
		}
		pi = next;
	}
	stationaryCache.set(banner, pi);
	return pi;
}

/** Long-run 4★ drops per pull: all, featured, and off-banner characters. */
export function fourStarRates(banner: Banner) {
	const pi = stationary4(banner);
	const { hard, featured, offCharacter } = FOUR_STAR[banner];
	let all = 0;
	let feat = 0;
	for (let k = 0; k < hard; k++) {
		for (let g = 0; g < 2; g++) {
			const r = pi[k * 2 + g] * rate4(banner, k + 1);
			all += r;
			feat += r * (g ? 1 : featured);
		}
	}
	return { all, featured: feat, offCharacter: (all - feat) * offCharacter };
}

const skipCache = new Map<Banner, number>();

/**
 * 4★ drops lost to one 5★ pull, in pulls of the long-run 4★ rate. A 5★ takes priority, so no 4★
 * drops on its pull, but 4★ pity still advances and a due 4★ comes on a later pull: the 4★ is
 * delayed, not lost, and the process loses only part of a pull (about 0.3). Computed from the
 * stationary chain as the long-run difference with and without one such pull.
 */
export function fiveStarPullLoss(banner: Banner): number {
	let c = skipCache.get(banner);
	if (c !== undefined) return c;
	const { hard } = FOUR_STAR[banner];
	const pi = stationary4(banner);
	// 4★ pity alone decides the rate, so the chain over k suffices here.
	const start = new Float64Array(hard);
	for (let k = 0; k < hard; k++) start[k] = pi[k * 2] + pi[k * 2 + 1];
	const drops = (skip: boolean) => {
		let s = start;
		let n = 0;
		for (let t = 0; t < 400; t++) {
			const next = new Float64Array(hard);
			for (let k = 0; k < hard; k++) {
				if (!s[k]) continue;
				if (skip && t === 0) {
					next[Math.min(k + 1, hard - 1)] += s[k];
					continue;
				}
				const r = rate4(banner, k + 1);
				if (r < 1) next[k + 1] += s[k] * (1 - r);
				next[0] += s[k] * r;
				n += s[k] * r;
			}
			s = next;
		}
		return n;
	};
	c = (drops(false) - drops(true)) / fourStarRates(banner).all;
	skipCache.set(banner, c);
	return c;
}

// -- An objective's 4★ refunds ----------------------------------------------------------------------

/** Refund of one 4★ drop: P(0), P(2), P(5). */
type Values = [number, number, number];
const VALUE_SG = [0, 2, 5] as const;

/** Values of a character drop when a share `maxedShare` of its group is maxed and an unmaxed one has
 * no copies with probability p0, 1–6 copies with p1, 7+ with p7. */
function charValues(maxedShare: number, p0: number, p7: number): Values {
	const u = 1 - maxedShare;
	return [u * p0, u * (1 - p0 - p7), maxedShare + u * p7];
}

function poissonTail(lambda: number, k: number): number {
	let term = Math.exp(-lambda);
	let below = 0;
	for (let i = 0; i < k; i++) {
		below += term;
		term *= lambda / (i + 1);
	}
	return Math.max(0, 1 - below);
}

/** P(Binomial(n, 1/3) ≥ k). */
function binomialThirdTail(n: number, k: number): number {
	if (n < k) return 0;
	let term = (2 / 3) ** n;
	let below = 0;
	for (let i = 0; i < k; i++) {
		below += term;
		term *= ((n - i) / (i + 1)) * 0.5;
	}
	return Math.max(0, 1 - below);
}

/**
 * Featured drops beyond this count are merged into it: a trio member then has copies with
 * probability 1 − 10⁻²⁸ and is at C6 with probability 1 − 10⁻²⁰, so its values no longer change.
 */
const FEATURED_CAP = 160;

/** For a trio member after F featured drops: P(no copies) and P(C6 or beyond), by F. */
const trioOdds = { none: [] as number[], maxed: [] as number[] };
function trioAt(F: number): void {
	for (let f = trioOdds.none.length; f <= F; f++) {
		trioOdds.none.push((2 / 3) ** f);
		trioOdds.maxed.push(binomialThirdTail(f, COPIES_TO_C6));
	}
}

/** Entries below this share of the largest are dropped from refund distributions (§2.8 exception). */
const TAIL = 1e-24;

export interface FourStarSpec {
	banner: Banner;
	t: number;
	/** Expected off-banner 4★ character drops earlier in the plan. */
	poolDropsBefore: number;
}

/**
 * Streams Q_L, the distribution of an objective's 4★ refund over its first L pulls, for
 * L = 0, 1, 2, … The 4★ chain starts from its stationary state.
 *
 * Featured characters (a fresh trio per character objective) are tracked by how many of the
 * unmaxed ones are owned, so each pays 0 exactly once; a duplicate's step from 2 to 5 at C6 uses the
 * copy odds given the featured drops in its 4★ state. Off-banner characters pay by their expected
 * ownership, which is close to exact for a pool of 45.
 */
export class FourStarRefunds {
	/** Pulls made so far (Q_L is the distribution after L pulls). */
	L = 0;
	/** Refund so far by state ((k·2 + g)·(u + 1) + d), as w·p; waiting states share arrays. */
	private states: Scaled[];
	/** Featured drops so far by 4★ state (k·2 + g): only the character banner needs it. */
	private featCount: Scaled[] | null;
	private readonly rates: ReturnType<typeof fourStarRates>;
	/** Unmaxed featured characters (u), and the number of owned ones takes u + 1 values. */
	private readonly unmaxed: number;
	private readonly width: number;

	constructor(private readonly spec: FourStarSpec) {
		const pi = stationary4(spec.banner);
		const character = spec.banner === 'character';
		this.unmaxed = character ? POOLS.featured4 - maxedCount(POOLS.featured4, spec.t) : 0;
		this.width = this.unmaxed + 1;
		this.states = [];
		for (const m of pi) {
			for (let d = 0; d < this.width; d++) {
				this.states.push(d === 0 ? { start: 0, p: Float64Array.of(1), w: m } : NONE);
			}
		}
		this.rates = fourStarRates(spec.banner);
		this.featCount = character
			? Array.from(pi, (m) => ({ start: 0, p: Float64Array.of(1), w: m }))
			: null;
	}

	private otherValues(): Values {
		const { banner, t, poolDropsBefore } = this.spec;
		const { offCharacter } = FOUR_STAR[banner];
		const poolMaxed = maxedCount(POOLS.offBanner4, t) / POOLS.offBanner4;
		const lambda = (poolDropsBefore + this.rates.offCharacter * this.L) / POOLS.offBanner4;
		const pool = charValues(poolMaxed, Math.exp(-lambda), poissonTail(lambda, COPIES_TO_C6));
		return [
			offCharacter * pool[0],
			offCharacter * pool[1] + (1 - offCharacter),
			offCharacter * pool[2]
		];
	}

	/**
	 * Per 4★ state, P(an owned featured character is at C6 or beyond): its copies are
	 * Binomial(F, 1/3) given at least one, for the state's featured drops F.
	 */
	private beyondC6(): number[] {
		const counts = this.featCount!;
		trioAt(Math.max(...counts.map((s) => s.start + s.p.length)));
		return counts.map(({ start, p }) => {
			let owned = 0;
			let maxed = 0;
			for (let i = 0; i < p.length; i++) {
				owned += p[i] * (1 - trioOdds.none[start + i]);
				maxed += p[i] * trioOdds.maxed[start + i];
			}
			return owned > 0 ? maxed / owned : 0;
		});
	}

	/** Q_L for the current L, then advances to L + 1. */
	next(): Dist {
		const { banner } = this.spec;
		const { hard, featured: pFeat } = FOUR_STAR[banner];
		const W = this.width;
		const u = this.unmaxed;
		const maxedShare = (POOLS.featured4 - u) / POOLS.featured4;
		const other = this.otherValues();
		const c6 = this.featCount ? this.beyondC6() : null;
		// Ranges first, so each sum is allocated once: by the owned count d, and over all states.
		const lo = new Array<number>(W).fill(Infinity);
		const hi = new Array<number>(W).fill(-Infinity);
		this.states.forEach((s, i) => {
			if (!s.w) return;
			lo[i % W] = Math.min(lo[i % W], s.start);
			hi[i % W] = Math.max(hi[i % W], s.start + s.p.length - 1);
		});
		const total = sum(Math.min(...lo), Math.max(...hi));
		// A 4★ on this pull, by the owned count after it: featured drops with their value added, and
		// the others before it.
		const others = lo.map((l, d) => sum(l, hi[d]));
		const featured = lo.map((l, d) =>
			sum(
				Math.min(l, d > 0 ? lo[d - 1] : Infinity),
				Math.max(hi[d] + VALUE_SG[2], d > 0 ? hi[d - 1] : -Infinity)
			)
		);
		const next: Scaled[] = Array.from({ length: hard * 2 * W }, () => NONE);
		for (let k = 0; k < hard; k++) {
			const r = rate4(banner, k + 1);
			for (let g = 0; g < 2; g++) {
				const pf = g ? 1 : pFeat;
				const q = c6 ? c6[k * 2 + g] : 0;
				for (let d = 0; d < W; d++) {
					const s = this.states[(k * 2 + g) * W + d];
					if (!s.w) continue;
					if (r < 1) next[((k + 1) * 2 + g) * W + d] = { start: s.start, p: s.p, w: s.w * (1 - r) };
					// A maxed character or an owned one beyond C6 (5), an owned one (2), or a new one (0).
					const wf = s.w * r * pf;
					const owned = d / POOLS.featured4;
					const w5 = c6 ? wf * (maxedShare + owned * q) : 0;
					const w2 = c6 ? wf * owned * (1 - q) : wf;
					addScaled2(total, 0, s.w, others[d], 0, s.w * r * (1 - pf), s);
					addScaled2(featured[d], VALUE_SG[1], w2, featured[d], VALUE_SG[2], w5, s);
					if (d < u) addScaled(featured[d + 1], s, (wf * (u - d)) / POOLS.featured4, 0);
				}
			}
		}
		for (let d = 0; d < W; d++) {
			next[d] = scaled(featured[d]);
			next[W + d] = valued(others[d], other);
		}
		this.states = next;
		if (this.featCount) this.featCount = this.nextFeatCount();
		this.L++;
		return total;
	}

	/** Featured drops by 4★ state after one more pull; waiting states share arrays. */
	private nextFeatCount(): Scaled[] {
		const { banner } = this.spec;
		const { hard, featured: pFeat } = FOUR_STAR[banner];
		const src = this.featCount!;
		const out: Scaled[] = src.map(() => NONE);
		let hi = -1;
		for (const s of src) if (s.w) hi = Math.max(hi, s.start + s.p.length - 1);
		// A 4★: a featured one adds a drop (state 0), any other does not (state 1).
		const feat = sum(
			Math.min(...src.map((s) => (s.w ? s.start + 1 : Infinity))),
			Math.min(hi + 1, FEATURED_CAP)
		);
		const rest = sum(Math.min(...src.map((s) => (s.w ? s.start : Infinity))), hi);
		for (let k = 0; k < hard; k++) {
			const r = rate4(banner, k + 1);
			for (let g = 0; g < 2; g++) {
				const s = src[k * 2 + g];
				if (!s.w) continue;
				if (r < 1) out[(k + 1) * 2 + g] = { start: s.start, p: s.p, w: s.w * (1 - r) };
				const pf = g ? 1 : pFeat;
				addScaled(rest, s, s.w * r * (1 - pf), 0);
				addScaled(feat, s, s.w * r * pf, 1);
			}
		}
		out[0] = scaled(feat);
		out[1] = scaled(rest);
		return out;
	}
}

/**
 * Expected 4★ Starglitter over a banner's first `pulls` pulls, as a share of their cost (5 each):
 * the slider's live readout. 5★s are left out, and so is the 4★ pull each one takes.
 */
export function fourStarRefundShare(banner: Banner, t: number, pulls = 90): number {
	const q = new FourStarRefunds({ banner, t, poolDropsBefore: 0 });
	for (let L = 0; L < pulls; L++) q.next();
	const d = q.next();
	let m = 0;
	for (let i = 0; i < d.p.length; i++) m += (d.start + i) * d.p[i];
	return m / (STARGLITTER.perFate * pulls);
}

interface Scaled {
	start: number;
	p: Float64Array;
	w: number;
}

const NONE: Scaled = { start: 0, p: new Float64Array(0), w: 0 };

/** Σ_j shift(acc_j, VALUE_SG[j]). */
/** A zeroed sum over [lo, hi], or an empty one. */
function sum(lo: number, hi: number): Dist {
	return lo > hi
		? { start: 0, p: new Float64Array(0) }
		: { start: lo, p: new Float64Array(hi - lo + 1) };
}

/** Adds w·p to a sum, shifted by `by`. Anything past the sum's end lands on its last entry, which
 * only happens for featured drops beyond FEATURED_CAP. */
function addScaled(dst: Dist, s: Scaled, w: number, by: number): void {
	if (!w) return;
	const { p } = s;
	const o = s.start + by - dst.start;
	const n = Math.min(p.length, dst.p.length - o);
	for (let i = 0; i < n; i++) dst.p[o + i] += w * p[i];
	for (let i = n; i < p.length; i++) dst.p[dst.p.length - 1] += w * p[i];
}

/** addScaled into two sums in one pass (no featured-drop cap). */
function addScaled2(
	a: Dist,
	byA: number,
	wa: number,
	b: Dist,
	byB: number,
	wb: number,
	s: Scaled
): void {
	if (!wa || !wb) {
		addScaled(a, s, wa, byA);
		addScaled(b, s, wb, byB);
		return;
	}
	const { p } = s;
	const ap = a.p;
	const bp = b.p;
	const oa = s.start + byA - a.start;
	const ob = s.start + byB - b.start;
	for (let i = 0; i < p.length; i++) {
		const x = p[i];
		ap[oa + i] += wa * x;
		bp[ob + i] += wb * x;
	}
}

/** A finished sum as a state's refund. */
function scaled(d: Dist): Scaled {
	const t = trimTails(d);
	return t ? { ...t, w: 1 } : NONE;
}

/** The refund so far plus one drop's value. */
function valued(d: Dist, vals: Values): Scaled {
	if (d.p.length === 0) return NONE;
	const p = new Float64Array(d.p.length + VALUE_SG[2]);
	for (let j = 0; j < 3; j++) {
		const wj = vals[j];
		if (!wj) continue;
		const o = VALUE_SG[j];
		for (let i = 0; i < d.p.length; i++) p[o + i] += wj * d.p[i];
	}
	return scaled({ start: d.start, p });
}

/** Drops the far tails of a refund distribution (entries below TAIL × its largest entry); null when it is empty. */
function trimTails(d: Dist): Dist | null {
	let max = 0;
	for (let i = 0; i < d.p.length; i++) if (d.p[i] > max) max = d.p[i];
	if (max === 0) return null;
	const cut = max * TAIL;
	let lo = 0;
	let hi = d.p.length - 1;
	while (lo < hi && d.p[lo] < cut) lo++;
	while (hi > lo && d.p[hi] < cut) hi--;
	if (lo === 0 && hi === d.p.length - 1) return d;
	return { start: d.start + lo, p: d.p.slice(lo, hi + 1) };
}
