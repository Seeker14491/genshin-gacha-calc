// Starglitter refunds (PLAN.md §1.5, §1.7, §2.6). The slider t is the share of non-target characters
// already at C6 when the plan starts, applied per group as a whole number of characters
// (round(t·size)); the rest start unowned. A phase's featured trio can instead start at the
// player's actual levels. Copies pulled during the plan count toward ownership.
//
// - Target characters and 5★ weapons pay known amounts.
// - Lost 50/50s and Chronicled misses: the copy-count multiset of a pool's unmaxed 5★ characters is
//   tracked exactly (`FiveStarPool`): the 8 standard 5★s across the plan, or a Chronicled Wish's
//   other 5★ characters within one objective. Which character a loss gives never depends on timing,
//   so the refund of an objective's losses depends only on how many there were.
// - 4★s: refunds are random, from the 4★ pity chain (`FourStarRefunds`). The 4★ process runs
//   independently of the 5★ one (a 5★ only pushes a due 4★ back one pull), so an objective's 4★
//   refund given its pull count has its own distribution. The featured trio's copies are tracked
//   exactly, and so are a Chronicled Wish's 4★ characters (`ListRefunds`); an Event banner's
//   off-banner pool's ownership is its expectation after the 4★s so far, an approximation measured
//   by the simulator.
import type { FeaturedFourStars } from '../plan/types';
import { mean, type Dist } from '../dist/pmf';
import { Lru } from '../lru';
import { COPIES_TO_C6, FEATURED_4, FOUR_STAR, STARGLITTER, type PityBanner } from './params';

/** Characters of a group of `size` already at C6 for slider value t. */
export const maxedCount = (size: number, t: number) => Math.round(size * t);

/** Index into a character refund table: new, a copy that adds C1–C6, or beyond C6. */
export const copyTier = (copiesBefore: number) =>
	copiesBefore === 0 ? 0 : copiesBefore < COPIES_TO_C6 ? 1 : 2;

/** Refund for a target character copy that brings it to constellation `level` (0 = C0 … 6). */
export const targetCopyRefund = (level: number) => STARGLITTER.char5[level === 0 ? 0 : 1];

// -- Lost 50/50s and Chronicled misses (5★ characters) ---------------------------------------------

/** Copies pulled so far of each unmaxed member, sorted, capped at COPIES_TO_C6. */
type Owned = number[];
const keyOf = (o: Owned) => o.join(',');
const parse = (k: string): Owned => (k ? k.split(',').map(Number) : []);

/**
 * The ownership process of a pool of `size` 5★ characters: the standard 5★s a lost 50/50 gives, or
 * the other 5★ characters of a Chronicled Wish a miss on a character path gives. Each
 * loss gives one of them uniformly at random; the round(t·size) maxed ones always pay 25, the
 * others pay by the copies pulled so far.
 */
export class FiveStarPool {
	readonly maxed: number;
	private readonly after: Map<string, number>[] = [];

	constructor(
		readonly t: number,
		readonly size: number
	) {
		this.maxed = maxedCount(size, t);
		const start = new Array(size - this.maxed).fill(0);
		this.after.push(new Map([[keyOf(start), 1]]));
	}

	private step(state: Owned): { p: number; refund: number; next: Owned }[] {
		const n = this.size;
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
export function rate4(banner: PityBanner, k: number): number {
	const c = FOUR_STAR[banner];
	return k >= c.hard ? 1 : k >= c.softAt ? c.soft : c.base;
}

const stationaryCache = new Map<PityBanner, Float64Array>();

/** The next 4★ is guaranteed featured after an off-banner one, on banners with featured 4★s. */
const hasGuarantee = (banner: PityBanner) => FOUR_STAR[banner].featured > 0;

/**
 * Stationary distribution of the 4★ chain, index k·2 + g: k pulls since the last 4★ (0 … hard − 1)
 * and g = 1 when the next 4★ is guaranteed featured (never on the Chronicled Wish). Used for an
 * unknown start in Starglitter mode.
 */
export function stationary4(banner: PityBanner): Float64Array {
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
				next[hasGuarantee(banner) ? 1 : 0] += m * r * (1 - pf);
			}
		}
		pi = next;
	}
	stationaryCache.set(banner, pi);
	return pi;
}

