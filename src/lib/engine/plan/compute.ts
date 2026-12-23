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
//
// With 4★ targets (§2.13) the curves from the first one on come from the pull-by-pull DPs
// (targets.ts), which take long enough to run in slices: `planTask` and `afterTask` yield between
// them. Without a target neither yields, and the two functions above run them to the end.
import { FFT_FLOOR } from '../dist/cost';
import { cumulative, DistAccumulator, end, total, type Dist } from '../dist/pmf';
import type { Between, Curve } from '../dist/prob';
import { MODEL_VERSION } from '../model/params';
import { chronicledMove, explainChronicled } from '../model/chronicled';
import { explainMinE, minEDecision } from '../model/weapon';
import { restOfPlan, targetsAfter } from './after';
import { composeObjective, initialOffsets, type PlanCache } from './compose';
import { composeSgObjective, initialSgContext, linkedRuns, mergeRun } from './cost';
import { initialCarries, objectiveSpecKey, weaponStartState, type ModelSettings } from './kernels';
import {
	chronicledSpec,
	curveCount,
	fiveStarStart,
	fourStarName,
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
import { finish } from './slice';
import {
	Combined,
	lastCount,
	targetPlan,
	type Orders,
	type PlanLaw,
	type TargetCard,
	type TargetPlan
} from './targets';
import { MAX_PULLS } from './targetsize';
import type {
	ChronicledStrategyResult,
	FourStarType,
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
	return finish(runTask(input, cache));
}

/** computePlan in slices: a caller can stop it between two for newer input. */
export function* planTask(input: PlanInput, cache?: PlanCache): Generator<undefined, PlanResult> {
	return (yield* runTask(input, cache)).result;
}

function* runTask(
	input: PlanInput,
	cache?: PlanCache
): Generator<undefined, { result: PlanResult; plan: NormalizedPlan | null }> {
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
		: plan.goals.length
			? yield* targetCurves(targetPlan(plan), model, cache)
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
	return finish(afterTask(input, ref, cache));
}

/** computeAfter in slices. */
export function* afterTask(
	input: PlanInput,
	ref: MilestoneRef,
	cache?: PlanCache
): Generator<undefined, PlanResult | null> {
	const { plan } = normalizePlan(input);
	if (!plan) return null;
	const model: ModelSettings = { counter2Win: plan.counter2Win };
	const after = ({ milestones, progress }: Curves, strategies: StrategyResult[]): PlanResult => ({
		modelVersion: MODEL_VERSION,
		unit: 'pulls',
		ok: true,
		issues: [],
		milestones,
		strategies,
		progress
	});
	if (plan.goals.length) {
		const rest = targetsAfter(plan, ref);
		if (!rest) return null;
		const curves = yield* targetCurves(rest.t, model, cache, rest.offset);
		const cards = rest.t.cards.slice(rest.t.origin + 1);
		return after(curves, strategiesOf({ ...plan, objectives: cards.map((c) => c.o) }, cards));
	}
	const rest = restOfPlan(plan, ref, model);
	if (!rest) return null;
	return after(
		pullCurves(rest.plan, model, cache, rest),
		strategiesOf(rest.plan).map((x) => ({
			...x,
			objectiveIndex: x.objectiveIndex + rest.first
		}))
	);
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
	/** Infinity from a 4★ target on. */
	guaranteedFrom: number;
	/** Without a guarantee: the chance left past the pulls worked out, and the last of those. */
	miss?: number;
	last?: number;
}

/**
 * P and 1 − P by budget, to the guarantee; without one, to where less than CUT is still ahead (or
 * to the last count worked out).
 */
function curveOf(c: Composed): Curve {
	const { pmf, possibleFrom, guaranteedFrom, miss = 0 } = c;
	const upTo = guaranteedFrom < Infinity ? guaranteedFrom : lastCount(pmf, miss, c.last);
	return { possibleFrom, guaranteedFrom, ...cumulative(pmf, upTo, miss) };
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
	offset = 0,
	/** The order of its two targets, where the DPs of a plan with 4★ targets stopped short of them. */
	order?: Orders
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
			pmf: c.pmf,
			...curveOf(c),
			...(floor && { floor })
		});
	});
	if (curves.length === count) return;
	// Each value below adds or subtracts two curves, whose floors add up.
	const floors = floor ? { floor: 2 * floor } : undefined;
	const progress = curves.slice(count);
	const of = o.kind === 'chronicled' ? o.path : 'weapon';
	if (targetCount(o) === 2) {
		// The order two targets finish in: A first, B then too, B first, A then too.
		const [firstA, thenB, firstB, thenA] = progress;
		out.progress.push({
			objectiveId: o.id,
			objectiveIndex: i,
			of,
			by: 'target',
			...twoParts([firstA, firstB], [thenB, thenA], order, floors)
		});
		return;
	}
	// At least j + 1 finished, each implied by the next, the last by the completion.
	const nested = [...progress, curves[count - 1]];
	out.progress.push({
		objectiveId: o.id,
		objectiveIndex: i,
		of,
		finished: progress.map((c) => ({ ...curveOf(c), ...(floor && { floor }) })),
		by: 'count',
		steps: nestedSteps(nested).map((x) => ({ ...x, ...floors }))
	});
}

