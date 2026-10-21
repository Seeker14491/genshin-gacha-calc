import { describe, expect, it } from 'vitest';
import {
	explainMinE,
	minEDecision,
	minExpectedPolicy,
	runWeaponChain,
	stateAt,
	stateIndex,
	STATE_COUNT,
	weaponOutcomes,
	weaponStep,
	type Decision,
	type Slot,
	type WeaponState
} from './weapon';

const other = (s: Slot): Slot => (s === 'A' ? 'B' : 'A');
const LOCAL: { fp: 0 | 1; chart: Slot; g: boolean }[] = [0, 1].flatMap((fp) =>
	(['A', 'B'] as Slot[]).flatMap((chart) =>
		[false, true].map((g) => ({ fp: fp as 0 | 1, chart, g }))
	)
);

/** Expected 5★s from every state under a stationary policy, by iteration to convergence. */
function evaluatePolicy(policy: (s: WeaponState) => Decision): Float64Array {
	const E = new Float64Array(STATE_COUNT);
	for (let it = 0; it < 20000; it++) {
		let delta = 0;
		for (let i = 0; i < STATE_COUNT; i++) {
			const s = stateAt(i);
			if (s.a === 0 && s.b === 0) continue;
			const d = policy(s);
			let v = 1;
			for (const o of weaponOutcomes(d, s.g)) {
				const t = weaponStep(s, d, o.item);
				if (t.a || t.b) v += o.p * E[stateIndex(t)];
			}
			delta = Math.max(delta, Math.abs(v - E[i]));
			E[i] = v;
		}
		if (delta < 1e-15) break;
	}
	return E;
}

/** Solves A x = rhs (dense, partial pivoting); null when singular. */
function solve(A: number[][], rhs: number[]): number[] | null {
	const n = rhs.length;
	const M = A.map((row, i) => [...row, rhs[i]]);
	for (let c = 0; c < n; c++) {
		let piv = c;
		for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
		if (Math.abs(M[piv][c]) < 1e-14) return null;
		[M[c], M[piv]] = [M[piv], M[c]];
		for (let r = 0; r < n; r++) {
			if (r === c) continue;
			const f = M[r][c] / M[c][c];
			for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
		}
	}
	return M.map((row, i) => row[n] / row[i]);
}

/**
 * Brute-force minimum expected 5★s: level by level in (a, b), every one of the 2⁸ stationary local
 * policies over (fp, chart, g) is solved exactly, and the pointwise minimum is taken.
 */
function bruteForceMinE(aMax: number, bMax: number): Map<number, number> {
	const best = new Map<number, number>();
	for (let a = 0; a <= aMax; a++) {
		for (let b = 0; b <= bMax; b++) {
			if (a === 0 && b === 0) continue;
			const local = LOCAL.map((l) => ({ a, b, ...l }));
			const lIdx = (s: WeaponState) =>
				local.findIndex((l) => l.fp === s.fp && l.chart === s.chart && l.g === s.g);
			const mins = local.map(() => Infinity);
			for (let mask = 0; mask < 256; mask++) {
				const A = local.map(() => local.map(() => 0));
				const rhs = local.map(() => 1);
				local.forEach((s, i) => {
					A[i][i] += 1;
					const d: Decision = (mask >> i) & 1 ? { fp: 0, chart: other(s.chart) } : s;
					for (const o of weaponOutcomes(d, s.g)) {
						const t = weaponStep(s, d, o.item);
						if (t.a === 0 && t.b === 0) continue;
						if (t.a === a && t.b === b) A[i][lIdx(t)] -= o.p;
						else rhs[i] += o.p * best.get(stateIndex(t))!;
					}
				});
				const x = solve(A, rhs);
				if (x) x.forEach((v, i) => v > 0 && (mins[i] = Math.min(mins[i], v)));
			}
			local.forEach((s, i) => best.set(stateIndex(s), mins[i]));
		}
	}
	return best;
}

describe('Weapon Event banner rules (PLAN.md §1.3)', () => {
	it('outcome tables', () => {
		const sum = (d: Decision, g: boolean) => weaponOutcomes(d, g).reduce((s, o) => s + o.p, 0);
		for (const d of [
			{ fp: 0, chart: 'A' },
			{ fp: 1, chart: 'B' }
		] as Decision[])
			for (const g of [false, true]) expect(sum(d, g)).toBe(1);
		expect(weaponOutcomes({ fp: 1, chart: 'B' }, false)).toEqual([{ item: 'B', p: 1 }]);
		expect(weaponOutcomes({ fp: 0, chart: 'A' }, true).map((o) => o.item)).toEqual(['A', 'B']);
		const s: WeaponState = { a: 2, b: 1, fp: 0, chart: 'A', g: false };
		expect(weaponStep(s, s, 'A')).toEqual({ a: 1, b: 1, fp: 0, chart: 'A', g: false });
		expect(weaponStep(s, s, 'B')).toEqual({ a: 2, b: 0, fp: 1, chart: 'A', g: false });
		expect(weaponStep(s, s, 'S')).toEqual({ a: 2, b: 1, fp: 1, chart: 'A', g: true });
	});
});

