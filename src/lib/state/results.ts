// Derived views of a PlanResult for the results panels and charts (PLAN.md §4.3). Pure functions
// of the engine output and a budget, so the budget line can be dragged without recomputing.
import {
	betweenAt,
	complement,
	fourStarName,
	given,
	givenCurve,
	GUARANTEED,
	exceeds,
	MAX_WEAPON_COPIES,
	mean,
	probAt,
	quantile,
	readAt,
	type Curve,
	type FourStarResult,
	type FourStarRole,
	type FourStarType,
	type MilestoneRef,
	type MilestoneResult,
	type PlanResult,
	type ProgressResult,
	type Prob
} from '#lib/engine/index.js';
import {
	fourStarColor,
	fourStarColors,
	milestoneColors,
	NONE_COLOR,
	type ModeColor
} from '../components/charts/palette.js';
import type { EngineUpdate } from '../worker/client.js';
import { objectiveTitle, type UiPlan } from './schema.js';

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
	/** Reached under the assumption (PLAN.md §2.12): the milestone assumed, or one it implies. */
	assumed?: boolean;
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

// -- "Furthest milestone reached" -----------------------------------------------------------------

/**
 * The plan's chain of milestones, each implying the one before: every copy of an objective with one
 * target, and the completion step of one with several (two weapons, a Chronicled card's items).
 * Their copies can come in any order, so they are not on the chain: `outcomesAt` puts "only A" and
 * "only B", or how many are finished, before the completion step.
 */
export function chain(result: PlanResult): MilestoneResult[] {
	const several = new Set(
		result.milestones.filter((m) => m.kind === 'complete').map((m) => m.objectiveIndex)
	);
	return result.milestones.filter((m) => !several.has(m.objectiveIndex) || m.kind === 'complete');
}

// -- A milestone assumed reached (PLAN.md §2.12) --------------------------------------------------

/** Chances within the same count given the milestone, or in pulls counted from it. */
export type AssumeMode = 'same' | 'after';

/** How a chain milestone is named across results, whatever its id. */
export const refOf = (m: MilestoneResult): MilestoneRef =>
	m.kind === 'complete'
		? { objectiveId: m.objectiveId }
		: { objectiveId: m.objectiveId, level: m.level };

export const sameRef = (a: MilestoneRef, b: MilestoneRef) =>
	a.objectiveId === b.objectiveId && a.level === b.level;

/**
 * The milestones after k on the chain: those it does not imply. Each implies k, and so does each
 * copy of their objectives with several targets.
 */
export function laterThan(result: PlanResult, k: MilestoneResult): MilestoneResult[] {
	return result.milestones.filter(
		(m) =>
			m.objectiveIndex > k.objectiveIndex ||
			(m.objectiveIndex === k.objectiveIndex && k.kind === 'copy' && m.copy > k.copy)
	);
}

/** The chain milestone `ref` names, when a milestone follows it; null otherwise. */
export function assumedIn(result: PlanResult, ref: MilestoneRef): MilestoneResult | null {
	const k = chain(result).find((m) => sameRef(refOf(m), ref));
	return k && laterThan(result, k).length ? k : null;
}

/** A milestone that can be assumed reached: on the chain, with a milestone after it. */
export const canAssume = (result: PlanResult, m: MilestoneResult) =>
	assumedIn(result, refOf(m))?.id === m.id;

export interface Assumption {
	/** The milestone assumed reached, as in the whole plan's result. */
	k: MilestoneResult;
	mode: AssumeMode;
	/** In 'after' mode, the curves after k (`computeAfter`). */
	rest: PlanResult | null;
}

/**
 * The chain as events each inside the one before: its milestones, with an objective's "at least
 * j + 1 targets finished" (with two, either) before its completion.
 */
function ladder(result: PlanResult): { curve: Curve; m?: MilestoneResult }[] {
	const progress = new Map(result.progress.map((x) => [x.objectiveIndex, x]));
	return chain(result).flatMap((m) => {
		const x = progress.get(m.objectiveIndex);
		return x ? [...x.finished.map((curve) => ({ curve })), { curve: m, m }] : [{ curve: m, m }];
	});
}