/** The steps between nested curves, each implied by the next. */
const nestedSteps = (nested: Composed[]) =>
	nested.slice(1).map((then, j) =>
		between(nested[j], then, 0, {
			neither: nested[j].miss ?? 0,
			held: Math.max(0, (then.miss ?? 0) - (nested[j].miss ?? 0))
		})
	);

/**
 * The progress of two parts that finish in either order: one first (`firsts`), then the other too.
 * `by`: one of them is guaranteed by then, whether first or not.
 */
function twoParts(
	firsts: [Composed, Composed],
	thens: [Composed, Composed],
	order?: Orders,
	floors?: { floor: number },
	by = Infinity
): Pick<ProgressResult, 'finished' | 'steps'> {
	const [a, b] = firsts;
	const any = new DistAccumulator();
	any.add(a.pmf, 1);
	any.add(b.pmf, 1);
	const neither = order?.neither ?? 0;
	return {
		finished: [
			{
				...curveOf({
					pmf: any.toDist(),
					possibleFrom: Math.min(a.possibleFrom, b.possibleFrom),
					guaranteedFrom: Math.min(by, Math.max(a.guaranteedFrom, b.guaranteedFrom)),
					miss: neither,
					last: a.last
				}),
				...floors
			}
		],
		steps: firsts.map((first, x) => ({
			...between(first, thens[x], total(firsts[1 - x].pmf), {
				neither,
				held: order?.orders[x].held ?? 0
			}),
			...floors
		}))
	};
}

/**
 * The chance that `first` is reached and `then`, which follows it, is not; `never` is the chance of
 * the other order. Both tails are differenced on the smaller side and q is a sum of non-negative
 * terms, so each keeps its precision when small. Where the DPs of a plan with 4★ targets stopped,
 * `left` is the chance they did before either first and between these two.
 */
function between(
	first: Composed,
	then: Composed,
	never: number,
	left = { neither: 0, held: 0 }
): Between {
	// An order that can't happen: impossible at every budget.
	if (first.possibleFrom === Infinity)
		return { from: 0, to: -1, p: new Float64Array(0), q: new Float64Array(0) };
	const to = then.guaranteedFrom - 1;
	const open = left.neither > 0 || left.held > 0 || to === Infinity;
	// Without a guarantee of it, to where next to nothing is still between them.
	const last = open ? Math.min(to, lastCount(then.pmf, left.held, then.last)) : to;
	const a = cumulative(first.pmf, last);
	const b = cumulative(then.pmf, last, left.held);
	const p = a.cdf.map((x, N) => Math.max(0, x <= b.sf[N] ? x - b.cdf[N] : b.sf[N] - a.sf[N]));
	const q = a.sf.map((x, N) => never + left.neither + x + b.cdf[N]);
	return { from: first.possibleFrom, to, p, q, ...(last < to && { tail: p[last] }) };
}

/** Curves in pulls: the composer and the support analysis, objective by objective. */
function pullCurves(
	plan: NormalizedPlan,
	model: ModelSettings,
	cache: PlanCache | undefined,
	place: Placement = WHOLE
): Curves {
	const out: Curves = { milestones: [], progress: [] };
	composedCurves(plan, plan.objectives, model, cache).forEach((curves, i) =>
		addCurves(
			out,
			plan.objectives[i],
			place.first + i,
			curves,
			undefined,
			i === 0 ? place.offset : 0
		)
	);
	return out;
}

/** The curves of `objectives`, the plan's first ones, with their supports. */
function composedCurves(
	plan: NormalizedPlan,
	objectives: NormObjective[],
	model: ModelSettings,
	cache: PlanCache | undefined
): Composed[][] {
	let offsets = initialOffsets(plan);
	let spans = initialSpans(plan);
	let prefix = JSON.stringify({ model, start: fiveStarStart(plan) });
	return objectives.map((o) => {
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
		offsets = stage.next;
		spans = support.next;
		return curves;
	});
}

// -- With 4★ targets (PLAN.md §2.13) -----------------------------------------------------------------

/**
 * The curves of a plan with 4★ targets, from its start or its origin. From the start, the cards
 * before the first target and that card's own 5★ copies are the composer's, as without a target.
 */
