// How many copies of a tracked 4★ the plan's pulls give (PLAN.md §2.11): P(exactly c copies within N
// pulls) for c = 0 … cap, the last meaning cap or more.
//
// Linearity gave the expected copies (fourstar.ts); a count needs the joint process. Per banner, a DP
// over the banner's own pulls carries (objective chain state, 5★ pity, 4★ pity and guarantee, copies):
// - The chain state is (objective on the banner, its start carry, 5★s into it). An objective's
//   outcomes never depend on the timing or on the 4★s, so it enters only through its hazard: P(it
//   ends at this 5★, in end carry e | it hasn't yet), from its kernel. The first objective's start
//   carries (the counter odds) are merged, since nothing else depends on them.
// - A pull is a 5★ with r₅(p₅ + 1); otherwise a 4★ with r₄(p₄ + 1), featured with the 4★ 50/50 or
//   the guarantee, and the item with its share of that kind of 4★ on the active objective.
// The DP records, per objective j on the banner and banner pull ℓ,
//     A_j(ℓ, c) = P(pull ℓ is in j, and the banner has given c copies after it)
//     G_j(ℓ, c) = P(pull ℓ is in j and gives a copy, the banner having given c < cap before it)
//     E_j(ℓ, c) = P(j ends at pull ℓ, with c copies).
// Banners are independent. Plan pull N in objective i (banner b, its j-th) is b's pull N − V, V being
// the other banners' pulls through their objectives before i, which gave Z′ copies:
//     P(N in i, Z_N = c) = Σ_{v, c′} P(V = v, Z′ = c′) · A_j(N − v, c ⊖ c′)
// with (V, Z′) the 2D convolution of those banners' E. Past the plan's end Z_N = Z_T, and (T, Z_T) is
// the convolution of every banner's last E. P(the plan's pull N gives the k-th copy) is the same sum
// with G_j for A_j, at c = k − 1: it never subtracts one cdf from the next, which would lose a tail
// chance below the cdf's rounding. Every step adds non-negative products, copies being capped at
// `cap` (absorbing): no truncation, no cancellation.
import { FOUR_STAR, PITY, type PityBanner } from '../model/params';
import { rate } from '../model/pity';
import { rate4 } from '../model/starglitter';
import { initialCarries, objectiveKernel, type Carry, type ModelSettings } from './kernels';
import type { NormalizedPlan } from './normalize';
import { spend } from './slice';
import type { FourStarType } from './types';

/**
 * Copies counted per tracked 4★: up to C6 (7 copies) for a character, R5 (5) for a weapon. The top
 * count stands for that many or more.
 */
export const COPY_CAP: Readonly<Record<FourStarType, number>> = { character: 7, weapon: 5 };

/** A distribution over (pulls ℓ = start … start + n − 1, copies c = 0 … C − 1): p[(ℓ − start)·C + c]. */
export interface Grid {
	start: number;
	n: number;
	C: number;
	p: Float64Array;
}

const DELTA: Grid = { start: 0, n: 1, C: 1, p: Float64Array.of(1) };

// -- The objective chain on one banner --------------------------------------------------------------

export interface ChainNode {
	/** The objective's index among the banner's objectives. */
	j: number;
	nMax: number;
	/** Its first DP row: x 5★s into the objective is row base + x. */
	base: number;
	/** At a 5★ after x others in the objective: P(it goes on) and P(it ends). */
	cont: Float64Array;
	end: Float64Array;
	/** P(it ends, and the next objective starts in that node), by x. */
	next: { node: number; p: Float64Array }[];
}

/**
 * The chain of banner b's objectives (`indices`, plan order): one node per objective and start carry,
 * the first objective's start carries merged.
 */
