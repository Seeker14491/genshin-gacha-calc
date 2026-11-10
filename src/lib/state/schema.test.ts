import { describe, expect, it } from 'vitest';
import { DEFAULT_COUNTER2_WIN, validatePlan } from '#lib/engine/index.js';
import {
	budgetView,
	counter2Setting,
	defaultPlan,
	milestoneChips,
	newCharacter,
	newChronicled,
	newWeapon,
	sameBannerHints,
	sanitizePlan,
	toPlanInput,
	uiIssues,
	MAX_OBJECTIVES,
	type UiPlan,
	type UiWeapon
} from './schema';

function withWeapons(...ws: Partial<UiWeapon>[]): UiPlan {
	const p = defaultPlan();
	p.objectives = [newCharacter(), ...ws.map((w) => ({ ...newWeapon(), ...w }))];
	return p;
}

describe('plan state → engine input', () => {
	it('the default plan is valid', () => {
		const input = toPlanInput(defaultPlan());
		expect(validatePlan(input)).toEqual([]);
		expect(input).not.toHaveProperty('budget');
		expect(input.model).toBeUndefined();
	});

	it('sends the live banner only on the first weapon card', () => {
		const p = withWeapons(
			{ banner: { fatePoints: 1, charted: 'secondary' } },
			{ banner: { fatePoints: 1, charted: 'primary' } }
		);
		const objs = toPlanInput(p).objectives;
		expect(objs[0]).not.toHaveProperty('banner');
		expect(objs[1]).toMatchObject({ banner: { fatePoints: 1, charted: 'secondary' } });
		expect(objs[2]).not.toHaveProperty('banner');
		expect(validatePlan(toPlanInput(p))).toEqual([]);
	});

	it('sends the live wish only on the first Chronicled card, and its pity only with one', () => {
		const p = defaultPlan();
		p.start.chronicled.pity = null;
		expect(toPlanInput(p).start).not.toHaveProperty('chronicled');
		expect(validatePlan(toPlanInput(p))).toEqual([]);
		p.objectives.push(
			{ ...newChronicled(), banner: { fatePoints: 1 } },
			{ ...newChronicled(), path: 'weapon', current: 0, target: 1, banner: { fatePoints: 1 } }
		);
		const input = toPlanInput(p);
		expect(input.objectives[1]).toMatchObject({ kind: 'chronicled', banner: { fatePoints: 1 } });
		expect(input.objectives[2]).toMatchObject({ kind: 'chronicled', path: 'weapon' });
		expect(input.objectives[2]).not.toHaveProperty('banner');
		expect(validatePlan(input).map((i) => `${i.path}:${i.code}`)).toEqual([
			'start.chronicled.pity:pity-range'
		]);
		p.start.chronicled.pity = 40;
		expect(toPlanInput(p).start.chronicled).toEqual({ pity: 40 });
		expect(validatePlan(toPlanInput(p))).toEqual([]);
	});

	it("sends a wish's pools only in Starglitter mode, empty fields as range errors", () => {
		const p = defaultPlan();
		p.objectives = [{ ...newChronicled(), pool: { characters5: null, characters4: 13 } }];
		expect(toPlanInput(p).objectives[0]).not.toHaveProperty('pool');
		expect(validatePlan(toPlanInput(p))).toEqual([]);
		p.budget.starglitter.on = true;
		expect(toPlanInput(p).objectives[0]).toMatchObject({
			pool: { characters5: NaN, characters4: 13 }
		});
		expect(validatePlan(toPlanInput(p)).map((i) => `${i.path}:${i.code}`)).toEqual([
			'objectives.0.pool.characters5:pool-range'
		]);
		// A weapon path reads only the 4★ characters.
		p.objectives[0] = { ...p.objectives[0], path: 'weapon', current: 0, target: 1 } as never;
		expect(validatePlan(toPlanInput(p))).toEqual([]);
	});

	it('empty number fields become engine range errors on the right path', () => {
		const p = defaultPlan();
		p.start.character.pity = null;
		p.start.weapon.pity = null;
		const codes = validatePlan(toPlanInput(p)).map((i) => `${i.path}:${i.code}`);
		expect(codes).toEqual(['start.character.pity:pity-range', 'start.weapon.pity:pity-range']);
	});

	it('an empty budget means no budget, not an error; a fractional one is a UI error', () => {
		const p = defaultPlan();
		p.budget.pulls = null;
		expect(uiIssues(p)).toEqual([]);
		p.budget.pulls = 2.5;
		expect(uiIssues(p).map((i) => `${i.path}:${i.code}`)).toEqual(['budget:budget-range']);
		p.budget.starglitter.on = true;
		expect(uiIssues(p)[0].message).toBe('The budget must be a whole number of fates.');
		p.budget.pulls = -1;
		p.budget.starglitter.on = false;
		expect(uiIssues(p)[0].message).toBe('The budget must be a whole number of pulls.');
	});

	it('the counter-2 setting goes in only when non-default', () => {
		const p = defaultPlan();
		p.settings.counter2Win = counter2Setting(DEFAULT_COUNTER2_WIN);
		expect(p.settings.counter2Win).toBeNull();
		expect(toPlanInput(p)).not.toHaveProperty('model');
		p.settings.counter2Win = counter2Setting(0.6);
		expect(toPlanInput(p).model).toEqual({ radianceCounter2Win: 0.6 });
	});

	it('the counter-2 setting moves in the field’s 0.01% steps, so it shows as what is used', () => {
		// 99.9999% would show as 100.00% while counter 2 could still lose.
		expect(counter2Setting(0.999999)).toBe(1);
		expect(counter2Setting(0.500001)).toBe(0.5);
		expect(counter2Setting(0.98765)).toBe(0.9877);
		expect(counter2Setting(0.5449)).toBeNull();
		expect(sanitizePlan({ settings: { counter2Win: 0.999999 } }).settings.counter2Win).toBe(1);
	});
});

