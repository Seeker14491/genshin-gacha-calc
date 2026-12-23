// 4★ targets in the planner's state (PLAN.md §1.9, §4.2, §4.4): the store's edits, the roles they
// settle, the engine input, saved plans and share links.
import { describe, expect, it } from 'vitest';
import { validatePlan } from '#lib/engine/index.js';
import { PlanStore } from './plan.svelte.js';
import {
	canAddGoal,
	defaultPlan,
	fourStarRole,
	goalCandidates,
	goalCardFor,
	laterGoalCard,
	milestoneChips,
	goalsOn,
	newCharacter,
	newChronicled,
	newFourStar,
	newWeapon,
	objectiveTitle,
	sameBannerHints,
	sanitizePlan,
	toPlanInput,
	type UiFourStar,
	type UiObjective,
	type UiPlan
} from './schema';
import { decodeShare, encodeShare, samePlan } from './share';

const KIND = { c: newCharacter, w: newWeapon, r: newChronicled };

/** A store with cards named by kind and a phase per group: 'cc|w' is two character cards, then a weapon. */
function storeOf(cards: string): PlanStore {
	const store = new PlanStore();
	const plan = defaultPlan();
	plan.objectives = cards.split('|').flatMap((run) =>
		[...run].map((k, i): UiObjective => {
			const o = KIND[k as keyof typeof KIND]();
			return { ...o, phaseJoined: i > 0 };
		})
	);
	plan.objectives.forEach((o, i) => (o.id = `card${i + 1}`));
	store.plan = plan;
	return store;
}
const errors = (plan: UiPlan) =>
	validatePlan(toPlanInput(plan)).flatMap((x) => (x.severity === 'error' ? [x.code] : []));
const roles = (store: PlanStore, j = 0) =>
	store.plan.objectives.map((_, i) => fourStarRole(store.plan, store.plan.fourStars[j], i));

describe('adding a 4★ target', () => {
	it('tracks a 4★, features it on the card and is a valid plan', () => {
		const store = storeOf('c|c');
		expect(store.addNewGoal(1, 'character')).toBe(0);
		const [f] = store.plan.fourStars;
		expect(f).toMatchObject({
			type: 'character',
			goal: { on: 'card2', current: -1, target: 0 }
		});
		// Its own banner alone features it, though by default a tracked 4★ is on a type's first card.
		expect(roles(store)).toEqual(['off-banner', 'featured']);
		expect(errors(store.plan)).toEqual([]);
		expect(toPlanInput(store.plan).fourStars![0].goal).toEqual({
			on: 'card2',
			current: -1,
			target: 0
		});
	});

	it('takes a tracked 4★, and a new weapon is limited', () => {
		const store = storeOf('c|w');
		store.plan.fourStars = [newFourStar()];
		store.addGoal(0, 0);
		expect(goalsOn(store.plan.fourStars, 'card1').map(({ j }) => j)).toEqual([0]);
		store.addNewGoal(1, 'weapon');
		expect(store.plan.fourStars[1]).toMatchObject({
			limited: true,
			goal: { on: 'card2', current: 0, target: 1 }
		});
		expect(errors(store.plan)).toEqual([]);
		// One target per 4★.
		store.addGoal(0, 1);
		expect(store.plan.fourStars[1].goal!.on).toBe('card2');
	});

	it('leaves the other roles of a 4★ as they read, with the target and after it', () => {
		const store = storeOf('c|c|r');
		store.plan.fourStars = [newFourStar()];
		expect(roles(store)).toEqual(['featured', 'off-banner', 'none']);
		store.addGoal(1, 0);
		expect(roles(store)).toEqual(['featured', 'featured', 'none']);

		const fresh = storeOf('c|c|r');
		fresh.addNewGoal(2, 'character');
		expect(roles(fresh)).toEqual(['off-banner', 'off-banner', 'in-list']);
		fresh.removeGoal(0);
		expect(roles(fresh)).toEqual(['off-banner', 'off-banner', 'in-list']);
	});

	it('sets the role where a card on a shared phase reads it', () => {
		const store = storeOf('cc|c');
		store.plan.fourStars = [{ ...newFourStar(), roles: { card1: 'off-banner' } }];
		store.addGoal(1, 0);
		expect(roles(store).slice(0, 2)).toEqual(['featured', 'featured']);
		expect(goalCardFor(store.plan, store.plan.fourStars[0], 0)).toBe(1);
		expect(goalCardFor(store.plan, store.plan.fourStars[0], 2)).toBe(-1);
		// It stays featured without the target.
		store.removeGoal(0);
		expect(roles(store).slice(0, 2)).toEqual(['featured', 'featured']);
	});

	it('is in a Chronicled Wish’s list, whatever its type or pool', () => {
		const store = storeOf('r');
		store.addNewGoal(0, 'character');
		store.addNewGoal(0, 'weapon');
		expect([roles(store, 0), roles(store, 1)]).toEqual([['in-list'], ['in-list']]);
		expect(errors(store.plan)).toEqual([]);
	});

	it('offers only 4★s the card can have, up to three characters or five weapons', () => {
		const store = storeOf('c|w|r');
		const type = (t: 'character' | 'weapon'): UiFourStar => ({ ...newFourStar(), type: t });
		store.plan.fourStars = [type('character'), type('weapon')];
		expect(goalCandidates(store.plan, 0)).toEqual([0]);
		expect(goalCandidates(store.plan, 1)).toEqual([1]);
		expect(goalCandidates(store.plan, 2)).toEqual([0, 1]);
		store.addNewGoal(0, 'character');
		expect(canAddGoal(store.plan, 0)).toBe(true);
		store.addNewGoal(0, 'character');
		expect(canAddGoal(store.plan, 0)).toBe(false);
		expect(store.addNewGoal(0, 'character')).toBe(-1);
		// The third featured one can still take a target; one off-banner can't.
		expect(goalCandidates(store.plan, 0)).toEqual([0]);
		store.plan.fourStars[0].roles.card1 = 'off-banner';
		expect(canAddGoal(store.plan, 0)).toBe(true);
	});
});

