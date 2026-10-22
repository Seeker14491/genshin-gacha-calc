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
//   refund given its pull count has its own distribution. The featured trio's copies are tracked
//   exactly; the off-banner pool's ownership is its expectation after the 4★s so far, an
//   approximation measured by the simulator.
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

/**
 * Tail cuts of the refund distributions (§2.8 exception): each 4★ or pull cuts at most this share of
 * the largest entry from any entry of the whole, shared out over the states and drop counts. Over
 * 1,500 pulls the cuts still move no entry by more than that (checked against exact walks).
 */
const TAIL = 1e-24;

export interface FourStarSpec {
	banner: Banner;
	t: number;
	/** Expected off-banner 4★ character drops earlier in the plan. */
	poolDropsBefore: number;
}

/** Where a featured drop goes from a trio state: its probability, refund and the state after it. */
interface TrioMove {
	p: number;
	refund: number;
	next: number;
}

/**
 * Featured drops by trio state: the copies pulled of each unmaxed featured character, sorted and
 * capped at COPIES_TO_C6 (one at C6 pays like a maxed one). State 0 owns none of them. On the weapon
 * banner the featured 4★s are weapons, so there is one state.
 */
function trioMoves(banner: Banner, unmaxed: number): TrioMove[][] {
	if (banner === 'weapon') return [[{ p: 1, refund: STARGLITTER.weapon4, next: 0 }]];
	const states: number[][] = [];
	const build = (s: number[]) => {
		if (s.length === unmaxed) states.push(s);
		else for (let c = s.at(-1) ?? 0; c <= COPIES_TO_C6; c++) build([...s, c]);
	};
	build([]);
	const index = new Map(states.map((s, i) => [s.join(), i]));
	const share = 1 / POOLS.featured4;
	const maxed = POOLS.featured4 - unmaxed;
	return states.map((s, i) => {
		const moves: TrioMove[] = [];
		if (maxed) moves.push({ p: maxed * share, refund: STARGLITTER.char4[2], next: i });
		s.forEach((c, j) => {
			if (j > 0 && s[j - 1] === c) {
				moves[moves.length - 1].p += share;
				return;
			}
			const next = [...s];
			next[j] = Math.min(c + 1, COPIES_TO_C6);
			next.sort((a, b) => a - b);
			const refund = STARGLITTER.char4[copyTier(c)];
			moves.push({ p: share, refund, next: index.get(next.join())! });
		});
		return moves;
	});
}

/**
 * Streams Q_L, the distribution of an objective's 4★ refund over its first L pulls, for
 * L = 0, 1, 2, … The 4★ chain starts from its stationary state.
 *
 * When 4★s drop depends only on 4★ pity, and what drops (featured or not, and which character) only
 * on the drops before, so the two run separately: Q_L = Σ_n P(n 4★s in L pulls) · D_n, with D_n the
 * refund of the first n 4★s. (At the stationary start, pity and the 4★ guarantee are independent.)
 *
 * The featured trio (a fresh one per character objective) is tracked exactly: each state of D_n
 * carries the copies pulled of every unmaxed featured character, so a drop pays 0, 2 or 5 by the
 * copies its character really has. Off-banner characters pay by their expected ownership after the
 * 4★s so far, which is close to exact for a pool of 45.
 */
export class FourStarRefunds {
	/** Pulls made so far (Q_L is the distribution after L pulls). */
	L = 0;
	private readonly moves: TrioMove[][];
	/** Expected off-banner characters per 4★. */
	private readonly offShare: number;
	/** 4★s so far after L pulls, by 4★ pity. */
	private counts: Dist[];
	/** D_n for n = 0, 1, …, extended on demand. */
	private readonly byDrops: Dist[] = [];
	/** Refund after the last D_n's drops, by state g·S + trio state (g = 1: next 4★ featured). */
	private states: Dist[];