function* targetCurves(
	t: TargetPlan,
	model: ModelSettings,
	cache: PlanCache | undefined,
	offset = 0
): Generator<undefined, Curves> {
	const { plan, cards, origin } = t;
	const out: Curves = { milestones: [], progress: [] };
	const goalAt = cards.findIndex((c) => c.goals.length > 0);
	const lead =
		origin < 0
			? composedCurves(
					plan,
					plan.objectives.slice(0, cards[goalAt].five ? goalAt + 1 : goalAt),
					model,
					cache
				)
			: [];
	const c = yield* Combined.of(t, model);
	for (let k = origin + 1; k < cards.length; k++) {
		const card = cards[k];
		const last = c.limited(k) ? MAX_PULLS : Infinity;
		const composed = ({ pmf, from, to, miss }: PlanLaw): Composed =>
			to === -Infinity
				? never(pmf, `${card.o.id} on card ${k}`)
				: { pmf, possibleFrom: from, guaranteedFrom: to, miss, last };
		const laws = card.five && !lead[k] ? yield* c.curves(k) : [];
		const five = lead[k] ?? laws.map(composed);
		const from = k === origin + 1 ? offset : 0;
		if (!card.goals.length) {
			const order =
				laws.length && targetCount(card.o) === 2 ? yield* c.fiveOrder(k, laws) : undefined;
			addCurves(out, card.o, card.i, five, undefined, from, order);
		} else yield* addTargets(out, t, k, c, five.slice(0, copyCount(card.o)), composed, from);
	}
	return out;
}

/** An objective's 5★ copies: its milestones without the completion. */
const copyCount = (o: NormObjective) => milestoneCount(o) - +(targetCount(o) > 1);

/**
 * Adds card k's curves, one with 4★ targets: its 5★ copies, each target's copies, and the card's
 * completion where it has more than one part. `done` of its milestones came before the origin.
 */
function* addTargets(
	out: Curves,
	t: TargetPlan,
	k: number,
	c: Combined,
	five: Composed[],
	composed: (x: PlanLaw) => Composed,
	done: number
): Generator<undefined, void> {
	const card = t.cards[k];
	const { o, i } = card;
	const { plan } = t;
	const place = { objectiveId: o.id, objectiveIndex: i };
	const labels = milestoneLabels(o);
	five.forEach((x, m) =>
		out.milestones.push({
			id: `${o.id}#${m + 1}`,
			...place,
			...labels[m],
			pmf: x.pmf,
			...curveOf(x)
		})
	);
	for (let g = 0; g < card.goals.length; g++) {
		const { item, current } = plan.goals[card.goals[g].v];
		const { id, type } = plan.fourStars[item];
		const laws = yield* c.copies(k, g);
		laws.slice(done).forEach((law, x) => {
			const copy = done + x + 1;
			const level = current + copy;
			out.milestones.push({
				id: `${o.id}#${id}#${copy}`,
				...place,
				label: `${fourStarName('', type, item)} ${type === 'weapon' ? 'R' : 'C'}${level}`,
				kind: 'copy',
				fourStar: id,
				copy,
				level,
				pmf: law.pmf,
				...curveOf(composed(law))
			});
		});
	}
	if (!card.five && card.goals.length === 1) return;
	const law = yield* c.done(k);
	const complete = composed(law);
	out.milestones.push({
		id: `${o.id}#done`,
		...place,
		label: card.five ? partLabel(o) : '',
		kind: 'complete',
		fourStars: card.goals.map(({ v }) => plan.fourStars[plan.goals[v].item].id),
		copy: 0,
		level: -1,
		pmf: law.pmf,
		...curveOf(complete)
	});
	const progress = (x: Pick<ProgressResult, 'by' | 'finished' | 'steps'>) =>
		out.progress.push({ ...place, of: card.five ? partType(o) : targetType(t, card), ...x });
	const order = yield* c.order(k);
	if (order) {
		const [a, b] = order.orders;
		const parts = twoParts(
			[composed(a.first), composed(b.first)],
			[composed(a.then), composed(b.then)],
			order,
			undefined,
			card.five ? Math.max(...five.map((x) => x.guaranteedFrom)) : undefined
		);
		// The DP lists the targets first; the 5★s come first here.
		if (card.five) parts.steps.reverse();
		progress({ by: card.five ? 'part' : 'target', ...parts });
	} else {
		const laws = (yield* c.finished(k)).map(composed);
		progress({ by: 'count', finished: laws.map(curveOf), steps: nestedSteps([...laws, complete]) });
	}
}

const partType = (o: NormObjective) => (o.kind === 'chronicled' ? o.path : o.kind);

/** What a card's 4★ targets are: characters only where all of them are. */
const targetType = ({ plan }: TargetPlan, card: TargetCard): FourStarType =>
	card.goals.every(({ v }) => plan.fourStars[plan.goals[v].item].type === 'character')
		? 'character'
		: 'weapon';

/** The 5★s an objective wants, by name. */
const partLabel = (o: NormObjective): string =>
	o.kind === 'character'
		? o.name
		: o.kind === 'chronicled'
			? o.targets.map((x) => x.name).join(' + ')
			: o.b > 0
				? `${o.names.A} + ${o.names.B}`
				: o.names.A;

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
 * change the weapon guarantee, and each one ends with it cleared, but for one with a 4★ target. That
 * changes nothing here: the first move depends on it only with a Fate Point, which only the plan's
 * first weapon objective can start with.
 */
function strategiesOf(plan: NormalizedPlan, places?: { i: number }[]): StrategyResult[] {
	const out: StrategyResult[] = [];
	let guaranteed = plan.start.weapon.guaranteed;
	plan.objectives.forEach((o, k) => {
		const i = places ? places[k].i : k;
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
