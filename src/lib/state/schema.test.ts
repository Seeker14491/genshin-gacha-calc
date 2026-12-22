import { describe, expect, it } from 'vitest';
import { CURRENCY_SOURCES, DEFAULT_COUNTER2_WIN, validatePlan } from '#lib/engine/index.js';
import {
	budgetView,
	characterPhaseLinks,
	counter2Setting,
	defaultPlan,
	fourStarRole,
	fourStarRoles,
	MAX_BUDGET_AMOUNT,
	MAX_BUDGET_PARTS,
	MAX_FOUR_STARS,
	milestoneChips,
	moveObjective,
	movePhase,
	newBudgetPart,
	newCharacter,
	newChronicled,
	newFourStar,
	newWeapon,
	partFor,
	phaseOf,
	phaseRuns,
	removeObjective,
	sameBannerHints,
	sanitizePlan,
	toPlanInput,
	uiIssues,
	MAX_OBJECTIVES,
	type UiBudgetPart,
	type UiChronicled,
	type UiFourStar,
	type UiObjective,
	type UiPlan,
	type UiWeapon
} from './schema';
import { PlanStore } from './plan.svelte.js';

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
		// Without a Fate Point the chart is hidden, and the default is sent: it changes nothing.
		(p.objectives[1] as UiWeapon).banner.fatePoints = 0;
		expect(toPlanInput(p).objectives[1]).toMatchObject({
			banner: { fatePoints: 0, charted: 'primary' }
		});
	});

	it('sends the live wish only on the first Chronicled card, and its pity only with one', () => {
		const p = defaultPlan();
		p.start.chronicled.pity = null;
		expect(toPlanInput(p).start).not.toHaveProperty('chronicled');
		expect(validatePlan(toPlanInput(p))).toEqual([]);
		p.objectives.push(
			{ ...newChronicled(), banner: { fatePoints: 1, toward: 0 } },
			{
				...newChronicled(),
				path: 'weapon',
				targets: [{ name: '', current: 0, target: 1 }],
				banner: { fatePoints: 1, toward: 0 }
			}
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
		p.objectives = [
			{
				...newChronicled(),
				pool: { characters5: null, weapons5: null, characters4: 13, weapons4: null }
			}
		];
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
		p.objectives[0] = {
			...p.objectives[0],
			path: 'weapon',
			targets: [{ name: '', current: 0, target: 1 }]
		} as never;
		expect(validatePlan(toPlanInput(p))).toEqual([]);
	});

	it("sends a card's several targets, the 5★ count of their path, and the Fate Point's target", () => {
		const p = defaultPlan();
		const card = {
			...newChronicled(),
			targets: [
				{ name: 'Navia', current: -1, target: 0 },
				{ name: 'Clorinde', current: 0, target: 2 }
			],
			banner: { fatePoints: 1 as const, toward: 1 },
			pool: { characters5: 6, weapons5: null, characters4: 4, weapons4: 22 }
		};
		p.objectives = [card];
		expect(toPlanInput(p).objectives[0]).toEqual({
			kind: 'chronicled',
			id: card.id,
			path: 'character',
			targets: card.targets,
			banner: { fatePoints: 1, toward: 1 },
			pool: { characters5: 6 }
		});
		expect(validatePlan(toPlanInput(p))).toEqual([]);
		// A weapon path reads its 5★ weapons; an empty field is a range error.
		p.objectives = [
			{
				...card,
				path: 'weapon',
				targets: [
					{ name: '', current: 0, target: 1 },
					{ name: '', current: 0, target: 1 }
				]
			}
		];
		expect(toPlanInput(p).objectives[0]).toMatchObject({ pool: { weapons5: NaN } });
		expect(validatePlan(toPlanInput(p)).map((i) => `${i.path}:${i.code}`)).toEqual([
			'objectives.0.pool.weapons5:pool-range'
		]);
		// One target: no Fate Point target, and no 5★ count outside Starglitter mode.
		p.objectives = [{ ...card, targets: card.targets.slice(0, 1) }];
		expect(toPlanInput(p).objectives[0]).toMatchObject({ banner: { fatePoints: 1, toward: 0 } });
		expect(toPlanInput(p).objectives[0]).not.toHaveProperty('pool');
	});

	it('empty number fields become engine range errors on the right path', () => {
		const p = defaultPlan();
		p.objectives.push(newWeapon());
		p.start.character.pity = null;
		p.start.weapon.pity = null;
		const codes = validatePlan(toPlanInput(p)).map((i) => `${i.path}:${i.code}`);
		expect(codes).toEqual(['start.character.pity:pity-range', 'start.weapon.pity:pity-range']);
	});

	it("sends a banner's starting state only with an objective on it, so a hidden field holds no error", () => {
		const p = defaultPlan();
		p.start.character = { ...p.start.character, pity: 95, guaranteed: true, counter: 0 };
		p.start.weapon = { ...p.start.weapon, pity: null, guaranteed: true };
		p.objectives = [newChronicled()];
		expect(toPlanInput(p).start).toEqual({
			character: { pity: 0, guaranteed: false, counter: 'unknown' },
			weapon: { pity: 0, guaranteed: false },
			chronicled: { pity: 0 }
		});
		expect(validatePlan(toPlanInput(p))).toEqual([]);
		// Showing every input changes nothing the engine gets.
		const input = toPlanInput(p);
		p.settings.allStarts = true;
		expect(toPlanInput(p)).toEqual(input);
		// Back on the banner, what was entered is read again.
		p.objectives = [newWeapon()];
		expect(toPlanInput(p).start.weapon).toEqual({ pity: NaN, guaranteed: true });
	});

	it('an empty budget means no budget, not an error; a fractional one is a UI error', () => {
		const p = defaultPlan();
		const [part] = p.budget.parts;
		part.pulls = null;
		expect(uiIssues(p)).toEqual([]);
		expect(budgetView(p).pulls).toBeNull();
		part.pulls = 2.5;
		expect(uiIssues(p).map((i) => `${i.path}:${i.code}`)).toEqual([
			'budget.parts.0.pulls:budget-range'
		]);
		expect(budgetView(p).pulls).toBeNull();
		p.budget.starglitter.on = true;
		expect(uiIssues(p)[0].message).toBe(
			'The budget must be a whole number of fates from 0 to 1,000,000,000.'
		);
		part.pulls = -1;
		p.budget.starglitter.on = false;
		expect(uiIssues(p)[0].message).toBe(
			'The budget must be a whole number of pulls from 0 to 1,000,000,000.'
		);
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
		const [part] = p.budget.parts;
		part.mode = 'currency';
		part.currency.amounts = { fates: 10, primogems: 1700, crystals: null, starglitter: 7 };
		expect(budgetView(p).pulls).toBe(10 + 10 + 1);
		expect(budgetView(p).parts[0].breakdown).toMatchObject({ gemsLeft: 100, starglitterLeft: 2 });
		part.currency.include.fates = false;
		expect(budgetView(p).pulls).toBe(11);
	});

	it('counts Starglitter in fates, with the starting remainder as leftover', () => {
		const p = defaultPlan();
		expect(toPlanInput(p).starglitter).toBeUndefined();
		p.budget.starglitter.on = true;
		expect(toPlanInput(p).starglitter).toEqual({ maxedShare: 0.5, leftover: 0 });
		const [part] = p.budget.parts;
		part.mode = 'currency';
		part.currency.amounts = { fates: 10, primogems: 0, crystals: 0, starglitter: 13 };
		p.budget.starglitter.maxedShare = 0.25;
		expect(budgetView(p).pulls).toBe(12);
		const input = toPlanInput(p);
		expect(input.starglitter).toEqual({ maxedShare: 0.25, leftover: 3 });
		expect(validatePlan(input)).toEqual([]);
		part.currency.include.starglitter = false;
		expect(toPlanInput(p).starglitter).toEqual({ maxedShare: 0.25, leftover: 0 });
	});

	it('sends the Event pools only when set and read, an empty field as an error', () => {
		const p = defaultPlan();
		p.pools = { standard5: 9, characters4: 52, weapons4: null };
		expect(toPlanInput(p).pools).toBeUndefined();
		p.budget.starglitter.on = true;
		// Starglitter mode reads the characters; the 4★ weapons only a tracked 4★.
		expect(toPlanInput(p).pools).toEqual({ standard5: 9, characters4: 52 });
		expect(validatePlan(toPlanInput(p))).toEqual([]);
		p.pools.characters4 = null;
		expect(validatePlan(toPlanInput(p)).map((i) => [i.path, i.code])).toEqual([
			['pools.characters4', 'pool-range']
		]);
		p.budget.starglitter.on = false;
		expect(toPlanInput(p).pools).toBeUndefined();
		p.fourStars = [newFourStar()];
		expect(toPlanInput(p).pools).toEqual({ characters4: NaN, weapons4: NaN });
		p.pools = { standard5: null, characters4: 52, weapons4: 25 };
		expect(toPlanInput(p).pools).toEqual({ characters4: 52, weapons4: 25 });
		expect(validatePlan(toPlanInput(p))).toEqual([]);
		// Stored pools keep their fields, the missing ones at the defaults; anything else is unset.
		const pools = (x: unknown) => sanitizePlan({ pools: x }).pools;
		expect(pools({ standard5: 9 })).toEqual({ standard5: 9, characters4: 49, weapons4: 18 });
		expect(pools({ standard5: null, characters4: 'x', weapons4: 30 })).toEqual({
			standard5: null,
			characters4: 49,
			weapons4: 30
		});
		expect(pools(5)).toBeNull();
		expect(pools(undefined)).toBeNull();
	});

	it('sends tracked 4★s with a role on every objective, and their starts only when entered', () => {
		const p = defaultPlan();
		const [c] = p.objectives;
		const w = newWeapon([c.id]);
		const r = newChronicled([c.id, w.id]);
		p.objectives.push(w, r);
		p.start.character.fourStar = { known: true, pity: 4, guaranteed: true };
		p.start.chronicled.fourStar = { known: true, pity: 7 };
		expect(toPlanInput(p)).not.toHaveProperty('fourStars');
		expect(toPlanInput(p).start.character).not.toHaveProperty('fourStar');
		expect(toPlanInput(p).start.chronicled).toEqual({ pity: 0 });

		p.fourStars = [
			{ ...newFourStar(), id: 'x', name: 'Xiangling' },
			{ ...newFourStar(), id: 'y', type: 'weapon', limited: true, roles: { [r.id]: 'in-list' } }
		];
		const input = toPlanInput(p);
		expect(input.fourStars).toEqual([
			{
				id: 'x',
				type: 'character',
				roles: { [c.id]: 'featured', [w.id]: 'off-banner', [r.id]: 'none' }
			},
			{
				id: 'y',
				type: 'weapon',
				roles: { [c.id]: 'none', [w.id]: 'featured', [r.id]: 'in-list' },
				copies: 5
			}
		]);
		// The name is the views' alone: renaming computes nothing (Codex review).
		p.fourStars[0].name = 'Bennett';
		expect(toPlanInput(p)).toEqual(input);
		expect(input.start.character.fourStar).toEqual({ pity: 4, guaranteed: true });
		expect(input.start.weapon).not.toHaveProperty('fourStar');
		expect(input.start.chronicled).toEqual({ pity: 0, fourStar: { pity: 7 } });
		// The wish's 4★ weapons are read, its characters not.
		expect(input.objectives[2]).toMatchObject({ pool: { weapons4: 23 } });
		expect(input.objectives[2].kind === 'chronicled' && input.objectives[2].pool).toEqual({
			weapons4: 23
		});
		expect(validatePlan(input)).toEqual([]);
		// An empty count is an error, on its field.
		p.fourStars[1].copies = 15;
		expect(toPlanInput(p).fourStars![1].copies).toBe(15);
		p.fourStars[1].copies = null;
		expect(validatePlan(toPlanInput(p)).map((i) => `${i.path}:${i.code}`)).toEqual([
			'fourStars.1.copies:four-star-copies'
		]);

		// A role a card can't take falls back to the default; a fourth featured character is an error.
		p.fourStars[0].roles = { [r.id]: 'featured' as never };
		expect(fourStarRole(p, p.fourStars[0], 2)).toBe('none');
		// So does Featured on the other type's banner, which no row could undo.
		for (const [type, id, i] of [['character', w.id, 1] as const, ['weapon', c.id, 0] as const]) {
			p.fourStars = [{ ...newFourStar(), id: 'x', type, roles: { [id]: 'featured' } }];
			expect(fourStarRole(p, p.fourStars[0], i)).toBe('off-banner');
			expect(validatePlan(toPlanInput(p))).toEqual([]);
			expect(sanitizePlan(JSON.parse(JSON.stringify(p))).fourStars[0].roles).toEqual({});
		}
		p.fourStars = ['a', 'b', 'c', 'd'].map((id) => ({ ...newFourStar(), id }));
		expect(validatePlan(toPlanInput(p)).map((i) => `${i.path}:${i.code}`)).toEqual([
			'fourStars.3.roles.0:four-star-featured-count'
		]);
		p.fourStars = Array.from({ length: MAX_FOUR_STARS + 1 }, (_, i) => ({
			...newFourStar(),
			id: `t${i}`,
			type: 'weapon' as const
		}));
		expect(uiIssues(p).map((i) => i.code)).toEqual(['too-many-four-stars']);
	});

	it('sends 4★ starts without a tracked item and the first character’s levels per phase in Starglitter mode', () => {
		const p = defaultPlan();
		const first = newCharacter();
		first.featured4 = [-1, 1, 6];
		const next = newCharacter([first.id]);
		next.phaseJoined = true;
		next.featured4 = [2, 4, 5];
		p.objectives = [first, next, newWeapon(), newChronicled()];
		p.start.character.fourStar = { known: true, pity: 9, guaranteed: true };
		p.start.weapon.fourStar = { known: true, pity: 0, guaranteed: false };
		p.start.chronicled.fourStar = { known: true, pity: 7 };
		expect(toPlanInput(p).objectives[0]).not.toHaveProperty('featured4');
		expect(toPlanInput(p).start.character).not.toHaveProperty('fourStar');
		p.budget.starglitter.on = true;
		const input = toPlanInput(p);
		expect(input.start.character.fourStar).toEqual({ pity: 9, guaranteed: true });
		expect(input.start.weapon.fourStar).toEqual({ pity: 0, guaranteed: false });
		expect(input.start.chronicled?.fourStar).toEqual({ pity: 7 });
		expect(input.objectives[0]).toHaveProperty('featured4', first.featured4);
		expect(input.objectives[1]).not.toHaveProperty('featured4');
		next.phaseJoined = false;
		expect(toPlanInput(p).objectives[1]).toHaveProperty('featured4', next.featured4);
		expect(sanitizePlan(JSON.parse(JSON.stringify(p)))).toEqual(p);
	});

	it('starts a phase’s trio at its first earlier weapon only for Starglitter', () => {
		const p = defaultPlan();
		const w = newWeapon();
		const c = { ...newCharacter(), phaseJoined: true };
		p.objectives = [
			newWeapon(),
			w,
			{ ...newChronicled(), phaseJoined: true },
			{ ...newWeapon(), phaseJoined: true },
			c,
			{ ...newCharacter(), phaseJoined: true }
		];
		expect(toPlanInput(p).objectives[4]).not.toHaveProperty('trioFromWeapon');
		p.budget.starglitter.on = true;
		const input = toPlanInput(p);
		expect(input.objectives[4]).toHaveProperty('trioFromWeapon', w.id);
		expect(input.objectives[5]).not.toHaveProperty('trioFromWeapon');
		expect(validatePlan(input)).toEqual([]);
		c.phaseJoined = false;
		expect(toPlanInput(p).objectives[4]).not.toHaveProperty('trioFromWeapon');
	});

	it('links a character card to the previous one on its phase, while Starglitter mode or a 4★ reads it', () => {
		const p = defaultPlan();
		const a = newCharacter();
		const w = { ...newWeapon([a.id]), phaseJoined: true };
		const b = { ...newCharacter([a.id, w.id]), phaseJoined: true };
		const c = newCharacter([a.id, w.id, b.id]);
		p.objectives = [a, w, b, c];
		const sent = () => toPlanInput(p).objectives.map((o) => 'samePhase' in o && o.samePhase);
		expect(sent()).toEqual([false, false, false, false]);
		p.budget.starglitter.on = true;
		// A weapon card on the phase doesn't break the link; a card on a phase of its own has none.
		expect(sent()).toEqual([false, false, true, false]);
		expect(validatePlan(toPlanInput(p))).toEqual([]);
		// The weapon card on a phase of its own splits the two.
		w.phaseJoined = false;
		expect(sent()).toEqual([false, false, false, false]);
		w.phaseJoined = true;

		// A linked card features the same 4★s: it takes the role of the card it links to.
		p.budget.starglitter.on = false;
		p.fourStars = [{ ...newFourStar(), id: 'x', roles: { [a.id]: 'none', [b.id]: 'featured' } }];
		expect(sent()).toEqual([false, false, true, false]);
		// The weapon card between them, on the same phase, is None too.
		expect([0, 1, 2, 3].map((i) => fourStarRole(p, p.fourStars[0], i))).toEqual([
			'none',
			'none',
			'none',
			'off-banner'
		]);
		expect(toPlanInput(p).fourStars![0].roles?.[b.id]).toBe('none');
		expect(validatePlan(toPlanInput(p))).toEqual([]);
		// Three on one phase: each links to the one before, back to the first.
		c.phaseJoined = true;
		expect(sent()).toEqual([false, false, true, true]);
		expect(fourStarRole(p, p.fourStars[0], 3)).toBe('none');
	});

	it('keeps tracked 4★s, their roles only on objectives they can take', () => {
		const got = sanitizePlan({
			objectives: [
				{ kind: 'character', id: 'c', current: -1, target: 0 },
				{ kind: 'chronicled', id: 'r', path: 'character', targets: [{ current: -1, target: 0 }] }
			],
			fourStars: [
				{
					id: 'x',
					name: 'Bennett',
					type: 'character',
					roles: { c: 'none', r: 'featured', z: 'none' }
				},
				{ id: 'x', type: 'spear', roles: 5 },
				{ id: 'y', type: 'weapon', copies: 15 },
				{ id: 'z', type: 'weapon', copies: null },
				{ id: 'w', type: 'weapon', copies: '15' },
				7
			],
			start: { character: { fourStar: { known: true, pity: 3 } }, chronicled: { fourStar: 'x' } }
		});
		const blank = { name: '', type: 'character', roles: {}, limited: false, copies: 5 };
		expect(got.fourStars).toEqual([
			// Saved without copies, as before weapons could count past R5: the default.
			{ ...blank, id: 'x', name: 'Bennett', roles: { c: 'none' } },
			{ ...blank, id: expect.stringMatching(/^\w{6}$/) },
			{ ...blank, id: 'y', type: 'weapon', copies: 15 },
			{ ...blank, id: 'z', type: 'weapon', copies: null },
			{ ...blank, id: 'w', type: 'weapon' }
		]);
		expect(got.start.character.fourStar).toEqual({ known: true, pity: 3, guaranteed: false });
		expect(got.start.chronicled.fourStar).toEqual({ known: false, pity: 0 });
	});

	it('gives an objective id that is an Object property a new one, its 4★ roles following it', () => {
		// A role stored under `__proto__` would set the prototype instead, and one read under
		// `constructor` would find Object's (Codex review).
		const raw = JSON.parse(`{
			"objectives": [
				{ "kind": "character", "id": "__proto__", "current": -1, "target": 0 },
				{ "kind": "weapon", "id": "constructor" },
				{ "kind": "character", "id": "c", "current": -1, "target": 0 }
			],
			"fourStars": [
				{ "id": "x", "type": "character", "roles": { "__proto__": "none", "c": "none" } },
				{ "id": "toString", "type": "weapon", "roles": { "constructor": "none" } }
			]
		}`);
		const got = sanitizePlan(raw);
		const [a, b, c] = got.objectives.map((o) => o.id);
		for (const id of [a, b]) {
			expect(id).toMatch(/^\w{6}$/);
			expect(id in Object.prototype).toBe(false);
		}
		expect(c).toBe('c');
		expect(got.fourStars.map((f) => [f.id === 'x', f.id in Object.prototype])).toEqual([
			[true, false],
			[false, false]
		]);
		expect(got.fourStars.map((f) => ({ ...f.roles }))).toEqual([
			{ [a]: 'none', c: 'none' },
			{ [b]: 'none' }
		]);
		expect(got.fourStars.every((f) => Object.getPrototypeOf(f.roles) === Object.prototype)).toBe(
			true
		);
		expect(toPlanInput(got).fourStars!.map((f) => f.roles)).toEqual([
			{ [a]: 'none', [b]: 'none', c: 'none' },
			{ [a]: 'none', [b]: 'none', c: 'none' }
		]);
	});

	describe('a tracked 4★ weapon drops on every wish, or only where it is featured or listed', () => {
		/** Two character cards, two weapon cards and a Chronicled one: c, w, d, v, r. */
		const cards = () => {
			const p = defaultPlan();
			const c = { ...newCharacter(), id: 'c' };
			p.objectives = [
				c,
				{ ...newWeapon(), id: 'w' },
				{ ...c, id: 'd' },
				{ ...newWeapon(), id: 'v' },
				{ ...newChronicled(), id: 'r' }
			];
			return p;
		};
		const roles = (p: UiPlan) =>
			p.objectives.map((o, i) => `${o.id} ${fourStarRole(p, p.fourStars[0], i)}`).join(', ');

		it('whatever roles are set, in any order of cards', () => {
			const p = cards();
			const f: UiFourStar = { ...newFourStar(), id: 'x', type: 'weapon' };
			p.fourStars = [f];
			expect(roles(p)).toBe('c off-banner, w featured, d off-banner, v off-banner, r in-list');
			f.limited = true;
			expect(roles(p)).toBe('c none, w featured, d none, v none, r none');
			// Every set of roles, with the first weapon card moved to each end: only the pool decides what
			// isn't featured, and a set Featured stays. Only a limited one can be off a Chronicled list.
			const weaponRoles = ['featured', 'off-banner', 'none', undefined] as const;
			for (const limited of [false, true])
				for (const c of ['off-banner', 'none', undefined] as const)
					for (const w of weaponRoles)
						for (const [v, r] of weaponRoles.flatMap((v) =>
							(['in-list', 'none', undefined] as const).map((r) => [v, r] as const)
						))
							for (const to of [0, 1, 4]) {
								const q = cards();
								const set = Object.entries({ c, w, v, r } as const);
								const roles = Object.fromEntries(set.flatMap(([id, x]) => (x ? [[id, x]] : [])));
								q.fourStars = [{ ...f, limited, roles }];
								moveObjective(q.objectives, 1, to, q.fourStars);
								const got = toPlanInput(q).fourStars![0].roles!;
								const rest = limited ? 'none' : 'off-banner';
								const listed = limited ? (r ?? 'none') : 'in-list';
								expect(got).toMatchObject({ c: rest, d: rest, r: listed });
								for (const [id, x] of [['w', w] as const, ['v', v] as const])
									if (x) expect(got[id]).toBe(x === 'featured' ? x : rest);
									else expect(['featured', rest]).toContain(got[id]);
							}
			// Another card added to a limited weapon's plan doesn't drop it either.
			p.objectives.push({ ...newCharacter(), id: 'e' });
			expect(fourStarRole(p, f, 5)).toBe('none');
			// A character can have both: None in its debut version, off-banner from the next.
			p.fourStars = [{ ...newFourStar(), id: 'x', roles: { w: 'none' } }];
			expect(roles(p)).toBe('c featured, w none, d off-banner, v off-banner, r none, e off-banner');
		});

		it('and one saved before that was kept is limited if an Event Wish was set to None', () => {
			const saved = (roles: Record<string, string>, more: object = {}) => {
				const p = JSON.parse(JSON.stringify(cards()));
				p.fourStars = [{ id: 'x', type: 'weapon', roles, ...more }];
				return p;
			};
			const limited = (raw: unknown) => sanitizePlan(raw).fourStars[0].limited;
			expect(limited(saved({}))).toBe(false);
			expect(limited(saved({ c: 'off-banner', w: 'featured', v: 'off-banner' }))).toBe(false);
			// "Only when featured", then a card added after it (d) at the default, Off-banner.
			const p = sanitizePlan(saved({ c: 'none', v: 'none', r: 'none' }));
			expect(p.fourStars[0].limited).toBe(true);
			expect(roles(p)).toBe('c none, w featured, d none, v none, r none');
			// The mix that can't happen: no drop on the character banners, off-banner on the weapon one.
			expect(roles(sanitizePlan(saved({ c: 'none', w: 'off-banner', d: 'none' })))).toBe(
				'c none, w none, d none, v none, r none'
			);
			// Not in a Chronicled Wish's list says nothing about it, nor does a role that was never read:
			// d takes c's role while they share a phase.
			expect(limited(saved({ r: 'none' }))).toBe(false);
			// Unless it dropped off-banner nowhere: "Only when featured" on a weapon and a Chronicled card.
			const two = (roles: Record<string, string>) => {
				const p = saved(roles);
				p.objectives = p.objectives.filter((o: { id: string }) => 'wr'.includes(o.id));
				return p;
			};
			expect(roles(sanitizePlan(two({ r: 'none' })))).toBe('w featured, r none');
			expect(roles(sanitizePlan(two({})))).toBe('w featured, r in-list');
			expect(roles(sanitizePlan(two({ w: 'off-banner', r: 'none' })))).toBe(
				'w off-banner, r in-list'
			);
			const joined = saved({ d: 'none' });
			expect(limited(joined)).toBe(true);
			joined.objectives[1].phaseJoined = joined.objectives[2].phaseJoined = true;
			expect(limited(joined)).toBe(false);
			// Once kept, it is read as it is.
			expect(limited(saved({ c: 'none' }, { limited: false }))).toBe(false);
			expect(limited(saved({}, { limited: true }))).toBe(true);
			expect(limited(saved({}, { limited: 'yes' }))).toBe(false);
			// A character has none.
			expect(limited(saved({ c: 'none' }, { type: 'character', limited: true }))).toBe(false);
		});
	});

	it('invalid amounts are UI errors and give no budget', () => {
		const p = defaultPlan();
		const [part] = p.budget.parts;
		part.mode = 'currency';
		part.currency.amounts.primogems = -5;
		part.currency.amounts.fates = 2.5;
		expect(uiIssues(p).map((i) => i.path)).toEqual([
			'budget.parts.0.currency.amounts.fates',
			'budget.parts.0.currency.amounts.primogems'
		]);
		expect(budgetView(p).pulls).toBeNull();
		// In direct mode the currency fields don't matter.
		part.mode = 'pulls';
		expect(uiIssues(p)).toEqual([]);
	});
});

