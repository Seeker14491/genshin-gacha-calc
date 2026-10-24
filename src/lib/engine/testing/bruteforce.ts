// Test oracle: a pull-by-pull Markov chain over the full state (objective, progress, the Event
// banners' pity and guarantee, Radiance counter, Fate Points and chart, the Chronicled Wish's pity
// and Fate Point) with no timing/outcome decomposition
// (PLAN.md §6.2). It re-implements the rates and the outcome tables from the raw constants. It
// shares only `params.ts`, the starting counter odds and the min-E policy table with the engine; the
// policy table is checked separately against a brute-force minimization.
import { PITY, RADIANCE, type PityBanner } from '../model/params';
import { minEDecision, type Slot } from '../model/weapon';
import type { NormalizedPlan } from '../plan/normalize';

function rate(banner: PityBanner, k: number): number {
	const c = PITY[banner];
	if (k >= c.hard) return 1;
	return Math.min(1, c.base + c.step * Math.max(0, k - c.softStart + 1));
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
	// Progress in objective i: character or Chronicled copies (with the Fate Point toward the
	// Designated Item), or weapon copies left and min-E's decision for the next 5★ (Fate Point, chart).
	k: number;
	a: number;
	b: number;
	fp: 0 | 1;
	chart: Slot;
}

const keyOf = (s: S) =>
	`${s.i},${s.cp},${s.cg},${s.c},${s.wp},${s.wg},${s.rp},${s.k},${s.a},${s.b},${s.fp},${s.chart}`;

/**
 * P and 1 − P of every milestone (plan order: per objective, its copies, then "complete" for
 * two-weapon objectives) for N = 0 … maxN, each summed from its own side.
 */
export function bruteForcePlan(
	plan: NormalizedPlan,
	maxN: number
): { p: Float64Array[]; q: Float64Array[] } {
	const objs = plan.objectives;
	const r2 = 2 * plan.counter2Win - 1;
	const rc = [RADIANCE.baseRate, RADIANCE.baseRate, r2, 1];

	const flat: number[] = [];
	let count = 0;
	for (const o of objs) {
		flat.push(count);
		count += o.kind === 'weapon' ? o.a + o.b + (o.b > 0 ? 1 : 0) : o.copies;
	}
	const reached = new Float64Array(count);
	const p = Array.from({ length: count }, () => new Float64Array(maxN + 1));
	const q = Array.from({ length: count }, () => new Float64Array(maxN + 1));

	/** Enter objective i (or finish the plan) from state s. */
	const enter = (s: S, i: number): S | null => {
		if (i === objs.length) return null;
		const o = objs[i];
		const t: S = { ...s, i, k: 0, a: 0, b: 0, fp: 0, chart: 'A' };
		if (o.kind === 'weapon') {
			const d = minEDecision({ a: o.a, b: o.b, fp: o.start.fp, chart: o.start.chart, g: !!s.wg });
			t.a = o.a;
			t.b = o.b;
			t.fp = d.fp;
			t.chart = d.chart;
		}
		if (o.kind === 'chronicled') t.fp = o.fp;
		return t;
	};

	let states = new Map<string, { s: S; m: number }>();
	const { pity, guaranteed, counter } = plan.start.character;
	const prior = typeof counter === 'number' ? [0, 1, 2, 3].map((c) => +(c === counter)) : counter;
	prior.forEach((w, c) => {
		if (w <= 0) return;
		const s = enter(
			{
				i: 0,
				cp: pity,
				cg: +guaranteed,
				c,
				wp: plan.start.weapon.pity,
				wg: +plan.start.weapon.guaranteed,
				rp: plan.start.chronicled.pity,
				k: 0,
				a: 0,
				b: 0,
				fp: 0,
				chart: 'A'
			},
			0
		);
		if (s) states.set(keyOf(s), { s, m: w });
	});

	/** Milestones of objective s.i already reached in state s. */
	const reachedIn = (s: S, m: number): boolean => {
		const o = objs[s.i];
		const local = m - flat[s.i];
		if (o.kind !== 'weapon') return local < s.k;
		if (local < o.a) return local < o.a - s.a;
		if (local < o.a + o.b) return local - o.a < o.b - s.b;
		return false;
	};
	const record = (N: number) => {
		const below = new Float64Array(count);
		for (const { s, m } of states.values()) {
			for (let x = flat[s.i]; x < count; x++) if (!reachedIn(s, x)) below[x] += m;
		}
		for (let x = 0; x < count; x++) {
			p[x][N] = reached[x];
			q[x][N] = below[x];
		}
	};
	record(0);

	for (let N = 1; N <= maxN; N++) {
		const next = new Map<string, { s: S; m: number }>();
		const add = (s: S | null, m: number) => {
			if (!s || m === 0) return;
			const k = keyOf(s);
			const e = next.get(k);
			if (e) e.m += m;
			else next.set(k, { s, m });
		};
		for (const { s, m } of states.values()) {
			const o = objs[s.i];
			if (o.kind === 'character') {
				const r = rate('character', s.cp + 1);
				if (r < 1) add({ ...s, cp: s.cp + 1 }, m * (1 - r));
				const hit = m * r;
				const featured = (w: number, c2: number) => {
					reached[flat[s.i] + s.k] += w;
					const t: S = { ...s, cp: 0, cg: 0, c: c2, k: s.k + 1 };
					add(t.k === o.copies ? enter(t, s.i + 1) : t, w);
				};
				if (s.cg === 1) featured(hit, s.c);
				else if (s.c === 3) featured(hit, 1);
				else {
					featured(hit * 0.5, Math.max(s.c - 1, 0));
					if (rc[s.c] > 0) featured(hit * 0.5 * rc[s.c], 1);
					if (rc[s.c] < 1) add({ ...s, cp: 0, cg: 1, c: s.c + 1 }, hit * 0.5 * (1 - rc[s.c]));
				}
				continue;
			}
			if (o.kind === 'chronicled') {
				const r = rate('chronicled', s.rp + 1);
				if (r < 1) add({ ...s, rp: s.rp + 1 }, m * (1 - r));
				const hit = m * r;
				// The Designated Item: certain with the Fate Point, ½ without; anything else gives one.
				const got = s.fp === 1 ? hit : hit * 0.5;
				reached[flat[s.i] + s.k] += got;
				const t: S = { ...s, rp: 0, fp: 0, k: s.k + 1 };
				add(t.k === o.copies ? enter(t, s.i + 1) : t, got);
				if (s.fp === 0) add({ ...s, rp: 0, fp: 1 }, hit * 0.5);
				continue;
			}
			// Weapon objective: the decision min-E took after the previous 5★ (or before the first).
			const d = { fp: s.fp, chart: s.chart };
			const r = rate('weapon', s.wp + 1);
			if (r < 1) add({ ...s, wp: s.wp + 1 }, m * (1 - r));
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
					if (o.b > 0) reached[flat[s.i] + o.a + o.b] += w;
					add(enter({ ...s, wp: 0, wg: 0, a, b }, s.i + 1), w);
					continue;
				}
				const nd = minEDecision({ a, b, fp, chart: d.chart, g: wg === 1 });
				add({ ...s, wp: 0, wg, a, b, fp: nd.fp, chart: nd.chart }, w);
			}
		}
		states = next;
		record(N);
	}
	return { p, q };
}
