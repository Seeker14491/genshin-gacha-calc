import { describe, expect, it } from 'vitest';
import { shift } from '../dist/cost';
import { exceeds } from '../dist/given';
import { DistAccumulator, type Dist } from '../dist/pmf';
import { probAt, type Curve } from '../dist/prob';
import { formatProb } from '../format';
import type { Counter } from '../model/character';
import { EVENT_POOL } from '../model/params';
import { initialOffsets, PlanCache, type Offsets } from './compose';
import { computePlan, runPlan } from './compute';
import { composeSgObjective, initialSgContext } from './cost';
import type {
	CharacterObjective,
	ChronicledPath,
	FeaturedFourStars,
	Objective,
	PlanInput,
	PlanResult
} from './types';

/** Narrow no-break space, as `format.ts` uses. */
const T = '\u202f';

const char = (current: number, target: number, id = 'c'): CharacterObjective => ({
	kind: 'character',
	id,
	name: id,
	current: current as never,
	target
});
const weapon = (a: number, id = 'w'): Objective => ({
	kind: 'weapon',
	id,
	primary: { name: id, current: 0, target: a }
});
const plan = (
	objectives: Objective[],
	maxedShare: number,
	o: {
		pity?: number;
		guaranteed?: boolean;
		leftover?: number;
		pool?: { standard5?: number; characters4?: number; weapons4?: number };
	} = {}
): PlanInput => ({
	start: {
		character: { pity: o.pity ?? 0, guaranteed: o.guaranteed ?? false, counter: 1 },
		weapon: { pity: 0, guaranteed: false }
	},
	objectives,
	starglitter: { maxedShare, leftover: o.leftover },
	...(o.pool && { pools: o.pool })
});

