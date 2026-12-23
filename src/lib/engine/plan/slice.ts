// Slicing of the tracked 4★s' task (PLAN.md §2.11) and of plans with 4★ targets (§2.13): their loops
// count their work, in DP state slots scanned or convolution products, into one budget, and yield
// once it reaches SLICE, whichever loop the work came from. So no step between two yields counts much
// more than SLICE, which tests check without a clock (`counted`).
import type { Dist } from '../dist/pmf';

/** Work between yields: a few ms of DP slots. */
export const SLICE = 1e6;

let budget = 0;
let total = 0;

/** Count `n` units of work; true when the caller should yield now. */
export function spend(n: number): boolean {
	budget += n;
	total += n;
	if (budget < SLICE) return false;
	budget = 0;
	return true;
}

/** All the work counted so far, for tests: the difference across a step is the step's work. */
export const counted = () => total;

/** `convolve` (the same products in the same order), yielding between slices of work. */
export function* convolveSliced(a: Dist, b: Dist): Generator<undefined, Dist> {
	const ap = a.p;
	const bp = b.p;
	const m = bp.length;
	const out = new Float64Array(Math.max(0, ap.length + m - 1));
	for (let i = 0; i < ap.length; i++) {
		const ai = ap[i];
		if (ai !== 0) for (let j = 0; j < m; j++) out[i + j] += ai * bp[j];
		if (spend(ai !== 0 ? m + 1 : 1)) yield;
	}
	return { start: a.start + b.start, p: out };
}

/** Runs a task to the end. */
export function finish<T>(task: Generator<unknown, T>): T {
	for (;;) {
		const step = task.next();
		if (step.done) return step.value;
	}
}
