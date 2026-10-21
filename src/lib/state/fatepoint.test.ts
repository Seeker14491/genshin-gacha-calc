import { describe, expect, it } from 'vitest';
import { computePlan, type FatePointChoice } from '#lib/engine/index.js';
import { choiceFor, describeOption, fatePointView } from './fatepoint';
import { defaultPlan, newCharacter, newWeapon, toPlanInput, type UiPlan } from './schema';

function plan(fp: 0 | 1, budget: number, fatePoint: FatePointChoice | null = null, wp = 0): UiPlan {
	const p = defaultPlan();
	p.start.weapon.pity = wp;
	p.budget.pulls = budget;
	p.objectives = [
		{
			...newWeapon(),
			primary: { name: 'A', current: 0, target: 1 },
			secondary: { name: 'B', current: 0, target: 1 },
			banner: { fatePoints: fp, charted: 'primary' },
			fatePoint
		}
	];
	return p;
}
const strategy = (p: UiPlan) => computePlan(toPlanInput(p)).strategies[0];
const names = { primary: 'A', secondary: 'B' };
const pct = (x: { p: number } | null) => (x!.p * 100).toFixed(2);

describe('Fate Point control view', () => {
	it('A×1 + B×1 with a Fate Point at 193 pulls: recommended "by pity 62"', () => {
		const info = strategy(plan(1, 193));
		const v = fatePointView(info, null);
		expect(v).toMatchObject({
			fatePoint: true,
			hold: 'primary',
			kValue: 62,
			kMin: 1,
			kMax: 76,
			selected: 'k',
			recommended: 'k',
			explicit: false
		});
		expect([pct(v.prob.never), pct(v.prob.now), pct(v.prob.k)]).toEqual([
			'83.24',
			'83.53',
			'84.82'
		]);
		expect(describeOption(info.options[info.recommended], info, names)).toBe(
			'Keep the Fate Point toward A; if no 5★ by pity 62, give it up and chart B'
		);
	});

	it('an explicit choice keeps its row; the recommendation stays visible', () => {
		const choice: FatePointChoice = { switchAt: 'never' };
		const v = fatePointView(strategy(plan(1, 193, choice)), choice);
		expect(v.selected).toBe('never');
		expect(v.recommended).toBe('k');
		expect(v.explicit).toBe(true);
		expect(v.kValue).toBe(62); // the k row still offers the recommended pity
	});

	it('a draft k picks the best option at that pity', () => {
		const info = strategy(plan(1, 193));
		const v = fatePointView(info, null, 30);
		expect(v.kValue).toBe(30);
		expect(info.options[v.index.k]).toMatchObject({ switchAt: 30, to: 'secondary' });
		expect(fatePointView(info, null, 500).kValue).toBe(76);
	});

	it('choices round-trip through the engine', () => {
		const info = strategy(plan(1, 193));
		const v = fatePointView(info, null);
		for (const kind of ['never', 'now', 'k'] as const) {
			const choice = choiceFor(v, kind);
			const again = fatePointView(strategy(plan(1, 193, choice)), choice);
			expect(again.selected).toBe(kind);
			expect(again.explicit).toBe(true);
		}
	});

	it('without a Fate Point the framing stays on the held chart when "Now" is picked', () => {
		const info = strategy(plan(0, 137));
		const v = fatePointView(info, null);
		expect(v.fatePoint).toBe(false);
		const now = choiceFor(v, 'now');
		expect(now.hold).toBe(v.hold);
		const after = fatePointView(strategy(plan(0, 137, now)), now);
		expect(after.hold).toBe(v.hold);
		expect(after.selected).toBe('now');
		expect(describeOption(info.options[after.index.now], info, names)).toBe(
			`Chart ${v.hold === 'primary' ? 'B' : 'A'} and keep it`
		);
	});

	it('offers pity 62 for the timed row when neither the pick nor the recommendation is timed', () => {
		// A C0 first leaves too few pulls for a timed switch to beat giving the Fate Point up now.
		const p = plan(1, 193);
		p.objectives.unshift(newCharacter());
		const info = strategy(p);
		const v = fatePointView(info, null);
		expect(v.recommended).toBe('now');
		expect(v.kValue).toBe(62);
		expect(info.options[v.index.k].switchAt).toBe(62);
	});

	it('from weapon pity 76 there is no timed row', () => {
		const info = strategy(plan(1, 100, null, 76));
		const v = fatePointView(info, null);
		expect(v.index.k).toBe(-1);
		expect(v.prob.k).toBeNull();
	});
});