describe('Starglitter mode (PLAN.md §2.6)', () => {
	it('funds pulls only with Starglitter that has arrived: the pinned example is 6.6%', () => {
		// Pity 73, guaranteed, C0 → C1, t = 0, 1 fate: the copy's 10 arrive after the pull.
		const res = computePlan(plan([char(0, 1)], 0, { pity: 73, guaranteed: true }));
		expect(res.unit).toBe('fates');
		const m = res.milestones[0];
		expect(probAt(m, 0).exact).toBe('zero');
		expect(probAt(m, 1).p).toBeCloseTo(0.066, 12);
	});

	it('uses entered 4★ pity, guarantee and actual levels even with cached results', () => {
		const cache = new PlanCache();
		const c = char(-1, 0);
		const input = plan([c], 1, { pity: 73, guaranteed: true });
		const chance = () => probAt(computePlan(input, cache).milestones[0], 1).p;
		const unknown = chance();
		input.start.character.fourStar = { pity: 0, guaranteed: true };
		expect(chance()).toBeLessThan(unknown);
		input.start.character.fourStar = { pity: 9, guaranteed: false };
		const due = chance();
		expect(due).toBeGreaterThan(unknown);
		input.start.character.fourStar.guaranteed = true;
		const guaranteed = chance();
		// The first pull either wins or refunds enough for at least one more pull.
		expect(guaranteed).toBeGreaterThanOrEqual(0.066 + (1 - 0.066) * 0.126);
		expect(guaranteed).toBeGreaterThan(due);
		c.featured4 = [-1, -1, -1];
		expect(chance()).toBeCloseTo(0.066, 14);
		c.featured4 = [-1, 2, 6];
		expect(chance()).toBeCloseTo(0.1058641253, 9);
		c.featured4 = [6, 6, 6];
		expect(chance()).toBeCloseTo(guaranteed, 14);
		delete input.start.character.fourStar;
		expect(chance()).toBeCloseTo(unknown, 14);
	});

	it('validates all three starting levels only when the card sets the phase', () => {
		for (const levels of [
			[0, 1],
			[0, 1, 2, 3],
			[0, -2, 0],
			[0, 7, 0],
			[0, 0.5, 0]
		]) {
			const bad = { ...char(-1, 0), featured4: levels as FeaturedFourStars };
			const input = plan([bad], 0);
			expect(computePlan(input).issues.map((i) => i.code)).toContain('featured-four-stars');
			expect(computePlan({ ...input, starglitter: undefined }).ok).toBe(true);
			expect(computePlan(plan([char(-1, 0, 'a'), { ...bad, samePhase: true }], 0)).ok).toBe(true);
		}
	});

	it('uses known pity and remaining low-refund copies for the guaranteed budget', () => {
		const c = char(-1, 0);
		const input = plan([c], 1, { guaranteed: true });
		const limit = () => computePlan(input).milestones[0].guaranteedFrom;
		expect(limit()).toBe(85);
		input.start.character.fourStar = { pity: 9, guaranteed: true };
		// At least nine drops, five featured. All C6 pays 25 + 8, C5 pays 16 + 8.
		expect(limit()).toBe(84);
		c.featured4 = [5, 5, 5];
		expect(limit()).toBe(86);
		c.featured4 = [-1, -1, -1];
		expect(limit()).toBe(89);
	});

	it('allows a weapon to give an unowned 4★ before the phase’s first character card', () => {
		const c = char(-1, 0);
		const w: Objective = {
			kind: 'weapon',
			id: 'w',
			primary: { name: 'w', current: 0, target: 1 },
			banner: { fatePoints: 1, charted: 'primary' }
		};
		const input = plan([w, c], 1, { leftover: 3 });
		input.start.weapon = { pity: 75, guaranteed: false, fourStar: { pity: 8, guaranteed: false } };
		const cache = new PlanCache();
		const r1 = () => computePlan(input, cache).milestones[0];
		// R1 takes at most two pulls. The first, if a 4★, must pay 2 to fund the second.
		expect(r1().guaranteedFrom).toBe(1);
		c.featured4 = [0, 2, 6];
		expect(r1().guaranteedFrom).toBe(1);
		c.featured4 = [-1, -1, -1];
		const unowned = r1();
		expect(unowned.guaranteedFrom).toBe(2);
		expect(probAt(unowned, 1).exact).toBeNull();
		expect(probAt(unowned, 2).exact).toBe('one');

		// On the same phase, the odds can price that first copy too. Changing
		// the trio changes the cached weapon result even though its card comes first.
		c.trioFromWeapon = w.id;
		const offCharacter = (1 - 0.987) * 0.25 * (18.4 / 20.1);
		expect(probAt(r1(), 1).q).toBeCloseTo((offCharacter * 3) / 49, 12);
		c.featured4 = [6, 0, -1];
		expect(probAt(r1(), 1).q).toBeCloseTo(offCharacter / 49, 12);
		input.start.weapon.fourStar!.guaranteed = true;
		expect(r1().guaranteedFrom).toBe(1);
	});

	it('allows an unowned rerun to drop before its phase, even with another trio in between', () => {
		const first = char(-1, 0, 'first');
		first.featured4 = [6, 6, 6];
		const later = char(-1, 0, 'later');
		later.featured4 = [-1, 6, 6];
		const w: Objective = {
			kind: 'weapon',
			id: 'w',
			primary: { name: 'w', current: 0, target: 1 },
			banner: { fatePoints: 1, charted: 'primary' }
		};
		const input = plan([w, first, later], 1, { pity: 88, guaranteed: true, leftover: 3 });
		input.start.weapon = { pity: 75, guaranteed: false, fourStar: { pity: 8, guaranteed: false } };
		input.start.character.fourStar = { pity: 9, guaranteed: false };
		const cache = new PlanCache();
		const limit = () => computePlan(input, cache).milestones[0].guaranteedFrom;
		// On either Event Wish the next pull can give the rerun for zero Starglitter.
		expect(limit()).toBe(2);
		input.objectives = [first, later];
		expect(limit()).toBe(2);
		// A guaranteed featured drop can only be from the first, fully maxed trio.
		input.start.character.fourStar.guaranteed = true;
		expect(limit()).toBe(1);
		input.start.character.fourStar.guaranteed = false;
		later.samePhase = true;
		expect(limit()).toBe(1);
		later.samePhase = false;
		later.featured4 = [0, 6, 6];
		expect(limit()).toBe(1);
	});

	it('allows a Chronicled list to include an unowned character from another phase', () => {
		const r: Objective = {
			kind: 'chronicled',
			id: 'r',
			path: 'character',
			targets: [{ name: 'r', current: -1, target: 0 }],
			banner: { fatePoints: 1 }
		};
		const c = char(-1, 0);
		const input = plan([r, c], 1, { leftover: 3 });
		input.start.chronicled = { pity: 88, fourStar: { pity: 9 } };
		expect(computePlan(input).milestones[0].guaranteedFrom).toBe(1);
		c.featured4 = [-1, 6, 6];
		expect(computePlan(input).milestones[0].guaranteedFrom).toBe(2);
	});

	it('reports a bad refinement without blaming the linked character’s phase', () => {
		const c = char(-1, 0);
		c.trioFromWeapon = 'w';
		const input = plan([weapon(0), c], 1);
		const codes = () => computePlan(input).issues.map((i) => i.code);
		expect(codes()).toEqual(['refine-range']);
		c.trioFromWeapon = 'missing';
		expect(codes()).toEqual(['refine-range', 'trio-from-weapon']);
	});

	it('keeps a weapon’s trio within its own phase', () => {
		const c = char(-1, 0);
		c.trioFromWeapon = 'w';
		c.featured4 = [-1, 2, 6];
		const earlier = char(-1, 0, 'a');
		earlier.featured4 = [6, 6, 6];
		const input = plan([earlier, weapon(1), c], 1, { pity: 89, guaranteed: true });
		const { plan: p, result } = runPlan(input);
		expect(p!.objectives[1]).toMatchObject({ trioGroup: 1, featured4: c.featured4 });
		// The earlier C0 costs exactly one fate and has no 4★ pulls. It cannot
		// change the second phase's weapon refunds or its starting levels.
		const alone = computePlan(plan([weapon(1), c], 1));
		expect(gap(result.milestones[1].pmf, shift(alone.milestones[0].pmf, 1))).toBeLessThan(1e-12);
		input.objectives = [weapon(1), earlier, c];
		expect(computePlan(input).issues.map((i) => i.code)).toContain('trio-from-weapon');
	});

	it('carries off-banner copies from the opening weapon to the character on its phase', () => {
		const c = char(-1, 0);
		const input = plan([weapon(1), c], 0);
		const cache = new PlanCache();
		const [r1, c0] = computePlan(input, cache).milestones;
		c.trioFromWeapon = 'w';
		const [sameR1, sameC0] = computePlan(input, cache).milestones;
		// Both trios begin unowned. Only the later card benefits from the link.
		expect(sameR1.pmf).toEqual(r1.pmf);
		expect(probAt(sameC0, 190).p).toBeGreaterThan(probAt(c0, 190).p);
	});

	it('counts leftover Starglitter toward the next fate', () => {
		const res = computePlan(plan([char(0, 1)], 0, { pity: 73, guaranteed: true, leftover: 5 }));
		expect(res.milestones[0].possibleFrom).toBe(0);
		expect(probAt(res.milestones[0], 0).p).toBeCloseTo(0.066, 12);
	});

	it('gives complete distributions in fates with a resolution floor', () => {
		const res = computePlan(plan([char(-1, 2), weapon(1)], 0.5));
		for (const m of res.milestones) {
			const mass = m.pmf.p.reduce((a, b) => a + b, 0);
			expect(Math.abs(mass - 1)).toBeLessThan(1e-9);
			expect(m.floor).toBe(1e-12);
			expect(m.pmf.start).toBeGreaterThanOrEqual(m.possibleFrom);
			expect(m.pmf.start + m.pmf.p.length - 1).toBeLessThanOrEqual(m.guaranteedFrom);
		}
	});

	it('needs fewer fates than pulls, more so with more of the account at C6', () => {
		const pulls = computePlan({ ...plan([char(-1, 0)], 0), starglitter: undefined });
		const median = (m: { cdf: Float64Array }) => m.cdf.findIndex((x) => x >= 0.5);
		const m0 = median(computePlan(plan([char(-1, 0)], 0)).milestones[0]);
		const m1 = median(computePlan(plan([char(-1, 0)], 1)).milestones[0]);
		expect(pulls.unit).toBe('pulls');
		expect(m0).toBeLessThan(median(pulls.milestones[0]));
		expect(m1).toBeLessThan(m0);
	});

	it('exact support: impossible and guaranteed in fates', () => {
		// Worst case, t = 1: 180 pulls, at least 17 4★s (8 featured at 5, 9 weapons at 2), the
		// loss refunds 25: 900 − 58 − 25 = 817 → 164 fates.
		const c0 = computePlan(plan([char(-1, 0)], 1)).milestones[0];
		expect([c0.possibleFrom, c0.guaranteedFrom]).toEqual([1, 164]);
		// C1: at t = 1 a loss pays 25 and funds the next two pulls; at t = 0 it pays nothing.
		expect(computePlan(plan([char(-1, 1)], 1)).milestones[1].possibleFrom).toBe(1);
		expect(computePlan(plan([char(-1, 1)], 0)).milestones[1].possibleFrom).toBe(2);
		// R1 with no Fate Point: two 77-pull intervals; the first 5★ weapon refunds 10.
		const r1 = computePlan(plan([weapon(1)], 0)).milestones[0];
		expect(r1.possibleFrom).toBe(1);
		expect(r1.guaranteedFrom).toBeLessThan(154);
	});

	it('later milestones never look easier than earlier ones', () => {
		const ms = computePlan(plan([char(-1, 3), weapon(2)], 0.25)).milestones;
		for (let i = 1; i < ms.length; i++) {
			const N = Math.floor((ms[i].possibleFrom + ms[i].guaranteedFrom) / 2);
			expect(probAt(ms[i], N).p).toBeLessThanOrEqual(probAt(ms[i - 1], N).p + 1e-3);
		}
	});

	it('validates the slider and the leftover', () => {
		const codes = (input: PlanInput) => computePlan(input).issues.map((i) => i.code);
		expect(codes(plan([char(-1, 0)], 1.5))).toContain('maxed-share');
		expect(codes(plan([char(-1, 0)], 0.5, { leftover: -1 }))).toContain('leftover-range');
	});

	it('takes the Event pools, defaulting to the current ones', () => {
		const objectives = [char(-1, 1), weapon(1)];
		const pmfs = (input: PlanInput) => computePlan(input).milestones.map((m) => [...m.pmf.p]);
		const base = pmfs(plan(objectives, 0));
		expect(pmfs(plan(objectives, 0, { pool: { ...EVENT_POOL.default } }))).toEqual(base);
		// The standard 4★ weapons are for tracked 4★s only.
		expect(pmfs(plan(objectives, 0, { pool: { weapons4: 30 } }))).toEqual(base);
		// More characters to be new: fewer duplicates, so less Starglitter and more fates.
		const more4 = computePlan(plan(objectives, 0, { pool: { characters4: 60 } })).milestones;
		const more5 = computePlan(plan(objectives, 0, { pool: { standard5: 12 } })).milestones;
		const at = (ms: typeof more4, N: number) => probAt(ms[1], N).p;
		const def = computePlan(plan(objectives, 0)).milestones;
		const N = Math.round((def[1].possibleFrom + def[1].guaranteedFrom) / 4);
		expect(at(more4, N)).toBeLessThan(at(def, N));
		expect(at(more5, N)).toBeLessThan(at(def, N));
	});

	it('keeps the cached stages of one pool apart from another', () => {
		const cache = new PlanCache();
		const objectives = [char(-1, 0), weapon(1)];
		const custom = plan(objectives, 0.25, { pool: { standard5: 3, characters4: 40 } });
		const fresh = computePlan(custom).milestones.map((m) => [...m.pmf.p]);
		computePlan(plan(objectives, 0.25), cache);
		expect(computePlan(custom, cache).milestones.map((m) => [...m.pmf.p])).toEqual(fresh);
	});

	it('computes a plan the same from its cached stages, with an objective added or removed', () => {
		const pmfs = (input: PlanInput, cache?: PlanCache) =>
			computePlan(input, cache).milestones.map((m) => [...m.pmf.p]);
		const two = plan([char(-1, 1), weapon(1)], 0.25);
		const three = plan([char(-1, 1), weapon(1), char(-1, 0, 'd')], 0.25);
		const fresh = [pmfs(two), pmfs(three)];
		// The last objective's stage is cached without end states, until one follows it.
		for (const cache of [new PlanCache(), new PlanCache(64, 1)]) {
			expect(pmfs(two, cache)).toEqual(fresh[0]);
			expect(pmfs(three, cache)).toEqual(fresh[1]);
			expect(pmfs(two, cache)).toEqual(fresh[0]);
		}
	});

	it('validates the pools', () => {
		const issues = (pool: { standard5?: number; characters4?: number; weapons4?: number }) =>
			computePlan(plan([char(-1, 0)], 0.5, { pool })).issues.map((i) => [i.path, i.code]);
		for (const bad of [{ standard5: 0 }, { standard5: 21 }, { standard5: 8.5 }])
			expect(issues(bad)).toEqual([['pools.standard5', 'pool-range']]);
		for (const bad of [{ characters4: 39 }, { characters4: 100 }, { characters4: NaN }])
			expect(issues(bad)).toEqual([['pools.characters4', 'pool-range']]);
		for (const bad of [{ weapons4: 4 }, { weapons4: 61 }, { weapons4: NaN }])
			expect(issues(bad)).toEqual([['pools.weapons4', 'pool-range']]);
		expect(issues({ weapons4: 5 })).toEqual([]);
		expect(issues({ standard5: 20, characters4: 40 })).toEqual([]);
		expect(issues({ standard5: 1, characters4: 99 })).toEqual([]);
	});

	it('shows the floor instead of digits it cannot resolve', () => {
		const pr = { p: 1e-14, q: 1 - 1e-14, exact: null, floor: 1e-12 };
		expect(formatProb(pr, 'full').text).toBe(`< 1 × 10⁻¹⁰${T}%`);
		expect(formatProb(pr, 2).text).toBe('< 0.01%');
		expect(formatProb(pr, 2).detail).toContain('does not resolve');
		const near = { p: 1 - 1e-14, q: 1e-14, exact: null, floor: 1e-12 };
		expect(formatProb(near, 'full').text).toBe(`> 99.999${T}999${T}999${T}9%`);
		expect(
			formatProb({ p: 1, q: 0, exact: 'one' }, 2, {
				possibleFrom: 1,
				guaranteedFrom: 164,
				unit: 'fates'
			}).detail
		).toBe('Guaranteed from 164 fates, even with the least Starglitter');
	});
});

