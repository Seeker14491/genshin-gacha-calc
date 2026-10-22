import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlanInput, PlanResult } from '../engine';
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
	answer(req: EngineRequest) {
		const data: EngineResponse = {
			gen: req.gen,
			ok: true,
			result: req.input as unknown as PlanResult,
			ms: 1
		};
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
});
