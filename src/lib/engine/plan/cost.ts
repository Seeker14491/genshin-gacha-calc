// Composition in Starglitter mode (PLAN.md §2.6), in whole Starglitter.
//
// The 5★ pull J needs the budget to cover D = 5J − (4★ refunds before J) − (5★ refunds before J),
// and a milestone reached there needs R = the largest D up to J: Starglitter is spent only after it
// arrives, and between 5★s the need only grows (a pull costs 5 and refunds at most 5). An earlier
// checkpoint can need more than the last one only when a 5★ comes within a few pulls of a large
// refund. Within an objective the model looks one 5★ back: a short last interval is handled exactly
// against the previous 5★'s refund (the requirement is then the previous checkpoint's plus whatever
// that refund does not cover); headroom from older refunds is ignored, and the simulator measures
// the error.
//
// Carried between objectives, per carried state κ, is the deficit O = 5·pulls − refunds received,
// split by its headroom H: O + H is the requirement so far, or O + 5 where that is larger, as the
// next objective's first pull needs 5 (`headroomClass`). A later milestone with local requirement L,
// counted from the deficit, needs O + max(H, L), so never less than the 5★ that ended the objective
// before. The objective's end leaves headroom e + max(0, H − L), where e is what its last 5★
// leaves: its own refund, plus h − Δ after a short last interval that cost Δ less than the refund h
// before it (`EndSlot`).
//
// Within an objective, for each κ and kernel branch, the local pull distribution B_n of the n-th 5★
// is stepped as in pull mode, then mapped to its local deficit through Q_L, the distribution of the
// objective's 4★ refunds over its first L pulls. 5★ refunds before the n-th 5★ follow from n: target
// copies are known per milestone, and a character objective's losses number n − (copies so far).
// Their refund depends on the plan's losses before the objective, carried as a marginal
// distribution. A Chronicled card on a character path prices its 5★s by its chain's records
// (`chronicledRefunds`): before each 5★, its targets' copies so far, each paying by the level it
// brought, and its misses, drawn from a fresh pool of the wish's 5★ characters it doesn't want. On
// a weapon path, and for weapon objectives, every 5★ pays the same.
import { clampDist, convolveEach, negate, shift } from '../dist/cost';
import {
	convolve,
	DistAccumulator,
	end,
	mean,
	pointMass,
	total,
	trim,
	type Dist
} from '../dist/pmf';
import { Lru } from '../lru';
import { characterOutcomes, radianceRates, type CharState } from '../model/character';
import {
	eventPool4,
	FEATURED_4,
	STARGLITTER,
	type EventPools,
	type PityBanner
} from '../model/params';
import {
	fiveStarPullLoss,
	FiveStarPool,
	fourStarRates,
	FourStarRefunds,
	freshTrio,
	type FourStarSpec,
	targetCopyRefund,
	trioMovesFor
} from '../model/starglitter';
import { beforeFiveStar, fiveStep, fourStarStartState } from './fourstar-start';
import type { FeaturedFourStars } from './types';
import { chronicledRefunds, type ChronicledRefunds } from '../model/chronicled';
import {
	carryKey,
	objectiveKernel,
	type Carry,
	type ModelSettings,
	type ObjectiveKernel
} from './kernels';
import {
	chronicledSpec,
	curveCount,
	milestoneCount,
	type NormalizedPlan,
	type NormCharacterObjective,
	type NormChronicledObjective,
	type NormObjective
} from './normalize';
import type { OffsetEntry as Offset, Offsets } from './compose';

/**
 * Plan-wide Starglitter state entering an objective. A Chronicled Wish's pools start fresh with
 * each objective. Its pity carries independently of those pools.
 */
export interface SgContext {
	/** Share of non-target characters at C6 (the slider). */
	t: number;
	/** The Event Wishes' pool sizes. */
	pools: EventPools;
	/** Lost 50/50s earlier in the plan. */
	losses: Dist;
	/** Expected off-banner 4★ character drops on the Event banners earlier in the plan. */
	poolDrops: number;
	/** The current character phase, which may have started with a weapon, or −1 before it. */
	trioGroup: number;
	/** Expected featured 4★ drops of this trio on its character objectives so far. */
	trioDrops: number;
	/**
	 * The current trio's state, over `trioMovesFor(t)`'s states: the copies pulled of its unmaxed
	 * members, as a marginal distribution that a later character objective starts from.
	 */
	trio: Float64Array;
	/** Levels at the beginning of this phase, before any of the plan's drops. */
	featured4?: FeaturedFourStars;
	/** Only banners with an entered start. Carries the 4★ state over 5★ intervals. */
	fourStars: Partial<Record<PityBanner, Float64Array>>;
}

export interface SgStage {
	/** Requirement R (Starglitter) of each of the objective's curves (`curveCount`). */
	milestones: Dist[];
	/**
	 * Deficit after the objective's refunds, per carried state, by headroom (`headroomClass`). Null
	 * if it was computed with no objective after it.
	 */
	next: Offsets | null;
	context: SgContext;
	/** An FFT was used, here or earlier: values below `FFT_FLOOR` are not resolved. */
	fft: boolean;
}

/** Bytes of a stage's probability arrays, which is nearly all it holds. */
export function sgStageBytes(s: SgStage): number {
	let n = s.context.trio.length + s.context.losses.p.length;
	for (const state of Object.values(s.context.fourStars)) n += state.length;
	for (const d of s.milestones) n += d.p.length;
	for (const e of s.next?.values() ?? []) {
		n += e.dist.p.length;
		for (const d of e.headroom?.values() ?? []) n += d.p.length;
	}
	return n * Float64Array.BYTES_PER_ELEMENT;
}

export function initialSgContext(
	t: number,
	pools: EventPools,
	start?: NormalizedPlan['start']
): SgContext {
	const fourStars: SgContext['fourStars'] = {};
	if (start)
		for (const b of ['character', 'weapon', 'chronicled'] as const) {
			const { pity, fourStar } = start[b];
			if (fourStar) fourStars[b] = fourStarStartState(b, pity, fourStar);
		}
	return {
		t,
		pools,
		losses: pointMass(0),
		poolDrops: 0,
		trioGroup: -1,
		trioDrops: 0,
		trio: freshTrio(t),
		fourStars
	};
}

// -- Refund tables ----------------------------------------------------------------------------------

/** Q_L for L = 0, 1, …, extended on demand. */
class RefundTable {
	private rows: Dist[] = [];
	/** How many 4★s row L's pulls gave. */
	private counts: Dist[] = [];
	private readonly stream: FourStarRefunds;

	constructor(spec: FourStarSpec) {
		this.stream = new FourStarRefunds(spec);
	}

