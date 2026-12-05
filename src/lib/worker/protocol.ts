import type { FourStarResult, MilestoneRef, PlanInput, PlanResult } from '../engine';

export interface EngineRequest {
	/** Generation number: only the response to the latest request is used. */
	gen: number;
	input: PlanInput;
	/** Also the curves after this milestone (PLAN.md §2.12). */
	after?: MilestoneRef;
}

/**
 * Up to three messages per request (PLAN.md §2.10): the plan, then, when it says they follow, the
 * tracked 4★s' expected copies and their copy counts, so the 5★ results never wait on them.
 */
export type EngineResponse =
	| {
			kind: 'plan';
			gen: number;
			ok: true;
			result: PlanResult;
			/** With `after` requested: the curves after it, or null when it names no chain milestone. */
			after?: PlanResult | null;
			ms: number;
			/** A 'fourStars' message follows for this generation. */
			fourStarsFollow: boolean;
	  }
	| {
			kind: 'fourStars';
			gen: number;
			ok: true;
			fourStars: FourStarResult[] | null;
			/** Compute time so far, in ms. */
			ms: number;
			/**
			 * The generation's last message, with the copy counts. An earlier one has the expected
			 * copies alone (`dist` null), so they never wait on the counts.
			 */
			final: boolean;
	  }
	| { kind: 'plan' | 'fourStars'; gen: number; ok: false; error: string };