/** Per budget, whether the model has the events from k to a milestone each inside the one before. */
type Nested = (N: number) => boolean;

interface Nesting {
	/** For a milestone after k. */
	to: (j: MilestoneResult) => Nested;
	/** For every milestone after k, and the outcome bar's steps. */
	all: Nested;
}

const nestings = new WeakMap<PlanResult, Map<string, Nesting>>();

/**
 * Where the steps from k to each later milestone j lie each inside the one before (PLAN.md §2.12).
 * The path runs down the `ladder` to j; a copy of an objective with several targets leaves it
 * before the objective, as it need not mean any target is finished, and runs through its own
 * target's earlier copies. The copy that finishes a target is checked against "at least one
 * finished" too. Pull mode's curves are exact, so it always holds there; Starglitter mode's
 * approximations can break it (`exceeds`). Memoized per result and k.
 */
function nesting(result: PlanResult, k: MilestoneResult): Nesting {
	let byK = nestings.get(result);
	if (!byK) nestings.set(result, (byK = new Map()));
	let out = byK.get(k.id);
	if (out) return out;
	const yes = () => true;
	if (result.unit === 'pulls') out = { to: () => yes, all: yes };
	else {
		// Past every guarantee each chance is exact, and none exceeds another.
		const n = Math.max(...result.milestones.map((m) => m.guaranteedFrom)) + 1;
		/** Budgets where `x`, inside `above`, comes out above it, with those of `before`. */
		const broken = (x: Curve, above: Curve, before: Uint8Array) =>
			before.map((b, N) => b | +exceeds(probAt(x, N), probAt(above, N)));
		const rungs = ladder(result);
		const i0 = rungs.findIndex((r) => r.m?.id === k.id);
		// The rungs from k down to each, then the copies of each later objective with several targets.
		const byId = new Map<string, Uint8Array>();
		let path = new Uint8Array(n);
		const atRung = [path];
		for (let i = i0 + 1; i < rungs.length; i++) {
			path = broken(rungs[i].curve, rungs[i - 1].curve, path);
			atRung.push(path);
			if (rungs[i].m) byId.set(rungs[i].m!.id, path);
		}
		let every = path;
		for (const x of result.progress) {
			const e = rungs.findIndex((r) => r.curve === x.finished[0]);
			if (e <= i0) continue;
			const copiesOf = result.milestones.filter(
				(m) => m.objectiveIndex === x.objectiveIndex && m.kind === 'copy'
			);
			for (const t of new Set(copiesOf.map((m) => m.target))) {
				let above: Curve = rungs[e - 1].curve;
				let p = atRung[e - 1 - i0];
				const copies = copiesOf.filter((m) => m.target === t).sort((a, b) => a.copy - b.copy);
				copies.forEach((m, i) => {
					p = broken(m, above, p);
					// The copy that finishes the target is inside "at least one finished" too.
					if (i === copies.length - 1) {
						const viaFirst = broken(m, x.finished[0], atRung[e - i0]);
						p = p.map((b, N) => b | viaFirst[N]);
					}
					byId.set(m.id, p);
					every = every.map((b, N) => b | p[N]);
					above = m;
				});
			}
		}
		const holds = (bad: Uint8Array) => (N: number) => N >= n || !bad[N];
		out = { to: (j) => holds(byId.get(j.id)!), all: holds(every) };
	}
	byK.set(k.id, out);
	return out;
}

/**
 * The series under an assumption, colored as before: those it implies marked `assumed`, the later
 * ones as chances given k within the same count (`givenCurve`), or in pulls after it (`rest`).
 */
export function assumedSeries(result: PlanResult, series: Series[], a: Assumption): Series[] {
	const later = new Set(laterThan(result, a.k).map((m) => m.id));
	const rest = new Map(a.rest?.milestones.map((m) => [m.id, m]));
	return series.map((s) => {
		if (!later.has(s.m.id)) return { ...s, assumed: true };
		if (a.mode === 'same') {
			const nested = nesting(result, a.k).to(s.m);
			return { ...s, m: { ...s.m, ...givenCurve(s.m, a.k, nested) } };
		}
		const m = rest.get(s.m.id);
		if (!m) throw new Error(`No curve after ${a.k.id} for ${s.m.id}`);
		return { ...s, m };
	});
}