	constructor(private readonly spec: FourStarSpec) {
		const { banner } = spec;
		const { hard } = FOUR_STAR[banner];
		const unmaxed =
			banner === 'character' ? POOLS.featured4 - maxedCount(POOLS.featured4, spec.t) : 0;
		this.moves = trioMoves(banner, unmaxed);
		const rates = fourStarRates(banner);
		this.offShare = rates.offCharacter / rates.all;
		const pi = stationary4(banner);
		const one = (w: number): Dist => ({ start: 0, p: Float64Array.of(w) });
		this.counts = Array.from({ length: hard }, (_, k) => one(pi[k * 2] + pi[k * 2 + 1]));
		const S = this.moves.length;
		this.states = Array.from({ length: 2 * S }, () => sum(1, 0));
		for (let g = 0; g < 2; g++) {
			let w = 0;
			for (let k = 0; k < hard; k++) w += pi[k * 2 + g];
			this.states[g * S] = one(w);
		}
		this.byDrops.push(one(1));
	}

	/** Values of an off-banner 4★ after n 4★s. */
	private otherValues(n: number): Values {
		const { banner, t, poolDropsBefore } = this.spec;
		const { offCharacter } = FOUR_STAR[banner];
		const poolMaxed = maxedCount(POOLS.offBanner4, t) / POOLS.offBanner4;
		const lambda = (poolDropsBefore + this.offShare * n) / POOLS.offBanner4;
		const pool = charValues(poolMaxed, Math.exp(-lambda), poissonTail(lambda, COPIES_TO_C6));
		return [
			offCharacter * pool[0],
			offCharacter * pool[1] + (1 - offCharacter),
			offCharacter * pool[2]
		];
	}

	/** D_n, the refund of the first n 4★s. */
	private drops(n: number): Dist {
		const { featured: pFeat } = FOUR_STAR[this.spec.banner];
		const S = this.moves.length;
		while (this.byDrops.length <= n) {
			const other = this.otherValues(this.byDrops.length - 1);
			const into = (ranges: [number, number][]) => ranges.map(([lo, hi]) => sum(lo, hi));
			const lo = new Array<number>(2 * S).fill(Infinity);
			const hi = new Array<number>(2 * S).fill(-Infinity);
			const reach = (i: number, d: Dist, by: number) => {
				lo[i] = Math.min(lo[i], d.start + by);
				hi[i] = Math.max(hi[i], d.start + d.p.length - 1 + by);
			};
			this.states.forEach((d, i) => {
				if (!d.p.length) return;
				const s = i % S;
				for (const m of this.moves[s]) reach(m.next, d, m.refund);
				if (i < S) reach(S + s, d, VALUE_SG[2]);
				if (i < S) reach(S + s, d, 0);
			});
			const next = into(lo.map((l, i) => [l, hi[i]]));
			// A featured 4★ (always after an off-banner one), or an off-banner one with its value.
			this.states.forEach((d, i) => {
				if (!d.p.length) return;
				const s = i % S;
				const pf = i < S ? pFeat : 1;
				for (const m of this.moves[s]) addScaled(next[m.next], d, pf * m.p, m.refund);
				if (i < S)
					for (let j = 0; j < 3; j++) addScaled(next[S + s], d, (1 - pf) * other[j], VALUE_SG[j]);
			});
			const total = mix(next);
			let top = 0;
			for (let i = 0; i < total.p.length; i++) top = Math.max(top, total.p[i]);
			const cut = (TAIL * top) / (2 * S);
			this.states = next.map((d) => trimTails(d, cut) ?? sum(1, 0));
			this.byDrops.push(total);
		}
		return this.byDrops[n];
	}