	get(L: number): Dist {
		while (this.rows.length <= L) {
			this.rows.push(this.stream.next());
			this.counts.push(this.stream.lastCounts);
		}
		return this.rows[L];
	}

	eventDrops(L: number) {
		this.get(L);
		return this.stream.eventDrops(this.counts[L]);
	}

	/**
	 * The trio's state after a number of pulls weighted by `byRow` (weights by row L, summing to 1),
	 * on the character banner.
	 */
	trioAfter(byRow: number[]): Float64Array {
		const byDrops = new DistAccumulator();
		byRow.forEach((w, L) => {
			if (!w) return;
			this.get(L);
			byDrops.add(this.counts[L], w);
		});
		return this.stream.trioAfter(byDrops.toDist());
	}
}

const tables = new Lru<RefundTable>(8);
const poolCache = new Lru<FiveStarPool>(8);
const recordCache = new Lru<ChronicledRefunds>(8);

/** A Chronicled card's refund records (character path), memoized. */
function chronicledRecords(o: NormChronicledObjective): ChronicledRefunds {
	const spec = chronicledSpec(o);
	const current = o.targets.map((x) => x.current);
	const key = `${spec.needs}:${spec.items}:${spec.fp}${spec.toward}:${current}`;
	return recordCache.getOr(key, () => chronicledRefunds(spec, current));
}

/** Q_L keyed by all inputs to the refund stream, including the phase and banner starts. */
function refundTable(spec: FourStarSpec): RefundTable {
	// Pool ownership moves slowly; a quarter drop is far below the model's resolution.
	const quarter = (x: number) => Math.round(x * 4) / 4;
	const poolDropsBefore = quarter(spec.poolDropsBefore);
	const trioDropsBefore = spec.banner === 'weapon' ? quarter(spec.trioDropsBefore ?? 0) : 0;
	const { banner, t, pool, featured4, start, trioStart } = spec;
	const key = [banner, t, pool, poolDropsBefore, trioDropsBefore, featured4, start, trioStart].join(
		'|'
	);
	return tables.getOr(key, () => new RefundTable({ ...spec, poolDropsBefore, trioDropsBefore }));
}

/**
 * Adds weight w for the end of an objective whose last 5★, its n-th, came at a pull distributed as
 * B: rows of the 4★ chain after J − loss pulls. With known pity the last pull is
 * always a 5★ and adds no 4★. Otherwise use the long-run correction for every 5★.
 */
function addEndRows(byRow: number[], B: Dist, loss: number, w: number): void {
	for (let i = 0; i < B.p.length; i++) {
		if (!B.p[i]) continue;
		const x = Math.max(0, B.start + i - loss);
		const a = Math.floor(x);
		const f = x - a;
		byRow[a] = (byRow[a] ?? 0) + w * B.p[i] * (1 - f);
		if (f) byRow[a + 1] = (byRow[a + 1] ?? 0) + w * B.p[i] * f;
	}
}

/**
 * The current trio after a weapon objective (PLAN.md §1.7): its off-banner 4★ characters come from
 * every 4★ character, the trio's three among them. Their count after L pulls is taken as Poisson
 * with the expected number for that row, accounting for entered pity and guarantees. Each
 * goes to a member at random, a maxed one changing nothing.
 */
function trioAfterWeapon(
	mu: Float64Array,
	byRow: number[],
	t: number,
	pools: EventPools,
	featured4?: FeaturedFourStars,
	offByRow?: number[]
): Float64Array {
	const moves = trioMovesFor(t, featured4);
	const pool = eventPool4(pools, 'weapon');
	const r = (fourStarRates('weapon').offCharacter * FEATURED_4) / pool;
	// P(k such drops), summed over the rows.
	const byK: number[] = [];
	byRow.forEach((w, L) => {
		if (!w) return;
		const lambda = offByRow ? (offByRow[L] * FEATURED_4) / pool : r * L;
		// Past twice the mean each term is under half the one before: the tail cut is below 2·10⁻²⁰.
		let term = Math.exp(-lambda);
		for (let k = 0; k <= 2 * lambda || term > 1e-20; k++) {
			byK[k] = (byK[k] ?? 0) + w * term;
			term *= lambda / (k + 1);
		}
	});
	const out = new Float64Array(mu.length);
	let v = mu;
	byK.forEach((w, k) => {
		if (k > 0) {
			const next = new Float64Array(mu.length);
			v.forEach((m, s) => {
				if (m) for (const x of moves[s]) next[x.next] += m * x.p;
			});
			v = next;
		}
		for (let s = 0; s < v.length; s++) out[s] += w * v[s];
	});
	return normalized(out);
}

/** A distribution scaled to sum to 1. */
function normalized(mu: Float64Array): Float64Array {
	const mass = mu.reduce((a, b) => a + b, 0);
	return mu.map((x) => x / mass);
}

/** The ownership process of `size` 5★ characters. */
function fiveStarPool(t: number, size: number): FiveStarPool {
	return poolCache.getOr(`${t}|${size}`, () => new FiveStarPool(t, size));
}

/** Q at a fractional pull count: the two neighboring rows, mixed. */
function rowsAt(Q: RefundTable, L: number): { q: Dist; w: number }[] {
	const x = Math.max(0, L);
	const a = Math.floor(x);
	const f = x - a;
	if (f === 0) return [{ q: Q.get(a), w: 1 }];
	return [
		{ q: Q.get(a), w: 1 - f },
		{ q: Q.get(a + 1), w: f }
	];
}

/**
 * Distribution of 5J − (4★ refunds before pull J) for the n-th 5★ at J ~ B. The J − 1 pulls before
 * it include n − 1 5★ pulls, worth `loss` fewer pulls of 4★s in total (`fiveStarPullLoss`); the
 * fractional pull count mixes the two neighboring rows of the refund table.
 */
function deficitOf(B: Dist, Q: RefundTable, loss: number): Dist {
	const rows = (J: number) => rowsAt(Q, J - 1 - loss);
	let lo = Infinity;
	let hi = -Infinity;
	for (let i = 0; i < B.p.length; i++) {
		if (!B.p[i]) continue;
		const J = B.start + i;
		for (const { q } of rows(J)) {
			lo = Math.min(lo, STARGLITTER.perFate * J - end(q));
			hi = Math.max(hi, STARGLITTER.perFate * J - q.start);
		}
	}
	if (lo > hi) return { start: 0, p: new Float64Array(0) };
	const out = new Float64Array(hi - lo + 1);
	for (let i = 0; i < B.p.length; i++) {
		if (!B.p[i]) continue;
		const J = B.start + i;
		for (const { q, w } of rows(J)) {
			const wq = B.p[i] * w;
			const base = STARGLITTER.perFate * J - q.start - lo;
			for (let k = 0; k < q.p.length; k++) out[base - k] += wq * q.p[k];
		}
	}
	return { start: lo, p: out };
}

