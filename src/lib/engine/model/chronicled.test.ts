import { describe, expect, it } from 'vitest';
import {
	chronicledMilestones,
	chronicledOutcomes,
	chronicledPolicy,
	chronicledRefunds,
	explainChronicled,
	MAX_CHRONICLED_COPIES,
	progressCurves,
	runChronicledChain,
	type ChronicledSpec
} from './chronicled';

const choose = (n: number, k: number): number => {
	let c = 1;
	for (let i = 0; i < k; i++) c = (c * (n - i)) / (i + 1);
	return c;
};

const one = (copies: number, fp: 0 | 1): ChronicledSpec => ({
	needs: [copies],
	items: 2,
	fp,
	toward: 0
});

const sum = (a: ArrayLike<number>) => Array.from(a).reduce((s, x) => s + x, 0);

describe('Chronicled chain, one target (PLAN.md §1.7)', () => {
	it('copy j comes at 5★ j + (losses among j 50/50s), one fewer 50/50 with a Fate Point', () => {
		for (let copies = 1; copies <= MAX_CHRONICLED_COPIES.character; copies++) {
			for (const fp of [0, 1] as const) {
				const chain = runChronicledChain(one(copies, fp));
				expect(chain.nMax).toBe(2 * copies - fp);
				expect(chain.curve).toHaveLength(copies);
				for (let j = 1; j <= copies; j++) {
					// Every copy but one bought by the Fate Point is a 50/50; each loss adds a 5★.
					const flips = j - fp;
					const want = Array.from({ length: 2 * copies }, (_, i) => {
						const losses = i + 1 - j;
						return losses < 0 || losses > flips ? 0 : choose(flips, losses) / 2 ** flips;
					});
					expect(Array.from(chain.curve[j - 1]), `${copies} ${fp} ${j}`).toEqual(want);
					expect(chain.curveN[j - 1]).toEqual({ min: j, max: j + flips });
				}
				expect(Array.from(chain.end)).toEqual(Array.from(chain.curve[copies - 1]));
				expect(chain.endN).toEqual({ min: copies, max: 2 * copies - fp });
			}
		}
	});

	it('does not depend on the wish’s other items', () => {
		for (const items of [3, 5, 20]) {
			const chain = runChronicledChain({ needs: [3], items, fp: 0, toward: 0 });
			expect(chain.curve).toEqual(runChronicledChain(one(3, 0)).curve);
		}
	});

	it('records the copies that came with the Fate Point (the 5★ before was a miss)', () => {
		for (let copies = 1; copies <= MAX_CHRONICLED_COPIES.character; copies++) {
			for (const fp of [0, 1] as const) {
				const { records } = chronicledRefunds(one(copies, fp), [-1]);
				for (let j = 1; j <= copies; j++) {
					// Copy j's own 50/50 was lost, and losses − 1 of the 50/50s before it.
					const earlier = j - 1 - fp;
					const want = Array.from({ length: 2 * copies }, (_, i) => {
						const n = i + 1;
						if (fp && j === 1) return n === 1 ? 1 : 0;
						const losses = n - j;
						return losses < 1 || losses - 1 > earlier
							? 0
							: choose(earlier, losses - 1) / 2 ** (earlier + 1);
					});
					// The first 5★ has no 5★ before it, so a Fate Point's copy there is "after a miss" by
					// the Fate Point, not by a record.
					const got = records[j - 1].map((byN, i) =>
						fp && j === 1 && i === 0
							? sum(byN.map((r) => r.w))
							: sum(byN.filter((r) => r.prev === -1).map((r) => r.w))
					);
					expect(got, `${copies} ${fp} ${j}`).toEqual(want);
				}
			}
		}
	});
});

/**
 * Min-E by value iteration over full states (the copies each target still needs, in the card's
 * order, and a Fate Point with its target), with none of the policy's shortcuts: no sorting, no
 * closed-form fixed point. Q holds each move's value: designating X without a Fate Point, keeping or
 * giving up one.
 */
function valueIteration(needs: number[], k: number) {
	const N = needs.length;
	const q = 1 / (2 * (k - 1));
	const states: number[][] = [];
	const walk = (prefix: number[]) => {
		if (prefix.length === N) return void states.push(prefix);
		for (let x = 0; x <= needs[prefix.length]; x++) walk([...prefix, x]);
	};
	walk([]);
	const key = (r: number[]) => r.join(',');
	const V = new Map(states.map((r) => [key(r), 0]));
	const minus = (r: number[], j: number) => r.map((x, i) => (i === j && x > 0 ? x - 1 : x));
	const W = (r: number[], X: number) => Math.min(1 + V.get(key(minus(r, X)))!, V.get(key(r))!);
	const designating = (r: number[], X: number) => {
		let v = 1 + 0.5 * V.get(key(minus(r, X)))!;
		for (let Y = 0; Y < N; Y++) if (Y !== X) v += q * W(minus(r, Y), X);
		return v + q * (k - N) * W(r, X);
	};
	for (let it = 0; it < 100_000; it++) {
		let change = 0;
		for (const r of states) {
			if (r.every((x) => x === 0)) continue;
			let best = Infinity;
			r.forEach((x, X) => {
				if (x > 0) best = Math.min(best, designating(r, X));
			});
			change = Math.max(change, Math.abs(best - V.get(key(r))!));
			V.set(key(r), best);
		}
		if (change < 1e-15) break;
	}
	return { states, V: (r: number[]) => V.get(key(r))!, designating, W, minus };
}

