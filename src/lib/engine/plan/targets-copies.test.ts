// Tracked 4★s' copies in plans with 4★ targets, against the pull-by-pull oracle (PLAN.md §6.11).
import { describe, expect, it } from 'vitest';
import { bruteForceCopyCounts, bruteForceFourStars } from '../testing/bruteforce';
import { expectClose, planOf } from '../testing/compare';
import {
	character,
	chronicled,
	OFF,
	targetInput,
	wanted,
	weapon,
	type TargetStart
} from '../testing/targets';
import { clearFourStarCaches, computeFourStars } from './fourstar';
import type { FourStarRole, FourStarTrack, FourStarType, Objective } from './types';

/** A 4★ only counted. */
const counted = (
	id: string,
	type: FourStarType,
	roles: Record<string, FourStarRole> = {}
): FourStarTrack => ({ id, type, roles });

const CASES: [string, Objective[], FourStarTrack[], TargetStart, number][] = [
	[
		'the target itself, another featured one, and a later card',
		[character('a', 0), character('b', 0)],
		[
			wanted('x', 'character', 'a', 1, { b: 'none' }),
			counted('y', 'character', { a: 'featured', b: 'off-banner' })
		],
		{ cp: 82, four: [4, false] },
		34
	],
	[
		'copies on other wishes, before a target and after it',
		[character('a', 0), weapon('b', 1, 0, OFF), character('c', 0)],
		[
			wanted('x', 'weapon', 'b', 2, { a: 'off-banner', c: 'off-banner' }),
			counted('y', 'character')
		],
		{ cp: 87, cg: true, wp: 74, four: [6, false] },
		24
	],
	[
		'three wishes',
		[chronicled('a', 'character', [1]), character('b', 0), weapon('c', 1)],
		[wanted('x', 'character', 'b', 1, { a: 'in-list' }), counted('y', 'weapon', { a: 'in-list' })],
		{ cp: 84, wp: 78, rp: 88, four: [7, true] },
		14
	]
];

describe('copies of tracked 4★s with a target, against the pull-by-pull oracle', () => {
	it.for(CASES)('%s', { timeout: 60_000 }, ([, objectives, fourStars, start, maxN]) => {
		const input = targetInput(objectives, fourStars, start);
		const plan = planOf(input);
		const results = computeFourStars(input)!;
		const expected = bruteForceFourStars(plan, maxN);
		results.forEach((r, j) => {
			const { cap } = r;
			expect(r.uncounted).toBeUndefined();
			const want = bruteForceCopyCounts(plan, j, cap, maxN);
			for (let N = 0; N <= maxN; N++) {
				expectClose(r.expected[N], expected[j][N], `${r.id} expected at ${N}`);
				for (let c = 0; c <= cap; c++) {
					const at = N * (cap + 1) + c;
					expectClose(r.dist![at], want.dist[at], `${r.id} ${c} copies at ${N}`);
					expectClose(r.gain![at], want.gain[at], `${r.id} copy ${c + 1} on ${N}`);
				}
				// No pull outside the ones listed gives a copy.
				if (N && !r.copyPulls.some((x) => x.from <= N && N <= x.to))
					expect(r.expected[N]).toBe(r.expected[N - 1]);
			}
			expect(r.tail).toBeLessThan(1e-18);
		});
	});

	it('don’t take another’s counts from the cache once a tracked 4★ before them goes', () => {
		const targets = [wanted('x', 'character', 'a', 1), wanted('y', 'character', 'a', 2)];
		const run = (fourStars: FourStarTrack[]) =>
			computeFourStars(targetInput([character('a', 0, OFF)], fourStars, { four: [0, false] }))!;
		clearFourStarCaches();
		run([counted('z', 'character', { a: 'none' }), ...targets]);
		const cached = run(targets);
		clearFourStarCaches();
		expect(cached).toEqual(run(targets));
	});
});
