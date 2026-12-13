// Public engine API. Pure TypeScript: runs in the worker, in Node tests and on the main thread.
export { computeAfter, computePlan } from './plan/compute';
export {
	defaultFourStarRole,
	FEATURED_COUNT,
	FOUR_STAR_ROLES,
	fourStarName,
	isFeaturedFourStars,
	validatePlan
} from './plan/normalize';
export { computeFourStars, finish, fourStarTask, type FourStarTask } from './plan/fourstar';
export { COPY_CAP } from './plan/copycount';
export { PlanCache } from './plan/compose';
export {
	betweenAt,
	GUARANTEED,
	probAt,
	readAt,
	resolvedAt,
	type Between,
	type Prob,
	type Exact,
	type Curve
} from './dist/prob';
export { complement, exceeds, GIVEN_FLOOR_MAX, given, givenCurve } from './dist/given';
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
export { fourStarRefundShare, maxedCount } from './model/starglitter';
export * from './currency';
export {
	MODEL_VERSION,
	DEFAULT_COUNTER2_WIN,
	COUNTER2_WIN_RANGE,
	CHRONICLED_POOL,
	EVENT_POOL,
	eventPool4,
	eventPoolW4,
	eventPools,
	FEATURED_4,
	FEATURED_4W,
	FOUR_STAR,
	MAX_PITY_INPUT
} from './model/params';
export { FFT_FLOOR } from './dist/cost';
export { MAX_WEAPON_COPIES } from './model/weapon';
export type * from './plan/types';
