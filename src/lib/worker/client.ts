// Main-thread side of the engine worker (PLAN.md §2.9): debounces requests (~120 ms), tags each with a
// generation number and delivers only the latest response. Falls back to computing on the main
// thread when module workers are unavailable. A request with tracked 4★s gets further messages, their
// expected copies and then their copy counts (§2.10); until each arrives the update keeps the
// previous ones and says they are pending. Once disposed, the client sends and delivers nothing.
import {
	PlanCache,
	type FourStarResult,
	type MilestoneRef,
	type PlanInput,
	type PlanResult
} from '../engine';
import type { EngineRequest, EngineResponse } from './protocol';
import { FourStarRunner, fourStarsFollow, runPlanMessage } from './run';

export const DEBOUNCE_MS = 120;

export interface EngineUpdate {
	result: PlanResult | null;
	/**
	 * The curves after the milestone the request asked for (PLAN.md §2.12), and that milestone; both
	 * null when it asked for none. `after` is also null when the milestone isn't on the chain.
	 */
	after: PlanResult | null;
	afterRef: MilestoneRef | null;
	error: string | null;
	/** Compute time in ms, without the tracked 4★s'. */
	ms: number;
	/** The tracked 4★s' compute time in ms, or null until their counts are in (and with none). */
	fourStarsMs: number | null;
	/**
	 * The tracked 4★s' expected copies, or null with none tracked. While `fourStarsPending`, the
	 * previous request's: views match them by id and mark them as updating.
	 */
	fourStars: FourStarResult[] | null;
	/** This result's 4★ copies are still being computed. */
	fourStarsPending: boolean;
	/**
	 * The copy counts are still being computed: each item's `dist` and `gain` are then the previous
	 * request's for the same item, or null.
	 */
	countsPending: boolean;
	/**
	 * Why the 4★ part of this result failed, or null. The expected copies stay if they came before
	 * the failure (without counts); otherwise `fourStars` is null.
	 */
	fourStarsError: string | null;
}

export class EngineClient {
	private worker: Worker | null = null;
	private fallback: { cache: PlanCache; fourStars: FourStarRunner } | null = null;
	private gen = 0;
	private timer: ReturnType<typeof setTimeout> | null = null;
	/** The request in flight; `planDone` once its plan message is in and only 4★ messages are left. */
	private pending: {
		input: PlanInput;
		after: MilestoneRef | null;
		gen: number;
		planDone: boolean;
	} | null = null;
	private last: EngineUpdate | null = null;
	private disposed = false;

	constructor(private readonly onUpdate: (u: EngineUpdate) => void) {
		try {
			this.worker = new Worker(new URL('./engine.worker.ts', import.meta.url), { type: 'module' });
			this.worker.onmessage = (e: MessageEvent<EngineResponse>) => this.receive(e.data);
			this.worker.onerror = () => {
				if (!this.disposed) this.useFallback();
			};
		} catch {
			this.useFallback();
		}
	}

	/**
	 * Queue a computation, with the curves after milestone `after` if given; `immediate` skips the
	 * debounce (first load, or a milestone picked). Its generation starts now, so a response to older
	 * input that arrives during the debounce is dropped.
	 */
	request(input: PlanInput, immediate = false, after: MilestoneRef | null = null): void {
		if (this.disposed) return;
		if (this.timer) clearTimeout(this.timer);
		this.timer = null;
		const gen = ++this.gen;
		if (immediate) this.send(input, after, gen);
		else this.timer = setTimeout(() => this.send(input, after, gen), DEBOUNCE_MS);
	}

	/** Whether a newer plan result is queued or running (the 4★ part aside). */
	get busy(): boolean {
		return this.timer !== null || (this.pending !== null && !this.pending.planDone);
	}