// -- Steps across objectives ------------------------------------------------------------------------

interface Start {
	pity?: number;
	g?: boolean;
	c?: Counter | 'unknown';
	wp?: number;
	wg?: boolean;
	rp?: number;
}
const start = (s: Start): PlanInput['start'] => ({
	character: { pity: s.pity ?? 0, guaranteed: s.g ?? false, counter: s.c ?? 1 },
	weapon: { pity: s.wp ?? 0, guaranteed: s.wg ?? false },
	chronicled: { pity: s.rp ?? 0 }
});
const weapons = (a: number, b: number, id = 'w', fatePoints?: 1): Objective => ({
	kind: 'weapon',
	id,
	primary: { name: `${id}A`, current: 0, target: a },
	secondary: { name: `${id}B`, current: 0, target: b },
	...(fatePoints && { banner: { fatePoints, charted: 'primary' as const } })
});
const chron = (path: ChronicledPath, current: number, target: number, id = 'r'): Objective =>
	chronMany(path, [[current, target]], id);
/** A Chronicled card with several targets, [current, target] each. */
const chronMany = (
	path: ChronicledPath,
	targets: [number, number][],
	id = 'r',
	banner?: { fatePoints: 1; toward: number }
): Objective => ({
	kind: 'chronicled',
	id,
	path,
	targets: targets.map(([current, target], j) => ({ name: `${id}${j}`, current, target })),
	...(banner && { banner }),
	pool: { characters5: 5, weapons5: 5, characters4: 4 }
});

