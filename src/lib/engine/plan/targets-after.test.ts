// The plan after a milestone, with 4★ targets, against the pull-by-pull oracle (PLAN.md §6.11).
import { describe, expect, it } from 'vitest';
import { bruteForceAfter } from '../testing/bruteforce';
import { compare, compute, planOf } from '../testing/compare';
import { character, OFF, targetInput, wanted, weapon, type TargetStart } from '../testing/targets';
import { computeAfter } from './compute';
import type { FourStarTrack, MilestoneRef, Objective } from './types';

type Case = [string, Objective[], FourStarTrack[], TargetStart, number];

const AFTER: [string, Case, MilestoneRef, number, number][] = [
	[
		'a target and a 5★, then the same wish',
		[
			'',
			[weapon('a', 1), weapon('b', 1)],
			[wanted('x', 'weapon', 'a', 1)],
			{ wp: 70, four: [2, true] },
			70
		],
		{ objectiveId: 'a' },
		2,
		3
	],
	[
		'one copy of a target alone, then the rest of it',
		['', [weapon('a', 1, 0, OFF), weapon('b', 1)], [wanted('x', 'weapon', 'a', 2)], { wp: 40 }, 60],
		{ objectiveId: 'a', fourStar: 'x', level: 1 },
		0,
		1
	],
	[
		'a 5★ before a target that counts copies from before it',
		[
			'',
			[character('a', 1), weapon('b', 1, 0, OFF)],
			[wanted('x', 'weapon', 'b', 2, { a: 'off-banner' })],
			{ cp: 86, cg: true, c: 'unknown', wp: 72, four: [1, false] },
			32
		],
		{ objectiveId: 'a', level: 0 },
		0,
		1
	]
];

describe('the plan after a milestone, with 4★ targets', () => {
	it.for(AFTER)(
		'%s',
		{ timeout: 60_000 },
		([, [, objectives, fourStars, start, maxN], ref, k, skip]) => {
			const input = targetInput(objectives, fourStars, start);
			const after = computeAfter(input, ref)!;
			compare(after, bruteForceAfter(planOf(input), k, maxN), maxN, skip);
			// The same milestones, by id, as the whole plan's.
			expect(after.milestones.map((m) => m.id)).toEqual(
				compute(input)
					.milestones.slice(skip)
					.map((m) => m.id)
			);
		}
	);
});