describe('a role a target needs', () => {
	it('follows the card through moves, joins and splits', () => {
		const store = storeOf('c|c|w');
		store.plan.fourStars = [newFourStar()];
		store.plan.fourStars[0].roles = { card1: 'off-banner' };
		store.addGoal(1, 0);
		expect(roles(store)).toEqual(['off-banner', 'featured', 'off-banner']);
		// Joined, the phase's cards feature the same 4★s.
		store.setPhaseJoined(1, true);
		expect(roles(store).slice(0, 2)).toEqual(['featured', 'featured']);
		// Split again, the first card has its own back.
		store.setPhaseJoined(1, false);
		expect(roles(store)).toEqual(['off-banner', 'featured', 'off-banner']);
		store.move(1, 0);
		expect(store.plan.objectives[0].id).toBe('card2');
		expect(roles(store)[0]).toBe('featured');
		expect(errors(store.plan)).toEqual([]);
	});
});

describe('a card that wants only its 4★', () => {
	it('needs a target, and wants its 5★ again without one', () => {
		const store = storeOf('c|w');
		store.setFiveStar(0, false);
		expect(store.plan.objectives[0].fiveStar).toBeUndefined();
		const drops: ((s: PlanStore) => void)[] = [
			(s) => s.removeGoal(0),
			(s) => s.removeFourStar(0),
			(s) => s.setFourStarType(0, 'weapon')
		];
		for (const drop of drops) {
			const s = storeOf('c|w');
			s.addNewGoal(0, 'character');
			s.setFiveStar(0, false);
			expect(toPlanInput(s.plan).objectives[0]).toMatchObject({ fiveStar: false });
			expect(errors(s.plan)).toEqual([]);
			drop(s);
			expect(s.plan.objectives[0]).not.toHaveProperty('fiveStar');
			expect(s.plan.fourStars.every((f) => !f.goal)).toBe(true);
		}
	});

	it('keeps the 5★ off while another target is left', () => {
		const store = storeOf('w');
		store.addNewGoal(0, 'weapon');
		store.addNewGoal(0, 'weapon');
		store.setFiveStar(0, false);
		store.removeGoal(0);
		expect(store.plan.objectives[0].fiveStar).toBe(false);
	});

	it('is named after its 4★s, and sends no 5★ pool it doesn’t read', () => {
		const store = storeOf('r');
		store.addNewGoal(0, 'character');
		store.plan.fourStars[0].name = 'Gaming';
		const o = store.plan.objectives[0];
		expect(objectiveTitle(o, 0, store.plan.fourStars)).toBe('Character 1');
		if (o.kind !== 'chronicled') throw new Error('kind');
		o.targets.push({ name: 'B', current: -1, target: 0 });
		o.pool.characters5 = null;
		expect(errors(store.plan)).not.toEqual([]);
		store.setFiveStar(0, false);
		expect(objectiveTitle(o, 0, store.plan.fourStars)).toBe('Gaming');
		expect(errors(store.plan)).toEqual([]);
	});

	it('has no weapon to put on the banner’s other card', () => {
		const store = storeOf('w|w');
		for (const o of store.plan.objectives) if (o.kind === 'weapon') o.primary.name = 'Same';
		expect([...sameBannerHints(store.plan)]).toEqual([1]);
		store.addNewGoal(0, 'weapon');
		store.setFiveStar(0, false);
		expect([...sameBannerHints(store.plan)]).toEqual([]);
	});
});

