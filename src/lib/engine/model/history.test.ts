import { describe, expect, it } from 'vitest';
import { replayHistory, type FiveStarResult } from './history';

const run = (...r: FiveStarResult[]) => replayHistory(r);
const end = (...r: FiveStarResult[]) => {
	const h = run(...r);
	return [h.counter, h.guaranteed, h.warnings];
};

describe('counter helper: replaying 5★ results since 5.0 (PLAN.md §1.2)', () => {
	it('starts at counter 1, not guaranteed', () => {
		expect(end()).toEqual([1, false, 0]);
	});

	it('win −1 (floor 0), loss +1 with a guarantee, guaranteed keeps the counter, Radiance resets to 1', () => {
		expect(end('won')).toEqual([0, false, 0]);
		expect(end('won', 'won')).toEqual([0, false, 0]);
		expect(end('lost')).toEqual([2, true, 0]);
		expect(end('lost', 'guaranteed')).toEqual([2, false, 0]);
		expect(end('lost', 'guaranteed', 'lost', 'guaranteed')).toEqual([3, false, 0]);
		expect(end('lost', 'guaranteed', 'radiance')).toEqual([1, false, 0]);
		expect(end('won', 'radiance')).toEqual([1, false, 0]); // rare (0.018%) but possible
	});

	it('counter 3 always ends in Radiance', () => {
		const at3: FiveStarResult[] = ['lost', 'guaranteed', 'lost', 'guaranteed'];
		expect(end(...at3, 'radiance')).toEqual([1, false, 0]);
		const lost = run(...at3, 'lost');
		expect([lost.counter, lost.guaranteed, lost.warnings]).toEqual([1, false, 1]);
		expect(lost.steps[4].warning).toMatch(/cannot be lost/);
		expect(end(...at3, 'won')).toEqual([1, false, 1]);
	});

	it('warns about impossible steps and replays the nearest possible result', () => {
		// A guaranteed 5★ without a preceding loss is read as a win.
		const g = run('guaranteed');
		expect([g.counter, g.guaranteed, g.warnings]).toEqual([0, false, 1]);
		// After a loss, anything but "guaranteed" is read as guaranteed.
		for (const r of ['won', 'lost', 'radiance'] as FiveStarResult[]) {
			expect(end('lost', r)).toEqual([2, false, 1]);
		}
		expect(run('lost', 'lost').steps[1].warning).toMatch(/cannot be lost/);
	});

	it('a guarantee never comes with counter 0', () => {
		const results: FiveStarResult[] = ['won', 'lost', 'guaranteed', 'won', 'won', 'lost'];
		for (const s of run(...results).steps) if (s.guaranteed) expect(s.counter).toBeGreaterThan(0);
	});
});
