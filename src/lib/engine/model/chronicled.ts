// Chronicled Wish outcome chain for one card: one or more targets of one path on one wish
// (PLAN.md §1.7, §2.2). The Lightrace Wish has the same rules and shares the pity.
//
// Each 5★ is the Designated Item with probability ½, and otherwise one of the wish's other k − 1
// items of the path's type (a character path gives only characters, a weapon path only weapons),
// each with 1/(2(k − 1)) (the even split, decided 2026-10-24); any of those gives a Fate Point. At
// the cap of 1 the next 5★ is the Designated Item. Getting it resets the Fate Point, and so does
// designating an item, the same one again included. With one target which other item comes doesn't
// matter. With several, another target can come for free, and the card follows a fixed policy,
// min-E (as the Weapon Event's two weapons do, PLAN.md §2.4): before the first 5★ and after each,
// the move with the fewest expected 5★s to finish the card.
//
// A finished target is no different from an item the card doesn't want, and without a Fate Point the
// designation can change for free, so min-E's value depends only on k and the multiset of copies
// the targets still need (`ChronicledPolicy`). With a Fate Point toward X it keeps it (X next, for
// sure) or gives it up, designating anew. Research (research/chronicled_multi_target.py) found that
// min-E designates a target needing the most copies, never gives up a Fate Point only to designate
// the same item again while some 5★ would help no target, and has no exact ties between different
// moves; so every copy takes at most two 5★s, as with one target.
import { STARGLITTER } from './params';
import { copyTier } from './starglitter';

/** Copies on each path: from not owned to C6 for a character, from none to R5 for a weapon. */
export const MAX_CHRONICLED_COPIES = { character: 7, weapon: 5 } as const;

/**
 * Most states one card's chain may have: the product of (copies + 1) over its targets. Five weapons
 * from none to R5 is 6⁵. The slowest card it allows, four characters from not owned to C6 (8⁴), takes
 * about 2 s in Starglitter mode, pricing up to 56 5★s; pull mode stays under 0.1 s.
 */
export const MAX_CHRONICLED_STATES = 7776;

/** States of a card's chain, the product of (copies + 1) over its targets. */
export const chronicledStates = (needs: readonly number[]) =>
	needs.reduce((a, c) => a * (c + 1), 1);

/** One card's chain: its targets' copies, the wish's items and the Fate Point it starts with. */
export interface ChronicledSpec {
	/** Copies each target needs, in the card's order (each ≥ 1). */
	needs: readonly number[];
	/**
	 * Items of the path's type on the wish, the targets among them (≥ 2). With one target it changes
	 * nothing, so it should then be 2, for the caches.
	 */
	items: number;
	/** A Fate Point toward target `toward` at the start (`toward` is 0 without one). */
	fp: 0 | 1;
	toward: number;
}

const TOL = 1e-12;

/** Needs, sorted from the most copies down, without the finished targets. */
const sortedNeeds = (needs: readonly number[]) => needs.filter((x) => x > 0).sort((a, b) => b - a);

/** Sorted needs r after one more copy of a target needing r[i]. */
function after(r: readonly number[], i: number): number[] {
	const out = r.slice();
	// The last target with that need keeps the order.
	out[r.lastIndexOf(r[i])]--;
	if (out.at(-1) === 0) out.pop();
	return out;
}

/** Distinct values of sorted needs, from the most copies down. */
const distinct = (r: readonly number[]) => r.filter((x, i) => i === 0 || r[i - 1] !== x);

/**
 * Min-E over a wish of `items` items: the expected 5★s to finish from each multiset of needs, and
 * the moves that reach them. In exact terms (q = 1/(2(k − 1)), M targets still needed):
 *
 *     with a Fate Point toward X:  V1(r, X) = min(1 + V0(r − X), V0(r))      keep it, or give it up
 *     without one:                 V0(r) = min over needed X of the fixed point of
 *         v = 1 + V0(r − X)/2 + Σ_{needed Y ≠ X} q·V1(r − Y, X) + q·(k − M)·min(1 + V0(r − X), v)
 *
 * The last term is a 5★ that helps no target, after which the Fate Point is kept or given up. The
 * fixed point is v = c + d·a when that is at least a (keep), else c / (1 − d), which would give the
 * Fate Point up to designate X again and never ends; min-E never takes it (tested).
 */
