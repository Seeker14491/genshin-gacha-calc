// Expected copies of tracked 4★s from the plan's pulls (PLAN.md §1.8, §2.10), and how many copies
// (copycount.ts, §2.11).
//
// An expectation is a sum over pulls of P(that pull gives the item). Two facts make the sum exact
// and cheap:
// - Banners are independent: each has its own 5★ pity, 4★ pity and 4★ guarantee, and the Radiance
//   counter couples character objectives only.
// - On one banner, timing ignores outcomes: which 5★ drops never changes the pity, so an objective
//   ends at a 5★ count drawn independently of when the 5★s come.
//
// For each banner b, a DP over its own pulls ℓ = 1, 2, … and (m 5★s before ℓ, 5★ pity, 4★ pity, 4★
// guarantee) gives F(ℓ, m) = P(m 5★s before pull ℓ and pull ℓ is a featured 4★), and O(ℓ, m) for an
// off-banner 4★ (any 4★ on the Chronicled Wish). Objective k on b runs while C_{k−1} ≤ m < C_k, C_k
// being b's 5★s through k, so it takes the share a_k(m) = P(C_{k−1} ≤ m < C_k) from the outcome
// chains. During k, b's pull ℓ is the plan's pull ℓ + V_k, where V_k, the pulls on the other banners'
// objectives before k, is independent of everything on b. Then
//     E[copies within N] = Σ_k Σ_ℓ x_k(ℓ)·P(V_k ≤ N − ℓ),   x_k(ℓ) = Σ_m a_k(m)·(w_f·F + w_o·O)(ℓ, m)
// with w_f and w_o the item's share of a featured or an off-banner 4★ on k. Every step sums
// non-negative terms over finite supports, with no truncation.
import { DistAccumulator, pointMass, trim, type Dist } from '../dist/pmf';
import { Lru } from '../lru';
import {
	eventPool4,
	eventPoolW4,
	FOUR_STAR,
	PITY,
	type EventPools,
	type PityBanner
} from '../model/params';
import { firstIntervalMax, intervalMax, intervalPmf, rate } from '../model/pity';
import { rate4 } from '../model/starglitter';
import { composeObjective, totalOffset, type Offsets, type PlanCache } from './compose';
import {
	bannerCopies,
	chainNodes,
	chainRows,
	COPY_CAP,
	countRows,
	planCopies,
	type BannerCopies
} from './copycount';
import {
	carryKey,
	initialCarries,
	objectiveKernel,
	objectiveSpecKey,
	type Carry,
	type ModelSettings
} from './kernels';
import {
	FEATURED_COUNT,
	fiveStarStart,
	normalizePlan,
	type NormalizedPlan,
	type NormFourStar,
	type NormObjective
} from './normalize';
import { spend } from './slice';
import { initialSpans, supportStep } from './support';
import type {
	CopyPulls,
	FourStarResult,
	FourStarRole,
	FourStarStart,
	FourStarType,
	PlanInput
} from './types';

// -- The 4★ state: index p₄·G + g, p₄ = 0 … hard (a 5★ can push it to hard), g the guarantee --------

/** 2 on banners with a 4★ guarantee, 1 on the Chronicled Wish. */
const guarantees = (b: PityBanner) => (FOUR_STAR[b].featured > 0 ? 2 : 1);
const width4 = (b: PityBanner) => (FOUR_STAR[b].hard + 1) * guarantees(b);

/** One pull that isn't a 5★, on a distribution over the 4★ state. */
function no5Step(b: PityBanner, s: Float64Array): Float64Array {
	const { hard, featured } = FOUR_STAR[b];
	const G = guarantees(b);
	const out = new Float64Array(s.length);
	for (let p4 = 0; p4 <= hard; p4++) {
		const r = rate4(b, p4 + 1);
		for (let g = 0; g < G; g++) {
			const w = s[p4 * G + g];
			if (w === 0) continue;
			const pf = g ? 1 : featured;
			out[0] += w * r * pf;
			out[G - 1] += w * r * (1 - pf);
			if (r < 1) out[Math.min(p4 + 1, hard) * G + g] += w * (1 - r);
		}
	}
	return out;
}

