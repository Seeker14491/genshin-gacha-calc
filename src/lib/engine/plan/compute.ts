// computePlan(input) → PlanResult. Objectives run in plan order; for each one the composer and the
// exact support analysis advance together. Two-weapon objectives follow the fixed min-E policy
// (PLAN.md §2.4), whose first move and rules the result describes.
//
// In Starglitter mode the curves come from the cost-domain composer (cost.ts) and its support walk
// (support-sg.ts), in fates.
import { FFT_FLOOR } from '../dist/cost';
import { cumulative, end, type Dist } from '../dist/pmf';
import { MODEL_VERSION } from '../model/params';
import { explainMinE, minEDecision } from '../model/weapon';
import { composeObjective, initialOffsets, type PlanCache } from './compose';
import { composeSgObjective, initialSgContext } from './cost';
import { initialCarries, objectiveSpecKey, weaponStartState, type ModelSettings } from './kernels';
import {
	fiveStarStart,
	normalizePlan,
	weaponSlot,
	type NormalizedPlan,
	type NormObjective,
	type NormWeaponObjective
} from './normalize';
import { initialSpans, supportStep } from './support';
import { fatesFor, starglitterSupport } from './support-sg';
import type { MilestoneResult, PlanInput, PlanResult, WeaponStrategyResult } from './types';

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
			strategies: []
		};
		return { result, plan };
	}
	const model: ModelSettings = { counter2Win: plan.counter2Win };
	const milestones = plan.starglitter
		? starglitterMilestones(plan, plan.starglitter, model, cache)
		: pullMilestones(plan, model, cache);
	return {
		result: {
			modelVersion: MODEL_VERSION,
			unit,
			ok: true,
			issues,
			milestones,
			strategies: weaponStrategies(plan)
		},
		plan
	};
}

/** Curves in pulls: the composer and the support analysis, objective by objective. */
function pullMilestones(
	plan: NormalizedPlan,
	model: ModelSettings,
	cache: PlanCache | undefined
): MilestoneResult[] {
	const out: MilestoneResult[] = [];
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
		const labels = milestoneLabels(o);
		stage.milestones.forEach((pmf, m) => {
			const { possibleFrom, guaranteedFrom } = support.milestones[m];
			if (pmf.start < possibleFrom || end(pmf) > guaranteedFrom) {
				throw new Error(`Support mismatch for ${o.id} milestone ${m + 1}`);
			}
			out.push({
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
	});
	return out;
}

/** Curves in fates (Starglitter): requirement distributions, then the exact support walk. */
function starglitterMilestones(
	plan: NormalizedPlan,
	sg: NonNullable<NormalizedPlan['starglitter']>,
	model: ModelSettings,
	cache: PlanCache | undefined
): MilestoneResult[] {
	let offsets = initialOffsets(plan);
	const { standard5, offBanner4, weapon4 } = plan.pools;
	let context = initialSgContext(sg.t, plan.pools);
	let fft = false;
	// Refunds also depend on what pull counts don't: each character's starting constellation (a
	// first copy pays nothing), the Event pools, and a Chronicled objective's path and wish.
	let prefix = `sg${sg.t}|${JSON.stringify({ pools: [standard5, offBanner4, weapon4], model, start: fiveStarStart(plan) })}`;
	const { objectives } = plan;
	const requirements = objectives.map((o) => {
		prefix += `/${objectiveSpecKey(o)}${sgSpecKey(o)}`;
		let s = cache?.getSg(prefix);
		if (!s) {
			s = composeSgObjective(o, offsets, model, context, fft);
			cache?.setSg(prefix, s);
		}
		offsets = s.next;
		context = s.context;
		fft = s.fft;
		return s.milestones;
	});
	const starts = initialCarries(plan).map((c) => c.carry);
	const support = starglitterSupport(objectives, starts, plan.counter2Win, sg.t, plan.pools);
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

/** What a Starglitter-mode objective adds to its pull-mode key. */
function sgSpecKey(o: NormObjective): string {
	if (o.kind === 'character') return `@${o.current}`;
	if (o.kind === 'chronicled')
		return `@${o.path}${o.current}:${o.pool.characters5},${o.pool.characters4}`;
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
 * The min-E policy of each two-weapon objective, for display. Only weapon objectives change the
 * weapon guarantee, and each one ends with it cleared.
 */
function weaponStrategies(plan: NormalizedPlan): WeaponStrategyResult[] {
	const out: WeaponStrategyResult[] = [];
	let guaranteed = plan.start.weapon.guaranteed;
	plan.objectives.forEach((o, i) => {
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
		objectiveId: o.id,
		objectiveIndex,
		start: { fatePoint: o.start.fp === 1, charted: weaponSlot(o.start.chart) },
		first: { fatePoint: first.fp === 1, charted: weaponSlot(first.chart) },
		rules: explainMinE(o.a, o.b, o.names)
	};
}

type Label = Pick<MilestoneResult, 'label' | 'kind' | 'weapon' | 'copy' | 'level'>;

function milestoneLabels(o: NormObjective): Label[] {
	if (o.kind !== 'weapon') {
		const prefix = o.kind === 'chronicled' && o.path === 'weapon' ? 'R' : 'C';
		return Array.from({ length: o.copies }, (_, m) => {
			const level = o.current + m + 1;
			return { label: `${o.name} ${prefix}${level}`, kind: 'copy', copy: m + 1, level };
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
