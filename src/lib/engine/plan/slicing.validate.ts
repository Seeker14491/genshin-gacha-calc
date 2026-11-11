// How long the tracked 4★s' task runs between yields, in ms (PLAN.md §2.9, §2.11): a measurement,
// printed and not checked, since a loaded machine stretches any step. The unit tests check the
// slicing itself by counted work (fourstar.test.ts); this shows what a slice costs here. The worker
// runs steps until about 30 ms have passed, so a step well under that keeps newer input waiting no
// longer than a slice.
import { describe, test } from 'vitest';
import { PlanCache } from './compose';
import { fourStarTask } from './fourstar';
import type { Objective, PlanInput } from './types';

const char = (id: string, target: number): Objective => ({
	kind: 'character',
	id,
	name: id,
	current: -1,
	target
});
const weapon = (id: string, target: number): Objective => ({
	kind: 'weapon',
	id,
	primary: { name: id, current: 0, target }
});
const plan = (objectives: Objective[]): PlanInput => ({
	start: {
		character: { pity: 0, guaranteed: false, counter: 1 },
		weapon: { pity: 0, guaranteed: false }
	},
	objectives,
	fourStars: [
		{ id: 'x', type: 'character' },
		{ id: 'y', type: 'weapon' }
	]
});

const plans: [string, PlanInput][] = [
	['C2 + R1 + C2 + R1', plan([char('a', 2), weapon('w', 1), char('b', 2), weapon('v', 1)])],
	['four C6s', plan(['a', 'b', 'c', 'd'].map((id) => char(id, 6)))],
	[
		'C6 + R5, four times',
		plan(['a', 'b', 'c', 'd'].flatMap((id) => [char(id, 6), weapon(`${id}w`, 5)]))
	]
];

describe('4★ task: time between yields', () => {
	for (const [name, input] of plans)
		test(name, () => {
			const cache = new PlanCache();
			const lines: string[] = [];
			for (const run of ['cold', 'warm']) {
				const task = fourStarTask(input, cache)!;
				const t0 = performance.now();
				let longest = 0;
				let expected = 0;
				let n = 0;
				for (;;) {
					const t = performance.now();
					const step = task.next();
					longest = Math.max(longest, performance.now() - t);
					n++;
					if (!step.done && step.value) expected = performance.now() - t0;
					if (step.done) break;
				}
				const all = performance.now() - t0;
				lines.push(
					`${run}: expected copies at ${expected.toFixed(0)} ms, all at ${all.toFixed(0)} ms, ` +
						`${n} steps, longest ${longest.toFixed(1)} ms`
				);
			}
			console.log(`${name}\n  ${lines.join('\n  ')}`);
		});
});
