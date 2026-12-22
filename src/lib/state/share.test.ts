import { describe, expect, it } from 'vitest';
import { decodeShare, encodeShare, samePlan, shareFromHash, shareUrl } from './share';
import {
	defaultPlan,
	newBudgetPart,
	newCharacter,
	newChronicled,
	newFourStar,
	newWeapon,
	toPlanInput,
	type UiPlan
} from './schema';

function plan(): UiPlan {
	const p = defaultPlan();
	p.objectives.push({
		...newWeapon(),
		primary: { name: 'Splendor of Tranquil Waters ✨', current: 0, target: 1 },
		secondary: { name: 'Uraku Misugiri', current: 0, target: 1 },
		banner: { fatePoints: 1, charted: 'primary' }
	});
	p.objectives.push({
		...newChronicled(),
		path: 'weapon',
		targets: [
			{ name: 'Absolution', current: 0, target: 2 },
			{ name: 'Lumidouce Elegy', current: 1, target: 3 }
		],
		banner: { fatePoints: 1, toward: 1 },
		pool: { characters5: 6, weapons5: 5, characters4: 13, weapons4: 22 }
	});
	p.start.character = { ...p.start.character, pity: 33, guaranteed: true, counter: 2 };
	p.start.chronicled.pity = 12;
	return p;
}

