import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FourStarResult, PlanInput, PlanResult } from '../engine';
import { DEBOUNCE_MS, EngineClient, type EngineUpdate } from './client';
import type { EngineRequest, EngineResponse } from './protocol';

/** A worker the test answers by hand; its "result" is the input it was sent. */
class FakeWorker {
	static last: FakeWorker;
	sent: EngineRequest[] = [];
	onmessage: ((e: MessageEvent<EngineResponse>) => void) | null = null;
	onerror: (() => void) | null = null;
	constructor() {
		FakeWorker.last = this;
	}
	postMessage(req: EngineRequest) {
		this.sent.push(req);
	}
	terminate() {}
	answer(req: EngineRequest, fourStarsFollow = false) {
		this.reply({
			kind: 'plan',
			gen: req.gen,
			ok: true,
			result: req.input as unknown as PlanResult,
			ms: 1,
			fourStarsFollow
		});
	}
	/**
	 * A 4★ message: one item, its id the input's name; the final one has counts, `dist` tagged by
	 * the name too. The spans of pulls that can give a copy come with every message.
	 */
	answerFourStars(req: EngineRequest, final = true, id?: string, cap = 7) {
		const name = (req.input as unknown as { name: string }).name;
		const item = {
			id: id ?? name,
			type: 'character',
			cap,
			expected: name,
			copyPulls: name,
			dist: final ? name : null,
			gain: final ? name : null
		};
		this.reply({
			kind: 'fourStars',
			gen: req.gen,
			ok: true,
			fourStars: [item] as unknown as FourStarResult[],
			ms: 1,
			final
		});
	}
	/** A plan message with the curves after the milestone asked for: the input again. */
	answerAfter(req: EngineRequest) {
		this.reply({
			kind: 'plan',
			gen: req.gen,
			ok: true,
			result: req.input as unknown as PlanResult,
			after: req.input as unknown as PlanResult,
			ms: 1,
			fourStarsFollow: false
		});
	}
	fail(req: EngineRequest, kind: 'plan' | 'fourStars') {
		this.reply({ kind, gen: req.gen, ok: false, error: 'boom' });
	}
	private reply(data: EngineResponse) {
		this.onmessage?.({ data } as MessageEvent<EngineResponse>);
	}
}

const input = (name: string) => ({ name }) as unknown as PlanInput;

