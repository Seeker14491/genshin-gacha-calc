import { describe, expect, it } from 'vitest';
import { computePlan } from '#lib/engine/index.js';
import { defaultPlan, newChronicled, newWeapon, toPlanInput, type UiPlan } from './schema';
import { firstDesignation, firstMove } from './strategy';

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
const move = (p: UiPlan) => {
	const [s] = computePlan(toPlanInput(p)).strategies;
	if (s.kind !== 'weapon') throw new Error('Not a weapon strategy');
	return firstMove(s, names);
};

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

describe('a Chronicled card’s first designation in words', () => {
	/** A card wanting `copies` of each item (constellations from not owned), on a wish of `items`. */
	function card(targets: number[], fp: 0 | 1, toward = 0, items = 5): UiPlan {
		const p = defaultPlan();
		p.objectives = [
			{
				...newChronicled(),
				targets: targets.map((t, j) => ({ name: 'ABCD'[j], current: -1, target: t })),
				banner: { fatePoints: fp, toward },
				pool: { characters5: items, weapons5: 5, characters4: 4, weapons4: 22 }
			}
		];
		return p;
	}
	const designation = (p: UiPlan) => {
		const [s] = computePlan(toPlanInput(p)).strategies;
		if (s.kind !== 'chronicled') throw new Error('Not a Chronicled strategy');
		return firstDesignation(s, ['A', 'B', 'C', 'D']);
	};

	it('designates the item needing the most copies, the first listed on a tie', () => {
		expect(designation(card([0, 2], 0))).toBe('Designate B');
		expect(designation(card([1, 1, 0], 0))).toBe('Designate A');
	});

	it('keeps a Fate Point, or gives it up when every 5★ helps', () => {
		expect(designation(card([0, 0], 1, 1))).toBe('Keep the Fate Point toward B');
		// A wish of two, both wanted: a 5★ that isn't the designated one is the other.
		expect(designation(card([0, 0], 1, 1, 2))).toBe(
			'Give up the Fate Point toward B and designate A'
		);
	});

	it('gives up a Fate Point toward an item needing one copy when the other needs many', () => {
		// Two items left, one copy against at least four (explainChronicled's rule at 5 items).
		expect(designation(card([0, 4], 1, 0))).toBe('Give up the Fate Point toward A and designate B');
		expect(designation(card([0, 2], 1, 0))).toBe('Keep the Fate Point toward A');
	});
});
