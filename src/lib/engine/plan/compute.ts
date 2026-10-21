// computePlan(input) → PlanResult. Objectives run in plan order; for each one the composer, the
// exact support analysis and (for two-weapon objectives) the strategy resolution advance together,
// because the recommended Fate Point timing depends on when the objective starts.
import { cumulative, end } from '../dist/pmf';
import { MODEL_VERSION } from '../model/params';
import { minEDecision } from '../model/weapon';
import {
	composeObjective,
	initialOffsets,
	totalOffset,
	type Offsets,
	type PlanCache
} from './compose';
import {
	objectiveSpecKey,
	weaponStartState,
	type ModelSettings,
	type ResolvedObjective,
	type ResolvedStrategy
} from './kernels';
import { normalizePlan, type NormObjective, type NormWeaponObjective } from './normalize';
import { resolveWeaponStrategy } from './strategy';
import { initialSpans, supportStep, type Spans } from './support';
import type { MilestoneResult, PlanInput, PlanResult, WeaponStrategyResult } from './types';

export function computePlan(input: PlanInput, cache?: PlanCache): PlanResult {
	const { plan, issues } = normalizePlan(input);
	if (!plan) {
		return { modelVersion: MODEL_VERSION, ok: false, issues, milestones: [], strategies: [] };
	}
	const model: ModelSettings = { counter2Win: plan.counter2Win };
	let offsets = initialOffsets(plan);
	let spans = initialSpans(plan);
	let prefix = JSON.stringify({ model, start: plan.start });
	const milestones: MilestoneResult[] = [];
	const strategies: WeaponStrategyResult[] = [];

	plan.objectives.forEach((o, i) => {
		let resolved: ResolvedObjective;
		if (o.kind === 'character') resolved = o;
		else {
			const r = resolveWeapon(o, i, offsets, spans, plan.budget, prefix, cache);
			resolved = { ...o, strategy: r.strategy };
			if (r.info) strategies.push(r.info);
		}
		prefix += `/${objectiveSpecKey(resolved)}`;
		let stage = cache?.get(prefix);
		if (!stage) {
			stage = composeObjective(resolved, offsets, model);
			cache?.set(prefix, stage);
		}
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
	});
	return { modelVersion: MODEL_VERSION, ok: true, issues, milestones, strategies };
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