export class ChronicledPolicy {
	private readonly memo = new Map<string, number>();
	private readonly q: number;

	constructor(readonly items: number) {
		this.q = 1 / (2 * (items - 1));
	}

	/** Expected 5★s to finish from sorted needs r without a Fate Point. */
	value(r: readonly number[]): number {
		if (!r.length) return 0;
		const key = r.join(',');
		let v = this.memo.get(key);
		if (v === undefined) {
			v = Infinity;
			for (const x of distinct(r)) v = Math.min(v, this.designating(r, x));
			this.memo.set(key, v);
		}
		return v;
	}

	/** Expected 5★s from sorted needs r designating a target that needs x, without a Fate Point. */
	designating(r: readonly number[], x: number): number {
		const i = r.indexOf(x);
		const rest = this.value(after(r, i));
		const a = 1 + rest;
		let c = 1 + rest / 2;
		for (let j = 0; j < r.length; j++)
			if (j !== i) c += this.q * this.withFatePoint(after(r, j), x);
		const d = this.q * (this.items - r.length);
		const keep = c + d * a;
		return keep >= a ? keep : c / (1 - d);
	}

	/** Expected 5★s from sorted needs r with a Fate Point toward a target that needs x. */
	withFatePoint(r: readonly number[], x: number): number {
		return Math.min(1 + this.value(after(r, r.indexOf(x))), this.value(r));
	}

	/**
	 * The target to designate without a Fate Point, by index into `needs` (the card's order): min-E's
	 * choice, on a tie the one needing more copies, then the first listed.
	 */
	designate(needs: readonly number[]): number {
		const r = sortedNeeds(needs);
		let best = Infinity;
		let pick = 0;
		for (const x of distinct(r)) {
			const v = this.designating(r, x);
			if (v < best - TOL) {
				best = v;
				pick = x;
			}
		}
		return needs.indexOf(pick);
	}

	/** Whether min-E keeps a Fate Point toward target `toward`, which still needs copies. */
	keeps(needs: readonly number[], toward: number): boolean {
		const r = sortedNeeds(needs);
		return 1 + this.value(after(r, r.indexOf(needs[toward]))) <= this.value(r) + TOL;
	}
}

const policies = new Map<number, ChronicledPolicy>();

/** Min-E for a wish of `items` items of the path's type, memoized. */
export function chronicledPolicy(items: number): ChronicledPolicy {
	let p = policies.get(items);
	if (!p) policies.set(items, (p = new ChronicledPolicy(items)));
	return p;
}

/** The move before a 5★: the item designated, and whether the Fate Point toward it is kept. */
export interface ChronicledMove {
	designated: number;
	fp: 0 | 1;
}

/**
 * Min-E's move before the next 5★, from the copies each target still needs and a Fate Point toward
 * `toward` (fp 1) or none. One target keeps its Fate Point.
 */
export function chronicledMove(
	items: number,
	needs: readonly number[],
	fp: 0 | 1,
	toward: number
): ChronicledMove {
	if (needs.length === 1) return { designated: 0, fp };
	const policy = chronicledPolicy(items);
	if (fp === 1 && policy.keeps(needs, toward)) return { designated: toward, fp: 1 };
	return { designated: policy.designate(needs), fp: 0 };
}

/**
 * Distribution of the next 5★ after move m: a target's index, or −1 for an item the card doesn't
 * want. The other items share the half the Designated Item doesn't take evenly.
 */
export function chronicledOutcomes(
	items: number,
	targets: number,
	m: ChronicledMove
): { item: number; p: number }[] {
	if (m.fp === 1) return [{ item: m.designated, p: 1 }];
	const q = 1 / (2 * (items - 1));
	const out = [{ item: m.designated, p: 0.5 }];
	for (let j = 0; j < targets; j++) if (j !== m.designated) out.push({ item: j, p: q });
	// With one target every other item is unwanted, whatever their number.
	const others = targets === 1 ? 0.5 : q * (items - targets);
	if (others > 0) out.push({ item: -1, p: others });
	return out;
}