describe('budget from currency', () => {
	it('uses the currency breakdown in currency mode', () => {
		const p = defaultPlan();
		p.budget.mode = 'currency';
		p.budget.currency.amounts = { fates: 10, primogems: 1700, crystals: null, starglitter: 7 };
		expect(budgetView(p).pulls).toBe(10 + 10 + 1);
		p.budget.currency.include.fates = false;
		expect(budgetView(p).pulls).toBe(11);
	});

	it('counts Starglitter in fates, with the starting remainder as leftover', () => {
		const p = defaultPlan();
		expect(toPlanInput(p).starglitter).toBeUndefined();
		p.budget.starglitter.on = true;
		expect(toPlanInput(p).starglitter).toEqual({ maxedShare: 0.5, leftover: 0 });
		p.budget.mode = 'currency';
		p.budget.currency.amounts = { fates: 10, primogems: 0, crystals: 0, starglitter: 13 };
		p.budget.starglitter.maxedShare = 0.25;
		expect(budgetView(p).pulls).toBe(12);
		const input = toPlanInput(p);
		expect(input.starglitter).toEqual({ maxedShare: 0.25, leftover: 3 });
		expect(validatePlan(input)).toEqual([]);
		p.budget.currency.include.starglitter = false;
		expect(toPlanInput(p).starglitter).toEqual({ maxedShare: 0.25, leftover: 0 });
	});

	it('sends the Event pools only when set, an empty field as an error', () => {
		const p = defaultPlan();
		p.budget.starglitter.on = true;
		p.budget.starglitter.pool = { standard5: 9, characters4: 52 };
		expect(toPlanInput(p).starglitter?.pool).toEqual({ standard5: 9, characters4: 52 });
		expect(validatePlan(toPlanInput(p))).toEqual([]);
		p.budget.starglitter.pool.characters4 = null;
		expect(validatePlan(toPlanInput(p)).map((i) => [i.path, i.code])).toEqual([
			['starglitter.pool.characters4', 'pool-range']
		]);
		p.budget.starglitter.on = false;
		expect(toPlanInput(p).starglitter).toBeUndefined();
		// A stored pool keeps its fields, the missing ones at the defaults; anything else is unset.
		const sg = (pool: unknown) =>
			sanitizePlan({ budget: { starglitter: { on: true, pool } } }).budget.starglitter.pool;
		expect(sg({ standard5: 9 })).toEqual({ standard5: 9, characters4: 49 });
		expect(sg({ standard5: null, characters4: 'x' })).toEqual({ standard5: null, characters4: 49 });
		expect(sg(5)).toBeNull();
		expect(sg(undefined)).toBeNull();
	});

	it('invalid amounts are UI errors and give no budget', () => {
		const p = defaultPlan();
		p.budget.mode = 'currency';
		p.budget.currency.amounts.primogems = -5;
		p.budget.currency.amounts.fates = 2.5;
		expect(uiIssues(p).map((i) => i.path)).toEqual([
			'budget.currency.amounts.fates',
			'budget.currency.amounts.primogems'
		]);
		expect(budgetView(p).pulls).toBeNull();
		// In direct mode the currency fields don't matter.
		p.budget.mode = 'pulls';
		expect(uiIssues(p)).toEqual([]);
	});
});