// -- Headroom ---------------------------------------------------------------------------------------

/**
 * Intervals up to this many pulls can leave headroom: a refund of up to 25 is absorbed only by
 * pulls that cost 5 each net of their 4★ refunds, and 15 pulls with more than 50 Starglitter of 4★s
 * have probability below 10⁻¹².
 */
const SHORT = 15;

/** The least local requirement: the objective's first pull. */
const FIRST_PULL = STARGLITTER.perFate;

/**
 * The net cost Δ = 5x − (4★ refunds over the x pulls) of a short interval between two 5★s, over
 * x ≤ SHORT weighted by f(x) (its mass is P(short)). A pull refunds at most 5, so Δ ≥ 0.
 *
 * The requirement at the n-th 5★ is max(D_{n−1}, D_n), and D_n = D_{n−1} − h + Δ with h the
 * (n−1)-th 5★'s refund. So after a short interval it is D_{n−1} + max(0, Δ − h) (`excess`), which
 * leaves max(0, h − Δ) above the deficit. Within an objective, headroom from two refunds back is
 * ignored; the objective's first 5★ looks back at the requirement carried in instead (`Headroom`).
 */
function shortCost(short: Dist, Q: RefundTable, loss: number): Dist {
	const p = new Float64Array(STARGLITTER.perFate * (short.start + short.p.length) + 1);
	for (let i = 0; i < short.p.length; i++) {
		const x = short.start + i;
		// The (n−1)-th 5★ pull and the x − 1 after it, less that 5★ pull's share (see deficitOf).
		for (const { q, w } of rowsAt(Q, x - loss)) {
			for (let k = 0; k < q.p.length; k++) {
				p[STARGLITTER.perFate * x - (q.start + k)] += short.p[i] * w * q.p[k];
			}
		}
	}
	return trim({ start: 0, p });
}

/** K_h, the distribution of max(0, Δ − h). */
const excess = (cost: Dist, h: number) => clampDist(shift(cost, -h), 0, Infinity);

/** Δ − h where Δ ≥ h: the part of K_h after which nothing of h is left over. */
function spent(cost: Dist, h: number): Dist {
	const from = Math.max(0, h - cost.start);
	return trim({ start: cost.start + from - h, p: cost.p.slice(from) });
}

/** Mixture Σ_h P(h)·K_h. */
function mixKernel(h: Dist, kernelOf: (h: number) => Dist): Dist {
	const acc = new DistAccumulator();
	for (let i = 0; i < h.p.length; i++) if (h.p[i]) acc.add(kernelOf(h.start + i), h.p[i]);
	return acc.toDist();
}

/**
 * Carried states in Starglitter mode hold the deficit O, split by the headroom H above it
 * (`OffsetEntry.headroom`). A later milestone with local requirement L, counted from the deficit,
 * needs O + max(H, L). The next objective's first pull needs 5 more than the deficit whatever came
 * before, so H is kept as at least that, and O + H is the requirement so far or O + 5, whichever is
 * larger: a guaranteed C0 from pity 89 costs 5, refunds nothing, and carries O = 5 with H = 5. Every
 * later requirement is then at least O + 5, though the model's L can fall a little below 5, and an
 * end state where it does keeps the difference as headroom.
 */
const headroomClass = (H: number) => Math.max(H, FIRST_PULL);

/**
 * Terms of the headroom bookkeeping below this are dropped, and so are the carried deficits'
 * entries below it at either end. Starglitter mode resolves nothing below `FFT_FLOOR` (10⁻¹²), and
 * an objective has far fewer than 10⁶ such terms and entries.
 */
const NEGLIGIBLE = 1e-22;

/**
 * Headroom classes lighter than this, carried out of an objective, merge into the nearest lower
 * class that isn't, and an end state's parts lighter than this go to the lowest class among them.
 * The model's local requirements have long, faint tails, each value of which would otherwise start
 * a class of its own that every later objective works through. A part moved from H down to H′ keeps
 * its O + H as (O + H − H′) + H′, so later requirements can only rise, never fall below an earlier
 * one. Over the tests' plans and §2.9's benchmarks it moves at most 4 × 10⁻¹⁴ of probability in a
 * plan, under the 10⁻¹² floor.
 */
const LIGHT = 1e-16;

/** `byH` with its light classes merged down (see `LIGHT`). */
function mergeLight(byH: Map<number, Dist>): Map<number, Dist> {
	const out = new Map<number, DistAccumulator>();
	let keep: DistAccumulator | null = null;
	let keptH = 0;
	for (const [H, d] of [...byH].sort((a, b) => a[0] - b[0])) {
		if (keep && total(d) < LIGHT) keep.add(shift(d, H - keptH), 1);
		else {
			out.set(H, (keep = new DistAccumulator()));
			keptH = H;
			keep.add(d, 1);
		}
	}
	return new Map([...out].map(([H, acc]) => [H, acc.toDist()]));
}

/** d without its entries below `NEGLIGIBLE` at either end; null if nothing is left. */
function trimNegligible(d: Dist): Dist | null {
	let lo = 0;
	let hi = d.p.length - 1;
	while (lo <= hi && d.p[lo] < NEGLIGIBLE) lo++;
	while (hi >= lo && d.p[hi] < NEGLIGIBLE) hi--;
	if (lo > hi) return null;
	if (lo === 0 && hi === d.p.length - 1) return d;
	return { start: d.start + lo, p: d.p.slice(lo, hi + 1) };
}

/**
 * Deficits by headroom, ascending. A local requirement l needs O + max(H, l): O + l for the classes
 * it covers (H ≤ l, summed by `covered`), and O + H, whatever l is, for the rest.
 */
class Headroom {
	readonly top: number;
	readonly classes: { H: number; O: Dist; mass: number }[];
	private readonly sums: Dist[] = [];

	constructor(byH: Iterable<[number, Dist]>) {
		this.classes = [...byH].map(([H, O]) => ({ H, O, mass: total(O) })).sort((a, b) => a.H - b.H);
		this.top = this.classes.at(-1)?.H ?? 0;
	}

	static of(members: Offset[]): Headroom {
		const acc = new Map<number, DistAccumulator>();
		for (const m of members)
			for (const [H, O] of m.headroom ?? [[FIRST_PULL, m.dist]]) {
				let a = acc.get(H);
				if (!a) acc.set(H, (a = new DistAccumulator()));
				a.add(O, 1);
			}
		return new Headroom([...acc].map(([H, a]) => [H, a.toDist()]));
	}