/** Plans whose objectives end on a refund the next one's first pulls can spend. */
const ACROSS: [string, Objective[], number, Start][] = [
	[
		'C0 → C1 (counter Unknown), then R1 + R1 from weapon pity 67 guaranteed',
		[char(0, 1), weapons(1, 1)],
		0.5,
		{ c: 'unknown', wp: 67, wg: true }
	],
	['R1, then C0 from pity 89 guaranteed', [weapon(1), char(-1, 0)], 0.5, { pity: 89, g: true }],
	['C2, R1', [char(-1, 2), weapon(1)], 0.25, {}],
	['C1, R1, C0', [char(-1, 1), weapon(1), char(-1, 0, 'd')], 0.25, {}],
	['C6, R5 at t = 0', [char(-1, 6), weapon(5)], 0, {}],
	['C6, R5 at t = 1', [char(-1, 6), weapon(5)], 1, {}],
	[
		'R1 from weapon pity 79 guaranteed, C0 → C1 from pity 85 guaranteed',
		[weapon(1), char(0, 1)],
		0.5,
		{ pity: 85, g: true, wp: 79, wg: true }
	],
	[
		'R1 from weapon pity 70, R1 + R1, C0 from pity 80',
		[weapon(1), weapons(1, 1, 'v'), char(-1, 0)],
		0.5,
		{ pity: 80, wp: 70 }
	],
	[
		'C0 → C2 from pity 75 guaranteed, Chronicled C0 from pity 85, R1',
		[char(0, 2), chron('character', -1, 0), weapon(1)],
		0.5,
		{ pity: 75, g: true, rp: 85 }
	],
	[
		'Chronicled R1 from pity 80, Chronicled C0 → C1',
		[chron('weapon', 0, 1), chron('character', 0, 1, 's')],
		0.25,
		{ rp: 80 }
	],
	[
		'C0 → C1 from pity 88 guaranteed, C0 → C1 (counter 3)',
		[char(0, 1), char(0, 1, 'd')],
		0.75,
		{ pity: 88, g: true, c: 3 }
	],
	['R5 from weapon pity 60, C0 → C6', [weapon(5), char(0, 6)], 0.5, { wp: 60 }],
	[
		'R2 + R1 with a Fate Point from weapon pity 75 guaranteed, C0',
		[weapons(2, 1, 'w', 1), char(-1, 0)],
		0.5,
		{ wp: 75, wg: true }
	],
	[
		'Chronicled C0 + C1 from pity 80 with a Fate Point toward the second, then C0',
		[
			chronMany(
				'character',
				[
					[-1, 0],
					[0, 1]
				],
				'r',
				{ fatePoints: 1, toward: 1 }
			),
			char(-1, 0)
		],
		0.5,
		{ rp: 80 }
	],
	[
		'C0 from pity 85 guaranteed, Chronicled R1 + R1 + R2, Chronicled C0',
		[
			char(-1, 0),
			chronMany('weapon', [
				[0, 1],
				[0, 1],
				[0, 2]
			]),
			chron('character', -1, 0, 's')
		],
		0.25,
		{ pity: 85, g: true }
	]
];

