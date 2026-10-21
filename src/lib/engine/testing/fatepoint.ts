// Test oracle: the true per-budget optimum for a two-weapon objective, where the chart may be
// changed (or the course cancelled and re-charted) before ANY pull, as the game allows (PLAN.md
// §2.4, §6.5). Port of research/fate_point_switch_timing.py `per_pull_optimum`.
//
// V[R][s][p] = max P(objective complete within R more pulls) in state s at pity p. Decisions before
// each pull, from (fp, chart): keep | chart the other weapon (0, other) | re-chart the same (0, chart).
import { PITY } from '../model/params';
import {
	weaponOutcomes,
	weaponStep,
	type Decision,
	type Slot,
	type WeaponState
} from '../model/weapon';

function weaponRate(k: number): number {
	const c = PITY.weapon;
	if (k >= c.hard) return 1;
	return Math.min(1, c.base + c.step * Math.max(0, k - c.softStart + 1));
}

export interface PerPullOptimum {
	/** opt(s, R) = optimum from state s at pity 0 with R pulls. */
	opt(s: WeaponState, R: number): number;
}

export function perPullOptimum(aMax: number, bMax: number, Rmax: number): PerPullOptimum {
	const PMAX = 77; // pity 0 … 76; the pull at pity 76 is a certain 5★
	const NR = Array.from({ length: PMAX }, (_, p) => weaponRate(p + 1));
	const states: WeaponState[] = [];
	for (let a = 0; a <= aMax; a++)
		for (let b = 0; b <= bMax; b++)
			for (const fp of [0, 1] as const)
				for (const chart of ['A', 'B'] as Slot[])
					for (const g of [false, true]) states.push({ a, b, fp, chart, g });
	const idx = (s: WeaponState) =>
		(((s.a * (bMax + 1) + s.b) * 2 + s.fp) * 2 + (s.chart === 'A' ? 0 : 1)) * 2 + (s.g ? 1 : 0);
	const S = states.length;
	const done = states.map((s) => s.a === 0 && s.b === 0);
	// Decided state d → successors after a 5★ under d.
	const succ = states.map((s) => {
		const d: Decision = { fp: s.fp, chart: s.chart };
		return weaponOutcomes(d, s.g).map((o) => ({ p: o.p, j: idx(weaponStep(s, d, o.item)) }));
	});
	const dec = states.map((s) => {
		const other: Slot = s.chart === 'A' ? 'B' : 'A';
		return [
			...new Set([idx(s), idx({ ...s, fp: 0, chart: other }), idx({ ...s, fp: 0, chart: s.chart })])
		];
	});
	let prev: Float64Array[] = states.map((_, i) => new Float64Array(PMAX).fill(done[i] ? 1 : 0));
	const atZero: Float64Array[] = [Float64Array.from(prev.map((v) => v[0]))];
	for (let R = 1; R <= Rmax; R++) {
		const hit = succ.map((list) => list.reduce((acc, { p, j }) => acc + p * prev[j][0], 0));
		const cur: Float64Array[] = [];
		for (let s = 0; s < S; s++) {
			if (done[s]) {
				cur.push(new Float64Array(PMAX).fill(1));
				continue;
			}
			const row = new Float64Array(PMAX);
			for (const d of dec[s]) {
				const pd = prev[d];
				const hd = hit[d];
				for (let p = 0; p < PMAX; p++) {
					const nr = NR[p];
					const v = nr * hd + (p + 1 < PMAX ? (1 - nr) * pd[p + 1] : 0);
					if (v > row[p]) row[p] = v;
				}
			}
			cur.push(row);
		}
		prev = cur;
		atZero.push(Float64Array.from(cur.map((v) => v[0])));
	}
	return { opt: (s, R) => atZero[R][idx(s)] };
}