/**
 * The outcome bar's steps at N under an assumption: from k on, given k within N ('same'), or within
 * N pulls after k ('after'), the first step being k itself. Ids and colors are the milestones', as
 * in `outcomeSteps`. Given k, staying at k is 1 − P(the next step | k), so it keeps its exact
 * values. Null while k is impossible within N, and (Starglitter mode) unless every later milestone
 * reads given k there and every step from k on lies inside the one before (`nesting`).
 */
export function assumedOutcomeSteps(
	result: PlanResult,
	series: Series[],
	a: Assumption,
	N: number
): ReturnType<typeof outcomeSteps> | null {
	if (a.mode === 'after') return outcomeSteps(a.rest!, series, N, a.k);
	const kAt = probAt(a.k, N);
	if (kAt.exact === 'zero' || !nesting(result, a.k).all(N)) return null;
	const later = laterThan(result, a.k);
	if (later.some((j) => !given(probAt(j, N), kAt))) return null;
	const rungs = ladder(result);
	const next = given(probAt(rungs[rungs.findIndex((r) => r.m?.id === a.k.id) + 1].curve, N), kAt);
	if (!next) return null;
	const from = new Set([
		a.k.id,
		...later.map((m) => m.id),
		...result.progress
			.filter((x) => x.objectiveIndex > a.k.objectiveIndex)
			.flatMap((x) => x.steps.map((_, j) => countStepId(x, j)))
	]);
	const out = [];
	for (const step of outcomeSteps(result, series, N)) {
		if (!from.has(step.id)) continue;
		const prob = step.id === a.k.id ? complement(next) : given(step.prob, kAt);
		if (!prob) return null;
		out.push({ ...step, prob });
	}
	return out;
}

export interface OutcomeStep {
	/**
	 * null = no milestone reached. With only one of two targets finished, its last copy; null too
	 * for "j of N finished", which `count` then names.
	 */
	m: MilestoneResult | null;
	/** "j + 1 of N finished" of an objective with three or more targets: its id and color. */
	count?: { id: string; color: ModeColor };
	label: string;
	prob: Prob;
}

/** The id of step j of an objective's progress counted by targets finished: none is a milestone's. */
const countStepId = (x: ProgressResult, j: number) => `${x.objectiveId}#finished-${j + 1}`;

/**
 * P(the furthest milestone reached within N pulls is this one), for "nothing" and each chain step,
 * with an objective's targets finished part of the way as steps of their own: only one of two, or
 * how many of three or more. Neighbouring steps are differenced from whichever side is smaller
 * (p − p′ below ½, q′ − q above), and steps that are impossible by the exact support analysis are
 * exactly 0. For the curves after a milestone (PLAN.md §2.12), `base` is that milestone, which takes
 * the place of "nothing".
 */
export function outcomesAt(
	result: PlanResult,
	N: number,
	base: MilestoneResult | null = null
): OutcomeStep[] {
	const c = chain(result);
	if (!c.length) return [];
	const progress = new Map(result.progress.map((x) => [x.objectiveIndex, x]));
	const copiesOf = (x: ProgressResult) =>
		result.milestones.filter((m) => m.objectiveIndex === x.objectiveIndex && m.kind === 'copy');
	const targetsOf = (x: ProgressResult) => new Set(copiesOf(x).map((m) => m.target)).size;
	/** A target that isn't finished can have some of its copies, which the labels then allow for. */
	const partial = (x: ProgressResult) => copiesOf(x).length > targetsOf(x);
	const out: OutcomeStep[] = [];
	[base, ...c].forEach((m, i) => {
		const x = m && progress.get(m.objectiveIndex);
		if (x?.by === 'target') {
			x.steps.forEach((step, t) => {
				const done = copiesOf(x).findLast((y) => y.target === t)!;
				const label = `Only ${done.label}${partial(x) ? ' finished' : ''}`;
				out.push({ m: done, label, prob: betweenAt(step, N) });
			});
		} else if (x) {
			const n = targetsOf(x);
			const colors = milestoneColors(x.objectiveIndex, n);
			x.steps.forEach((step, j) =>
				out.push({
					m: null,
					count: { id: countStepId(x, j), color: colors[j] },
					label: `${j + 1} of ${n} ${x.of}s finished`,
					prob: betweenAt(step, N)
				})
			);
		}
		const here = i > 0 ? probAt(m!, N) : GUARANTEED;
		const next = c.at(i);
		if (!next) return out.push({ m, label: m!.label, prob: here });
		// The steps of an objective with several targets start with at least one finished.
		const targets = progress.get(next.objectiveIndex);
		const none =
			targets && partial(targets)
				? `${targetsOf(targets) === 2 ? 'neither' : 'no'} ${targets.of} finished`
				: null;
		const label = none
			? m
				? `${m.label}, ${none}`
				: none[0].toUpperCase() + none.slice(1)
			: (m?.label ?? 'No milestone yet');
		out.push({ m, label, prob: stopAt(here, probAt(targets?.finished[0] ?? next, N)) });
	});
	return out;
}