	/** Q_L for the current L, then advances to L + 1. */
	next(): Dist {
		const { banner } = this.spec;
		const hard = this.counts.length;
		const n = mix(this.counts);
		const Ds: Dist[] = [];
		for (let i = 0; i < n.p.length; i++) Ds.push(this.drops(n.start + i));
		const out = mix(Ds, n.p);
		let top = 0;
		for (let i = 0; i < out.p.length; i++) top = Math.max(top, out.p[i]);
		// One more pull: a 4★ resets pity and adds a drop.
		const lo = Math.min(...this.counts.map((d) => (d.p.length ? d.start : Infinity)));
		const hi = Math.max(...this.counts.map((d) => d.start + d.p.length - 1));
		const next = this.counts.map((d, k) => (k === 0 ? sum(lo + 1, hi + 1) : sum(1, 0)));
		for (let k = 0; k < hard; k++) {
			const d = this.counts[k];
			if (!d.p.length) continue;
			const r = rate4(banner, k + 1);
			if (r < 1) next[k + 1] = { start: d.start, p: d.p.map((x) => x * (1 - r)) };
			addScaled(next[0], d, r, 1);
		}
		// Every count feeds every refund entry, so what is cut here is a total: at most TAIL of the
		// refund's largest entry, over all pities and both ends.
		const budget = (TAIL * top) / (2 * hard);
		this.counts = next.map((d) => trimMass(d, budget) ?? sum(1, 0));
		this.L++;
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

/** A zeroed sum over [lo, hi], or an empty one. */
function sum(lo: number, hi: number): Dist {
	return lo > hi
		? { start: 0, p: new Float64Array(0) }
		: { start: lo, p: new Float64Array(hi - lo + 1) };
}

/** The range [lo, hi] the non-empty distributions cover. */
function rangeOf(ds: Dist[]): [number, number] {
	let lo = Infinity;
	let hi = -Infinity;
	for (const d of ds) {
		if (!d.p.length) continue;
		lo = Math.min(lo, d.start);
		hi = Math.max(hi, d.start + d.p.length - 1);
	}
	return [lo, hi];
}

/**
 * Σ_i w_i·d_i (w omitted: all 1). Both loops sit in one function, which V8 optimizes far better than
 * the same loop inlined call by call.
 */
function mix(ds: Dist[], w?: ArrayLike<number>): Dist {
	const out = sum(...rangeOf(ds));
	const q = out.p;
	for (let j = 0; j < ds.length; j++) {
		const wj = w ? w[j] : 1;
		if (!wj) continue;
		const { p } = ds[j];
		const o = ds[j].start - out.start;
		for (let i = 0; i < p.length; i++) q[o + i] += wj * p[i];
	}
	return out;
}

/** Adds w·p to a sum, shifted by `by`. */
function addScaled(dst: Dist, s: Dist, w: number, by: number): void {
	if (!w) return;
	const { p } = s;
	const q = dst.p;
	const o = s.start + by - dst.start;
	for (let i = 0; i < p.length; i++) q[o + i] += w * p[i];
}

/** Drops at most `budget` of mass (and any zeros) from each end of a distribution; null when none is left. */
function trimMass(d: Dist, budget: number): Dist | null {
	let lo = 0;
	let hi = d.p.length - 1;
	for (let cut = 0; lo <= hi && cut + d.p[lo] <= budget; lo++) cut += d.p[lo];
	if (lo > hi) return null;
	for (let cut = 0; cut + d.p[hi] <= budget; hi--) cut += d.p[hi];
	if (lo === 0 && hi === d.p.length - 1) return d;
	return { start: d.start + lo, p: d.p.slice(lo, hi + 1) };
}

/** Drops the entries below `cut` (or zero) at either end of a distribution; null when none is left. */
function trimTails(d: Dist, cut: number): Dist | null {
	const keep = (x: number) => x > 0 && x >= cut;
	let lo = 0;
	let hi = d.p.length - 1;
	while (lo <= hi && !keep(d.p[lo])) lo++;
	if (lo > hi) return null;
	while (!keep(d.p[hi])) hi--;
	if (lo === 0 && hi === d.p.length - 1) return d;
	return { start: d.start + lo, p: d.p.slice(lo, hi + 1) };
}
