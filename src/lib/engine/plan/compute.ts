// computePlan(input) → PlanResult. Objectives run in plan order; for each one the composer and the
// exact support analysis advance together. Two-weapon objectives and Chronicled cards with several
// targets follow the fixed min-E policy (PLAN.md §2.4, §1.7), whose first move and rules the result
// describes.
//
// In Starglitter mode the curves come from the cost-domain composer (cost.ts) and its support walk
// (support-sg.ts), in fates.
//
// computeAfter(input, ref) gives the curves after a chain milestone, in pulls counted from it
// (after.ts, PLAN.md §2.12).
import { FFT_FLOOR } from '../dist/cost';
import { cumulative, DistAccumulator, end, total, type Dist } from '../dist/pmf';
import type { Between } from '../dist/prob';
import { MODEL_VERSION } from '../model/params';
import { chronicledMove, explainChronicled } from '../model/chronicled';
import { explainMinE, minEDecision } from '../model/weapon';
import { restOfPlan } from './after';
import { composeObjective, initialOffsets, type PlanCache } from './compose';
import { composeSgObjective, initialSgContext, linkedRuns, mergeRun } from './cost';
import { initialCarries, objectiveSpecKey, weaponStartState, type ModelSettings } from './kernels';
import {
	chronicledSpec,
	curveCount,
	fiveStarStart,
	milestoneCount,
	normalizePlan,
	targetCount,
	weaponSlot,
	type NormalizedPlan,
	type NormChronicledObjective,
	type NormObjective,
	type NormWeaponObjective
} from './normalize';
import { initialSpans, supportStep } from './support';
import { fatesFor, starglitterSupport } from './support-sg';
import type {
	ChronicledStrategyResult,
	MilestoneRef,
	MilestoneResult,
	PlanInput,
	PlanResult,
	ProgressResult,
	StrategyResult,
	WeaponStrategyResult
} from './types';

export function computePlan(input: PlanInput, cache?: PlanCache): PlanResult {
	return runPlan(input, cache).result;
}

/** computePlan, plus the normalized plan (for the simulator). */
export function runPlan(
	input: PlanInput,
	cache?: PlanCache
): { result: PlanResult; plan: NormalizedPlan | null } {
	const { plan, issues } = normalizePlan(input);
	const unit = input.starglitter ? 'fates' : 'pulls';
	if (!plan) {
		const result: PlanResult = {
			modelVersion: MODEL_VERSION,
			unit,
			ok: false,
			issues,
			milestones: [],
			strategies: [],
			progress: []
		};
		return { result, plan };
	}
	const model: ModelSettings = { counter2Win: plan.counter2Win };
	const { milestones, progress } = plan.starglitter
		? starglitterCurves(plan, plan.starglitter, model, cache)
		: pullCurves(plan, model, cache);
	return {
		result: {
			modelVersion: MODEL_VERSION,
			unit,
			ok: true,
			issues,
			milestones,
			strategies: strategiesOf(plan),
			progress
		},
		plan
	};
}

/**
 * The curves after `ref`, a milestone on the plan's chain, in pulls counted from the pull that
 * reached it (PLAN.md §2.12): each later milestone's, with the ids and objective indices it has in
 * the whole plan. Null with input errors, in Starglitter mode, or when `ref` names no chain
 * milestone.
 */
export function computeAfter(
	input: PlanInput,
	ref: MilestoneRef,
	cache?: PlanCache
): PlanResult | null {
	const { plan } = normalizePlan(input);
	if (!plan) return null;
	const model: ModelSettings = { counter2Win: plan.counter2Win };
	const rest = restOfPlan(plan, ref, model);
	if (!rest) return null;
	const { milestones, progress } = pullCurves(rest.plan, model, cache, rest);
	return {
		modelVersion: MODEL_VERSION,
		unit: 'pulls',
		ok: true,
		issues: [],
		milestones,
		strategies: strategiesOf(rest.plan).map((x) => ({
			...x,
			objectiveIndex: x.objectiveIndex + rest.first
		})),
		progress
	};
}

interface Curves {
	milestones: MilestoneResult[];
	progress: ProgressResult[];
}

/**
 * Where a plan's objectives sit in a larger one: the rest of a plan after a milestone (after.ts)
 * starts at objective `first`, `offset` milestones into it.
 */
interface Placement {
	first: number;
	offset: number;
}

