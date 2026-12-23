// Checks a plan's curves against the pull-by-pull oracle's (PLAN.md §6.11).
import { expect } from 'vitest';
import { betweenAt, probAt } from '../dist/prob';
import { computePlan } from '../plan/compute';
import { normalizePlan } from '../plan/normalize';
import type { PlanInput, PlanResult } from '../plan/types';
import type { bruteForcePlan } from './bruteforce';

export const planOf = (input: PlanInput) => {
	const { plan, issues } = normalizePlan(input);
	if (!plan) throw new Error(issues.map((x) => x.message).join(' '));
	return plan;
};

export const compute = (input: PlanInput): PlanResult => {
	const r = computePlan(input);
	expect(r.issues.filter((x) => x.severity === 'error').map((x) => x.message)).toEqual([]);
	return r;
};

export function expectClose(a: number, b: number, what: string, tol = 1e-11) {
	// NaN and Infinity compare as close to anything.
	if (
		!Number.isFinite(a) ||
		!Number.isFinite(b) ||
		Math.abs(a - b) > tol * Math.max(Math.abs(a), Math.abs(b)) + 1e-300
	)
		throw new Error(`${what}: ${a} vs ${b}`);
}

/** Every curve and step of `r` against the oracle's, N = 0 … maxN; `skip` milestones come first. */
export function compare(
	r: PlanResult,
	bf: ReturnType<typeof bruteForcePlan>,
	maxN: number,
	skip = 0
) {
	expect(r.milestones.length).toBe(bf.p.length - skip);
	r.milestones.forEach((m, x) => {
		for (let N = 0; N <= maxN; N++) {
			const got = probAt(m, N);
			const what = `${m.id} at ${N}`;
			expectClose(got.p, bf.p[x + skip][N], `P ${what}`);
			expectClose(got.q, bf.q[x + skip][N], `1 − P ${what}`);
			expect(got.exact === 'zero', `zero ${what}`).toBe(bf.p[x + skip][N] === 0);
			expect(got.exact === 'one', `one ${what}`).toBe(bf.q[x + skip][N] === 0);
		}
	});
	for (const part of r.progress) {
		const want = bf.parts.find((x) => x.objectiveIndex === part.objectiveIndex)!;
		for (let N = 0; N <= maxN; N++) {
			const what = `${part.objectiveId} at ${N}`;
			part.steps.forEach((step, j) =>
				expectClose(betweenAt(step, N).p, want.steps[j][N], `step ${j} of ${what}`, 1e-10)
			);
			expectClose(probAt(part.finished[0], N).q, want.neither[N], `neither of ${what}`);
		}
	}
	const from = r.milestones[0].objectiveIndex;
	expect(r.progress.map((x) => x.objectiveIndex)).toEqual(
		bf.parts.map((x) => x.objectiveIndex).filter((i) => i > from || (skip === 0 && i === from))
	);
}