describe('Chronicled min-E with several targets (PLAN.md §1.7)', () => {
	it('gives the exact expected 5★s for A×1 + B×1 (research/chronicled_multi_target.py)', () => {
		expect(chronicledPolicy(2).value([1, 1])).toBeCloseTo(2.25, 14);
		expect(chronicledPolicy(3).value([1, 1])).toBeCloseTo(2.625, 14);
		expect(chronicledPolicy(5).value([1, 1])).toBeCloseTo(2.8125, 14);
	});

	const cases: [number[], number][] = [
		[[1, 1], 2],
		[[3, 1], 2],
		[[2, 2], 3],
		[[7, 7], 5],
		[[4, 1], 5],
		[[3, 2, 1], 3],
		[[2, 2, 2], 6],
		[[1, 1, 1, 1], 4],
		[[3, 1, 2, 1], 20]
	];
	for (const [needs, k] of cases) {
		it(`matches value iteration over full states: needs ${needs}, ${k} items`, () => {
			const policy = chronicledPolicy(k);
			const bf = valueIteration(needs, k);
			for (const r of bf.states) {
				const left = r.filter((x) => x > 0);
				if (!left.length) continue;
				const sorted = [...left].sort((a, b) => b - a);
				expect(policy.value(sorted)).toBeCloseTo(bf.V(r), 10);
				if (left.length < 2) continue;
				// The designated target is a best move, and one needing the most copies.
				const d = policy.designate(r);
				const best = Math.min(...r.flatMap((x, X) => (x > 0 ? [bf.designating(r, X)] : [])));
				expect(bf.designating(r, d)).toBeCloseTo(best, 10);
				expect(r[d]).toBe(Math.max(...r));
				// Keeping a Fate Point toward each target still needed, where the two moves differ.
				r.forEach((x, X) => {
					if (x === 0) return;
					const keep = 1 + bf.V(bf.minus(r, X));
					const giveUp = bf.V(r);
					if (Math.abs(keep - giveUp) > 1e-9) expect(policy.keeps(r, X)).toBe(keep < giveUp);
				});
			}
		});
	}

	// With every item still needed, giving up a Fate Point to designate its item again is a real move:
	// every 5★ then helps, and another target keeps the Fate Point.
	it('never gives up a Fate Point toward the item it would designate again while some 5★ helps no target', () => {
		for (const k of [3, 5, 20]) {
			const policy = chronicledPolicy(k);
			const bf = valueIteration([4, 3, 2], k);
			for (const r of bf.states) {
				const left = r.filter((x) => x > 0).length;
				if (left < 2 || left === k) continue;
				r.forEach((x, X) => {
					if (x > 0 && !policy.keeps(r, X)) expect(policy.designate(r)).not.toBe(X);
				});
			}
		}
	});

	it('splits a non-designated 5★ evenly over the wish’s other items', () => {
		for (const [items, targets] of [
			[2, 2],
			[5, 2],
			[5, 3],
			[20, 4],
			[5, 1]
		]) {
			const outs = chronicledOutcomes(items, targets, { designated: 0, fp: 0 });
			expect(sum(outs.map((o) => o.p))).toBeCloseTo(1, 15);
			expect(outs[0]).toEqual({ item: 0, p: 0.5 });
			for (const o of outs.slice(1, targets)) expect(o.p).toBeCloseTo(1 / (2 * (items - 1)), 15);
			expect(outs.some((o) => o.item === -1)).toBe(items > targets || targets === 1);
		}
		expect(chronicledOutcomes(5, 3, { designated: 1, fp: 1 })).toEqual([{ item: 1, p: 1 }]);
	});
});