export function chainNodes(
	plan: NormalizedPlan,
	indices: number[],
	b: PityBanner,
	model: ModelSettings
): ChainNode[] {
	const nodes: ChainNode[] = [];
	const first =
		b === 'character'
			? initialCarries(plan)
			: [{ carry: initialCarries(plan)[0].carry, weight: 1 }];
	let starts: { key: string; mix: { carry: Carry; weight: number }[] }[] = [
		{ key: '', mix: first }
	];
	let rows = 0;
	let links: { node: ChainNode; byEnd: Map<string, Float64Array> }[] = [];
	for (let j = 0; j < indices.length; j++) {
		const o = plan.objectives[indices[j]];
		const startNode = new Map<string, number>();
		const made: { node: ChainNode; byEnd: Map<string, Float64Array> }[] = [];
		const nextStarts = new Map<string, Carry>();
		for (const s of starts) {
			const ends = new Map<string, { carry: Carry; byN: number[] }>();
			let nMax = 0;
			for (const { carry, weight } of s.mix) {
				const k = objectiveKernel(o, carry, model);
				nMax = Math.max(nMax, k.nMax);
				for (const e of k.ends) {
					let slot = ends.get(e.key);
					if (!slot) ends.set(e.key, (slot = { carry: e.carry, byN: [] }));
					e.byN.forEach((x, n) => (slot.byN[n] = (slot.byN[n] ?? 0) + weight * x));
				}
			}
			// S[x] = P(the objective takes more than x 5★s), summed from the tail.
			const T = new Float64Array(nMax);
			for (const e of ends.values()) e.byN.forEach((x, n) => (T[n] += x));
			const S = new Float64Array(nMax + 1);
			for (let x = nMax - 1; x >= 0; x--) S[x] = S[x + 1] + T[x];
			const ratio = (a: number, x: number) => (S[x] > 0 ? a / S[x] : 0);
			const node: ChainNode = {
				j,
				nMax,
				base: rows,
				cont: Float64Array.from({ length: nMax }, (_, x) => ratio(S[x + 1], x)),
				end: Float64Array.from({ length: nMax }, (_, x) => ratio(T[x], x)),
				next: []
			};
			rows += nMax;
			startNode.set(s.key, nodes.length);
			nodes.push(node);
			const byEnd = new Map<string, Float64Array>();
			for (const [key, e] of ends) {
				byEnd.set(
					key,
					Float64Array.from({ length: nMax }, (_, x) => ratio(e.byN[x] ?? 0, x))
				);
				nextStarts.set(key, e.carry);
			}
			made.push({ node, byEnd });
		}
		for (const { node, byEnd } of links)
			for (const [key, p] of byEnd) node.next.push({ node: startNode.get(key)!, p });
		links = made;
		starts = [...nextStarts].map(([key, carry]) => ({ key, mix: [{ carry, weight: 1 }] }));
	}
	return nodes;
}

// -- Rows -------------------------------------------------------------------------------------------

/** A weighted link: to a row (a 5★'s move) or to an objective (where a pull's mass is recorded). */
export interface Link {
	to: number;
	p: number;
}

/**
 * The rows of a banner's DP: what a path needs beyond its pity, 4★ state and copies.
 * - `jumps[r]`: the rows a 5★ moves a path to, entered at 5★ pity 0, with their probabilities; the
 *   rest leaves the banner's objectives.
 * - `pulls[r]`: A_j(ℓ, ·) gets weight p of the copies after a pull from row r.
 * - `fives[r]`: E_j(ℓ, ·) gets weight p of the copies at a 5★ from row r.
 * - `wf[r]`, `wo[r]`: the item's share of a featured and of an off-banner 4★ in row r.
 */
export interface RowPlan {
	J: number;
	jumps: Link[][];
	pulls: Link[][];
	fives: Link[][];
	wf: Float64Array;
	wo: Float64Array;
}

/**
 * Rows m = 5★s so far on the banner, for an item with the same shares on all its objectives: the
 * pulls and copies are then independent of the objective chain, which enters through
 * a_j(m) = P(C_{j−1} ≤ m < C_j) and P(C_j = m + 1) (`a`, `ends` from fourstar.ts's activeWeights).
 * M is the most 5★s the banner's objectives take.
 */