	/** The deficits of the classes with H ≤ l, summed; null if none. */
	covered(l: number): Dist | null {
		let i = -1;
		while (i + 1 < this.classes.length && this.classes[i + 1].H <= l) i++;
		if (i < 0) return null;
		for (let j = this.sums.length; j <= i; j++) {
			if (!j) this.sums.push(this.classes[0].O);
			else {
				const acc = new DistAccumulator();
				acc.add(this.sums[j - 1], 1);
				acc.add(this.classes[j].O, 1);
				this.sums.push(acc.toDist());
			}
		}
		return this.sums[i];
	}

	/** Σ_l p_l · (covered(l) + l) over the values l of a local requirement below `top`. */
	coveredAt(lows: { l: number; p: number }[]): Dist {
		const acc = new DistAccumulator();
		for (const { l, p } of lows) {
			const c = this.covered(l);
			if (c) acc.add(shift(c, l), p);
		}
		return acc.toDist();
	}
}

/** L's values from T on. */
function from(L: Dist, T: number): Dist {
	const i = Math.max(0, T - L.start);
	return i === 0 ? L : trim({ start: L.start + i, p: L.p.slice(i) });
}

/**
 * L's values below T, which can fall under a headroom H < T. What they weigh is at most their
 * chance, so those below `NEGLIGIBLE` are left out.
 */
function below(L: Dist, T: number): { l: number; p: number }[] {
	const out: { l: number; p: number }[] = [];
	for (let i = 0; i < L.p.length && L.start + i < T; i++)
		if (L.p[i] >= NEGLIGIBLE) out.push({ l: L.start + i, p: L.p[i] });
	return out;
}

/**
 * lossBefore[m][c][n − 1] = P(the n-th 5★ brings copy m + 1, the one before it was a loss, and the
 * counter is c): after n − 1 5★s, m copies, a guarantee (a guarantee means the last 5★ was lost)
 * and counter c. The guaranteed copy keeps the counter, so for the last copy c is the end state's.
 */
function lossBefore(copies: number, start: CharState, model: ModelSettings): Float64Array[][] {
	const r = radianceRates(model.counter2Win);
	const bound = 2 * copies;
	const out = Array.from({ length: copies }, () =>
		Array.from({ length: 4 }, () => new Float64Array(bound))
	);
	let states = new Map<string, { k: number; s: CharState; p: number }>([
		[`0|${+start.guaranteed}${start.counter}`, { k: 0, s: start, p: 1 }]
	]);
	for (let n = 1; n <= bound && states.size; n++) {
		const next = new Map<string, { k: number; s: CharState; p: number }>();
		for (const { k, s, p } of states.values()) {
			if (s.guaranteed) out[k][s.counter][n - 1] += p;
			for (const o of characterOutcomes(s, r)) {
				const k2 = o.featured ? k + 1 : k;
				if (k2 === copies) continue;
				const key = `${k2}|${+o.next.guaranteed}${o.next.counter}`;
				const cur = next.get(key);
				if (cur) cur.p += p * o.p;
				else next.set(key, { k: k2, s: o.next, p: p * o.p });
			}
		}
		states = next;
	}
	return out;
}

// -- One objective ----------------------------------------------------------------------------------

/** 5★ refunds before a milestone or after the objective, as a distribution over Starglitter. */
type RefundsAt = (n: number, copiesSoFar: number) => Dist;

/** The n-th 5★ pull and its deficit, both overall and from long final intervals. */
interface Step {
	B: Dist;
	all: Dist;
	long: Dist;
}

/**
 * A local requirement at the n-th 5★ by its last interval: long, or short after a loss (characters)
 * or after a 5★ whose refund is known (a target copy, a weapon). Each has its interval's mass.
 */
interface Parts {
	long: Dist;
	afterLoss?: Dist;
	afterKnown?: Dist;
}

/**
 * The completing 5★'s local requirement, as `Parts`, for the end states. A short last interval
 * after a refund h is split: where Δ ≥ h (`spent`), the objective's last refund is all the headroom
 * it leaves; where Δ < h, h − Δ more is left, and `pre` (D_{n−1}, with the refunds before it) is the
 * requirement. `refund` is h's distribution, or h.
 */
interface EndParts {
	long: Dist;
	afterLoss?: { spent: Dist; pre: Dist; refund: Dist };
	afterKnown?: { spent: Dist; pre: Dist; refund: number };
}

/**
 * An end state's local requirement: `bulk`, after which the headroom is the objective's last refund
 * e, and by interval cost and h, `pre` after a short interval that cost Δ < h, leaving e + h − Δ.
 */
interface EndSlot {
	carry: Carry;
	e: number;
	bulk: DistAccumulator;
	pre: Map<Dist, Map<number, DistAccumulator>>;
}

const shiftParts = (x: Parts, c: number): Parts => ({
	long: shift(x.long, c),
	...(x.afterLoss && { afterLoss: shift(x.afterLoss, c) }),
	...(x.afterKnown && { afterKnown: shift(x.afterKnown, c) })
});

const shiftEndParts = (x: EndParts, c: number): EndParts => ({
	long: shift(x.long, c),
	...(x.afterLoss && {
		afterLoss: {
			...x.afterLoss,
			spent: shift(x.afterLoss.spent, c),
			pre: shift(x.afterLoss.pre, c)
		}
	}),
	...(x.afterKnown && {
		afterKnown: {
			...x.afterKnown,
			spent: shift(x.afterKnown.spent, c),
			pre: shift(x.afterKnown.pre, c)
		}
	})
});

/**
 * One objective in Starglitter mode. Without `carryOn` (no objective follows) its end states are
 * left out: `next` is null.
 */
