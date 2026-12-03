// Weapon Event banner outcome chain: 75/25, guarantee and the Epitomized Path (PLAN.md §1.3, §2.4).
//
// State at a 5★: copies of A and B still needed, Fate Points (0/1), charted weapon and the featured
// guarantee g. A decision (fp, chart) can be taken before any pull; changing the chart, or
// cancelling and re-charting, resets fp to 0 and leaves g alone. The fixed min-expected-5★ policy
// (min-E) decides before an objective's first pull and again after every 5★.

export type Slot = 'A' | 'B';
export type Item = Slot | 'S';

export interface Decision {
	fp: 0 | 1;
	chart: Slot;
}

export interface WeaponState {
	/** Copies of A / B still needed. */
	a: number;
	b: number;
	fp: 0 | 1;
	chart: Slot;
	g: boolean;
}

/** Refinements per weapon: R1–R5. */
export const MAX_WEAPON_COPIES = 5;

export const other = (s: Slot): Slot => (s === 'A' ? 'B' : 'A');

/** Distribution of the next 5★ under decision d. */
export function weaponOutcomes(d: Decision, g: boolean): { item: Item; p: number }[] {
	if (d.fp === 1) return [{ item: d.chart, p: 1 }];
	if (g)
		return [
			{ item: d.chart, p: 0.5 },
			{ item: other(d.chart), p: 0.5 }
		];
	return [
		{ item: d.chart, p: 0.375 },
		{ item: other(d.chart), p: 0.375 },
		{ item: 'S', p: 0.25 }
	];
}

/** State after obtaining `item` under decision d. */
export function weaponStep(s: WeaponState, d: Decision, item: Item): WeaponState {
	return {
		a: item === 'A' ? Math.max(0, s.a - 1) : s.a,
		b: item === 'B' ? Math.max(0, s.b - 1) : s.b,
		fp: item === d.chart ? 0 : 1,
		chart: d.chart,
		g: item === 'S'
	};
}

const N = MAX_WEAPON_COPIES + 1;
export const stateIndex = (s: WeaponState) =>
	(((s.a * N + s.b) * 2 + s.fp) * 2 + (s.chart === 'A' ? 0 : 1)) * 2 + (s.g ? 1 : 0);
export const STATE_COUNT = N * N * 8;

export function stateAt(i: number): WeaponState {
	return {
		g: (i & 1) === 1,
		chart: ((i >> 1) & 1) === 0 ? 'A' : 'B',
		fp: ((i >> 2) & 1) as 0 | 1,
		b: Math.floor(i / 8) % N,
		a: Math.floor(i / (8 * N))
	};
}

/**
 * Decisions available before a 5★, in tie-break order: keep, chart the other weapon, or re-chart
 * the same one (giving up its Fate Point; the same as keeping without one).
 */
function minEActions(s: WeaponState): Decision[] {
	return [
		{ fp: s.fp, chart: s.chart },
		{ fp: 0, chart: other(s.chart) },
		{ fp: 0, chart: s.chart }
	];
}

interface MinE {
	/** Expected further 5★s from each state (at a 5★ decision point). */
	E: Float64Array;
	/** The min-E decision in each state, as an index into `minEActions`. */
	action: Uint8Array;
}

let minE: MinE | null = null;

/**
 * Min-expected-5★ stationary policy by value iteration over all ≤ 288 states. Ties (within 1e-12)
 * take the first action in `minEActions` order; exact ties only occur between the two symmetric
 * charts.
 */
export function minExpectedPolicy(): MinE {
	if (minE) return minE;
	const E = new Float64Array(STATE_COUNT);
	const q = (s: WeaponState, d: Decision, E: Float64Array) => {
		let v = 1;
		for (const o of weaponOutcomes(d, s.g)) {
			const t = weaponStep(s, d, o.item);
			if (t.a > 0 || t.b > 0) v += o.p * E[stateIndex(t)];
		}
		return v;
	};
	for (let it = 0; it < 100000; it++) {
		let delta = 0;
		for (let i = 0; i < STATE_COUNT; i++) {
			const s = stateAt(i);
			if (s.a === 0 && s.b === 0) continue;
			const v = Math.min(...minEActions(s).map((d) => q(s, d, E)));
			delta = Math.max(delta, Math.abs(v - E[i]));
			E[i] = v;
		}
		if (delta < 1e-15) break;
	}
	const action = new Uint8Array(STATE_COUNT);
	for (let i = 0; i < STATE_COUNT; i++) {
		const s = stateAt(i);
		if (s.a === 0 && s.b === 0) continue;
		const qs = minEActions(s).map((d) => q(s, d, E));
		const best = Math.min(...qs);
		action[i] = qs.findIndex((v) => v <= best + 1e-12);
	}
	minE = { E, action };
	return minE;
}