const WHOLE: Placement = { first: 0, offset: 0 };

/** One of an objective's curves (`curveCount`) with its support. */
interface Composed {
	pmf: Dist;
	possibleFrom: number;
	guaranteedFrom: number;
}

/**
 * A curve no path reaches: an order two targets can't finish in, as when a Fate Point toward the
 * one needing fewer copies makes it first for sure. Only progress curves can be one.
 */
function never(pmf: Dist, label: string): Composed {
	if (total(pmf) !== 0) throw new Error(`Support mismatch for ${label}`);
	return {
		pmf: { start: 0, p: new Float64Array(0) },
		possibleFrom: Infinity,
		guaranteedFrom: -Infinity
	};
}

/**
 * Adds objective i's curves to the results: its milestones, then the progress of one with several
 * targets. `offset` continues the milestone ids of an objective that starts part of the way
 * (after.ts).
 */
function addCurves(
	out: Curves,
	o: NormObjective,
	i: number,
	curves: Composed[],
	floor?: number,
	offset = 0
) {
	const count = milestoneCount(o);
	const labels = milestoneLabels(o);
	if (curves.slice(0, count).some((c) => c.possibleFrom === Infinity))
		throw new Error(`A milestone of ${o.id} is never reached`);
	curves.slice(0, count).forEach((c, m) => {
		out.milestones.push({
			id: `${o.id}#${m + 1 + offset}`,
			objectiveId: o.id,
			objectiveIndex: i,
			...labels[m],
			...c,
			...cumulative(c.pmf, c.guaranteedFrom),
			...(floor && { floor })
		});
	});
	if (curves.length === count) return;
	// Each value below adds or subtracts two curves, whose floors add up.
	const floors = floor && { floor: 2 * floor };
	const progress = curves.slice(count);
	const of = o.kind === 'chronicled' ? o.path : 'weapon';
	if (targetCount(o) === 2) {
		// The order two targets finish in: A first, B then too, B first, A then too.
		const [firstA, thenB, firstB, thenA] = progress;
		const any = new DistAccumulator();
		any.add(firstA.pmf, 1);
		any.add(firstB.pmf, 1);
		const guaranteedFrom = Math.max(firstA.guaranteedFrom, firstB.guaranteedFrom);
		out.progress.push({
			objectiveId: o.id,
			objectiveIndex: i,
			of,
			finished: [
				{
					possibleFrom: Math.min(firstA.possibleFrom, firstB.possibleFrom),
					guaranteedFrom,
					...cumulative(any.toDist(), guaranteedFrom),
					...floors
				}
			],
			by: 'target',
			steps: [
				{ ...between(firstA, thenB, total(firstB.pmf)), ...floors },
				{ ...between(firstB, thenA, total(firstA.pmf)), ...floors }
			]
		});
		return;
	}
	// At least j + 1 finished, each implied by the next, the last by the completion.
	const nested = [...progress, curves[count - 1]];
	out.progress.push({
		objectiveId: o.id,
		objectiveIndex: i,
		of,
		finished: progress.map((c) => ({
			possibleFrom: c.possibleFrom,
			guaranteedFrom: c.guaranteedFrom,
			...cumulative(c.pmf, c.guaranteedFrom),
			...(floor && { floor })
		})),
		by: 'count',
		steps: progress.map((c, j) => ({ ...between(c, nested[j + 1], 0), ...floors }))
	});
}

/**
 * The chance that `first` is reached and `then`, which follows it, is not; `never` is the chance of
 * the other order. Both tails are differenced on the smaller side and q is a sum of non-negative
 * terms, so each keeps its precision when small.
 */
function between(first: Composed, then: Composed, never: number): Between {
	// An order that can't happen: impossible at every budget.
	if (first.possibleFrom === Infinity)
		return { from: 0, to: -1, p: new Float64Array(0), q: new Float64Array(0) };
	const to = then.guaranteedFrom - 1;
	const a = cumulative(first.pmf, to);
	const b = cumulative(then.pmf, to);
	const p = a.cdf.map((x, N) => Math.max(0, x <= b.sf[N] ? x - b.cdf[N] : b.sf[N] - a.sf[N]));
	return { from: first.possibleFrom, to, p, q: a.sf.map((x, N) => never + x + b.cdf[N]) };
}

