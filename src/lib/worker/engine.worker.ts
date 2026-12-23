// Runs the engine off the main thread (PLAN.md §2.9). The result is structured-cloned, not
// transferred: the plan cache shares its arrays across results, and transferring would detach them.
// The tracked 4★s' expected copies and copy counts follow as further messages. They, and a plan with
// 4★ targets (§2.13), are computed in slices with a yield before each, so that a newer request
// arriving meanwhile stops them, or takes the 4★s over when its 4★ input is the same (§2.10).
import { PlanCache } from '../engine';
import type { EngineRequest } from './protocol';
import { EngineRunner } from './run';

const engine = new EngineRunner(new PlanCache(), (m) => self.postMessage(m));

self.onmessage = (e: MessageEvent<EngineRequest>) => engine.run(e.data);
