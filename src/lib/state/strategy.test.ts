import { describe, expect, it } from 'vitest';
import { computePlan } from '#lib/engine/index.js';
import { defaultPlan, newWeapon, toPlanInput, type UiPlan } from './schema';
import { firstMove } from './strategy';

function plan(
	a: number,
	b: number,
	fp: 0 | 1,
	charted: 'primary' | 'secondary' = 'primary',
	guaranteed = false
): UiPlan {
	const p = defaultPlan();
	p.start.weapon.guaranteed = guaranteed;
	p.objectives = [
		{
			...newWeapon(),
			primary: { name: 'A', current: 0, target: a },
			secondary: { name: 'B', current: 0, target: b },
			banner: { fatePoints: fp, charted }
		}
	];
	return p;
}
const names = { primary: 'A', secondary: 'B' };
const move = (p: UiPlan) => firstMove(computePlan(toPlanInput(p)).strategies[0], names);

describe('the first move in words', () => {
	it('gives up a Fate Point toward the weapon needing fewer copies, keeps one toward more', () => {
		expect(move(plan(1, 1, 1))).toBe('Give up the Fate Point toward A and chart A again');
		expect(move(plan(1, 2, 1))).toBe('Give up the Fate Point toward A and chart B');
		expect(move(plan(2, 1, 1))).toBe('Keep the Fate Point toward A');
		expect(move(plan(1, 2, 1, 'secondary'))).toBe('Keep the Fate Point toward B');
	});

	it('with the guarantee, can give up a Fate Point and chart the same weapon again', () => {
		expect(move(plan(3, 2, 1, 'primary', true))).toBe(
			'Give up the Fate Point toward A and chart A again'
		);
		expect(move(plan(3, 2, 1))).toBe('Keep the Fate Point toward A');
	});

	it('without a Fate Point, charts the weapon needing more copies (ties chart the first)', () => {
		expect(move(plan(1, 2, 0))).toBe('Chart B');
		expect(move(plan(2, 1, 0, 'secondary'))).toBe('Chart A');
		// The chart is hidden without a Fate Point, so an old one left there can't break the tie.
		expect(move(plan(1, 1, 0, 'secondary'))).toBe('Chart A');
	});
});