export function composeSgObjective(
	o: NormObjective,
	offsets: Offsets,
	model: ModelSettings,
	ctx: SgContext,
	fftBefore: boolean,
	carryOn: boolean
): SgStage {
	const banner: PityBanner = o.kind;
	const chronicled = o.kind === 'chronicled';
	const start = ctx.fourStars[banner];
	const trioGroup = chronicled ? ctx.trioGroup : (o.trioGroup ?? ctx.trioGroup);
	const freshPhase = trioGroup !== ctx.trioGroup;
	const featured4 = !chronicled && freshPhase ? o.featured4 : ctx.featured4;
	const trioDropsBefore = freshPhase ? 0 : ctx.trioDrops;
	const initialTrio = freshPhase ? freshTrio(ctx.t, featured4) : ctx.trio;
	const spec: FourStarSpec = {
		banner,
		t: ctx.t,
		start,
		pool: chronicled ? o.pool.characters4 : eventPool4(ctx.pools, o.kind),
		poolDropsBefore: chronicled ? 0 : ctx.poolDrops,
		...(!chronicled && { featured4, trioDropsBefore }),
		...(o.kind === 'character' && !freshPhase && { trioStart: ctx.trio })
	};
	const Q = refundTable(spec);
	// The short gap follows a 5★. Never award the entered guarantee a second time there.
	const gapTable = start ? refundTable({ ...spec, start: undefined }) : Q;
	const skip = fiveStarPullLoss(banner);
	const count = curveCount(o);
	// The milestone that completes the objective, whose requirement is carried on.
	const last = milestoneCount(o) - 1;
	// Every 5★ pays the same (weapons), or target copies and losses pay by ownership (characters).
	const flat = o.kind === 'weapon' || (chronicled && o.path === 'weapon');
	// A Chronicled character path reads its refunds before each 5★ from its chain's records.
	const recs = o.kind === 'chronicled' && !flat ? chronicledRecords(o) : null;
	let fft = fftBefore;

	// 5★ refunds received after n 5★s, `copies` of them target character copies.
	let refunds: RefundsAt;
	let maxN = 0;
	// Carried states the kernel can't tell apart (each kernel reads only its own banner's part of the
	// carry) share their local requirements. Their offsets are summed for the milestones; only their
	// end states stay apart.
	const groups = new Map<string, { carry: Carry; kernel: ObjectiveKernel; members: Offset[] }>();
	for (const member of offsets.values()) {
		const { char, weapon, chron } = member.carry;
		const key =
			o.kind === 'character'
				? `${char.pity}.${+char.guaranteed}.${char.counter}`
				: o.kind === 'weapon'
					? `${weapon.pity}.${+weapon.guaranteed}`
					: `${chron.pity}`;
		let g = groups.get(key);
		if (!g) {
			const kernel = objectiveKernel(o, member.carry, model);
			maxN = Math.max(maxN, kernel.nMax);
			groups.set(key, (g = { carry: member.carry, kernel, members: [] }));
		}
		g.members.push(member);
	}
	// The first 5★ may coincide with a known, due 4★. Measure its pull loss from
	// the actual pity distribution, and start the next short interval *after* it.
	const firstKernel = groups.values().next().value!.kernel;
	const before = start && beforeFiveStar(banner, start, firstKernel.first);
	const after = before && fiveStep(banner, before);
	const firstSkip = before ? fiveStarPullLoss(banner, before) : skip;
	const lostBefore = (n: number) =>
		!start ? (n - 1) * skip : n === 1 ? 0 : firstSkip + (n - 2) * skip;
	const short = { start: 1, p: firstKernel.interval.p.slice(0, SHORT) };
	const long = { start: SHORT + 1, p: firstKernel.interval.p.slice(SHORT) };
	const usualCost = shortCost(short, gapTable, skip);
	const firstCost =
		after && maxN >= 2 ? shortCost(short, refundTable({ ...spec, start: after }), 1) : usualCost;
	let cost = usualCost;
	const kernels = new Map<string, Dist>();
	const memo = (key: string, make: () => Dist) => {
		let k = kernels.get(key);
		if (!k) kernels.set(key, (k = make()));
		return k;
	};
	/** K_h, and its `spent` part. */
	const K = (h: number) => memo(`K${h}`, () => excess(cost, h));
	const S = (h: number) => memo(`S${h}`, () => spent(cost, h));
	let T: number[] = [];
	// Losses draw on the standard 5★s, owned by the plan's losses before; a Chronicled card's misses
	// on the wish's 5★ characters it doesn't want, fresh. A weapon objective or path reads no pool:
	// every 5★ pays the same (and a weapon path's targets may outnumber the wish's 5★ characters).
	const fresh = o.kind === 'chronicled';
	const pool = flat
		? null
		: fiveStarPool(ctx.t, fresh ? o.pool.characters5 - o.targets.length : ctx.pools.standard5);
	const lossesBefore = fresh ? pointMass(0) : ctx.losses;
	/** −(refunds of the first ℓ losses or misses), by ℓ. */
	let negL: Dist[] = [];
	if (pool) {
		// A card misses at most as its records do (none when it wants every 5★ character on its wish);
		// a character objective loses at most its 5★s past its copies, and no milestone more.
		const most = recs
			? recs.maxMisses
			: Math.max(0, maxN - (o.kind === 'character' ? o.copies : 1));
		negL = pool.refundsOfNext(lossesBefore, most).map(negate);
	}
	if (o.kind === 'character') {
		T = [0];
		for (let k = 1; k <= o.copies; k++)
			T.push(T[k - 1] + targetCopyRefund(o.levels?.[k - 1] ?? o.current + k));
		refunds = (n, k) => shift(negL[n - k], -T[k]);
	} else {
		refunds = (n) => pointMass(-STARGLITTER.weapon5 * n);
	}
	/** The refund of the objective's ℓ-th loss. */
	const lossRefund = (l: number) => pool!.nextRefund(lossesBefore, l - 1);
	/** K_h, and its `spent` part, when the previous 5★ was the objective's ℓ-th loss. */
	const lossK = (l: number) => memo(`LK${l}`, () => mixKernel(lossRefund(l), K));
	const lossS = (l: number) => memo(`LS${l}`, () => mixKernel(lossRefund(l), S));
	// The objective's last 5★ is the last target copy, or a weapon; a Chronicled card's records say
	// which copy.
	const lastRefund = o.kind === 'character' ? T[o.copies] - T[o.copies - 1] : STARGLITTER.weapon5;

	/** D_{n−1} ∗ k, shared by the milestones and carried states that need it. */
	const shortCache = new Map<Step, Map<Dist, Dist>>();
	const afterShort = (prev: Step, k: Dist) => {
		let byK = shortCache.get(prev);
		if (!byK) shortCache.set(prev, (byK = new Map()));
		let D = byK.get(k);
		if (!D) byK.set(k, (D = convolve(k, prev.all)));
		return D;
	};
	const milestoneAcc = Array.from({ length: count }, () => new DistAccumulator());
	const nextAcc = new Map<string, { carry: Carry; byH: Map<number, DistAccumulator> }>();
	const lossesAcc = new Float64Array(maxN + 1);
	let pulls = 0;
	// The trio's state after the objective, for a linked one after it: where its pull count ends, by
	// row of the 4★ chain. A Chronicled Wish leaves the trio alone. An all-C6 trio never changes.
	const endRows: number[] | null =
		carryOn && !chronicled && (initialTrio.length > 1 || start) ? [] : null;
	// Landing on a 5★ advances pity even when it displaces a due 4★. All carries of this
	// objective have the same first interval. Outcomes determine how many intervals it takes.
	const endCounts = start && carryOn ? new Float64Array(maxN + 1) : null;
	// Steps by first interval and n: the same for every κ with that first interval.
	const steps = new Map<Dist, Step[]>();

	for (const { carry, kernel, members } of groups.values()) {
		const mass = members.reduce((a, m) => a + total(m.dist), 0);
		const local = Array.from({ length: count }, () => new DistAccumulator());
		const ends = new Map<string, EndSlot>();
		const byCounter = o.kind === 'character' ? lossBefore(o.copies, carry.char, model) : null;
		const fromLoss = byCounter
			? byCounter.map((cs) => cs.reduce((a, c) => a.map((x, i) => x + c[i])))
			: null;
		/**
		 * Of weight w at the n-th 5★, copy m + 1 of a character, the part whose 5★ before was a loss;
		 * for the objective's end, the part that ends in `end`.
		 */
		const afterLoss = (n: number, m: number, w: number, end?: Carry) => {
			if (!fromLoss || n === 1) return 0;
			if (m === 0) return w;
			const x = byCounter && end ? byCounter[m][end.char.counter] : fromLoss[m];
			return Math.min(w, x[n - 1] ?? 0);
		};
		let cache = steps.get(kernel.first);
		if (!cache) steps.set(kernel.first, (cache = []));
		const partsCache = new Map<number, Parts>();
		/** The local requirement at the n-th 5★, copy m + 1 of a character, by its last interval. */
		const partsAt = (n: number, m: number): Parts => {
			const key = flat ? 0 : m;
			let parts = partsCache.get(key);
			if (parts) return parts;
			const step = cache[n];
			// Refunds before this 5★: the copies before milestone m (characters), n − 1 weapons.
			const before = flat ? refunds(n - 1, 0) : refunds(n - 1, m);
			if (n === 1) parts = { long: convolve(before, step.all) };
			else {
				// Long last interval: D_n. Short: D_{n−1} (before its refund h) + max(0, Δ − h), the
				// previous 5★ being the objective's ℓ-th loss, or copy m with a known refund.
				const prev = cache[n - 1];
				const after = (refunded: Dist, k: Dist) => convolve(refunded, afterShort(prev, k));
				parts = { long: convolve(before, step.long) };
				if (flat) parts.afterKnown = after(refunds(n - 2, 0), K(STARGLITTER.weapon5));
				else {
					// With n − 1 copies before, there was no loss.
					if (n - 2 >= m) parts.afterLoss = after(refunds(n - 2, m), lossK(n - 1 - m));
					if (m > 0) parts.afterKnown = after(refunds(n - 2, m - 1), K(T[m] - T[m - 1]));
				}
			}
			partsCache.set(key, parts);
			return parts;
		};
		/** Adds the local requirement at the n-th 5★ with weight w, wl of it after a loss. */
		const add = (acc: DistAccumulator, parts: Parts, w: number, wl: number) => {
			acc.add(parts.long, w);
			if (parts.afterLoss && wl > 0) acc.add(parts.afterLoss, wl);
			if (parts.afterKnown && w - wl > 0) acc.add(parts.afterKnown, w - wl);
		};
		let endParts: EndParts | undefined;
		/** `partsAt(n, last)`, split for the end states. */
		const endPartsAt = (n: number): EndParts => {
			if (endParts) return endParts;
			const parts: EndParts = { long: partsAt(n, last).long };
			if (n > 1) {
				const prev = cache[n - 1];
				const split = (refunded: Dist, s: Dist) => ({
					spent: convolve(refunded, afterShort(prev, s)),
					pre: convolve(refunded, prev.all)
				});
				const h = flat ? STARGLITTER.weapon5 : T[last] - T[last - 1];
				if (!flat && n - 2 >= last) {
					const l = n - 1 - last;
					parts.afterLoss = { ...split(refunds(n - 2, last), lossS(l)), refund: lossRefund(l) };
				}
				if (flat || last > 0)
					parts.afterKnown = { ...split(refunds(n - 2, flat ? 0 : last - 1), S(h)), refund: h };
			}
			return (endParts = parts);
		};
		// Only the short interval depends on the previous 5★'s refund.
		const recLong = new Map<number, Dist>();
		const recCache = new Map<string, Parts>();
		const recEndCache = new Map<string, EndParts>();
		/**
		 * The local requirement at the n-th 5★ of a Chronicled card on a character path, after
		 * `misses` misses and known refunds of 0 (each record shifts it by its own), by its last
		 * interval: long, or short after the 5★ before, a miss (`prev` −1) or a target copy that paid
		 * `prev`.
		 */
		const recordParts = (n: number, misses: number, prev: number): Parts => {
			const key = `${n}|${misses}|${prev}`;
			let parts = recCache.get(key);
			if (parts) return parts;
			const step = cache[n];
			const before = negL[misses];
			if (n === 1) parts = { long: convolve(before, step.all) };
			else {
				const prevStep = cache[n - 1];
				let whole = recLong.get(misses);
				if (!whole) recLong.set(misses, (whole = convolve(before, step.long)));
				parts = { long: whole };
				// D_{n−1} with the 5★s before the previous one, then what the previous one's refund leaves.
				if (prev === -1)
					parts.afterLoss = convolve(negL[misses - 1], afterShort(prevStep, lossK(misses)));
				else parts.afterKnown = convolve(shift(before, prev), afterShort(prevStep, K(prev)));
			}
			recCache.set(key, parts);
			return parts;
		};
		/** `recordParts`, split for the end states as `endPartsAt`. */
		const recordEndParts = (n: number, misses: number, prev: number): EndParts => {
			const key = `${n}|${misses}|${prev}`;
			let parts = recEndCache.get(key);
			if (parts) return parts;
			parts = { long: recordParts(n, misses, prev).long };
			if (n > 1) {
				const prevStep = cache[n - 1];
				const earlier = prev === -1 ? negL[misses - 1] : shift(negL[misses], prev);
				const split = (s: Dist) => ({
					spent: convolve(earlier, afterShort(prevStep, s)),
					pre: convolve(earlier, prevStep.all)
				});
				if (prev === -1) parts.afterLoss = { ...split(lossS(misses)), refund: lossRefund(misses) };
				else parts.afterKnown = { ...split(S(prev)), refund: prev };
			}
			recEndCache.set(key, parts);
			return parts;
		};
		/** Adds the completing 5★'s local requirement to an end state, weight w, wl of it after a loss. */
		const addEnd = (slot: EndSlot, parts: EndParts, w: number, wl: number) => {
			slot.bulk.add(parts.long, w);
			const pre = (h: number, d: Dist, weight: number) => {
				// Only a refund above the least Δ can be left over.
				if (h <= cost.start || !weight) return;
				let prices = slot.pre.get(cost);
				if (!prices) slot.pre.set(cost, (prices = new Map()));
				let acc = prices.get(h);
				if (!acc) prices.set(h, (acc = new DistAccumulator()));
				acc.add(d, weight);
			};
			if (parts.afterLoss && wl > 0) {
				const { spent, pre: d, refund } = parts.afterLoss;
				slot.bulk.add(spent, wl);
				for (let i = 0; i < refund.p.length; i++) pre(refund.start + i, d, wl * refund.p[i]);
			}
			if (parts.afterKnown && w - wl > 0) {
				const { spent, pre: d, refund } = parts.afterKnown;
				slot.bulk.add(spent, w - wl);
				pre(refund, d, w - wl);
			}
		};
		for (let n = 1; n <= kernel.nMax; n++) {
			const intervalCost = n === 2 ? firstCost : usualCost;
			if (cost !== intervalCost) {
				cost = intervalCost;
				kernels.clear();
			}
			// The parts and Chronicled records only serve this n. Other carries can still
			// use the same short-gap convolutions on the Character Event banner.
			partsCache.clear();
			endParts = undefined;
			// Keeping all earlier steps' arrays alive can cost hundreds of MiB.
			if (recs) {
				recLong.clear();
				recCache.clear();
				recEndCache.clear();
				shortCache.clear();
			}
			if (!cache[n]) {
				if (n === 1) {
					const all = deficitOf(kernel.first, Q, 0);
					cache[n] = { B: kernel.first, all, long: all };
				} else {
					const prev = cache[n - 1].B;
					const BS = convolve(prev, short);
					const BL = convolve(prev, long);
					const acc = new DistAccumulator();
					acc.add(BS, 1);
					acc.add(BL, 1);
					const s = deficitOf(BS, Q, lostBefore(n));
					const l = deficitOf(BL, Q, lostBefore(n));
					const all = new DistAccumulator();
					all.add(s, 1);
					all.add(l, 1);
					cache[n] = { B: acc.toDist(), all: all.toDist(), long: l };
				}
			}
			for (let m = 0; m < count; m++) {
				if (recs) {
					for (const r of recs.records[m][n - 1]) {
						const parts = shiftParts(recordParts(n, r.misses, r.prev), -r.S);
						add(local[m], parts, r.w, r.prev === -1 ? r.w : 0);
					}
					continue;
				}
				const w = kernel.milestone[m][n - 1];
				if (w) add(local[m], partsAt(n, m), w, afterLoss(n, m, w));
			}
			// The end states carry the requirement of the milestone that completes the objective.
			for (const e of kernel.ends) {
				const w = e.byN[n - 1];
				if (!w) continue;
				if (carryOn) {
					/** The end state's slot for a last refund `last`. */
					const slotOf = (last: number) => {
						const key = `${e.key}|${last}`;
						let slot = ends.get(key);
						if (!slot)
							ends.set(
								key,
								(slot = { carry: e.carry, e: last, bulk: new DistAccumulator(), pre: new Map() })
							);
						return slot;
					};
					if (recs) {
						for (const r of recs.ends[n - 1]) {
							const parts = shiftEndParts(recordEndParts(n, r.misses, r.prev), -r.S);
							addEnd(slotOf(r.e), parts, r.w, r.prev === -1 ? r.w : 0);
						}
					} else addEnd(slotOf(lastRefund), endPartsAt(n), w, afterLoss(n, last, w, e.carry));
				}
				if (o.kind === 'character') lossesAcc[n - o.copies] += mass * w;
				pulls += mass * w * pullSum(kernel, n);
				if (endCounts) endCounts[n] += mass * w;
				if (endRows)
					addEndRows(endRows, cache[n].B, start ? 1 + lostBefore(n) : n * skip, mass * w);
			}
		}

		// Milestone m needs O + max(H, L_m). Where L_m is at least every headroom carried in (`top`),
		// that is O + L_m, one convolution for all; below, each headroom's deficits move by max(H, l).
		const alone = members.length === 1;
		const carried = Headroom.of(members);
		const { top } = carried;
		let Y = members[0].dist;
		if (!alone) {
			const sum = new DistAccumulator();
			for (const m of members) sum.add(m.dist, 1);
			Y = sum.toDist();
		}
		// Each end state's terms: a local requirement L and the headroom e it leaves, with weights. A
		// short last interval that cost Δ < h leaves e = lastRefund + h − Δ, with probability P(Δ).
		const endList = [...ends.values()].map(({ carry: end, e: last, bulk, pre }) => ({
			end,
			terms: [
				{ L: bulk.toDist(), leaves: [{ e: last, w: 1 }] },
				...[...pre].flatMap(([cost, prices]) =>
					[...prices].map(([h, acc]) => ({
						L: acc.toDist(),
						leaves: [...Array(h - cost.start).keys()]
							.map((i) => ({ e: last + h - cost.start - i, w: cost.p[i] ?? 0 }))
							.filter((x) => x.w > 0)
					}))
				)
			]
		}));
		const endBig = endList.flatMap(({ terms }) => terms.map(({ L }) => from(L, top)));
		const Ls = local.map((acc) => acc.toDist());
		const r = convolveEach(Y, [...Ls.map((L) => from(L, top)), ...(alone ? endBig : [])]);
		fft ||= r.fft;
		Ls.forEach((L, m) => {
			const acc = milestoneAcc[m];
			acc.add(r.dists[m], 1);
			const lows = below(L, top);
			acc.add(carried.coveredAt(lows), 1);
			// O + H, with the chance that L < H.
			for (const { H, O, mass } of carried.classes) {
				const p = lows.reduce((a, x) => (x.l < H ? a + x.p : a), 0);
				if (p * mass >= NEGLIGIBLE) acc.add(shift(O, H), p);
			}
		});
		// An end state with local requirement L that leaves e: O + L − e, and headroom e, plus what is
		// left of H where L < H.
		for (const member of carryOn ? members : []) {
			let big = r.dists.slice(count);
			if (!alone) {
				const re = convolveEach(member.dist, endBig);
				fft ||= re.fft;
				big = re.dists;
			}
			const own = alone ? carried : Headroom.of([member]);
			let i = 0;
			for (const { end, terms } of endList) {
				// The end state, with this member's part of the carry that the kernel passed through.
				const next: Carry =
					o.kind === 'character'
						? { ...member.carry, char: end.char }
						: o.kind === 'weapon'
							? { ...member.carry, weapon: end.weapon }
							: { ...member.carry, chron: end.chron };
				const key = carryKey(next);
				let slot = nextAcc.get(key);
				if (!slot) nextAcc.set(key, (slot = { carry: next, byH: new Map() }));
				const { byH } = slot;
				const put = (H: number, d: Dist, w: number) => {
					let acc = byH.get(headroomClass(H));
					if (!acc) byH.set(headroomClass(H), (acc = new DistAccumulator()));
					acc.add(d, w);
				};
				for (const { L, leaves } of terms) {
					// Where L covers H: O + L − e, headroom e.
					const lows = below(L, top);
					const V = new DistAccumulator();
					V.add(big[i++], 1);
					V.add(own.coveredAt(lows), 1);
					const covered = V.toDist();
					for (const { e, w } of leaves) put(e, shift(covered, -e), w);
					// Where L = l < H: O + H − c with headroom c = e + H − l, whatever the rest of l.
					for (const { H, O, mass } of own.classes) {
						const byC = new Map<number, number>();
						for (const { l, p } of lows)
							if (l < H)
								for (const { e, w } of leaves)
									byC.set(e + H - l, (byC.get(e + H - l) ?? 0) + p * w);
						// Light parts go down to the lowest of their classes, in one (see `LIGHT`).
						let lightW = 0;
						let lightC = Infinity;
						for (const [c, w] of byC) {
							if (w * mass >= LIGHT) put(c, shift(O, H - c), w);
							else {
								lightW += w;
								lightC = Math.min(lightC, c);
							}
						}
						if (lightW * mass >= NEGLIGIBLE) put(lightC, shift(O, H - lightC), lightW);
					}
				}
			}
		}
	}

	let next: Offsets | null = null;
	if (carryOn) {
		next = new Map();
		for (const [key, { carry, byH }] of nextAcc) {
			const headroom = new Map<number, Dist>();
			const sum = new DistAccumulator();
			const merged = mergeLight(new Map([...byH].map(([H, acc]) => [H, acc.toDist()])));
			for (const [H, merge] of merged) {
				const d = trimNegligible(merge);
				if (!d) continue;
				headroom.set(H, d);
				sum.add(d, 1);
			}
			if (headroom.size) next.set(key, { carry, dist: sum.toDist(), headroom });
		}
	}
	let fourStars = ctx.fourStars;
	if (after && endCounts) {
		let pi = after;
		const mixture = new Float64Array(pi.length);
		for (let n = 1; n <= maxN; n++) {
			if (n > 1) pi = fiveStep(banner, beforeFiveStar(banner, pi, firstKernel.interval));
			for (let j = 0; j < pi.length; j++) mixture[j] += endCounts[n] * pi[j];
		}
		fourStars = { ...fourStars, [banner]: normalized(mixture) };
	}
	let trio = initialTrio;
	const rates = fourStarRates(banner);
	let off = chronicled ? 0 : pulls * rates.offCharacter;
	let featured = pulls * rates.featured;
	if (endRows) {
		const total = endRows.reduce((a, b) => a + b, 0);
		const byRow = endRows.map((w) => w / total);
		// A guaranteed weapon cannot give the trio a copy. Use the same drop mix as
		// the refund stream when estimating ownership for subsequent objectives.
		let offByRow: number[] | undefined;
		if (start) {
			off = featured = 0;
			offByRow = byRow.map((w, L) => {
				if (!w) return 0;
				const drops = Q.eventDrops(L);
				off += w * drops.offCharacter;
				featured += w * drops.featured;
				return drops.offCharacter;
			});
		}
		if (initialTrio.length > 1)
			trio =
				o.kind === 'character'
					? normalized(Q.trioAfter(byRow))
					: trioAfterWeapon(initialTrio, byRow, ctx.t, ctx.pools, featured4, offByRow);
	}
	let losses = ctx.losses;
	if (o.kind === 'character') {
		const lossMass = lossesAcc.reduce((a, b) => a + b, 0);
		const add = lossesAcc.map((x) => x / lossMass);
		losses = trimLosses(convolve(ctx.losses, { start: 0, p: add }));
	}
	return {
		milestones: milestoneAcc.map((a) => a.toDist()),
		next,
		context: {
			t: ctx.t,
			pools: ctx.pools,
			losses,
			poolDrops: ctx.poolDrops + off,
			trioGroup,
			trioDrops: trioDropsBefore + (o.kind === 'character' ? featured : 0),
			trio,
			featured4,
			fourStars
		},
		fft
	};
}

