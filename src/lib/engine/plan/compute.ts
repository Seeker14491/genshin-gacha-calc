// computePlan(input) → PlanResult. Objectives run in plan order; for each one the composer, the
// exact support analysis and (for two-weapon objectives) the strategy resolution advance together,
// because the recommended Fate Point timing depends on when the objective starts.
//
// In Starglitter mode the curves come from the cost-domain composer (cost.ts) and its support walk
// (support-sg.ts), in fates. Strategies are still chosen in pulls, at the budget's equivalent.
import { FFT_FLOOR } from '../dist/cost';
import { cumulative, end, type Dist } from '../dist/pmf';
import { MODEL_VERSION, STARGLITTER } from '../model/params';
import { meanInterval } from '../model/pity';
import { fourStarRates } from '../model/starglitter';
import { minEDecision } from '../model/weapon';
import {
	composeObjective,
	initialOffsets,
	totalOffset,
	type Offsets,
	type PlanCache
} from './compose';
import { composeSgObjective, initialSgContext, type SgContext } from './cost';
import {
	initialCarries,
	objectiveSpecKey,
	weaponStartState,
	type ModelSettings,
	type ResolvedObjective,
	type ResolvedStrategy
} from './kernels';
import {
	normalizePlan,
	type NormalizedPlan,
	type NormObjective,
	type NormWeaponObjective
} from './normalize';
import { resolveWeaponStrategy } from './strategy';
import { initialSpans, supportStep, type Spans } from './support';
import { fatesFor, starglitterSupport } from './support-sg';
import type { MilestoneResult, PlanInput, PlanResult, WeaponStrategyResult } from './types';

export function computePlan(input: PlanInput, cache?: PlanCache): PlanResult {
	return runPlan(input, cache).result;
}

/** computePlan, plus the normalized plan and the strategies it resolved (for the simulator). */
export function runPlan(
	input: PlanInput,
	cache?: PlanCache
): { result: PlanResult; plan: NormalizedPlan | null; objectives: ResolvedObjective[] } {
	const { plan, issues } = normalizePlan(input);
	const unit = input.starglitter ? 'fates' : 'pulls';
	if (!plan) {
		const result: PlanResult = {
			modelVersion: MODEL_VERSION,
			unit,
			ok: false,
			issues,
			milestones: [],
			strategies: []
		};
		return { result, plan, objectives: [] };
	}
	const model: ModelSettings = { counter2Win: plan.counter2Win };
	const sg = plan.starglitter;
	const strategyBudget =
		sg && plan.budget !== null ? equivalentPulls(plan.budget, sg) : plan.budget;
	let offsets = initialOffsets(plan);
	let spans = initialSpans(plan);
	let sgOffsets = offsets;
	let sgContext: SgContext | null = sg && initialSgContext(sg.t);
	let fft = false;
	let prefix = JSON.stringify({ model, start: plan.start });
	// Refunds also depend on each character's starting constellation (a first copy pays nothing),
	// which pull counts don't.
	let sgPrefix = `sg${sg?.t}|${prefix}`;
	const milestones: MilestoneResult[] = [];
	const strategies: WeaponStrategyResult[] = [];
	const resolvedAll: ResolvedObjective[] = [];
	const requirements: Dist[][] = [];
	// In Starglitter mode the pull-mode stages only feed the strategy choice of later weapon
	// objectives, so they stop at the last one.
	let pullStages = plan.objectives.length;
	if (sg) while (pullStages > 0 && plan.objectives[pullStages - 1].kind !== 'weapon') pullStages--;

	plan.objectives.forEach((o, i) => {
		let resolved: ResolvedObjective;
		if (o.kind === 'character') resolved = o;
		else {
			const r = resolveWeapon(o, i, offsets, spans, strategyBudget, prefix, cache);
			resolved = { ...o, strategy: r.strategy };
			if (r.info) strategies.push(r.info);
		}
		resolvedAll.push(resolved);
		prefix += `/${objectiveSpecKey(resolved)}`;
		if (sg && sgContext) {
			sgPrefix += `/${objectiveSpecKey(resolved)}${o.kind === 'character' ? `@${o.current}` : ''}`;
			let s = cache?.getSg(sgPrefix);
			if (!s) {
				s = composeSgObjective(resolved, sgOffsets, model, sgContext, fft);
				cache?.setSg(sgPrefix, s);
			}
			requirements.push(s.milestones);
			sgOffsets = s.next;
			sgContext = s.context;
			fft = s.fft;
			if (i < pullStages - 1) {
				offsets = pullStage(resolved, offsets, model, prefix, cache).next;
				spans = supportStep(resolved, spans, model).next;
			}
		} else {
			const stage = pullStage(resolved, offsets, model, prefix, cache);
			const support = supportStep(resolved, spans, model);
			const labels = milestoneLabels(o);
			stage.milestones.forEach((pmf, m) => {
				const { possibleFrom, guaranteedFrom } = support.milestones[m];
				if (pmf.start < possibleFrom || end(pmf) > guaranteedFrom) {
					throw new Error(`Support mismatch for ${o.id} milestone ${m + 1}`);
				}
				milestones.push({
					id: `${o.id}#${m + 1}`,
					objectiveId: o.id,
					objectiveIndex: i,
					...labels[m],
					possibleFrom,
					guaranteedFrom,
					pmf,
					...cumulative(pmf, guaranteedFrom)
				});
			});
			offsets = stage.next;
			spans = support.next;
		}
	});
	if (sg) milestones.push(...starglitterMilestones(plan, sg, resolvedAll, requirements));
	return {
		result: { modelVersion: MODEL_VERSION, unit, ok: true, issues, milestones, strategies },
		plan,
		objectives: resolvedAll
	};
}