describe('removing a card', () => {
	it('clears its targets and keeps the 4★s tracked', () => {
		const store = storeOf('c|c');
		store.addNewGoal(1, 'character');
		store.remove(1);
		expect(store.plan.fourStars).toHaveLength(1);
		expect(store.plan.fourStars[0]).not.toHaveProperty('goal');
		expect(errors(store.plan)).toEqual([]);
	});

	it('leaves its targets’ roles on the other cards as they read', () => {
		const store = storeOf('c|c');
		for (let i = 0; i < 3; i++) {
			store.plan.fourStars.push({
				...newFourStar(store.plan.fourStars.map((f) => f.id)),
				roles: { card1: 'featured' }
			});
		}
		store.addNewGoal(1, 'character');
		expect(roles(store, 3)).toEqual(['off-banner', 'featured']);
		expect(errors(store.plan)).toEqual([]);
		store.remove(1);
		expect(roles(store, 3)).toEqual(['off-banner']);
		expect(errors(store.plan)).toEqual([]);
	});

	it('leaves them so whichever card goes, and whatever was set', () => {
		for (const layout of [
			'w|w',
			'c|c',
			'c|c|c',
			'cc|c',
			'c|cc|w',
			'ccc',
			'cwc|c',
			'w|c|w|c',
			'r|r|c|w'
		])
			for (const type of ['character', 'weapon'] as const)
				for (const limited of [false, true])
					for (const set of [undefined, 'featured', 'off-banner', 'none', 'in-list'] as const) {
						const cards = storeOf(layout).plan.objectives;
						cards.forEach((card, at) => {
							if (card.kind !== 'chronicled' && card.kind !== type) return;
							for (let other = 0; other < cards.length; other++) {
								const store = storeOf(layout);
								store.plan.fourStars = [
									{ ...newFourStar(), type, limited, roles: set ? { [cards[other].id]: set } : {} }
								];
								store.addGoal(at, 0);
								const before = roles(store).filter((_, i) => i !== at);
								store.remove(at);
								const what = `${layout} ${type} ${limited} ${set} on ${other}, target on ${at}`;
								expect(roles(store), what).toEqual(before);
							}
						});
					}
	});
});

describe('the card a target belongs on', () => {
	it('is the last of its phase on the same wish', () => {
		const store = storeOf('cwc|c');
		store.addNewGoal(0, 'character');
		expect(laterGoalCard(store.plan, 0)).toBe(2);
		expect(store.moveGoalsLater(0)).toBe('card3');
		expect(store.plan.fourStars[0].goal!.on).toBe('card3');
		expect(store.plan.objectives).toHaveLength(4);
		expect(laterGoalCard(store.plan, 2)).toBe(-1);
		expect(errors(store.plan)).toEqual([]);
	});

	it('takes the targets of a card that wants only them, which goes', () => {
		const store = storeOf('c|cc');
		store.addNewGoal(1, 'character');
		store.setFiveStar(1, false);
		expect(store.moveGoalsLater(1)).toBe('card3');
		expect(store.plan.objectives.map((o) => o.id)).toEqual(['card1', 'card3']);
		expect(store.plan.fourStars[0].goal!.on).toBe('card3');
		expect(roles(store)[1]).toBe('featured');
		expect(errors(store.plan)).toEqual([]);
	});

	it('is another weapon card of the phase with room, and a Chronicled one listing the 4★', () => {
		const store = storeOf('ww');
		store.addNewGoal(0, 'weapon');
		expect(laterGoalCard(store.plan, 0)).toBe(1);
		store.plan.fourStars.push(
			...Array.from({ length: 5 }, (): UiFourStar => ({
				...newFourStar(),
				type: 'weapon',
				roles: { card2: 'featured' }
			}))
		);
		expect(laterGoalCard(store.plan, 0)).toBe(-1);

		const wishes = storeOf('rr');
		wishes.addNewGoal(0, 'character');
		expect(laterGoalCard(wishes.plan, 0)).toBe(-1);
		wishes.plan.fourStars[0].roles.card2 = 'in-list';
		expect(laterGoalCard(wishes.plan, 0)).toBe(1);
	});
});

