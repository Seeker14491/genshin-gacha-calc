// The engine's messages per request (PLAN.md §2.9, §2.10, §2.13), shared by the worker and the
// main-thread fallback.
import {
	afterTask,
	fourStarTask,
	planTask,
	type FourStarResult,
	type FourStarTask,
	type PlanCache,
	type PlanInput
} from '../engine';
import type { EngineRequest, EngineResponse } from './protocol';

type PlanMessage = Extract<EngineResponse, { kind: 'plan'; ok: true }>;

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

/**
 * The plan message for a request: its curves, and those after a milestone if it asks for them. A plan
 * with 4★ targets yields between slices of its work (§2.13); any other is done in one step.
 */
function* planMessage(
	{ gen, input, after }: EngineRequest,
	cache: PlanCache
): Generator<undefined, Omit<PlanMessage, 'ms'>> {
	const result = yield* planTask(input, cache);
	return {
		kind: 'plan',
		gen,
		ok: true,
		result,
		...(after && { after: result.ok ? yield* afterTask(input, after, cache) : null }),
		fourStarsFollow: result.ok && (input.fourStars?.length ?? 0) > 0
	};
}

/** Whether a 4★ message follows this one. */
export const fourStarsFollow = (msg: EngineResponse) =>
	msg.kind === 'plan' && msg.ok && msg.fourStarsFollow;

/** Work per slice of a task, in ms, before giving way to newer input. */
export const SLICE_MS = 30;

/**
 * Names and Starglitter refunds don't affect how many copies drop. Requests with the
 * same key have the same tracked 4★ results.
 */
export function fourStarKey(input: PlanInput): string {
	const objectives = input.objectives.map((o) =>
		o.kind === 'weapon'
			? {
					...o,
					primary: { ...o.primary, name: '' },
					...(o.secondary && { secondary: { ...o.secondary, name: '' } })
				}
			: o.kind === 'chronicled'
				? { ...o, targets: o.targets.map((x) => ({ ...x, name: '' })) }
				: { ...o, name: '', featured4: undefined, trioFromWeapon: undefined }
	);
	return JSON.stringify({ ...input, objectives, starglitter: undefined });
}

interface Job {
	key: string;
	/** The generation its messages answer: the latest request with its key. */
	gen: number;
	/** What it has posted, to post again for a newer generation: the expected copies, the end. */
	expected: FourStarResult[] | null;
	final: FourStarResult[] | null | undefined;
	/** Compute time so far, in ms. */
	ms: number;
	stopped: boolean;
}

/**
 * Runs the tracked 4★s' task in slices of about SLICE_MS with a macrotask between them, posting the
 * expected copies as soon as they are in and then the counts. A newer request with the same 4★ input
 * (an objective renamed) takes the task over, in flight or done, rather than restarting it: what it
 * has posted is posted again for the newer generation, and the rest follows under it. Any other
 * request stops it; the caches keep only finished banner DPs, so a stopped task leaves nothing
 * half-done.
 */
export class FourStarRunner {
	private job: Job | null = null;

	constructor(
		private readonly cache: PlanCache,
		private readonly post: (msg: EngineResponse) => void
	) {}

	/** Answer request `gen`'s 4★ part. */
	run(gen: number, input: PlanInput): void {
		const key = fourStarKey(input);
		const job = this.job;
		if (job && job.key === key) {
			job.gen = gen;
			if (job.final !== undefined) this.send(job, job.final, true);
			else if (job.expected) this.send(job, job.expected, false);
			return;
		}
		this.stop();
		const next: Job = { key, gen, expected: null, final: undefined, ms: 0, stopped: false };
		this.job = next;
		let task: FourStarTask | null | undefined;
		const slice = () => {
			if (next.stopped) return;
			const t0 = performance.now();
			const done = (fourStars: FourStarResult[] | null) => {
				next.ms += performance.now() - t0;
				next.final = fourStars;
				this.send(next, fourStars, true);
			};
			try {
				task ??= fourStarTask(input, this.cache);
				if (!task) return done(null);
				for (;;) {
					const step = task.next();
					if (step.done) return done(step.value);
					if (step.value) {
						next.expected = step.value;
						this.send(next, step.value, false, performance.now() - t0);
					}
					if (performance.now() - t0 >= SLICE_MS) break;
				}
			} catch (err) {
				if (this.job === next) this.job = null;
				this.post({ kind: 'fourStars', gen: next.gen, ok: false, error: message(err) });
				return;
			}
			next.ms += performance.now() - t0;
			setTimeout(slice, 0);
		};
		setTimeout(slice, 0);
	}

	/** A plan for `input` is about to run: stop a task it won't take over, which would slow it. */
	expect(input: PlanInput): void {
		if (this.job && this.job.key !== fourStarKey(input)) this.stop();
	}

	/** Stop the task in flight, for a request without a 4★ part or for good. */
	stop(): void {
		if (this.job) this.job.stopped = true;
		this.job = null;
	}

	private send(job: Job, fourStars: FourStarResult[] | null, final: boolean, extra = 0): void {
		this.post({ kind: 'fourStars', gen: job.gen, ok: true, fourStars, ms: job.ms + extra, final });
	}
}

/**
 * Answers requests, the latest alone: the plan message, then the tracked 4★s'. The first slice runs
 * at once, which is the whole plan but for one with 4★ targets; that one runs on in slices of about
 * SLICE_MS, until it is done or a newer request replaces it. The caches keep each wish's finished DP,
 * so the newer one starts from those it shares.
 */
export class EngineRunner {
	private readonly fourStars: FourStarRunner;
	/** The request being answered; another object once a newer one has come. */
	private current: object | null = null;

	constructor(
		private readonly cache: PlanCache,
		private readonly post: (msg: EngineResponse) => void
	) {
		this.fourStars = new FourStarRunner(cache, post);
	}

	run(req: EngineRequest): void {
		const mine = (this.current = {});
		const { gen, input } = req;
		this.fourStars.expect(input);
		const task = planMessage(req, this.cache);
		let ms = 0;
		const slice = () => {
			if (this.current !== mine) return;
			const t0 = performance.now();
			let msg: EngineResponse;
			try {
				for (;;) {
					const step = task.next();
					if (step.done) {
						msg = { ...step.value, ms: ms + performance.now() - t0 };
						break;
					}
					if (performance.now() - t0 < SLICE_MS) continue;
					ms += performance.now() - t0;
					setTimeout(slice, 0);
					return;
				}
			} catch (err) {
				msg = { kind: 'plan', gen, ok: false, error: message(err) };
			}
			this.current = null;
			this.post(msg);
			if (fourStarsFollow(msg)) this.fourStars.run(gen, input);
			else this.fourStars.stop();
		};
		slice();
	}

	/** Stop whatever is in flight, for good. */
	stop(): void {
		this.current = null;
		this.fourStars.stop();
	}
}
