// Small plans shared by the engine tests.
import type { Counter } from '../model/character';
import type { ConsLevel, PlanInput } from '../plan/types';

export interface CharPlanSpec {
	pity?: number;
	guaranteed?: boolean;
	counter?: Counter | 'unknown';
	counter2Win?: number;
	/** [current, target] per character objective. */
	objectives: [ConsLevel, number][];
}

export function charPlan(s: CharPlanSpec): PlanInput {
	return {
		start: {
			character: { pity: s.pity ?? 0, guaranteed: s.guaranteed ?? false, counter: s.counter ?? 1 },
			weapon: { pity: 0, guaranteed: false }
		},
		objectives: s.objectives.map(([current, target], i) => ({
			kind: 'character',
			id: `o${i}`,
			name: `Char ${i + 1}`,
			current,
			target
		})),
		model: s.counter2Win === undefined ? undefined : { radianceCounter2Win: s.counter2Win }
	};
}

/** A spread of small plans: starting states, Unknown counters, setting extremes, multiple objectives. */
export const SMALL_PLANS: CharPlanSpec[] = [
	{ objectives: [[-1, 0]] },
	{ objectives: [[-1, 1]], counter: 0 },
	{ objectives: [[0, 2]], counter: 2 },
	{ objectives: [[-1, 0]], counter: 3, pity: 50 },
	{ objectives: [[-1, 0]], guaranteed: true, counter: 2, pity: 80 },
	{ objectives: [[-1, 0]], pity: 89 },
	{ objectives: [[-1, 2]], counter: 'unknown' },
	{ objectives: [[-1, 1]], counter: 'unknown', guaranteed: true, pity: 40 },
	{
		objectives: [
			[-1, 0],
			[-1, 0]
		],
		counter: 1
	},
	{
		objectives: [
			[-1, 1],
			[2, 3]
		],
		counter: 'unknown',
		pity: 70
	},
	{
		objectives: [
			[-1, 0],
			[5, 6],
			[-1, 0]
		],
		counter: 2
	},
	{ objectives: [[-1, 2]], counter: 2, counter2Win: 1 },
	{ objectives: [[-1, 2]], counter: 1, counter2Win: 0.5 },
	{
		objectives: [
			[-1, 1],
			[-1, 0]
		],
		counter: 'unknown',
		counter2Win: 1
	}
];
