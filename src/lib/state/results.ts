// Derived views of a PlanResult for the results panels and charts (PLAN.md §4.3). Pure functions
// of the engine output and a budget, so the budget line can be dragged without recomputing.
import {
	betweenAt,
	complement,
	curveEnd,
	formatProb,
	fourStarName,
	given,
	givenCurve,
	GUARANTEED,
	exceeds,
	MAX_WEAPON_COPIES,
	mean,
	movesDigits,
	probAt,
	probByEnd,
	quantile,
	readAt,
	type Curve,
	type FourStarResult,
	type FourStarRole,
	type FourStarType,
	type MilestoneRef,
	type MilestoneResult,
	type PlanResult,
	type Precision,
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
import { objectiveTitle, type UiFourStar, type UiPlan } from './schema.js';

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

/**
 * A 4★ target's copies take the 4★'s hue, as on the 4★ tab, by its place in `fourStars`; the rest of
 * a card, its completion included, the card's.
 */
export function seriesOf(
	result: PlanResult,
	fourStars: readonly Pick<UiFourStar, 'id'>[] = []
): Series[] {
	const ramp = (m: MilestoneResult) => `${m.objectiveIndex}|${m.fourStar ?? ''}`;
	const count = new Map<string, number>();
	for (const m of result.milestones) count.set(ramp(m), (count.get(ramp(m)) ?? 0) + 1);
	const place = new Map(fourStars.map((f, j) => [f.id, j]));
	const seen = new Map<string, number>();
	const steps = new Map<number, number>();
	return result.milestones.map((m) => {
		const at = seen.get(ramp(m)) ?? 0;
		seen.set(ramp(m), at + 1);
		const step = steps.get(m.objectiveIndex) ?? 0;
		steps.set(m.objectiveIndex, step + 1);
		const n = count.get(ramp(m))!;
		const colors =
			m.fourStar === undefined
				? milestoneColors(m.objectiveIndex, n)
				: fourStarColors(place.get(m.fourStar) ?? 0, n);
		return { m, color: colors[at], step };
	});
}

/**
 * The result with its 4★ targets' milestones under the 4★s' names, which the engine isn't given
 * (renaming one computes nothing): their copies, and the completion of a card with any, whose own
 * label names only its 5★s. A 4★ no longer in the plan, while a newer result is on its way, keeps the
 * engine's stand-in.
 */
export function named(result: PlanResult, fourStars: readonly UiFourStar[]): PlanResult {
	if (!result.milestones.some((m) => m.fourStar || m.fourStars)) return result;
	const names = new Map(fourStars.map((f, j) => [f.id, fourStarName(f.name, f.type, j)]));
	const label = (m: MilestoneResult) => {
		if (m.fourStars)
			return [m.label, ...m.fourStars.map((id) => names.get(id) ?? '4★')]
				.filter(Boolean)
				.join(' + ');
		const name = m.fourStar && names.get(m.fourStar);
		// The stand-in's level, after its last space.
		return name ? name + m.label.slice(m.label.lastIndexOf(' ')) : m.label;
	};
	return { ...result, milestones: result.milestones.map((m) => ({ ...m, label: label(m) })) };
}

// -- "Furthest milestone reached" -----------------------------------------------------------------

/**
 * The plan's chain of milestones, each implying the one before: every copy of an objective with one
 * target, and the completion step of one with several (two weapons, a Chronicled card's items, 4★
 * targets beside its 5★s).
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
		: { objectiveId: m.objectiveId, level: m.level, ...(m.fourStar && { fourStar: m.fourStar }) };

export const sameRef = (a: MilestoneRef, b: MilestoneRef) =>
	a.objectiveId === b.objectiveId && a.level === b.level && a.fourStar === b.fourStar;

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
	 * for a step of several milestones, which `count` then names.
	 */
	m: MilestoneResult | null;
	/**
	 * "j + 1 of N finished" of an objective with three or more targets, or only a card's 5★s or only
	 * its 4★ targets when there are several: the step's id, and its color or whose it takes.
	 */
	count?: { id: string; color?: ModeColor; like?: MilestoneResult };
	label: string;
	prob: Prob;
}

