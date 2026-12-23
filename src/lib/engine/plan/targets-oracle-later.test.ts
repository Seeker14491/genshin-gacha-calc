// Cards after a 4★ target, and several targets, against the pull-by-pull oracle (PLAN.md §6.11).
import { describe, it } from 'vitest';
import { bruteForcePlan } from '../testing/bruteforce';
import { compare, compute, planOf } from '../testing/compare';
import { character, OFF, targetInput, wanted, weapon, type TargetStart } from '../testing/targets';
import type { FourStarTrack, Objective } from './types';

type Case = [string, Objective[], FourStarTrack[], TargetStart, number];

const CASES: Case[] = [
	[
		'a later card on the same wish, the counter Unknown',
		[character('a', 0), character('b', 0)],
		[wanted('x', 'character', 'a', 1, { b: 'none' })],
		{ cp: 79, c: 'unknown' },
		60
	],
	[
		'a later weapon after one, the guarantee carried',
		[weapon('a', 1), weapon('b', 1, 1)],
		[wanted('x', 'weapon', 'a', 1)],
		{ wp: 70 },
		75
	],
	[
		'targets on two cards of one wish',
		[character('a', 0, OFF), character('b', 0)],
		[wanted('x', 'character', 'a', 1), wanted('y', 'character', 'b', 2, { a: 'featured' })],
		{ cp: 80, c: 3 },
		45
	],
	[
		'targets on two wishes, each giving the other copies',
		[weapon('a', 1, 0, OFF), character('b', 0, OFF), weapon('c', 1), character('d', 0)],
		[
			wanted('x', 'weapon', 'c', 2, { a: 'featured', b: 'off-banner' }),
			wanted('y', 'character', 'b', 1, { a: 'off-banner' }),
			wanted('z', 'weapon', 'a', 1)
		],
		{ cp: 86, wp: 76, four: [6, true] },
		18
	],
	[
		'two targets on one card',
		[character('a', 0, OFF), weapon('b', 1)],
		[wanted('x', 'character', 'a', 1), wanted('y', 'character', 'a', 2)],
		{ cp: 80, wp: 76, four: [5, true] },
		32
	],
	[
		'three targets on one card',
		[weapon('0', 1), character('a', 0, OFF)],
		[
			wanted('x', 'character', 'a', 1, { 0: 'off-banner' }),
			wanted('y', 'character', 'a', 1),
			wanted('z', 'character', 'a', 1)
		],
		{ cp: 80, wp: 77, wg: true, four: [5, false] },
		18
	],
	[
		'two targets and the 5★s',
		[character('a', 0)],
		[wanted('x', 'character', 'a', 1), wanted('y', 'character', 'a', 1)],
		{ cp: 82 },
		50
	]
];

describe('cards after 4★ targets, and several, against the pull-by-pull oracle', () => {
	it.for(CASES)('%s', ([, objectives, fourStars, start, maxN]) => {
		const input = targetInput(objectives, fourStars, start);
		compare(compute(input), bruteForcePlan(planOf(input), maxN), maxN);
	});
});