/** Curves after the copies and completion: the order two targets finish in, or how many are. */
export function progressCurves(targets: number): number {
	return targets === 2 ? 4 : targets > 2 ? targets - 1 : 0;
}

/**
 * Milestones in order: each target's copies, in the card's order, then "complete" with two or more
 * targets.
 */
export const chronicledMilestones = (needs: readonly number[]) =>
	needs.reduce((a, c) => a + c, 0) + (needs.length > 1 ? 1 : 0);

/**
 * The curves a 5★ from needs `s` to needs `t` reaches (copy `copy` of target `j`, 0-based, when one
 * came): its copy milestone, the completion, and the progress curves. With two targets those are the
 * order they finish in, as for two weapons (`ORDER_CURVES`): A first, B then too, B first, A then
 * too. With more, curve c is "c + 1 of them finished".
 */
export function curvesReached(
	needs: readonly number[],
	offsets: readonly number[],
	s: readonly number[],
	t: readonly number[],
	j: number
): number[] {
	if (j < 0 || s[j] === 0) return [];
	const out = [offsets[j] + needs[j] - s[j]];
	const N = needs.length;
	if (N === 1) return out;
	const count = offsets[N];
	const done = t.every((x) => x === 0);
	if (done) out.push(count);
	if (t[j] > 0) return out;
	// Target j is finished.
	if (N === 2) {
		// First: 0 for A, 2 for B. Second: 1 for B, 3 for A.
		out.push(count + 1 + (s[1 - j] > 0 ? 2 * j : 3 - 2 * j));
	} else {
		const finished = t.filter((x) => x === 0).length;
		if (finished < N) out.push(count + finished);
	}
	return out;
}

export interface ChronicledChainResult {
	/** Largest number of 5★s any path needs. */
	nMax: number;
	/**
	 * curve[c][n − 1] = P(curve c reached at the n-th 5★): the milestones (`chronicledMilestones`),
	 * then the progress curves (`progressCurves`).
	 */
	curve: Float64Array[];
	/** Fewest and most 5★s with which each curve can be reached. */
	curveN: { min: number; max: number }[];
	/** Completion (the single end state, without a Fate Point) by 5★ count. */
	end: Float64Array;
	endN: { min: number; max: number };
}

/** Prefix sums of needs: where each target's copies start among the milestones, then their count. */
export const offsetsOf = (needs: readonly number[]) => {
	const out = [0];
	for (const c of needs) out.push(out.at(-1)! + c);
	return out;
};

/** The state index's parts: copies still needed in mixed radix, then the Fate Point and its target. */
function codec(needs: readonly number[]) {
	const N = needs.length;
	const count = chronicledStates(needs);
	const encode = (r: readonly number[], fp: 0 | 1, toward: number) => {
		let x = 0;
		for (let j = 0; j < N; j++) x = x * (needs[j] + 1) + r[j];
		return (x * 2 + fp) * N + (fp ? toward : 0);
	};
	const decode = (i: number) => {
		const toward = i % N;
		const fp = (Math.floor(i / N) % 2) as 0 | 1;
		let x = Math.floor(i / (2 * N));
		const r = new Array<number>(N);
		for (let j = N - 1; j >= 0; j--) {
			r[j] = x % (needs[j] + 1);
			x = Math.floor(x / (needs[j] + 1));
		}
		return { r, fp, toward };
	};
	return { size: count * 2 * N, encode, decode };
}

const range = (h: Uint8Array) => {
	let min = 0;
	let max = 0;
	for (let n = 1; n <= h.length; n++) {
		if (h[n - 1]) {
			if (!min) min = n;
			max = n;
		}
	}
	return { min, max };
};

/**
 * Steps the chain once per 5★ until every target has its copies, with min-E deciding before every
 * 5★. Every copy takes at most two 5★s, so 2 · (copies) bound it. Reachability is tracked beside the
 * probabilities.
 */