/** A 5★ pull: no 4★, but 4★ pity still advances. */
function fiveStep(b: PityBanner, s: Float64Array): Float64Array {
	const { hard } = FOUR_STAR[b];
	const G = guarantees(b);
	const out = new Float64Array(s.length);
	for (let p4 = 0; p4 <= hard; p4++)
		for (let g = 0; g < G; g++) out[Math.min(p4 + 1, hard) * G + g] += s[p4 * G + g];
	return out;
}

const priorCache = new Map<PityBanner, Float64Array[]>();

/**
 * The Unknown 4★ state: the joint chain's long run given the banner's 5★ pity p (PLAN.md §1.8).
 * The 5★ timing never depends on the 4★ state, so given p it is ν, the long-run state right after a
 * 5★, followed by p pulls without one. ν is the fixed point of a whole 5★ interval, which a 4★
 * state forgets almost entirely, so each iteration cuts the change about a hundredfold.
 */
export function fourStarPrior(b: PityBanner, p: number): Float64Array {
	let byPity = priorCache.get(b);
	if (!byPity) {
		const f = intervalPmf(b);
		let nu: Float64Array = new Float64Array(width4(b));
		nu[0] = 1;
		for (let it = 0; it < 200; it++) {
			const next = new Float64Array(nu.length);
			let s: Float64Array = nu;
			for (let i = 0; i < f.p.length; i++) {
				const after = fiveStep(b, s);
				for (let x = 0; x < next.length; x++) next[x] += f.p[i] * after[x];
				s = no5Step(b, s);
			}
			const moved = next.reduce((d, x, i) => Math.max(d, Math.abs(x - nu[i])), 0);
			nu = next;
			// About ten iterations reach rounding (2–3·10⁻¹⁶ on entries up to 1).
			if (moved <= 4 * Number.EPSILON) break;
		}
		byPity = [nu];
		for (let q = 1; q < PITY[b].hard; q++) byPity.push(no5Step(b, byPity[q - 1]));
		priorCache.set(b, byPity);
	}
	return byPity[p];
}

/** A banner's 4★ state at the plan's start: as entered, or the Unknown prior. */
export function fourStarStartState(
	b: PityBanner,
	pity5: number,
	known: FourStarStart | null
): Float64Array {
	if (!known) return fourStarPrior(b, pity5);
	const s = new Float64Array(width4(b));
	s[known.pity * guarantees(b) + (known.guaranteed && guarantees(b) === 2 ? 1 : 0)] = 1;
	return s;
}

// -- The per-banner DP -----------------------------------------------------------------------------

export interface BannerDP {
	/** Rows m = 0 … M − 1 (5★s before the pull). */
	M: number;
	/** Pulls ℓ = 1 … L on the banner; every path has M 5★s by pull L. */
	L: number;
	/** F[ℓ·M + m]: P(m 5★s before pull ℓ, and pull ℓ is a featured 4★). */
	F: Float64Array;
	/** O[ℓ·M + m]: the same for an off-banner 4★ (any 4★ on the Chronicled Wish). */
	O: Float64Array;
}

/**
 * The DP from 5★ pity `p50` and 4★ state `sigma0`, while fewer than M 5★s have come: per pull, a 5★
 * with r₅(p₅ + 1), otherwise a 4★ with r₄(p₄ + 1), featured with the 4★ 50/50 or the guarantee.
 * Yields between slices of work.
 */
