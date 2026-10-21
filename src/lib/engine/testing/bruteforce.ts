// Test oracle: a pull-by-pull Markov chain over (objective, copies, pity, guarantee, counter) with no
// timing/outcome decomposition (PLAN.md §6.2). It re-implements the rates and the outcome table from
// the raw constants, so it shares no engine code beyond `params.ts` and the counter prior.
import { counterPrior } from '../model/character';
import { PITY, RADIANCE } from '../model/params';
import type { NormalizedPlan } from '../plan/normalize';

function charRate(k: number): number {
	const c = PITY.character;
	if (k >= c.hard) return 1;
	return Math.min(1, c.base + c.step * Math.max(0, k - c.softStart + 1));
}

/** P and 1 − P of every milestone (plan order) for N = 0 … maxN, each summed from its own side. */
export function bruteForcePlan(
	plan: NormalizedPlan,
	maxN: number
): { p: Float64Array[]; q: Float64Array[] } {
	const objs = plan.objectives;
	const K = Math.max(...objs.map((o) => o.copies));
	const r2 = 2 * plan.counter2Win - 1;
	const rc = [RADIANCE.baseRate, RADIANCE.baseRate, r2, 1];
	// State index ((((i·K + k)·90 + pity)·2 + g)·4 + c) for live objective i.
	const idx = (i: number, k: number, pity: number, g: number, c: number) =>
		(((i * K + k) * 90 + pity) * 2 + g) * 4 + c;
	const size = objs.length * K * 720;
	let mass = new Float64Array(size);
	const { pity: p0, guaranteed, counter } = plan.start.character;
	const prior =
		counter === 'unknown'
			? counterPrior(plan.counter2Win, guaranteed)
			: [0, 1, 2, 3].map((c) => +(c === counter));
	prior.forEach((w, c) => {
		if (w > 0) mass[idx(0, 0, p0, +guaranteed, c)] = w;
	});

	// Milestone m ↔ (objective i, copy j); `flat[i] + j − 1`.
	const flat: number[] = [];
	let count = 0;
	for (const o of objs) {
		flat.push(count);
		count += o.copies;
	}
	const reached = new Float64Array(count);
	const p = Array.from({ length: count }, () => new Float64Array(maxN + 1));
	const q = Array.from({ length: count }, () => new Float64Array(maxN + 1));
	const record = (N: number) => {
		// q: live mass in states (i', k') before milestone (i, j), i.e. i' < i, or i' = i and k' < j.
		const bucket = new Float64Array(count + 1);
		for (let s = 0; s < size; s++) {
			const m = mass[s];
			if (m === 0) continue;
			const ik = Math.floor(s / 720);
			const i = Math.floor(ik / K);
			bucket[flat[i] + (ik % K)] += m;
		}
		let below = 0;
		for (let m = 0; m < count; m++) {
			below += bucket[m];
			p[m][N] = reached[m];
			q[m][N] = below;
		}
	};
	record(0);

	for (let N = 1; N <= maxN; N++) {
		const next = new Float64Array(size);
		for (let s = 0; s < size; s++) {
			const m = mass[s];
			if (m === 0) continue;
			const c = s % 4;
			const g = Math.floor(s / 4) % 2;
			const pity = Math.floor(s / 8) % 90;
			const k = Math.floor(s / 720) % K;
			const i = Math.floor(s / (720 * K));
			const r = charRate(pity + 1);
			if (r < 1) next[s + 8] += m * (1 - r); // pity + 1
			const hit = m * r;
			const featured = (w: number, c2: number) => {
				reached[flat[i] + k] += w;
				if (k + 1 === objs[i].copies) {
					if (i + 1 < objs.length) next[idx(i + 1, 0, 0, 0, c2)] += w;
				} else next[idx(i, k + 1, 0, 0, c2)] += w;
			};
			if (g === 1) featured(hit, c);
			else if (c === 3) featured(hit, 1);
			else {
				featured(hit * 0.5, Math.max(c - 1, 0));
				if (rc[c] > 0) featured(hit * 0.5 * rc[c], 1);
				if (rc[c] < 1) next[idx(i, k, 0, 1, c + 1)] += hit * 0.5 * (1 - rc[c]);
			}
		}
		mass = next;
		record(N);
	}
	return { p, q };
}