/** The outcome bar's steps for the objectives at N: ids and colors as their milestones'. */
export function outcomeSteps(
	result: PlanResult,
	series: Series[],
	N: number,
	base: MilestoneResult | null = null
) {
	const colorOf = new Map(series.map((s) => [s.m.id, s.color]));
	return outcomesAt(result, N, base).map((o) => ({
		id: o.count?.id ?? (o.m ? o.m.id : 'none'),
		label: o.label,
		color: o.count?.color ?? (o.m ? colorOf.get(o.m.id)! : NONE_COLOR),
		prob: o.prob
	}));
}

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

/**
 * A milestone's pulls needed. A capped curve (a 4★'s copies) has no mean, and no quantile it never
 * reaches: those are null.
 */
export interface PullsNeeded {
	possibleFrom: number;
	/** Or, for a capped curve, where it levels off: the plan's last guarantee. */
	guaranteedFrom: number;
	mean: number | null;
	/** Smallest N with P(reached within N) ≥ x, for x = 5%, 25%, 50%, 75%, 95%. */
	q05: number | null;
	q25: number | null;
	median: number | null;
	q75: number | null;
	q95: number | null;
}

/** Smallest N with P(reached within N) ≥ x; null if a capped curve never gets there. */
export function quantileOf(m: MilestoneResult, x: number): number | null {
	if (m.capped) {
		const end = m.guaranteedFrom;
		// The same side quantile() reads.
		if (x <= 0.5 ? m.cdf[end] < x : m.sf[end] > 1 - x) return null;
	}
	return quantile(m.cdf, m.sf, x);
}

export function pullsNeeded(m: MilestoneResult): PullsNeeded {
	return {
		possibleFrom: m.possibleFrom,
		guaranteedFrom: m.guaranteedFrom,
		mean: m.capped ? null : mean(m.pmf),
		q05: quantileOf(m, 0.05),
		q25: quantileOf(m, 0.25),
		median: quantileOf(m, 0.5),
		q75: quantileOf(m, 0.75),
		q95: quantileOf(m, 0.95)
	};
}

// -- Chart ranges ---------------------------------------------------------------------------------

/**
 * The x range: to the last guarantee, so every outcome and every Guaranteed marker is in view, and
 * far enough for the given pull counts (PLAN.md §4.3). Stopping at the 99.9th percentile saved
 * 2–3% of the width for one copy and about 10% for most plans.
 */
export function xMax(result: PlanResult, ...counts: (number | null)[]): number {
	const guaranteed = result.milestones.map((m) => m.guaranteedFrom);
	return Math.max(10, ...guaranteed, ...counts.map((n) => n ?? 0));
}

/**
 * Where a line through (N, value(N)) at each integer N first reaches `level`, searching N from
 * `from` to `to` (where it must have): the x on the segment that reaches it, so a mark there sits
 * on the drawn line. At the first integer that reaches it, a curve that jumps can be far above.
 */
export function crossing(value: (N: number) => number, from: number, to: number, level: number) {
	let N = from;
	while (N < to && value(N) < level) N++;
	const v0 = N > 0 ? value(N - 1) : level;
	return v0 >= level ? N : N - 1 + (level - v0) / (value(N) - v0);
}

