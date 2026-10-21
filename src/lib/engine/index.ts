// Public engine API. Pure TypeScript: runs in the worker, in Node tests and on the main thread.
export { computePlan } from './plan/compute';
export { validatePlan } from './plan/normalize';
export { PlanCache } from './plan/compose';
export { probAt, type Prob, type Exact, type Curve } from './dist/prob';
export { mean, quantile, type Dist } from './dist/pmf';
export { formatProb, type Precision, type FormattedProb } from './format';
export { longRunFeaturedRate, counterPrior, type Counter } from './model/character';
export { replayHistory, type FiveStarResult, type HistoryReplay } from './model/history';
export * from './currency';
export {
	MODEL_VERSION,
	DEFAULT_COUNTER2_WIN,
	COUNTER2_WIN_RANGE,
	MAX_PITY_INPUT
} from './model/params';
export type * from './plan/types';
