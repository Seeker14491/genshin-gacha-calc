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
 * - `jumps[r]`: the rows a 5★ moves a path to, all after r, entered at 5★ pity 0, with their
 *   probabilities; the rest leaves the banner's objectives.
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
 *
 * Most pulls bring neither a 5★ nor a 4★: the path only moves up one in both pities. So the state is
 * updated in place, a row's 5★ pities from the top down: each moves to the slots above it, which have
 * been read already. What a 4★ does depends only on the guarantee and the copies, so the chance of
 * one is summed over the 4★ pities and then applied once.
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
	const { hard: h4, softAt, featured } = FOUR_STAR[b];
	const G = track && featured > 0 ? 2 : 1;
	const P4 = track ? h4 + 1 : 1;
	const C = track ? cap + 1 : 1;
	/** Slots per guarantee, and per 5★ pity. */
	const PC = P4 * C;
	const W = PC * G;
	const RS = h5 * W;
	const R = rows.jumps.length;
	const r5 = Float64Array.from({ length: h5 }, (_, p) => rate(b, p + 1));
	const r4 = Float64Array.from({ length: P4 }, (_, k) => rate4(b, k + 1));
	/** The 4★ pities 0 … flat − 1 share the base rate. */
	const flat = softAt - 1;
	const q0 = r4[0];

	// By row, 5★ pity, 4★ guarantee, copies and 4★ pity.
	const st = new Float64Array(R * RS);
	// The p₅ range holding mass, per row.
	const lo = new Int32Array(R).fill(h5);
	const hi = new Int32Array(R).fill(-1);
	if (track)
		for (let p4 = 0; p4 < P4; p4++)
			for (let g = 0; g < G; g++) st[p50 * W + g * PC + p4] = sigma0[p4 * G + g];
	else st[p50 * W] = 1;
	lo[0] = hi[0] = p50;

	const A = Array.from({ length: rows.J }, () => new Float64Array((L + 1) * C));
	const Gain = Array.from({ length: rows.J }, () => new Float64Array((L + 1) * C));
	const E = Array.from({ length: rows.J }, () => new Float64Array((L + 1) * C));
	// Per row and pull: the copies after the pull, the copies before a pull that gives one, and the
	// 5★s' mass by 4★ guarantee, copies and 4★ pity after them.
	const into = new Float64Array(C);
	const gets = new Float64Array(C);
	const out5 = new Float64Array(W);
	const five = new Float64Array(C);
	for (let l = 1; l <= L; l++) {
		let any = false;
		const at = l * C;
		// From the last row down: a 5★ moves to a later one, which has then taken this pull.
		for (let r = R - 1; r >= 0; r--) {
			const pLo = lo[r];
			const pHi = hi[r];
			if (pLo > pHi) continue;
			any = true;
			const fw = rows.wf[r];
			const ow = rows.wo[r];
			for (let p5 = pHi; p5 >= pLo; p5--) {
				const q5 = r5[p5];
				const stay = 1 - q5;
				const src = r * RS + p5 * W;
				const dst = src + W;
				// Pity h5 − 1 always gives a 5★: nothing stays in the row.
				const goes = q5 < 1;
				if (!track) {
					const w = st[src];
					out5[0] += w * q5;
					if (goes) into[0] += st[dst] = w * stay;
					continue;
				}
				// The featured and off-banner 4★s that found c − 1 copies.
				let belowF = 0;
				let belowO = 0;
				for (let c = 0; c < C; c++) {
					let kept = 0;
					let hitF = 0;
					let hitO = 0;
					for (let g = 0; g < G; g++) {
						const k = (g * C + c) * P4;
						const from = src + k;
						const to = dst + k + 1;
						const push = k + 1;
						let low = 0;
						let hit = 0;
						if (goes) {
							const none = stay * (1 - q0);
							for (let p4 = 0; p4 < flat; p4++) {
								const w = st[from + p4];
								low += w;
								out5[push + p4] += w * q5;
								st[to + p4] = w * none;
							}
							kept += low * none;
							hit = low * q0;
							for (let p4 = flat; p4 < h4; p4++) {
								const w = st[from + p4];
								const x = w * stay * (1 - r4[p4]);
								hit += w * r4[p4];
								kept += x;
								out5[push + p4] += w * q5;
								st[to + p4] = x;
							}
						} else for (let p4 = 0; p4 < h4; p4++) out5[push + p4] += st[from + p4] * q5;
						// The top 4★ pity, held after a 5★ took the pull a 4★ was due on.
						const w = st[from + h4];
						out5[k + h4] += w * q5;
						hit = (hit + w) * stay;
						if (g) hitF += hit;
						else {
							hitF = hit * featured;
							hitO = hit * (1 - featured);
						}
					}
					if (!goes) continue;
					// A featured 4★ clears the guarantee, an off-banner one sets it; either may be the item.
					const missF = hitF * (1 - fw);
					const missO = hitO * (1 - ow);
					const gotF = hitF * fw;
					const gotO = hitO * ow;
					const got = gotF + gotO;
					let toF = missF + belowF;
					let toO = missO + belowO;
					into[c] += kept + missF + missO;
					if (c < cap) {
						gets[c] += got;
						into[c + 1] += got;
						belowF = gotF;
						belowO = gotO;
					} else {
						into[c] += got;
						toF += gotF;
						toO += gotO;
					}
					const k = dst + c * P4;
					if (G > 1) {
						st[k] = toF;
						st[k + PC] = toO;
					} else st[k] = toF + toO;
				}
			}
			// Nothing moves into the lowest pity but 5★s from earlier rows, still to come.
			st.fill(0, r * RS + pLo * W, r * RS + (pLo + 1) * W);
			lo[r] = pLo + 1;
			hi[r] = Math.min(pHi + 1, h5 - 1);
			// The row's 5★s move on at once, and its pull is recorded once.
			for (let k = 0, g = 0; g < G; g++)
				for (let c = 0; c < C; c++) for (let p4 = 0; p4 < P4; p4++, k++) five[c] += out5[k];
			for (let c = 0; c < C; c++) into[c] += five[c];
			for (const { to, p } of rows.jumps[r]) {
				const t = to * RS;
				for (let k = 0; k < W; k++) st[t + k] += out5[k] * p;
				// The slots between the arrivals and the row's lowest pity hold 0.
				if (lo[to] > hi[to]) hi[to] = 0;
				lo[to] = 0;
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
			// After each row: one pull over many chain rows can be a few slices of work.
			if (spend((pHi - pLo + 2) * W)) yield;
		}
		if (!any) break;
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

/**
 * a ∗ b over pulls, adding the copies and capping them at C − 1; yields between slices of work.
 *
 * Every pair of counts that reaches the cap lands in its one column, so there a's count takes b's
 * from the rest up in one pass, already summed. It runs down columns of pulls, neighbours in memory,
 * four of a's pulls at a time.
 */
export function* convolve2(a: Grid, b: Grid, C: number): Generator<undefined, Grid> {
	if (!a.n || !b.n) return { start: a.start + b.start, n: 0, C, p: new Float64Array(0) };
	const n = a.n + b.n - 1;
	// b's columns, and their sums from each count up, with room for the four pulls' offsets.
	const pad = b.n + 6;
	const exactly = Array.from({ length: b.C }, () => new Float64Array(pad));
	const atLeast = Array.from({ length: b.C }, () => new Float64Array(pad));
	for (let k = 0; k < b.n; k++) {
		let up = 0;
		for (let c = b.C - 1; c >= 0; c--) {
			exactly[c][k + 3] = b.p[k * b.C + c];
			atLeast[c][k + 3] = up += b.p[k * b.C + c];
		}
	}
	const out = Array.from({ length: C }, () => new Float64Array(n + 3));
	for (let i = 0; i < a.n; i += 4) {
		for (let ca = 0; ca < a.C; ca++) {
			const at = (d: number) => (i + d < a.n ? a.p[(i + d) * a.C + ca] : 0);
			const w0 = at(0);
			const w1 = at(1);
			const w2 = at(2);
			const w3 = at(3);
			let passes = 0;
			if (w0 !== 0 || w1 !== 0 || w2 !== 0 || w3 !== 0) {
				/** b's counts below this stay under the cap. */
				const rest = Math.max(0, C - 1 - ca);
				for (let cb = 0; cb < b.C; cb++) {
					const capped = cb >= rest;
					const x = capped ? atLeast[cb] : exactly[cb];
					const y = out[capped ? C - 1 : ca + cb];
					for (let k = 3; k < pad; k++)
						y[i + k - 3] += w0 * x[k] + w1 * x[k - 1] + w2 * x[k - 2] + w3 * x[k - 3];
					passes++;
					if (capped) break;
				}
			}
			if (spend(4 * passes * b.n + 1)) yield;
		}
	}
	const p = new Float64Array(n * C);
	out.forEach((y, c) => {
		for (let k = 0; k < n; k++) p[k * C + c] = y[k];
	});
	return { start: a.start + b.start, n, C, p };
}

/**
 * A banner's counts up to a lower cap, from those up to a higher one: the counts from `cap` up join,
 * and no pull gives a copy past it.
 */
export function capCopies(from: BannerCopies, cap: number): BannerCopies {
	const lower = (g: Grid, gain: boolean): Grid => {
		const C = cap + 1;
		if (g.C <= C) return g;
		const p = new Float64Array(g.n * C);
		for (let i = 0; i < g.n; i++) {
			for (let c = 0; c < cap; c++) p[i * C + c] = g.p[i * g.C + c];
			if (!gain) for (let c = cap; c < g.C; c++) p[i * C + cap] += g.p[i * g.C + c];
		}
		return trimGrid({ start: g.start, n: g.n, C, p });
	};
	return {
		A: from.A.map((g) => lower(g, false)),
		G: from.G.map((g) => lower(g, true)),
		E: from.E.map((g) => lower(g, false))
	};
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