/**
 * The plan's objectives in Starglitter mode's units of composition (PLAN.md §1.7): character
 * objectives linked to the phase of the one just before them join its run, which `mergeRun` composes
 * as one objective, so their trio's 4★ stream runs on unbroken; every other objective is a run of
 * its own. Objectives by index, in plan order.
 */
export function linkedRuns(objectives: readonly NormObjective[]): number[][] {
	const runs: number[][] = [];
	objectives.forEach((o, i) => {
		const prev = objectives[i - 1];
		if (o.kind === 'character' && o.samePhase && prev?.kind === 'character') runs.at(-1)!.push(i);
		else runs.push([i]);
	});
	return runs;
}

/**
 * A run of linked character objectives as one: their copies in order, each priced by the level it
 * brings to its own character. The 5★ chain is the same (one banner's pity, guarantee and counter,
 * and featured 5★s go to the first objective until it completes), and so are the milestones, in
 * order. The first objective's link to an earlier phase, if any, is kept.
 */
export function mergeRun(run: readonly NormCharacterObjective[]): NormCharacterObjective {
	const levels = run.flatMap((o) =>
		Array.from({ length: o.copies }, (_, k) => o.levels?.[k] ?? o.current + k + 1)
	);
	return { ...run[0], copies: levels.length, levels };
}

/** Σ_J J·B_n(J) for B_n = first ∗ interval^{∗(n−1)}. */
function pullSum(k: { first: Dist; interval: Dist }, n: number): number {
	return mean(k.first) + (n - 1) * mean(k.interval);
}

/** Loss counts with negligible probability are dropped (they only feed the refund mixture). */
function trimLosses(d: Dist): Dist {
	let hi = d.p.length - 1;
	while (hi > 0 && d.p[hi] < 1e-15) hi--;
	if (hi === d.p.length - 1) return d;
	const p = d.p.slice(0, hi + 1);
	const s = p.reduce((a, b) => a + b, 0);
	for (let i = 0; i < p.length; i++) p[i] /= s;
	return { start: d.start, p };
}
