// Test oracle: a pull-by-pull Markov chain over the full state (objective, progress, the Event
// banners' pity and guarantee, Radiance counter, Fate Points and chart, the Chronicled Wish's pity
// and Fate Point) with no timing/outcome decomposition
// (PLAN.md §6.2). It re-implements the rates and the outcome tables from the raw constants. It
// shares only `params.ts`, the starting counter odds and the min-E policy tables (the Weapon Event's
// and the Chronicled Wish's moves) with the engine; the policy tables are checked separately
// against a brute-force minimization.
//
// After a milestone (PLAN.md §2.12) it walks twice: until every path has reached the milestone,
// keeping each path's full state at the pull that reached it, then afresh from those states, so
// pulls count from the milestone. It also sums P(reached k, not j) directly, state by state.
//
// With tracked 4★s (PLAN.md §6.10) it also carries each banner's 4★ pity and 4★ guarantee and sums,
// pull by pull, the chance that the pull gives each item. An Unknown 4★ state starts from the
// engine's prior, which its own test checks against the joint chain's long run. For one item's copy
// counts it carries that item's copies too, capped.
//
// With 4★ targets (PLAN.md §6.11) it carries each target's copies as well, and whether the card's 5★s
// are done: a card ends once both are, on whichever pull that is. Nothing guarantees a target, so its
// walks stop at a horizon, or, up to a milestone, once next to nothing is left.
import {
	FEATURED_4,
	FEATURED_4W,
	FOUR_STAR,
	PITY,
	RADIANCE,
	WEAPON_BANNER_STANDARD_4W,
	type PityBanner
} from '../model/params';
import { chronicledMove } from '../model/chronicled';
import { minEDecision, type Slot } from '../model/weapon';
import { fourStarPrior } from '../plan/fourstar';
import type { NormalizedPlan } from '../plan/normalize';

/** A Chronicled card's copies to pull, per target. */
const needsOf = (o: Extract<NormalizedPlan['objectives'][number], { kind: 'chronicled' }>) =>
	o.targets.map((x) => x.copies);

function rate(banner: PityBanner, k: number): number {
	const c = PITY[banner];
	if (k >= c.hard) return 1;
	return Math.min(1, c.base + c.step * Math.max(0, k - c.softStart + 1));
}

function rate4(banner: PityBanner, k: number): number {
	const c = FOUR_STAR[banner];
	return k >= c.hard ? 1 : k >= c.softAt ? c.soft : c.base;
}

/**
 * Neumaier-compensated sums. Totals here add tens of thousands of state masses, many below the
 * total's rounding unit, which plain addition would drop one by one: a bias of about 1e-12.
 */
class Sums {
	private s: Float64Array;
	private e: Float64Array;
	constructor(n: number) {
		this.s = new Float64Array(n);
		this.e = new Float64Array(n);
	}
	add(i: number, x: number) {
		const t = this.s[i] + x;
		this.e[i] += Math.abs(this.s[i]) >= Math.abs(x) ? this.s[i] - t + x : x - t + this.s[i];
		this.s[i] = t;
	}
	get(i: number) {
		return this.s[i] + this.e[i];
	}
}

/** One pull's chance of item j as a featured 4★ (f) or an off-banner one (o), on objective i. */
function itemShares(plan: NormalizedPlan, j: number, i: number): { f: number; o: number } {
	const item = plan.fourStars[j];
	const role = item.roles[i];
	const o = plan.objectives[i];
	const char = item.type === 'character';
	if (role === 'none') return { f: 0, o: 0 };
	if (o.kind === 'chronicled')
		return { f: 0, o: char ? 0.5 / o.pool.characters4 : 0.5 / o.pool.weapons4 };
	if (role === 'featured')
		return { f: 1 / (o.kind === 'character' ? FEATURED_4 : FEATURED_4W), o: 0 };
	const share = FOUR_STAR[o.kind].offCharacter;
	const { offBanner4, weapon4, offBannerW4 } = plan.pools;
	if (char) return { f: 0, o: share / (o.kind === 'character' ? offBanner4 : weapon4) };
	const weapons = o.kind === 'character' ? offBannerW4 : offBannerW4 - WEAPON_BANNER_STANDARD_4W;
	return { f: 0, o: (1 - share) / weapons };
}

