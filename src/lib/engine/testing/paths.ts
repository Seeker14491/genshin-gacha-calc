// Test oracle for the support analysis: enumerates every positive-probability 5★ outcome path of a
// character-only plan and takes the extremes directly (PLAN.md §6.4). Independent of the kernel and
// composition code: it walks the outcome table itself and never merges states.
import { counterPrior } from '../model/character';
import { PITY } from '../model/params';
import type { NormCharacterObjective, NormalizedPlan } from '../plan/normalize';

export function enumerateSupport(
	plan: NormalizedPlan
): { possibleFrom: number; guaranteedFrom: number }[] {
	const r2 = 2 * plan.counter2Win - 1;
	const lossPossible = [true, true, r2 < 1];
	const radiancePossible = [true, true, r2 > 0];
	const { pity, guaranteed, counter } = plan.start.character;
	const firstMax = PITY.character.hard - pity;
	const later = PITY.character.hard;
	const objectives = plan.objectives as NormCharacterObjective[]; // character-only plans
	const total = objectives.reduce((s, o) => s + o.copies, 0);
	const out = Array.from({ length: total }, () => ({
		possibleFrom: Infinity,
		guaranteedFrom: -Infinity
	}));
	const starts =
		counter === 'unknown'
			? counterPrior(plan.counter2Win, guaranteed).flatMap((w, c) => (w > 0 ? [c] : []))
			: [counter];

	// j = 5★s so far in the plan; m = milestones reached so far (flat index of the next one).
	const walk = (j: number, m: number, g: boolean, c: number) => {
		if (m === total) return;
		const n = j + 1;
		const featured = (c2: number) => {
			out[m].possibleFrom = Math.min(out[m].possibleFrom, n);
			out[m].guaranteedFrom = Math.max(out[m].guaranteedFrom, firstMax + (n - 1) * later);
			walk(n, m + 1, false, c2);
		};
		if (g) return featured(c);
		if (c === 3) return featured(1);
		featured(Math.max(c - 1, 0));
		if (radiancePossible[c]) featured(1);
		if (lossPossible[c]) walk(n, m, true, c + 1);
	};
	for (const c of starts) walk(0, 0, guaranteed, c);
	return out;
}