/** P(reached exactly at pull N), from the milestone's pmf. */
export function pmfAt(m: MilestoneResult, N: number): number {
	const i = N - m.pmf.start;
	return i >= 0 && i < m.pmf.p.length ? m.pmf.p[i] : 0;
}

/**
 * `pmfAt` as a `Prob`, exact where the support analysis decides it. 0 outside the support, and on a
 * 4★ copy curve outside the pulls that can give a copy (`copyPulls`): past the objectives it is
 * counted on, the last pull of each being its 5★, as is the plan's last pull. 1 on a 5★ milestone's
 * only possible pull (a guaranteed 5★ at pity 89). A 5★ milestone's chance is above 0 on every pull
 * of its support; a copy's of 0 inside the spans may be exact (`mayBeZero`).
 */
export function pmfProbAt(m: MilestoneResult, N: number): Prob {
	const p = pmfAt(m, N);
	if (!m.capped && N === m.possibleFrom && N === m.guaranteedFrom)
		return { p: 1, q: 0, exact: 'one' };
	const end = m.capped ? m.guaranteedFrom - 1 : m.guaranteedFrom;
	const possible =
		N >= m.possibleFrom &&
		N <= end &&
		(!m.copyPulls || m.copyPulls.some((s) => s.from <= N && N <= s.to));
	return {
		p,
		q: 1 - p,
		exact: possible ? null : 'zero',
		...(m.floor && { floor: m.floor }),
		// Inside the spans the support analysis doesn't decide a copy's chance on one pull: a 0 may
		// be exact (that pull a forced 5★, say) or too small for a double.
		...(possible && m.copyPulls && p === 0 && { mayBeZero: true as const })
	};
}

// -- Table ----------------------------------------------------------------------------------------

export const CONFIDENCE = [0.5, 0.8, 0.9, 0.95, 0.99] as const;

export interface TableRow {
	m: MilestoneResult;
	atBudget: Prob | null;
	needed: PullsNeeded;
	/** Pulls needed for the chosen confidence; null if a capped curve never gets there. */
	atConfidence: number | null;
}

export function tableRows(
	milestones: MilestoneResult[],
	budget: number | null,
	confidence: number
): TableRow[] {
	return milestones.map((m) => ({
		m,
		atBudget: budget === null ? null : readAt(m, budget),
		needed: pullsNeeded(m),
		atConfidence: quantileOf(m, confidence)
	}));
}

/** A tracked 4★'s expected copies, as the panel and the table show them (PLAN.md §4.3). */
export interface FourStarRow {
	id: string;
	name: string;
	/**
	 * E[copies] within the pulls read at; null in Starglitter mode (the budget is in fates) or
	 * without a count to read at.
	 */
	within: number | null;
	/** By the plan's end; null until the first result for this 4★ arrives. */
	total: number | null;
	/** Plan-end copies from each objective it can come from, in plan order. */
	byObjective: { objectiveId: string; title: string; role: FourStarRole; total: number }[];
}

/**
 * A tracked 4★'s latest result, matched by id (a newer one may be pending). One counted for the
 * other type, before a type change's results arrive, is no result for it.
 */
const resultOf = (results: FourStarResult[] | null, f: UiPlan['fourStars'][number]) =>
	results?.find((x) => x.id === f.id && x.type === f.type) ?? null;

/** The plan's tracked 4★s with their latest results, matched by id (a newer one may be pending). */
export function fourStarRows(
	plan: UiPlan,
	results: FourStarResult[] | null,
	unit: Unit,
	at: number | null
): FourStarRow[] {
	const index = new Map(plan.objectives.map((o, i) => [o.id, i]));
	return plan.fourStars.map((f, j) => {
		const r = resultOf(results, f);
		const name = fourStarName(f.name, f.type, j);
		if (!r) return { id: f.id, name, within: null, total: null, byObjective: [] };
		return {
			id: f.id,
			name,
			within: unit === 'pulls' && at !== null ? copiesAt(r, at) : null,
			total: r.total,
			byObjective: r.byObjective.flatMap((b) => {
				const i = index.get(b.objectiveId);
				if (i === undefined || b.role === 'none') return [];
				return [{ ...b, title: objectiveTitle(plan.objectives[i], i) }];
			})
		};
	});
}