describe('engine client (PLAN.md §2.9)', () => {
	beforeEach(() => {
		vi.useFakeTimers();
		vi.stubGlobal('Worker', FakeWorker);
	});
	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	});

	it('drops a response that arrives after newer input is queued', () => {
		const updates: EngineUpdate[] = [];
		const client = new EngineClient((u) => updates.push(u));
		const w = FakeWorker.last;
		client.request(input('A'), true);
		client.request(input('B'));
		w.answer(w.sent[0]); // A finishes during B's debounce
		expect(updates).toEqual([]);
		expect(client.busy).toBe(true);
		vi.advanceTimersByTime(DEBOUNCE_MS);
		expect(w.sent.map((r) => r.input)).toEqual([input('A'), input('B')]);
		w.answer(w.sent[1]);
		expect(updates.map((u) => u.result)).toEqual([input('B')]);
		expect(client.busy).toBe(false);
	});

	it('asks for the curves after a milestone, and says which they are (PLAN.md §2.12)', () => {
		const updates: EngineUpdate[] = [];
		const client = new EngineClient((u) => updates.push(u));
		const w = FakeWorker.last;
		const ref = { objectiveId: 'o', level: 0 };
		client.request(input('A'), true, ref);
		expect(w.sent[0].after).toEqual(ref);
		w.answerAfter(w.sent[0]);
		expect(updates.at(-1)).toMatchObject({ after: input('A'), afterRef: ref });
		// Without one, neither.
		client.request(input('B'), true);
		expect(w.sent[1].after).toBeUndefined();
		w.answer(w.sent[1]);
		expect(updates.at(-1)).toMatchObject({ after: null, afterRef: null });
	});

	it('debounces bursts of input to the last one', () => {
		const updates: EngineUpdate[] = [];
		const client = new EngineClient((u) => updates.push(u));
		const w = FakeWorker.last;
		for (const name of ['A', 'B', 'C']) {
			client.request(input(name));
			vi.advanceTimersByTime(DEBOUNCE_MS / 2);
		}
		vi.advanceTimersByTime(DEBOUNCE_MS);
		expect(w.sent.map((r) => r.input)).toEqual([input('C')]);
		w.answer(w.sent[0]);
		expect(updates.map((u) => u.result)).toEqual([input('C')]);
	});

	it('sends the 4★ copies second, keeping the previous ones while they are pending', () => {
		const updates: EngineUpdate[] = [];
		const client = new EngineClient((u) => updates.push(u));
		const w = FakeWorker.last;
		const copies = (u: EngineUpdate) => u.fourStars?.map((f) => f.id) ?? null;
		client.request(input('A'), true);
		w.answer(w.sent[0], true);
		expect(client.busy).toBe(false);
		expect(updates.at(-1)).toMatchObject({ result: input('A'), fourStarsPending: true });
		expect(copies(updates.at(-1)!)).toBeNull();
		w.answerFourStars(w.sent[0]);
		expect(updates.at(-1)).toMatchObject({ result: input('A'), fourStarsPending: false });
		expect(copies(updates.at(-1)!)).toEqual(['A']);

		client.request(input('B'), true);
		w.answer(w.sent[1], true);
		expect(updates.at(-1)).toMatchObject({ result: input('B'), fourStarsPending: true });
		expect(copies(updates.at(-1)!)).toEqual(['A']);
		// B's copies arrive after C is queued: dropped, and C's plan keeps A's.
		client.request(input('C'), true);
		w.answerFourStars(w.sent[1]);
		expect(updates.at(-1)!.result).toEqual(input('B'));
		w.answer(w.sent[2], true);
		expect(copies(updates.at(-1)!)).toEqual(['A']);
		w.answerFourStars(w.sent[2]);
		expect(copies(updates.at(-1)!)).toEqual(['C']);
		// No 4★s tracked: no second message, and the copies clear.
		client.request(input('D'), true);
		w.answer(w.sent[3]);
		expect(updates.at(-1)).toMatchObject({ fourStars: null, fourStarsPending: false });
		expect(updates).toHaveLength(6);
	});

	it('sends the expected copies before the counts, keeping the previous counts by item', () => {
		const updates: EngineUpdate[] = [];
		const client = new EngineClient((u) => updates.push(u));
		const w = FakeWorker.last;
		const view = (u: EngineUpdate) =>
			u.fourStars?.map((f) => [f.id, f.expected, f.dist, f.copyPulls] as unknown) ?? null;
		client.request(input('A'), true);
		w.answer(w.sent[0], true);
		expect(updates.at(-1)).toMatchObject({ fourStarsPending: true, countsPending: true });
		w.answerFourStars(w.sent[0], false, 'x');
		expect(updates.at(-1)).toMatchObject({
			fourStarsPending: false,
			countsPending: true,
			fourStarsMs: null
		});
		expect(view(updates.at(-1)!)).toEqual([['x', 'A', null, 'A']]);
		expect(client.busy).toBe(false);
		w.answerFourStars(w.sent[0], true, 'x');
		expect(updates.at(-1)).toMatchObject({ countsPending: false });
		expect(view(updates.at(-1)!)).toEqual([['x', 'A', 'A', 'A']]);

		// B's expected copies show with A's counts for the same item until B's counts come, and
		// with A's spans, which those counts are for.
		client.request(input('B'), true);
		w.answer(w.sent[1], true);
		w.answerFourStars(w.sent[1], false, 'x');
		expect(view(updates.at(-1)!)).toEqual([['x', 'B', 'A', 'A']]);
		expect(updates.at(-1)!.countsPending).toBe(true);
		w.answerFourStars(w.sent[1], true, 'x');
		expect(view(updates.at(-1)!)).toEqual([['x', 'B', 'B', 'B']]);
		// A new item has no counts to keep.
		client.request(input('C'), true);
		w.answer(w.sent[2], true);
		w.answerFourStars(w.sent[2], false, 'y');
		expect(view(updates.at(-1)!)).toEqual([['y', 'C', null, 'C']]);
	});

	it("says when the 4★ part fails, keeping this request's expected copies if they came", () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const updates: EngineUpdate[] = [];
		const client = new EngineClient((u) => updates.push(u));
		const w = FakeWorker.last;
		const view = (u: EngineUpdate) =>
			u.fourStars?.map((f) => [f.id, f.expected, f.dist, f.gain] as unknown) ?? null;
		client.request(input('A'), true);
		w.answer(w.sent[0], true);
		w.answerFourStars(w.sent[0], true, 'x');
		expect(updates.at(-1)!.fourStarsError).toBeNull();

		// B's expected copies come, with A's counts kept beside them; then B's counting fails.
		client.request(input('B'), true);
		w.answer(w.sent[1], true);
		w.answerFourStars(w.sent[1], false, 'x');
		expect(view(updates.at(-1)!)).toEqual([['x', 'B', 'A', 'A']]);
		w.fail(w.sent[1], 'fourStars');
		expect(updates.at(-1)).toMatchObject({
			result: input('B'),
			fourStarsPending: false,
			countsPending: false,
			fourStarsError: 'boom'
		});
		expect(view(updates.at(-1)!)).toEqual([['x', 'B', null, null]]);

		// Counts kept while an item is counted further keep the cap they were counted to.
		client.request(input('E'), true);
		w.answer(w.sent[2], true);
		w.answerFourStars(w.sent[2], true, 'x', 5);
		client.request(input('F'), true);
		w.answer(w.sent[3], true);
		w.answerFourStars(w.sent[3], false, 'x', 15);
		expect(updates.at(-1)!.fourStars![0]).toMatchObject({ expected: 'F', dist: 'E', cap: 5 });
		w.answerFourStars(w.sent[3], true, 'x', 15);
		expect(updates.at(-1)).toMatchObject({ fourStars: [{ dist: 'F', cap: 15 }], fourStarsMs: 1 });

		// C's 4★ part fails before its expected copies: none of F's stay.
		client.request(input('C'), true);
		w.answer(w.sent[4], true);
		expect(updates.at(-1)!.fourStarsError).toBeNull();
		w.fail(w.sent[4], 'fourStars');
		expect(updates.at(-1)).toMatchObject({
			result: input('C'),
			fourStars: null,
			fourStarsPending: false,
			fourStarsError: 'boom'
		});
		// The next request clears it.
		client.request(input('D'), true);
		w.answer(w.sent[5], true);
		expect(updates.at(-1)!.fourStarsError).toBeNull();
	});

	it('delivers nothing once disposed', () => {
		const updates: EngineUpdate[] = [];
		const client = new EngineClient((u) => updates.push(u));
		const w = FakeWorker.last;
		client.request(input('A'), true);
		client.request(input('B'));
		client.dispose();
		w.answer(w.sent[0], true);
		vi.runAllTimers();
		expect(w.sent).toHaveLength(1);
		client.request(input('C'), true);
		expect(w.sent).toHaveLength(1);
		expect(updates).toEqual([]);
	});

	it('stops a main-thread computation when disposed, so a newer client is never overwritten', () => {
		vi.stubGlobal('Worker', undefined);
		const plan = (target: number): PlanInput => ({
			start: {
				character: { pity: 0, guaranteed: false, counter: 1 },
				weapon: { pity: 0, guaranteed: false }
			},
			objectives: [{ kind: 'character', id: 'c', name: 'c', current: -1, target }],
			fourStars: [{ id: 'x', type: 'character' }]
		});
		const fromA: EngineUpdate[] = [];
		const a = new EngineClient((u) => fromA.push(u));
		a.request(plan(2), true);
		vi.advanceTimersToNextTimer();
		expect(fromA).toHaveLength(1);
		// A is replaced (a remount) while its 4★ slices are still to run.
		a.dispose();
		const fromB: EngineUpdate[] = [];
		const b = new EngineClient((u) => fromB.push(u));
		b.request(plan(0), true);
		vi.runAllTimers();
		expect(fromA).toHaveLength(1);
		expect(fromB.at(-1)).toMatchObject({ countsPending: false });
		expect(fromB.at(-1)!.fourStars![0].dist).not.toBeNull();
	});

	it('computes both messages on the main thread without workers', () => {
		vi.stubGlobal('Worker', undefined);
		const updates: EngineUpdate[] = [];
		const client = new EngineClient((u) => updates.push(u));
		const plan: PlanInput = {
			start: {
				character: { pity: 0, guaranteed: false, counter: 1 },
				weapon: { pity: 0, guaranteed: false }
			},
			objectives: [{ kind: 'character', id: 'c', name: 'c', current: -1, target: 0 }],
			fourStars: [{ id: 'x', type: 'character' }]
		};
		client.request(plan, true);
		vi.advanceTimersToNextTimer();
		expect(updates).toHaveLength(1);
		expect(updates[0]).toMatchObject({ fourStars: null, fourStarsPending: true });
		expect(updates[0].result!.ok).toBe(true);
		// The 4★ slices, however many there are.
		vi.runAllTimers();
		expect(updates).toHaveLength(3);
		expect(updates[1].result).toBe(updates[0].result);
		expect(updates[1]).toMatchObject({ fourStarsPending: false, countsPending: true });
		expect(updates[1].fourStars![0].dist).toBeNull();
		// One featured 4★ of three over a C0 from pity 0, 4★ state Unknown (PLAN.md §1.8).
		expect(updates[1].fourStars![0].total).toBeCloseTo(2.7, 1);
		expect(updates[2]).toMatchObject({ countsPending: false });
		expect(updates[2].fourStars![0].expected).toEqual(updates[1].fourStars![0].expected);
		expect(updates[2].fourStars![0].dist).not.toBeNull();
	});
});