/** The id of step j of an objective's progress counted by targets finished: none is a milestone's. */
const countStepId = (x: ProgressResult, j: number) => `${x.objectiveId}#finished-${j + 1}`;

/**
 * P(the furthest milestone reached within N pulls is this one), for "nothing" and each chain step,
 * with an objective's targets finished part of the way as steps of their own: only one of two, how
 * many of three or more, or on a card with 5★s and 4★ targets only one kind. Neighbouring steps are differenced from whichever side is smaller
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
	/** What finishes one by one: each target's last copy, or both kinds' together. */
	const partsOf = (x: ProgressResult): MilestoneResult[][] => {
		const last = new Map(copiesOf(x).map((m) => [m.fourStar ?? m.target ?? '', m]));
		const targets = [...last.values()];
		return x.by === 'part'
			? [targets.filter((m) => !m.fourStar), targets.filter((m) => m.fourStar)]
			: targets.map((m) => [m]);
	};
	const labelOf = (part: MilestoneResult[]) =>
		part.length === 1 ? part[0].label : part[0].fourStar ? 'the 4★s' : 'the 5★s';
	const noun = (x: ProgressResult) => (copiesOf(x).every((m) => m.fourStar) ? '4★' : x.of);
	/** One that isn't finished can have some of its copies, which the labels then allow for. */
	const partial = (x: ProgressResult) => copiesOf(x).length > partsOf(x).length;
	/** Nothing finished of an objective with several, some copies of which may be there. */
	const noneOf = (x: ProgressResult) => {
		const parts = partsOf(x);
		if (x.by === 'part') return `neither ${labelOf(parts[0])} nor ${labelOf(parts[1])}`;
		return `${parts.length === 2 ? 'neither' : 'no'} ${noun(x)} finished`;
	};
	const out: OutcomeStep[] = [];
	[base, ...c].forEach((m, i) => {
		const x = m && progress.get(m.objectiveIndex);
		if (x?.by === 'count') {
			const n = partsOf(x).length;
			const colors = milestoneColors(x.objectiveIndex, n);
			x.steps.forEach((step, j) =>
				out.push({
					m: null,
					count: { id: countStepId(x, j), color: colors[j] },
					label: `${j + 1} of ${n} ${noun(x)}s finished`,
					prob: betweenAt(step, N)
				})
			);
		} else if (x) {
			const parts = partsOf(x);
			x.steps.forEach((step, t) => {
				const part = parts[t];
				const last = part.at(-1)!;
				out.push({
					...(part.length === 1
						? { m: last }
						: { m: null, count: { id: countStepId(x, t), like: last } }),
					label: `Only ${labelOf(part)}${partial(x) ? ' finished' : ''}`,
					prob: betweenAt(step, N)
				});
			});
		}
		const here = i > 0 ? probAt(m!, N) : GUARANTEED;
		const next = c.at(i);
		if (!next) return out.push({ m, label: m!.label, prob: here });
		// The steps of an objective with several targets start with at least one finished.
		const targets = progress.get(next.objectiveIndex);
		const none = targets && partial(targets) ? noneOf(targets) : null;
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
	return outcomesAt(result, N, base).map((o) => {
		const like = o.count?.like ?? o.m;
		return {
			id: o.count?.id ?? (o.m ? o.m.id : 'none'),
			label: o.label,
			color: o.count?.color ?? (like ? colorOf.get(like.id)! : NONE_COLOR),
			prob: o.prob
		};
	});
}

/** P(reach this, not the next) from P(reach this) and P(reach next), next ⊂ this. */
function stopAt(here: Prob, next: Prob): Prob {
	if (here.exact === 'zero' || next.exact === 'one') return { p: 0, q: 1, exact: 'zero' };
	if (here.exact === 'one' && next.exact === 'zero') return { p: 1, q: 0, exact: 'one' };
	// Past where the next one's curve is worked out to: no more than is still short of it.
	if (next.bound) return { p: next.q, q: next.p, exact: null, bound: 'below' };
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
 * reaches: those are null. So are those past where a curve without a guarantee is worked out to.
 */
export interface PullsNeeded {
	possibleFrom: number;
	/**
	 * Or, for a capped curve, where it levels off: the plan's last guarantee. Infinity from a 4★
	 * target on, which nothing guarantees, and for a capped curve with a target in the plan.
	 */
	guaranteedFrom: number;
	/** Where its range is drawn to: the guarantee, or without one `mostlyBy`. */
	drawnTo: number;
	mean: number | null;
	/** Smallest N with P(reached within N) ≥ x, for x = 5%, 25%, 50%, 75%, 95%. */
	q05: number | null;
	q25: number | null;
	median: number | null;
	q75: number | null;
	q95: number | null;
}

/** A mean leaves out less than a pull for every this many, or it isn't given. */
const MEAN_TAIL = 1e-9;

/**
 * Smallest N with P(reached within N) ≥ x; null if a capped curve never gets there, or one without a
 * guarantee not within the counts it is worked out to.
 */
export function quantileOf(m: MilestoneResult, x: number): number | null {
	if (m.capped || m.guaranteedFrom === Infinity) {
		const end = curveEnd(m);
		// The same side quantile() reads.
		if (x <= 0.5 ? m.cdf[end] < x : m.sf[end] > 1 - x) return null;
	}
	return quantile(m.cdf, m.sf, x);
}

/**
 * Where a curve without a guarantee is drawn to: 99.9%, or its last count if that is short of it.
 */
export const mostlyBy = (m: MilestoneResult) => quantileOf(m, 0.999) ?? curveEnd(m);

/**
 * `n`, the count from `quantileOf` for a chance x, as text. Null reads "—" on a capped curve that
 * never gets there (`neverReaches`), and otherwise as past the last count worked out.
 */
export const neededText = (m: MilestoneResult, x: number, n = quantileOf(m, x)) =>
	n !== null
		? n.toLocaleString('en-US')
		: neverReaches(m, x)
			? '—'
			: `> ${curveEnd(m).toLocaleString('en-US')}`;

/**
 * Whether the plan's pulls never give `m` a chance of x: not by the last count, nor with everything
 * still pulling there, unless a target needs the copy.
 */
export const neverReaches = (m: MilestoneResult, x: number) =>
	!!m.capped && !m.certain && m.cdf[curveEnd(m)] + (m.open ?? 0) < x;

/** "Guaranteed from" as text, and why it never is. */
export const guaranteedText = (n: number) => (n === Infinity ? 'Never' : n.toLocaleString('en-US'));
export const NEVER_WHY = 'No number of pulls guarantees one given 4★.';

export function pullsNeeded(m: MilestoneResult): PullsNeeded {
	const never = m.guaranteedFrom === Infinity;
	return {
		possibleFrom: m.possibleFrom,
		guaranteedFrom: m.guaranteedFrom,
		drawnTo: never ? mostlyBy(m) : m.guaranteedFrom,
		mean: m.capped || (never && m.sf[curveEnd(m)] > MEAN_TAIL) ? null : mean(m.pmf),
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
 * 2–3% of the width for one copy and about 10% for most plans. A curve without a guarantee has
 * nothing else to stop at (`mostlyBy`).
 */
export function xMax(result: PlanResult, ...counts: (number | null)[]): number {
	const guaranteed = result.milestones.map((m) =>
		m.guaranteedFrom === Infinity ? mostlyBy(m) : m.guaranteedFrom
	);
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
	// Past where a curve without a guarantee is worked out to: no more than was still to come there.
	if (m.guaranteedFrom === Infinity && N > curveEnd(m)) {
		const left = m.open ?? m.sf[curveEnd(m)];
		return { p: left, q: 1 - left, exact: null, bound: 'below' };
	}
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
	/** `within` is a lower bound: read past the last count of a plan that can still be pulling there. */
	withinOver?: true;
	/** By the plan's end; null until the first result for this 4★ arrives. */
	total: number | null;
	/** `total` is a lower bound, for the same reason. */
	totalOver?: true;
	/** Plan-end copies from each objective it can come from, in plan order; `over` for a lower bound. */
	byObjective: {
		objectiveId: string;
		title: string;
		role: FourStarRole;
		total: number;
		over?: true;
	}[];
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
		const read = unit === 'pulls' && at !== null;
		// None by the last count is none at all: the 4★ can't drop on what the plan pulls.
		const over = r.total > 0 && movesDigits(r.tail);
		return {
			id: f.id,
			name,
			within: read ? copiesAt(r, at) : null,
			...(read && over && at > r.expected.length - 1 && { withinOver: true as const }),
			total: r.total,
			...(over && { totalOver: true as const }),
			byObjective: r.byObjective.flatMap(({ objectiveId, role, total, tail }) => {
				const i = index.get(objectiveId);
				if (i === undefined || role === 'none') return [];
				const title = objectiveTitle(plan.objectives[i], i, plan.fourStars);
				const more = total > 0 && movesDigits(tail);
				return [{ objectiveId, title, role, total, ...(more && { over: true as const }) }];
			})
		};
	});
}

/** E[copies within N pulls]; flat at the plan-end total past the plan's last guarantee. */
export function copiesAt(r: FourStarResult, N: number): number {
	return r.expected[Math.min(Math.max(0, Math.floor(N)), r.expected.length - 1)];
}

// -- Tracked 4★s' copy counts (PLAN.md §2.11) -----------------------------------------------------

/** The constellation k copies of a 4★ character at level `owned` reach, or a 4★ weapon's copies. */
export const copyLabel = (name: string, type: FourStarType, k: number, owned = -1) =>
	type === 'character' ? `${name} C${owned + k}` : `${name} ×${k}`;

/** A 4★ character's level before the plan, which its target says; without one, not owned. */
export const ownedLevel = ({ type, goal }: Pick<UiFourStar, 'type' | 'goal'>) =>
	type === 'character' && goal ? Math.min(5, Math.max(-1, Math.trunc(goal.current))) : -1;

/**
 * The copies whose chance is shown, of the 1 … cap counted: each up to C6 (from `owned`) or R5, then,
 * for a weapon counted further, every fifth (another R5) and the last.
 */
export function shownCopies(type: FourStarType, cap: number, owned = -1): number[] {
	const all = Array.from({ length: cap }, (_, i) => i + 1);
	return type === 'character'
		? all.filter((k) => owned + k <= 6)
		: all.filter((k) => k <= MAX_WEAPON_COPIES || k % MAX_WEAPON_COPIES === 0 || k === cap);
}

/** A copy milestone's id: `4★:<item>:<k>`, never an objective's. */
export const copyId = (itemId: string, k: number) => `4★:${itemId}:${k}`;

/**
 * A counted 4★'s milestones "at least k copies", k in `shownCopies`, as curves over the pulls that
 * level off where the plan's pulls end (`capped`). Each N's cdf sums the counts from k up and its sf
 * those below k; the pmf, the chance the k-th copy comes on pull N, is the engine's `gain` at k − 1.
 * All three are sums of non-negative terms, none a difference. Milestones the plan can't reach are
 * left out. With a 4★ target in the plan its pulls have no last one, so the curves are `open`.
 */
export function copyMilestones(
	r: FourStarResult,
	name: string,
	type: FourStarType,
	index: number,
	owned = -1
): MilestoneResult[] {
	const { dist, gain } = r;
	if (!dist || !gain) return [];
	const C = r.cap + 1;
	const last = dist.length / C - 1;
	const out: MilestoneResult[] = [];
	for (const k of shownCopies(type, r.cap, owned)) {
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
			label: copyLabel(name, type, k, owned),
			kind: 'copy',
			copy: k,
			level: type === 'character' ? owned + k : k,
			possibleFrom,
			guaranteedFrom: r.tail === undefined ? last : Infinity,
			capped: true,
			...(r.tail !== undefined && { open: r.tail, certain: k <= (r.needed ?? 0) }),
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
	/** `ownedLevel`: what its copies are counted from. */
	owned: number;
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
		const owned = ownedLevel(f);
		const item = { id: f.id, name, type: f.type, index: j, color: fourStarColor(j), owned, r };
		if (!r?.dist) return { ...item, series: null };
		const shown = shownCopies(f.type, r.cap, owned);
		const colors = fourStarColors(j, shown.length);
		const series = copyMilestones(r, name, f.type, j, owned).map((m) => {
			const step = shown.indexOf(m.copy);
			return { m, color: colors[step], step };
		});
		return { ...item, series };
	});
}

/** An outcome's label: its constellation, or the weapon copies it spans ("×4", "×5–9", "×15+"). */
function outcomeLabel(item: FourStarItem, k: number, next: number | undefined): string {
	const label = copyLabel(item.name, item.type, k, item.owned);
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
	/**
	 * Past the last count, the paths still pulling there can have moved on to more copies, but not to
	 * a number none has had by then: the plan's stop, or its cards, rule that out.
	 */
	const open = N > last && movesDigits(r.tail) ? r.tail! : 0;
	const shown = shownCopies(item.type, r.cap, item.owned);
	const starts = [0, ...shown];
	const colors = fourStarColors(item.index, shown.length);
	const steps = starts.map((k, i) =>
		r.dist!.subarray(at + k, at + (starts[i + 1] ?? C)).reduce((a, x) => a + x, 0)
	);
	return steps.map((p, i) => {
		let q = 0;
		steps.forEach((x, j) => j !== i && (q += x));
		let prob: Prob = { p, q, exact: p === 0 ? 'zero' : q === 0 ? 'one' : null };
		if (!open || prob.exact) {
			// As counted.
		} else if (i === steps.length - 1) prob = { p, q, exact: null, bound: 'above' };
		else {
			const most = i ? Math.min(1, p + open) : p;
			prob = { p: most, q: 1 - most, exact: null, bound: 'below' };
		}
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
	if (item.r?.uncounted)
		return 'With this plan’s 4★ targets the chance of each copy would take too long to work out: only the average is shown.';
	if (item.series === null) return row.total !== null && !error ? 'Counting copies…' : null;
	if (item.series.length) return null;
	return pending ? 'Counting copies…' : 'The plan’s pulls can’t give a copy.';
}

/** A copy milestone's chance by the plan's end, which one a 4★ target needs is certain to reach. */
export const planEndText = (m: MilestoneResult, precision: Precision): string =>
	formatProb(probByEnd(m), precision).text;

/** A compute time: whole milliseconds, or seconds from one up. */
export const formatMs = (ms: number) =>
	ms < 1000 ? `${Math.min(999, Math.round(ms))} ms` : `${(ms / 1000).toFixed(1)} s`;

/**
 * Expected copies: two decimals, two significant figures below 0.1. A lower bound (`over`) is rounded
 * down, so that the text stays true.
 */
export function formatCopies(x: number, over = false): string {
	if (over) {
		if (x < 1e-4) return '> 0';
		const d = x < 0.1 ? 1 - Math.floor(Math.log10(x)) : 2;
		return `> ${(Math.floor(x * 10 ** d) / 10 ** d).toFixed(d)}`;
	}
	if (x <= 0) return '0';
	if (x < 1e-4) return '< 0.0001';
	return x < 0.1 ? x.toPrecision(2) : x.toFixed(2);
}
