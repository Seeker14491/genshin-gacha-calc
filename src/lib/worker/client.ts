// Main-thread side of the engine worker (PLAN.md §2.9): debounces requests (~120 ms), tags each with a
// generation number and delivers only the latest response. Falls back to computing on the main
// thread when module workers are unavailable.
import { computePlan, PlanCache, type PlanInput, type PlanResult } from '../engine';
import type { EngineRequest, EngineResponse } from './protocol';

export const DEBOUNCE_MS = 120;

export interface EngineUpdate {
	result: PlanResult | null;
	error: string | null;
	/** Compute time in ms. */
	ms: number;
}

export class EngineClient {
	private worker: Worker | null = null;
	private fallback: PlanCache | null = null;
	private gen = 0;
	private timer: ReturnType<typeof setTimeout> | null = null;
	private pending: { input: PlanInput; gen: number } | null = null;

	constructor(private readonly onUpdate: (u: EngineUpdate) => void) {
		try {
			this.worker = new Worker(new URL('./engine.worker.ts', import.meta.url), { type: 'module' });
			this.worker.onmessage = (e: MessageEvent<EngineResponse>) => this.receive(e.data);
			this.worker.onerror = () => this.useFallback();
		} catch {
			this.useFallback();
		}
	}

	/**
	 * Queue a computation; `immediate` skips the debounce (first load). Its generation starts now, so
	 * a response to older input that arrives during the debounce is dropped.
	 */
	request(input: PlanInput, immediate = false): void {
		if (this.timer) clearTimeout(this.timer);
		this.timer = null;
		const gen = ++this.gen;
		if (immediate) this.send(input, gen);
		else this.timer = setTimeout(() => this.send(input, gen), DEBOUNCE_MS);
	}

	/** Whether a newer request is queued or running. */
	get busy(): boolean {
		return this.timer !== null || this.pending !== null;
	}

	dispose(): void {
		if (this.timer) clearTimeout(this.timer);
		this.worker?.terminate();
		this.worker = null;
	}

	private send(input: PlanInput, gen: number): void {
		this.timer = null;
		this.pending = { input, gen };
		if (this.worker) {
			const req: EngineRequest = { gen, input };
			this.worker.postMessage(req);
			return;
		}
		// Main-thread fallback: yield first so the input that triggered this stays responsive.
		setTimeout(() => {
			if (gen !== this.gen) return;
			try {
				const t0 = performance.now();
				const result = computePlan(input, (this.fallback ??= new PlanCache()));
				this.receive({ gen, ok: true, result, ms: performance.now() - t0 });
			} catch (err) {
				this.receive({ gen, ok: false, error: err instanceof Error ? err.message : String(err) });
			}
		}, 0);
	}

	private receive(msg: EngineResponse): void {
		if (msg.gen !== this.gen) return;
		this.pending = null;
		if (msg.ok) this.onUpdate({ result: msg.result, error: null, ms: msg.ms });
		else {
			console.error('Engine error:', msg.error);
			this.onUpdate({ result: null, error: msg.error, ms: 0 });
		}
	}

	private useFallback(): void {
		this.worker?.terminate();
		this.worker = null;
		// Re-run whatever was in flight.
		if (this.pending) this.send(this.pending.input, this.pending.gen);
	}
}
