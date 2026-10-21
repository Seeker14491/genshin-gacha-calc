import type { PlanInput, PlanResult } from '../engine';

export interface EngineRequest {
	/** Generation number: only the response to the latest request is used. */
	gen: number;
	input: PlanInput;
}

export type EngineResponse =
	| { gen: number; ok: true; result: PlanResult; ms: number }
	| { gen: number; ok: false; error: string };