describe('cards', () => {
	it('lists the milestones each card will produce', () => {
		expect(
			milestoneChips({ ...newCharacter(), current: 0, target: 2 }).map((c) => c.label)
		).toEqual(['C1', 'C2']);
		expect(milestoneChips({ ...newCharacter(), current: 3, target: 2 })).toEqual([]);
		const w = { ...newWeapon(), primary: { name: 'A', current: 0, target: 2 } };
		expect(milestoneChips(w).map((c) => c.label)).toEqual(['R1', 'R2']);
		const both = { ...w, secondary: { name: 'B', current: 1, target: 2 } };
		expect(milestoneChips(both).map((c) => `${c.group}:${c.label}`)).toEqual([
			'primary:R1',
			'primary:R2',
			'secondary:R2',
			'both:Both'
		]);
	});

	it('lists a Chronicled card’s milestones by its path', () => {
		expect(milestoneChips({ ...newChronicled(), target: 1 }).map((c) => c.label)).toEqual([
			'C0',
			'C1'
		]);
		const weapon = { ...newChronicled(), path: 'weapon' as const, current: 0, target: 2 };
		expect(milestoneChips(weapon).map((c) => c.label)).toEqual(['R1', 'R2']);
		expect(milestoneChips({ ...weapon, current: -1 })).toEqual([]);
		expect(milestoneChips({ ...weapon, target: 6 })).toEqual([]);
	});

	it('lists no milestones for values outside the game (shared or saved plans keep them)', () => {
		const huge = sanitizePlan({
			...defaultPlan(),
			objectives: [{ ...newCharacter(), target: 2 ** 32 }]
		}).objectives[0];
		expect(huge).toMatchObject({ target: 2 ** 32 });
		expect(milestoneChips(huge)).toEqual([]);
		expect(milestoneChips({ ...newCharacter(), current: -1, target: 1.5 })).toEqual([]);
		const w = { ...newWeapon(), primary: { name: 'A', current: 0, target: 1e9 } };
		expect(milestoneChips(w)).toEqual([]);
		expect(milestoneChips({ ...w, primary: { name: 'A', current: 0, target: 5 } })).toHaveLength(5);
	});

	it('hints when consecutive weapon cards share a weapon', () => {
		const p = withWeapons(
			{ primary: { name: 'Mistsplitter', current: 0, target: 1 } },
			{ primary: { name: ' mistsplitter ', current: 1, target: 2 } },
			{ primary: { name: 'Other', current: 0, target: 1 } }
		);
		expect([...sameBannerHints(p)]).toEqual([2]);
	});
});