describe('Chronicled chain, several targets (PLAN.md §1.7)', () => {
	const specs: ChronicledSpec[] = [
		{ needs: [1, 1], items: 2, fp: 0, toward: 0 },
		{ needs: [3, 1], items: 5, fp: 1, toward: 1 },
		{ needs: [2, 4], items: 5, fp: 1, toward: 0 },
		{ needs: [7, 7], items: 5, fp: 0, toward: 0 },
		{ needs: [2, 1, 3], items: 3, fp: 0, toward: 0 },
		{ needs: [1, 2, 1, 1], items: 20, fp: 1, toward: 2 }
	];
	for (const spec of specs) {
		const label = `needs ${spec.needs}, ${spec.items} items, Fate Point ${spec.fp} toward ${spec.toward}`;
		it(`reaches every copy and the completion surely, in at most two 5★s a copy: ${label}`, () => {
			const chain = runChronicledChain(spec);
			const N = spec.needs.length;
			const copies = sum(spec.needs);
			const count = chronicledMilestones(spec.needs);
			expect(count).toBe(copies + 1);
			expect(chain.curve).toHaveLength(count + progressCurves(N));
			expect(chain.nMax).toBeLessThanOrEqual(2 * copies);
			for (let m = 0; m < count; m++) expect(sum(chain.curve[m])).toBeCloseTo(1, 13);
			expect(Array.from(chain.end)).toEqual(Array.from(chain.curve[count - 1]));
			// The expected 5★s are min-E's value.
			const mean = sum(Array.from(chain.end, (p, i) => (i + 1) * p));
			if (!spec.fp) {
				const sorted = [...spec.needs].sort((a, b) => b - a);
				expect(mean).toBeCloseTo(chronicledPolicy(spec.items).value(sorted), 12);
			}
			const progress = chain.curve.slice(count);
			if (N === 2) {
				// Exactly one target finishes first, and then the other.
				const [firstA, thenB, firstB, thenA] = progress.map(sum);
				expect(firstA + firstB).toBeCloseTo(1, 13);
				expect(thenB).toBeCloseTo(firstA, 13);
				expect(thenA).toBeCloseTo(firstB, 13);
			} else for (const c of progress) expect(sum(c)).toBeCloseTo(1, 13);
			// The fewest and most 5★s bracket each curve's mass.
			chain.curve.forEach((c, i) => {
				const { min, max } = chain.curveN[i];
				c.forEach((p, n) => {
					if (p > 0) {
						expect(n + 1).toBeGreaterThanOrEqual(min);
						expect(n + 1).toBeLessThanOrEqual(max);
					}
				});
			});
		});

		it(`keeps the refund records' weights equal to the chain's: ${label}`, () => {
			const chain = runChronicledChain(spec);
			const current = spec.needs.map((c, j) => (j % 2 ? 6 - c : -1));
			const { records, ends } = chronicledRefunds(spec, current);
			chain.curve.forEach((c, i) =>
				c.forEach((p, n) => expect(sum(records[i][n].map((r) => r.w))).toBeCloseTo(p, 14))
			);
			chain.end.forEach((p, n) => expect(sum(ends[n].map((r) => r.w))).toBeCloseTo(p, 14));
			// A record's misses and the target copies it priced add up to the 5★s before it.
			for (const byN of records)
				byN.forEach((recs, n) => {
					for (const r of recs) {
						expect(r.misses).toBeGreaterThanOrEqual(0);
						expect(r.misses).toBeLessThanOrEqual(n);
						if (n === 0) expect(r.prev).toBeNaN();
					}
				});
		});
	}

	it('makes "A first" impossible when a kept Fate Point brings B first for sure', () => {
		const chain = runChronicledChain({ needs: [3, 1], items: 5, fp: 1, toward: 1 });
		const count = chronicledMilestones([3, 1]);
		// A first, B then too: never. B first: at the first 5★.
		expect(sum(chain.curve[count])).toBe(0);
		expect(sum(chain.curve[count + 1])).toBe(0);
		expect(chain.curveN[count]).toEqual({ min: 0, max: 0 });
		expect(chain.curve[count + 2][0]).toBe(1);
	});
});

describe('explainChronicled', () => {
	it('says to designate the item needing the most copies and keep a Fate Point', () => {
		expect(explainChronicled([1, 1], 5)).toEqual([
			'Without a Fate Point, designate the item you need the most copies of (when tied, the one listed first).',
			'With a Fate Point toward an item you still need, keep it.'
		]);
	});

	it('gives up a Fate Point when every 5★ helps', () => {
		// On a wish of two, both wanted, a 5★ that isn't the designated item is the other.
		expect(explainChronicled([1, 1], 2)[1]).toBe(
			'With two items left and a Fate Point toward one that needs 1 more copy: give it up.'
		);
	});

	it('gives the copies at which two items left give up a Fate Point', () => {
		const text = explainChronicled([7, 7], 5);
		expect(text).toContain(
			'With two items left and a Fate Point toward one that needs 1 more copy: give it up if the other needs at least 4 more copies.'
		);
		expect(text.at(-1)).toMatch(
			/^When you give up a Fate Point, designate the item you need the most/
		);
	});

	it('merges the copies that give it up alike into one rule', () => {
		expect(explainChronicled([7, 7], 2).slice(1, 3)).toEqual([
			'With two items left and a Fate Point toward one that needs 1 more copy: give it up.',
			'With two items left and a Fate Point toward one that needs 2 to 7 more copies: give it up if the other needs at least as many.'
		]);
		// Thresholds 2, 4 and 7 rise unevenly: a rule each.
		expect(
			explainChronicled([7, 7], 3).filter((x) => x.startsWith('With two items left'))
		).toHaveLength(3);
	});

	it('points to the card’s move when three or more items left decide it', () => {
		expect(explainChronicled([7, 7, 7, 7], 20)).toContain(
			'With three or more items left, giving up a Fate Point depends on all their copies: the card shows the move for the copies it has.'
		);
	});
});
