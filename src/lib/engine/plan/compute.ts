// computePlan(input) → PlanResult: normalize, compose, attach exact support and cumulative curves.
import { cumulative, end } from '../dist/pmf';
import { MODEL_VERSION } from '../model/params';
import { composePlan, type PlanCache } from './compose';
import { normalizePlan } from './normalize';
import { analyzeSupport } from './support';
import type { MilestoneResult, PlanInput, PlanResult } from './types';

export function computePlan(input: PlanInput, cache?: PlanCache): PlanResult {
	const { plan, issues } = normalizePlan(input);
	if (!plan) return { modelVersion: MODEL_VERSION, ok: false, issues, milestones: [] };

	const dists = composePlan(plan, cache);
	const support = analyzeSupport(plan);
	const milestones: MilestoneResult[] = [];
	plan.objectives.forEach((o, i) => {
		dists[i].forEach((pmf, m) => {
			const { possibleFrom, guaranteedFrom } = support[i][m];
			if (pmf.start < possibleFrom || end(pmf) > guaranteedFrom) {
				throw new Error(`Support mismatch for ${o.id} copy ${m + 1}`);
			}
			const level = o.current + m + 1;
			milestones.push({
				id: `${o.id}#${m + 1}`,
				objectiveId: o.id,
				objectiveIndex: i,
				label: `${o.name} C${level}`,
				copy: m + 1,
				level,
				possibleFrom,
				guaranteedFrom,
				pmf,
				...cumulative(pmf, guaranteedFrom)
			});
		});
	});
	return { modelVersion: MODEL_VERSION, ok: true, issues, milestones };
}
