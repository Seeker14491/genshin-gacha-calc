// Slicing of the tracked 4★s' task (PLAN.md §2.11): its loops count their work, in DP state slots
// scanned or convolution products, into one budget, and yield once it reaches SLICE, whichever loop
// the work came from. So no step between two yields counts much more than SLICE, which tests check
// without a clock (`counted`).

/** Work between yields: about 10 ms of DP slots. */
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
