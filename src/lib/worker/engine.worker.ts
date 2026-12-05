// Runs the engine off the main thread (PLAN.md §2.9). The result is structured-cloned, not
// transferred: the plan cache shares its arrays across results, and transferring would detach them.
// The tracked 4★s' expected copies and copy counts follow as further messages, computed in slices
// with a yield before each, so that a newer request arriving meanwhile stops them, or takes them over
// when its 4★ input is the same (§2.10).
import { PlanCache } from '../engine';
import type { EngineRequest } from './protocol';
import { FourStarRunner, fourStarsFollow, runPlanMessage } from './run';

const cache = new PlanCache();
const fourStars = new FourStarRunner(cache, (m) => self.postMessage(m));

self.onmessage = (e: MessageEvent<EngineRequest>) => {
	const { gen, input, after } = e.data;
	const msg = runPlanMessage(gen, input, cache, after);
	self.postMessage(msg);
	if (fourStarsFollow(msg)) fourStars.run(gen, input);
	else fourStars.stop();
};