export function countRows(
	a: Float64Array[],
	ends: Float64Array[],
	M: number,
	wf: number,
	wo: number
): RowPlan {
	const at = (x: Float64Array, i: number) => (i < x.length ? x[i] : 0);
	const links = (xs: Float64Array[], shift: number, m: number) =>
		xs.map((x, j) => ({ to: j, p: at(x, m + shift) })).filter((x) => x.p > 0);
	return {
		J: a.length,
		jumps: Array.from({ length: M }, (_, m) => (m + 1 < M ? [{ to: m + 1, p: 1 }] : [])),
		pulls: Array.from({ length: M }, (_, m) => links(a, 0, m)),
		fives: Array.from({ length: M }, (_, m) => links(ends, 1, m)),
		wf: new Float64Array(M).fill(wf),
		wo: new Float64Array(M).fill(wo)
	};
}

/** Rows (chain node, 5★s into its objective), for an item whose shares differ between objectives. */
export function chainRows(nodes: ChainNode[], wf: number[], wo: number[]): RowPlan {
	const R = nodes.reduce((s, n) => s + n.nMax, 0);
	const plan: RowPlan = {
		J: nodes.reduce((m, n) => Math.max(m, n.j + 1), 0),
		jumps: [],
		pulls: [],
		fives: [],
		wf: new Float64Array(R),
		wo: new Float64Array(R)
	};
	for (const n of nodes)
		for (let x = 0; x < n.nMax; x++) {
			const r = n.base + x;
			const jumps: Link[] = n.cont[x] > 0 ? [{ to: r + 1, p: n.cont[x] }] : [];
			for (const next of n.next)
				if (next.p[x] > 0) jumps.push({ to: nodes[next.node].base, p: next.p[x] });
			plan.jumps[r] = jumps;
			plan.pulls[r] = [{ to: n.j, p: 1 }];
			plan.fives[r] = n.end[x] > 0 ? [{ to: n.j, p: n.end[x] }] : [];
			plan.wf[r] = wf[n.j];
			plan.wo[r] = wo[n.j];
		}
	return plan;
}

// -- The per-banner DP ------------------------------------------------------------------------------

export interface BannerCopies {
	/** Per objective on the banner: A_j, G_j and E_j over the banner's pulls 1 … L. */
	A: Grid[];
	G: Grid[];
	E: Grid[];
}

/**
 * The DP of one banner over `rows`, from 5★ pity `p50` and 4★ state `sigma0`. With `sigma0` null the
 * item never comes from this banner: the 4★ state is dropped and every pull counts 0 copies.
 */