describe('share links (PLAN.md §4.4)', () => {
	it('round-trip the plan, keeping the reader’s local preferences', () => {
		const p = plan();
		p.settings.precision = 'full';
		p.history = { results: ['lost'], sinceV5: false, lostBeforeV5: null };
		const mine = defaultPlan();
		mine.settings.precision = 0;
		mine.settings.allStarts = true;
		mine.history = { results: ['featured'], sinceV5: true, lostBeforeV5: true };
		const got = decodeShare(encodeShare(p), mine)!;
		expect(samePlan(got, p)).toBe(true);
		expect(got.objectives).toEqual(p.objectives);
		expect(got.start).toEqual(p.start);
		expect(got.settings.precision).toBe(0);
		expect(got.settings.allStarts).toBe(true);
		expect(got.history).toEqual({ results: ['featured'], sinceV5: true, lostBeforeV5: true });
	});

	it('carry every budget card, switched off or not, with the reader’s other mode by card', () => {
		const p = plan();
		const now = p.budget.parts[0];
		now.label = 'Now';
		now.mode = 'currency';
		now.currency.amounts = { fates: 12, primogems: 3000, crystals: null, starglitter: 23 };
		now.currency.include.crystals = false;
		const next = newBudgetPart([now.id], 75);
		next.label = 'Next version';
		next.on = false;
		p.budget.parts.push(next);
		const reader = defaultPlan();
		reader.budget.parts[0].pulls = 40;
		reader.budget.parts[0].label = 'Mine';
		reader.budget.parts.push(newBudgetPart([], 9));
		reader.budget.parts[1].currency.amounts.fates = 7;
		const got = decodeShare(encodeShare(p), reader)!;
		expect(samePlan(got, p)).toBe(true);
		const strip = ({ id, ...rest }: (typeof p.budget.parts)[number]) => (void id, rest);
		expect(got.budget.parts.map(strip)).toEqual([
			{ ...strip(now), pulls: 40 },
			{ ...strip(next), currency: reader.budget.parts[1].currency }
		]);
		// A lone card's label is hidden, so it stays out.
		p.budget.parts.pop();
		expect(decodeShare(encodeShare(p), defaultPlan())!.budget.parts[0].label).toBe('');
	});

	it('carry a counter from the latest 5★s, but not the helper’s own list', () => {
		const p = plan();
		p.start.character.counter = { recent: ['featured', 'lost', 'featured'] };
		p.start.character.guaranteed = false;
		p.history = { results: ['featured', 'lost', 'featured'], sinceV5: false, lostBeforeV5: null };
		const got = decodeShare(encodeShare(p), defaultPlan())!;
		expect(got.start.character.counter).toEqual({ recent: ['featured', 'lost', 'featured'] });
		expect(got.history).toEqual(defaultPlan().history);
		p.start.character.counter = { recent: ['featured'], sinceV5: true, lostBeforeV5: true };
		expect(decodeShare(encodeShare(p), defaultPlan())!.start.character.counter).toEqual({
			recent: ['featured'],
			sinceV5: true,
			lostBeforeV5: true
		});
	});

	it('include the Starglitter setting only when it is on', () => {
		const p = plan();
		const json = (q: UiPlan) => atob(encodeShare(q).replace(/-/g, '+').replace(/_/g, '/'));
		p.budget.starglitter.maxedShare = 0.8;
		expect(json(p)).not.toContain('starglitter');
		expect(decodeShare(encodeShare(p), defaultPlan())!.budget.starglitter.on).toBe(false);
		p.budget.starglitter.on = true;
		const got = decodeShare(encodeShare(p), defaultPlan())!;
		expect(got.budget.starglitter).toEqual({ on: true, maxedShare: 0.8 });
		expect(samePlan(got, p)).toBe(true);
	});

	it('migrates a version 1 share link that joined characters across a weapon', () => {
		const old = {
			v: 1,
			objectives: [
				{ kind: 'character', id: 'a' },
				{ kind: 'weapon', id: 'w' },
				{ kind: 'character', id: 'b', samePhase: true }
			],
			budget: { starglitter: { on: true, maxedShare: 0 } }
		};
		const got = decodeShare(btoa(JSON.stringify(old)), defaultPlan())!;
		expect(got.objectives.map((o) => o.phaseJoined)).toEqual([false, true, true]);
		expect(toPlanInput(got).objectives[2]).toHaveProperty('samePhase', true);
		expect(decodeShare(encodeShare(got), defaultPlan())!.objectives).toEqual(got.objectives);
	});

	it('mark a card joined to the phase above only when it is, so older links read the same', () => {
		const p = plan();
		const json = (q: UiPlan) => atob(encodeShare(q).replace(/-/g, '+').replace(/_/g, '/'));
		const c = newCharacter(p.objectives.map((o) => o.id));
		p.objectives.push(c);
		expect(json(p)).not.toContain('phaseJoined');
		expect(samePlan(decodeShare(encodeShare(p), defaultPlan())!, p)).toBe(true);
		c.phaseJoined = true;
		p.objectives[1].phaseJoined = true;
		const got = decodeShare(encodeShare(p), defaultPlan())!;
		expect(got.objectives.map((o) => o.phaseJoined)).toEqual([false, true, false, true]);
		expect(got.objectives).toEqual(p.objectives);
		expect(samePlan(got, p)).toBe(true);
	});

	it('include the Event pools only when set and read', () => {
		const p = plan();
		const json = (q: UiPlan) => atob(encodeShare(q).replace(/-/g, '+').replace(/_/g, '/'));
		p.pools = { standard5: 9, characters4: null, weapons4: 20 };
		expect(json(p)).not.toContain('pools');
		p.budget.starglitter.on = true;
		expect(json(p)).toContain('"starglitter":{"on":true,"maxedShare":0.5}');
		expect(json(p)).toContain('"pools":{"standard5":9,"characters4":null,"weapons4":20}');
		let got = decodeShare(encodeShare(p), defaultPlan())!;
		expect(got.pools).toEqual(p.pools);
		expect(samePlan(got, p)).toBe(true);
		p.budget.starglitter.on = false;
		p.fourStars = [{ ...newFourStar(), id: 'x', name: 'Bennett' }];
		got = decodeShare(encodeShare(p), defaultPlan())!;
		expect(got.pools).toEqual(p.pools);
		p.pools = null;
		expect(json(p)).not.toContain('pools');
	});

	it("keep the reader's Starglitter slider and pools when the link has the mode off", () => {
		const reader = defaultPlan();
		reader.budget.starglitter = { on: true, maxedShare: 0.3 };
		reader.pools = { standard5: 9, characters4: 55, weapons4: 18 };
		const got = decodeShare(encodeShare(plan()), reader)!;
		expect(got.budget.starglitter).toEqual({ ...reader.budget.starglitter, on: false });
		expect(got.pools).toEqual(reader.pools);
		// Nothing of the reader's is lost, so a saved plan that differs only there needs no backup.
		const link = plan();
		const saved = structuredClone(link);
		saved.budget.starglitter = { ...reader.budget.starglitter, on: false };
		saved.pools = reader.pools;
		expect(samePlan(saved, decodeShare(encodeShare(link), saved)!)).toBe(true);
	});

	it('shares 4★ starts and active phase levels for Starglitter without a tracked item', () => {
		const p = plan();
		const first = newCharacter();
		first.featured4 = [-1, 2, 6];
		const linked = newCharacter([first.id]);
		linked.phaseJoined = true;
		linked.featured4 = [1, 1, 1];
		p.objectives.splice(0, 1, first, linked);
		p.start.weapon.fourStar = { known: true, pity: 8, guaranteed: true };
		p.start.chronicled.fourStar = { known: true, pity: 7 };
		const reader = defaultPlan();
		reader.start.character.fourStar = { known: true, pity: 9, guaranteed: true };
		expect(decodeShare(encodeShare(p), reader)!.objectives[0]).not.toHaveProperty('featured4');
		p.budget.starglitter.on = true;
		const got = decodeShare(encodeShare(p), reader)!;
		expect(got.start).toEqual(p.start);
		expect(got.objectives[0]).toHaveProperty('featured4', first.featured4);
		expect(got.objectives[1]).not.toHaveProperty('featured4');
		expect(samePlan(got, p)).toBe(true);
	});

	it('keeps inactive featured levels locally by card id, including when reopening the same link', () => {
		const mine = defaultPlan();
		const a = newCharacter();
		a.featured4 = [1, 3, 6];
		const b = newCharacter([a.id]);
		b.phaseJoined = true;
		b.featured4 = [-1, 2, 4];
		mine.objectives = [a, b];
		const own = encodeShare(mine);
		const reopened = decodeShare(own, mine)!;
		expect(samePlan(reopened, mine)).toBe(true);
		expect(reopened.objectives).toEqual(mine.objectives);
		expect(decodeShare(own, defaultPlan())!.objectives[0]).not.toHaveProperty('featured4');

		const link = structuredClone(mine);
		link.budget.starglitter.on = true;
		link.objectives[0] = { ...newCharacter(), id: a.id };
		link.objectives.unshift(newWeapon([a.id, b.id]));
		const got = decodeShare(encodeShare(link), mine)!;
		// The active card uses the sender's slider. Only the linked card keeps its local override.
		expect(got.objectives[1]).not.toHaveProperty('featured4');
		expect(got.objectives[2]).toHaveProperty('featured4', b.featured4);
		expect(toPlanInput(got).objectives[2]).not.toHaveProperty('featured4');
		got.objectives[2].phaseJoined = false;
		expect(toPlanInput(got).objectives[2]).toHaveProperty('featured4', b.featured4);
	});

	it('retains a saved but switched-off 4★ start without enabling it', () => {
		const mine = defaultPlan();
		mine.budget.starglitter.on = true;
		mine.start.character.fourStar = { known: false, pity: 9, guaranteed: true };
		const reopened = decodeShare(encodeShare(mine), mine)!;
		expect(reopened.start).toEqual(mine.start);
		expect(toPlanInput(reopened).start.character).not.toHaveProperty('fourStar');
	});

	it('keeps 4★ pity unknown on older Starglitter links regardless of the reader’s account', () => {
		const p = defaultPlan();
		p.budget.starglitter.on = true;
		const old = { ...p, start: { character: { pity: 0, guaranteed: false, counter: 1 } } };
		const reader = defaultPlan();
		reader.start.character.fourStar = { known: true, pity: 9, guaranteed: true };
		const got = decodeShare(btoa(JSON.stringify(old)), reader)!;
		expect(got.start.character.fourStar.known).toBe(false);
	});

	it('carry tracked 4★s with their 4★ starts, and keep the reader’s starts without them', () => {
		const p = plan();
		p.start.weapon.fourStar = { known: true, pity: 5, guaranteed: true };
		const reader = defaultPlan();
		reader.start.character.fourStar = { known: true, pity: 2, guaranteed: false };
		let got = decodeShare(encodeShare(p), reader)!;
		expect(got.fourStars).toEqual([]);
		expect(got.start.weapon.fourStar).toEqual(reader.start.weapon.fourStar);
		expect(got.start.character.fourStar).toEqual(reader.start.character.fourStar);
		p.fourStars = [
			{
				id: 'x',
				name: 'The Alley Flash',
				type: 'weapon',
				roles: { [p.objectives[1].id]: 'none' },
				limited: true,
				copies: 5
			}
		];
		got = decodeShare(encodeShare(p), reader)!;
		expect(got.fourStars).toEqual(p.fourStars);
		expect(got.start).toEqual(p.start);
		expect(samePlan(got, p)).toBe(true);
		// A weapon's copies only past R5, so other links stay as they were.
		const json = () => atob(encodeShare(p).replace(/-/g, '+').replace(/_/g, '/'));
		expect(json()).not.toContain('copies');
		p.fourStars[0].copies = 15;
		expect(json()).toContain('"copies":15');
		expect(decodeShare(encodeShare(p), reader)!.fourStars).toEqual(p.fourStars);
		expect(samePlan(got, p)).toBe(false);
		// Whether it is limited, even with no role that shows it. A character has no such setting.
		for (const limited of [true, false]) {
			p.fourStars = [{ ...newFourStar(), id: 'x', type: 'weapon', limited }];
			got = decodeShare(encodeShare(p), reader)!;
			expect(got.fourStars).toEqual(p.fourStars);
		}
		expect(json()).toContain('"limited":false');
		p.fourStars = [{ ...newFourStar(), id: 'x' }];
		expect(json()).not.toContain('limited');
	});

	it('leave out the starting state of banners without an objective, and keep the reader’s', () => {
		const p = plan();
		p.objectives = p.objectives.filter((o) => o.kind === 'weapon');
		p.start.weapon.pity = 41;
		p.start.character.counter = { recent: ['featured', 'lost', 'featured'] };
		const json = atob(encodeShare(p).replace(/-/g, '+').replace(/_/g, '/'));
		expect(Object.keys(JSON.parse(json).start)).toEqual(['weapon']);
		const reader = defaultPlan();
		reader.start.character = { ...reader.start.character, pity: 70, guaranteed: true, counter: 3 };
		reader.start.weapon.pity = 5;
		reader.start.chronicled.pity = 8;
		const got = decodeShare(encodeShare(p), reader)!;
		expect(got.start.weapon.pity).toBe(41);
		expect(got.start.character).toEqual(reader.start.character);
		expect(got.start.chronicled).toEqual(reader.start.chronicled);
		expect(samePlan(got, p)).toBe(true);
		// Tracking a 4★ brings no other banner in.
		p.fourStars = [{ ...newFourStar(), id: 'x', name: 'Favonius Sword', type: 'weapon' }];
		expect(decodeShare(encodeShare(p), reader)!.start.character).toEqual(reader.start.character);
	});

	it('include the counter-2 setting only when non-default', () => {
		const p = plan();
		const json = (q: UiPlan) => atob(encodeShare(q).replace(/-/g, '+').replace(/_/g, '/'));
		expect(json(p)).not.toContain('counter2Win');
		p.settings.counter2Win = 0.75;
		expect(json(p)).toContain('"counter2Win":0.75');
		expect(decodeShare(encodeShare(p), defaultPlan())!.settings.counter2Win).toBe(0.75);
		// A reader with a custom setting still gets the default from a default link.
		const reader = defaultPlan();
		reader.settings.counter2Win = 0.9;
		expect(decodeShare(encodeShare(plan()), reader)!.settings.counter2Win).toBeNull();
	});

	it('use URL-safe characters and survive the hash', () => {
		const url = shareUrl('https://example.test/app/#old', plan());
		expect(url).toMatch(/^https:\/\/example\.test\/app\/#p=[\w-]+$/);
		const payload = shareFromHash(new URL(url).hash)!;
		expect(decodeShare(payload, defaultPlan())).not.toBeNull();
	});

	it('reject payloads that are not plans', () => {
		expect(decodeShare('not base64!', defaultPlan())).toBeNull();
		expect(decodeShare(btoa('{"a":1}'), defaultPlan())).toBeNull();
		expect(decodeShare(btoa('\xff\xfe'), defaultPlan())).toBeNull();
		expect(shareFromHash('#x=1')).toBeNull();
		expect(shareFromHash('#p=')).toBeNull();
		// Malformed payloads still come back, so the app can report them, and never decode.
		expect(shareFromHash('#p=<script>')).toBe('<script>');
		expect(decodeShare('<script>', defaultPlan())).toBeNull();
		const cut = shareUrl('https://example.test/', plan()).slice(0, -7);
		expect(decodeShare(shareFromHash(new URL(cut).hash)!, defaultPlan())).toBeNull();
	});
});