export function runChronicledChain(spec: ChronicledSpec): ChronicledChainResult {
	const { needs, items } = spec;
	const N = needs.length;
	const offsets = offsetsOf(needs);
	const curves = chronicledMilestones(needs) + progressCurves(N);
	const bound = 2 * offsets[N];
	const curve = Array.from({ length: curves }, () => new Float64Array(bound));
	const hit = Array.from({ length: curves }, () => new Uint8Array(bound));
	const end = new Float64Array(bound);
	const endHit = new Uint8Array(bound);
	const { size, encode, decode } = codec(needs);
	const moves = new Map<number, ChronicledMove>();
	let mass = new Float64Array(size);
	let reach = new Uint8Array(size);
	const s0 = encode(needs, spec.fp, spec.toward);
	mass[s0] = 1;
	reach[s0] = 1;
	let nMax: number;
	for (let n = 1; ; n++) {
		if (n > bound) throw new Error('Chronicled chain exceeded its 5★ bound');
		const nextMass = new Float64Array(size);
		const nextReach = new Uint8Array(size);
		let live = false;
		for (let i = 0; i < size; i++) {
			if (!reach[i]) continue;
			const { r, fp, toward } = decode(i);
			let m = moves.get(i);
			if (!m) moves.set(i, (m = chronicledMove(items, r, fp, toward)));
			for (const o of chronicledOutcomes(items, N, m)) {
				const w = mass[i] * o.p;
				const t = r.slice();
				if (o.item >= 0 && t[o.item] > 0) t[o.item]--;
				for (const c of curvesReached(needs, offsets, r, t, o.item)) {
					curve[c][n - 1] += w;
					hit[c][n - 1] = 1;
				}
				if (t.every((x) => x === 0)) {
					end[n - 1] += w;
					endHit[n - 1] = 1;
					continue;
				}
				const j = o.item === m.designated ? encode(t, 0, 0) : encode(t, 1, m.designated);
				nextMass[j] += w;
				nextReach[j] = 1;
				live = true;
			}
		}
		nMax = n;
		mass = nextMass;
		reach = nextReach;
		if (!live) break;
	}
	return { nMax, curve, curveN: hit.map(range), end, endN: range(endHit) };
}

/** The 5★ refunds before one of a card's 5★s (Starglitter mode, character path). */
export interface RefundRecord {
	/** Known refunds: the targets' copies so far, each paid by the level it brought. */
	S: number;
	/** Misses so far: 5★s that were none of the targets, priced by the wish's pool. */
	misses: number;
	/** The 5★ before it in the objective: −1 for a miss, else its refund; NaN at the first. */
	prev: number;
	w: number;
}

export interface ChronicledRefunds {
	/** records[c][n − 1]: curve c reached at the n-th 5★ (as `curve`), by the refunds before it. */
	records: RefundRecord[][][];
	/** ends[n − 1]: the card finished at its n-th 5★, with `e` that 5★'s own refund. */
	ends: (RefundRecord & { e: number })[][];
	/** Most misses before any record: at most one a copy, as a copy takes at most two 5★s. */
	maxMisses: number;
	/** States stepped from, summed over the 5★s (for tests). */
	states: number;
}

/** A character copy bringing it to constellation `level`: new, C1–C6, or beyond C6 (7 and up). */
export const copyRefund = (level: number) => STARGLITTER.char5[copyTier(Math.min(level, 7))];

/**
 * The chain on a character path with what Starglitter mode needs: before each curve's 5★, the
 * targets' known refunds so far, the misses so far and the 5★ before. A target that is finished
 * can still come as another item; its copies then pay by their level, 25 beyond C6. Its state is
 * each target's level (`current` + copies so far), kept up to 7, beyond C6, with the copies beyond
 * that counted together, and what the 5★ before paid. States alike but for which finished target
 * is at which level are merged (`keyOf`).
 */