export function* bannerCopies(
	b: PityBanner,
	p50: number,
	sigma0: Float64Array | null,
	rows: RowPlan,
	cap: number,
	L: number
): Generator<undefined, BannerCopies> {
	const track = sigma0 !== null;
	const h5 = PITY[b].hard;
	const { hard: h4, featured } = FOUR_STAR[b];
	const G = track && featured > 0 ? 2 : 1;
	const P4 = track ? h4 + 1 : 1;
	const W = P4 * G;
	const C = track ? cap + 1 : 1;
	const WC = W * C;
	const RS = h5 * WC;
	const R = rows.jumps.length;
	const r5 = Float64Array.from({ length: h5 }, (_, p) => rate(b, p + 1));
	const r4 = Float64Array.from({ length: P4 }, (_, k) => rate4(b, k + 1));

	let cur = new Float64Array(R * RS);
	let nx = new Float64Array(R * RS);
	// The p₅ range holding mass, per row, now and after the pull.
	let lo = new Int32Array(R).fill(h5);
	let hi = new Int32Array(R).fill(-1);
	let nlo = new Int32Array(R).fill(h5);
	let nhi = new Int32Array(R).fill(-1);
	if (track) for (let s = 0; s < W; s++) cur[p50 * WC + s * C] = sigma0[s];
	else cur[p50 * WC] = 1;
	lo[0] = hi[0] = p50;

	const A = Array.from({ length: rows.J }, () => new Float64Array((L + 1) * C));
	const Gain = Array.from({ length: rows.J }, () => new Float64Array((L + 1) * C));
	const E = Array.from({ length: rows.J }, () => new Float64Array((L + 1) * C));
	// Per row and pull: the copies after the pull, the copies before a pull that gives one, and the
	// 5★s' mass by 4★ state and copies.
	const into = new Float64Array(C);
	const gets = new Float64Array(C);
	const out5 = new Float64Array(WC);
	const five = new Float64Array(C);
	let work = 0;
	for (let l = 1; l <= L; l++) {
		let any = false;
		const at = l * C;
		for (let r = 0; r < R; r++) {
			const pLo = lo[r];
			const pHi = hi[r];
			if (pLo > pHi) continue;
			any = true;
			const fw = rows.wf[r];
			const ow = rows.wo[r];
			for (let p5 = pLo; p5 <= pHi; p5++) {
				const q5 = r5[p5];
				const src = r * RS + p5 * WC;
				const dst = src + WC;
				if (!track) {
					const w = cur[src];
					work++;
					if (w === 0) continue;
					into[0] += w;
					out5[0] += w * q5;
					if (q5 < 1) nx[dst] += w * (1 - q5);
					continue;
				}
				for (let p4 = 0; p4 < P4; p4++) {
					const q4 = r4[p4];
					const p4n = p4 + 1 < P4 ? p4 + 1 : h4;
					for (let g = 0; g < G; g++) {
						const s = src + (p4 * G + g) * C;
						// The 4★ state after a pull without a 4★, and after a featured or off-banner one.
						const after = (p4n * G + g) * C;
						const toO = dst + (G - 1) * C;
						const pf = g ? 1 : featured;
						work += C;
						for (let c = 0; c < C; c++) {
							const w = cur[s + c];
							if (w === 0) continue;
							const w5 = w * q5;
							into[c] += w5;
							out5[after + c] += w5;
							if (q5 >= 1) continue;
							const wn = w * (1 - q5);
							const w4 = wn * q4;
							const wF = w4 * pf;
							const wO = w4 * (1 - pf);
							const up = c < cap ? c + 1 : cap;
							const missF = wF * (1 - fw);
							const missO = wO * (1 - ow);
							nx[dst + up] += wF * fw;
							nx[dst + c] += missF;
							nx[toO + up] += wO * ow;
							nx[toO + c] += missO;
							const none = q4 < 1 ? wn * (1 - q4) : 0;
							nx[dst + after + c] += none;
							const got = wF * fw + wO * ow;
							into[up] += got;
							if (c < cap) gets[c] += got;
							into[c] += missF + missO + none;
						}
					}
				}
			}
			// The row's 5★s move on at once, and its pull is recorded once.
			for (let k = 0; k < WC; k++) five[k % C] += out5[k];
			for (const { to, p } of rows.jumps[r]) {
				const t = to * RS;
				for (let k = 0; k < WC; k++) nx[t + k] += out5[k] * p;
				nlo[to] = 0;
				nhi[to] = Math.max(nhi[to], 0);
			}
			for (const { to, p } of rows.pulls[r]) {
				const Aj = A[to];
				const Gj = Gain[to];
				for (let c = 0; c < C; c++) {
					Aj[at + c] += into[c] * p;
					Gj[at + c] += gets[c] * p;
				}
			}
			for (const { to, p } of rows.fives[r]) {
				const Ej = E[to];
				for (let c = 0; c < C; c++) Ej[at + c] += five[c] * p;
			}
			into.fill(0);
			gets.fill(0);
			out5.fill(0);
			five.fill(0);
			// Pity h5 − 1 always gives a 5★, so nothing stays in the row from it.
			const stayLo = pLo + 1;
			const stayHi = Math.min(pHi + 1, h5 - 1);
			if (stayLo <= stayHi) {
				nlo[r] = Math.min(nlo[r], stayLo);
				nhi[r] = Math.max(nhi[r], stayHi);
			}
			// After each row: one pull over many chain rows can be a few slices of work.
			const due = spend(work + WC);
			work = 0;
			if (due) yield;
		}
		if (!any) break;
		for (let r = 0; r < R; r++)
			if (lo[r] <= hi[r]) cur.fill(0, r * RS + lo[r] * WC, r * RS + (hi[r] + 1) * WC);
		[cur, nx] = [nx, cur];
		[lo, nlo] = [nlo, lo];
		[hi, nhi] = [nhi, hi];
		nlo.fill(h5);
		nhi.fill(-1);
	}
	const grid = (p: Float64Array): Grid => trimGrid({ start: 0, n: L + 1, C, p });
	return { A: A.map(grid), G: Gain.map(grid), E: E.map(grid) };
}