export function* bannerDP(
	b: PityBanner,
	p50: number,
	sigma0: Float64Array,
	M: number
): Generator<undefined, BannerDP> {
	const h5 = PITY[b].hard;
	const { hard: h4, featured } = FOUR_STAR[b];
	const G = guarantees(b);
	const P4 = h4 + 1;
	const W = P4 * G;
	const S = h5 * W;
	const firstMax = firstIntervalMax(b, p50);
	const iMax = intervalMax(b);
	const L = firstMax + (M - 1) * iMax;
	const r5 = Float64Array.from({ length: h5 }, (_, p) => rate(b, p + 1));
	const r4 = Float64Array.from({ length: P4 }, (_, k) => rate4(b, k + 1));
	let cur = new Float64Array(M * S);
	let nx = new Float64Array(M * S);
	cur.set(sigma0, p50 * W);
	const F = new Float64Array((L + 1) * M);
	const O = new Float64Array((L + 1) * M);
	let lo = 0;
	for (let l = 1; l <= L; l++) {
		let work = 0;
		const hi = Math.min(M - 1, l - 1);
		nx.fill(0, lo * S, Math.min(M, hi + 2) * S);
		for (let m = lo; m <= hi; m++) {
			const base = m * S;
			const up = m + 1 < M ? base + S : -1;
			let f = 0;
			let o = 0;
			// m 5★s in l − 1 pulls leave 5★ pity below l − m (exactly p50 + l − 1 with none yet).
			const p5Lo = m === 0 ? p50 + l - 1 : 0;
			const p5Hi = Math.min(h5 - 1, m === 0 ? p50 + l - 1 : l - 1 - m);
			for (let p5 = p5Lo; p5 <= p5Hi; p5++) {
				const q5 = r5[p5];
				const row = base + p5 * W;
				const nextRow = row + W;
				work += W;
				for (let p4 = 0; p4 < P4; p4++) {
					const q4 = r4[p4];
					const p4n = p4 + 1 < P4 ? p4 + 1 : h4;
					for (let g = 0; g < G; g++) {
						const w = cur[row + p4 * G + g];
						if (w === 0) continue;
						if (up >= 0) nx[up + p4n * G + g] += w * q5;
						if (q5 >= 1) continue;
						const wn = w * (1 - q5);
						const w4 = wn * q4;
						const pf = g ? 1 : featured;
						f += w4 * pf;
						o += w4 * (1 - pf);
						nx[nextRow] += w4 * pf;
						nx[nextRow + G - 1] += w4 * (1 - pf);
						if (q4 < 1) nx[nextRow + p4n * G + g] += wn * (1 - q4);
					}
				}
			}
			F[l * M + m] = f;
			O[l * M + m] = o;
		}
		// Every path has its (lo + 1)-th 5★ by pull firstMax + lo·iMax.
		while (lo < M - 1 && l >= firstMax + lo * iMax) lo++;
		[cur, nx] = [nx, cur];
		if (spend(work + M)) yield;
	}
	return { M, L, F, O };
}

const dpCache = new Lru<BannerDP>(8);

/** The DP for a banner's start state with at least M rows, cached across plans and edits. */
function* cachedDP(
	b: PityBanner,
	p50: number,
	known: FourStarStart | null,
	M: number
): Generator<undefined, BannerDP> {
	const key = `${b}|${p50}|${known ? `${known.pity}.${+known.guaranteed}` : 'u'}`;
	const hit = dpCache.get(key);
	if (hit && hit.M >= M) return hit;
	const dp = yield* bannerDP(b, p50, fourStarStartState(b, p50, known), M);
	dpCache.set(key, dp);
	return dp;
}

// -- Active weights: a_k(m) = P(C_{k−1} ≤ m < C_k) --------------------------------------------------

const bannerOf = (o: NormObjective): PityBanner => o.kind;

/**
 * a_k(m) for each of banner b's objectives (`indices`, in plan order), P(C_k = c) (`ends`), and the
 * most 5★s b can take.
 * The cumulative 5★ count is carried with the end state the next objective's chain starts from:
 * the counter on the character banner, nothing elsewhere.
 */
export function activeWeights(
	plan: NormalizedPlan,
	b: PityBanner,
	indices: number[],
	model: ModelSettings
): { a: Float64Array[]; ends: Float64Array[]; M: number } {
	let states = new Map<string, { carry: Carry; D: Float64Array }>();
	for (const { carry, weight } of b === 'character'
		? initialCarries(plan)
		: initialCarries(plan)
				.slice(0, 1)
				.map((x) => ({ ...x, weight: 1 })))
		states.set(carryKey(carry), { carry, D: Float64Array.of(weight) });
	const raw: Float64Array[] = [];
	const ends: Float64Array[] = [];
	for (const i of indices) {
		const o = plan.objectives[i];
		const next = new Map<string, { carry: Carry; D: Float64Array }>();
		let a = new Float64Array(0);
		for (const { carry, D } of states.values()) {
			const kernel = objectiveKernel(o, carry, model);
			const n = kernel.nMax;
			// surv[x] = P(N > x) for x = 0 … nMax − 1, N the objective's 5★s, summed from the tail.
			const surv = new Float64Array(n);
			let tail = 0;
			for (let x = n; x >= 1; x--) {
				for (const e of kernel.ends) tail += e.byN[x - 1];
				surv[x - 1] = tail;
			}
			if (a.length < D.length + n) {
				const grown = new Float64Array(D.length + n);
				grown.set(a);
				a = grown;
			}
			for (let c = 0; c < D.length; c++) {
				const w = D[c];
				if (w === 0) continue;
				for (let x = 0; x < n; x++) a[c + x] += w * surv[x];
			}
			for (const e of kernel.ends) {
				// The next objective on this banner starts at pity 0, any guarantee cleared.
				let slot = next.get(e.key);
				if (!slot) next.set(e.key, (slot = { carry: e.carry, D: new Float64Array(0) }));
				if (slot.D.length < D.length + n) {
					const grown = new Float64Array(D.length + n);
					grown.set(slot.D);
					slot.D = grown;
				}
				for (let c = 0; c < D.length; c++) {
					const w = D[c];
					if (w === 0) continue;
					for (let x = 1; x <= n; x++) slot.D[c + x] += w * e.byN[x - 1];
				}
			}
		}
		raw.push(a);
		// P(C_k = c): the 5★s through this objective.
		let C = new Float64Array(0);
		for (const { D } of next.values()) {
			if (C.length < D.length) {
				const grown = new Float64Array(D.length);
				grown.set(C);
				C = grown;
			}
			for (let c = 0; c < D.length; c++) C[c] += D[c];
		}
		ends.push(C);
		states = next;
	}
	let M = 0;
	for (const { D } of states.values())
		for (let c = D.length - 1; c > M; c--)
			if (D[c] > 0) {
				M = c;
				break;
			}
	return { a: raw.map((a) => a.subarray(0, M)), ends, M };
}