export function chronicledRefunds(
	spec: ChronicledSpec,
	current: readonly number[]
): ChronicledRefunds {
	const { needs, items } = spec;
	const N = needs.length;
	const offsets = offsetsOf(needs);
	const curves = chronicledMilestones(needs) + progressCurves(N);
	const bound = 2 * offsets[N];
	const target = needs.map((c, j) => current[j] + c);
	// Known refunds of target j's copies up to each level, from `current` (levels −1 … 7).
	const paid = current.map((cur) => {
		const out = new Map<number, number>([[cur, 0]]);
		for (let lv = cur + 1; lv <= 7; lv++) out.set(lv, out.get(lv - 1)! + copyRefund(lv));
		return out;
	});
	interface St {
		level: number[];
		/** Copies beyond C6 after the first, each paying 25. */
		beyond: number;
		fp: 0 | 1;
		toward: number;
		prev: number;
		w: number;
	}
	/**
	 * A state up to what its continuations depend on, with its known refunds S and copies so far: the
	 * levels of the targets still needed, in their places, and the finished ones' only as a multiset
	 * (they are alike to min-E and reach no curves), C6 and beyond alike as their next copy pays 25.
	 */
	const keyOf = (s: Omit<St, 'w'>, S: number, drops: number) => {
		const needed: string[] = [];
		const finished: number[] = [];
		s.level.forEach((lv, j) =>
			lv < target[j] ? needed.push(`${j}:${lv}`) : finished.push(Math.min(lv, 6))
		);
		return `${needed}/${finished.sort((a, b) => a - b)}|${s.fp}${s.toward}|${s.prev}|${S}|${drops}`;
	};
	let states = new Map<string, St>([
		['', { level: current.slice(), beyond: 0, fp: spec.fp, toward: spec.toward, prev: NaN, w: 1 }]
	]);
	const records = Array.from({ length: curves }, () =>
		Array.from({ length: bound }, () => new Map<string, RefundRecord>())
	);
	const ends = Array.from({ length: bound }, () => new Map<string, RefundRecord & { e: number }>());
	let maxMisses = 0;
	let stepped = 0;
	const put = <R extends RefundRecord>(at: Map<string, R>, rec: R, key: string) => {
		maxMisses = Math.max(maxMisses, rec.misses);
		const cur = at.get(key);
		if (cur) cur.w += rec.w;
		else at.set(key, { ...rec });
	};
	for (let n = 1; states.size; n++) {
		if (n > bound) throw new Error('Chronicled chain exceeded its 5★ bound');
		stepped += states.size;
		const next = new Map<string, St>();
		for (const s of states.values()) {
			const r = s.level.map((lv, j) => Math.max(0, target[j] - lv));
			const m = chronicledMove(items, r, s.fp, s.toward);
			let S = STARGLITTER.char5[2] * s.beyond;
			let drops = s.beyond;
			s.level.forEach((lv, j) => {
				S += paid[j].get(lv)!;
				drops += lv - current[j];
			});
			const misses = n - 1 - drops;
			const before = { S, misses, prev: s.prev };
			const key = `${S}|${misses}|${s.prev}`;
			for (const o of chronicledOutcomes(items, N, m)) {
				const w = s.w * o.p;
				const level = s.level.slice();
				let beyond = s.beyond;
				let h = -1;
				if (o.item >= 0) {
					const lv = level[o.item] + 1;
					h = copyRefund(lv);
					if (lv > 7) beyond++;
					else level[o.item] = lv;
				}
				const t = level.map((lv, j) => Math.max(0, target[j] - lv));
				for (const c of curvesReached(needs, offsets, r, t, o.item))
					put(records[c][n - 1], { ...before, w }, key);
				if (t.every((x) => x === 0)) {
					put(ends[n - 1], { ...before, w, e: h }, `${key}|${h}`);
					continue;
				}
				const st =
					o.item === m.designated
						? { level, beyond, fp: 0 as const, toward: 0, prev: h }
						: { level, beyond, fp: 1 as const, toward: m.designated, prev: h };
				const k = o.item >= 0 ? keyOf(st, S + h, drops + 1) : keyOf(st, S, drops);
				const cur = next.get(k);
				if (cur) cur.w += w;
				else next.set(k, { ...st, w });
			}
		}
		states = next;
	}
	return {
		records: records.map((byN) => byN.map((x) => [...x.values()])),
		ends: ends.map((x) => [...x.values()]),
		maxMisses,
		states: stepped
	};
}

/** Every vector of copies still needed from `needs` down, in no particular order. */
function reachable(needs: readonly number[]): number[][] {
	let out: number[][] = [[]];
	for (const c of needs)
		out = out.flatMap((r) => Array.from({ length: c + 1 }, (_, x) => [...r, x]));
	return out;
}