/** Long-run 4★ drops per pull: all, featured, and off-banner characters. */
export function fourStarRates(banner: PityBanner) {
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

function startMarginals(banner: PityBanner, start?: Float64Array) {
	const { hard } = FOUR_STAR[banner];
	const pi = start ?? stationary4(banner);
	const G = start && !hasGuarantee(banner) ? 1 : 2;
	// A pushed 4★ and one at hard − 1 both drop on the next non-5★.
	const pity = new Float64Array(hard);
	const guarantee = new Float64Array(2);
	pi.forEach((w, i) => {
		pity[Math.min(hard - 1, Math.floor(i / G))] += w;
		guarantee[i % G] += w;
	});
	return { pity, guarantee };
}

const skipCache = new Map<PityBanner, number>();

/**
 * 4★ drops lost to one 5★ pull, in pulls of the long-run 4★ rate. A 5★ takes priority, so no 4★
 * drops on its pull, but 4★ pity still advances and a due 4★ comes on a later pull: the 4★ is
 * delayed, not lost, and the process loses only part of a pull (about 0.3). Computed from the
 * given state just before it (stationary by default) as the difference in long-run drop counts.
 */
export function fiveStarPullLoss(banner: PityBanner, before?: Float64Array): number {
	let c = skipCache.get(banner);
	if (!before && c !== undefined) return c;
	const { pity: start } = startMarginals(banner, before);
	const hard = start.length;
	const drops = (skip: boolean) => {
		let s = start.slice();
		let next = new Float64Array(hard);
		let n = 0;
		for (let t = 0; t < 400; t++) {
			next.fill(0);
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
			const prev = s;
			s = next;
			next = prev;
		}
		return n;
	};
	c = Math.min(1, Math.max(0, (drops(false) - drops(true)) / fourStarRates(banner).all));
	if (!before) skipCache.set(banner, c);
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

const logFact = [0];

/** Binomial(n, p) as a distribution, with at most `budget` of mass cut from each end. */
function binomial(n: number, p: number, budget: number): Dist {
	if (p <= 0 || p >= 1 || n === 0) return { start: p >= 1 ? n : 0, p: Float64Array.of(1) };
	while (logFact.length <= n) logFact.push(logFact.at(-1)! + Math.log(logFact.length));
	const lp = Math.log(p);
	const lq = Math.log1p(-p);
	const out = new Float64Array(n + 1);
	for (let x = 0; x <= n; x++)
		out[x] = Math.exp(logFact[n] - logFact[x] - logFact[n - x] + x * lp + (n - x) * lq);
	return trimMass({ start: 0, p: out }, budget)!;
}

const copiesSum = [0];

/** Starglitter from the first x copies of a 4★ character that starts unowned. */
function copiesRefund(x: number): number {
	while (copiesSum.length <= x) {
		const c = copiesSum.length - 1;
		copiesSum.push(copiesSum[c] + STARGLITTER.char4[copyTier(c)]);
	}
	return copiesSum[x];
}

/**
 * The Chronicled Wish's 4★ characters (§2.6): R_K, the Starglitter of K drops that each go to one of
 * the wish's `size` characters uniformly at random, the `maxed` of them paying 5 a copy and the rest
 * starting unowned. Built a character at a time: of k drops on j + 1 characters, one of them gets
 * Binomial(k, 1/(j + 1)) and the other j share the rest uniformly, so each layer is exact. The maxed
 * characters join as one block (their copies all pay the same). Rows grow on demand.
 */
class ListRefunds {
	/** The first group's refund for x copies, then each later group's share and refund. */
	private readonly first: (x: number) => number;
	private readonly split: { p: number; refund: (x: number) => number }[] = [];
	/** layers[j][k]: refund of k drops on the first j + 1 groups. */
	private readonly layers: Dist[][];
	private readonly budget: number;

	constructor(size: number, maxed: number, tail: number) {
		const unmaxed = size - maxed;
		const flat = (x: number) => STARGLITTER.char4[2] * x;
		this.first = unmaxed ? copiesRefund : flat;
		for (let j = 1; j < unmaxed; j++) this.split.push({ p: 1 / (j + 1), refund: copiesRefund });
		if (maxed && unmaxed) this.split.push({ p: maxed / size, refund: flat });
		this.layers = [[], ...this.split.map((): Dist[] => [])];
		// Each layer cuts at most this much from each end of a row's binomial split and of the row, so
		// a row of the last layer is short by at most tail / 2 in all.
		this.budget = tail / (8 * this.layers.length);
	}

	/** R_K. */
	get(K: number): Dist {
		while (this.layers[0].length <= K) {
			const k = this.layers[0].length;
			this.layers[0].push({ start: this.first(k), p: Float64Array.of(1) });
			this.split.forEach(({ p, refund }, j) => {
				const prev = this.layers[j];
				const b = binomial(k, p, this.budget);
				let lo = Infinity;
				let hi = -Infinity;
				for (let i = 0; i < b.p.length; i++) {
					const x = b.start + i;
					const d = prev[k - x];
					if (!d.p.length) continue;
					lo = Math.min(lo, d.start + refund(x));
					hi = Math.max(hi, d.start + d.p.length - 1 + refund(x));
				}
				const row = sum(lo, hi);
				for (let i = 0; i < b.p.length; i++) {
					const x = b.start + i;
					addScaled(row, prev[k - x], b.p[i], refund(x));
				}
				this.layers[j + 1].push(trimMass(row, this.budget) ?? sum(1, 0));
			});
		}
		return this.layers.at(-1)![K];
	}
}

/** Shared by the refund tables of one wish; a list of 99 can hold tens of MB, so only a few. */
const listCache = new Lru<ListRefunds>(4);

function listRefunds(size: number, maxed: number, tail: number): ListRefunds {
	return listCache.getOr(`${size}|${maxed}|${tail}`, () => new ListRefunds(size, maxed, tail));
}

/**
 * Tail cuts of the refund distributions (§2.8 exception): each pull cuts at most this much
 * probability from the drop counts, and each 4★ at most this much from the refund states. Every
 * later step keeps or loses mass, so after L pulls no entry of Q_L is low by more than 2L · TAIL.
 */
export const TAIL = 1e-30;

export interface FourStarSpec {
	/** Known or carried start, indexed by pity and then guarantee (no guarantee on Chronicled). */
	start?: Float64Array;
	/** Initial levels of the current Character Event trio, also in the Weapon Event pool. */
	featured4?: FeaturedFourStars;
	banner: PityBanner;
	t: number;
	/** Expected off-banner 4★ character drops earlier in the plan (Event banners). */
	poolDropsBefore: number;
	/**
	 * Weapon banner: expected featured 4★ drops of the current trio earlier in the plan, from the
	 * latest character phase. Default 0.
	 */
	trioDropsBefore?: number;
	/**
	 * The 4★ characters a non-featured character drop comes from: the character banner's off-banner
	 * ones, the weapon banner's (all of them, `eventPool4`: the off-banner ones and the current
	 * trio), or a Chronicled Wish's list (fresh for each objective).
	 */
	pool: number;
	/** The tail cut, TAIL unless a test turns it off. */
	tail?: number;
	/**
	 * Character banner: the trio's state at the start, a distribution over `trioMovesFor(t)`'s states
	 * (PLAN.md §1.7): the copies already pulled of its unmaxed members, carried from a linked
	 * objective. Left out, the trio starts at the phase's levels or the slider default.
	 */
	trioStart?: Float64Array;
}

/** Where a featured drop goes from a trio state: its probability, refund and the state after it. */
export interface TrioMove {
	p: number;
	refund: number;
	next: number;
}

/**
 * Featured drops by trio state: the copies pulled of each unmaxed featured character, sorted and
 * capped at COPIES_TO_C6 (one at C6 pays like a maxed one). State 0 owns none of them. On the weapon
 * banner the featured 4★s are weapons, and the Chronicled Wish has none, so there is one state.
 */
function trioMoves(banner: PityBanner, unmaxed: number): TrioMove[][] {
	if (banner === 'character') return characterTrioMoves(unmaxed);
	return [[{ p: 1, refund: STARGLITTER.weapon4, next: 0 }]];
}

interface Trio {
	/** Each state's copies of the unmaxed members, sorted. */
	states: number[][];
	moves: TrioMove[][];
}

const trioCache = new Map<number, Trio>();

/** The character banner's trio with `unmaxed` unmaxed members, memoized. */
function characterTrio(unmaxed: number): Trio {
	let trio = trioCache.get(unmaxed);
	if (!trio) trioCache.set(unmaxed, (trio = buildTrio(unmaxed)));
	return trio;
}

const characterTrioMoves = (unmaxed: number) => characterTrio(unmaxed).moves;

// Copies owned of the members that start below C6, sorted like the trio's states.
function trioCopies(t: number, levels?: FeaturedFourStars): number[] {
	if (!levels) return Array<number>(FEATURED_4 - maxedCount(FEATURED_4, t)).fill(0);
	return levels
		.filter((c) => c < 6)
		.map((c) => c + 1)
		.sort((a, b) => a - b);
}

/** Members already at C6 always pay 5 and need no state. */
export const trioMovesFor = (
	t: number,
	levels?: FeaturedFourStars
): readonly (readonly TrioMove[])[] => characterTrioMoves(trioCopies(t, levels).length);

/** The copies of the unmaxed members in each of `trioMovesFor(t)`'s states, sorted. */
export const trioStatesFor = (t: number): readonly (readonly number[])[] =>
	characterTrio(FEATURED_4 - maxedCount(FEATURED_4, t)).states;

/** A fresh trio for the phase's levels, falling back to the slider. */
export function freshTrio(t: number, levels?: FeaturedFourStars): Float64Array {
	const copies = trioCopies(t, levels);
	const { states } = characterTrio(copies.length);
	const mu = new Float64Array(states.length);
	const index = levels ? states.findIndex((s) => s.every((c, j) => c === copies[j])) : 0;
	if (index < 0) throw new Error('Invalid featured 4★ levels');
	mu[index] = 1;
	return mu;
}

function buildTrio(unmaxed: number): Trio {
	const states: number[][] = [];
	const build = (s: number[]) => {
		if (s.length === unmaxed) states.push(s);
		else for (let c = s.at(-1) ?? 0; c <= COPIES_TO_C6; c++) build([...s, c]);
	};
	build([]);
	const index = new Map(states.map((s, i) => [s.join(), i]));
	const share = 1 / FEATURED_4;
	const maxed = FEATURED_4 - unmaxed;
	const moves = states.map((s, i) => {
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
	return { states, moves };
}

/**
 * Streams Q_L, the distribution of an objective's 4★ refund over its first L pulls, for
 * L = 0, 1, 2, … The 4★ chain starts from the entered or carried state, or its stationary prior.
 *
 * When 4★s drop depends only on 4★ pity, and what drops (featured or not, and which character) only
 * on the drops before, so the two run separately: Q_L = Σ_n P(n 4★s in L pulls) · D_n, with D_n the
 * refund of the first n 4★s. Pity and guarantee are independent at a known or stationary start.
 * On returning to a banner we use their separate marginals.
 *
 * The featured trio (a fresh one per phase) is tracked exactly: each state of D_n
 * carries the copies pulled of every unmaxed featured character, so a drop pays 0, 2 or 5 by the
 * copies its character really has. Off-banner characters pay by their expected ownership after the
 * 4★s so far, which is close to exact for an off-banner pool of 37 or more. The weapon banner also
 * gives the current trio, whose expected ownership adds its featured drops on the character banner.
 *
 * On the Chronicled Wish every 4★ is a weapon or a character of the wish's list (a fresh one per
 * objective), independently of the drops before: there is no featured 4★ and no guarantee. D_n is
 * then exact, a binomial mix over the list's share of the n drops (`chronicledDrops`). Giving each
 * drop its exact value distribution but leaving out the dependence between drops is not enough: on a
 * list of 4 it overstates the spread of the first-copy count about threefold after ten 4★s, which
 * the simulator saw as a 0.2 pp bias.
 */
export class FourStarRefunds {
	/** Pulls made so far (Q_L is the distribution after L pulls). */
	L = 0;
	private readonly moves: TrioMove[][];
	/** Expected off-banner characters per 4★. */
	private readonly offShare: number;
	/** Expected off-banner drops through each Event 4★ count, including guarantees. */
	private readonly offByDrops: number[] = [0];
	/** 4★s so far after L pulls, by 4★ pity. */
	private counts: Dist[];
	/** D_n for n = 0, 1, …, extended on demand. */
	private readonly byDrops: Dist[] = [];
	/** Refund after the last D_n's drops, by state g·S + trio state (g = 1: next 4★ featured). */
	private states: Dist[];
	/** Each of `states`' mass, kept alongside them (the tail cuts it leaves out are below 10⁻²⁹). */
	private masses: Float64Array;
	/** The trio's state after n 4★s, for n = 0, 1, … alongside D_n (not on the Chronicled Wish). */
	private readonly trioByDrops: Float64Array[] = [];
	/** The 4★ count distribution behind the last Q_L returned: how many 4★s its pulls gave. */
	lastCounts: Dist = { start: 0, p: Float64Array.of(1) };
	/** Chronicled Wish: refunds of its 4★ characters. */
	private list?: ListRefunds;

	constructor(private readonly spec: FourStarSpec) {
		const { banner } = spec;
		if (!(spec.pool >= 1)) throw new Error('4★ pool size');
		if (!(spec.t >= 0 && spec.t <= 1)) throw new Error('Slider value outside [0, 1]');
		const unmaxed = banner === 'character' ? trioCopies(spec.t, spec.featured4).length : 0;
		this.moves = trioMoves(banner, unmaxed);
		const rates = fourStarRates(banner);
		this.offShare = rates.offCharacter / rates.all;
		const { pity, guarantee } = startMarginals(banner, spec.start);
		const one = (w: number): Dist => ({ start: 0, p: Float64Array.of(w) });
		this.counts = Array.from(pity, one);
		const S = this.moves.length;
		const mu =
			spec.trioStart ??
			(banner === 'character' && spec.featured4 ? freshTrio(spec.t, spec.featured4) : undefined);
		if (mu && (banner !== 'character' || mu.length !== S)) throw new Error('Trio start states');
		this.states = Array.from({ length: 2 * S }, () => sum(1, 0));
		this.masses = new Float64Array(2 * S);
		const put = (i: number, w: number) => {
			this.states[i] = one(w);
			this.masses[i] = w;
		};
		for (let g = 0; g < 2; g++) {
			const w = guarantee[g];
			if (!(w > 0)) continue;
			if (!mu) put(g * S, w);
			else for (let s = 0; s < S; s++) if (mu[s] > 0) put(g * S + s, w * mu[s]);
		}
		this.byDrops.push(one(1));
		if (banner !== 'chronicled') this.trioByDrops.push(this.trioMarginal());
	}

	/** The trio's state now, from the refund states' masses. */
	private trioMarginal(): Float64Array {
		const S = this.moves.length;
		const mu = new Float64Array(S);
		let mass = 0;
		this.masses.forEach((m, i) => {
			mu[i % S] += m;
			mass += m;
		});
		for (let s = 0; s < S; s++) mu[s] /= mass;
		return mu;
	}

	/**
	 * The trio's state after the 4★s of `counts` (a distribution over how many there were), on an
	 * Event banner: a distribution over `trioMovesFor(t)`'s states on the character banner.
	 */
	trioAfter(counts: Dist): Float64Array {
		if (this.spec.banner === 'chronicled') throw new Error('No trio on the Chronicled Wish');
		const S = this.moves.length;
		const out = new Float64Array(S);
		for (let i = 0; i < counts.p.length; i++) {
			const w = counts.p[i];
			if (!w) continue;
			const n = counts.start + i;
			this.drops(n);
			const mu = this.trioByDrops[n];
			for (let s = 0; s < S; s++) out[s] += w * mu[s];
		}
		return out;
	}

	/**
	 * Values of an off-banner 4★ on an Event banner after n 4★s. On the weapon banner three of the
	 * pool's characters are the current trio, starting at the same levels as on the character
	 * banner, with the expected additional copies from its featured drops.
	 */
	private otherValues(n: number): Values {
		const { banner, t, poolDropsBefore, trioDropsBefore = 0, pool: size } = this.spec;
		const { offCharacter } = FOUR_STAR[banner];
		const off = this.spec.start ? this.offByDrops[n] * offCharacter : this.offShare * n;
		const lambda = (poolDropsBefore + off) / size;
		const group = (members: number, maxed: number, l: number) =>
			charValues(maxed / members, Math.exp(-l), poissonTail(l, COPIES_TO_C6)).map(
				(v) => (v * members) / size
			);
		const trio = banner === 'weapon' ? FEATURED_4 : 0;
		const parts = [group(size - trio, maxedCount(size - trio, t), lambda)];
		if (trio) {
			const l = lambda + trioDropsBefore / FEATURED_4;
			if (!this.spec.featured4) parts.push(group(trio, maxedCount(trio, t), l));
			else
				for (const level of this.spec.featured4) {
					const owned = level + 1;
					const values = charValues(
						0,
						owned ? 0 : Math.exp(-l),
						poissonTail(l, COPIES_TO_C6 - owned)
					);
					parts.push(values.map((v) => v / size));
				}
		}
		const pool = [0, 1, 2].map((j) => parts.reduce((a, v) => a + v[j], 0));
		return [
			offCharacter * pool[0],
			offCharacter * pool[1] + (1 - offCharacter),
			offCharacter * pool[2]
		];
	}

	/**
	 * Chronicled Wish D_n: each 4★ is a weapon or a list character, independently, so the n 4★s hold
	 * K ~ Binomial(n, offCharacter) list characters and D_n = Σ_K P(K) · (R_K + 2·(n − K)).
	 */
	private chronicledDrops(n: number): Dist {
		const { t, pool: size } = this.spec;
		// Cuts: the binomial and D_n at most tail / 4 each, the rows R_K at most tail / 2 (one 4★'s TAIL).
		const budget = (this.spec.tail ?? TAIL) / 8;
		this.list ??= listRefunds(size, maxedCount(size, t), this.spec.tail ?? TAIL);
		const k = binomial(n, FOUR_STAR.chronicled.offCharacter, budget);
		const rows: Dist[] = [];
		for (let i = 0; i < k.p.length; i++) {
			const K = k.start + i;
			const r = this.list.get(K);
			rows.push({ start: r.start + STARGLITTER.weapon4 * (n - K), p: r.p });
		}
		return trimMass(mix(rows, k.p), budget) ?? sum(1, 0);
	}

	/** D_n, the refund of the first n 4★s. */
	private drops(n: number): Dist {
		const { banner } = this.spec;
		if (banner === 'chronicled') {
			while (this.byDrops.length <= n) this.byDrops.push(this.chronicledDrops(this.byDrops.length));
			return this.byDrops[n];
		}
		const { featured: pFeat } = FOUR_STAR[banner];
		const S = this.moves.length;
		// After an off-banner 4★, the guaranteed states S … 2S − 1 (none on the Chronicled Wish).
		const off = hasGuarantee(banner) ? S : 0;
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
				if (i >= S || pFeat > 0) for (const m of this.moves[s]) reach(m.next, d, m.refund);
				if (i < S) reach(off + s, d, VALUE_SG[2]);
				if (i < S) reach(off + s, d, 0);
			});
			const next = into(lo.map((l, i) => [l, hi[i]]));
			const masses = new Float64Array(2 * S);
			let offMass = 0;
			// A featured 4★ (always after an off-banner one), or an off-banner one with its value.
			this.states.forEach((d, i) => {
				if (!d.p.length) return;
				const s = i % S;
				const pf = i < S ? pFeat : 1;
				const mass = this.masses[i];
				if (pf > 0)
					for (const m of this.moves[s]) {
						addScaled(next[m.next], d, pf * m.p, m.refund);
						masses[m.next] += pf * m.p * mass;
					}
				if (i < S) {
					offMass += (1 - pf) * mass;
					for (let j = 0; j < 3; j++) addScaled(next[off + s], d, (1 - pf) * other[j], VALUE_SG[j]);
					masses[off + s] += (1 - pf) * (other[0] + other[1] + other[2]) * mass;
				}
			});
			this.offByDrops.push(this.offByDrops.at(-1)! + offMass);
			this.masses = masses;
			this.byDrops.push(mix(next));
			const budget = (this.spec.tail ?? TAIL) / (4 * S); // two ends of 2S states
			this.states = next.map((d) => trimMass(d, budget) ?? sum(1, 0));
			this.trioByDrops.push(this.trioMarginal());
		}
		return this.byDrops[n];
	}

	/** Expected drops for an Event row already streamed. */
	eventDrops(counts: Dist) {
		let off = 0;
		for (let i = 0; i < counts.p.length; i++)
			off += counts.p[i] * this.offByDrops[counts.start + i];
		return {
			featured: mean(counts) - off,
			offCharacter: off * FOUR_STAR[this.spec.banner].offCharacter
		};
	}

	/** Q_L for the current L, then advances to L + 1. */
	next(): Dist {
		const { banner } = this.spec;
		const hard = this.counts.length;
		const n = mix(this.counts);
		const Ds: Dist[] = [];
		for (let i = 0; i < n.p.length; i++) Ds.push(this.drops(n.start + i));
		const out = mix(Ds, n.p);
		this.lastCounts = n;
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
		const budget = (this.spec.tail ?? TAIL) / (2 * hard); // two ends of each pity
		this.counts = next.map((d) => trimMass(d, budget) ?? sum(1, 0));
		this.L++;
		return out;
	}
}

// Drop timing and which member is drawn are independent of starting ownership. For the
// slider's mean alone, each unowned member of a group therefore costs the same expected
// refund relative to C6. Compute those differences once with the regular refund model.
// The actual plan still needs the full distribution at the chosen ownership.
function previewRates(banner: PityBanner, pool: number, pulls: number) {
	const share = (t: number, featured4?: FeaturedFourStars) => {
		const q = new FourStarRefunds({ banner, t, poolDropsBefore: 0, pool, featured4 });
		for (let L = 0; L < pulls; L++) q.next();
		return mean(q.next()) / (STARGLITTER.perFate * pulls);
	};
	const maxed = share(1);
	// One unowned character keeps even a large Chronicled list down to two groups.
	if (banner === 'chronicled') return { maxed, trio: 0, other: maxed - share((pool - 1) / pool) };
	if (banner === 'weapon') {
		// At the start, a trio member is as likely as any other character in this pool.
		const other = (maxed - share(0)) / pool;
		return { maxed, trio: other, other };
	}
	return {
		maxed,
		trio: maxed - share(1, [-1, 6, 6]),
		other: (maxed - share(0, [6, 6, 6])) / pool
	};
}

const previews = new Lru<ReturnType<typeof previewRates>>(32);

/**
 * Expected 4★ Starglitter over a banner's first `pulls` pulls, as a share of their cost (5 each):
 * the slider's live readout. 5★s are left out, and so is the 4★ pull each one takes. `pool` is the
 * Event off-banner 4★ characters, or a Chronicled Wish's.
 */
export function fourStarRefundShare(
	banner: PityBanner,
	t: number,
	pool: number,
	pulls = 90
): number {
	if (!(t >= 0 && t <= 1)) throw new Error('Slider value outside [0, 1]');
	const rates = previews.getOr([banner, pool, pulls].join('|'), () =>
		previewRates(banner, pool, pulls)
	);
	const other = banner === 'weapon' ? pool - FEATURED_4 : pool;
	return (
		rates.maxed -
		(FEATURED_4 - maxedCount(FEATURED_4, t)) * rates.trio -
		(other - maxedCount(other, t)) * rates.other
	);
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

/** Cuts at most `budget` of mass (and any zeros) from each end of a distribution; null if none is left. */
function trimMass(d: Dist, budget: number): Dist | null {
	let lo = 0;
	let hi = d.p.length - 1;
	for (let cut = 0; lo <= hi && cut + d.p[lo] <= budget; lo++) cut += d.p[lo];
	for (let cut = 0; hi >= lo && cut + d.p[hi] <= budget; hi--) cut += d.p[hi];
	if (lo > hi) return null;
	if (lo === 0 && hi === d.p.length - 1) return d;
	return { start: d.start + lo, p: d.p.slice(lo, hi + 1) };
}