/** E[copies within N pulls]; flat at the plan-end total past the plan's last guarantee. */
export function copiesAt(r: FourStarResult, N: number): number {
	return r.expected[Math.min(Math.max(0, Math.floor(N)), r.expected.length - 1)];
}

// -- Tracked 4★s' copy counts (PLAN.md §2.11) -----------------------------------------------------

/** The constellation k copies of a 4★ character reach, or a 4★ weapon's copies. */
export const copyLabel = (name: string, type: FourStarType, k: number) =>
	type === 'character' ? `${name} C${k - 1}` : `${name} ×${k}`;

/**
 * The copies whose chance is shown, of the 1 … cap counted: each up to C6 or R5, then, for a weapon
 * counted further, every fifth (another R5) and the last.
 */
export function shownCopies(type: FourStarType, cap: number): number[] {
	const all = Array.from({ length: cap }, (_, i) => i + 1);
	return type === 'character'
		? all
		: all.filter((k) => k <= MAX_WEAPON_COPIES || k % MAX_WEAPON_COPIES === 0 || k === cap);
}

/** A copy milestone's id: `4★:<item>:<k>`, never an objective's. */
export const copyId = (itemId: string, k: number) => `4★:${itemId}:${k}`;

/**
 * A counted 4★'s milestones "at least k copies", k in `shownCopies`, as curves over the pulls that
 * level off where the plan's pulls end (`capped`). Each N's cdf sums the counts from k up and its sf
 * those below k; the pmf, the chance the k-th copy comes on pull N, is the engine's `gain` at k − 1.
 * All three are sums of non-negative terms, none a difference. Milestones the plan can't reach are
 * left out.
 */
export function copyMilestones(
	r: FourStarResult,
	name: string,
	type: FourStarType,
	index: number
): MilestoneResult[] {
	const { dist, gain } = r;
	if (!dist || !gain) return [];
	const C = r.cap + 1;
	const last = dist.length / C - 1;
	const out: MilestoneResult[] = [];
	for (const k of shownCopies(type, r.cap)) {
		const cdf = new Float64Array(last + 1);
		const sf = new Float64Array(last + 1);
		for (let N = 0; N <= last; N++) {
			let below = 0;
			let from = 0;
			for (let c = 0; c < C; c++) {
				if (c < k) below += dist[N * C + c];
				else from += dist[N * C + c];
			}
			cdf[N] = from;
			sf[N] = below;
		}
		let possibleFrom = 0;
		while (possibleFrom <= last && cdf[possibleFrom] === 0) possibleFrom++;
		if (possibleFrom > last) continue;
		const p = new Float64Array(last + 1 - possibleFrom);
		for (let N = possibleFrom; N <= last; N++) p[N - possibleFrom] = gain[N * C + k - 1];
		out.push({
			id: copyId(r.id, k),
			objectiveId: r.id,
			objectiveIndex: index,
			label: copyLabel(name, type, k),
			kind: 'copy',
			copy: k,
			level: type === 'character' ? k - 1 : k,
			possibleFrom,
			guaranteedFrom: last,
			capped: true,
			cdf,
			sf,
			pmf: { start: possibleFrom, p },
			copyPulls: r.copyPulls
		});
	}
	return out;
}

/** A tracked 4★ with its latest results, matched by id (newer ones may be pending). */
export interface FourStarItem {
	id: string;
	name: string;
	type: FourStarType;
	/** Its place in the list, which picks its hue. */
	index: number;
	color: ModeColor;
	/** Null until the first result for it arrives. */
	r: FourStarResult | null;
	/** Its copy milestones, each with a ramp color; null until counted. */
	series: Series[] | null;
}