/**
 * Min-E for a card with several targets, in words, each rule checked against the solved policy over
 * the card's reachable states. Without a Fate Point it designates the item needing the most copies;
 * with one it keeps it unless the other items need enough more. With two items left that is a
 * threshold on the other's copies for each of the copies the Fate Point's item needs; with more it
 * depends on all of them, so the rules point to the card's move for its current copies.
 */
export function explainChronicled(needs: readonly number[], items: number): string[] {
	const policy = chronicledPolicy(items);
	const states = reachable(needs);
	const out: string[] = [];
	const most = states.every((r) => {
		if (r.filter((x) => x > 0).length < 2) return true;
		return policy.designate(r) === r.indexOf(Math.max(...r));
	});
	out.push(
		most
			? 'Without a Fate Point, designate the item you need the most copies of (when tied, the one listed first).'
			: 'Without a Fate Point, designate the item the solved policy picks for your copies left.'
	);
	// Fate Points given up, with two items left (x for the Fate Point's item, y for the other) and with
	// more.
	const two = new Map<number, Map<number, boolean>>();
	let more = false;
	for (const r of states) {
		const left = r.filter((x) => x > 0).length;
		if (left < 2) continue;
		r.forEach((x, j) => {
			if (x === 0) return;
			const gives = !policy.keeps(r, j);
			if (left > 2) {
				more ||= gives;
				return;
			}
			const y = r.find((v, i) => i !== j && v > 0)!;
			let byY = two.get(x);
			if (!byY) two.set(x, (byY = new Map()));
			byY.set(y, gives);
		});
	}
	const copies = (n: number) => `${n} more ${n === 1 ? 'copy' : 'copies'}`;
	// For each of the Fate Point's item's copies x: always give up, give up once the other needs at
	// least t, or no threshold. Runs of x alike, with t − x the same, make one rule.
	const kinds: { x: number; always: boolean; t: number | null }[] = [];
	for (const x of [...two.keys()].sort((a, b) => a - b)) {
		const byY = two.get(x)!;
		const ys = [...byY.keys()].sort((a, b) => a - b);
		const giveUp = ys.filter((y) => byY.get(y));
		if (!giveUp.length) continue;
		const t = giveUp[0];
		const upward = ys.every((y) => y >= t === byY.get(y));
		kinds.push({ x, always: upward && t === ys[0], t: upward ? t : null });
	}
	const rules: string[] = [];
	for (let i = 0; i < kinds.length;) {
		const k = kinds[i];
		let j = i + 1;
		const alike = (a: (typeof kinds)[number], b: (typeof kinds)[number]) =>
			a.x === b.x - 1 &&
			a.always === b.always &&
			(a.t === null) === (b.t === null) &&
			(a.always || a.t === null || a.t - a.x === b.t! - b.x);
		while (j < kinds.length && alike(kinds[j - 1], kinds[j])) j++;
		const last = kinds[j - 1];
		const head =
			last.x === k.x
				? `With two items left and a Fate Point toward one that needs ${copies(k.x)}`
				: `With two items left and a Fate Point toward one that needs ${k.x} to ${copies(last.x)}`;
		const lead = k.t !== null ? k.t - k.x : 0;
		rules.push(
			k.t === null
				? `${head}, the choice depends on the exact copies left; follow the card's move.`
				: k.always
					? `${head}: give it up.`
					: last.x === k.x
						? `${head}: give it up if the other needs at least ${copies(k.t)}.`
						: lead === 0
							? `${head}: give it up if the other needs at least as many.`
							: `${head}: give it up if the other needs at least ${lead} more than that.`
		);
		i = j;
	}
	if (more)
		rules.push(
			'With three or more items left, giving up a Fate Point depends on all their copies: the card shows the move for the copies it has.'
		);
	if (!rules.length) {
		out.push('With a Fate Point toward an item you still need, keep it.');
		return out;
	}
	out.push(
		...rules,
		'Otherwise keep a Fate Point toward an item you still need.',
		most
			? 'When you give up a Fate Point, designate the item you need the most copies of (when tied, the one listed first).'
			: 'When you give up a Fate Point, designate the item the solved policy picks for your copies left.'
	);
	return out;
}