// -- Placement: V_k, the pulls on other banners before objective k ---------------------------------

/** `convolve` (the same products in the same order), yielding between slices of work. */
export function* convolveSliced(a: Dist, b: Dist): Generator<undefined, Dist> {
	const ap = a.p;
	const bp = b.p;
	const m = bp.length;
	const out = new Float64Array(Math.max(0, ap.length + m - 1));
	for (let i = 0; i < ap.length; i++) {
		const ai = ap[i];
		if (ai !== 0) for (let j = 0; j < m; j++) out[i + j] += ai * bp[j];
		if (spend(ai !== 0 ? m + 1 : 1)) yield;
	}
	return { start: a.start + b.start, p: out };
}

/**
 * The pulls on banner b through each of its objectives (index j = how many have ended; j = 0 is
 * none), from the composer on b's objectives alone. Yields after each objective.
 */
function* bannerDurations(
	plan: NormalizedPlan,
	b: PityBanner,
	indices: number[],
	model: ModelSettings,
	cache: PlanCache | undefined
): Generator<undefined, Dist[]> {
	const carries =
		b === 'character'
			? initialCarries(plan)
			: initialCarries(plan)
					.slice(0, 1)
					.map((x) => ({ ...x, weight: 1 }));
	let offsets: Offsets = new Map();
	for (const { carry, weight } of carries)
		offsets.set(carryKey(carry), { carry, dist: pointMass(0, weight) });
	const out: Dist[] = [pointMass(0)];
	let prefix = `4★${b}|${JSON.stringify({ model, start: fiveStarStart(plan) })}`;
	for (const i of indices) {
		const o = plan.objectives[i];
		prefix += `/${objectiveSpecKey(o)}`;
		let stage = cache?.get(prefix);
		if (!stage) {
			stage = composeObjective(o, offsets, model);
			cache?.set(prefix, stage);
			yield;
		}
		offsets = stage.next;
		out.push(totalOffset(offsets));
	}
	return out;
}

// -- Item shares ------------------------------------------------------------------------------------

/** An item's share of a featured (f) and an off-banner (o) 4★ on objective `o` in `role`. */
export function fourStarShares(
	pools: EventPools,
	o: NormObjective,
	type: FourStarType,
	role: FourStarRole
): { f: number; o: number } {
	if (role === 'none') return { f: 0, o: 0 };
	if (o.kind === 'chronicled') {
		const share = FOUR_STAR.chronicled.offCharacter;
		return {
			f: 0,
			o: type === 'character' ? share / o.pool.characters4 : (1 - share) / o.pool.weapons4
		};
	}
	if (role === 'featured') return { f: 1 / FEATURED_COUNT[o.kind], o: 0 };
	const share = FOUR_STAR[o.kind].offCharacter;
	return {
		f: 0,
		o:
			type === 'character'
				? share / eventPool4(pools, o.kind)
				: (1 - share) / eventPoolW4(pools, o.kind)
	};
}