interface S {
	i: number;
	// Character banner.
	cp: number;
	cg: number;
	c: number;
	// Weapon banner.
	wp: number;
	wg: number;
	// Chronicled Wish.
	rp: number;
	// 4★ pity (capped at hard, which behaves the same past it) and 4★ guarantee, per banner.
	c4: number;
	c4g: number;
	w4: number;
	w4g: number;
	r4: number;
	// Progress in objective i: character copies; Chronicled copies left per target (with the Fate
	// Point toward target tw); or weapon copies left and min-E's decision for the next 5★ (Fate Point,
	// chart).
	k: number;
	r: readonly number[];
	tw: number;
	a: number;
	b: number;
	fp: 0 | 1;
	chart: Slot;
	/** Copies of the counted item, capped. */
	x: number;
	/** The card's 5★s are done (or not wanted), and it goes on for its 4★ targets. */
	past: 0 | 1;
	/** Copies toward each 4★ target, capped at what it needs. */
	y: readonly number[];
}

const keyOf = (s: S) =>
	`${s.i},${s.cp},${s.cg},${s.c},${s.wp},${s.wg},${s.rp},${s.k},${s.r.join('.')},${s.tw},${s.a},${s.b},${s.fp},${s.chart},${s.c4},${s.c4g},${s.w4},${s.w4g},${s.r4},${s.x},${s.past},${s.y.join('.')}`;

const FIELDS4 = {
	character: ['c4', 'c4g'],
	weapon: ['w4', 'w4g'],
	chronicled: ['r4', null]
} as const;

/** A banner's 4★ pity and guarantee in state s. */
const four = (s: S, b: PityBanner): [number, number] => {
	const [p, g] = FIELDS4[b];
	return [s[p], g ? s[g] : 0];
};

const withFour = (s: S, b: PityBanner, p4: number, g4: number): S => {
	const [p, g] = FIELDS4[b];
	const t = { ...s, [p]: p4 };
	if (g) t[g] = g4;
	return t;
};

/**
 * P and 1 − P of every milestone (plan order: per objective, its copies, then "complete" for one
 * with several targets; with 4★ targets its 5★ copies, each target's, then "complete" unless one
 * target is all it wants) for N = 0 … maxN, each summed from its own side.
 */
export function bruteForcePlan(
	plan: NormalizedPlan,
	maxN: number
): { p: Float64Array[]; q: Float64Array[]; parts: Parts[] } {
	return walk(plan, maxN, false);
}

/**
 * An objective with several targets before all are finished, for N = 0 … maxN: two weapons, or a
 * Chronicled card's targets.
 */
export interface Parts {
	objectiveIndex: number;
	/** P(none of its targets is finished). */
	neither: Float64Array;
	/**
	 * With two targets, P(only target t is finished) (A, then B); with more, P(exactly j + 1 are).
	 * With 5★s and 4★ targets, P(only the 5★s are), then P(only the 4★ targets are).
	 */
	steps: Float64Array[];
}

/**
 * The plan after milestone k (its index in plan order), pulls counted from the pull that reached
 * it: P and 1 − P of every milestone for N = 0 … maxN (only those after k mean anything).
 */
export function bruteForceAfter(
	plan: NormalizedPlan,
	k: number,
	maxN: number
): { p: Float64Array[]; q: Float64Array[]; parts: Parts[] } {
	const { captured } = walk(plan, Infinity, false, null, { stopAt: k });
	return walk(plan, maxN, false, null, { init: captured });
}

/**
 * P(milestone k reached within N, j not) for each pair [k, j], N = 0 … maxN, summed over the states
 * where it holds.
 */
export function bruteForceBetween(
	plan: NormalizedPlan,
	pairs: [number, number][],
	maxN: number
): Float64Array[] {
	return walk(plan, maxN, false, null, { pairs }).between;
}