/** Curves in pulls: the composer and the support analysis, objective by objective. */
function pullCurves(
	plan: NormalizedPlan,
	model: ModelSettings,
	cache: PlanCache | undefined,
	place: Placement = WHOLE
): Curves {
	const out: Curves = { milestones: [], progress: [] };
	let offsets = initialOffsets(plan);
	let spans = initialSpans(plan);
	let prefix = JSON.stringify({ model, start: fiveStarStart(plan) });
	plan.objectives.forEach((o, i) => {
		prefix += `/${objectiveSpecKey(o)}`;
		let stage = cache?.get(prefix);
		if (!stage) {
			stage = composeObjective(o, offsets, model);
			cache?.set(prefix, stage);
		}
		const support = supportStep(o, spans, model);
		const curves = stage.milestones.map((pmf, m) => {
			const { possibleFrom, guaranteedFrom } = support.milestones[m];
			if (possibleFrom === Infinity) return never(pmf, `${o.id} curve ${m + 1}`);
			if (pmf.start < possibleFrom || end(pmf) > guaranteedFrom) {
				throw new Error(`Support mismatch for ${o.id} curve ${m + 1}`);
			}
			return { pmf, possibleFrom, guaranteedFrom };
		});
		addCurves(out, o, place.first + i, curves, undefined, i === 0 ? place.offset : 0);
		offsets = stage.next;
		spans = support.next;
	});
	return out;
}

/** Curves in fates (Starglitter): requirement distributions, then the exact support walk. */
function starglitterCurves(
	plan: NormalizedPlan,
	sg: NonNullable<NormalizedPlan['starglitter']>,
	model: ModelSettings,
	cache: PlanCache | undefined
): Curves {
	let offsets = initialOffsets(plan);
	const { standard5, offBanner4, weapon4 } = plan.pools;
	let context = initialSgContext(sg.t, plan.pools, plan.start);
	let fft = false;
	// Refunds also depend on what pull counts don't: each character's starting constellation (a
	// first copy pays nothing), the Event pools, and a Chronicled objective's path and wish.
	let prefix = `sg${sg.t}|${JSON.stringify({ pools: [standard5, offBanner4, weapon4], model, start: plan.start })}`;
	const { objectives } = plan;
	const requirements: Dist[][] = [];
	// Linked character objectives pulled one after another are composed as one (PLAN.md §1.7).
	for (const run of linkedRuns(objectives)) {
		const members = run.map((i) => objectives[i]);
		const o =
			members.length > 1 ? mergeRun(members.filter((x) => x.kind === 'character')) : members[0];
		prefix += `/${members.map((x) => objectiveSpecKey(x) + sgSpecKey(x)).join('+')}`;
		// The last objective's end states wait until an objective follows it.
		const carryOn = run.at(-1)! < objectives.length - 1;
		let s = cache?.getSg(prefix);
		if (!s || (carryOn && !s.next)) {
			s = composeSgObjective(o, offsets, model, context, fft, carryOn);
			cache?.setSg(prefix, s);
		}
		if (s.next) offsets = s.next;
		context = s.context;
		fft = s.fft;
		let from = 0;
		for (const i of run) {
			const n = curveCount(objectives[i]);
			requirements[i] = s.milestones.slice(from, from + n);
			from += n;
		}
	}
	const starts = initialCarries(plan).map((c) => c.carry);
	const support = starglitterSupport(plan, starts, sg.t);
	const out: Curves = { milestones: [], progress: [] };
	objectives.forEach((o, i) => {
		const curves = requirements[i].map((R, m) => {
			if (support[i][m].rMin === Infinity) return never(R, `${o.id} curve ${m + 1}`);
			const possibleFrom = fatesFor(support[i][m].rMin, sg.leftover);
			const guaranteedFrom = Math.max(possibleFrom, fatesFor(support[i][m].rMax, sg.leftover));
			const pmf = toFates(R, sg.leftover, possibleFrom, guaranteedFrom);
			return { pmf, possibleFrom, guaranteedFrom };
		});
		addCurves(out, o, i, curves, FFT_FLOOR);
	});
	return out;
}

/** What a Starglitter-mode objective adds to its pull-mode key. */
function sgSpecKey(o: NormObjective): string {
	if (o.kind === 'character') return `@${o.current}${o.samePhase ? '~' : ''}:${o.featured4 ?? ''}`;
	if (o.kind === 'weapon' && o.trioGroup !== undefined)
		return `@${o.trioGroup}:${o.featured4 ?? ''}`;
	if (o.kind === 'chronicled')
		return `@${o.path}${o.targets.map((x) => x.current)}:${o.pool.characters5},${o.pool.characters4}`;
	return '';
}