/** The min-E decision at a 5★ in state s. */
export function minEDecision(s: WeaponState): Decision {
	return minEActions(s)[minExpectedPolicy().action[stateIndex(s)]];
}

/**
 * The order two weapons finish in, as four curves: A finishes first, B then does too, B finishes
 * first, A then does too. "Only A is finished" is the first without the second. The curves of one
 * order sum to its chance, below 1.
 */
export const ORDER_CURVES = 4;

/** Which of the order curves the 5★ from `s` to `t` reaches, or −1. Both weapons were targets. */
export function orderReached(s: WeaponState, t: WeaponState): number {
	if (s.a > 0 && s.b > 0) return t.a === 0 ? 0 : t.b === 0 ? 2 : -1;
	if (t.a > 0 || t.b > 0) return -1;
	return s.a === 0 ? 1 : 3;
}

export interface WeaponChainResult {
	nMax: number;
	/** Milestones in order: A copies 1…a, B copies 1…b, then "complete" when b > 0. */
	milestone: Float64Array[];
	milestoneN: { min: number; max: number }[];
	/** The order curves when b > 0 (`orderReached`), else none. */
	order: Float64Array[];
	orderN: { min: number; max: number }[];
	/** Completion (the single end state) by 5★ count. */
	end: Float64Array;
	endN: { min: number; max: number };
}

/**
 * Steps the chain once per 5★ from `start` (copies still needed, fp, chart, g), with min-E deciding
 * before every 5★. Reachability is tracked alongside probabilities.
 */
