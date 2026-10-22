// Derived views of a PlanResult for the results panels and charts (PLAN.md §4.3). Pure functions
// of the engine output and a budget, so the budget line can be dragged without recomputing.
import {
	mean,
	probAt,
	quantile,
	type MilestoneResult,
	type PlanResult,
	type Prob
} from '#lib/engine/index.js';
import { milestoneColors, type ModeColor } from '../components/charts/palette.js';

export type Unit = PlanResult['unit'];

/** Words for a budget unit: pulls, or fates in Starglitter mode. */
export const unitWords = (unit: Unit) =>
	unit === 'fates'
		? { one: 'fate', many: 'fates', title: 'Fates' }
		: { one: 'pull', many: 'pulls', title: 'Pulls' };

/** Milestones of one objective, in order, each with its ramp color. */
export interface Series {
	m: MilestoneResult;
	color: ModeColor;
	/** Index among its objective's milestones. */
	step: number;
}

export function seriesOf(result: PlanResult): Series[] {
	const count = new Map<number, number>();
	for (const m of result.milestones)
		count.set(m.objectiveIndex, (count.get(m.objectiveIndex) ?? 0) + 1);
	const seen = new Map<number, number>();
	return result.milestones.map((m) => {
		const step = seen.get(m.objectiveIndex) ?? 0;
		seen.set(m.objectiveIndex, step + 1);
		const colors = milestoneColors(m.objectiveIndex, count.get(m.objectiveIndex)!);
		return { m, color: colors[step], step };
	});
}

// -- "Where you'll end up" ------------------------------------------------------------------------

/**
 * The plan's chain of milestones, each implying the one before: every character copy, every copy
 * of a single-weapon objective, and the completion step of a two-weapon objective (its A and B
 * copies can come in either order, so they are not on the chain).
 */
export function chain(result: PlanResult): MilestoneResult[] {
	const twoWeapon = new Set(
		result.milestones.filter((m) => m.kind === 'complete').map((m) => m.objectiveIndex)
	);
	return result.milestones.filter((m) => !twoWeapon.has(m.objectiveIndex) || m.kind === 'complete');
}

export interface OutcomeStep {
	/** null = no milestone reached. */
	m: MilestoneResult | null;
	prob: Prob;
}

/**
 * P(the furthest milestone reached within N pulls is this one), for "nothing" and each chain step.
 * Neighbouring steps are differenced from whichever side is smaller (p − p′ below ½, q′ − q above),
 * and steps that are impossible by the exact support analysis are exactly 0.
 */
export function outcomesAt(result: PlanResult, N: number): OutcomeStep[] {
	const c = chain(result);
	if (!c.length) return [];
	const out: OutcomeStep[] = [{ m: null, prob: flip(probAt(c[0], N)) }];
	c.forEach((m, i) => {
		const here = probAt(m, N);
		const next = i + 1 < c.length ? probAt(c[i + 1], N) : null;
		out.push({ m, prob: next ? stopAt(here, next) : here });
	});
	return out;
}

const flip = (x: Prob): Prob => ({
	p: x.q,
	q: x.p,
	exact: x.exact === 'zero' ? 'one' : x.exact === 'one' ? 'zero' : null,
	...(x.floor && { floor: x.floor })
});

/** P(reach this, not the next) from P(reach this) and P(reach next), next ⊂ this. */
function stopAt(here: Prob, next: Prob): Prob {
	if (here.exact === 'zero' || next.exact === 'one') return { p: 0, q: 1, exact: 'zero' };
	if (here.exact === 'one' && next.exact === 'zero') return { p: 1, q: 0, exact: 'one' };
	// p = here.p − next.p = next.q − here.q, differenced on the smaller side; q = here.q + next.p is a
	// sum of non-negative terms.
	const p = here.p <= 0.5 ? here.p - next.p : next.q - here.q;
	// Unresolved parts of both sides can add up (Starglitter mode).
	const floor = (here.floor ?? 0) + (next.floor ?? 0);
	return { p: Math.max(0, p), q: here.q + next.p, exact: null, ...(floor && { floor }) };
}

// -- Pulls needed ---------------------------------------------------------------------------------

export interface PullsNeeded {
	possibleFrom: number;
	guaranteedFrom: number;
	mean: number;
	/** Smallest N with P(reached within N) ≥ x, for x = 5%, 25%, 50%, 75%, 95%. */
	q05: number;
	q25: number;
	median: number;
	q75: number;
	q95: number;
}

export const quantileOf = (m: MilestoneResult, x: number) => quantile(m.cdf, m.sf, x);

export function pullsNeeded(m: MilestoneResult): PullsNeeded {
	return {
		possibleFrom: m.possibleFrom,
		guaranteedFrom: m.guaranteedFrom,
		mean: mean(m.pmf),
		q05: quantileOf(m, 0.05),
		q25: quantileOf(m, 0.25),
		median: quantileOf(m, 0.5),
		q75: quantileOf(m, 0.75),
		q95: quantileOf(m, 0.95)
	};
}

// -- Chart ranges ---------------------------------------------------------------------------------

const niceCeil = (x: number) => {
	const step = x <= 100 ? 10 : x <= 500 ? 25 : x <= 1000 ? 50 : 100;
	return Math.ceil(x / step) * step;
};

/**
 * Default x range: to about the 99.9th percentile of the furthest milestone, or 1.25× the budget,
 * whichever is larger (PLAN.md §4.3); `full` runs to the last guarantee.
 */
export function xMax(result: PlanResult, budget: number | null, full: boolean): number {
	const ms = result.milestones;
	if (!ms.length) return niceCeil(Math.max(10, (budget ?? 0) * 1.25));
	const guaranteed = Math.max(...ms.map((m) => m.guaranteedFrom));
	if (full) return Math.max(guaranteed, budget ?? 0);
	const q999 = Math.max(...ms.map((m) => quantileOf(m, 0.999)));
	return Math.max(10, niceCeil(Math.max(q999, (budget ?? 0) * 1.25)));
}

/** P(reached exactly at pull N), from the milestone's pmf. */
export function pmfAt(m: MilestoneResult, N: number): number {
	const i = N - m.pmf.start;
	return i >= 0 && i < m.pmf.p.length ? m.pmf.p[i] : 0;
}

// -- Table ----------------------------------------------------------------------------------------

export const CONFIDENCE = [0.5, 0.8, 0.9, 0.95, 0.99] as const;

export interface TableRow {
	m: MilestoneResult;
	atBudget: Prob | null;
	needed: PullsNeeded;
	/** Pulls needed for the chosen confidence. */
	atConfidence: number;
}

export function tableRows(
	milestones: MilestoneResult[],
	budget: number | null,
	confidence: number
): TableRow[] {
	return milestones.map((m) => ({
		m,
		atBudget: budget === null ? null : probAt(m, budget),
		needed: pullsNeeded(m),
		atConfidence: quantileOf(m, confidence)
	}));
}