/**
 * Fates needed, from the requirement in Starglitter. The approximate model can put a little mass
 * outside the exact support (it ignores headroom and pigeonhole extremes); it moves to the ends.
 */
function toFates(R: Dist, leftover: number, lo: number, hi: number): Dist {
	const p = new Float64Array(hi - lo + 1);
	for (let i = 0; i < R.p.length; i++) {
		if (!R.p[i]) continue;
		const F = Math.min(hi, Math.max(lo, fatesFor(R.start + i, leftover)));
		p[F - lo] += R.p[i];
	}
	return { start: lo, p };
}

/**
 * The min-E policy of each objective with several targets, for display. Only weapon objectives
 * change the weapon guarantee, and each one ends with it cleared.
 */
function strategiesOf(plan: NormalizedPlan): StrategyResult[] {
	const out: StrategyResult[] = [];
	let guaranteed = plan.start.weapon.guaranteed;
	plan.objectives.forEach((o, i) => {
		if (o.kind === 'chronicled' && o.targets.length > 1) out.push(chronicledStrategy(o, i));
		if (o.kind !== 'weapon') return;
		if (o.b > 0) out.push(weaponStrategy(o, i, guaranteed));
		guaranteed = false;
	});
	return out;
}

function weaponStrategy(
	o: NormWeaponObjective,
	objectiveIndex: number,
	guaranteed: boolean
): WeaponStrategyResult {
	const first = minEDecision(weaponStartState(o, guaranteed));
	return {
		kind: 'weapon',
		objectiveId: o.id,
		objectiveIndex,
		start: { fatePoint: o.start.fp === 1, charted: weaponSlot(o.start.chart) },
		first: { fatePoint: first.fp === 1, charted: weaponSlot(first.chart) },
		rules: explainMinE(o.a, o.b, o.names)
	};
}

function chronicledStrategy(
	o: NormChronicledObjective,
	objectiveIndex: number
): ChronicledStrategyResult {
	const spec = chronicledSpec(o);
	const first = chronicledMove(spec.items, spec.needs, spec.fp, spec.toward);
	return {
		kind: 'chronicled',
		objectiveId: o.id,
		objectiveIndex,
		names: o.targets.map((x) => x.name),
		start: { fatePoint: o.fp === 1, toward: o.toward },
		first: { fatePoint: first.fp === 1, designated: first.designated },
		rules: explainChronicled(spec.needs, spec.items)
	};
}

type Label = Pick<MilestoneResult, 'label' | 'kind' | 'target' | 'copy' | 'level'>;

function milestoneLabels(o: NormObjective): Label[] {
	if (o.kind === 'character') {
		return Array.from({ length: o.copies }, (_, m) => {
			const level = o.current + m + 1;
			return { label: `${o.name} C${level}`, kind: 'copy', copy: m + 1, level };
		});
	}
	if (o.kind === 'chronicled') {
		const prefix = o.path === 'weapon' ? 'R' : 'C';
		const several = o.targets.length > 1;
		const out: Label[] = o.targets.flatMap((x, t) =>
			Array.from({ length: x.copies }, (_, m) => {
				const level = x.current + m + 1;
				return {
					label: `${x.name} ${prefix}${level}`,
					kind: 'copy' as const,
					...(several && { target: t }),
					copy: m + 1,
					level
				};
			})
		);
		if (several)
			out.push({
				label: o.targets.map((x) => x.name).join(' + '),
				kind: 'complete',
				copy: 0,
				level: -1
			});
		return out;
	}
	const out: Label[] = [];
	const two = o.b > 0;
	for (let m = 1; m <= o.a; m++) {
		const level = o.current.A + m;
		out.push({
			label: `${o.names.A} R${level}`,
			kind: 'copy',
			...(two && { target: 0 }),
			copy: m,
			level
		});
	}
	for (let m = 1; m <= o.b; m++) {
		const level = o.current.B + m;
		out.push({ label: `${o.names.B} R${level}`, kind: 'copy', target: 1, copy: m, level });
	}
	if (two) out.push({ label: `${o.names.A} + ${o.names.B}`, kind: 'complete', copy: 0, level: -1 });
	return out;
}
