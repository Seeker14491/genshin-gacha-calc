// Runs the engine off the main thread (PLAN.md §2.9). The result is structured-cloned, not
// transferred: the plan cache shares its arrays across results, and transferring would detach them.
import { computePlan, PlanCache } from '../engine';
import type { EngineRequest, EngineResponse } from './protocol';

const cache = new PlanCache();

self.onmessage = (e: MessageEvent<EngineRequest>) => {
	const { gen, input } = e.data;
	let msg: EngineResponse;
	try {
		const t0 = performance.now();
		const result = computePlan(input, cache);
		msg = { gen, ok: true, result, ms: performance.now() - t0 };
	} catch (err) {
		msg = { gen, ok: false, error: err instanceof Error ? err.message : String(err) };
	}
	self.postMessage(msg);
};