/** The plan's tracked 4★s, in list order. */
export function fourStarItems(plan: UiPlan, results: FourStarResult[] | null): FourStarItem[] {
	return plan.fourStars.map((f, j) => {
		const r = resultOf(results, f);
		const name = fourStarName(f.name, f.type, j);
		const item = { id: f.id, name, type: f.type, index: j, color: fourStarColor(j), r };
		if (!r?.dist) return { ...item, series: null };
		const shown = shownCopies(f.type, r.cap);
		const colors = fourStarColors(j, shown.length);
		const series = copyMilestones(r, name, f.type, j).map((m) => {
			const step = shown.indexOf(m.copy);
			return { m, color: colors[step], step };
		});
		return { ...item, series };
	});
}

/** An outcome's label: its constellation, or the weapon copies it spans ("×4", "×5–9", "×15+"). */
function outcomeLabel(item: FourStarItem, k: number, next: number | undefined): string {
	const label = copyLabel(item.name, item.type, k);
	if (item.type === 'character' || next === k + 1) return label;
	return next === undefined ? `${label}+` : `${label}–${next - 1}`;
}

/**
 * Where a tracked 4★ ends up within N pulls: no copies, or a copy milestone and not the next, which
 * is an exact count except where milestones skip some (`shownCopies`); the last means cap or more.
 * Read straight off the counts, with q the sum of the others; a chance of exactly 0 is impossible
 * and one of exactly 1 certain, as the DP adds only positive terms. Step ids are the copy
 * milestones', so highlights match.
 */
export function copyOutcomesAt(item: FourStarItem, N: number) {
	const r = item.r;
	if (!r?.dist) return [];
	const C = r.cap + 1;
	const last = r.dist.length / C - 1;
	const at = Math.min(Math.max(0, N), last) * C;
	const shown = shownCopies(item.type, r.cap);
	const starts = [0, ...shown];
	const colors = fourStarColors(item.index, shown.length);
	const steps = starts.map((k, i) =>
		r.dist!.subarray(at + k, at + (starts[i + 1] ?? C)).reduce((a, x) => a + x, 0)
	);
	return steps.map((p, i) => {
		let q = 0;
		steps.forEach((x, j) => j !== i && (q += x));
		const prob: Prob = { p, q, exact: p === 0 ? 'zero' : q === 0 ? 'one' : null };
		const k = starts[i];
		return {
			id: k ? copyId(item.id, k) : `4★:${item.id}:none`,
			label: k ? outcomeLabel(item, k, starts[i + 1]) : 'No copies',
			color: k ? colors[i - 1] : NONE_COLOR,
			prob
		};
	});
}

/**
 * Whether the 4★ results on screen are a previous input's, and why the latest input's 4★ part
 * failed. From an edit on, while its plan is queued or computing (`computing`), the 4★ results are
 * pending, and an earlier failure is no longer this input's to report.
 */
export function fourStarStatus(
	engine: Pick<EngineUpdate, 'fourStarsPending' | 'countsPending' | 'fourStarsError'> | null,
	computing: boolean
): { pending: boolean; error: string | null } {
	if (computing) return { pending: true, error: null };
	return {
		pending: !!engine && (engine.fourStarsPending || engine.countsPending),
		error: engine?.fourStarsError ?? null
	};
}

/**
 * What a tracked 4★'s panel says in place of its milestones, or null when it shows them. While newer
 * results are on their way, an empty set of milestones is a previous input's, so it says the copies
 * are being counted rather than that there can be none.
 */
export function copyNote(
	item: FourStarItem,
	row: FourStarRow,
	pending: boolean,
	error: string | null
): string | null {
	if (item.series === null) return row.total !== null && !error ? 'Counting copies…' : null;
	if (item.series.length) return null;
	return pending ? 'Counting copies…' : 'The plan’s pulls can’t give a copy.';
}

/** A compute time: whole milliseconds, or seconds from one up. */
export const formatMs = (ms: number) =>
	ms < 1000 ? `${Math.min(999, Math.round(ms))} ms` : `${(ms / 1000).toFixed(1)} s`;

/** Expected copies: two decimals, two significant figures below 0.1. */
export function formatCopies(x: number): string {
	if (x <= 0) return '0';
	if (x < 1e-4) return '< 0.0001';
	return x < 0.1 ? x.toPrecision(2) : x.toFixed(2);
}