/** The pull-mode composition of an objective, from the plan cache when it has it. */
function pullStage(
	o: ResolvedObjective,
	offsets: Offsets,
	model: ModelSettings,
	prefix: string,
	cache?: PlanCache
) {
	let stage = cache?.get(prefix);
	if (!stage) {
		stage = composeObjective(o, offsets, model);
		cache?.set(prefix, stage);
	}
	return stage;
}

/** Curves in fates from the requirement distributions (Starglitter). */
function starglitterMilestones(
	plan: NormalizedPlan,
	sg: { t: number; leftover: number },
	objectives: ResolvedObjective[],
	requirements: Dist[][]
): MilestoneResult[] {
	const starts = initialCarries(plan).map((c) => c.carry);
	const support = starglitterSupport(objectives, starts, plan.counter2Win, sg.t);
	const out: MilestoneResult[] = [];
	objectives.forEach((o, i) => {
		const labels = milestoneLabels(o);
		requirements[i].forEach((R, m) => {
			const possibleFrom = fatesFor(support[i][m].rMin, sg.leftover);
			const guaranteedFrom = Math.max(possibleFrom, fatesFor(support[i][m].rMax, sg.leftover));
			const pmf = toFates(R, sg.leftover, possibleFrom, guaranteedFrom);
			out.push({
				id: `${o.id}#${m + 1}`,
				objectiveId: o.id,
				objectiveIndex: i,
				...labels[m],
				possibleFrom,
				guaranteedFrom,
				pmf,
				...cumulative(pmf, guaranteedFrom),
				floor: FFT_FLOOR
			});
		});
	});
	return out;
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
 * A fate budget's rough equivalent in pulls, for choosing weapon strategies: the budget's
 * Starglitter over the net cost of a weapon-banner pull after its average refund.
 */
function equivalentPulls(fates: number, sg: { t: number; leftover: number }): number {
	const r = fourStarRates('weapon');
	const offValue = STARGLITTER.char4[1] + (STARGLITTER.char4[2] - STARGLITTER.char4[1]) * sg.t;
	const refund =
		(r.all - r.offCharacter) * STARGLITTER.weapon4 +
		r.offCharacter * offValue +
		STARGLITTER.weapon5 / meanInterval('weapon');
	const total = STARGLITTER.perFate * fates + sg.leftover;
	return Math.floor(total / (STARGLITTER.perFate - refund));
}

function resolveWeapon(
	o: NormWeaponObjective,
	objectiveIndex: number,
	offsets: Offsets,
	spans: Spans,
	budget: number | null,
	prefix: string,
	cache: PlanCache | undefined
): { strategy: ResolvedStrategy; info: WeaponStrategyResult | null } {
	// Weapon state only changes on weapon objectives, so every carried state agrees on it.
	const carries = [...offsets.values()].map((x) => x.carry.weapon);
	const { pity, guaranteed } = carries[0];
	if (carries.some((w) => w.pity !== pity || w.guaranteed !== guaranteed)) {
		throw new Error('Carried weapon states disagree');
	}
	if (o.b === 0) {
		// One target weapon: always chart it.
		const hold = minEDecision(weaponStartState(o, guaranteed));
		return { strategy: { hold, to: null, switchAt: Infinity }, info: null };
	}
	const key = `${prefix}|resolve:${o.a},${o.b},${o.start.fp}${o.start.chart}|${JSON.stringify(o.choice)}|${budget}`;
	const hit = cache?.getResolution(key);
	if (hit)
		return { strategy: hit.strategy, info: { ...hit.info, objectiveId: o.id, objectiveIndex } };
	const spanList = [...spans.values()];
	const r = resolveWeaponStrategy({
		o,
		objectiveIndex,
		pity,
		guaranteed,
		start: totalOffset(offsets),
		startSpan: {
			min: Math.min(...spanList.map((s) => s.min)),
			max: Math.max(...spanList.map((s) => s.max))
		},
		budget
	});
	cache?.setResolution(key, r);
	return r;
}

type Label = Pick<MilestoneResult, 'label' | 'kind' | 'weapon' | 'copy' | 'level'>;

function milestoneLabels(o: NormObjective): Label[] {
	if (o.kind === 'character') {
		return Array.from({ length: o.copies }, (_, m) => {
			const level = o.current + m + 1;
			return { label: `${o.name} C${level}`, kind: 'copy', copy: m + 1, level };
		});
	}
	const out: Label[] = [];
	for (let m = 1; m <= o.a; m++) {
		const level = o.current.A + m;
		out.push({ label: `${o.names.A} R${level}`, kind: 'copy', weapon: 'primary', copy: m, level });
	}
	for (let m = 1; m <= o.b; m++) {
		const level = o.current.B + m;
		out.push({
			label: `${o.names.B} R${level}`,
			kind: 'copy',
			weapon: 'secondary',
			copy: m,
			level
		});
	}
	if (o.b > 0)
		out.push({ label: `${o.names.A} + ${o.names.B}`, kind: 'complete', copy: 0, level: -1 });
	return out;
}
