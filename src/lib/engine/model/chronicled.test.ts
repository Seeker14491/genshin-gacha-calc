import { describe, expect, it } from 'vitest';
import { MAX_CHRONICLED_COPIES, runChronicledChain } from './chronicled';

const choose = (n: number, k: number): number => {
	let c = 1;
	for (let i = 0; i < k; i++) c = (c * (n - i)) / (i + 1);
	return c;
};

describe('Chronicled chain (PLAN.md §1.7)', () => {
	it('copy j comes at 5★ j + (losses among j 50/50s), one fewer 50/50 with a Fate Point', () => {
		for (let copies = 1; copies <= MAX_CHRONICLED_COPIES.character; copies++) {
			for (const fp of [0, 1] as const) {
				const chain = runChronicledChain(copies, fp);
				expect(chain.nMax).toBe(2 * copies - fp);
				for (let j = 1; j <= copies; j++) {
					// Every copy but one bought by the Fate Point is a 50/50; each loss adds a 5★.
					const flips = j - fp;
					const want = Array.from({ length: 2 * copies }, (_, i) => {
						const losses = i + 1 - j;
						return losses < 0 || losses > flips ? 0 : choose(flips, losses) / 2 ** flips;
					});
					expect(Array.from(chain.milestone[j - 1]), `${copies} ${fp} ${j}`).toEqual(want);
					expect(chain.milestoneN[j - 1]).toEqual({ min: j, max: j + flips });
				}
				expect(chain.end).toBe(chain.milestone[copies - 1]);
				expect(chain.endN).toEqual({ min: copies, max: 2 * copies - fp });
			}
		}
	});
});
