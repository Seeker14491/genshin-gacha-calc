// Composition in Starglitter mode (PLAN.md §2.6), in whole Starglitter.
//
// A milestone reached at the plan's 5★ pull J needs the budget to cover R = 5J − (4★ refunds before
// J) − (5★ refunds before J): Starglitter is spent only after it arrives, and between 5★s the need
// only grows (a pull costs 5 and refunds at most 5). Earlier checkpoints can need more than the
// last one only when a 5★ comes within a few pulls of a large refund. A short last interval is
// handled exactly against the previous 5★'s refund (the requirement is then the previous
// checkpoint's plus whatever that refund does not cover); headroom from older refunds and across
// objectives is ignored, and the simulator measures the error.
//
// Offsets carried between objectives are the deficit after the objective's refunds, per carried
// state κ. Within an objective, for each κ and kernel branch, the local pull distribution B_n of
// the n-th 5★ is stepped as in pull mode, then mapped to its local deficit through Q_L, the
// distribution of the objective's 4★ refunds over its first L pulls. 5★ refunds before the n-th
// 5★ follow from n: target copies are known per milestone, and a character objective's losses
// number n − (copies so far). Their refund depends on the plan's losses before the objective,
// carried as a marginal distribution. A Chronicled objective on a character path counts its misses
// the same way, from a fresh pool of the wish's other 5★ characters; on a weapon path, and for
// weapon objectives, every 5★ pays the same.
import { convolveEach, negate, shift } from '../dist/cost';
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
import { eventPool4, STARGLITTER, type EventPools, type PityBanner } from '../model/params';
import {
	fiveStarPullLoss,
	FiveStarPool,
	fourStarRates,
	FourStarRefunds,
	targetCopyRefund
} from '../model/starglitter';
import {
	carryKey,
	chronicledChain,
	objectiveKernel,
	type Carry,
	type ModelSettings,
	type ObjectiveKernel
} from './kernels';
import { curveCount, type NormObjective } from './normalize';
import type { OffsetEntry as Offset, Offsets } from './compose';

/**
 * Plan-wide Starglitter state entering an objective. A Chronicled Wish's pools start fresh with
 * each objective, apart from the standard 5★s and the Event banners' 4★s, so nothing about them
 * carries.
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
	/**
	 * Expected featured 4★ drops of the current trio: the latest character objective's (each brings
	 * a fresh trio), which the weapon banner gives too.
	 */
	trioDrops: number;
}

export interface SgStage {
	/** Requirement R (Starglitter) of each of the objective's curves (`curveCount`). */
	milestones: Dist[];
	/** Deficit after the objective's refunds, per carried state. */
	next: Offsets;
	context: SgContext;
	/** An FFT was used, here or earlier: values below `FFT_FLOOR` are not resolved. */
	fft: boolean;
}

export const initialSgContext = (t: number, pools: EventPools): SgContext => ({
	t,
	pools,
	losses: pointMass(0),
	poolDrops: 0,
	trioDrops: 0
});

// -- Refund tables ----------------------------------------------------------------------------------

/** Q_L for L = 0, 1, …, extended on demand. */
class RefundTable {
	private rows: Dist[] = [];
	private readonly stream: FourStarRefunds;

	constructor(banner: PityBanner, t: number, poolDrops: number, pool: number, trioDrops: number) {
		this.stream = new FourStarRefunds({
			banner,
			t,
			poolDropsBefore: poolDrops,
			trioDropsBefore: trioDrops,
			pool
		});
	}

	get(L: number): Dist {
		while (this.rows.length <= L) {
			this.rows.push(this.stream.next());
		}
		return this.rows[L];
	}
}

const tables = new Lru<RefundTable>(8);
const poolCache = new Lru<FiveStarPool>(8);

/**
 * Q_L for an objective on `banner`; `pool` is its 4★ characters (`FourStarSpec.pool`), `trioDrops`
 * the current trio's featured drops (read on the weapon banner only).
 */