/**
 * Each step of a plan with the one before it, which it lies inside: copy after copy, and an
 * objective's first step after the last step of the one before. The targets of an objective with
 * several finish in any order (PLAN.md §2.2): each target's copies follow the step before the
 * objective, its last copy follows "at least one finished", each count of finished targets the one
 * before, and the whole objective follows the last copies and the last count.
 */
function steps(r: PlanResult): { before: Curve; after: Curve; label: string }[] {
	type Step = { curve: Curve; label: string };
	const out: { before: Curve; after: Curve; label: string }[] = [];
	const add = (a: Step, b: Step) =>
		out.push({ before: a.curve, after: b.curve, label: `${a.label} → ${b.label}` });
	let prev: Step | null = null;
	for (const i of new Set(r.milestones.map((m) => m.objectiveIndex))) {
		const ms = r.milestones.filter((m) => m.objectiveIndex === i);
		const progress = r.progress.find((p) => p.objectiveIndex === i);
		if (!progress) {
			for (const m of ms) {
				const cur = { curve: m, label: m.label };
				if (prev) add(prev, cur);
				prev = cur;
			}
			continue;
		}
		const finished = progress.finished.map((curve, j) => ({
			curve,
			label: `${j + 1} finished`
		}));
		const complete = ms.find((m) => m.kind === 'complete')!;
		const all = { curve: complete, label: complete.label };
		if (prev) add(prev, finished[0]);
		for (let j = 1; j < finished.length; j++) add(finished[j - 1], finished[j]);
		const copies = ms.filter((m) => m.kind === 'copy');
		for (const t of new Set(copies.map((m) => m.target))) {
			let before = prev;
			for (const m of copies.filter((x) => x.target === t).sort((a, b) => a.copy - b.copy)) {
				const cur = { curve: m, label: m.label };
				if (before) add(before, cur);
				before = cur;
			}
			add(finished[0], before!);
			add(before!, all);
		}
		add(finished.at(-1)!, all);
		prev = all;
	}
	return out;
}