/** E[copies within N pulls] of each tracked 4★, N = 0 … maxN. */
export function bruteForceFourStars(plan: NormalizedPlan, maxN: number): Float64Array[] {
	return walk(plan, maxN, true).copies;
}

/**
 * P(exactly c copies of tracked 4★ j within N pulls) at [N·(cap + 1) + c] (`dist`), for N = 0 … maxN
 * and c = 0 … cap, the last meaning cap or more; and P(pull N gives a copy, with c < cap before it)
 * (`gain`).
 */
export function bruteForceCopyCounts(
	plan: NormalizedPlan,
	j: number,
	cap: number,
	maxN: number
): { dist: Float64Array; gain: Float64Array } {
	const { dist, gain } = walk(plan, maxN, true, { j, cap });
	return { dist, gain };
}

type States = Map<string, { s: S; m: number }>;

interface WalkOptions {
	/** Keep each path's state at the pull that reaches this milestone, and walk it no further. */
	stopAt?: number;
	/** Start from these states, at pull 0 (a walk stopped at a milestone). */
	init?: States;
	/** Milestone pairs [k, j] to sum P(k reached, j not) for. */
	pairs?: [number, number][];
}

function walk(
	plan: NormalizedPlan,
	maxN: number,
	track: boolean,
	counted: { j: number; cap: number } | null = null,
	opts: WalkOptions = {}
): {
	p: Float64Array[];
	q: Float64Array[];
	parts: Parts[];
	copies: Float64Array[];
	dist: Float64Array;
	gain: Float64Array;
	captured: States;
	between: Float64Array[];
} {
	// A walk stopped at a milestone runs until every path has reached it, and records nothing.
	const rows = Number.isFinite(maxN) ? maxN + 1 : 1;
	const C = counted ? counted.cap + 1 : 1;
	const dist = new Float64Array(rows * C);
	const copyGain = new Float64Array(rows * C);
	/** Copies held by plans already finished. */
	const done = new Sums(C);
	const objs = plan.objectives;
	const { goals } = plan;
	track ||= goals.length > 0;
	const tracked = track ? plan.fourStars : [];
	const copies = tracked.map(() => new Float64Array(rows));
	const shares = tracked.map((_, j) => objs.map((_, i) => itemShares(plan, j, i)));
	const r2 = 2 * plan.counter2Win - 1;
	const rc = [RADIANCE.baseRate, RADIANCE.baseRate, r2, 1];

	/** The 4★ targets on objective i. */
	const goalsOn = objs.map((_, i) => goals.flatMap((g, v) => (g.on === i ? [v] : [])));
	/** 5★ copies wanted on an objective. */
	const fives = (o: NormalizedPlan['objectives'][number]) =>
		o.kind === 'weapon'
			? o.a + o.b
			: o.kind === 'chronicled'
				? needsOf(o).reduce((a, c) => a + c, 0)
				: o.copies;
	/** Parts of objective i that finish on their own: its 5★ targets, or its 5★s and its 4★ targets. */
	const partsOf = (i: number) => {
		const o = objs[i];
		if (goalsOn[i].length) return o.fiveStar === false ? goalsOn[i].length : 2;
		return o.kind === 'weapon' ? (o.b > 0 ? 2 : 1) : o.kind === 'chronicled' ? o.targets.length : 1;
	};
	const countOf = (i: number) =>
		fives(objs[i]) + goalsOn[i].reduce((n, v) => n + goals[v].copies, 0) + (partsOf(i) > 1 ? 1 : 0);
	const flat: number[] = [];
	let count = 0;
	objs.forEach((_, i) => {
		flat.push(count);
		count += countOf(i);
	});
	const reached = new Float64Array(count);
	const p = Array.from({ length: count }, () => new Float64Array(rows));
	const q = Array.from({ length: count }, () => new Float64Array(rows));

	const parts: Parts[] = objs.flatMap((_, i) => {
		const n = partsOf(i);
		if (n < 2) return [];
		return [
			{
				objectiveIndex: i,
				neither: new Float64Array(rows),
				steps: Array.from({ length: n === 2 ? 2 : n - 1 }, () => new Float64Array(rows))
			}
		];
	});

	/** Enter objective i, or finish the plan (i past the last). */
	const enter = (s: S, i: number): S => {
		if (i === objs.length) return { ...s, i };
		const o = objs[i];
		const t: S = { ...s, i, k: 0, r: [], tw: 0, a: 0, b: 0, fp: 0, chart: 'A', past: 0 };
		if (o.fiveStar === false) return settle(t);
		if (o.kind === 'weapon') {
			const d = minEDecision({ a: o.a, b: o.b, fp: o.start.fp, chart: o.start.chart, g: !!s.wg });
			t.a = o.a;
			t.b = o.b;
			t.fp = d.fp;
			t.chart = d.chart;
		}
		if (o.kind === 'chronicled') {
			t.r = needsOf(o);
			t.fp = o.fp;
			t.tw = o.toward;
		}
		return t;
	};

	/** The 5★s of t's objective are done: on to the next one, or on with this one's 4★ targets. */
	const settle = (t: S): S =>
		goalsOn[t.i].every((v) => t.y[v] === goals[v].copies)
			? enter(t, t.i + 1)
			: { ...t, past: 1, k: 0, r: [], tw: 0, a: 0, b: 0, fp: 0, chart: 'A' };

	const between = (opts.pairs ?? []).map(() => new Float64Array(rows));
	const captured: States = new Map();
	let states: States = new Map();
	const { pity, guaranteed, counter } = plan.start.character;
	const prior = typeof counter === 'number' ? [0, 1, 2, 3].map((c) => +(c === counter)) : counter;
	/** A banner's starting 4★ states: as entered, the prior, or none without its objectives. */
	const start4 = (b: PityBanner): [number, number, number][] => {
		const st = plan.start[b];
		if (!track || !objs.some((o) => o.kind === b)) return [[0, 0, 1]];
		if (st.fourStar) return [[st.fourStar.pity, +st.fourStar.guaranteed, 1]];
		const G = FOUR_STAR[b].featured > 0 ? 2 : 1;
		const out: [number, number, number][] = [];
		fourStarPrior(b, st.pity).forEach((w, x) => {
			if (w > 0) out.push([Math.floor(x / G), x % G, w]);
		});
		return out;
	};
	if (opts.init) states = new Map(opts.init);
	else
		prior.forEach((w, c) => {
			if (w <= 0) return;
			for (const [c4, c4g, wc] of start4('character'))
				for (const [w4, w4g, ww] of start4('weapon'))
					for (const [r4, , wr] of start4('chronicled')) {
						const s = enter(
							{
								i: 0,
								cp: pity,
								cg: +guaranteed,
								c,
								wp: plan.start.weapon.pity,
								wg: +plan.start.weapon.guaranteed,
								rp: plan.start.chronicled.pity,
								c4,
								c4g,
								w4,
								w4g,
								r4,
								k: 0,
								r: [],
								tw: 0,
								a: 0,
								b: 0,
								fp: 0,
								chart: 'A',
								x: 0,
								past: 0,
								y: goals.map(() => 0)
							},
							0
						);
						if (s) states.set(keyOf(s), { s, m: w * wc * ww * wr });
					}
		});

	/** Milestones of objective s.i already reached in state s. */
	const reachedIn = (s: S, m: number): boolean => {
		const o = objs[s.i];
		const local = m - flat[s.i];
		if (local >= fives(o) && goalsOn[s.i].length) {
			let at = fives(o);
			for (const v of goalsOn[s.i]) {
				if (local < at + goals[v].copies) return local - at < s.y[v];
				at += goals[v].copies;
			}
			return false;
		}
		if (s.past) return true;
		if (o.kind === 'chronicled') {
			// Target j's copies, then the completion, which ends the objective.
			let at = 0;
			for (let j = 0; j < s.r.length; j++) {
				const c = o.targets[j].copies;
				if (local < at + c) return local - at < c - s.r[j];
				at += c;
			}
			return false;
		}
		if (o.kind !== 'weapon') return local < s.k;
		if (local < o.a) return local < o.a - s.a;
		if (local < o.a + o.b) return local - o.a < o.b - s.b;
		return false;
	};
	/** Milestone m (in plan order) reached in state s. */
	const passed = (s: S, m: number): boolean =>
		s.i === objs.length || m < flat[s.i] || (m < flat[s.i] + countOf(s.i) && reachedIn(s, m));
	const record = (N: number) => {
		if (!Number.isFinite(maxN)) return;
		(opts.pairs ?? []).forEach(([k, j], x) => {
			const sums = new Sums(1);
			for (const { s, m } of states.values()) if (passed(s, k) && !passed(s, j)) sums.add(0, m);
			between[x][N] = sums.get(0);
		});
		const below = new Float64Array(count);
		for (const { s, m } of states.values()) {
			for (let x = flat[s.i]; x < count; x++) if (!reachedIn(s, x)) below[x] += m;
		}
		for (let x = 0; x < count; x++) {
			p[x][N] = reached[x];
			q[x][N] = below[x];
		}
		for (const x of parts) {
			const o = objs[x.objectiveIndex];
			const sums = new Sums(1 + x.steps.length);
			for (const { s, m } of states.values()) {
				if (s.i > x.objectiveIndex) continue;
				if (s.i < x.objectiveIndex) {
					sums.add(0, m);
					continue;
				}
				// Finished targets: which of two, or how many of more.
				const met = goalsOn[s.i].map((v) => s.y[v] === goals[v].copies);
				const done = met.length
					? o.fiveStar === false
						? met
						: [s.past === 1, met.every(Boolean)]
					: o.kind === 'weapon'
						? [s.a === 0, s.b === 0]
						: s.r.map((left) => left === 0);
				const count = done.filter(Boolean).length;
				sums.add(count === 0 ? 0 : done.length === 2 ? 1 + done.indexOf(true) : count, m);
			}
			x.neither[N] = sums.get(0);
			x.steps.forEach((step, j) => (step[N] = sums.get(1 + j)));
		}
		const at = new Sums(C);
		for (const { s, m } of states.values()) at.add(s.x, m);
		// Finished plans keep the copies they had.
		for (let c = 0; c < C; c++) dist[N * C + c] = at.get(c) + done.get(c);
	};
	record(0);

	/** Milestones of 4★ targets' cards that a 5★'s own count (`reached` below) doesn't cover. */
	const onGoals = goalsOn.flatMap((vs, i) =>
		vs.length
			? Array.from({ length: countOf(i) - fives(objs[i]) }, (_, x) => flat[i] + fives(objs[i]) + x)
			: []
	);
	/** The items whose copies a state counts. */
	const followed = [...new Set([...goals.map((g) => g.item), ...(counted ? [counted.j] : [])])];

	for (let N = 1; N <= maxN; N++) {
		const next = new Map<string, { s: S; m: number }>();
		let from: S;
		const add = (s: S, m: number) => {
			if (m === 0) return;
			for (const x of onGoals) if (passed(s, x) && !passed(from, x)) reached[x] += m;
			if (opts.stopAt !== undefined && passed(s, opts.stopAt)) {
				const k = keyOf(s);
				const e = captured.get(k);
				if (e) e.m += m;
				else captured.set(k, { s, m });
				return;
			}
			if (s.i === objs.length) {
				done.add(s.x, m);
				return;
			}
			const k = keyOf(s);
			const e = next.get(k);
			if (e) e.m += m;
			else next.set(k, { s, m });
		};
		const gain = new Float64Array(tracked.length);
		for (const { s, m } of states.values()) {
			from = s;
			const o = objs[s.i];
			const bn: PityBanner = o.kind;
			// A 5★ pull drops no 4★, but 4★ pity advances; s5 is s after it.
			const [p4, g4] = four(s, bn);
			const s5 = track ? withFour(s, bn, Math.min(p4 + 1, FOUR_STAR[bn].hard), g4) : s;
			/** A pull without a 5★, from state t (its 5★ pity already advanced). */
			const miss = (t: S, w: number) => {
				if (!track) return add(t, w);
				const r4 = rate4(bn, p4 + 1);
				const pf = g4 ? 1 : FOUR_STAR[bn].featured;
				const feat = w * r4 * pf;
				const off = w * r4 * (1 - pf);
				tracked.forEach((_, j) => {
					const sh = shares[j][s.i];
					gain[j] += feat * sh.f + off * sh.o;
				});
				const offG = FOUR_STAR[bn].featured > 0 ? 1 : 0;
				let restF = 1;
				let restO = 1;
				for (const j of followed) {
					const sh = shares[j][s.i];
					if (sh.f === 0 && sh.o === 0) continue;
					restF -= sh.f;
					restO -= sh.o;
					const more = {
						...t,
						x: j === counted?.j ? Math.min(t.x + 1, C - 1) : t.x,
						y: t.y.map((n, v) => (goals[v].item === j ? Math.min(n + 1, goals[v].copies) : n))
					};
					if (j === counted?.j && t.x < C - 1) copyGain[N * C + t.x] += feat * sh.f + off * sh.o;
					const got = t.past ? settle(more) : more;
					add(withFour(got, bn, 0, 0), feat * sh.f);
					add(withFour(got, bn, 0, offG), off * sh.o);
				}
				add(withFour(t, bn, 0, 0), feat * (restF > 1e-12 ? restF : 0));
				add(withFour(t, bn, 0, offG), off * (restO > 1e-12 ? restO : 0));
				if (r4 < 1) add(withFour(t, bn, Math.min(p4 + 1, FOUR_STAR[bn].hard), g4), w * (1 - r4));
			};
			if (s.past) {
				// Only its 4★s are still wanted: a 5★ moves its banner's own state and nothing else.
				if (o.kind === 'character') {
					const r = rate('character', s.cp + 1);
					if (r < 1) miss({ ...s, cp: s.cp + 1 }, m * (1 - r));
					const win = (w: number, c: number) => add({ ...s5, cp: 0, cg: 0, c }, w);
					const hit = m * r;
					if (s.cg === 1) win(hit, s.c);
					else if (s.c === 3) win(hit, 1);
					else {
						win(hit * 0.5, Math.max(s.c - 1, 0));
						win(hit * 0.5 * rc[s.c], 1);
						add({ ...s5, cp: 0, cg: 1, c: s.c + 1 }, hit * 0.5 * (1 - rc[s.c]));
					}
				} else if (o.kind === 'weapon') {
					// Without a course: a quarter of the unguaranteed ones are standard, and guarantee the next.
					const r = rate('weapon', s.wp + 1);
					if (r < 1) miss({ ...s, wp: s.wp + 1 }, m * (1 - r));
					const lost = s.wg ? 0 : 0.25;
					add({ ...s5, wp: 0, wg: 1 }, m * r * lost);
					add({ ...s5, wp: 0, wg: 0 }, m * r * (1 - lost));
				} else {
					const r = rate('chronicled', s.rp + 1);
					if (r < 1) miss({ ...s, rp: s.rp + 1 }, m * (1 - r));
					add({ ...s5, rp: 0 }, m * r);
				}
				continue;
			}
			if (o.kind === 'character') {
				const r = rate('character', s.cp + 1);
				if (r < 1) miss({ ...s, cp: s.cp + 1 }, m * (1 - r));
				const hit = m * r;
				const featured = (w: number, c2: number) => {
					reached[flat[s.i] + s.k] += w;
					const t: S = { ...s5, cp: 0, cg: 0, c: c2, k: s.k + 1 };
					add(t.k === o.copies ? settle(t) : t, w);
				};
				if (s.cg === 1) featured(hit, s.c);
				else if (s.c === 3) featured(hit, 1);
				else {
					featured(hit * 0.5, Math.max(s.c - 1, 0));
					if (rc[s.c] > 0) featured(hit * 0.5 * rc[s.c], 1);
					if (rc[s.c] < 1) add({ ...s5, cp: 0, cg: 1, c: s.c + 1 }, hit * 0.5 * (1 - rc[s.c]));
				}
				continue;
			}
			if (o.kind === 'chronicled') {
				const r = rate('chronicled', s.rp + 1);
				if (r < 1) miss({ ...s, rp: s.rp + 1 }, m * (1 - r));
				const hit = m * r;
				const n = s.r.length;
				// One target needs no policy; with more, min-E's move before this 5★.
				const items = n > 1 ? (o.path === 'character' ? o.pool.characters5 : o.pool.weapons5) : 2;
				const mv = n > 1 ? chronicledMove(items, s.r, s.fp, s.tw) : { designated: 0, fp: s.fp };
				// The Designated Item: certain with the Fate Point, ½ without; otherwise each other item
				// of the path's type alike, and anything but the Designated Item gives a Fate Point.
				const got: [number, number][] =
					mv.fp === 1
						? [[mv.designated, 1]]
						: [
								[mv.designated, 0.5],
								...Array.from(
									{ length: n },
									(_, j) => [j, 0.5 / (items - 1)] as [number, number]
								).filter(([j]) => j !== mv.designated),
								[-1, n === 1 ? 0.5 : (0.5 * (items - n)) / (items - 1)]
							];
				let at = flat[s.i];
				const offset = s.r.map((_, j) => (j ? (at += o.targets[j - 1].copies) : at));
				for (const [item, pr] of got) {
					const w = hit * pr;
					if (w === 0) continue;
					const left = s.r.slice();
					if (item >= 0 && left[item] > 0) {
						reached[offset[item] + o.targets[item].copies - left[item]] += w;
						left[item]--;
					}
					const fp: 0 | 1 = item === mv.designated ? 0 : 1;
					const t: S = { ...s5, rp: 0, r: left, fp, tw: fp ? mv.designated : 0 };
					if (left.every((x) => x === 0)) {
						if (n > 1 && !goalsOn[s.i].length) reached[flat[s.i] + countOf(s.i) - 1] += w;
						add(settle(t), w);
					} else add(t, w);
				}
				continue;
			}
			// Weapon objective: the decision min-E took after the previous 5★ (or before the first).
			const d = { fp: s.fp, chart: s.chart };
			const r = rate('weapon', s.wp + 1);
			if (r < 1) miss({ ...s, wp: s.wp + 1 }, m * (1 - r));
			const hit = m * r;
			const otherChart: Slot = d.chart === 'A' ? 'B' : 'A';
			const items: [Slot | 'S', number][] =
				d.fp === 1
					? [[d.chart, 1]]
					: s.wg
						? [
								[d.chart, 0.5],
								[otherChart, 0.5]
							]
						: [
								[d.chart, 0.375],
								[otherChart, 0.375],
								['S', 0.25]
							];
			for (const [item, pr] of items) {
				const w = hit * pr;
				let { a, b } = s;
				if (item === 'A' && a > 0) {
					reached[flat[s.i] + (o.a - a)] += w;
					a--;
				}
				if (item === 'B' && b > 0) {
					reached[flat[s.i] + o.a + (o.b - b)] += w;
					b--;
				}
				const fp: 0 | 1 = item === d.chart ? 0 : 1;
				const wg = item === 'S' ? 1 : 0;
				if (a === 0 && b === 0) {
					if (o.b > 0 && !goalsOn[s.i].length) reached[flat[s.i] + o.a + o.b] += w;
					// The 5★ that ends them is a featured one: no guarantee.
					add(settle({ ...s5, wp: 0, wg: 0, a, b }), w);
					continue;
				}
				const nd = minEDecision({ a, b, fp, chart: d.chart, g: wg === 1 });
				add({ ...s5, wp: 0, wg, a, b, fp: nd.fp, chart: nd.chart }, w);
			}
		}
		states = next;
		if (!Number.isFinite(maxN)) {
			if (!states.size) break;
			if (goals.length && N % 50 === 0) {
				let left = 0;
				for (const { m } of states.values()) left += m;
				if (left < 1e-15) break;
			}
		}
		record(N);
		tracked.forEach((_, j) => (copies[j][N] = copies[j][N - 1] + gain[j]));
	}
	return { p, q, parts, copies, dist, gain: copyGain, captured, between };
}