describe('min-expected-5★ policy (PLAN.md §2.4, §6.5)', () => {
	it('value iteration equals the brute-force minimum expected 5★s', () => {
		const { E } = minExpectedPolicy();
		const bf = bruteForceMinE(5, 5);
		for (const [i, v] of bf) expect(E[i], JSON.stringify(stateAt(i))).toBeCloseTo(v, 11);
	});

	it('matches the Appendix A expected 5★ counts', () => {
		const { E } = minExpectedPolicy();
		const fresh = (a: number, b: number) => stateIndex({ a, b, fp: 0, chart: 'A', g: false });
		expect(E[fresh(1, 1)]).toBeCloseTo(2.5625, 12);
		expect(E[fresh(5, 5)].toFixed(4)).toBe('11.9913');
		expect(E[stateIndex({ a: 1, b: 1, fp: 1, chart: 'A', g: false })]).toBeCloseTo(2.5625, 12);
		// "Never abandon a Fate Point": keep it; without one, chart the weapon with more copies left.
		const never = evaluatePolicy((s) => {
			const left = { A: s.a, B: s.b };
			if (left[s.chart] === 0) return { fp: 0, chart: other(s.chart) };
			if (s.fp === 1 || left[s.chart] >= left[other(s.chart)]) return s;
			return { fp: 0, chart: other(s.chart) };
		});
		expect(never[fresh(1, 1)].toFixed(4)).toBe('2.6406');
		expect(never[fresh(5, 5)].toFixed(4)).toBe('12.1405'); // PLAN.md Appendix A rounds this to 12.141
		expect(never[stateIndex({ a: 1, b: 1, fp: 1, chart: 'A', g: false })]).toBeCloseTo(2.625, 12);
	});

	it('worst case 5★s under min-E equals minimax', () => {
		const worst = (a: number, b: number) => {
			const s0: WeaponState = { a, b, fp: 0, chart: 'A', g: false };
			return runWeaponChain(s0, minEDecision(s0)).endN.max;
		};
		const cases: [number, number, number][] = [
			[1, 1, 4],
			[1, 2, 6],
			[2, 2, 8],
			[1, 3, 8],
			[2, 3, 10],
			[1, 5, 12],
			[5, 5, 20]
		];
		for (const [a, b, n] of cases) expect(worst(a, b), `${a},${b}`).toBe(n);
	});

	it('the Fate Point tradeoff: A×1 + B×1 holding a Fate Point toward A', () => {
		const s0: WeaponState = { a: 1, b: 1, fp: 1, chart: 'A', g: false };
		const cum = (d: Decision, n: number) =>
			runWeaponChain(s0, d)
				.end.slice(0, n)
				.reduce((x, y) => x + y, 0);
		// Keeping: done within two 5★s 37.5%, always within three.
		expect(cum(s0, 2)).toBeCloseTo(0.375, 15);
		expect(cum(s0, 3)).toBeCloseTo(1, 15);
		// Giving it up: 51.6% within two, 7.8% need a fourth.
		const give: Decision = { fp: 0, chart: 'B' };
		expect((cum(give, 2) * 100).toFixed(1)).toBe('51.6');
		expect(((1 - cum(give, 3)) * 100).toFixed(1)).toBe('7.8');
	});

	it('chains: milestones and completion are complete distributions', () => {
		for (const [a, b] of [
			[1, 0],
			[3, 0],
			[1, 1],
			[2, 3],
			[5, 5]
		]) {
			for (const s0 of [
				{ a, b, fp: 0, chart: 'A', g: false },
				{ a, b, fp: 1, chart: 'B', g: true }
			] as WeaponState[]) {
				const c = runWeaponChain(s0, minEDecision(s0));
				for (const m of [...c.milestone, c.end]) {
					expect(Math.abs(m.reduce((x, y) => x + y, 0) - 1)).toBeLessThan(1e-14);
				}
				expect(c.milestone).toHaveLength(a + b + (b > 0 ? 1 : 0));
			}
		}
	});

	it('explains the policy in words', () => {
		const names = { A: 'A', B: 'B' };
		expect(explainMinE(3, 0, names)).toEqual(['Keep A charted.']);
		expect(explainMinE(1, 1, names)).toEqual([
			'Without a Fate Point, chart the weapon you need more copies of (when tied, keep the current chart).',
			'Once one weapon is complete, chart the other.',
			'With a Fate Point toward a weapon that needs 1 more copy: give it up and chart the other weapon.',
			'Otherwise keep a Fate Point toward a weapon you still need.'
		]);
		const big = explainMinE(5, 5, names);
		expect(big).toContain(
			'With a Fate Point toward a weapon that needs 2 more copies: give it up for the other weapon if that one needs at least 3 more copies (2 when your next 5★ is guaranteed featured).'
		);
		expect(big).toContain(
			'With a Fate Point toward a weapon that needs 5 more copies: give it up for the other weapon only when your next 5★ is guaranteed featured and the other needs at least 4 more copies.'
		);
		// Every sentence agrees with the solved policy: spot-check the thresholds it states.
		expect(minEDecision({ a: 2, b: 3, fp: 1, chart: 'A', g: false }).fp).toBe(0);
		expect(minEDecision({ a: 2, b: 2, fp: 1, chart: 'A', g: false }).fp).toBe(1);
		expect(minEDecision({ a: 2, b: 2, fp: 1, chart: 'A', g: true }).fp).toBe(0);
		expect(minEDecision({ a: 5, b: 3, fp: 1, chart: 'A', g: true }).fp).toBe(1);
		expect(minEDecision({ a: 5, b: 4, fp: 1, chart: 'A', g: true }).fp).toBe(0);
	});
});