describe('Starglitter mode across objectives (PLAN.md §2.6)', () => {
	it('never has a step need fewer fates than the step before it', () => {
		for (const [name, objectives, maxedShare, s] of ACROSS) {
			const r = computePlan({ start: start(s), objectives, starglitter: { maxedShare } });
			expect(r.issues.filter((i) => i.severity === 'error')).toEqual([]);
			const n = Math.max(...r.milestones.map((m) => m.guaranteedFrom));
			for (const { before, after, label } of steps(r))
				for (let N = 0; N <= n; N++)
					if (exceeds(probAt(after, N), probAt(before, N)))
						expect.fail(`${name}: ${label} at ${N} fates`);
		}
	});

	it('pushes a due 4★ past a guaranteed 5★ and carries it to the next card', () => {
		const first = char(-1, 0);
		const next = char(-1, 0, 'd');
		const both = plan([first, next], 1, { pity: 89, guaranteed: true });
		both.start.character.fourStar = { pity: 9, guaranteed: true };
		const alone = plan([next], 1);
		alone.start.character.fourStar = { pity: 10, guaranteed: true };
		const [one, two] = computePlan(both).milestones;
		expect(one.guaranteedFrom).toBe(1);
		const rest = computePlan(alone).milestones[0];
		// The first C0 takes one fate, gives no refund and leaves 4★ pity at 10.
		expect(gap(two.pmf, shift(rest.pmf, 1))).toBeLessThan(1e-12);
	});

	it('passes only possible 4★ drops to the next objective after an entered guarantee', () => {
		const stage = (input: PlanInput) => {
			const { plan: p } = runPlan(input);
			const ctx = initialSgContext(0, p!.pools, p!.start);
			return composeSgObjective(
				p!.objectives[0],
				initialOffsets(p!),
				{ counter2Win: p!.counter2Win },
				ctx,
				false,
				true
			).context;
		};
		// The next 5★ is in one or two pulls. Only the second case gives a 4★.
		const c = plan([char(-1, 0)], 0, { pity: 88, guaranteed: true });
		c.start.character.fourStar = { pity: 9, guaranteed: true };
		expect(stage(c)).toMatchObject({ poolDrops: 0, trioDrops: expect.closeTo(1 - 0.966, 12) });
		const w = plan(
			[
				{
					kind: 'weapon',
					id: 'w',
					primary: { name: 'w', current: 0, target: 1 },
					banner: { fatePoints: 1, charted: 'primary' }
				}
			],
			0
		);
		w.start.weapon = { pity: 75, guaranteed: true, fourStar: { pity: 8, guaranteed: true } };
		const after = stage(w);
		// On the weapon banner the guaranteed drop cannot be a character.
		expect(after.poolDrops).toBe(0);
		expect(after.trio[0]).toBe(1);
	});

	it('uses the first trio on linked cards, including across a weapon, and resets on a new phase', () => {
		const first = char(-1, 0);
		first.featured4 = [6, 6, 6];
		const next = char(-1, 0, 'd');
		const cache = new PlanCache();
		for (const cards of [
			[first, next],
			[first, weapon(1), next]
		]) {
			const input = plan(cards, 0);
			const last = () => computePlan(input, cache).milestones.at(-1)!;
			next.samePhase = true;
			delete next.featured4;
			const linked = last();
			next.featured4 = [-1, -1, -1];
			expect(last().pmf).toEqual(linked.pmf);
			next.samePhase = false;
			const separate = last();
			expect(gap(linked.pmf, separate.pmf)).toBeGreaterThan(1e-4);
			delete next.featured4;
			expect(gap(last().pmf, separate.pmf)).toBeLessThan(1e-12);
		}
	});

	it('pays for the next objective with a refund that arrived before it', () => {
		// From pity 89, guaranteed, C0 is the next pull, and R1's 10 Starglitter pays for it.
		const r = computePlan({
			start: start({ pity: 89, g: true }),
			objectives: [weapon(1), char(-1, 0)],
			starglitter: { maxedShare: 0.5 }
		});
		const [r1, c0] = r.milestones;
		expect(c0.guaranteedFrom).toBe(r1.guaranteedFrom);
		for (let N = 0; N <= c0.guaranteedFrom; N++)
			expect(Math.abs(probAt(c0, N).p - probAt(r1, N).p)).toBeLessThan(1e-12);
	});

	it('carries the requirement each objective ends with, as deficit and headroom', () => {
		// R3 from weapon pity 76 with a guarantee, then R1 of another weapon. A weapon refunds 10, so
		// no end state's headroom is under the floor of 5: deficit + headroom is the requirement.
		const { plan: p } = runPlan({
			start: start({ wp: 76, wg: true }),
			objectives: [weapon(3), weapon(1, 'v')],
			starglitter: { maxedShare: 0.5 }
		});
		const model = { counter2Win: p!.counter2Win };
		let offsets = initialOffsets(p!);
		let context = initialSgContext(0.5, p!.pools);
		for (const o of p!.objectives) {
			const stage = composeSgObjective(o, offsets, model, context, false, true);
			const next: Offsets = stage.next!;
			const requirement = new DistAccumulator();
			for (const { dist, headroom } of next.values()) {
				const sum = new DistAccumulator();
				for (const [H, O] of headroom!) {
					expect(H).toBeGreaterThanOrEqual(5);
					requirement.add(shift(O, H), 1);
					sum.add(O, 1);
				}
				expect(gap(sum.toDist(), dist)).toBeLessThan(1e-18);
			}
			expect(gap(requirement.toDist(), stage.milestones.at(-1)!)).toBeLessThan(1e-15);
			offsets = next;
			context = stage.context;
		}
	});
});

/** The largest difference between two distributions, entry by entry. */
function gap(a: Dist, b: Dist): number {
	let d = 0;
	const lo = Math.min(a.start, b.start);
	const hi = Math.max(a.start + a.p.length, b.start + b.p.length);
	for (let x = lo; x < hi; x++)
		d = Math.max(d, Math.abs((a.p[x - a.start] ?? 0) - (b.p[x - b.start] ?? 0)));
	return d;
}