describe('sanitizing saved and shared JSON', () => {
	it('round-trips a valid plan', () => {
		const p = withWeapons({ secondary: { name: 'B', current: 0, target: 1 } });
		p.objectives.push({
			...newChronicled(),
			name: 'Albedo',
			target: 2,
			banner: { fatePoints: 1 },
			pool: { characters5: 6, characters4: null }
		});
		p.start.chronicled.pity = 61;
		p.history = { results: ['featured', 'lost', 'featured'], sinceV5: true, lostBeforeV5: true };
		p.settings = { counter2Win: 0.7, precision: 'full' };
		expect(sanitizePlan(JSON.parse(JSON.stringify(p)))).toEqual(p);
	});

	it('falls back field by field and keeps out-of-range values for the engine to report', () => {
		const s = sanitizePlan({
			start: { character: { pity: 120, guaranteed: 'yes', counter: 7 }, weapon: null },
			objectives: [
				{ kind: 'character', id: 'a', name: 5, current: 2, target: 1 },
				{ kind: 'nonsense' },
				{ kind: 'weapon', id: 'a', primary: { name: 'X', current: 0, target: 9 } }
			],
			budget: { mode: 'currency', currency: { amounts: { fates: 'many' } } },
			settings: { precision: 3 },
			history: { results: ['featured', 'teleported'], sinceV5: true, lostBeforeV5: 'yes' }
		});
		expect(s.start.character).toEqual({ pity: 120, guaranteed: false, counter: 'unknown' });
		expect(s.start.weapon).toEqual({ pity: 0, guaranteed: false });
		expect(s.start.chronicled).toEqual({ pity: 0 });
		expect(s.objectives.map((o) => o.kind)).toEqual(['character', 'weapon']);
		expect(s.objectives[0]).toMatchObject({ id: 'a', name: '', current: 2, target: 1 });
		expect(s.objectives[1].id).not.toBe('a'); // duplicate ids are replaced
		expect(s.objectives[1]).toMatchObject({ primary: { target: 9 }, secondary: null });
		expect(s.budget.mode).toBe('currency');
		expect(s.budget.currency.amounts.fates).toBe(0);
		expect(s.settings.precision).toBe(2);
		expect(s.history).toEqual({ results: ['featured'], sinceV5: true, lostBeforeV5: null });
	});

	it('reads a Chronicled card field by field, with levels that fit its path', () => {
		const card = (x: object) =>
			sanitizePlan({ objectives: [{ kind: 'chronicled', ...x }] }).objectives[0];
		expect(card({ path: 'weapon', banner: { fatePoints: 3 } })).toMatchObject({
			path: 'weapon',
			current: 0,
			target: 1,
			banner: { fatePoints: 0 }
		});
		expect(card({ path: 'polearm', current: 2, target: 4 })).toMatchObject({
			path: 'character',
			current: 2,
			target: 4
		});
		expect(card({})).toMatchObject({
			banner: { fatePoints: 0 },
			pool: { characters5: 5, characters4: 4 }
		});
		expect(card({ pool: { characters5: 'six', characters4: 120 } })).toMatchObject({
			pool: { characters5: 5, characters4: 120 }
		});
	});

	it('garbage gives the default plan; an explicit empty list stays empty', () => {
		for (const x of [null, 42, 'plan', [1, 2]]) {
			const s = sanitizePlan(x);
			expect(s.objectives).toHaveLength(1);
			expect(s.budget.pulls).toBe(100);
		}
		expect(sanitizePlan({ objectives: [] }).objectives).toEqual([]);
	});

	it('keeps only valid 5★ results, in the helper and behind a counter', () => {
		const s = sanitizePlan({
			start: { character: { counter: { recent: ['lost', 'x', 'featured'] } } },
			history: { results: ['radiance', 'x'], sinceV5: 'yes', lostBeforeV5: false }
		});
		expect(s.start.character.counter).toEqual({ recent: ['lost', 'featured'] });
		// The 5.0 start, with the guarantee before it only alongside.
		const start = (counter: unknown) =>
			sanitizePlan({ start: { character: { counter } } }).start.character.counter;
		expect(start({ recent: [], sinceV5: true, lostBeforeV5: true })).toEqual({
			recent: [],
			sinceV5: true,
			lostBeforeV5: true
		});
		expect(start({ recent: ['lost'], sinceV5: true, lostBeforeV5: 'no' })).toEqual({
			recent: ['lost'],
			sinceV5: true
		});
		expect(start({ recent: ['lost'], sinceV5: 1, lostBeforeV5: true })).toEqual({
			recent: ['lost']
		});
		expect(s.history).toEqual({ results: ['radiance'], sinceV5: false, lostBeforeV5: false });
		expect(sanitizePlan({ history: ['featured'] }).history).toEqual({
			results: [],
			sinceV5: false,
			lostBeforeV5: null
		});
	});

	it('caps the number of objectives', () => {
		const objectives = Array.from({ length: 30 }, () => newCharacter());
		expect(sanitizePlan({ objectives }).objectives).toHaveLength(MAX_OBJECTIVES);
	});
});
