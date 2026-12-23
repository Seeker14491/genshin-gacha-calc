import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fourStarTask, PlanCache, planTask, type PlanInput } from '../engine';
import type { EngineResponse } from './protocol';
import { EngineRunner, FourStarRunner, fourStarKey } from './run';

// The real task, counted.
vi.mock('../engine', async (importOriginal) => {
	const engine = await importOriginal<typeof import('../engine')>();
	return {
		...engine,
		fourStarTask: vi.fn(engine.fourStarTask),
		planTask: vi.fn(engine.planTask)
	};
});

const plan = (name: string, target = 1): PlanInput => ({
	start: {
		character: { pity: 0, guaranteed: false, counter: 1 },
		weapon: { pity: 0, guaranteed: false }
	},
	objectives: [
		{ kind: 'character', id: 'c', name, current: -1, target },
		{ kind: 'weapon', id: 'w', primary: { name: `${name}'s weapon`, current: 0, target: 1 } },
		{
			kind: 'chronicled',
			id: 'r',
			path: 'character',
			targets: [
				{ name: `${name}'s friend`, current: -1, target: 0 },
				{ name: `${name}'s rival`, current: -1, target: 0 }
			]
		}
	],
	fourStars: [{ id: 'x', type: 'character' }]
});

type FourStarMessage = Extract<EngineResponse, { kind: 'fourStars'; ok: true }>;

describe('the 4★ runner (PLAN.md §2.9)', () => {
	let posted: FourStarMessage[];
	let runner: FourStarRunner;
	beforeEach(() => {
		vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
		// Each reading of the clock 20 ms on: a slice takes two steps of the task, so it runs over
		// many slices whatever the machine and the caches.
		let now = 0;
		vi.spyOn(performance, 'now').mockImplementation(() => (now += 20));
		vi.mocked(fourStarTask).mockClear();
		posted = [];
		runner = new FourStarRunner(new PlanCache(), (m) => posted.push(m as FourStarMessage));
	});
	afterEach(() => {
		vi.useRealTimers();
		vi.restoreAllMocks();
	});

	const view = () => posted.map((m) => [m.gen, m.final, m.fourStars?.[0].dist !== null]);

	it("keys the 4★ input without the objectives' names", () => {
		expect(fourStarKey(plan('Furina'))).toBe(fourStarKey(plan('Nahida')));
		expect(fourStarKey(plan('Furina'))).not.toBe(fourStarKey(plan('Furina', 2)));
	});

	it('reuses tracked counts for refund edits but recomputes when 4★ pity changes', () => {
		const p = plan('Furina');
		p.objectives.reverse();
		const key = fourStarKey(p);
		p.starglitter = { maxedShare: 0.5 };
		const c = p.objectives.find((o) => o.kind === 'character')!;
		c.featured4 = [2, 3, 6];
		c.trioFromWeapon = 'w';
		expect(fourStarKey(p)).toBe(key);
		p.start.character.fourStar = { pity: 7, guaranteed: true };
		expect(fourStarKey(p)).not.toBe(key);
	});

	it('hands a task in flight to a newer request that only renames an objective', () => {
		runner.run(1, plan('Furina'));
		while (!posted.length) vi.advanceTimersToNextTimer();
		expect(view()).toEqual([[1, false, false]]);
		// The expected copies are in, the counts not: they are posted again for the newer request,
		// and the counts follow under it.
		runner.run(2, plan('Nahida'));
		expect({ ...posted[1], ms: 0 }).toEqual({ ...posted[0], gen: 2, ms: 0 });
		vi.runAllTimers();
		expect(view()).toEqual([
			[1, false, false],
			[2, false, false],
			[2, true, true]
		]);
		expect(fourStarTask).toHaveBeenCalledTimes(1);
		const last = posted.at(-1)!;

		// Done, it answers the next rename at once with its results.
		const before = posted.length;
		runner.run(3, plan('Neuvillette'));
		expect(posted.slice(before)).toEqual([{ ...last, gen: 3 }]);
		expect(fourStarTask).toHaveBeenCalledTimes(1);
	});

	it('restarts for another 4★ input, the stopped task posting nothing more', () => {
		runner.run(1, plan('Furina'));
		runner.run(2, plan('Furina', 2));
		vi.runAllTimers();
		expect(fourStarTask).toHaveBeenCalledTimes(1);
		expect(view().every(([gen]) => gen === 2)).toBe(true);
		expect(posted.at(-1)).toMatchObject({ gen: 2, final: true });

		// Stopped (a request without 4★s), it posts nothing, and the same input again starts afresh.
		runner.run(3, plan('Furina'));
		runner.stop();
		vi.runAllTimers();
		expect(posted.at(-1)!.gen).toBe(2);
		runner.run(4, plan('Furina'));
		vi.runAllTimers();
		expect(posted.at(-1)).toMatchObject({ gen: 4, final: true });
	});
});

describe('the engine runner (PLAN.md §2.9, §2.13)', () => {
	let posted: EngineResponse[];
	let runner: EngineRunner;
	beforeEach(() => {
		vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
		let now = 0;
		vi.spyOn(performance, 'now').mockImplementation(() => (now += 20));
		vi.mocked(planTask).mockClear();
		posted = [];
		runner = new EngineRunner(new PlanCache(), (m) => posted.push(m));
	});
	afterEach(() => {
		vi.useRealTimers();
		vi.restoreAllMocks();
	});

	/** The weapon card also wants `copies` of a 4★ it features. */
	const withTarget = (copies: number): PlanInput => ({
		...plan('Furina'),
		fourStars: [
			{
				id: 'y',
				type: 'weapon',
				roles: { w: 'featured' },
				goal: { on: 'w', current: 0, target: copies }
			}
		]
	});
	const kinds = () => posted.map((m) => `${m.gen} ${m.kind}`);

	it('answers a plan without a target at once, its 4★s after', () => {
		runner.run({ gen: 1, input: plan('Furina') });
		expect(kinds()).toEqual(['1 plan']);
		vi.advanceTimersToNextTimer();
		runner.stop();
		vi.runAllTimers();
		expect(kinds().filter((x) => x.endsWith('plan'))).toEqual(['1 plan']);
	});

	it('runs a plan with a target in slices, which newer input stops', () => {
		runner.run({ gen: 1, input: withTarget(5) });
		vi.advanceTimersToNextTimer();
		expect(posted).toEqual([]);
		runner.run({ gen: 2, input: withTarget(1) });
		while (!posted.length) vi.advanceTimersToNextTimer();
		expect(kinds()).toEqual(['2 plan']);
		const [msg] = posted;
		expect(msg.kind === 'plan' && msg.ok && msg.fourStarsFollow).toBe(true);
		vi.runAllTimers();
		expect(new Set(posted.map((m) => m.gen))).toEqual(new Set([2]));
		expect(posted.at(-1)).toMatchObject({ kind: 'fourStars', final: true });
	});

	it('stops for good, and says when a plan fails', () => {
		runner.run({ gen: 1, input: withTarget(2) });
		runner.stop();
		vi.runAllTimers();
		expect(posted).toEqual([]);
		vi.mocked(planTask).mockImplementationOnce(() => {
			throw new Error('boom');
		});
		runner.run({ gen: 2, input: withTarget(2) });
		expect(posted).toEqual([{ kind: 'plan', gen: 2, ok: false, error: 'boom' }]);
	});
});