	/**
	 * Stop for good: the worker ends, and a main-thread computation in flight stops at its next slice
	 * (its generation is no longer current) without delivering anything.
	 */
	dispose(): void {
		this.disposed = true;
		this.gen++;
		if (this.timer) clearTimeout(this.timer);
		this.timer = null;
		this.pending = null;
		this.worker?.terminate();
		this.worker = null;
		this.fallback?.fourStars.stop();
	}

	private send(input: PlanInput, after: MilestoneRef | null, gen: number): void {
		this.timer = null;
		this.pending = { input, after, gen, planDone: false };
		if (this.worker) {
			const req: EngineRequest = { gen, input, ...(after && { after }) };
			this.worker.postMessage(req);
			return;
		}
		// Main-thread fallback: yield first so the input that triggered this stays responsive, and
		// again before each slice of the 4★s so newer input can stop or take them over.
		setTimeout(() => {
			if (this.disposed || gen !== this.gen) return;
			if (!this.fallback) {
				const cache = new PlanCache();
				const fourStars = new FourStarRunner(cache, (m) => this.receive(m));
				this.fallback = { cache, fourStars };
			}
			const msg = runPlanMessage(gen, input, this.fallback.cache, after ?? undefined);
			this.receive(msg);
			if (fourStarsFollow(msg)) this.fallback.fourStars.run(gen, input);
			else this.fallback.fourStars.stop();
		}, 0);
	}

	private receive(msg: EngineResponse): void {
		if (this.disposed || msg.gen !== this.gen) return;
		const afterRef = this.pending?.after ?? null;
		if (!msg.ok) {
			this.pending = null;
			console.error(msg.kind === 'plan' ? 'Engine error:' : 'Engine error (4★ copies):', msg.error);
			if (msg.kind === 'plan')
				this.update({
					result: null,
					after: null,
					afterRef: null,
					error: msg.error,
					ms: 0,
					fourStarsMs: null,
					fourStars: null,
					fourStarsPending: false,
					countsPending: false,
					fourStarsError: null
				});
			else if (this.last)
				this.update({
					...this.last,
					// This request's expected copies if they came, without the previous request's counts
					// kept beside them; nothing of the previous request's otherwise.
					fourStars: this.last.fourStarsPending
						? null
						: (this.last.fourStars?.map((f) => ({ ...f, dist: null, gain: null })) ?? null),
					fourStarsPending: false,
					countsPending: false,
					fourStarsError: msg.error
				});
			return;
		}
		if (msg.kind === 'plan') {
			const follow = fourStarsFollow(msg);
			if (follow && this.pending) this.pending.planDone = true;
			else this.pending = null;
			this.update({
				result: msg.result,
				after: msg.after ?? null,
				afterRef: msg.after === undefined ? null : afterRef,
				error: null,
				ms: msg.ms,
				fourStarsMs: null,
				fourStars: follow ? (this.last?.fourStars ?? null) : null,
				fourStarsPending: follow,
				countsPending: follow,
				fourStarsError: null
			});
			return;
		}
		if (msg.final) this.pending = null;
		if (!this.last) return;
		let fourStars = msg.fourStars;
		if (!msg.final && fourStars) {
			// Until the counts come, the previous ones for the same item, with the cap and the spans of
			// pulls that can give a copy they were counted for.
			const prev = new Map(this.last.fourStars?.map((f) => [f.id, f]));
			fourStars = fourStars.map((f) => {
				const p = prev.get(f.id);
				return p?.dist && p.type === f.type
					? { ...f, cap: p.cap, dist: p.dist, gain: p.gain, copyPulls: p.copyPulls }
					: f;
			});
		}
		this.update({
			...this.last,
			fourStars,
			fourStarsMs: msg.final ? msg.ms : null,
			fourStarsPending: false,
			countsPending: !msg.final
		});
	}

	private update(u: EngineUpdate): void {
		this.last = u;
		this.onUpdate(u);
	}

	private useFallback(): void {
		this.worker?.terminate();
		this.worker = null;
		// Re-run whatever was in flight.
		if (this.pending) this.send(this.pending.input, this.pending.after, this.pending.gen);
	}
}