describe('budget cards', () => {
	/** A plan with these cards, each direct with a pull count or from currency. */
	function cards(...xs: (number | null | Partial<UiBudgetPart['currency']['amounts']>)[]): UiPlan {
		const p = defaultPlan();
		p.budget.parts = xs.map((x, i) => {
			const part = newBudgetPart(
				p.budget.parts.map((q) => q.id),
				typeof x === 'object' && x !== null ? null : x
			);
			part.label = `Card ${i + 1}`;
			if (typeof x === 'object' && x !== null) {
				part.mode = 'currency';
				Object.assign(part.currency.amounts, x);
			}
			return part;
		});
		return p;
	}

	it('adds up the cards switched on', () => {
		const p = cards(80, 60, { fates: 5, primogems: 480 });
		expect(budgetView(p).pulls).toBe(80 + 60 + 8);
		expect(budgetView(p).parts.map((v) => v.pulls)).toEqual([80, 60, 8]);
		p.budget.parts[1].on = false;
		expect(budgetView(p).pulls).toBe(88);
		expect(budgetView(p).parts.map((v) => v.counted)).toEqual([true, false, true]);
		// An empty card adds nothing; with nothing else counted there is no budget.
		p.budget.parts[0].pulls = null;
		expect(budgetView(p).pulls).toBe(8);
		p.budget.parts[2].on = false;
		expect(budgetView(p).pulls).toBeNull();
		expect(uiIssues(p)).toEqual([]);
		p.budget.parts[0].on = false;
		expect(budgetView(p).pulls).toBeNull();
	});

	it('a lone card counts even when switched off', () => {
		const p = cards(80);
		p.budget.parts[0].on = false;
		expect(budgetView(p).pulls).toBe(80);
		p.budget.parts[0].pulls = 2.5;
		expect(uiIssues(p)).toHaveLength(1);
	});

	it('converts the currency of all counted cards together, so leftovers combine', () => {
		const p = cards(
			{ primogems: 3000, starglitter: 3 }, // 18 pulls, 120 Primogems and 3 Starglitter left
			{ primogems: 12050, crystals: 60, starglitter: 4 }, // 75 pulls, 110 and 4 left
			10
		);
		const v = budgetView(p);
		expect(v.parts.map((x) => x.pulls)).toEqual([18, 75, 10]);
		// 15,110 Primogems give 94 pulls, 70 left; 7 Starglitter give 1, 2 left.
		expect(v.pulls).toBe(94 + 1 + 10);
		expect(v.combined).toBe(2);
		expect(v.pooled).toMatchObject({ pulls: 95, gemsLeft: 70, starglitterLeft: 2 });
		expect(v.starglitterLeft).toBe(2);
		// A source left out of one card is left out of the total only for that card.
		p.budget.parts[1].currency.include.crystals = false;
		expect(budgetView(p).pooled).toMatchObject({ gemsLeft: 10, starglitterLeft: 2 });
		expect(budgetView(p).pulls).toBe(94 + 1 + 10);
		// With one currency card counted, nothing is pooled.
		p.budget.parts[1].on = false;
		expect(budgetView(p)).toMatchObject({ pulls: 28, pooled: null, combined: 0 });
		expect(budgetView(p).starglitterLeft).toBe(3);
	});

	it('sends the counted cards’ Starglitter left over together', () => {
		const p = cards({ fates: 10, starglitter: 3 }, { starglitter: 4 });
		p.budget.starglitter.on = true;
		expect(toPlanInput(p).starglitter).toEqual({ maxedShare: 0.5, leftover: 2 });
		expect(budgetView(p).pulls).toBe(11);
		p.budget.parts[1].on = false;
		expect(toPlanInput(p).starglitter).toEqual({ maxedShare: 0.5, leftover: 3 });
	});

	it('takes amounts up to a billion, so the cards add up exactly', () => {
		// Two Starglitter amounts near 2⁵², each exact in a double, summed to one off: a remainder
		// of 2 for 3, and other odds.
		const huge = cards({ starglitter: 4503599627370496 }, { starglitter: 4503599627370497 });
		expect(uiIssues(huge).map((i) => i.path)).toEqual([
			'budget.parts.0.currency.amounts.starglitter',
			'budget.parts.1.currency.amounts.starglitter'
		]);
		expect(budgetView(huge).pulls).toBeNull();
		expect(uiIssues(cards(MAX_BUDGET_AMOUNT + 1)).map((i) => i.code)).toEqual(['budget-range']);
		// At the most on every card and source, the sum is exact.
		const all = Object.fromEntries(CURRENCY_SOURCES.map((s) => [s, MAX_BUDGET_AMOUNT]));
		const most = cards(
			...Array.from({ length: MAX_BUDGET_PARTS - 1 }, () => all),
			MAX_BUDGET_AMOUNT
		);
		most.budget.starglitter.on = true;
		expect(uiIssues(most)).toEqual([]);
		const { pulls, starglitterLeft } = budgetView(most);
		expect(Number.isSafeInteger(pulls)).toBe(true);
		// 7 × 10⁹ Starglitter: 1.4 × 10⁹ fates, none left over.
		expect(starglitterLeft).toBe(0);
	});

	it('checks only the counted cards, naming each', () => {
		const p = cards(2.5, { primogems: -1 });
		p.budget.parts[1].label = '';
		expect(uiIssues(p).map((i) => [i.path, i.message])).toEqual([
			[
				'budget.parts.0.pulls',
				'Card 1: The budget must be a whole number of pulls from 0 to 1,000,000,000.'
			],
			[
				'budget.parts.1.currency.amounts.primogems',
				'Budget 2: Primogems must be a whole number from 0 to 1,000,000,000.'
			]
		]);
		expect(budgetView(p).pulls).toBeNull();
		p.budget.parts[0].on = false;
		expect(uiIssues(p).map((i) => i.path)).toEqual(['budget.parts.1.currency.amounts.primogems']);
		p.budget.parts[1].on = false;
		expect(uiIssues(p)).toEqual([]);
		expect(budgetView(p).parts.map((v) => v.pulls)).toEqual([null, null]);
	});

	it('finds what a direct card needs for a total', () => {
		const p = cards(80, { primogems: 100 }, { primogems: 100 });
		// The others give 1 pull, from their Primogems together.
		expect(partFor(p, 0, 200)).toBe(199);
		expect(partFor(p, 0, 1)).toBe(0);
		expect(partFor(p, 0, 0)).toBeNull();
		expect(partFor(p, 1, 200)).toBeNull(); // a currency card
		p.budget.parts[2].currency.amounts.primogems = -1;
		expect(partFor(p, 0, 200)).toBeNull();
		p.budget.parts[2].on = false;
		expect(partFor(p, 0, 200)).toBe(200);
		p.budget.parts[0].on = false;
		expect(partFor(p, 0, 200)).toBeNull();
	});

	it('reads saved cards field by field', () => {
		const parts = (x: unknown) => sanitizePlan({ budget: { parts: x } }).budget.parts;
		expect(parts([])).toEqual([expect.objectContaining({ mode: 'pulls', pulls: 100 })]);
		expect(parts('many')).toHaveLength(1);
		const got = parts([
			{ id: 'a', label: 'Now', on: false, mode: 'currency', currency: { amounts: { fates: 3 } } },
			{ id: 'a', label: 7, on: 'yes', mode: 'gems', pulls: 'lots' },
			null
		]);
		expect(got).toHaveLength(2);
		expect(got[0]).toMatchObject({ id: 'a', label: 'Now', on: false, mode: 'currency' });
		expect(got[0].currency.amounts).toEqual({
			fates: 3,
			primogems: 0,
			crystals: 0,
			starglitter: 0
		});
		expect(got[1]).toMatchObject({ label: '', on: true, mode: 'pulls', pulls: null });
		expect(got[1].id).not.toBe('a');
		// A lone card is switched on: it has no switch.
		expect(parts([{ on: false, pulls: 5 }])).toMatchObject([{ on: true, pulls: 5 }]);
		expect(parts(Array.from({ length: 20 }, () => ({})))).toHaveLength(MAX_BUDGET_PARTS);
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
			'0:R1',
			'0:R2',
			'1:R2',
			'all:Both'
		]);
	});

	it('lists a Chronicled card’s milestones by its path, target by target', () => {
		const one = (current: number, target: number) => [{ name: '', current, target }];
		expect(milestoneChips({ ...newChronicled(), targets: one(-1, 1) }).map((c) => c.label)).toEqual(
			['C0', 'C1']
		);
		const weapon = { ...newChronicled(), path: 'weapon' as const, targets: one(0, 2) };
		expect(milestoneChips(weapon).map((c) => c.label)).toEqual(['R1', 'R2']);
		expect(milestoneChips({ ...weapon, targets: one(-1, 2) })).toEqual([]);
		expect(milestoneChips({ ...weapon, targets: one(0, 6) })).toEqual([]);
		const three = {
			...newChronicled(),
			targets: [...one(-1, 0), ...one(0, 2), ...one(5, 6)]
		};
		expect(milestoneChips(three).map((c) => `${c.group}:${c.label}`)).toEqual([
			'0:C0',
			'1:C1',
			'1:C2',
			'2:C6',
			'all:All'
		]);
		// No completion while a target has no milestones.
		expect(milestoneChips({ ...three, targets: [...one(-1, 0), ...one(3, 3)] })).toEqual([
			{ label: 'C0', group: 0 }
		]);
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

describe('phases', () => {
	/** Cards named by letter, a `-` joining a card to the one before: 'a-b c' is a and b on one phase. */
	function cards(spec: string): UiObjective[] {
		const out: UiObjective[] = [];
		for (const m of spec.matchAll(/(-?)(\w)/g))
			out.push({ ...newCharacter(), id: m[2], phaseJoined: m[1] === '-' });
		return out;
	}
	const spell = (list: UiObjective[]) =>
		list.map((o, i) => (i === 0 ? '' : o.phaseJoined ? '-' : ' ') + o.id).join('');
	const moved = (spec: string, from: number, to: number) => {
		const list = cards(spec);
		moveObjective(list, from, to);
		return spell(list);
	};

	it('numbers the phases in plan order, and lists each by its first and last card', () => {
		expect(phaseOf(cards('a-b c d-e-f'))).toEqual([0, 0, 1, 2, 2, 2]);
		expect(phaseRuns(cards('a-b c d-e-f'))).toEqual([
			{ start: 0, end: 1 },
			{ start: 2, end: 2 },
			{ start: 3, end: 5 }
		]);
	});

	it('moves a phase past the phases around it, a card alone being one', () => {
		const movedPhase = (spec: string, from: number, to: number) => {
			const list = cards(spec);
			movePhase(list, from, to);
			return spell(list);
		};
		expect(movedPhase('a-b c d-e', 0, 1)).toBe('c a-b d-e');
		expect(movedPhase('a-b c d-e', 0, 2)).toBe('c d-e a-b');
		expect(movedPhase('a-b c d-e', 2, 1)).toBe('a-b d-e c');
		expect(movedPhase('a-b c d-e', 2, 0)).toBe('d-e a-b c');
		expect(movedPhase('a-b c d-e', 1, 3)).toBe('a-b c d-e');
		expect(movedPhase('a-b c d-e', 3, 1)).toBe('a-b c d-e');
	});

	it('moves a card within its phase, and takes it out past either end', () => {
		expect(moved('a-b-c d', 2, 1)).toBe('a-c-b d');
		expect(moved('a-b-c d', 2, 0)).toBe('c-a-b d');
		expect(moved('x a-b-c', 1, 0)).toBe('a x b-c');
		expect(moved('a-b-c x', 2, 3)).toBe('a-b x c');
		// The ↑ button, step by step: to the top of its phase, then out past the card above.
		expect(moved('x a-b', 2, 1)).toBe('x b-a');
		expect(moved('x b-a', 1, 0)).toBe('b x a');
	});

	it('joins the phase a card lands inside, and is on its own between two phases', () => {
		expect(moved('a-b x', 2, 1)).toBe('a-x-b');
		expect(moved('x a-b', 0, 1)).toBe('a-x-b');
		expect(moved('a-b c-d x', 4, 2)).toBe('a-b x c-d');
		// Dropped from one phase into another, or past its end.
		expect(moved('a-b c-d', 1, 2)).toBe('a c-b-d');
		expect(moved('a-b c-d', 0, 2)).toBe('b c-a-d');
		expect(moved('a-b c-d', 1, 3)).toBe('a c-d b');
		// Two cards, each alone: they swap, still apart.
		expect(moved('a b', 0, 1)).toBe('b a');
	});

	it('keeps the cards on either side of a removed one joined only if it was joined to both', () => {
		const removed = (spec: string, i: number) => {
			const list = cards(spec);
			const o = removeObjective(list, i);
			return `${o.id}: ${spell(list)}`;
		};
		expect(removed('a-b-c', 1)).toBe('b: a-c');
		expect(removed('a-b c', 1)).toBe('b: a c');
		expect(removed('a b-c', 1)).toBe('b: a c');
		expect(removed('a-b c', 0)).toBe('a: b c');
		expect(removed('a b-c', 2)).toBe('c: a b');
	});

	it('keeps the featured levels when the first character moves or leaves, even without tracked items', () => {
		const a = newCharacter();
		a.featured4 = [1, 2, 6];
		const b = newCharacter([a.id]);
		b.featured4 = [0, 0, 0];
		b.phaseJoined = true;
		const c = newCharacter([a.id, b.id]);
		c.phaseJoined = true;
		const list = [a, b, c];
		moveObjective(list, 1, 0);
		expect(b.featured4).toEqual([1, 2, 6]);
		removeObjective(list, 0);
		removeObjective(list, 0);
		expect(c.featured4).toEqual([1, 2, 6]);
	});

	it("keeps a phase's tracked 4★ roles when another card comes first on it", () => {
		/**
		 * Each card with the role a tracked 4★ reads on it after `edit`, the roles in `set` by card;
		 * `w` is a weapon card.
		 */
		const roles = (
			spec: string,
			set: Record<string, 'featured' | 'off-banner' | 'none'>,
			edit: (list: UiObjective[], fourStars: UiFourStar[]) => unknown
		) => {
			const list = cards(spec).map((o) =>
				o.id === 'w' ? { ...newWeapon(), id: 'w', phaseJoined: o.phaseJoined } : o
			);
			const plan = { ...defaultPlan(), objectives: list };
			plan.fourStars = [{ ...newFourStar(), roles: { ...set } }];
			edit(list, plan.fourStars);
			const f = plan.fourStars[0];
			return `${spell(list)} = ${list.map((_, i) => fourStarRole(plan, f, i)).join(' ')}`;
		};
		// The phase's role is a's; b's own is left from before it was joined.
		const set = { x: 'none', a: 'featured', b: 'none' } as const;
		expect(roles('x a-b', set, () => {})).toBe('x a-b = none featured featured');
		// b moved to the top of the phase, or a removed: b reads the phase's role.
		const up = (l: UiObjective[], f: UiFourStar[]) => moveObjective(l, 2, 1, f);
		expect(roles('x a-b', set, up)).toBe('x b-a = none featured featured');
		const gone = (l: UiObjective[], f: UiFourStar[]) => removeObjective(l, 1, f);
		expect(roles('x a-b', set, gone)).toBe('x b = none featured');
		// With none set on the phase, b reads the default for its place, as a did.
		expect(roles('x a-b', { x: 'none', b: 'none' }, up)).toBe('x b-a = none off-banner off-banner');

		// a taken out past the top keeps its role, and so does the phase it left.
		const out = (l: UiObjective[], f: UiFourStar[]) => moveObjective(l, 1, 0, f);
		expect(roles('x a-b-c', { x: 'featured', a: 'none', b: 'featured' }, out)).toBe(
			'a x b-c = none featured none none'
		);
		// a dropped into a phase ahead of its first character card reads that phase's role, and b,
		// left first on a's, reads a's as it was. The weapon card, unset, comes before that None.
		const into = (l: UiObjective[], f: UiFourStar[]) => moveObjective(l, 2, 1, f);
		expect(roles('w-c a-b', { c: 'featured', a: 'none', b: 'off-banner' }, into)).toBe(
			'w-a-c b = none featured featured none'
		);
		// A phase moved whole keeps its first card.
		const whole = (l: UiObjective[]) => movePhase(l, 1, 0);
		expect(roles('x a-b', set, whole)).toBe('a-b x = featured featured none');
	});
});

describe('a tracked 4★ character is None up to some phase, then off-banner for good', () => {
	type Set = Record<string, 'featured' | 'off-banner' | 'none' | 'in-list'>;
	/**
	 * Character cards named by letter, but `v` and `w` weapon cards and `r` a Chronicled one, a `-`
	 * joining a card to the one before; with one tracked character, the roles in `set` by card.
	 */
	function planOf(spec: string, set: Set): UiPlan {
		const p = defaultPlan();
		p.objectives = [...spec.matchAll(/(-?)(\w)/g)].map(([, join, id]) => {
			const o =
				id === 'r' ? newChronicled() : 'vw'.includes(id) ? newWeapon() : (newCharacter() as object);
			return { ...o, id, phaseJoined: join === '-' } as UiObjective;
		});
		p.fourStars = [{ ...newFourStar(), id: 'x', roles: { ...set } }];
		return p;
	}
	const rows = (p: UiPlan) => fourStarRoles(p, p.fourStars[0]);
	const read = (p: UiPlan) =>
		rows(p)
			.map((r) => r.role)
			.join(' ');
	/**
	 * Whether these roles, by card, can happen on Event cards: no None after an Off-banner or beside one
	 * on a phase, nor two phases or more after a Featured one.
	 */
	function possible(p: UiPlan, roles: (string | undefined)[]): boolean {
		const phase = phaseOf(p.objectives);
		return roles.every(
			(a, i) =>
				a !== 'none' ||
				roles.every(
					(b, j) =>
						(b !== 'off-banner' || (j > i && phase[j] !== phase[i])) &&
						(b !== 'featured' || phase[i] <= phase[j] + 1)
				)
		);
	}
	const happens = (p: UiPlan) =>
		possible(
			p,
			rows(p).map((r) => r.role)
		);
	/** Every plan of up to four cards of the two Event kinds, joined and set in every way. */
	function* plans(): Generator<[string, Set]> {
		const roles = [undefined, 'featured', 'off-banner', 'none'] as const;
		for (let n = 1; n <= 4; n++)
			for (let kinds = 0; kinds < 2 ** n; kinds++) {
				// At most two weapon cards: `v` and `w`.
				const ids = [...'abcd'.slice(0, n)];
				const weapons = ids.flatMap((_, i) => ((kinds >> i) & 1 ? [i] : []));
				if (weapons.length > 2) continue;
				weapons.forEach((i, k) => (ids[i] = 'vw'[k]));
				for (let joins = 0; joins < 2 ** (n - 1); joins++) {
					const spec = ids
						.map((id, i) => (i === 0 ? '' : (joins >> (i - 1)) & 1 ? '-' : ' ') + id)
						.join('');
					for (let k = 0; k < 4 ** n; k++) {
						const set: Set = {};
						ids.forEach((id, i) => {
							const role = roles[(k >> (2 * i)) & 3];
							if (role) set[id] = role;
						});
						yield [spec, set];
					}
				}
			}
	}

	it('whatever is set, joined, moved or removed', () => {
		const wrong: unknown[] = [];
		for (const [spec, set] of plans()) {
			const p = planOf(spec, set);
			if (!happens(p)) wrong.push([spec, set, read(p)]);
			const n = p.objectives.length;
			for (let from = 0; from < n; from++)
				for (let to = 0; to < n; to++) {
					const q = planOf(spec, set);
					// Moving a card onto itself stands for removing it.
					if (from === to) removeObjective(q.objectives, from, q.fourStars);
					else moveObjective(q.objectives, from, to, q.fourStars);
					if (!happens(q)) wrong.push([spec, set, from, to, read(q)]);
				}
		}
		expect(wrong.slice(0, 5)).toEqual([]);
	});

	it('and reads what is set wherever that can happen', () => {
		const wrong: unknown[] = [];
		for (const [spec, set] of plans()) {
			const p = planOf(spec, set);
			const links = characterPhaseLinks(p.objectives);
			const own = p.objectives.map((o, i) => (links[i] < 0 ? set[o.id] : undefined));
			// Featured on a weapon card is no role of a character's.
			if (own.some((r, i) => r === 'featured' && p.objectives[i].kind === 'weapon')) continue;
			// The first character card is Featured unless something else is set.
			const first = p.objectives.findIndex((o) => o.kind === 'character');
			const asked = own.map((r, i) => r ?? (i === first ? 'featured' : undefined));
			const got = rows(p).map((r) => r.role);
			if (possible(p, asked) && own.some((r, i) => r && r !== got[i]))
				wrong.push([spec, set, read(p)]);
		}
		expect(wrong.slice(0, 5)).toEqual([]);
	});

	it('offers only roles that can be set, leaving the cards before as they were', () => {
		const wrong: unknown[] = [];
		const store = new PlanStore();
		for (const [spec, set] of plans()) {
			// Featured on a weapon card is never set on a character, nor loaded.
			if (set.v === 'featured' || set.w === 'featured') continue;
			const p = planOf(spec, set);
			const links = characterPhaseLinks(p.objectives);
			const before = rows(p);
			p.objectives.forEach((o, i) => {
				if (links[i] >= 0) return;
				for (const role of ['featured', 'off-banner', 'none'] as const) {
					if (role === before[i].blocked || (role === 'featured' && o.kind === 'weapon')) continue;
					store.plan = planOf(spec, set);
					store.setFourStarRole(0, i, role);
					const after = rows(store.plan);
					if (after[i].role !== role || before.some((r, j) => j < i && r.role !== after[j].role))
						wrong.push([spec, set, i, role, read(p), read(store.plan)]);
				}
			});
		}
		expect(wrong.slice(0, 5)).toEqual([]);
	});

	it('blocks None after an Off-banner card, until that one changes', () => {
		const p = planOf('a b c', { a: 'none', b: 'none', c: 'none' });
		const f = p.fourStars[0];
		expect(read(p)).toBe('none none none');
		expect(rows(p).map((r) => r.blocked)).toEqual([null, null, null]);
		f.roles.b = 'off-banner';
		expect(read(p)).toBe('none off-banner off-banner');
		expect(rows(p).map((r) => r.blocked)).toEqual([null, null, 'none']);
		// A later card can still feature it.
		f.roles.c = 'featured';
		expect(rows(p)[2]).toEqual({ role: 'featured', blocked: 'none' });
		// What was set on c is kept, and read again once it can be.
		f.roles.c = 'none';
		f.roles.b = 'none';
		expect(read(p)).toBe('none none none');
	});

	it('is None no later than the phase after the first that features it', () => {
		const none = { b: 'none', c: 'none', d: 'none', w: 'none' } as const;
		// The debut version's other phase, but not a third one.
		const p = planOf('a b c', none);
		expect(read(p)).toBe('featured none off-banner');
		expect(rows(p).map((r) => r.blocked)).toEqual([null, null, 'none']);
		// Phases count, not cards: the first one's weapon card and both of the second's can be None.
		expect(read(planOf('a-w b c', none))).toBe('featured none none off-banner');
		expect(read(planOf('a b-w c', none))).toBe('featured none none off-banner');
		// Joining two cards brings a None back within reach, and splitting them takes it out.
		const q = planOf('a w b', none);
		expect(read(q)).toBe('featured none off-banner');
		q.objectives[1].phaseJoined = true;
		expect(read(q)).toBe('featured none none');
		// Before it is first featured it can be None on any number; a rerun doesn't start over.
		expect(read(planOf('a b c d', { ...none, a: 'none', c: 'featured' }))).toBe(
			'none none featured none'
		);
		expect(read(planOf('a b c d', { ...none, b: 'featured' }))).toBe(
			'featured featured off-banner off-banner'
		);
		// A None out of reach doesn't make the cards before it None either.
		expect(read(planOf('a b c', { c: 'none' }))).toBe('featured off-banner off-banner');
		// A Chronicled Wish on a phase of its own is a phase too.
		expect(read(planOf('a r b', none))).toBe('featured none off-banner');
		expect(read(planOf('a-r b', none))).toBe('featured none none');
	});

	it('takes a None that was set over an Off-banner that was not', () => {
		expect(read(planOf('w a b', { b: 'none' }))).toBe('none featured none');
		expect(read(planOf('w a b', { w: 'off-banner', b: 'none' }))).toBe(
			'off-banner featured off-banner'
		);
		// v's Off-banner isn't read beside a's None, so it doesn't stand in the way of c's.
		expect(read(planOf('a-v w c', { a: 'none', v: 'off-banner', c: 'none' }))).toBe(
			'none none none none'
		);
	});

	it('shares None or Off-banner across a phase, whose cards are of one version', () => {
		expect(rows(planOf('a-w b', { a: 'none' }))).toEqual([
			{ role: 'none', blocked: null },
			{ role: 'none', blocked: 'off-banner' },
			{ role: 'off-banner', blocked: null }
		]);
		expect(read(planOf('a-w b', { a: 'featured', w: 'none' }))).toBe('featured none off-banner');
		expect(read(planOf('w-a b', { w: 'off-banner', a: 'none' }))).toBe(
			'off-banner off-banner off-banner'
		);
	});

	it('leaves a Chronicled Wish’s list out of it', () => {
		const p = planOf('a r b r', { a: 'off-banner', r: 'none' });
		expect(rows(p)[1]).toEqual({ role: 'none', blocked: null });
		expect(read(planOf('r a b', { r: 'in-list', a: 'none' }))).toBe('in-list none off-banner');
		expect(read(planOf('a-r-b', { a: 'none', r: 'in-list' }))).toBe('none in-list none');
	});
});

describe('sanitizing saved and shared JSON', () => {
	it('migrates the old character links across intervening cards and keeps the phase’s roles', () => {
		const p = sanitizePlan({
			v: 1,
			objectives: [
				{ kind: 'weapon' },
				{ kind: 'character', id: 'a', samePhase: true },
				{ kind: 'weapon' },
				{ kind: 'chronicled' },
				{ kind: 'character', id: 'b', samePhase: true },
				{ kind: 'character', id: 'c', samePhase: true },
				{ kind: 'character', id: 'd', samePhase: false },
				{ kind: 'character', samePhase: 'yes' }
			],
			fourStars: [{ id: 'f', type: 'character', roles: { a: 'featured', b: 'none' } }]
		});
		expect(phaseOf(p.objectives)).toEqual([0, 1, 1, 1, 1, 1, 2, 3]);
		const input = toPlanInput(p);
		expect(input.objectives[4]).toHaveProperty('samePhase', true);
		expect(input.fourStars![0].roles).toMatchObject({
			a: 'featured',
			b: 'featured',
			c: 'featured'
		});
		expect(sanitizePlan(JSON.parse(JSON.stringify(p)))).toEqual(p);
	});

	it('respects explicit phase boundaries over stale character links', () => {
		const p = sanitizePlan({
			objectives: [
				{ kind: 'character' },
				{ kind: 'weapon', phaseJoined: false },
				{ kind: 'character', samePhase: true, phaseJoined: true },
				{ kind: 'character', samePhase: true, phaseJoined: false }
			]
		});
		expect(phaseOf(p.objectives)).toEqual([0, 1, 1, 2]);
	});

	it('falls back to the slider for missing or invalid featured levels', () => {
		for (const featured4 of [undefined, null, [0, 1], [-1, 2, 9], [0, '1', 2]]) {
			const p = sanitizePlan({ objectives: [{ ...newCharacter(), featured4 }] });
			expect(p.objectives[0]).not.toHaveProperty('featured4');
		}
	});

	it('round-trips a valid plan', () => {
		const p = withWeapons({ secondary: { name: 'B', current: 0, target: 1 } });
		p.objectives.push({
			...newChronicled(),
			targets: [
				{ name: 'Albedo', current: -1, target: 2 },
				{ name: 'Eula', current: 1, target: 2 }
			],
			banner: { fatePoints: 1, toward: 1 },
			pool: { characters5: 6, weapons5: 4, characters4: null, weapons4: 30 }
		});
		p.start.chronicled.pity = 61;
		p.start.weapon.fourStar = { known: true, pity: 8, guaranteed: true };
		p.fourStars = [
			{
				id: 'x',
				name: 'Fischl',
				type: 'character',
				roles: { [p.objectives[0].id]: 'none' },
				limited: false,
				copies: 5
			}
		];
		p.pools = { standard5: 9, characters4: null, weapons4: 20 };
		p.history = { results: ['featured', 'lost', 'featured'], sinceV5: true, lostBeforeV5: true };
		p.settings = { counter2Win: 0.7, precision: 'full', allStarts: true };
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
			budget: { parts: [{ mode: 'currency', currency: { amounts: { fates: 'many' } } }] },
			settings: { precision: 3 },
			history: { results: ['featured', 'teleported'], sinceV5: true, lostBeforeV5: 'yes' }
		});
		const unknown = { known: false, pity: 0, guaranteed: false };
		expect(s.start.character).toEqual({
			pity: 120,
			guaranteed: false,
			counter: 'unknown',
			fourStar: unknown
		});
		expect(s.start.weapon).toEqual({ pity: 0, guaranteed: false, fourStar: unknown });
		expect(s.start.chronicled).toEqual({ pity: 0, fourStar: { known: false, pity: 0 } });
		expect(s.objectives.map((o) => o.kind)).toEqual(['character', 'weapon']);
		expect(s.objectives[0]).toMatchObject({ id: 'a', name: '', current: 2, target: 1 });
		expect(s.objectives[1].id).not.toBe('a'); // duplicate ids are replaced
		expect(s.objectives[1]).toMatchObject({ primary: { target: 9 }, secondary: null });
		expect(s.budget.parts[0].mode).toBe('currency');
		expect(s.budget.parts[0].currency.amounts.fates).toBe(0);
		expect(s.settings.precision).toBe(2);
		expect(s.history).toEqual({ results: ['featured'], sinceV5: true, lostBeforeV5: null });
	});

	it('reads a card as joined to the phase above only if saved so, never the first', () => {
		const got = sanitizePlan({
			objectives: [
				{ kind: 'character', phaseJoined: true },
				{ kind: 'weapon', phaseJoined: true },
				{ kind: 'chronicled', phaseJoined: true },
				{ kind: 'character', phaseJoined: 'yes' },
				{ kind: 'character' }
			]
		});
		expect(got.objectives.map((o) => o.phaseJoined)).toEqual([false, true, true, false, false]);
	});

	it('reads a Chronicled card field by field, with levels that fit its path', () => {
		const card = (x: object) =>
			sanitizePlan({ objectives: [{ kind: 'chronicled', ...x }] }).objectives[0];
		expect(card({ path: 'weapon', banner: { fatePoints: 3 } })).toMatchObject({
			path: 'weapon',
			targets: [{ name: '', current: 0, target: 1 }],
			banner: { fatePoints: 0, toward: 0 }
		});
		expect(card({ path: 'polearm', targets: [{ current: 2, target: 4 }, 'x'] })).toMatchObject({
			path: 'character',
			targets: [{ name: '', current: 2, target: 4 }]
		});
		expect(card({})).toMatchObject({
			targets: [{ name: '', current: -1, target: 0 }],
			banner: { fatePoints: 0, toward: 0 },
			pool: { characters5: 5, weapons5: 5, characters4: 4 }
		});
		expect(card({ pool: { characters5: 'six', characters4: 120 } })).toMatchObject({
			pool: { characters5: 5, characters4: 120 }
		});
		// The Fate Point's target is one of the card's; a wish holds at most 20 of a path.
		const two = [{ name: 'A' }, { name: 'B' }];
		expect(card({ targets: two, banner: { fatePoints: 1, toward: 1 } })).toMatchObject({
			banner: { fatePoints: 1, toward: 1 }
		});
		expect(card({ targets: two, banner: { fatePoints: 1, toward: 2 } })).toMatchObject({
			banner: { fatePoints: 1, toward: 0 }
		});
		const many = Array.from({ length: 30 }, () => ({}));
		expect((card({ targets: many }) as UiChronicled).targets).toHaveLength(20);
	});

	it('garbage gives the default plan; an explicit empty list stays empty', () => {
		for (const x of [null, 42, 'plan', [1, 2]]) {
			const s = sanitizePlan(x);
			expect(s.objectives).toHaveLength(1);
			expect(s.budget.parts).toMatchObject([{ mode: 'pulls', pulls: 100 }]);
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
