// One card with 4★ targets, and copies from the cards before it, against the pull-by-pull oracle
// (PLAN.md §6.11). `targets-oracle-later.test.ts` has the cards after one.
import { describe, it } from 'vitest';
import { bruteForcePlan } from '../testing/bruteforce';
import { compare, compute, planOf } from '../testing/compare';
import {
	character,
	chronicled,
	OFF,
	targetInput,
	wanted,
	weapon,
	type TargetStart
} from '../testing/targets';
import type { FourStarTrack, Objective } from './types';

type Case = [string, Objective[], FourStarTrack[], TargetStart, number];

const CASES: Case[] = [
	['a target alone', [character('a', 0, OFF)], [wanted('x', 'character', 'a', 2)], { cp: 60 }, 70],
	['a weapon alone', [weapon('a', 1, 0, OFF)], [wanted('x', 'weapon', 'a', 3)], { wp: 60 }, 60],
	[
		'a Chronicled 4★ alone',
		[chronicled('a', 'weapon', [1], OFF)],
		[wanted('x', 'character', 'a', 2, { a: 'in-list' })],
		{ rp: 70, four: [3, false] },
		60
	],
	[
		'with a 5★, the counter Unknown',
		[character('a', 1)],
		[wanted('x', 'character', 'a', 2)],
		{ cp: 74, c: 'unknown' },
		70
	],
	[
		'with two weapons',
		[weapon('a', 1, 1)],
		[wanted('x', 'weapon', 'a', 2)],
		{ wp: 66, wg: true, four: [8, true] },
		70
	],
	[
		'with two Chronicled 5★s',
		[chronicled('a', 'character', [1, 1])],
		[wanted('x', 'weapon', 'a', 1, { a: 'in-list' })],
		{ rp: 78 },
		50
	],
	[
		'copies from an earlier card on the same wish',
		[character('a', 0), character('b', 0, { samePhase: true })],
		[wanted('x', 'character', 'b', 2)],
		{ cp: 78, c: 2 },
		50
	],
	[
		'copies from an earlier card on another wish',
		[character('a', 0), weapon('b', 1, 0, OFF)],
		[wanted('x', 'weapon', 'b', 3, { a: 'off-banner' })],
		{ cp: 80, cg: true, wp: 65, four: [4, false] },
		45
	],
	[
		'copies from both other wishes, then on',
		[character('a', 0), chronicled('b', 'character', [1]), weapon('c', 1), character('d', 0)],
		[wanted('x', 'weapon', 'c', 2, { a: 'off-banner', b: 'in-list', d: 'off-banner' })],
		{ cp: 87, cg: true, rp: 87, wp: 77, four: [2, false] },
		20
	]
];

describe('4★ targets against the pull-by-pull oracle', () => {
	it.for(CASES)('%s', ([, objectives, fourStars, start, maxN]) => {
		const input = targetInput(objectives, fourStars, start);
		compare(compute(input), bruteForcePlan(planOf(input), maxN), maxN);
	});
});