describe('milestone chips with targets', () => {
	const chips = (store: PlanStore, i = 0) => {
		const o = store.plan.objectives[i];
		return milestoneChips(o, goalsOn(store.plan.fourStars, o.id)).map(
			(c) => `${c.group ?? (c.fourStar ? c.fourStar.copy : '-')}:${c.label}`
		);
	};
	it('list the 5★ copies, each target’s and the card done', () => {
		const store = storeOf('w');
		store.addNewGoal(0, 'weapon');
		store.plan.fourStars[0].name = 'Dragon’s Bane';
		store.plan.fourStars[0].goal!.target = 2;
		expect(chips(store)).toEqual(['-:R1', '1:Dragon’s Bane R1', '2:Dragon’s Bane R2', 'all:Both']);
		store.setFiveStar(0, false);
		expect(chips(store)).toEqual(['1:Dragon’s Bane R1', '2:Dragon’s Bane R2']);
		store.addNewGoal(0, 'weapon');
		expect(chips(store).at(-1)).toBe('all:Both');
		store.setFiveStar(0, true);
		expect(chips(store).at(-1)).toBe('all:All');
		// None done while a target’s levels are wrong.
		store.plan.fourStars[1].goal!.target = 1e9;
		expect(chips(store)).toEqual(['-:R1', '1:Dragon’s Bane R1', '2:Dragon’s Bane R2']);
	});
});

describe('saved plans and share links', () => {
	const planned = () => {
		const store = storeOf('c|w|r');
		store.addNewGoal(0, 'character');
		store.plan.fourStars[0].goal = { on: 'card1', current: 2, target: 6 };
		store.addNewGoal(1, 'weapon');
		store.setFiveStar(1, false);
		store.addNewGoal(2, 'weapon');
		return JSON.parse(JSON.stringify(store.plan)) as UiPlan;
	};

	it('round-trip targets and a card’s 5★ switched off', () => {
		const p = planned();
		expect(sanitizePlan(p)).toEqual(p);
		const got = decodeShare(encodeShare(p), defaultPlan())!;
		expect(got.objectives).toEqual(p.objectives);
		expect(got.fourStars).toEqual(p.fourStars);
		expect(samePlan(got, p)).toBe(true);
	});

	it('say nothing of targets without any', () => {
		const p = defaultPlan();
		p.fourStars = [newFourStar()];
		const text = Buffer.from(encodeShare(p), 'base64url').toString();
		expect(text).not.toMatch(/goal|fiveStar/);
		const old = sanitizePlan(JSON.parse(text));
		expect(old.fourStars[0]).not.toHaveProperty('goal');
		expect(old.objectives[0]).not.toHaveProperty('fiveStar');
	});

	it('drop a target no card can have, and the 5★ comes back on', () => {
		const bad = (goal: unknown) => {
			const p = planned();
			(p.fourStars[1] as { goal: unknown }).goal = goal;
			return sanitizePlan(p);
		};
		for (const goal of [
			null,
			'card2',
			{ on: 'gone', current: 0, target: 1 },
			{ on: 'constructor', current: 0, target: 1 },
			// A weapon is never featured on a Character Event Wish.
			{ on: 'card1', current: 0, target: 1 }
		]) {
			const p = bad(goal);
			expect(p.fourStars[1]).not.toHaveProperty('goal');
			expect(p.objectives[1]).not.toHaveProperty('fiveStar');
			expect(errors(p)).toEqual([]);
		}
		// Levels out of range stay, for the engine to report.
		const p = bad({ on: 'card2', current: 'x', target: 9 });
		expect(p.fourStars[1].goal).toEqual({ on: 'card2', current: 0, target: 9 });
		expect(errors(p)).toEqual(['refine-range']);
	});

	it('follow a card whose id is replaced', () => {
		const p = planned();
		p.objectives[0].id = 'not an id';
		p.fourStars[0].goal!.on = 'not an id';
		const got = sanitizePlan(p);
		expect(got.fourStars[0].goal!.on).toBe(got.objectives[0].id);
	});

	it('report targets together with Starglitter mode', () => {
		const p = planned();
		p.budget.starglitter.on = true;
		expect(new Set(errors(sanitizePlan(p)))).toEqual(new Set(['goal-starglitter']));
	});
});