function refundTable(
	banner: PityBanner,
	t: number,
	poolDrops: number,
	pool: number,
	trioDrops = 0
): RefundTable {
	// Pool ownership moves slowly; a quarter drop is far below the model's resolution.
	const quarter = (x: number) => Math.round(x * 4) / 4;
	const drops = quarter(poolDrops);
	const trio = banner === 'weapon' ? quarter(trioDrops) : 0;
	const key = `${banner}|${t}|${drops}|${pool}|${trio}`;
	return tables.getOr(key, () => new RefundTable(banner, t, drops, pool, trio));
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
 * it include n − 1 5★ pulls, each worth `loss` fewer pulls of 4★s (`fiveStarPullLoss`); the
 * fractional pull count mixes the two neighboring rows of the refund table.
 */
function deficitOf(B: Dist, Q: RefundTable, n: number, loss: number): Dist {
	const rows = (J: number) => rowsAt(Q, J - 1 - (n - 1) * loss);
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

/**
 * The requirement at the n-th 5★ is max(D_{n−1}, D_n), and D_n = D_{n−1} − h + Δ with h the
 * (n−1)-th 5★'s refund and Δ = 5x − (4★ refunds over the x pulls between). So after a short
 * interval it is D_{n−1} + max(0, Δ − h). K_h is the distribution of max(0, Δ − h) over x ≤ SHORT,
 * weighted by f(x) (its mass is P(short)). Headroom left from two refunds back, and across
 * objectives, is ignored.
 */
function headroomKernel(h: number, short: Dist, Q: RefundTable, loss: number): Dist {
	const p = new Float64Array(STARGLITTER.perFate * (short.start + short.p.length) + 1);
	for (let i = 0; i < short.p.length; i++) {
		const x = short.start + i;
		// The (n−1)-th 5★ pull and the x − 1 after it, less that 5★ pull's share (see deficitOf).
		for (const { q, w } of rowsAt(Q, x - loss)) {
			for (let k = 0; k < q.p.length; k++) {
				const c = Math.max(0, STARGLITTER.perFate * x - (q.start + k) - h);
				p[c] += short.p[i] * w * q.p[k];
			}
		}
	}
	return trim({ start: 0, p });
}

/** Mixture Σ_h P(h)·K_h. */
function mixKernel(h: Dist, kernelOf: (h: number) => Dist): Dist {
	const acc = new DistAccumulator();
	for (let i = 0; i < h.p.length; i++) if (h.p[i]) acc.add(kernelOf(h.start + i), h.p[i]);
	return acc.toDist();
}

/**
 * lossBefore[m][n − 1] = P(the n-th 5★ brings copy m + 1 and the one before it was a loss): after
 * n − 1 5★s, m copies and a guarantee (a guarantee means the last 5★ was lost).
 */
function lossBefore(copies: number, start: CharState, model: ModelSettings): Float64Array[] {
	const r = radianceRates(model.counter2Win);
	const bound = 2 * copies;
	const out = Array.from({ length: copies }, () => new Float64Array(bound));
	let states = new Map<string, { k: number; s: CharState; p: number }>([
		[`0|${+start.guaranteed}${start.counter}`, { k: 0, s: start, p: 1 }]
	]);
	for (let n = 1; n <= bound && states.size; n++) {
		const next = new Map<string, { k: number; s: CharState; p: number }>();
		for (const { k, s, p } of states.values()) {
			if (s.guaranteed) out[k][n - 1] += p;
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

/** The n-th 5★'s pull distribution and its local deficit, split by whether the last interval was short. */
interface Step {
	B: Dist;
	all: Dist;
	long: Dist;
	short: Dist | null;
}

export function composeSgObjective(
	o: NormObjective,
	offsets: Offsets,
	model: ModelSettings,
	ctx: SgContext,
	fftBefore: boolean
): SgStage {
	const banner: PityBanner = o.kind;
	const chronicled = o.kind === 'chronicled';
	const Q =
		o.kind === 'chronicled'
			? refundTable(banner, ctx.t, 0, o.pool.characters4)
			: refundTable(banner, ctx.t, ctx.poolDrops, eventPool4(ctx.pools, o.kind), ctx.trioDrops);
	const skip = fiveStarPullLoss(banner);
	const count = curveCount(o);
	// Every 5★ pays the same (weapons), or target copies and losses pay by ownership (characters).
	const flat = o.kind === 'weapon' || (chronicled && o.path === 'weapon');
	let fft = fftBefore;

	// 5★ refunds received after n 5★s, `copies` of them target character copies.
	let refunds: RefundsAt;
	let maxN = 0;
	// Carried states the kernel can't tell apart (each kernel reads only its own banner's part of the
	// carry) share their local deficits. Their offsets are summed for the milestones; only their end
	// states stay apart.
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
	const kernelsByH = new Map<number, Dist>();
	let shortInterval: Dist | null = null;
	const K = (h: number) => {
		let k = kernelsByH.get(h);
		if (!k) kernelsByH.set(h, (k = headroomKernel(h, shortInterval!, Q, skip)));
		return k;
	};
	const lossKernels: Dist[] = [];
	let T: number[] = [];
	// Losses (or Chronicled misses) draw on the standard 5★s, owned by the plan's losses before, or
	// on the wish's other 5★ characters, fresh.
	const lossPool = o.kind === 'chronicled' ? fiveStarPool(ctx.t, o.pool.characters5 - 1) : null;
	const pool = lossPool ?? fiveStarPool(ctx.t, ctx.pools.standard5);
	const lossesBefore = lossPool ? pointMass(0) : ctx.losses;
	if (!flat) {
		T = [0];
		for (let k = 1; k <= o.copies; k++) T.push(T[k - 1] + targetCopyRefund(o.current + k));
		const L = pool.refundsOfNext(lossesBefore, Math.max(0, maxN - 1));
		const negL = L.map(negate);
		refunds = (n, k) => shift(negL[n - k], -T[k]);
	} else {
		refunds = (n) => pointMass(-STARGLITTER.weapon5 * n);
	}
	/** Headroom kernel when the previous 5★ was the objective's ℓ-th loss. */
	const lossKernel = (l: number) =>
		(lossKernels[l] ??= mixKernel(pool.nextRefund(lossesBefore, l - 1), K));

	/** D_{n−1} ∗ K_h, shared by the milestones and carried states that need it. */
	const shortCache = new Map<Step, Map<Dist, Dist>>();
	const afterShort = (prev: Step, k: Dist) => {
		let byK = shortCache.get(prev);
		if (!byK) shortCache.set(prev, (byK = new Map()));
		let D = byK.get(k);
		if (!D) byK.set(k, (D = convolve(k, prev.all)));
		return D;
	};
	const milestoneAcc = Array.from({ length: count }, () => new DistAccumulator());
	const nextAcc = new Map<string, { carry: Carry; acc: DistAccumulator }>();
	const lossesAcc = new Float64Array(maxN + 1);
	let pulls = 0;
	// Steps by first interval and n: the same for every κ with that first interval.
	const steps = new Map<Dist, Step[]>();

	for (const { carry, kernel, members } of groups.values()) {
		const mass = members.reduce((a, m) => a + total(m.dist), 0);
		const local = Array.from({ length: count }, () => new DistAccumulator());
		const ends = new Map<string, { carry: Carry; acc: DistAccumulator }>();
		const fromLoss =
			o.kind === 'character'
				? lossBefore(o.copies, carry.char, model)
				: o.kind === 'chronicled' && !flat
					? chronicledChain(o).afterMiss
					: null;
		const short = { start: 1, p: kernel.interval.p.slice(0, SHORT) };
		const long = { start: SHORT + 1, p: kernel.interval.p.slice(SHORT) };
		shortInterval ??= short;
		let cache = steps.get(kernel.first);
		if (!cache) steps.set(kernel.first, (cache = []));
		for (let n = 1; n <= kernel.nMax; n++) {
			if (!cache[n]) {
				if (n === 1) {
					const all = deficitOf(kernel.first, Q, 1, skip);
					cache[n] = { B: kernel.first, all, long: all, short: null };
				} else {
					const prev = cache[n - 1].B;
					const BS = convolve(prev, short);
					const BL = convolve(prev, long);
					const acc = new DistAccumulator();
					acc.add(BS, 1);
					acc.add(BL, 1);
					const s = deficitOf(BS, Q, n, skip);
					const l = deficitOf(BL, Q, n, skip);
					const all = new DistAccumulator();
					all.add(s, 1);
					all.add(l, 1);
					cache[n] = { B: acc.toDist(), all: all.toDist(), long: l, short: s };
				}
			}
			const step = cache[n];
			for (let m = 0; m < count; m++) {
				const w = kernel.milestone[m][n - 1];
				if (!w) continue;
				// Refunds before this 5★: the copies before milestone m (characters), n − 1 weapons.
				const before = flat ? refunds(n - 1, 0) : refunds(n - 1, m);
				if (!step.short) {
					local[m].add(convolve(before, step.all), w);
					continue;
				}
				// Long last interval: D_n. Short: D_{n−1} (before its refund h) + max(0, Δ − h).
				const prev = cache[n - 1];
				local[m].add(convolve(before, step.long), w);
				if (!flat) {
					// The previous 5★ was the objective's ℓ-th loss, or copy m with a known refund.
					const wl = m === 0 ? w : Math.min(w, fromLoss![m][n - 1] ?? 0);
					if (wl > 0) {
						const D = afterShort(prev, lossKernel(n - 1 - m));
						local[m].add(convolve(refunds(n - 2, m), D), wl);
					}
					if (w - wl > 0) {
						const D = afterShort(prev, K(T[m] - T[m - 1]));
						local[m].add(convolve(refunds(n - 2, m - 1), D), w - wl);
					}
				} else {
					const D = afterShort(prev, K(STARGLITTER.weapon5));
					local[m].add(convolve(refunds(n - 2, 0), D), w);
				}
			}
			for (const e of kernel.ends) {
				const w = e.byN[n - 1];
				if (!w) continue;
				let slot = ends.get(e.key);
				if (!slot) ends.set(e.key, (slot = { carry: e.carry, acc: new DistAccumulator() }));
				const after = flat ? refunds(n, 0) : refunds(n, o.copies);
				slot.acc.add(convolve(after, step.all), w);
				if (o.kind === 'character') lossesAcc[n - o.copies] += mass * w;
				pulls += mass * w * pullSum(kernel, n);
			}
		}
		const endList = [...ends.values()];
		const endDists = endList.map((e) => e.acc.toDist());
		const alone = members.length === 1;
		let Y = members[0].dist;
		if (!alone) {
			const sum = new DistAccumulator();
			for (const m of members) sum.add(m.dist, 1);
			Y = sum.toDist();
		}
		const r = convolveEach(Y, [...local.map((acc) => acc.toDist()), ...(alone ? endDists : [])]);
		fft ||= r.fft;
		local.forEach((_, m) => milestoneAcc[m].add(r.dists[m], 1));
		for (const member of members) {
			let e = r.dists.slice(count);
			if (!alone) {
				const re = convolveEach(member.dist, endDists);
				fft ||= re.fft;
				e = re.dists;
			}
			endList.forEach(({ carry: end }, i) => {
				// The end state, with this member's part of the carry that the kernel passed through.
				const next: Carry =
					o.kind === 'character'
						? { ...member.carry, char: end.char }
						: o.kind === 'weapon'
							? { ...member.carry, weapon: end.weapon }
							: { ...member.carry, chron: end.chron };
				const key = carryKey(next);
				let slot = nextAcc.get(key);
				if (!slot) nextAcc.set(key, (slot = { carry: next, acc: new DistAccumulator() }));
				slot.acc.add(e[i], 1);
			});
		}
	}

	const next: Offsets = new Map();
	for (const [key, { carry, acc }] of nextAcc) next.set(key, { carry, dist: acc.toDist() });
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
			poolDrops: ctx.poolDrops + (chronicled ? 0 : pulls * fourStarRates(banner).offCharacter),
			trioDrops: o.kind === 'character' ? pulls * fourStarRates(banner).featured : ctx.trioDrops
		},
		fft
	};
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