// -- The plan ---------------------------------------------------------------------------------------

/**
 * Every tracked 4★'s expected copies and copy counts, or null without one (or with input errors).
 * The work runs in slices: the generator yields undefined between them, so a caller can stop for
 * newer input. It yields the results once with the expected copies alone (`dist` null), before the
 * counts.
 */
export type FourStarTask = Generator<FourStarResult[] | undefined, FourStarResult[]>;

export function fourStarTask(input: PlanInput, cache?: PlanCache): FourStarTask | null {
	const { plan } = normalizePlan(input);
	if (!plan || !plan.fourStars.length) return null;
	return fourStarCopies(plan, cache);
}

/** fourStarTask, run to the end. */
export function computeFourStars(input: PlanInput, cache?: PlanCache): FourStarResult[] | null {
	const task = fourStarTask(input, cache);
	return task ? finish(task) : null;
}

export function finish<T>(task: Generator<unknown, T>): T {
	for (;;) {
		const step = task.next();
		if (step.done) return step.value;
	}
}

/** Per-banner copy DPs, by start state, objectives and item shares. */
const copyCache = new Lru<BannerCopies>(16);

/** Empties the per-banner DP caches, for tests: the next task starts cold, whatever ran before. */
export function clearFourStarCaches(): void {
	dpCache.clear();
	copyCache.clear();
}

export function* fourStarCopies(plan: NormalizedPlan, cache?: PlanCache): FourStarTask {
	const model: ModelSettings = { counter2Win: plan.counter2Win };
	const { objectives, fourStars } = plan;
	const banners = new Map<PityBanner, number[]>();
	objectives.forEach((o, i) => {
		const list = banners.get(bannerOf(o));
		if (list) list.push(i);
		else banners.set(bannerOf(o), [i]);
	});
	const startOf = (b: PityBanner) => plan.start[b];

	// Per objective: Σ_m a_k(m)·F(ℓ, m) and the same for O, over b's pulls ℓ.
	const featured: (Dist | null)[] = objectives.map(() => null);
	const offBanner: (Dist | null)[] = objectives.map(() => null);
	let lastPull = 0;
	/** Each banner's active weights and longest run of pulls. */
	const weights = new Map<PityBanner, ReturnType<typeof activeWeights>>();
	const lengths = new Map<PityBanner, number>();
	for (const [b, indices] of banners) {
		const w = activeWeights(plan, b, indices, model);
		const { a, M } = w;
		const L = firstIntervalMax(b, startOf(b).pity) + (M - 1) * intervalMax(b);
		weights.set(b, w);
		lengths.set(b, L);
		lastPull += L;
		yield;
		const wanted = indices.filter((i) => fourStars.some((f) => f.roles[i] !== 'none'));
		if (!wanted.length) continue;
		const dp = yield* cachedDP(b, startOf(b).pity, startOf(b).fourStar, M);
		const W = dp.M;
		for (const i of wanted) {
			const ak = a[indices.indexOf(i)];
			const fx = new Float64Array(L);
			const ox = new Float64Array(L);
			for (let l = 1; l <= L; l++) {
				let fs = 0;
				let os = 0;
				for (let m = 0; m < ak.length; m++) {
					const w = ak[m];
					if (w === 0) continue;
					fs += w * dp.F[l * W + m];
					os += w * dp.O[l * W + m];
				}
				fx[l - 1] = fs;
				ox[l - 1] = os;
			}
			featured[i] = trim({ start: 1, p: fx });
			offBanner[i] = trim({ start: 1, p: ox });
			yield;
		}
	}

	// V_k: the other banners' pulls through their objectives before k.
	if (banners.size > 1) {
		const durations = new Map<PityBanner, Dist[]>();
		for (const [b, indices] of banners)
			durations.set(b, yield* bannerDurations(plan, b, indices, model, cache));
		const done = new Map<PityBanner, number>();
		for (let i = 0; i < objectives.length; i++) {
			const b = bannerOf(objectives[i]);
			if (featured[i]) {
				let V = pointMass(0);
				for (const [other, list] of durations)
					if (other !== b) V = yield* convolveSliced(V, list[done.get(other) ?? 0]);
				featured[i] = yield* convolveSliced(featured[i]!, V);
				offBanner[i] = yield* convolveSliced(offBanner[i]!, V);
			}
			done.set(b, (done.get(b) ?? 0) + 1);
		}
	}

	// Per objective, the pulls it can hold a 4★ on (the exact support analysis, PLAN.md §2.7): from
	// the first it can start on, after the fewest pulls before it, to the one before the last it can
	// end on, which is its 5★.
	const spans: CopyPulls[] = [];
	let starts = initialSpans(plan);
	for (const o of objectives) {
		const { next } = supportStep(o, starts, model);
		let from = Infinity;
		let to = -Infinity;
		for (const s of starts.values()) from = Math.min(from, s.min + 1);
		for (const s of next.values()) to = Math.max(to, s.max - 1);
		spans.push({ from, to });
		starts = next;
	}

	const results = fourStars.map((f) => itemResult(plan, f, featured, offBanner, spans, lastPull));
	yield results.map((r) => ({ ...r }));

	// Copy counts: per item, each banner's DP (shared by items with the same shares there), then the
	// banners interleaved in plan order. With the same shares on all of a banner's objectives (always
	// so with one), the DP's rows are the banner's 5★ count; otherwise the objective chain's states.
	const order = objectives.map((o, i): [PityBanner, number] => {
		const b = bannerOf(o);
		return [b, banners.get(b)!.indexOf(i)];
	});
	for (let k = 0; k < fourStars.length; k++) {
		const f = fourStars[k];
		const cap = COPY_CAP[f.type];
		const byBanner = new Map<PityBanner, BannerCopies>();
		for (const [b, indices] of banners) {
			const shares = indices.map((i) =>
				fourStarShares(plan.pools, objectives[i], f.type, f.roles[i])
			);
			const none = shares.every((x) => x.f === 0 && x.o === 0);
			const same = shares.every((x) => x.f === shares[0].f && x.o === shares[0].o);
			const key = JSON.stringify({
				b,
				start: startOf(b),
				model,
				specs: indices.map((i) => objectiveSpecKey(objectives[i])),
				item: none ? null : { cap, shares }
			});
			let res = copyCache.get(key);
			if (!res) {
				const { a, ends, M } = weights.get(b)!;
				const rows = same
					? countRows(a, ends, M, shares[0].f, shares[0].o)
					: chainRows(
							chainNodes(plan, indices, b, model),
							shares.map((x) => x.f),
							shares.map((x) => x.o)
						);
				const { pity, fourStar } = startOf(b);
				res = yield* bannerCopies(
					b,
					pity,
					none ? null : fourStarStartState(b, pity, fourStar),
					rows,
					cap,
					lengths.get(b)!
				);
				copyCache.set(key, res);
			}
			byBanner.set(b, res);
		}
		const { dist, gain } = yield* planCopies(order, byBanner, cap + 1, lastPull);
		results[k].dist = dist;
		results[k].gain = gain;
	}
	return results;
}

