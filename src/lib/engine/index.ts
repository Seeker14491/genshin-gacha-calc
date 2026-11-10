// Public engine API. Pure TypeScript: runs in the worker, in Node tests and on the main thread.
export { computePlan } from './plan/compute';
export { validatePlan } from './plan/normalize';
export { PlanCache } from './plan/compose';
export { probAt, type Prob, type Exact, type Curve } from './dist/prob';
export { mean, quantile, type Dist } from './dist/pmf';
export { formatProb, sci, type Precision, type FormattedProb, type SupportInfo } from './format';
export { longRunFeaturedRate, counterPrior, type Counter } from './model/character';
export {
	asksBeforeV5,
	counterOdds,
	counterProb,
	evidenceStart,
	formatCounters,
	FIVE_STAR_RESULTS,
	MAX_HISTORY,
	replayHistory,
	type CounterOdds,
	type FiveStarResult,
	type HistoryReplay
} from './model/history';
export { fourStarRefundShare } from './model/starglitter';
export * from './currency';
export {
	MODEL_VERSION,
	DEFAULT_COUNTER2_WIN,
	COUNTER2_WIN_RANGE,
	CHRONICLED_POOL,
	EVENT_POOL,
	eventPool4,
	eventPools,
	MAX_PITY_INPUT
} from './model/params';
export { FFT_FLOOR } from './dist/cost';
export { MAX_WEAPON_COPIES } from './model/weapon';
export type * from './plan/types';