export function runWeaponChain(start: WeaponState): WeaponChainResult {
	const a0 = start.a;
	const b0 = start.b;
	const count = a0 + b0 + (b0 > 0 ? 1 : 0);
	const bound = 2 * (a0 + b0) + 4;
	const milestone = Array.from({ length: count }, () => new Float64Array(bound));
	const hit = Array.from({ length: count }, () => new Uint8Array(bound));
	const orders = b0 > 0 ? ORDER_CURVES : 0;
	const order = Array.from({ length: orders }, () => new Float64Array(bound));
	const orderHit = Array.from({ length: orders }, () => new Uint8Array(bound));
	const end = new Float64Array(bound);
	const endHit = new Uint8Array(bound);
	let mass = new Float64Array(STATE_COUNT);
	let reach = new Uint8Array(STATE_COUNT);
	mass[stateIndex(start)] = 1;
	reach[stateIndex(start)] = 1;
	let nMax: number;
	for (let n = 1; ; n++) {
		if (n > bound) throw new Error('Weapon chain exceeded its 5★ bound');
		const nextMass = new Float64Array(STATE_COUNT);
		const nextReach = new Uint8Array(STATE_COUNT);
		let live = false;
		for (let i = 0; i < STATE_COUNT; i++) {
			if (!reach[i]) continue;
			const s = stateAt(i);
			const d = minEDecision(s);
			for (const o of weaponOutcomes(d, s.g)) {
				const w = mass[i] * o.p;
				const t = weaponStep(s, d, o.item);
				if (o.item === 'A' && s.a > 0) {
					const m = a0 - s.a;
					milestone[m][n - 1] += w;
					hit[m][n - 1] = 1;
				}
				if (o.item === 'B' && s.b > 0) {
					const m = a0 + b0 - s.b;
					milestone[m][n - 1] += w;
					hit[m][n - 1] = 1;
				}
				const r = b0 > 0 ? orderReached(s, t) : -1;
				if (r >= 0) {
					order[r][n - 1] += w;
					orderHit[r][n - 1] = 1;
				}
				if (t.a === 0 && t.b === 0) {
					if (b0 > 0) {
						milestone[count - 1][n - 1] += w;
						hit[count - 1][n - 1] = 1;
					}
					end[n - 1] += w;
					endHit[n - 1] = 1;
				} else {
					const j = stateIndex(t);
					nextMass[j] += w;
					nextReach[j] = 1;
					live = true;
				}
			}
		}
		nMax = n;
		mass = nextMass;
		reach = nextReach;
		if (!live) break;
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
	return {
		nMax,
		milestone,
		milestoneN: hit.map(range),
		order,
		orderN: orderHit.map(range),
		end,
		endN: range(endHit)
	};
}

/**
 * The min-E policy for a two-weapon objective, in words. Without a Fate Point it charts the
 * weapon with more copies left; with one, it keeps it unless the other weapon needs enough more
 * copies, then charts the other weapon or, with the guarantee, sometimes the same one again. The
 * thresholds are read from the solved policy over the objective's reachable states.
 */
export function explainMinE(aMax: number, bMax: number, names: { A: string; B: string }): string[] {
	if (bMax === 0) return [`Keep ${names.A} charted.`];
	const out: string[] = [];
	const decide = (s: WeaponState) => minEDecision(s);
	// Without a Fate Point: check the "more copies left" rule over the reachable states.
	let simple = true;
	for (let a = 1; a <= aMax; a++) {
		for (let b = 1; b <= bMax; b++) {
			for (const chart of ['A', 'B'] as Slot[]) {
				for (const g of [false, true]) {
					const d = decide({ a, b, fp: 0, chart, g });
					const left = { A: a, B: b };
					const ok =
						left[d.chart] > left[other(d.chart)] || (left.A === left.B && d.chart === chart);
					if (!ok) simple = false;
				}
			}
		}
	}
	out.push(
		simple
			? 'Without a Fate Point, chart the weapon you need more copies of (when tied, keep the current chart).'
			: 'Without a Fate Point, chart the weapon the solved policy picks for your copies left.'
	);
	out.push('Once one weapon is complete, chart the other.');
	// With a Fate Point toward a weapon with x copies left and y left of the other weapon. Giving it
	// up charts the other weapon, or the same one again when x > y: check that over the states.
	const xMax = Math.max(aMax, bMax);
	const rules: string[] = [];
	let sameAgain = false;
	let chartRule = true;
	let unnamed = false;
	for (let x = 1; x <= xMax; x++) {
		let otherOnly = true;
		const ys = (g: boolean) => {
			const set: number[] = [];
			const all: number[] = [];
			for (const chart of ['A', 'B'] as Slot[]) {
				const xLim = chart === 'A' ? aMax : bMax;
				const yLim = chart === 'A' ? bMax : aMax;
				if (x > xLim) continue;
				for (let y = 1; y <= yLim; y++) {
					const s: WeaponState =
						chart === 'A' ? { a: x, b: y, fp: 1, chart, g } : { a: y, b: x, fp: 1, chart, g };
					all.push(y);
					const d = decide(s);
					if (d.fp === 1) continue;
					set.push(y);
					const same = d.chart === chart;
					if (same) sameAgain = true;
					if (same) otherOnly = false;
					if (same !== x > y) chartRule = false;
				}
			}
			return { giveUp: [...new Set(set)].sort((p, q) => p - q), all: [...new Set(all)] };
		};
		const g0 = ys(false);
		const g1 = ys(true);
		if (g0.all.length === 0 || (g0.giveUp.length === 0 && g1.giveUp.length === 0)) continue;
		const threshold = (r: { giveUp: number[]; all: number[] }) => {
			if (r.giveUp.length === 0) return Infinity;
			const t = r.giveUp[0];
			const upward = r.all.every((y) => y >= t === r.giveUp.includes(y));
			return upward ? t : NaN;
		};
		const t0 = threshold(g0);
		const t1 = threshold(g1);
		const more = (n: number) => `${n} more ${n === 1 ? 'copy' : 'copies'}`;
		const head = `With a Fate Point toward a weapon that needs ${more(x)}`;
		if (t0 === 1 && t1 === 1 && otherOnly) {
			rules.push(`${head}: give it up and chart the other weapon.`);
			continue;
		}
		unnamed = true;
		if (Number.isNaN(t0) || Number.isNaN(t1)) {
			rules.push(`${head}, the choice depends on the exact copies left; follow the policy table.`);
		} else if (t0 === t1) {
			rules.push(`${head}: give it up if the other weapon needs at least ${more(t0)}.`);
		} else if (t0 === Infinity) {
			rules.push(
				`${head}: give it up only when your next 5★ is guaranteed featured and the other weapon needs at least ${more(t1)}.`
			);
		} else {
			rules.push(
				`${head}: give it up if the other weapon needs at least ${more(t0)} (${t1} when your next 5★ is guaranteed featured).`
			);
		}
	}
	out.push(
		...(rules.length ? rules : ['With a Fate Point toward a weapon you still need, keep it.'])
	);
	if (rules.length) out.push('Otherwise keep a Fate Point toward a weapon you still need.');
	if (unnamed) {
		out.push(
			!chartRule
				? 'When you give up a Fate Point, chart the weapon the solved policy picks for your copies left.'
				: sameAgain
					? 'When you give up a Fate Point, chart the other weapon, or the same one again if it needs more copies than the other.'
					: 'When you give up a Fate Point, chart the other weapon.'
		);
	}
	return out;
}