function itemResult(
	plan: NormalizedPlan,
	f: NormFourStar,
	featured: (Dist | null)[],
	offBanner: (Dist | null)[],
	spans: CopyPulls[],
	lastPull: number
): FourStarResult {
	const acc = new DistAccumulator();
	const copyPulls: CopyPulls[] = [];
	const byObjective = plan.objectives.map((o, i) => {
		const role = f.roles[i];
		const w = fourStarShares(plan.pools, o, f.type, role);
		const { from, to } = spans[i];
		if ((w.f > 0 || w.o > 0) && from <= to) {
			// Spans start in plan order; one that meets or overlaps the last joins it.
			const last = copyPulls.at(-1);
			if (last && from <= last.to + 1) last.to = Math.max(last.to, to);
			else copyPulls.push({ from, to });
		}
		let total = 0;
		for (const [d, share] of [
			[featured[i], w.f],
			[offBanner[i], w.o]
		] as const) {
			if (!d || share === 0) continue;
			acc.add(d, share);
			for (let x = 0; x < d.p.length; x++) total += share * d.p[x];
		}
		return { objectiveId: o.id, role, total };
	});
	const per = acc.toDist();
	const expected = new Float64Array(lastPull + 1);
	let s = 0;
	for (let N = 0; N <= lastPull; N++) {
		const i = N - per.start;
		if (i >= 0 && i < per.p.length) s += per.p[i];
		expected[N] = s;
	}
	return {
		id: f.id,
		expected,
		total: s,
		byObjective,
		cap: COPY_CAP[f.type],
		copyPulls,
		dist: null,
		gain: null
	};
}