// -- Grids ------------------------------------------------------------------------------------------

/** The grid without its all-zero first and last rows. */
export function trimGrid(g: Grid): Grid {
	const { C, p } = g;
	const empty = (i: number) => {
		for (let c = 0; c < C; c++) if (p[i * C + c] !== 0) return false;
		return true;
	};
	let a = 0;
	let z = g.n - 1;
	while (a <= z && empty(a)) a++;
	while (z >= a && empty(z)) z--;
	if (a > z) return { start: g.start, n: 0, C, p: new Float64Array(0) };
	return { start: g.start + a, n: z - a + 1, C, p: p.slice(a * C, (z + 1) * C) };
}

/** a ∗ b over pulls, adding the copies and capping them at C − 1; yields between slices of work. */
export function* convolve2(a: Grid, b: Grid, C: number): Generator<undefined, Grid> {
	if (!a.n || !b.n) return { start: a.start + b.start, n: 0, C, p: new Float64Array(0) };
	const out = new Float64Array((a.n + b.n - 1) * C);
	for (let i = 0; i < a.n; i++) {
		let work = a.C;
		for (let ca = 0; ca < a.C; ca++) {
			const wa = a.p[i * a.C + ca];
			if (wa === 0) continue;
			for (let cb = 0; cb < b.C; cb++) {
				const c = Math.min(C - 1, ca + cb);
				for (let k = 0; k < b.n; k++) out[(i + k) * C + c] += wa * b.p[k * b.C + cb];
			}
			work += b.n * b.C;
		}
		if (spend(work)) yield;
	}
	return { start: a.start + b.start, n: a.n + b.n - 1, C, p: out };
}

/** A plan's copy counts, at [N·C + c] for N = 0 … lastPull and c = 0 … C − 1 (C = cap + 1). */
export interface PlanCopies {
	/** P(Z_N = c), the last c meaning cap or more. */
	dist: Float64Array;
	/** P(pull N gives a copy, with c copies before it); 0 at c = cap. */
	gain: Float64Array;
}

/**
 * The plan's copy counts, from each banner's A, G and E (`byBanner`) and the banners' objectives in
 * plan order (`order[i]` = [banner, its index on the banner]).
 */
export function* planCopies(
	order: [PityBanner, number][],
	byBanner: Map<PityBanner, BannerCopies>,
	C: number,
	lastPull: number
): Generator<undefined, PlanCopies> {
	const P = new Float64Array((lastPull + 1) * C);
	const gain = new Float64Array((lastPull + 1) * C);
	P[0] = 1;
	// Below `top` columns: a gain whose copies before it sum past cap − 1 is no copy milestone's.
	const add = (to: Float64Array, g: Grid, top: number) => {
		for (let i = 0; i < g.n; i++) {
			const N = g.start + i;
			if (N < 1 || N > lastPull) continue;
			for (let c = 0; c < top; c++) to[N * C + c] += g.p[i * g.C + c];
		}
	};
	const done = new Map<PityBanner, number>();
	for (const [b, j] of order) {
		let other = DELTA;
		for (const [o, d] of done)
			if (o !== b && d > 0) other = yield* convolve2(other, byBanner.get(o)!.E[d - 1], C);
		const own = byBanner.get(b)!;
		add(P, yield* convolve2(other, own.A[j], C), C);
		add(gain, yield* convolve2(other, own.G[j], C), C - 1);
		done.set(b, (done.get(b) ?? 0) + 1);
	}
	let end = DELTA;
	for (const [b, d] of done) end = yield* convolve2(end, byBanner.get(b)!.E[d - 1], C);
	// Past the end: P(T < N, Z_T = c), summed up the pulls.
	const run = new Float64Array(C);
	for (let N = 1; N <= lastPull; N++) {
		const i = N - 1 - end.start;
		if (i >= 0 && i < end.n) for (let c = 0; c < end.C; c++) run[c] += end.p[i * end.C + c];
		for (let c = 0; c < C; c++) P[N * C + c] += run[c];
	}
	return { dist: P, gain };
}
